"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const origin = "https://games.invalid";
const catalog = [
  { id: "alpha", title: "Test A", launchBase: "a/", summary: "Fixture A" },
  { id: "beta", title: "Test B", launchBase: "b/", summary: "Fixture B" }
];
const id = "a".repeat(24);
const hash = target => "#play=" + encodeURIComponent(target);
const gameA = { id, scenarioId: "alpha", mode: "ai", phase: "play" };
const gameB = { id, scenario: { id: "beta", version: 2, ruleset: "test", rulesVersion: 1 }, mode: "pvp" };
let browser;
before(async () => { browser = await chromium.launch({ executablePath: process.env.CHROME_BIN }); });
after(async () => { await browser?.close(); });

async function website(t, { kind = "multi", initial = "", signedIn = true } = {}) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  context.setDefaultTimeout(4000);
  const page = await context.newPage();
  const errors = [];
  context.on("weberror", event => errors.push(event.error().message));
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, []);
  });
  const pilot = kind === "multi" || kind === "pilot";
  const root = pilot ? "/pilot/web/" : "/";
  const state = {
    signedIn, games: kind === "multi" ? [gameA, gameB] : [{ id, mode: "demo", side: "us" }],
    requests: [], frames: [], modes: { alpha: ["demo", "ai"], beta: ["demo"] }
  };
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    if (url.origin !== origin) return route.abort();
    const js = body => route.fulfill({ contentType: "text/javascript", body });
    if (p === root + "pilot-settings.js") {
      return js("export const midwayPilot=" + pilot + "; export const scenarioPlay=" + (kind === "multi") +
        "; export const publicMidwayOrigin=" + JSON.stringify(kind === "public" ? origin : null) + ";");
    }
    if (p === root + "scenarios.js" && kind === "multi") return js("export const scenarios=" + JSON.stringify(catalog));
    if (p.startsWith(root)) {
      const file = p.slice(root.length) || "index.html";
      if (/^(index\.html|styles\.css|[a-z-]+\.js)$/.test(file)) {
        const source = path.join(__dirname, "..", file);
        if (fs.existsSync(source)) return route.fulfill({ path: source });
      }
    }
    if (p.includes("/api/")) {
      state.requests.push(p + url.search);
      if (p.endsWith("/api/access")) {
        const scenarioId = p === "/pilot/a/api/access" ? "alpha" : p === "/pilot/b/api/access" ? "beta" : undefined;
        if (scenarioId && state.beforeAccess) await state.beforeAccess(scenarioId);
        return route.fulfill({ json: {
          scenarioId: scenarioId && (state.override || scenarioId), publicDemo: kind === "public", pilotLogin: false,
          supabaseLogin: true, accountSession: state.signedIn && !state.unverified, signedIn: state.signedIn,
          modes: state.modes[scenarioId] || ["demo"]
        } });
      }
      if (p.endsWith("/api/partidas")) return route.fulfill({ status: state.status || 200, json: { games: state.games } });
      if (p.includes("/api/access/email/")) {
        if (p.endsWith("/verify")) state.signedIn = true;
        if (p.endsWith("/logout")) state.signedIn = false;
        return route.fulfill({ json: {} });
      }
      return route.fulfill({ status: 404 });
    }
    if (route.request().isNavigationRequest()) {
      state.frames.push(p + url.search);
      return route.fulfill({ contentType: "text/html", body: "<p>Simulated Core</p>" });
    }
    return route.fulfill({ status: 404 });
  });
  await page.goto(origin + root + initial);
  await page.locator("[data-keep-essential]").first().click();
  await page.locator(".scenario-grid article").first().waitFor({ state: "attached" });
  const navigate = value => page.evaluate(value => { location.hash = value; }, value);
  const play = scenario => page.locator('[data-scenario-id="' + scenario + '"]').click();
  async function frame(target) {
    await page.waitForFunction(url => document.querySelector("[data-demo-frame]").src === url, origin + target);
    assert.equal(new URL(page.url()).hash, hash(target));
  }
  return { page, state, navigate, play, frame };
}

test("Play scopes modes per service and Welcome Pack Demo stays a demo", async t => {
  const { page, play, navigate, frame, state } = await website(t);
  await play("alpha");
  await frame("/pilot/a/?scenarioId=alpha");
  await navigate("#scenarios-title");
  await play("beta");
  await frame("/pilot/b/demo?scenarioId=beta");
  assert.ok(state.requests.includes("/pilot/b/api/access?scenarioId=beta"));
  await navigate("#welcome-pack");
  await page.locator('[data-pack-scenario="alpha"] button').click();
  await frame("/pilot/a/demo?scenarioId=alpha");
});

test("wrong service, denied mode and crossed links cannot open a frame", async t => {
  const { page, state, play, navigate } = await website(t);
  state.override = "alpha";
  await play("beta");
  await page.getByText(/does not match/).waitFor();
  state.override = null;
  state.modes.beta = [];
  await play("beta");
  await page.getByText(/cannot access/).waitFor();
  await navigate(hash("/pilot/a/?scenarioId=beta"));
  await page.waitForLoadState("networkidle");
  assert.deepEqual(state.frames, []);
  assert.equal(await page.locator("[data-demo-frame]").getAttribute("src"), null);
});

test("a delayed Play cannot replace a newer selection", async t => {
  const { state, play, frame, page } = await website(t);
  const pending = Promise.withResolvers();
  state.beforeAccess = key => key === "alpha" ? pending.promise : undefined;
  await play("alpha");
  await play("beta");
  await frame("/pilot/b/demo?scenarioId=beta");
  pending.resolve();
  await page.waitForLoadState("networkidle");
  assert.deepEqual(state.frames, ["/pilot/b/demo?scenarioId=beta"]);
});

