"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const https = require("node:https");
const path = require("node:path");
const { test } = require("node:test");
const { chromium } = require("playwright");
const inventory = require("../scripts/midway-runtime-files.json");

const source = path.resolve(__dirname, "..");
const base = "/play/midway/";
const scenarioId = "midway-1942";
const query = "?scenarioId=" + scenarioId;
const room = "a".repeat(24);
const privateRoom = "b".repeat(24);
const pausedRoom = "c".repeat(24);
const foreign = "https://foreign.invalid";
const target = suffix => base + suffix + query;
const bookmark = suffix => "#play=" + encodeURIComponent(target(suffix));
const shared = (origin, id, kind, token) => origin + "/" + bookmark("partida/" + id) + "&" + kind + "=" + token;
const types = new Map([
  [".html", "text/html"], [".css", "text/css"], [".js", "text/javascript"],
  [".woff2", "font/woff2"], [".ico", "image/x-icon"], [".png", "image/png"],
  [".jpg", "image/jpeg"], [".webp", "image/webp"], [".txt", "text/plain"]
]);

function install(dir) {
  assert.deepEqual(inventory, [...new Set(inventory)].sort());
  assert.ok(inventory.includes("midway-settings.js"));
  assert.ok(!inventory.includes("pilot-settings.js"));
  const files = new Set();
  for (const relative of inventory) {
    assert.match(relative, /^(?:[\w-]+\/)*[\w-]+\.[\w]+$/);
    const installed = relative === "midway-settings.js" ? "pilot-settings.js" : relative;
    const filename = path.join(dir, installed);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.copyFileSync(path.join(source, relative), filename);
    files.add(installed);
  }
  return files;
}

