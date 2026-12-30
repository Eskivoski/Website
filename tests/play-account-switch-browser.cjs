"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const { chromium, firefox } = require("playwright");

assert.ok(process.env.H06_CORE_DIR && process.env.LIBRARY_DIR,
  "Set H06_CORE_DIR and LIBRARY_DIR to the published pilot sources");
const website = path.resolve(__dirname, "..");
assert.equal(path.resolve(process.env.WEBSITE_DIR || website), website);
process.env.WEBSITE_DIR = website;
process.env.H06_BASE_PATH ??= "/review/pilot";
assert.match(process.env.H06_BASE_PATH, /^\/[\w-]+(?:\/[\w-]+)+$/);
const core = path.resolve(process.env.H06_CORE_DIR);
const { historicalPilot, air } = require(path.join(core, "tests/fixtures/h06/pilot.cjs"));
const { frame, submit, api } = require(path.join(core, "tests/fixtures/t07/browser.cjs"));
const firefoxRun = process.env.WEBSITE_BROWSER === "firefox";
const hash = target => "#play=" + encodeURIComponent(target);
const listSelector = "[data-games-list] a";
let browser;

before(async () => {
  // Playwright's Chromium defaults disable BFCache. Keep native eligibility.
  browser = firefoxRun ? await firefox.launch() : await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    ignoreDefaultArgs: ["--disable-back-forward-cache"]
  });
});
after(() => browser?.close());

const dialog = page => page.getByRole("dialog", { name: "Sign in" });
const loginForm = page => page.locator("[data-play-login] .play-login-form");
const activate = (locator, mobile) => mobile ? locator.tap() : locator.click();

async function openContext(t, mobile) {
  const context = await browser.newContext({
    serviceWorkers: "block", locale: "en-US",
    viewport: mobile ? { width: 320, height: 844 } : { width: 1440, height: 900 },
    hasTouch: mobile, ...(!firefoxRun && { isMobile: mobile })
  });
  context.setDefaultTimeout(7500);
  context.setDefaultNavigationTimeout(10000);
  // Record genuine document lifecycle events, including the first observable
  // frame, links and modal state before Website's pageshow handlers run.
  await context.addInitScript(() => {
    if (window !== window.top) return;
    window.historyVisits = [];
    addEventListener("pageshow", ({ persisted }) => {
      const navigation = performance.getEntriesByType("navigation")[0];
      const reasons = node => node ? [
        ...(node.reasons || []).map(entry => entry.reason), ...(node.children || []).flatMap(reasons)
      ] : [];
      window.historyVisits.push({
        persisted,
        type: navigation?.type,
        reasons: reasons(navigation?.notRestoredReasons),
        frame: document.querySelector("[data-demo-frame]")?.getAttribute("src"),
        links: document.querySelectorAll("[data-games-list] a").length,
        dialog: document.querySelector("[data-play-login]")?.open
      });
    });
  });
  const errors = [];
  context.on("weberror", event => errors.push(event.error().message));
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, [], "Uncaught browser errors");
  });
  t.diagnostic(`${process.env.WEBSITE_BROWSER || browser.browserType().name()} ${browser.version()}, ${mobile ? "320px touch" : "1440px desktop"}`);
  return context;
}

async function visit(page, url) {
  await page.goto(url);
  const consent = page.locator("[data-keep-essential]").first();
  if (await consent.isVisible()) await consent.click();
}

async function emailCode(page, account, mobile) {
  await dialog(page).getByRole("textbox", { name: "Email" }).fill(account + "@example.test");
  await activate(dialog(page).getByRole("button", { name: "Sign In", exact: true }), mobile);
  await dialog(page).getByRole("textbox", { name: "One-time code" }).waitFor();
}

async function verify(page, mobile) {
  await dialog(page).getByRole("textbox", { name: "One-time code" }).fill("123456");
  await activate(dialog(page).getByRole("button", { name: "Verify Code" }), mobile);
  await dialog(page).waitFor({ state: "hidden" });
}

async function accountMenu(page, mobile) {
  await page.bringToFront();
  const menu = page.getByRole("button", { name: "Menu" });
  if (mobile && await menu.getAttribute("aria-expanded") === "false") await menu.tap();
}

