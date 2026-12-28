"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { test, before, after } = require("node:test");
const { chromium, firefox } = require("playwright");

const source = path.resolve(__dirname, "..");
const midway = { id: "midway-1942", version: 1, ruleset: "aeronaval.midway", rulesVersion: 1 };
const circuit = { id: "t05a-circuit", version: 1, ruleset: "test.air-navigation", rulesVersion: 1 };
const britain = { id: "battle-of-britain-1940", version: 1, ruleset: "air.sector", rulesVersion: 1 };
const midwayRoom = { id: "a".repeat(24), scenario: midway, mode: "ai", side: "us", phase: "play" };
const circuitRoom = { id: "b".repeat(24), scenario: circuit, mode: "local", side: "luna", phase: "play" };
const britainRoom = { id: midwayRoom.id, scenario: britain, mode: "local", side: "raf", phase: "play" };
const bookmark = target => "#play=" + encodeURIComponent(target);
let root, browser;

function stage(script, target) {
  return spawnSync(process.execPath, [path.join(source, "scripts", script), target],
    { cwd: root, encoding: "utf8" });
}

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "family-pilot-"));
  for (const [script, directory] of [["stage-family-pilot.cjs", "family"], ["stage-midway-pilot.cjs", "midway"],
    ["stage-historical-pilot.cjs", "historical"]]) {
    const result = stage(script, path.join(root, directory));
    assert.equal(result.status, 0, result.stderr);
  }
  browser = process.env.WEBSITE_BROWSER === "firefox"
    ? await firefox.launch()
    : await chromium.launch({
      executablePath: process.env.CHROME_BIN, ignoreDefaultArgs: ["--disable-back-forward-cache"]
    });
});