async function serve(t, tls, host, dir, files) {
  const state = { accesses: [], viewChecks: [], problems: [], frames: [], modes: [],
    accessPatch: {}, omitView: false, listStatus: 200, badList: false, redirectAccess: false };
  const json = (res, result, status = 200, headers = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
    res.end(JSON.stringify(result));
  };
  const server = https.createServer(tls, async (req, res) => {
    const { pathname, search } = new URL(req.url, "https://fixture.invalid");
    const account = req.headers.cookie?.match(/(?:^|; )fixture=(host|guest|other)(?:;|$)/)?.[1];
    const view = account && "view-" + account;
    if (pathname === base + "api/access") {
      state.accesses.push(search);
      if (req.headers["x-midway-view"] && req.headers["x-midway-view"] !== view) {
        return json(res, {}, 401);
      }
      if (state.redirectAccess) {
        res.writeHead(302, { Location: foreign + "/redirect" });
        return res.end();
      }
      const modes = account === "host" ? ["demo", "ai", "pvp"] : account ? ["demo"] : [];
      state.modes.push(modes);
      return json(res, { signedIn: Boolean(account), accountSession: Boolean(account), modes,
        accountEmail: account && account + "@example.test",
        pilotLogin: false, supabaseLogin: true, publicDemo: false, publicPayments: true, scenarioId, ...state.accessPatch },
      200, view && !state.omitView ? { "X-Midway-View": view } : {});
    }
    if (pathname.startsWith(base + "api/access/email/") && req.method === "POST") {
      const operation = pathname.split("/").at(-1);
      const body = JSON.parse(await req.toArray().then(chunks => Buffer.concat(chunks).toString()));
      const player = ["host", "guest", "other"].find(name => body.email === name + "@example.test");
      const cookie = (session, attributes) => ({
        "Set-Cookie": `fixture=${session}; Path=${base}; Secure; HttpOnly; SameSite=Strict${attributes}`
      });
      if (operation === "send" && player) return json(res, {});
      if (operation === "verify" && player && body.token === "123455") return json(res, { error: "expired" }, 400);
      if (operation === "verify" && player && body.token === "123456") return json(res, {}, 200, cookie(player, ""));
      if (operation === "logout") {
        return json(res, {}, state.logoutStatus ?? 200,
          state.logoutStatus && !state.logoutCommitted ? {} : cookie("", "; Max-Age=0"));
      }
      return json(res, {}, 400);
    }
    if (pathname === base + "api/partidas") {
      if (req.method !== "GET") state.problems.push("Unexpected room creation");
      state.viewChecks.push(Boolean(view && req.headers["x-midway-view"] === view));
      if (!state.viewChecks.at(-1)) return json(res, {}, 401);
      if (state.listStatus !== 200) return json(res, {}, state.listStatus);
      if (account === "other" || state.unavailable) return json(res, { games: [] });
      const side = account === "host" ? "us" : "jp";
      const scenario = { id: scenarioId, version: 1, ruleset: "aeronaval.midway", rulesVersion: 1 };
      const game = { id: room, scenario, side, mode: "pvp", phase: "play", url: foreign };
      const games = state.rooms ?? (account === "host" ? [game, { ...game, id: privateRoom, mode: "ai" }] : [game]);
      if (state.holdList) await state.holdList();
      return json(res, { games: state.badList ? {} : [...games, { ...game, scenarioId: "other" }] });
    }
    if (pathname.endsWith("/delete")) {
      state.deletions++;
      const body = Buffer.concat(await req.toArray()).toString();
      if (pathname !== base + "api/partida/" + privateRoom + "/delete" || search || req.method !== "POST" ||
          req.headers["x-midway"] !== "1" || req.headers["content-type"] !== "application/json" ||
          body !== JSON.stringify({ scenarioId, confirm: true }) || account !== "host" ||
          req.headers["x-midway-view"] !== view) {
        state.problems.push("Unexpected deletion request");
        return json(res, {}, 401);
      }
      if (state.deleteError) return json(res, { deleted: false }, state.deleteError);
      if (state.holdDelete) await state.holdDelete();
      state.rooms = state.rooms.filter(game => game.id !== privateRoom);
      return json(res, { deleted: true });
    }
    if (pathname === base + "api/partida/" + room + "/link" ||
        pathname === base + "api/partida/" + pausedRoom + "/link") {
      const body = Buffer.concat(await req.toArray()).toString();
      if (search || req.method !== "POST" || req.headers["x-midway"] !== "1" ||
          req.headers["content-type"] !== "application/json" || body !== JSON.stringify({ scenarioId }) ||
          account !== "host" || req.headers["x-midway-view"] !== view) {
        state.problems.push("Unexpected link request");
        return json(res, {}, 401);
      }
      if (state.holdLink) await state.holdLink();
      const kind = pathname.includes(pausedRoom) ? "return" : "invite";
      return json(res, state.linkResponse ?? { kind, token: (kind === "invite" ? "1" : "2").repeat(64) });
    }
    if (pathname.startsWith(base) && !pathname.includes("/api/") && search === query && account) {
      state.frames.push(pathname + search);
      const name = pathname === base && account === "host" ? "Midway lobby"
        : pathname === base + "demo" ? "Midway demo"
        : pathname === base + "partida/" + room || (account === "host" && pathname === base + "partida/" + privateRoom)
          ? "Midway room" : null;
      if (name) {
        res.writeHead(200, { "Content-Type": "text/html", "Content-Security-Policy": "frame-ancestors 'self'" });
        return res.end(`<!doctype html><title>${name}</title><h1>${name}</h1>
          <output aria-label="Game clock">08:00</output><button type="button">Pause</button>`);
      }
    }
    const file = pathname === "/" ? "index.html" : pathname.slice(1);
    if (!files.has(file)) {
      state.problems.push(pathname);
      return json(res, {}, 404);
    }
    res.writeHead(200, { "Content-Type": types.get(path.extname(file)) });
    res.end(fs.readFileSync(path.join(dir, file)));
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  return { origin: `https://${host}:${server.address().port}`, state };
}

async function signIn(page, account, checkRejectedCode) {
  const modal = page.getByRole("dialog", { name: "Sign in" });
  await modal.getByRole("textbox", { name: "Email" }).fill(account + "@example.test");
  await modal.getByRole("button", { name: "Sign In" }).click();
  const code = modal.getByRole("textbox", { name: "One-time code" });
  await code.waitFor();
  assert.ok(await code.evaluate(node => document.activeElement === node));
  if (checkRejectedCode) {
    for (const token of ["000000", "123455"]) {
      await code.fill(token);
      const [response] = await Promise.all([
        page.waitForResponse(response => response.url().endsWith("/access/email/verify")),
        modal.getByRole("button", { name: "Verify Code" }).click()
      ]);
      assert.equal(response.status(), 400);
      await modal.getByText("We couldn’t verify the code. Check it or start over.").waitFor();
      await checkRejectedCode();
    }
  }
  await code.fill("123456");
  await modal.getByRole("button", { name: "Verify Code" }).click();
  await modal.waitFor({ state: "hidden" });
}

async function assertLayout(page) {
  assert.ok(await page.locator("main").evaluate(node => node.scrollWidth <= node.clientWidth + 1));
  assert.ok(await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].every(font => font.status !== "error");
  }));
}

