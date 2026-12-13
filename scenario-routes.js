const midway = "midway-1942";
const roomId = /^[a-f0-9]{24}$/;
export const historicalAirId = "battle-of-britain-1940";
export const historicalAirSeats = new Map([["raf", "Royal Air Force"], ["lw", "Luftwaffe"]]);
export const localPhases = new Map([["play", "In progress"], ["finished", "Finished"]]);

// The catalog owns paths. API rows and bookmarks can only select a known destination.
export function scenarioRoutes(catalog, gameBase) {
  const connected = catalog.filter(item => item.id && item.launchBase);
  const routes = [];
  for (const { id, title, launchBase, localOnly = false } of connected) {
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(id) ||
        typeof launchBase !== "string" || !/^(?:\.\/|\.\.\/)*(?:[a-zA-Z0-9_-]+\/)*$/.test(launchBase)) continue;
    const base = new URL(launchBase, gameBase);
    routes.push({ id, title, base, localOnly });
  }
  const unique = routes.filter(route => catalog.filter(item => item.id === route.id).length === 1 &&
    !routes.some(other => other !== route && other.base.href === route.base.href));
  const get = id => unique.find(route => route.id === id);
  const legacy = get(midway)?.base.href === gameBase.href ? get(midway) : null;

  function room(game) {
    if (typeof game?.id !== "string" || !roomId.test(game.id)) return null;
    let id = game.scenarioId;
    if (game.scenario !== undefined) {
      const revision = game.scenario;
      if (!revision || typeof revision.id !== "string" || !Number.isInteger(revision.version) || revision.version < 1 ||
          typeof revision.ruleset !== "string" || !revision.ruleset.trim() ||
          !Number.isInteger(revision.rulesVersion) || revision.rulesVersion < 1 ||
          (id !== undefined && id !== revision.id)) return null;
      id = revision.id;
    }
    // Never treat partial T03 metadata as an old Midway response.
    if (game.scenario === undefined && ("definition" in game || "saveVersion" in game || "historyVersion" in game)) return null;
    // Old single-service Midway responses omitted the scenario entirely.
    const route = id === undefined && connected.length === 1 ? legacy : get(id);
    if (id === historicalAirId && (!historicalAirSeats.has(game.side) || !localPhases.has(game.phase))) return null;
    return route && (!route.localOnly || game.mode === "local") ? destination(route, "partida/" + game.id) : null;
  }

  function fromHash(hash) {
    if (!hash.startsWith("#play=")) return null;
    try {
      const path = decodeURIComponent(hash.slice(6));
      const url = new URL(path, gameBase);
      const route = url.search ? get(url.searchParams.get("scenarioId")) : legacy;
      if (!route || !url.pathname.startsWith(route.base.pathname)) return null;
      const suffix = url.pathname.slice(route.base.pathname.length);
      if (!/^(?:demo|partida\/[a-f0-9]{24})?$/.test(suffix)) return null;
      if (route.localOnly && suffix === "demo") return null;
      const target = destination(route, suffix);
      // Exact round trip rejects foreign origins, normalization, extra queries and fragments.
      return path === target.url.pathname + (url.search ? target.url.search : "") ? target : null;
    } catch {
      return null;
    }
  }

  return { get, room, fromHash };
}

export function destination(route, suffix) {
  const url = new URL(suffix, route.base);
  url.searchParams.set("scenarioId", route.id);
  return { route, suffix, url, hash: "#play=" + encodeURIComponent(url.pathname + url.search) };
}

export function matchesService(route, access, publicBase) {
  const legacyDemo = route.id === midway && route.base.href === publicBase?.href &&
    access.publicDemo === true && !access.publicPayments && access.scenarioId === undefined;
  return access.scenarioId === route.id || legacyDemo;
}

export function canLaunch(access, suffix, route) {
  if (!Array.isArray(access.modes)) return false;
  if (route?.localOnly) {
    return suffix === "" && access.scenarioId === route.id &&
      !access.publicDemo && access.modes.includes("local");
  }
  if (suffix === "demo") return access.modes.includes("demo");
  return suffix === "" && !access.publicDemo && (access.modes.includes("ai") || access.modes.includes("pvp"));
}