after(async () => {
  await browser?.close();
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

test("staging copies only the deployable Website and refuses to replace an existing path", () => {
  for (const directory of ["family", "midway", "historical"]) {
    const destination = path.join(root, directory);
    assert.deepEqual(fs.readFileSync(path.join(destination, "scenarios.js")),
      fs.readFileSync(path.join(source, "scenarios.js")));
    assert.equal(fs.existsSync(path.join(destination, "scripts")), false);
    assert.equal(fs.existsSync(path.join(destination, "fixtures")), false);
  }
  for (const size of [443, 886]) {
    const name = `scenario-glider-circuit-${size}.png`;
    assert.deepEqual(fs.readFileSync(path.join(root, "family", "assets/artwork/cards", name)),
      fs.readFileSync(path.join(source, "fixtures/family-pilot", name)));
    assert.equal(fs.existsSync(path.join(root, "midway", "assets/artwork/cards", name)), false);
    assert.equal(fs.existsSync(path.join(root, "historical", "assets/artwork/cards", name)), false);
  }
  const existing = path.join(root, "existing");
  fs.mkdirSync(existing);
  assert.notEqual(stage("stage-family-pilot.cjs", existing).status, 0);
  assert.deepEqual(fs.readdirSync(existing), []);
  fs.writeFileSync(path.join(existing, "keep.txt"), "preserve");
  assert.notEqual(stage("stage-family-pilot.cjs", existing).status, 0);
  assert.deepEqual(fs.readdirSync(existing), ["keep.txt"]);
  assert.equal(fs.readFileSync(path.join(existing, "keep.txt"), "utf8"), "preserve");
  assert.notEqual(stage("stage-historical-pilot.cjs", existing).status, 0);
  assert.deepEqual(fs.readdirSync(existing), ["keep.txt"]);
  assert.equal(fs.readFileSync(path.join(existing, "keep.txt"), "utf8"), "preserve");
});

const types = new Map([[".js", "text/javascript"], [".css", "text/css"], [".html", "text/html"],
  [".png", "image/png"], [".woff2", "font/woff2"], [".ico", "image/x-icon"], [".jpg", "image/jpeg"],
  [".webp", "image/webp"]]);

// Serve the generated files over loopback. Only the Core HTTP contract is
// simulated here. There are no browser interceptions or altered Website files.
async function pilot(t, { directory = "family", base = "/pilot", initial = "", signedIn = true, viewport } = {}) {
  const state = { signedIn, circuitModes: ["local"], britainModes: ["local"], games: [], requests: [],
    frames: [], view: "session-one" };
  const webPath = base + "/web/";
  const fixture = path.join(root, directory);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const pathname = url.pathname;
    const json = (status, data, headers) => res.writeHead(status, { ...headers, "Content-Type": "application/json" })
      .end(JSON.stringify(data));
    if (pathname.startsWith(webPath)) {
      const file = path.resolve(fixture, pathname.slice(webPath.length) || "index.html");
      const type = types.get(path.extname(file));
      if (!file.startsWith(fixture + path.sep) || !type || !fs.existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": type }).end(fs.readFileSync(file));
      return;
    }

    const relative = pathname.slice(base.length);
    const familyPath = ["/circuit/", "/britain/"].find(prefix => relative.startsWith(prefix));
    const scenario = familyPath === "/circuit/" ? circuit : familyPath === "/britain/" ? britain : midway;
    const selected = url.searchParams.get("scenarioId");
    const modes = scenario === circuit ? state.circuitModes : scenario === britain ? state.britainModes : ["ai", "demo"];
    if (relative.includes("/api/")) {
      const view = req.headers["x-midway-view"];
      state.requests.push({ path: relative + url.search, method: req.method, view });
      if (req.headers["x-midway"] !== "1") return json(403, { error: "header" });
      if ((familyPath || selected !== null) && selected !== scenario.id) return json(404, { error: "scenario" });
      if (view && view !== state.view) return json(401, { error: "session changed" });
      if (relative.endsWith("/api/access")) {
        return json(200, {
          scenarioId: scenario === circuit ? state.circuitIdentity ?? circuit.id :
            scenario === britain ? state.britainIdentity ?? britain.id : midway.id,
          supabaseLogin: true, signedIn: state.signedIn, accountSession: state.signedIn,
          publicDemo: false, publicPayments: true, pilotLogin: false, modes: state.signedIn ? modes : []
        }, state.signedIn ? { "X-Midway-View": state.view } : {});
      }
      if (req.method === "POST") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const data = JSON.parse(body);
        if (relative === "/api/access/email/send" && data.email === "luna@example.test") return json(200, {});
        if (relative === "/api/access/email/verify" && data.email === "luna@example.test" && data.token === "123456") {
          state.signedIn = true;
          return json(200, {});
        }
        if (relative === "/api/access/email/logout") {
          state.signedIn = false;
          return json(200, {});
        }
        if (relative.endsWith("/api/partidas") && state.signedIn && req.headers["x-midway-view"] === state.view &&
            data.scenarioId === scenario.id && modes.includes(data.mode)) {
          const room = scenario === circuit ? circuitRoom : scenario === britain ? britainRoom : midwayRoom;
          state.games.push(room);
          return json(201, { id: room.id, scenario });
        }
        return json(403, { error: "access" });
      }
      if (relative === "/api/partidas") {
        if (!state.signedIn || state.switchSessionOnList || view !== state.view) {
          return json(401, { error: "session" });
        }
        const games = state.games;
        if (state.beforeList) await state.beforeList();
        return json(200, { games });
      }
      return json(404, { error: "missing" });
    }
    if (selected !== scenario.id || !state.signedIn) return res.writeHead(404).end();
    state.frames.push(pathname + url.search);
    const api = base + (familyPath || "/") + "api/";
    const roomBase = base + (familyPath || "/") + "partida/";
    res.writeHead(200, { "Content-Type": "text/html" });
    if (relative.includes("/partida/")) {
      return res.end(`<a href="${webPath}#my-games" target="_top">Return to My Games</a>`);
    }
    if (relative.endsWith("/demo")) return res.end("<p>Test demo</p>");
    res.end(`<button id="create">Create test room</button><script>
      document.querySelector("#create").onclick = async () => {
        const checked = await fetch("${api}access?scenarioId=${scenario.id}", { headers: { "X-Midway": "1" } });
        const response = await fetch("${api}partidas?scenarioId=${scenario.id}", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Midway": "1",
            "X-Midway-View": checked.headers.get("X-Midway-View") },
          body: JSON.stringify({ scenarioId: "${scenario.id}", mode: "${familyPath ? "local" : "ai"}" })
        });
        if (!response.ok) return;
        const room = await response.json();
        parent.location.hash = "#play=" + encodeURIComponent("${roomBase}" + room.id + "?scenarioId=" + room.scenario.id);
      };
    </script>`);
  });
  const responses = new Set();
  server.prependListener("request", (_req, res) => {
    responses.add(res);
    res.once("finish", () => responses.delete(res));
    res.once("close", () => responses.delete(res));
  });
  async function listen(port) {
    server.listen(port, "127.0.0.1");
    await once(server, "listening", { signal: AbortSignal.timeout(5000) });
  }
  async function stop() {
    if (!server.listening) return;
    const closed = once(server, "close", { signal: AbortSignal.timeout(5000) });
    server.close();
    let interrupted = 0;
    // Chromium can leave open connections when a game frame is replaced.
    // Bound the drain, and fail if it interrupted real HTTP responses.
    const deadline = setTimeout(() => {
      interrupted = responses.size;
      server.closeAllConnections();
      t.diagnostic(`Closed lingering connections; interrupted responses: ${interrupted}`);
    }, 1000);
    try {
      await closed;
      assert.equal(interrupted, 0, "Pilot shutdown interrupted HTTP responses");
    } finally {
      clearTimeout(deadline);
    }
  }
  await listen(0);
  const { port } = server.address();
  const origin = "http://127.0.0.1:" + port;
  const context = await browser.newContext({ viewport });
  context.setDefaultTimeout(5000);
  const errors = [];
  context.on("weberror", event => errors.push(event.error().message));
  const page = await context.newPage();
  t.after(async () => {
    try {
      await context.close();
    } finally {
      await stop();
    }
    assert.deepEqual(errors, []);
  });
  await page.goto(origin + webPath + initial);
  await page.locator("[data-keep-essential]").first().click();
  const frame = page.locator("[data-demo-frame]");
  return {
    page, state, frame,
    async restart() {
      await stop();
      await listen(port);
    },
    navigate: hash => page.evaluate(hash => { location.hash = hash; }, hash),
    async expectFrame(target) {
      await page.waitForFunction(url => {
        const frame = document.querySelector("[data-demo-frame]");
        return frame.getAttribute("src") === url && frame.contentWindow.location.href === url &&
          frame.contentDocument.readyState === "complete";
      }, origin + target);
      assert.equal(new URL(page.url()).hash, bookmark(target));
    }
  };
}

