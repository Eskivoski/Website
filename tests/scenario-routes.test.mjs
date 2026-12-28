import test from "node:test";
import assert from "node:assert/strict";
import { scenarioRoutes, destination, matchesService, canLaunch } from "../scenario-routes.js";
import { scenarios } from "../scenarios.js";

import { savedEdition } from "../pilot-access.js";

test("Midway cards and switch descriptions label the saved rules without assigning a draft edition", () => {
  const label = (version, rulesVersion, extra = {}) => savedEdition({
    scenario: { id: "midway-1942", ruleset: "aeronaval.midway", version, rulesVersion, ...extra }
  });
  assert.equal(label(4, 3), "Edition 1");
  for (const [v, r] of [[1, 1], [2, 1], [3, 2], [4, 4], [5, 4], [6, 5]]) {
    assert.equal(label(v, r), "v" + v + "/" + r);
  }
  assert.equal(label(4, 3, { id: "another-game" }), "");
  assert.equal(label(4, 3, { ruleset: "other" }), "");
  for (const n of [undefined, 0, -1, 1.5, "3"]) assert.equal(label(4, n), "");
  assert.equal(savedEdition({}), "");
});

const base = new URL("https://games.invalid/test/");
const alpha = { id: "alpha", title: "Test A", launchBase: "a/" };
const beta = { id: "beta", title: "Test B", launchBase: "b/" };
const routes = scenarioRoutes([alpha, beta], base);
const id = "a".repeat(24);
const hash = path => "#play=" + encodeURIComponent(path);

test("only Midway is connected in the shipped catalog", () => {
  assert.deepEqual(scenarios.filter(s => s.id || s.launchBase).map(s => s.id), ["midway-1942"]);
});

test("lobby, demo and identical room numbers round-trip with the right identity", () => {
  for (const [scenario, prefix] of [[alpha, "a"], [beta, "b"]]) {
    const route = routes.get(scenario.id);
    for (const suffix of ["", "demo", "partida/" + id]) {
      const target = destination(route, suffix);
      assert.equal(target.hash, hash("/test/" + prefix + "/" + suffix + "?scenarioId=" + scenario.id));
      assert.deepEqual(routes.fromHash(target.hash), target);
    }
    const row = { id, scenarioId: scenario.id, launchBase: "https://foreign.invalid/" };
    assert.deepEqual(routes.room(row), destination(route, "partida/" + id));
  }
});

test("reject path and ID mismatches, missing identity, extra parameters and noncanonical links", () => {
  for (const path of [
    "/test/b/demo?scenarioId=alpha", "/test/a/?scenarioId=beta", "/test/a/partida/" + id + "?scenarioId=beta",
    "/test/a/demo", "/test/b/", "/test/a/?scenarioId=unknown", "/test/a/partida/short?scenarioId=alpha",
    "/test/a/?scenarioId=alpha&scenarioId=beta", "/test/a/demo?scenarioId=alpha#invite=abc",
    "/test/b/../a/?scenarioId=alpha", "/test/a/%2e%2e/a/?scenarioId=alpha", "//foreign.invalid/test/a/?scenarioId=alpha",
    "https://games.invalid/test/a/?scenarioId=alpha", "/test/a/?scenarioId=alpha&next=/"
  ]) assert.equal(routes.fromHash(hash(path)), null, path);
  assert.equal(routes.fromHash("#play=%"), null);
});

test("ambiguous IDs, overlapping room namespaces and foreign bases never launch", () => {
  for (const launchBase of ["https://other.invalid/", "//other.invalid/", "no-slash", "a/?query", "a/#x", "a\\b/"]) {
    assert.equal(scenarioRoutes([{ ...alpha, launchBase }], base).get("alpha"), undefined);
  }
  for (const other of [{ ...beta, id: "alpha" }, { id: "alpha" }, { ...beta, launchBase: "./a/" }]) {
    assert.equal(scenarioRoutes([alpha, other], base).get("alpha"), undefined);
  }
});

test("accept T03 identity, reject incomplete, contradictory and unknown room identities", () => {
  const scenario = { id: "beta", version: 3, ruleset: "fixture", rulesVersion: 1 };
  assert.equal(routes.room({ id, scenario }).route.id, "beta");
  for (const row of [null, { id }, { id, scenarioId: "unknown" }, { id: "zzz", scenario },
    { id, scenario, scenarioId: "alpha" }, { id, scenario: { id: "beta" } }, { id, scenario: null }]) {
    assert.equal(routes.room(row), null);
  }
});

test("legacy unlabelled rows are unique to single-scenario Midway, old paths stay bound to Midway", () => {
  const legacy = scenarioRoutes(scenarios, base);
  const mixed = scenarioRoutes([...scenarios, beta], base);
  assert.equal(legacy.room({ id }).route.id, "midway-1942");
  assert.equal(legacy.room({ id, scenarioId: null }), null);
  assert.equal(legacy.room({ id, saveVersion: 1 }), null);
  assert.equal(mixed.room({ id }), null);
  assert.equal(scenarioRoutes([alpha], base).room({ id }), null);
  for (const suffix of ["", "demo", "partida/" + id]) {
    assert.equal(mixed.fromHash(hash("/test/" + suffix)).route.id, "midway-1942");
  }
  assert.equal(mixed.fromHash(hash("/test/b/demo")), null);
});

test("the legacy access exception requires the original public demo", () => {
  const mid = scenarioRoutes(scenarios, base).get("midway-1942");
  const demo = { publicDemo: true, modes: ["demo"] };
  assert.equal(matchesService(mid, demo, base), true);
  assert.equal(matchesService(mid, demo, null), false);
  assert.equal(matchesService(mid, { ...demo, publicPayments: true }, base), false);
  assert.equal(matchesService(mid, { ...demo, scenarioId: "beta" }, base), false);
  assert.equal(matchesService(routes.get("alpha"), demo, routes.get("alpha").base), false);
});

test("creation modes apply only to their own lobby or demo", () => {
  assert.equal(canLaunch({ modes: ["demo"] }, ""), false);
  assert.equal(canLaunch({ modes: ["pvp"] }, "demo"), false);
  assert.equal(canLaunch({ modes: ["ai"] }, ""), true);
  assert.equal(canLaunch({ modes: ["pvp"], publicDemo: true }, ""), false);
  assert.equal(canLaunch({ modes: ["demo"] }, "demo"), true);
  assert.equal(canLaunch({ modes: [] }, "demo"), false);
});

test("the historical pilot accepts only its own room identity, local mode, seats and phases", () => {
  const scenario = { id: "battle-of-britain-1940", version: 1, ruleset: "air.sector", rulesVersion: 1 };
  const historical = scenarioRoutes([...scenarios, { id: scenario.id, title: "Battle of Britain",
    launchBase: "britain/", localOnly: true }], base);
  const row = { id, scenario, mode: "local", side: "raf", phase: "play" };
  const target = hash(`/test/britain/partida/${id}?scenarioId=${scenario.id}`);
  assert.equal(historical.room(row).hash, target);
  assert.equal(historical.room({ ...row, side: "lw", phase: "finished" }).hash, target);
  assert.deepEqual(historical.fromHash(target), historical.room(row));
  assert.equal(historical.fromHash(hash(`/test/britain/demo?scenarioId=${scenario.id}`)), null);
  assert.equal(historical.fromHash(hash(`/test/partida/${id}?scenarioId=${scenario.id}`)), null);
  for (const invalid of [{ mode: "pvp" }, { side: "us" }, { phase: "end" }, { scenarioId: "midway-1942" }]) {
    assert.equal(historical.room({ ...row, ...invalid }), null);
  }
});
