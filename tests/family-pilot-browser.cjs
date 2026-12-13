"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { test, before, after } = require("node:test");
const { chromium } = require("playwright");

const source = path.resolve(__dirname, "..");
const midway = { id: "midway-1942", version: 1, ruleset: "aeronaval.midway", rulesVersion: 1 };
const circuit = { id: "t05a-circuit", version: 1, ruleset: "test.air-navigation", rulesVersion: 1 };
const midwayRoom = { id: "a".repeat(24), scenario: midway, mode: "ai", side: "us", phase: "play" };
const circuitRoom = { id: "b".repeat(24), scenario: circuit, mode: "local", side: "luna", phase: "play" };
const bookmark = target => "#play=" + encodeURIComponent(target);
let root, browser;

function stage(script, target) {
  return spawnSync(process.execPath, [path.join(source, "scripts", script), target],
    { cwd: root, encoding: "utf8" });
}

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "family-pilot-"));
  for (const [script, directory] of [["stage-family-pilot.cjs", "family"], ["stage-midway-pilot.cjs", "midway"]]) {
    const result = stage(script, path.join(root, directory));
    assert.equal(result.status, 0, result.stderr);
  }
  browser = await chromium.launch({ executablePath: process.env.CHROME_BIN });
});

after(async () => {
  await browser?.close();
  if (root) fs.rmSync(root, { recursive: true, force: true });
});

test("staging copies only the deployable Website and refuses to replace an existing path", () => {
  for (const directory of ["family", "midway"]) {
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
  }
  const existing = path.join(root, "existing");
  fs.mkdirSync(existing);
  assert.notEqual(stage("stage-family-pilot.cjs", existing).status, 0);
  assert.deepEqual(fs.readdirSync(existing), []);
  fs.writeFileSync(path.join(existing, "keep.txt"), "preserve");
  assert.notEqual(stage("stage-family-pilot.cjs", existing).status, 0);
  assert.deepEqual(fs.readdirSync(existing), ["keep.txt"]);
  assert.equal(fs.readFileSync(path.join(existing, "keep.txt"), "utf8"), "preserve");
});

const types = new Map([[".js", "text/javascript"], [".css", "text/css"], [".html", "text/html"],
  [".png", "image/png"], [".woff2", "font/woff2"], [".ico", "image/x-icon"], [".jpg", "image/jpeg"],
  [".webp", "image/webp"]]);

// Serve the generated files over loopback. Only the Core HTTP contract is
// simulated here. There are no browser interceptions or altered Website files.
async function pilot(t, { directory = "family", base = "/pilot", initial = "", signedIn = true } = {}) {
  const state = { signedIn, circuitModes: ["local"], games: [], requests: [], frames: [], view: "session-one" };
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
    const circuitPath = relative.startsWith("/circuit/");
    const scenario = circuitPath ? circuit : midway;
    const selected = url.searchParams.get("scenarioId");
    const modes = circuitPath ? state.circuitModes : ["ai", "demo"];
    if (relative.includes("/api/")) {
      state.requests.push({ path: relative + url.search, method: req.method, view: req.headers["x-midway-view"] });
      if (req.headers["x-midway"] !== "1") return json(403, { error: "header" });
      if (selected !== null && selected !== scenario.id) return json(404, { error: "scenario" });
      if (relative.endsWith("/api/access")) {
        return json(200, {
          scenarioId: circuitPath ? state.circuitIdentity ?? circuit.id : midway.id,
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
          const room = circuitPath ? circuitRoom : midwayRoom;
          state.games.push(room);
          return json(201, { id: room.id, scenario });
        }
        return json(403, { error: "access" });
      }
      if (relative === "/api/partidas") {
        if (!state.signedIn || state.switchSessionOnList || req.headers["x-midway-view"] !== state.view) {
          return json(401, { error: "session" });
        }
        return json(200, { games: state.games });
      }
      return json(404, { error: "missing" });
    }
    if (selected !== scenario.id || !state.signedIn) return res.writeHead(404).end();
    state.frames.push(pathname + url.search);
    const api = base + (circuitPath ? "/circuit/" : "/") + "api/";
    const roomBase = base + (circuitPath ? "/circuit/" : "/") + "partida/";
    res.writeHead(200, { "Content-Type": "text/html" });
    if (relative.includes("/partida/")) return res.end("<p>Test room</p>");
    if (relative.endsWith("/demo")) return res.end("<p>Test demo</p>");
    res.end(`<button id="create">Create test room</button><script>
      document.querySelector("#create").onclick = async () => {
        const checked = await fetch("${api}access?scenarioId=${scenario.id}", { headers: { "X-Midway": "1" } });
        const response = await fetch("${api}partidas?scenarioId=${scenario.id}", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Midway": "1",
            "X-Midway-View": checked.headers.get("X-Midway-View") },
          body: JSON.stringify({ scenarioId: "${scenario.id}", mode: "${circuitPath ? "local" : "ai"}" })
        });
        if (!response.ok) return;
        const room = await response.json();
        parent.location.hash = "#play=" + encodeURIComponent("${roomBase}" + room.id + "?scenarioId=" + room.scenario.id);
      };
    </script>`);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  t.after(async () => {
    await page.close();
    await new Promise(resolve => server.close(resolve));
    assert.deepEqual(errors, []);
  });
  await page.goto(origin + webPath + initial);
  await page.locator("[data-keep-essential]").first().click();
  const frame = page.locator("[data-demo-frame]");
  return {
    page, state, frame,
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

test("URL flags cannot activate the circuit in the ordinary generated pilot", async t => {
  const { page, state, frame } = await pilot(t, { directory: "midway",
    initial: "?scenarioPlay=true&local=true&familyPilot=true" + bookmark("/pilot/circuit/?scenarioId=t05a-circuit") });
  assert.equal(await page.locator(".scenario-grid article").count(), 4);
  assert.equal(await page.getByRole("button", { name: "Play: Glider Circuit" }).count(), 0);
  assert.equal(await frame.getAttribute("src"), null);
  assert.ok(state.requests.every(request => !request.path.startsWith("/circuit/")));
});
