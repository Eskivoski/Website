"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { chromium, firefox } = require("playwright");

assert.ok(process.env.H06_CORE_DIR && process.env.LIBRARY_DIR,
  "Set H06_CORE_DIR and LIBRARY_DIR to the published H06 Core and compatible Library checkouts");
const website = path.resolve(__dirname, "..");
assert.equal(path.resolve(process.env.WEBSITE_DIR || website), website, "Point WEBSITE_DIR at this Website checkout");
process.env.WEBSITE_DIR = website;
const core = path.resolve(process.env.H06_CORE_DIR);
const { historicalPilot, air } = require(path.join(core, "tests/fixtures/h06/pilot.cjs"));
const { api, frame, submit } = require(path.join(core, "tests/fixtures/t07/browser.cjs"));
const midway = "midway-1942";
const hash = target => "#play=" + encodeURIComponent(target);
const scenarios = [
  { id: midway, title: "Midway", prefix: "", create: "#new-room button",
    lobby: "#game-mode", saved: "#game-area", label: /Midway · Multiplayer · United States/ },
  { id: air, title: "Battle of Britain", prefix: "/britain", create: "[data-historical-create]",
    lobby: "[data-historical-create]", saved: ".band", label: /Battle of Britain · Local · Royal Air Force/ }
];

async function focused(locator) {
  await locator.waitFor();
  assert.ok(await locator.evaluate(node => document.activeElement === node), "Expected focus on " + locator);
}

async function noOverflow(page) {
  assert.ok(await page.locator("main").evaluate(node => node.scrollWidth <= node.clientWidth + 1),
    "Website main content overflows");
}

async function list(page, games) {
  const links = page.locator("[data-games-list] a");
  await page.waitForFunction(count => {
    const status = document.querySelector("[data-games-status]");
    return status.textContent !== "Loading your games…" &&
      document.querySelectorAll("[data-games-list] a").length === count;
  }, games.length);
  assert.deepEqual((await links.evaluateAll(nodes => nodes.map(node => node.hash))).sort(),
    games.map(game => game.hash).sort());
  for (const game of games) {
    assert.equal(await page.getByRole("link", { name: game.label }).getAttribute("href"), game.hash);
  }
}

async function saveScreenshot(page, name) {
  if (!process.env.V04_OUTPUT) return;
  fs.mkdirSync(process.env.V04_OUTPUT, { recursive: true });
  await page.screenshot({ path: path.join(process.env.V04_OUTPUT, name + ".png") });
}