async function checkDeletion(page, state, activate) {
  const list = page.locator("[data-games-list]");
  const trash = list.getByRole("button", { name: "Delete game", exact: true });
  const cancel = list.getByRole("button", { name: "Cancel" });
  const confirm = list.getByRole("button", { name: "Delete", exact: true });
  const ai = list.locator("li.saved-game").filter({ hasText: "Against the computer" });
  const trigger = ai.getByRole("button", { name: "Delete game" });
  const focused = locator => locator.evaluate(node => document.activeElement === node);
  state.deletions = 0;
  assert.equal(await trash.count(), 5);
  assert.equal(await list.locator(".game-group").last().locator("button").count(), 0);
  assert.ok((await trigger.boundingBox()).width >= 44);
  await activate(trash.first());
  await list.getByText(/permanently for both players/).first().waitFor();
  assert.ok(await focused(cancel));
  assert.equal(await page.getByRole("dialog").count(), 0);
  await assertLayout(page);
  await activate(cancel);
  assert.ok(await focused(trash.first()));
  await activate(trigger);
  await cancel.press("Escape");
  assert.ok(await focused(trigger));
  assert.equal(state.deletions, 0);

  await activate(trigger);
  state.deleteError = 200;
  await activate(confirm);
  const failure = ai.getByText(/Couldn’t confirm deletion/);
  await failure.waitFor();
  assert.equal(await trash.count(), 5);
  await assertLayout(page);
  await activate(cancel);
  state.deleteError = 403;
  await activate(trigger);
  await activate(confirm);
  await failure.waitFor();
  assert.equal(state.deletions, 2);
  assert.ok(await focused(confirm));
  state.deleteError = null;
  const received = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.holdDelete = () => {
    received.resolve();
    return release.promise;
  };
  try {
    await confirm.evaluate(button => { button.click(); button.click(); });
    await received.promise;
    assert.equal(await confirm.getAttribute("aria-disabled"), "true");
    assert.ok(await cancel.isDisabled());
  } finally {
    state.holdDelete = null;
    release.resolve();
  }
  await page.locator("[data-games-status]").filter({ hasText: "Game deleted." }).waitFor();
  assert.equal(state.deletions, 3);
  assert.ok(await focused(page.locator("#my-games-title")));
  assert.equal(await ai.count(), 0);
  assert.equal(await trash.count(), 4);
  assert.equal(await list.getByRole("link").count(), 5);
}