test("the generated catalog plays both families and reopens their rooms in the same browser session", async t => {
  const { page, state, navigate, expectFrame } = await pilot(t, { signedIn: false });
  const midwayPath = "/pilot/?scenarioId=midway-1942";
  const circuitPath = "/pilot/circuit/?scenarioId=t05a-circuit";
  const midwaySaved = "/pilot/partida/" + midwayRoom.id + "?scenarioId=midway-1942";
  const circuitSaved = "/pilot/circuit/partida/" + circuitRoom.id + "?scenarioId=t05a-circuit";
  const cards = page.locator(".scenario-grid article");
  assert.equal(await cards.count(), 5);
  assert.equal(await page.locator("[data-pack-scenario]").count(), 4);
  const artwork = cards.last().locator("img");
  await artwork.scrollIntoViewIfNeeded();
  await page.waitForFunction(img => img.complete && img.naturalWidth > 0, await artwork.elementHandle());
  await page.getByRole("button", { name: "Play: Glider Circuit" }).click();
  const modal = page.locator("[data-play-login]");
  await modal.getByRole("textbox", { name: "Email" }).fill("luna@example.test");
  await modal.getByRole("button", { name: "Sign In" }).click();
  await modal.getByRole("textbox", { name: "One-time code" }).fill("123456");
  await modal.getByRole("button", { name: "Verify Code" }).click();
  await expectFrame(circuitPath);
  const create = page.frameLocator("[data-demo-frame]").getByRole("button", { name: "Create test room" });
  await create.click();
  await expectFrame(circuitSaved);
  await page.getByRole("link", { name: "Back to Scenarios" }).click();
  await page.getByRole("button", { name: "Play: Midway" }).click();
  await expectFrame(midwayPath);
  await create.click();
  await expectFrame(midwaySaved);
  await page.getByRole("link", { name: "My Games" }).click();
  await page.getByRole("link", { name: "Midway · Against the computer · United States · In progress" }).waitFor();
  state.games[0] = { ...circuitRoom, phase: "finished", side: "sol" };
  await navigate("#scenarios-title");
  await navigate("#my-games");
  const saved = page.getByRole("link", { name: "Glider Circuit · Local circuit · Sol · Finished" });
  assert.equal(await saved.getAttribute("href"), bookmark(circuitSaved));
  await saved.click();
  await expectFrame(circuitSaved);
  await page.reload();
  await expectFrame(circuitSaved);
  await navigate("#welcome-pack");
  await page.getByRole("button", { name: "Demo: Midway" }).click();
  await expectFrame("/pilot/demo?scenarioId=midway-1942");
  assert.deepEqual(state.frames, [circuitPath, circuitSaved, midwayPath, midwaySaved,
    circuitSaved, circuitSaved, "/pilot/demo?scenarioId=midway-1942"]);
  assert.ok(state.requests.some(request => request.path === "/api/access/email/verify"));
  assert.ok(state.requests.filter(request => request.path === "/api/partidas" && request.method === "GET")
    .every(request => request.view === "session-one"));
});