async function accountSignIn(page, name, mobile) {
  await accountMenu(page, mobile);
  await activate(page.locator("header [data-pilot-login]").first(), mobile);
  await emailCode(page, name, mobile);
  await verify(page, mobile);
  await page.locator("[data-pilot-email]").filter({ hasText: name + "@example.test" }).waitFor({ state: "attached" });
}

async function signOut(page, mobile) {
  await accountMenu(page, mobile);
  await activate(page.getByRole("button", { name: "Sign Out" }), mobile);
  await page.locator("[data-pilot-logout][hidden]").waitFor({ state: "attached" });
}

async function noPrivateFrame(page) {
  const iframe = page.locator("[data-demo-frame]");
  assert.equal(await iframe.getAttribute("src"), null);
  assert.equal(await iframe.isHidden(), true);
  const child = await iframe.elementHandle().then(element => element.contentFrame());
  if (child) {
    assert.match(child.url(), /^(?:about:blank)?$/, "The hidden frame retained its previous document");
    assert.equal(await child.locator("form, a, input").count(), 0);
  }
}

async function roomVisible(page, p, room) {
  await frame(page).locator(room.ready).waitFor();
  assert.equal(await page.locator("[data-demo-frame]").getAttribute("src"), p.origin + room.target);
}

async function exactList(page, rooms) {
  await page.waitForFunction(expected => {
    const list = [...document.querySelectorAll("[data-games-list] a")];
    return list.length === expected.length && list.every(link =>
      expected.some(({ hash, seat }) => link.hash === hash && link.textContent.includes(seat)));
  }, rooms.map(({ hash, seat }) => ({ hash, seat })), { polling: 50 });
}

async function makeRooms(page, p, mobile) {
  await visit(page, p.home());
  const rooms = [];
  for (const scenario of [
    { id: "midway-1942", prefix: "", title: "Midway", form: "#new-room button",
      ready: "#game-area", seat: "United States" },
    { id: air, prefix: "/britain", title: "Battle of Britain", form: "[data-historical-create]",
      ready: ".band", seat: "Royal Air Force" }
  ]) {
    await activate(page.getByRole("button", { name: "Play: " + scenario.title, exact: true }), mobile);
    if (!rooms.length) {
      await emailCode(page, "host", mobile);
      await verify(page, mobile);
      await frame(page).locator("#game-mode").selectOption("pvp");
      await frame(page).locator("#lobby-side").selectOption("us");
    }
    const base = p.basePath + scenario.prefix;
    const query = "?scenarioId=" + scenario.id;
    const { result } = await submit(page, base + "/api/partidas", frame(page).locator(scenario.form), 201);
    const target = base + "/partida/" + result.id + query;
    const room = { ...scenario, id: result.id, target, hash: hash(target), lobby: base + "/" + query,
      state: base + "/api/partida/" + result.id + "/estado" + query };
    await roomVisible(page, p, room);
    rooms.push(room);
    await activate(page.getByRole("link", { name: "Back to Scenarios" }), mobile);
  }
  return rooms;
}

async function historyReturn(t, page, homeDocument, label) {
  // A restored document fires pageshow without firing another load event.
  await page.bringToFront();
  await page.evaluate(() => { setTimeout(() => history.back(), 0); });
  await page.waitForURL(homeDocument, { waitUntil: "commit" });
  const visit = await page.waitForFunction(() => window.historyVisits?.at(-1), undefined, { polling: 50 })
    .then(result => result.jsonValue());
  assert.equal(typeof visit?.persisted, "boolean", "No real pageshow was recorded");
  if (visit.persisted) {
    assert.equal(visit.frame, null, "A private frame was present at BFCache restoration");
    assert.equal(visit.links, 0, "Previous private links were present at BFCache restoration");
    assert.equal(visit.dialog, false, "A previous sign-in form was open at BFCache restoration");
  } else {
    assert.equal(visit.type, "back_forward");
  }
  t.diagnostic(`${label}: pageshow.persisted=${visit.persisted}, navigation.type=${visit.type}` +
    (visit.reasons.length ? `, reasons=${visit.reasons.join(",")}` : ""));
}