async function checkRoomLinks(page, origin, state, mobile, activate, openGames) {
  const game = { id: room, scenarioId, role: "host", mode: "pvp", side: "us", phase: "setup",
    updatedAt: Date.UTC(2026, 11, 17, 10, 15), joined: false, paused: false, url: foreign };
  const playing = { ...game, joined: true, phase: "play", side: "jp" };
  state.rooms = [game, { ...playing, id: pausedRoom, paused: true },
    { ...playing, id: "d".repeat(24), role: "guest", side: "us" },
    { ...playing, id: "e".repeat(24), phase: "end" },
    { ...playing, id: privateRoom, mode: "ai" }, { ...game, id: "f".repeat(24), mode: "demo" }];
  await page.evaluate(() => {
    window.copies = [];
    navigator.clipboard.writeText = async value => {
      if (window.denyCopy) throw new DOMException("Denied", "NotAllowedError");
      window.copies.push(value);
    };
  });
  await openGames(page);
  const list = page.locator("[data-games-list]");
  await list.getByRole("heading", { name: "Games I host" }).waitFor();
  await list.getByRole("heading", { name: "Games I joined" }).waitFor();
  assert.equal(await list.getByRole("link").count(), 6);
  assert.equal(await list.getByRole("button", { name: /^Copy / }).count(), 2);
  for (const text of ["Waiting for opponent", "Paused", "In progress", "Finished", "Against the computer", "Demo"]) {
    assert.ok(await list.getByText(text, { exact: false }).first().isVisible());
  }
  await checkDeletion(page, state, activate);
  const invite = list.getByRole("button", { name: "Copy invitation" });
  const back = list.getByRole("button", { name: "Copy return link" });
  const copied = list.getByText("Link copied", { exact: true });
  const invitation = shared(origin, room, "invite", "1".repeat(64));
  const returning = shared(origin, pausedRoom, "return", "2".repeat(64));
  const writes = () => page.evaluate(() => window.copies);
  await assertLayout(page);
  assert.ok((await invite.boundingBox()).width >= 44);
  await activate(invite);
  await copied.waitFor();
  if (!mobile) assert.ok(await invite.evaluate(button => button === document.activeElement));
  assert.deepEqual(await writes(), [invitation]);
  await page.waitForTimeout(1100);
  await activate(invite);
  await page.waitForFunction(() => window.copies.length === 2);
  await page.waitForTimeout(1050);
  assert.ok(await copied.isVisible());
  await copied.waitFor({ state: "hidden", timeout: 1600 });
  await activate(back);
  await copied.waitFor();
  await assertLayout(page);
  assert.deepEqual(await writes(), [invitation, invitation, returning]);
  assert.equal(new URL(page.url()).hash, "#my-games");
  assert.doesNotMatch(await page.content(), /[&#](?:invite|return)=/);
  assert.equal(await page.getByRole("dialog").count(), 0);

  await page.evaluate(() => { window.denyCopy = true; });
  await activate(back);
  await list.getByText("Couldn’t copy. Try again.").waitFor();
  assert.equal(await copied.count(), 0);
  await assertLayout(page);
  await page.evaluate(() => { window.denyCopy = false; });
  state.linkResponse = { kind: "invite", token: "A".repeat(64) };
  await activate(invite);
  await list.getByText("Couldn’t copy. Try again.").nth(1).waitFor();
  assert.equal(await copied.count(), 0);
  assert.deepEqual(await writes(), [invitation, invitation, returning]);

  // The seat was taken after the last list refresh. Use the server's current link kind.
  state.linkResponse = { kind: "return", token: "3".repeat(64) };
  await activate(invite);
  await copied.waitFor();
  assert.equal(await invite.count(), 0);
  assert.equal(await back.count(), 2);
  const updated = shared(origin, room, "return", "3".repeat(64));
  assert.deepEqual(await writes(), [invitation, invitation, returning, updated]);
  state.linkResponse = null;

  // Change the cookie without a peer notification during a previously authorized POST.
  const cookies = await page.context().cookies();
  const received = Promise.withResolvers();
  const release = Promise.withResolvers();
  state.holdLink = () => {
    received.resolve();
    return release.promise;
  };
  try {
    await activate(back.nth(1));
    await received.promise;
    await page.context().addCookies([{ ...cookies.find(item => item.name === "fixture"), value: "guest" }]);
  } finally {
    state.holdLink = null;
    release.resolve();
  }
  await page.locator("[data-profile-sign-in]").waitFor();
  assert.equal(await list.getByRole("link").count(), 0);
  assert.equal(await list.getByRole("button").count(), 0);
  assert.deepEqual(await writes(), [invitation, invitation, returning, updated]);
  assert.ok(await page.locator("#my-games-title").evaluate(node => document.activeElement === node));
  state.rooms = null;
  await page.context().addCookies(cookies);
  // A cookie switch between opening the confirmation and submitting must prevent the POST.
  state.rooms = [game];
  await activate(page.getByRole("button", { name: "Retry" }));
  await activate(list.getByRole("button", { name: "Delete game" }));
  await page.context().addCookies([{ ...cookies.find(item => item.name === "fixture"), value: "guest" }]);
  await activate(list.getByRole("button", { name: "Delete", exact: true }));
  await page.locator("[data-profile-sign-in]").waitFor();
  assert.equal(state.deletions, 3);
  assert.equal(await list.locator("button").count(), 0);
  state.rooms = null;
  await page.context().addCookies(cookies);
}

async function checkOrigin(t, browser, { origin, state }, mobile) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, serviceWorkers: "block",
    viewport: mobile ? { width: 320, height: 844 } : { width: 1440, height: 900 },
    isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
  context.setDefaultTimeout(7500);
  const unexpected = [];
  context.on("weberror", event => unexpected.push(event.error().message));
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    unexpected.push(url.origin);
    return route.abort();
  });
  try {
    const page = await context.newPage();
    const navigate = (page, hash) => page.goto(origin + "/" + hash);
    const link = (page, name) => page.getByRole("link", { name, exact: true });
    const activate = locator => mobile ? locator.tap() : locator.press("Enter");
    const toggleMenu = page => mobile && activate(page.getByRole("button", { name: "Menu" }));
    const openGames = async page => {
      if (await page.locator("#site-header").isHidden()) {
        await activate(page.getByRole("button", { name: "Website header" }));
      }
      await toggleMenu(page);
      await activate(link(page, "My Games"));
      const heading = page.getByRole("heading", { name: "My Games" });
      await heading.waitFor();
      assert.ok(await heading.evaluate(node => document.activeElement === node));
    };
    const frame = page.locator("[data-demo-frame]");
    const game = page.frameLocator("[data-demo-frame]");
    const top = page.getByRole("button", { name: "Website header" });
    const bottom = page.getByRole("button", { name: "Website footer" });
    const header = page.locator("#site-header");
    const footer = page.locator("#site-footer");
    const checkBars = async () => {
      await header.waitFor({ state: "hidden" });
      await footer.waitFor({ state: "hidden" });
      assert.equal(await link(page, "Back to Scenarios").isVisible(), false);
      const full = await frame.boundingBox();
      const viewport = page.viewportSize();
      for (const [button, bar, other, y] of [[top, header, footer, 0],
        [bottom, footer, header, viewport.height - 1]]) {
        if (mobile) await button.tap();
        else await page.mouse.move(10, y);
        await bar.waitFor();
        assert.ok(await other.isHidden());
        assert.equal(await button.getAttribute("aria-expanded"), "true");
        const area = await frame.boundingBox();
        assert.ok(area.height < full.height);
        if (bar === header) assert.ok(area.y > full.y);
        else assert.equal(area.y, full.y);
        assert.equal(await game.locator("output").innerText(), "08:00");
        const pause = await game.getByRole("button", { name: "Pause" }).boundingBox();
        assert.ok(pause.y >= area.y && pause.y + pause.height <= area.y + area.height);
        if (mobile) await button.tap();
        else await page.mouse.move(area.x + 5, area.y + area.height / 2);
        await bar.waitFor({ state: "hidden" });
      }
      if (!mobile) {
        await page.locator("main").press("Shift+Tab");
        assert.ok(await top.evaluate(node => node === document.activeElement));
        await page.keyboard.press("Enter");
        await header.waitFor();
        await page.keyboard.press("Tab");
        assert.ok(await header.locator(":focus").count());
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Enter");
        await header.waitFor({ state: "hidden" });
        await bottom.press("Enter");
        await footer.waitFor();
        await bottom.press("Enter");
        await footer.waitFor({ state: "hidden" });
      }
      await page.setViewportSize({ width: viewport.width, height: viewport.height - 100 });
      assert.ok((await frame.boundingBox()).height < full.height);
      await page.setViewportSize(viewport);
    };
    const play = page.getByRole("button", { name: "Play: Midway", exact: true });
    const expectFrame = async (suffix, name) => {
      await page.frameLocator("[data-demo-frame]").getByRole("heading", { name }).waitFor();
      assert.equal(await frame.getAttribute("src"), origin + target(suffix));
    };
    await navigate(page, "?origin=" + encodeURIComponent(foreign));
    await page.locator("[data-keep-essential]").first().click();
    await page.getByText("Sign in to play Midway and return to your saved games.").waitFor();
    assert.equal(await page.locator("#scenario-grid article").count(), 4);
    await page.locator("#scenario-grid img").evaluateAll(async images => {
      for (const image of images) image.loading = "eager";
      await Promise.all(images.map(image => image.decode()));
    });
    await assertLayout(page);
    await activate(page.getByRole("button", { name: "Play: Battle of Britain" }));
    await page.getByText("This scenario is not available to play yet.").waitFor();
    await activate(play);
    await signIn(page, "host");
    await expectFrame("", "Midway lobby");
    await assertLayout(page);
    await openGames(page);
    await page.getByText("Some games are unavailable.").waitFor();
    assert.equal(await page.locator("[data-games-list] button").count(), 0);
    const hostGame = page.getByRole("link", { name: /Midway · Multiplayer · United States/ });
    assert.equal(await hostGame.getAttribute("href"), bookmark("partida/" + room));
    await activate(hostGame);
    await expectFrame("partida/" + room, "Midway room");
    await checkBars();
    const roomUrl = page.url();
    await checkRoomLinks(page, origin, state, mobile, activate, openGames);
    await page.goto(roomUrl);
    await expectFrame("partida/" + room, "Midway room");
    const retry = page.getByRole("button", { name: "Retry", exact: true });
    const change = page.getByRole("button", { name: "Change account" });
    const denied = page.getByText("This game is unavailable for your account.");
    const assertPrivateViewCleared = async () => {
      assert.equal(await frame.getAttribute("src"), null);
      assert.equal(await page.locator("[data-games-list] a").count(), 0);
      assert.equal(await page.locator("[data-pilot-email]").textContent(), "");
    };

    // A failed logout must revalidate the bookmarked room before restoring it.
    state.logoutStatus = 503;
    await activate(top);
    await toggleMenu(page);
    await activate(page.getByRole("button", { name: "Sign Out" }));
    await expectFrame("partida/" + room, "Midway room");
    assert.equal(page.url(), roomUrl);

    // The game client reloads its parent on session loss.
    await context.clearCookies();
    await page.reload();
    await page.getByRole("dialog", { name: "Sign in" }).waitFor();
    await assertPrivateViewCleared();
    const beforeRecovery = state.frames.length;
    await signIn(page, "other");
    await denied.waitFor();
    await assertLayout(page);
    await activate(retry);
    await denied.waitFor();
    assert.equal(state.frames.length, beforeRecovery);
    assert.equal(page.url(), roomUrl);
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname === base + "api/access"),
      activate(change)
    ]);
    await denied.waitFor();
    assert.equal(await frame.getAttribute("src"), null);
    assert.equal(page.url(), roomUrl);
    // The response can fail even when the server has already ended the session.
    state.logoutCommitted = true;
    await activate(change);
    await page.getByRole("dialog", { name: "Sign in" }).waitFor();
    await assertPrivateViewCleared();
    state.logoutStatus = null;
    await signIn(page, "host", assertPrivateViewCleared);
    await expectFrame("partida/" + room, "Midway room");
    assert.equal(page.url(), roomUrl);
    assert.equal(state.frames.length, beforeRecovery + 1);
    // Drop the session while a previously authorized response is in transit.
    // No peer notification is sent when the browser expires the cookie.
    for (const hash of ["#my-games", bookmark("partida/" + room)]) {
      const received = Promise.withResolvers();
      const release = Promise.withResolvers();
      const frames = state.frames.length;
      state.holdList = () => {
        received.resolve();
        return release.promise;
      };
      try {
        await navigate(page, hash);
        await received.promise;
        await context.clearCookies();
      } finally {
        state.holdList = null;
        release.resolve();
      }
      if (hash === "#my-games") {
        await page.locator("[data-pilot-error]").filter({ hasText: "Your session expired." }).waitFor({ state: "attached" });
        await assertPrivateViewCleared();
        await activate(retry);
      } else {
        await page.getByRole("dialog", { name: "Sign in" }).waitFor();
        await assertPrivateViewCleared();
      }
      assert.equal(state.frames.length, frames);
      await signIn(page, "host");
      if (hash === "#my-games") {
        await hostGame.waitFor();
        assert.equal(new URL(page.url()).hash, hash);
      } else {
        await expectFrame("partida/" + room, "Midway room");
      }
    }
    await navigate(page, bookmark("partida/" + privateRoom));
    await expectFrame("partida/" + privateRoom, "Midway room");

    const other = await context.newPage();
    await navigate(other, "#my-games");
    await other.getByRole("link", { name: /Midway · Multiplayer · United States/ }).waitFor();
    await toggleMenu(other);
    await activate(other.getByRole("button", { name: "Sign Out" }));
    await page.getByRole("dialog", { name: "Sign in" }).waitFor();
    assert.equal(await frame.getAttribute("src"), null);
    await other.waitForURL("**/#scenarios-title");
    await toggleMenu(other);
    await activate(link(other, "Sign In"));
    await signIn(other, "guest");
    await other.getByText("Join a multiplayer game through a host’s invitation.").waitFor();
    await page.getByText("This game is unavailable for your account.").waitFor();
    assert.equal(await frame.getAttribute("src"), null);
    assert.equal(await other.getByRole("link", { name: /United States/ }).count(), 0);
    const guestGame = other.getByRole("link", { name: /Midway · Multiplayer · Japan/ });
    assert.equal(await guestGame.getAttribute("href"), bookmark("partida/" + room));
    await page.bringToFront();
    const token = "1".repeat(64);
    for (const kind of ["invite", "return"]) {
      await page.goto(shared(origin, room, kind, token));
      await game.getByRole("heading", { name: "Midway room" }).waitFor();
      assert.equal(page.url(), origin + "/" + bookmark("partida/" + room));
      assert.equal(await frame.getAttribute("src"), null);
      assert.ok(await game.locator("body").evaluate((_, fragment) => location.hash === fragment, `#${kind}=${token}`));
      if (kind === "invite") await checkBars();
      await openGames(page);
    }
    const invalidLink = shared(origin, room, "invite", token) + "&return=" + token;
    await page.goto(invalidLink);
    await play.waitFor();
    assert.ok(await frame.isHidden());
    await navigate(page, "#my-games");
    await activate(page.getByRole("link", { name: /Midway · Multiplayer · Japan/ }));
    await expectFrame("partida/" + room, "Midway room");
    assert.ok(state.modes.some(modes => modes.join() === "demo"));
    await assertLayout(page);
    state.unavailable = true;
    await page.reload();
    await denied.waitFor();
    await openGames(page);
    const empty = page.getByText("No games are available for this account right now.");
    await empty.waitFor();
    assert.equal(await page.locator("[data-games-list] a").count(), 0);
    state.unavailable = false;
    await activate(retry);
    await activate(page.getByRole("link", { name: /Midway · Multiplayer · Japan/ }));
    await expectFrame("partida/" + room, "Midway room");
    state.listStatus = 403;
    await page.reload();
    await denied.waitFor();
    state.listStatus = 200;
    await activate(retry);
    await expectFrame("partida/" + room, "Midway room");
    await openGames(page);
    await activate(change);
    await signIn(page, "other");
    await empty.waitFor();
    await activate(change);
    await signIn(page, "guest");
    await activate(page.getByRole("link", { name: /Midway · Multiplayer · Japan/ }));
    await expectFrame("partida/" + room, "Midway room");

    for (const accessPatch of [{ scenarioId: "other" }, { publicDemo: true }, { pilotLogin: true },
      { publicPayments: false }, { accountSession: false }, { modes: ["local"] }]) {
      state.accessPatch = accessPatch;
      await page.reload();
      await page.getByText("The game service does not match this scenario.").waitFor();
      assert.equal(await frame.getAttribute("src"), null);
    }
    state.accessPatch = {};
    state.omitView = true;
    await page.reload();
    await page.getByText("The game service does not match this scenario.").waitFor();
    state.omitView = false;
    state.badList = true;
    await navigate(page, "#my-games");
    await page.getByText(/couldn’t load your games/).waitFor();
    assert.equal(await page.locator("[data-games-list] a").count(), 0);
    state.badList = false;
    state.listStatus = 409;
    await navigate(page, bookmark("partida/" + room));
    await page.getByText(/requires a different scenario revision/).waitFor();
    state.listStatus = 200;
    state.redirectAccess = true;
    await page.reload();
    await page.getByText("We couldn’t verify access to this game.").waitFor();
    state.redirectAccess = false;
    const frameCount = state.frames.length;
    await navigate(page, "#play=" + encodeURIComponent(foreign + target("partida/" + room)));
    await play.waitFor();
    assert.equal(await frame.getAttribute("src"), null);
    assert.equal(state.frames.length, frameCount);

    await navigate(page, "?pack=complete#welcome-pack-subscribe");
    await page.getByText("Subscriptions are currently unavailable.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Subscribe with PayPal" }).count(), 0);
    await assertLayout(page);
    await page.goto(origin + "/policies.html#privacy");
    await page.getByText(/Sales and optional third-party tools are currently unavailable/).waitFor();
    await assertLayout(page);
    await toggleMenu(page);
    await activate(page.getByRole("button", { name: "Sign Out" }));
    await toggleMenu(page);
    await link(page, "Sign In").waitFor();
    await navigate(page, "#midway-demo");
    await page.getByRole("dialog", { name: "Sign in" }).waitFor();
    assert.equal(await frame.getAttribute("src"), null);
    assert.ok(state.accesses.includes(query) && state.accesses.includes(""));
    assert.ok(state.viewChecks.length > 0 && state.viewChecks.every(Boolean));
    assert.deepEqual(state.problems, []);
    assert.deepEqual(unexpected, []);
    t.diagnostic(`${new URL(origin).hostname}, ${mobile ? "320px touch" : "1440px keyboard"}: host and guest, room links, account changes, service errors, policies and local assets`);
  } finally {
    await context.close();
  }
}

test("the selected Midway Website files work unchanged at two HTTPS origins", async t => {
  const scratch = process.env.L02_SCRATCH;
  assert.ok(scratch && path.isAbsolute(scratch), "Set L02_SCRATCH to an absolute temporary directory");
  const dir = fs.mkdtempSync(path.join(scratch, "website-install-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const installed = path.join(dir, "Website");
  const files = install(installed);
  const key = path.join(dir, "key.pem");
  const cert = path.join(dir, "cert.pem");
  execFileSync(process.env.OPENSSL_BIN || "openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", key, "-out", cert],
  { stdio: "ignore" });
  const tls = { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
  const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
  t.after(() => browser.close());
  for (const [host, mobile] of [["127.0.0.1", false], ["localhost", true]]) {
    await t.test(mobile ? "Mobile touch" : "Desktop mouse and keyboard", { timeout: 120000 }, async test => {
      await checkOrigin(test, browser, await serve(test, tls, host, installed, files), mobile);
    });
  }
});