test("the generated pilot rejects crossed identities, wrong modes, revoked permission and a revoked session", async t => {
  const base = "/alternate";
  const { page, state, navigate, frame, expectFrame } = await pilot(t, { base });
  const circuitSaved = base + "/circuit/partida/" + circuitRoom.id + "?scenarioId=t05a-circuit";
  const playCircuit = page.getByRole("button", { name: "Play: Glider Circuit" });
  state.circuitIdentity = midway.id;
  await playCircuit.click();
  await page.getByText("The game service does not match this scenario.").waitFor();
  state.circuitIdentity = circuit.id;
  state.circuitModes = ["ai", "demo"];
  await playCircuit.click();
  await page.getByText("Your account cannot access this scenario.").waitFor();
  await page.goto(page.url().split("#")[0] + "?local=true" + bookmark(base + "/circuit/?scenarioId=t05a-circuit"));
  await page.getByText("This game is unavailable for your account.").waitFor();
  assert.equal(await frame.getAttribute("src"), null);

  state.circuitModes = ["local"];
  state.games = [midwayRoom];
  await navigate(bookmark(base + "/circuit/partida/" + circuitRoom.id + "?scenarioId=midway-1942"));
  await page.waitForURL(/midway-1942$/);
  assert.equal(await frame.getAttribute("src"), null);
  await navigate(bookmark(base + "/circuit/partida/" + midwayRoom.id + "?scenarioId=t05a-circuit"));
  await page.getByText("This game is unavailable for your account.").waitFor();
  assert.deepEqual(state.frames, []);

  state.games.push({ ...circuitRoom, mode: "ai" });
  await navigate(bookmark(circuitSaved));
  await page.getByText("This game is unavailable for your account.").waitFor();
  assert.equal(await frame.getAttribute("src"), null);
  state.games[1] = circuitRoom;
  await navigate("#scenarios-title");
  await navigate(bookmark(circuitSaved));
  await expectFrame(circuitSaved);
  state.circuitModes = [];
  await page.reload();
  await page.getByText("This game is unavailable for your account.").waitFor();
  assert.equal(await frame.getAttribute("src"), null);
  state.circuitModes = ["local"];
  state.switchSessionOnList = true;
  await page.reload();
  await page.getByText("We couldn’t verify access to this game.").waitFor();
  assert.equal(await frame.getAttribute("src"), null);
  state.signedIn = false;
  await page.reload();
  await page.locator("[data-play-login]").waitFor();
  assert.equal(await frame.getAttribute("src"), null);
  assert.equal(await page.locator("[data-games-list] a").count(), 0);
  assert.deepEqual(state.frames, [circuitSaved]);
});

