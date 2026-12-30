"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { chromium } = require("playwright");
assert.ok(process.env.MIDWAY_CORE_DIR, "Set MIDWAY_CORE_DIR to Core with saved-room switch support");
const { service, prefix } = require(path.join(path.resolve(process.env.MIDWAY_CORE_DIR), "tests/fixtures/l05/service.cjs"));

const fast = process.env.L05_FAST === "1";
const organization = process.env.MIDWAY_REMOTE_ORGANIZATION === "1";
const grouping = process.env.MIDWAY_REMOTE_GROUPING === "1";
// Organization records deployment before the regular minute-zero frame.
const lastIndex = organization ? 421 : 420;
const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };
const frame = page => page.frameLocator("[data-demo-frame]");
const sideName = { us: "United States", jp: "Japan" };
const scenario = "midway-1942";

async function profile(browser, origin, issues, viewport = desktop) {
  const context = await browser.newContext({ locale: "en-US", viewport, hasTouch: viewport === mobile, isMobile: viewport === mobile,
    ignoreHTTPSErrors: true, serviceWorkers: "block" });
  context.setDefaultTimeout(15000);
  context.on("weberror", () => issues.add("browser error"));
  // Only deny foreign requests. No handler for any same-origin response.
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, route => {
    issues.add("foreign request");
    return route.abort();
  });
  context.on("request", req => {
    if (new URL(req.url()).pathname.endsWith("/access/session")) issues.add("pilot login");
  });
  context.on("response", res => {
    if (res.status() >= 500) issues.add("service failure");
    if (res.status() >= 400 && !["xhr", "fetch"].includes(res.request().resourceType())) issues.add("broken asset");
  });
  return context.newPage();
}

async function home(page, origin, firstVisit = true) {
  const response = await page.goto(origin);
  assert.equal(response.status(), 200);
  if (firstVisit) await page.locator("[data-keep-essential]").first().click();
}

async function websiteGames(page) {
  const header = page.getByRole("button", { name: "Website header" });
  if (await header.isVisible() && await header.getAttribute("aria-expanded") === "false") {
    await header.press("Enter");
  }
  const link = page.locator('a[href="#my-games"]');
  await link.waitFor();
  await link.press("Enter");
  await page.waitForURL(url => url.hash === "#my-games");
}

async function signIn(page, inbox, role, room = null) {
  const email = role + "@example.test";
  const form = room ? room.locator("#account-login") : page.locator("[data-play-login] .play-login-form");
  const submit = form.locator("button[type=submit]");
  const code = form.locator("[autocomplete=one-time-code]");
  await form.locator("input[type=email]").fill(email);
  await responseTo(page, "send", () => submit.click());
  await code.waitFor();
  await form.locator("[autocomplete=one-time-code]:focus").waitFor();
  assert.ok(inbox.has(email));
  if (room && role === "guest") {
    // The failed attempt must leave the same invitation and form usable.
    const url = page.url();
    await code.fill(String(Number(inbox.get(email)) - 1).padStart(6, "0"));
    await responseTo(page, "verify", () => submit.click(), 400);
    await room.locator("#lobby-status").filter({ hasText: /could not be verified/ }).waitFor();
    assert.ok(page.url() === url && inbox.has(email));
    assert.equal(await room.locator("#game-area").isVisible(), false);
  }
  await code.fill(inbox.get(email));
  await responseTo(page, "verify", () => submit.click());
}

async function responseTo(page, endpoint, action, expected = 200) {
  const [response] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname.endsWith("/" + endpoint) &&
      r.request().method() === "POST"), action()
  ]);
  assert.equal(response.status(), expected);
}


const { setTimeout: delay } = require("node:timers/promises");