async function holdResponse(page, endpoint, release, status = 200) {
  const captured = Promise.withResolvers();
  const delivered = Promise.withResolvers();
  let failed = false;
  await page.route(endpoint, async route => {
    const request = route.request();
    page.on("requestfailed", observed => {
      if (observed === request) failed = true;
    });
    try {
      const response = await route.fetch({ timeout: 5000 });
      assert.equal(response.status(), status);
      captured.resolve(await response.json());
      await release;
      try {
        await route.fulfill({ response });
      } catch (error) {
        if (!failed) throw error;
      }
      delivered.resolve();
    } catch (error) {
      captured.reject(error);
      delivered.reject(error);
    }
  }, { times: 1 });
  return { captured: captured.promise, delivered: delivered.promise };
}

for (const mobile of [false, true]) {
  const layout = mobile ? "touch layout" : "desktop";
  test(`Play and My Games isolate an account switch and revalidate history and bookmarks on ${layout}`,
    { timeout: 60000 }, async t => {
      const p = await historicalPilot(t);
      const context = await openContext(t, mobile);
      const account = await context.newPage();
      const [naval, airRoom] = await makeRooms(account, p, mobile);
      const midway = await context.newPage();
      const britain = await context.newPage();
      const games = await context.newPage();
      const links = games.locator(listSelector);
      await midway.goto(p.home() + naval.hash);
      await britain.goto(p.home() + airRoom.hash);
      await games.goto(p.home() + "#my-games");
      await roomVisible(midway, p, naval);
      await roomVisible(britain, p, airRoom);
      assert.equal((await api(britain, p, airRoom.state)).seat, "raf");
      await exactList(games, [naval, airRoom]);

      const policy = p.home() + "policies.html";
      await Promise.all([midway.goto(policy), games.goto(policy)]);
      await signOut(account, mobile);
      await dialog(britain).waitFor();
      await noPrivateFrame(britain);
      await emailCode(britain, "host", mobile);
      await dialog(britain).getByRole("textbox", { name: "One-time code" }).fill("123");

      await accountSignIn(account, "one", mobile);
      await dialog(britain).waitFor({ state: "hidden" });
      assert.deepEqual(await loginForm(britain).locator("input").evaluateAll(nodes => nodes.map(n => n.value)), ["", ""]);
      await historyReturn(t, midway, p.home() + naval.hash, "Play after switching accounts");
      await midway.getByText("This game is unavailable for your account.", { exact: true }).waitFor();
      await noPrivateFrame(midway);
      await roomVisible(britain, p, airRoom);
      assert.equal((await api(britain, p, airRoom.state)).seat, "lw");
      await historyReturn(t, games, p.home() + "#my-games", "My Games after switching accounts");
      const lw = { ...airRoom, seat: "Luftwaffe" };
      await exactList(games, [lw]);
      assert.equal(await links.filter({ hasText: /Royal Air Force|Midway/ }).count(), 0);

      // Dismiss a fresh reauthentication prompt and explicitly reopen the
      // same authorized bookmark after signing in from the peer tab.
      await signOut(account, mobile);
      await dialog(midway).waitFor();
      await activate(dialog(midway).getByRole("button", { name: "Close sign-in" }), mobile);
      await noPrivateFrame(midway);
      assert.equal(midway.url(), p.home() + naval.hash);
      await games.locator("[data-profile-sign-in]").waitFor();
      assert.equal(await links.count(), 0);
      await accountSignIn(account, "host", mobile);
      await roomVisible(midway, p, naval);
      await roomVisible(britain, p, airRoom);
      await exactList(games, [naval, airRoom]);
      await midway.goto(policy);
      await midway.goto(p.home() + naval.hash);
      await roomVisible(midway, p, naval);

      // Same-account control for a genuine restoration, independent of
      // whether the browser evicted the prior document on a cookie change.
      await britain.goto(policy);
      await historyReturn(t, britain, p.home() + airRoom.hash, "Play with the same account");
      await roomVisible(britain, p, airRoom);
      assert.equal((await api(britain, p, airRoom.state)).seat, "raf");
    });

  test(`Late Play and My Games responses belong to the previous account on ${layout}`,
    { timeout: 60000 }, async t => {
      const p = await historicalPilot(t);
      const context = await openContext(t, mobile);
      const account = await context.newPage();
      const [naval, airRoom] = await makeRooms(account, p, mobile);
      const midway = await context.newPage();
      const britain = await context.newPage();
      const games = await context.newPage();
      const endpoint = p.origin + p.basePath + "/api/partidas";
      const emailEndpoint = p.origin + p.basePath + "/api/access/email/send";
      const release = Promise.withResolvers();
      const held = await Promise.all([midway, britain, games].map(page => holdResponse(page, endpoint, release.promise)));
      // The first sign-in used this address's code request for the minute.
      // A late 429 would normally advance the open form to the code step.
      const email = await holdResponse(games, emailEndpoint, release.promise, 429);
      // Attach both handlers before starting requests. A failed interception
      // remains a test failure even when a later UI assertion also fails.
      const delivered = Promise.all([...held, email].map(result => result.delivered));
      delivered.catch(() => {});
      try {
        await Promise.all([
          midway.goto(p.home() + naval.hash),
          britain.goto(p.home() + airRoom.hash),
          games.goto(p.home() + "#my-games"),
          ...held.map(async result => {
            const { games: rows } = await result.captured;
            assert.deepEqual(rows.map(row => row.id).sort(), [naval.id, airRoom.id].sort());
            assert.equal(rows.find(row => row.id === airRoom.id).side, "raf");
          })
        ]);
        for (const page of [midway, britain]) {
          await page.getByText("Checking access…", { exact: true }).waitFor();
          await noPrivateFrame(page);
        }
        await games.getByText("Loading your games…", { exact: true }).waitFor();
        assert.equal(await games.locator(listSelector).count(), 0);

        await signOut(account, mobile);
        await games.locator("[data-profile-sign-in]").waitFor();
        await accountMenu(games, mobile);
        await activate(games.locator("header [data-pilot-login]").first(), mobile);
        await dialog(games).getByRole("textbox", { name: "Email" }).fill("host@example.test");
        await activate(dialog(games).getByRole("button", { name: "Sign In", exact: true }), mobile);
        assert.deepEqual(await email.captured, { error: "limit" });
        await accountSignIn(account, "one", mobile);
        await dialog(games).waitFor({ state: "hidden" });
        await midway.getByText("This game is unavailable for your account.", { exact: true }).waitFor();
        await roomVisible(britain, p, airRoom);
        const lw = { ...airRoom, seat: "Luftwaffe" };
        await exactList(games, [lw]);

        for (const page of [midway, britain]) {
          await page.evaluate(() => {
            const play = document.querySelector("#midway-demo");
            window.replacedFrame = false;
            new MutationObserver(() => { window.replacedFrame = true; }).observe(play, {
              subtree: true, childList: true, attributes: true, attributeFilter: ["src"]
            });
          });
        }
        await games.evaluate(() => {
          window.oldListRendered = false;
          new MutationObserver(records => {
            const additions = records.flatMap(record => [...record.addedNodes]);
            if (additions.some(node => /Royal Air Force|Midway/.test(node.textContent))) {
              window.oldListRendered = true;
            }
          }).observe(document.querySelector("[data-games-list]"), { childList: true, subtree: true });
        });
        release.resolve();
        await delivered;
        // Let the browser process fulfillment and the Website promise continuations.
        await Promise.all([midway, britain, games].map(page => page.evaluate(() =>
          new Promise(resolve => setTimeout(resolve, 0)))));

        await noPrivateFrame(midway);
        for (const page of [midway, britain]) {
          assert.equal(await page.evaluate(() => window.replacedFrame), false);
        }
        assert.equal(await games.evaluate(() => window.oldListRendered), false);
        assert.deepEqual(await loginForm(games).locator("input").evaluateAll(nodes => nodes.map(n => n.value)), ["", ""]);
        assert.equal((await api(britain, p, airRoom.state)).seat, "lw");
        await exactList(games, [lw]);
      } finally {
        release.resolve();
      }
    });
}