test("Website Play and My Games use current rooms and permissions from published Core", { timeout: 90000 }, async t => {
  const firefoxRun = process.env.WEBSITE_BROWSER === "firefox";
  const browser = firefoxRun ? await firefox.launch() : await chromium.launch({ executablePath: process.env.CHROME_BIN });
  t.after(() => browser.close());
  const errors = [];
  t.after(() => assert.deepEqual(errors, [], "Uncaught browser errors"));
  t.diagnostic(`${browser.browserType().name()} ${browser.version()}`);

  for (const mobile of [false, true]) {
    const p = await historicalPilot(t);
    const width = mobile ? 320 : 1440;
    const context = await browser.newContext({
      locale: "en-US", serviceWorkers: "block", viewport: { width, height: mobile ? 844 : 900 },
      hasTouch: mobile, ...(!firefoxRun && { isMobile: mobile })
    });
    context.setDefaultTimeout(10000);
    context.on("weberror", event => errors.push(event.error().message));
    await context.route("**/*", route => new URL(route.request().url()).origin === p.origin
      ? route.continue() : route.abort());
    try {
      const page = await context.newPage();
      const view = frame(page);
      const iframe = page.locator("[data-demo-frame]");
      const heading = page.getByRole("heading", { name: "Play", exact: true });
      const profile = page.getByRole("heading", { name: "My Games" });
      const activate = locator => mobile ? locator.tap() : locator.press("Enter");
      async function signIn() {
        const dialog = page.getByRole("dialog", { name: "Sign in" });
        await dialog.getByRole("textbox", { name: "Email" }).fill("host@example.test");
        await dialog.getByRole("button", { name: "Sign In" }).click();
        await dialog.getByRole("textbox", { name: "One-time code" }).fill("123456");
        await dialog.getByRole("button", { name: "Verify Code" }).click();
      }

      async function returnToGames(game) {
        if (game.id === air) {
          await activate(view.getByRole("link", { name: "My games" }));
        } else {
          if (mobile) await page.getByRole("button", { name: "Menu" }).tap();
          await activate(page.getByRole("link", { name: "My Games" }));
        }
        await page.waitForURL(p.home() + "#my-games");
        await focused(profile);
      }
      await page.goto(p.home());
      await page.locator("[data-keep-essential]").first().click();
      const games = [];

      for (const scenario of scenarios) {
        const base = p.basePath + scenario.prefix;
        const query = "?scenarioId=" + scenario.id;
        const play = page.getByRole("button", { name: "Play: " + scenario.title, exact: true });
        if (games.length) await activate(page.getByRole("link", { name: "Browse Scenarios" }));
        await activate(play);
        if (!games.length) await signIn();
        await page.waitForURL(p.home() + hash(base + "/" + query));
        await view.locator(scenario.lobby).waitFor();
        await focused(heading);
        assert.equal(await iframe.getAttribute("title"), scenario.title + " game");
        await noOverflow(page);
        if (!mobile) {
          await page.keyboard.press("Tab");
          await focused(page.getByRole("link", { name: "Back to Scenarios" }));
          await page.keyboard.press("Tab");
          await focused(iframe);
        }
        if (scenario.id === midway) {
          await view.locator("#game-mode").selectOption("pvp");
          await view.locator("#lobby-side").selectOption("us");
        }
        const { result } = await submit(page, base + "/api/partidas", view.locator(scenario.create), 201);
        assert.equal(result.scenario.id, scenario.id);
        const target = base + "/partida/" + result.id + query;
        games.push({ ...scenario, hash: hash(target), target, state: base + "/api/partida/" + result.id + "/estado" + query });
        await page.waitForURL(p.home() + hash(target));
        await view.locator(scenario.saved).waitFor();
        await returnToGames(scenario);
        assert.equal(await iframe.getAttribute("src"), null);
        await list(page, games);
        await noOverflow(page);
      }
      await saveScreenshot(page, "my-games-" + width);

      const [naval, historical] = games;
      for (const game of games) {
        await activate(page.getByRole("link", { name: game.label }));
        await view.locator(game.saved).waitFor();
        assert.equal(await iframe.getAttribute("src"), p.origin + game.target);
        await page.reload();
        await view.locator(game.saved).waitFor();
        assert.equal(await iframe.getAttribute("src"), p.origin + game.target);
        await focused(heading);
        await returnToGames(game);
        await list(page, games);
      }

      // Revoke only RAF in the disposable authorization store.
      const grant = p.host.subscriptions[air];
      p.host.subscriptions[air] = { status: "revoked" };
      p.saveStore();
      try {
        await page.reload();
        await list(page, [naval]);
        await page.goto(p.home() + historical.hash);
        await page.getByRole("status").filter({ hasText: "This game is unavailable for your account." }).waitFor();
        assert.equal(await iframe.getAttribute("src"), null);
        assert.equal(await iframe.isHidden(), true);
        await noOverflow(page);
        await api(page, p, historical.state, 403);
        await api(page, p, naval.state);
      } finally {
        p.host.subscriptions[air] = grant;
        p.saveStore();
      }

      await page.goto(p.home() + naval.hash);
      await view.locator(naval.saved).waitFor();
      const other = await context.newPage();
      await other.goto(p.home() + "#my-games");
      await list(other, games);
      if (mobile) await other.getByRole("button", { name: "Menu" }).tap();
      const logout = other.getByRole("button", { name: "Sign Out" });
      await activate(logout);
      await page.getByRole("dialog", { name: "Sign in" }).waitFor();
      assert.equal(page.url(), p.home() + naval.hash);
      assert.equal(await iframe.getAttribute("src"), null);
      assert.equal(await iframe.isHidden(), true);
      await api(page, p, p.basePath + "/api/partidas", 401);
      assert.equal(await page.locator("[data-games-list] a").count(), 0);
      await signIn();
      await view.locator(naval.saved).waitFor();
      assert.equal(await iframe.getAttribute("src"), p.origin + naval.target);
      assert.equal(page.url(), p.home() + naval.hash);
      await returnToGames(naval);
      await list(page, games);
      t.diagnostic(`${p.basePath}, ${width}px, ${mobile ? "touch" : "keyboard"}: both rooms, saved links, bookmarks, scoped revocation, cross-tab logout and same-room sign-in`);
    } finally {
      await context.close();
    }
  }
});