test("the historical copy reuses the card and opens both saved rooms after a service restart", { timeout: 20000 }, async t => {
  const base = "/test/pilot";
  const { page, state, expectFrame, navigate, restart } = await pilot(t, { directory: "historical", base, signedIn: false });
  const britainLobby = `${base}/britain/?scenarioId=${britain.id}`;
  const britainSaved = `${base}/britain/partida/${britainRoom.id}?scenarioId=${britain.id}`;
  const midwaySaved = `${base}/partida/${midwayRoom.id}?scenarioId=${midway.id}`;
  const britainPlay = page.getByRole("button", { name: "Play: Battle of Britain" });
  const midwayLink = page.getByRole("link", { name: "Midway · Against the computer · United States · In progress" });
  const frame = page.frameLocator("[data-demo-frame]");
  assert.equal(await page.locator(".scenario-grid article").count(), 4);
  assert.equal(await britainPlay.count(), 1);
  assert.equal(await page.locator("[data-pack-scenario]").count(), 4);
  assert.equal(await page.locator('[aria-label="Demo: Battle of Britain"]').isDisabled(), true);
  assert.equal(await page.locator('[aria-label="Demo: Midway"]').isEnabled(), true);

  await britainPlay.click();
  const modal = page.locator("[data-play-login]");
  await modal.getByRole("textbox", { name: "Email" }).fill("luna@example.test");
  await modal.getByRole("button", { name: "Sign In" }).click();
  await modal.getByRole("textbox", { name: "One-time code" }).fill("123456");
  await modal.getByRole("button", { name: "Verify Code" }).click();
  await expectFrame(britainLobby);
  await frame.getByRole("button", { name: "Create test room" }).click();
  await expectFrame(britainSaved);
  await frame.getByRole("link", { name: "Return to My Games" }).click();
  const raf = page.getByRole("link", { name: "Battle of Britain · Local · Royal Air Force · In progress" });
  await raf.waitFor();
  assert.equal(await raf.getAttribute("href"), bookmark(britainSaved));

  await navigate("#scenarios-title");
  await page.getByRole("button", { name: "Play: Midway" }).click();
  await expectFrame(`${base}/?scenarioId=${midway.id}`);
  await frame.getByRole("button", { name: "Create test room" }).click();
  await expectFrame(midwaySaved);
  state.games[0] = { ...britainRoom, phase: "finished" };
  await restart();
  await frame.getByRole("link", { name: "Return to My Games" }).click();
  const rafFinished = page.getByRole("link", { name: "Battle of Britain · Local · Royal Air Force · Finished" });
  await rafFinished.waitFor();
  assert.equal(await rafFinished.getAttribute("href"), bookmark(britainSaved));
  assert.deepEqual(await page.locator("[data-games-list] a").evaluateAll(links => links.map(link => link.hash)),
    [bookmark(britainSaved), bookmark(midwaySaved)]);
  await midwayLink.click();
  await expectFrame(midwaySaved);
  await frame.getByRole("link", { name: "Return to My Games" }).click();
  await rafFinished.click();
  await expectFrame(britainSaved);
  await page.reload();
  await expectFrame(britainSaved);
  assert.ok(state.requests.some(request => request.path === `/britain/api/access?scenarioId=${britain.id}` &&
    request.view === "session-one"));
  assert.ok(state.requests.some(request => request.path === `/britain/api/partidas?scenarioId=${britain.id}` &&
    request.method === "POST" && request.view === "session-one"));
  assert.ok(state.requests.every(request => !request.path.startsWith("/circuit/")));
});

test("My Games clears pending links and rechecks the historical seat when permission or session changes", async t => {
  const { page, state, expectFrame, navigate, frame } = await pilot(t, { directory: "historical" });
  const britainSaved = `/pilot/britain/partida/${britainRoom.id}?scenarioId=${britain.id}`;
  const profileFrame = page.frameLocator("[data-demo-frame]");
  const links = page.locator("[data-games-list] a");
  const status = page.locator("[data-games-status]");
  const midwayText = "Midway · Against the computer · United States · In progress · v1/1";
  const rafText = "Battle of Britain · Local · Royal Air Force · In progress";
  const lwText = "Battle of Britain · Local · Luftwaffe · Finished";
  const britainPlay = page.getByRole("button", { name: "Play: Battle of Britain" });
  state.britainIdentity = midway.id;
  await britainPlay.click();
  await page.getByText("The game service does not match this scenario.").waitFor();
  state.britainIdentity = britain.id;
  state.britainModes = ["ai"];
  await britainPlay.click();
  await page.getByText("Your account cannot access this scenario.").waitFor();
  assert.equal(await frame.getAttribute("src"), null);
  state.britainModes = ["local"];
  state.games = [midwayRoom, britainRoom];
  await navigate("#my-games");
  await page.getByRole("link", { name: rafText }).click();
  await expectFrame(britainSaved);

  const releaseList = Promise.withResolvers();
  state.beforeList = () => releaseList.promise;
  state.britainModes = [];
  try {
    await Promise.all([
      page.waitForRequest(request => new URL(request.url()).pathname === "/pilot/api/partidas"),
      profileFrame.getByRole("link", { name: "Return to My Games" }).click()
    ]);
    assert.equal(await status.textContent(), "Loading your games…");
    assert.equal(await links.count(), 0);
  } finally {
    state.beforeList = null;
    releaseList.resolve();
  }
  await page.getByText("Some games are unavailable.").waitFor();
  assert.deepEqual(await links.allTextContents(), [midwayText]);
  await navigate(bookmark(britainSaved));
  await page.getByText("This game is unavailable for your account.").waitFor();
  assert.equal(await frame.getAttribute("src"), null);

  state.britainModes = ["local"];
  state.beforeList = () => {
    state.view = "session-two";
    state.games = [{ ...britainRoom, side: "lw", phase: "finished" }];
  };
  await navigate("#my-games");
  await page.getByText("Your session expired. Sign in again.").waitFor();
  assert.equal(await links.count(), 0);
  state.beforeList = null;
  await navigate("#scenarios-title");
  await navigate("#my-games");
  const secondSeat = page.getByRole("link", { name: lwText });
  await secondSeat.waitFor();
  assert.deepEqual(await links.allTextContents(), [lwText]);
  await secondSeat.click();
  await expectFrame(britainSaved);
});