for (const [layout, viewport] of [["desktop", desktop], ["mobile", mobile]]) {
  for (const role of ["host", "guest"]) {
    test(layout + " " + role, { timeout: 95000 }, async () => {
      let stage = "setup";
      try {
        await service(async ({ origin, inbox, blockSave }) => {
          const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
          try {
            const base = origin + prefix + "/";
            const host = await profile(browser, origin, new Set(), role === "host" ? viewport : desktop);
            const guest = await profile(browser, origin, new Set(), role === "guest" ? viewport : desktop);
            const player = role === "host" ? host : guest;
            const rival = role === "host" ? guest : host;
            await player.setViewportSize(viewport);
            await home(host, origin);
            stage = "host sign-in";
            await host.locator('[data-scenario-id="midway-1942"]').press("Enter");
            await signIn(host, inbox, "host");
            const create = async (page, mode) => {
              const view = (await page.request.get(base + "api/access")).headers()["x-midway-view"];
              const response = await page.request.post(base + "api/partidas", {
                data: { scenarioId: scenario, mode, side: "us", speed: 1 },
                headers: { "X-Midway": "1", "X-Midway-View": view }
              });
              assert.equal(response.status(), 201);
              return (await response.json()).id;
            };
            const bookmark = id => origin + "/#play=" + encodeURIComponent(prefix + "/partida/" + id + "?scenarioId=" + scenario);
            stage = "create source";
            const source = await create(host, "pvp");
            const hostView = (await host.request.get(base + "api/access")).headers()["x-midway-view"];
            const invitation = await host.request.post(base + "api/partida/" + source + "/link", {
              data: { scenarioId: scenario }, headers: { "X-Midway": "1", "X-Midway-View": hostView }
            });
            assert.equal(invitation.status(), 200);
            const { token } = await invitation.json();
            stage = "guest sign-in";
            await home(guest, origin);
            await guest.goto(bookmark(source) + "&invite=" + token);
            await signIn(guest, inbox, "current-host", frame(guest));
            stage = "open both seats";
            await host.goto(bookmark(source));
            await frame(host).locator("#game-area").waitFor();
            await frame(guest).locator("#game-area").waitFor();
            const target = await create(player, "ai");
            const other = await player.context().newPage();
            await other.setViewportSize(viewport);

            const activate = locator => layout === "mobile" ? locator.tap() : locator.click();
            const games = origin + "/#my-games";
            const dialog = player.locator("[data-game-switch]");
            const choose = (page, id) => activate(page.locator('[data-games-list] a[href*="' + id + '"]'));
            async function review(page, from, to) {
              await choose(page, to);
              const review = page.locator("[data-game-switch]");
              await review.waitFor();
              assert.ok((await review.locator("[data-switch-source]").innerText()).includes(from.slice(0, 8)));
              assert.ok((await review.locator("[data-switch-destination]").innerText()).includes(to.slice(0, 8)));
              assert.ok(page.url() === games);
              assert.equal(await page.locator("[data-demo-frame]").isVisible(), false);
            }

            stage = "cancel without disturbing the current room";
            await other.goto(games);
            let confirmations = 0;
            other.on("request", req => {
              if (new URL(req.url()).pathname === prefix + "/api/switch-room" && req.postDataJSON()?.confirmation) {
                confirmations++;
              }
            });
            await review(other, source, target);
            await activate(other.locator("[data-switch-cancel]"));
            assert.equal(confirmations, 0);
            assert.ok(other.url() === games);
            assert.equal(await frame(player).locator("#game-area").isVisible(), true);

            stage = "same room, silent first view and disconnect deadline";
            const polls = url => url.pathname.endsWith("/" + source + "/estado");
            const silence = route => route.abort();
            await player.route(polls, silence);
            await choose(other, source);
            await activate(frame(other).locator("#view-control-transfer"));
            await frame(other).locator("#game-area").waitFor();
            await player.unroute(polls, silence);
            await frame(player).locator("#view-control-title").filter({ hasText: "Control has been transferred" }).waitFor();
            await other.route(polls, silence);
            const before = await player.context().newPage();
            await before.setViewportSize(viewport);
            await before.goto(games);
            await choose(before, source);
            await frame(before).locator("#view-control-transfer").waitFor();
            await delay(12300);
            await before.goto(games);
            await choose(before, source);
            await frame(before).locator("#game-area").waitFor();
            assert.equal(await frame(before).locator("#view-control").isVisible(), false);

            stage = "destination disappears after review";
            const removed = await create(player, "ai");
            await player.goto(games);
            await review(player, source, removed);
            const view = (await player.request.get(base + "api/access")).headers()["x-midway-view"];
            const deletion = await player.request.post(base + "api/partida/" + removed + "/delete", {
              data: { scenarioId: scenario, confirm: true },
              headers: { "X-Midway": "1", "X-Midway-View": view }
            });
            assert.equal(deletion.status(), 200);
            await responseTo(player, "switch-room", () => activate(dialog.locator("[data-switch-confirm]")), 403);
            await dialog.locator("[data-switch-status]").filter({ hasText: "your access changed" }).waitFor();
            assert.ok(player.url() === games);
            assert.equal(await frame(before).locator("#game-area").isVisible(), true);
            await activate(dialog.locator("[data-switch-cancel]"));

            stage = "save failure keeps both views in place";
            await review(player, source, target);
            const unblock = blockSave(source);
            try {
              await responseTo(player, "switch-room", () => activate(dialog.locator("[data-switch-confirm]")), 503);
              await dialog.locator("[data-switch-status]").filter({ hasText: "save your current game" }).waitFor();
              assert.ok(player.url() === games);
              assert.equal(await frame(before).locator("#game-area").isVisible(), true);
              assert.equal(await frame(rival).locator("#room-status").filter({ hasText: "Your opponent has left." }).count(), 0);
            } finally { unblock(); }

            stage = "server commit precedes navigation and lost response can be retried";
            let committed, continueResponse;
            const committedResponse = new Promise(resolve => { committed = resolve; });
            const holdResponse = new Promise(resolve => { continueResponse = resolve; });
            const endpoint = url => url.pathname === prefix + "/api/switch-room";
            await player.route(endpoint, async route => {
              const saved = await route.fetch();
              committed(saved.status());
              await holdResponse;
              await route.abort();
            }, { times: 1 });
            await activate(dialog.locator("[data-switch-confirm]"));
            try {
              assert.equal(await committedResponse, 200);
              await frame(rival).locator("#room-status").filter({ hasText: "Your opponent has left." }).waitFor();
              await frame(before).locator("#view-control[open]").waitFor();
              assert.ok(player.url() === games);
              assert.equal(await player.locator("[data-demo-frame]").isVisible(), false);
            } finally { continueResponse(); }
            await dialog.locator("[data-switch-status]").filter({ hasText: "confirm the switch" }).waitFor();
            await responseTo(player, "switch-room", () => activate(dialog.locator("[data-switch-confirm]")));
            await player.waitForURL(bookmark(target));
            await frame(player).locator("#game-area").waitFor();

            stage = "return to the original seat via Website My Games";
            await before.goto(games);
            await review(before, target, source);
            await responseTo(before, "switch-room", () => activate(before.locator("[data-switch-confirm]")));
            await before.waitForURL(bookmark(source));
            const returned = frame(before);
            await returned.locator("#game-area").waitFor();
            const expected = role === "host" ? "us" : "jp";
            const side = returned.locator("#side");
            await side.waitFor();
            assert.ok(await side.isDisabled());
            assert.equal(await side.inputValue(), expected);
            assert.equal(await side.locator("option:checked").textContent(), sideName[expected]);
          } finally { await browser.close(); }
        });
      } catch (error) {
        const location = error.stack?.match(/saved-room-switch-browser\.cjs:\d+:\d+/)?.[0];
        throw new Error(stage + " failed (" + error.name + ", " + location + ")");
      }
    });
  }
}