async function submitCode(page) {
  const modal = page.locator("[data-play-login]");
  await modal.locator('input[type=email]').fill("test@example.invalid");
  await modal.locator(".play-login-form button[type=submit]").click();
  await modal.locator("input[autocomplete=one-time-code]").fill("123456");
  await modal.locator(".play-login-form button[type=submit]").click();
}

test("OTP resumes the selected scenario and rechecks its permissions", async t => {
  const { page, state, play, frame } = await website(t, { signedIn: false });
  await play("beta");
  await submitCode(page);
  await frame("/pilot/b/demo?scenarioId=beta");
  assert.ok(state.requests.includes("/pilot/b/api/access/email/verify"));
  assert.equal(state.requests.filter(p => p === "/pilot/b/api/access?scenarioId=beta").length, 2);
});

test("OTP without a verified account session grants neither Play nor My Games", async t => {
  const { page, state, play } = await website(t, { signedIn: false });
  state.unverified = true;
  await play("alpha");
  await submitCode(page);
  await page.getByText(/couldn’t verify your session/).waitFor();
  assert.deepEqual(state.frames, []);
  assert.equal(await page.locator("[data-games-list] a").count(), 0);
});

test("My Games uses room identity even for identical IDs, and a sponsored guest may return after reload", async t => {
  const { page, navigate, state, frame } = await website(t);
  state.games.push({ id }, { id, scenarioId: "unknown" }, { ...gameB, scenarioId: "alpha" });
  await navigate("#my-games");
  await page.getByText("Some games are unavailable.").waitFor();
  const links = page.locator("[data-games-list] a");
  assert.equal(await links.count(), 2);
  assert.match(await links.first().textContent(), /Test A/);
  assert.match(await links.last().textContent(), /Test B/);
  assert.equal(await links.first().getAttribute("href"), hash("/pilot/a/partida/" + id + "?scenarioId=alpha"));
  const target = "/pilot/b/partida/" + id + "?scenarioId=beta";
  await links.last().click();
  await frame(target);
  await page.reload();
  await frame(target);
  state.games = [gameA];
  await page.reload();
  await page.getByText(/unavailable for your account/).waitFor();
  assert.equal(await page.locator("[data-demo-frame]").getAttribute("src"), null);
});

test("session expiry clears the list and an incompatible room never opens", async t => {
  const { page, navigate, state } = await website(t, { initial: "#my-games" });
  await page.locator("[data-games-list] a").first().waitFor();
  state.status = 409;
  await navigate(hash("/pilot/b/partida/" + id + "?scenarioId=beta"));
  await page.getByText(/different scenario revision/).waitFor();
  state.status = 401;
  await navigate("#my-games");
  await page.getByText(/session expired/).waitFor();
  assert.equal(await page.locator("[data-games-list] a").count(), 0);
  assert.deepEqual(state.frames, []);
});

test("two tabs on the same account keep their own room across simultaneous reloads", async t => {
  const a = "/pilot/a/partida/" + id + "?scenarioId=alpha";
  const b = "/pilot/b/partida/" + id + "?scenarioId=beta";
  const { page, state, frame } = await website(t, { initial: hash(a) });
  const second = await page.context().newPage();
  await second.goto(origin + "/pilot/web/" + hash(b));
  const checkSecond = () => second.waitForFunction(url => document.querySelector("iframe").src === url,
    origin + b, { timeout: 4000 });
  await Promise.all([frame(a), checkSecond()]);
  state.games.reverse();
  await Promise.all([page.reload(), second.reload()]);
  await Promise.all([frame(a), checkSecond()]);
  assert.equal(new URL(second.url()).hash, hash(b));
  await second.close();
});

test("signing out invalidates pending re-entry checks", async t => {
  const { page, state, navigate } = await website(t, { initial: "#my-games" });
  await page.locator("[data-games-list] a").first().waitFor();
  const started = Promise.withResolvers();
  const pending = Promise.withResolvers();
  state.beforeAccess = () => {
    started.resolve();
    return pending.promise;
  };
  await navigate(hash("/pilot/a/partida/" + id + "?scenarioId=alpha"));
  await started.promise;
  await page.locator("[data-pilot-logout]").click();
  await page.waitForURL("**/#scenarios-title");
  pending.resolve();
  await page.waitForLoadState("networkidle");
  assert.deepEqual(state.frames, []);
  assert.equal(await page.locator("[data-games-list] a").count(), 0);
  assert.equal(await page.locator("[data-play-login]").isVisible(), false);
});

test("old public Midway service, room bookmarks and demo link still work", async t => {
  const { page, play, frame, navigate } = await website(t, { kind: "public" });
  await play("midway-1942");
  await frame("/play/midway/demo?scenarioId=midway-1942");
  const target = "/play/midway/partida/" + id;
  await navigate(hash(target));
  await page.waitForFunction(url => document.querySelector("iframe").src === url, origin + target + "?scenarioId=midway-1942");
  await navigate("#midway-demo");
  await page.waitForFunction(url => document.querySelector("iframe").src === url, origin + "/play/midway/demo");
});

test("ordinary private pilot keeps its direct Midway links", async t => {
  const { page } = await website(t, { kind: "pilot", initial: "#my-games" });
  const link = page.locator("[data-games-list] a");
  await link.waitFor();
  assert.equal(await link.getAttribute("href"), origin + "/pilot/partida/" + id + "?scenarioId=midway-1942");
  assert.equal(await page.locator("[data-midway-demo]").getAttribute("href"), origin + "/pilot/demo");
});

test("static anonymous demo needs no account or service", async t => {
  const { page, state } = await website(t, { kind: "static", initial: "#midway-demo" });
  assert.equal(await page.locator("iframe").getAttribute("src"), "/proyectos/midway/");
  assert.deepEqual(state.requests, []);
});