test("keyboard users can skip the header and cross the frame boundary without leaving Play or My Games", async t => {
  const { page, state, expectFrame } = await pilot(t, { directory: "historical", base: "",
    viewport: { width: 320, height: 720 } });
  const play = page.getByRole("button", { name: "Play: Battle of Britain" });
  const menu = page.getByRole("button", { name: "Menu" });
  const heading = page.getByRole("heading", { name: "Play", exact: true });
  const back = page.getByRole("link", { name: "Back to Scenarios" });
  const frame = page.frameLocator("[data-demo-frame]");
  const iframe = page.locator("[data-demo-frame]");
  const create = frame.getByRole("button", { name: "Create test room" });

  await play.press("Enter");
  await expectFrame("/britain/?scenarioId=" + britain.id);
  assert.equal(await heading.evaluate(node => node === document.activeElement), true);
  assert.equal(await iframe.getAttribute("title"), "Battle of Britain game");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await skip.press("Enter");
  assert.equal(await page.locator("main").evaluate(node => node === document.activeElement), true);
  assert.equal(new URL(page.url()).hash, bookmark("/britain/?scenarioId=" + britain.id));
  await page.keyboard.press("Tab");
  assert.equal(await back.evaluate(node => node === document.activeElement), true);
  await page.keyboard.press("Tab");
  assert.equal(await iframe.evaluate(node => node === document.activeElement), true);
  // Firefox can stop on the frame document before its first control.
  const isFocused = locator => locator.evaluate(node => node === document.activeElement);
  if (!await isFocused(create)) await page.keyboard.press("Tab");
  assert.equal(await isFocused(create), true);
  await page.keyboard.press("Shift+Tab");
  if (await isFocused(iframe)) await page.keyboard.press("Shift+Tab");
  assert.equal(await isFocused(back), true);

  await create.press("Enter");
  await expectFrame("/britain/partida/" + britainRoom.id + "?scenarioId=" + britain.id);
  await frame.getByRole("link", { name: "Return to My Games" }).press("Enter");
  const link = page.getByRole("link", { name: "Battle of Britain · Local · Royal Air Force · In progress" });
  await link.waitFor();
  assert.equal(await page.getByRole("heading", { name: "My Games" })
    .evaluate(node => node === document.activeElement), true);
  await skip.press("Enter");
  assert.equal(new URL(page.url()).hash, "#my-games");
  await menu.press("Enter");
  assert.equal(await menu.getAttribute("aria-expanded"), "true");
  await menu.press("Escape");
  assert.equal(await menu.getAttribute("aria-expanded"), "false");
  assert.equal(await menu.evaluate(node => node === document.activeElement), true);
  assert.equal(state.games.length, 1);
});

test("a sign-out in another tab clears saved links and unloads the embedded game", async t => {
  const base = "/test/pilot";
  const { page, state, expectFrame, navigate, frame } = await pilot(t, { directory: "historical", base });
  const saved = base + "/britain/partida/" + britainRoom.id + "?scenarioId=" + britain.id;
  const origin = new URL(page.url()).origin;
  const home = origin + base + "/web/";
  state.games = [midwayRoom, britainRoom];
  const games = await page.context().newPage();
  const account = await page.context().newPage();
  await games.goto(home + "#my-games");
  await account.goto(home);
  await navigate(bookmark(saved));
  await expectFrame(saved);
  const link = games.getByRole("link", { name: /Battle of Britain · Local/ });
  await link.waitFor();
  await link.focus();
  const logout = account.getByRole("button", { name: "Sign Out" });
  await logout.waitFor();
  await logout.click();
  await page.getByText("Sign in to open this game.").waitFor({ timeout: 5000 });
  assert.equal(await frame.getAttribute("src"), null);
  await games.locator("[data-profile-sign-in]").waitFor();
  assert.equal(await games.locator("[data-games-list] a").count(), 0);
  assert.equal(await games.getByRole("heading", { name: "My Games" })
    .evaluate(node => node === document.activeElement), true);
});

for (const [scenario, prefix, title] of [[midway, "", "Midway"], [britain, "/britain", "Battle of Britain"]]) {
  test(`a visible ${title} lobby offers sign-in and resumes the same route after peer sign-out`, async t => {
    const base = "/test/pilot";
    const { page, state, expectFrame, navigate, frame } = await pilot(t, { directory: "historical", base });
    const target = base + prefix + "/?scenarioId=" + scenario.id;
    state.games = [midwayRoom, britainRoom];
    const account = await page.context().newPage();
    await account.goto(page.url() + "#my-games");
    const logout = account.getByRole("button", { name: "Sign Out" });
    await logout.waitFor();
    await navigate(bookmark(target));
    await expectFrame(target);

    await page.bringToFront();
    await logout.evaluate(button => button.click());
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    const email = dialog.getByRole("textbox", { name: "Email" });
    await email.waitFor();
    assert.equal(new URL(page.url()).hash, bookmark(target));
    assert.equal(await frame.getAttribute("src"), null);
    assert.equal(await frame.isHidden(), true);
    assert.equal(await page.locator("[data-games-list] a").count(), 0);
    assert.equal(await email.evaluate(node => node === document.activeElement), true);

    const lobbyAccess = new URL(base + prefix + "/api/access?scenarioId=" + scenario.id, page.url()).href;
    await email.fill("luna@example.test");
    await dialog.getByRole("button", { name: "Sign In" }).click();
    await dialog.getByRole("textbox", { name: "One-time code" }).fill("123456");
    const [access] = await Promise.all([
      page.waitForResponse(response => response.url() === lobbyAccess),
      dialog.getByRole("button", { name: "Verify Code" }).click()
    ]);
    assert.equal((await access.json()).accountSession, true);
    await dialog.waitFor({ state: "hidden" });
    await expectFrame(target);
    assert.deepEqual(state.frames, [target, target]);
  });
}

test("a peer sign-out invalidates pending room and list responses", { timeout: 20000 }, async t => {
  const base = "/test/pilot";
  const { page, state, navigate, frame } = await pilot(t, { directory: "historical", base });
  const home = page.url();
  const saved = base + "/britain/partida/" + britainRoom.id + "?scenarioId=" + britain.id;
  const endpoint = new URL(base + "/api/partidas", home).href;
  const links = "[data-games-list] a";
  state.games = [midwayRoom, britainRoom];

  const games = await page.context().newPage();
  const account = await page.context().newPage();
  await Promise.all([games.goto(home), account.goto(home)]);
  await Promise.all([games, account].map(tab => tab.locator(links).first().waitFor({ state: "attached" })));
  const release = Promise.withResolvers();
  const queued = Promise.withResolvers();
  t.signal.addEventListener("abort", release.resolve, { once: true });
  let pending = 0;
  state.beforeList = () => {
    if (++pending === 2) queued.resolve();
    return release.promise;
  };
  let reopenRequest;
  try {
    const [opening, listRequest] = await Promise.all([
      page.waitForRequest(endpoint),
      games.waitForRequest(endpoint),
      navigate(bookmark(saved)),
      games.evaluate(() => { location.hash = "my-games"; })
    ]);
    reopenRequest = opening;
    await queued.promise;
    await page.getByText("Checking access…", { exact: true }).waitFor();
    await games.getByText("Loading your games…", { exact: true }).waitFor();
    await Promise.all([
      games.waitForEvent("requestfailed", request => request === listRequest),
      account.getByRole("button", { name: "Sign Out" }).click()
    ]);
    await page.getByText("Sign in to open this game.").waitFor();
    await games.locator("[data-profile-sign-in]").waitFor();
  } finally {
    release.resolve();
  }

  // The room response still returns the previously authorized game after logout.
  const response = await reopenRequest.response();
  assert.equal(response.status(), 200);
  assert.deepEqual((await response.json()).games, [midwayRoom, britainRoom]);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await frame.getAttribute("src"), null);
  assert.equal(await frame.isHidden(), true);
  assert.deepEqual(state.frames, []);
  assert.equal(await games.locator(links).count(), 0);
  assert.equal(await games.locator("[data-profile-sign-in]").isVisible(), true);
});

test("native history restoration rechecks private Play and My Games views", { timeout: 25000 }, async t => {
  const base = "/test/pilot";
  const target = base + "/partida/" + midwayRoom.id + "?scenarioId=" + midway.id;
  const { page, state, expectFrame, navigate, frame } = await pilot(t, { directory: "historical", base });
  const home = page.url();
  const playUrl = home + bookmark(target);
  const gamesUrl = home + "#my-games";
  const games = await page.context().newPage();
  const links = games.locator("[data-games-list] a");
  state.games = [midwayRoom, britainRoom];
  await navigate(bookmark(target));
  await expectFrame(target);
  await games.goto(gamesUrl);
  await links.filter({ hasText: "Royal Air Force" }).waitFor();
  for (const tab of [page, games]) {
    await tab.evaluate(() => {
      addEventListener("pageshow", ({ persisted }) => {
        window.restoredView = {
          persisted,
          src: document.querySelector("[data-demo-frame]").getAttribute("src"),
          links: document.querySelectorAll("[data-games-list] a").length
        };
      }, { capture: true });
    });
    await tab.goto(home + "policies.html");
  }

  // Model an account transition while both documents are away, without
  // sending the Website a peer notification. Returning must read the new view.
  state.view = "session-two";
  state.games = [{ ...britainRoom, side: "lw" }];
  for (const [tab, url, label] of [[page, playUrl, "Play"], [games, gamesUrl, "My Games"]]) {
    await tab.bringToFront();
    await tab.evaluate(() => { setTimeout(() => history.back(), 0); });
    await tab.waitForURL(url, { waitUntil: "commit" });
    // The listener exists only on the original document. A normal Back
    // creates a new global and carries the back_forward navigation type.
    const outcome = await tab.evaluate(() => ({
      restored: window.restoredView, type: performance.getEntriesByType("navigation")[0]?.type
    }));
    t.diagnostic(`${label}: pageshow.persisted=${outcome.restored?.persisted === true}, navigation.type=${outcome.type}`);
    if (outcome.restored || process.env.WEBSITE_REQUIRE_BFCACHE === "1") {
      assert.deepEqual(outcome.restored, { persisted: true, src: null, links: 0 });
    } else {
      assert.equal(outcome.type, "back_forward");
    }
  }
  await page.getByText("This game is unavailable for your account.").waitFor();
  assert.equal(await frame.getAttribute("src"), null);
  await links.filter({ hasText: "Luftwaffe" }).waitFor();
  assert.equal(await links.count(), 1);
});

test("URL flags cannot activate either local family in the ordinary generated pilot", async t => {
  const { page, state, frame } = await pilot(t, { directory: "midway",
    initial: "?scenarioPlay=true&local=true&familyPilot=true&historicalPilot=true" + bookmark("/pilot/circuit/?scenarioId=t05a-circuit") });
  assert.equal(await page.locator(".scenario-grid article").count(), 4);
  assert.equal(await page.getByRole("button", { name: "Play: Glider Circuit" }).count(), 0);
  assert.equal(await frame.getAttribute("src"), null);
  assert.ok(state.requests.every(request => !request.path.startsWith("/circuit/")));
  await page.goto(page.url().split("#")[0] + bookmark("/pilot/britain/?scenarioId=battle-of-britain-1940"));
  assert.equal(await page.getByRole("button", { name: "Play: Battle of Britain" }).count(), 0);
  assert.equal(await frame.getAttribute("src"), null);
  assert.ok(state.requests.every(request => !request.path.startsWith("/britain/")));
});
