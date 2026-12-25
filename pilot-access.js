import { canLaunch, historicalAirId, historicalAirSeats, localPhases } from "./scenario-routes.js?v=historical-pilot-1";

const modes = new Map([["demo", "Demo"], ["ai", "Against the computer"], ["pvp", "Multiplayer"]]);
const sides = new Map([["us", "United States"], ["jp", "Japan"]]);
const phases = new Map([["setup", "Deployment"], ["play", "In progress"], ["end", "Finished"]]);
const circuitSeats = new Map([["luna", "Luna"], ["sol", "Sol"]]);
const viewHeader = "X-Midway-View";

async function pilotFetch(base, path, { data, signal, timeoutMs = 10000, viewTag } = {}) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const headers = { "X-Midway": "1" };
  const options = { credentials: "same-origin", cache: "no-store", redirect: "error", headers,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout };
  if (viewTag) headers[viewHeader] = viewTag;
  if (data) {
    options.method = "POST";
    options.body = JSON.stringify(data);
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(new URL(`api/${path}`, base), options);
  if (!response.ok) throw Object.assign(new Error("Pilot request failed"), { status: response.status });
  return response;
}

export async function request(base, path, options) {
  return (await pilotFetch(base, path, options)).json();
}

export async function requestAccess(base, { scenarioId, signal, viewTag } = {}) {
  const path = scenarioId ? "access?" + new URLSearchParams({ scenarioId }) : "access";
  const response = await pilotFetch(base, path, { signal, viewTag });
  return { access: await response.json(), viewTag: response.headers.get(viewHeader) };
}

export function matchesInstalledMidway(access, viewTag) {
  return access?.scenarioId === "midway-1942" && access.supabaseLogin === true &&
    access.pilotLogin === false && access.publicDemo === false && access.publicPayments === true &&
    Array.isArray(access.modes) && access.modes.every(mode => modes.has(mode)) &&
    (access.signedIn === true
      ? access.accountSession === true && Boolean(viewTag)
      : access.signedIn === false && typeof access.accountSession === "boolean" && access.modes.length === 0);
}

// The installed edition may differ from the revision bound to this save.
export function savedEdition(game) {
  const scenario = game.scenario;
  if (scenario?.id !== "midway-1942") return "";
  if (scenario.version === 4 && scenario.rulesVersion === 3) return "Edition 1";
  if (scenario.version === 5 && scenario.rulesVersion === 4) return "Edition 2";
  return Number.isInteger(scenario.version) && Number.isInteger(scenario.rulesVersion)
    ? "v" + scenario.version + "/" + scenario.rulesVersion : "";
}

function gameEntry(target, game, embeddedGames) {
  const entry = document.createElement("li");
  const link = document.createElement("a");
  const date = Number.isFinite(game.updatedAt) ? new Date(game.updatedAt).toLocaleString(document.documentElement.lang) : "";
  link.href = embeddedGames ? target.hash : target.url;
  const labels = target.route.id === historicalAirId
    ? ["Local", historicalAirSeats.get(game.side), localPhases.get(game.phase)]
    : target.route.localOnly
      ? ["Local circuit", circuitSeats.get(game.side), localPhases.get(game.phase)]
      : [modes.get(game.mode), target.route.id === "midway-1942" ? sides.get(game.side) : game.side,
        phases.get(game.phase)];
  link.textContent = [target.route.title, savedEdition(game), ...labels, date].filter(Boolean).join(" · ");
  entry.append(link);
  return entry;
}

async function currentMidwaySession(base, viewTag, signal, scenarioId) {
  const latest = await requestAccess(base, { signal, viewTag, scenarioId });
  return matchesInstalledMidway(latest.access, latest.viewTag) && latest.access.signedIn &&
    latest.viewTag === viewTag ? latest.access : null;
}

function enableRoomLink(action, target, game, session, render) {
  const { signal, viewTag, expired } = session;
  const { route, suffix, url, hash } = target;
  const button = action.querySelector("button");
  const label = action.querySelector(".game-action-label");
  const status = action.querySelector("[role=status]");
  const active = () => !signal.aborted && button.isConnected && !document.hidden && location.hash === "#my-games";
  let timer;

  function reset() {
    clearTimeout(timer);
    action.classList.remove("copied", "failed");
    button.title = game.joined ? "Copy return link" : "Copy invitation";
    button.setAttribute("aria-label", button.title);
    label.textContent = button.title;
    status.textContent = "";
  }

  reset();
  button.addEventListener("click", async () => {
    if (!active() || button.hasAttribute("aria-busy")) return;
    reset();
    button.setAttribute("aria-busy", "true");
    try {
      const response = await pilotFetch(route.base, `${suffix}/link`, {
        data: { scenarioId: route.id }, viewTag, signal
      });
      const { kind, token } = await response.json();
      if (response.status !== 200 || !["invite", "return"].includes(kind) ||
          typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) ||
          (game.joined && kind === "invite")) throw new Error("Invalid room link");
      if (!active()) return;
      // The account cookie can change while the link response is in flight.
      const account = await currentMidwaySession(route.base, viewTag, signal, route.id);
      if (!active()) return;
      if (!account) return expired();
      // The guest may have joined since the list was loaded.
      game.joined = kind === "return";
      render();
      reset();
      await navigator.clipboard.writeText(new URL(`/${hash}&${kind}=${token}`, url).href);
      if (!active()) return;
      action.classList.add("copied");
      status.textContent = "Link copied";
      timer = setTimeout(reset, 2000);
    } catch (error) {
      if (!active()) return;
      if (error.status === 401) return expired();
      action.classList.add("failed");
      status.textContent = error.status === 403 || error.status === 409
        ? "Link unavailable. Refresh your games." : "Couldn’t copy. Try again.";
    } finally {
      button.removeAttribute("aria-busy");
    }
  });
}

function enableRoomDeletion(row, target, session) {
  const { signal, viewTag, expired, refresh } = session;
  const { route, suffix } = target;
  const toggle = row.querySelector(".delete-game");
  const panel = row.querySelector(".delete-confirmation");
  const cancel = panel.querySelector("[data-cancel]");
  const confirm = panel.querySelector("[data-delete]");
  const status = panel.querySelector("[role=status]");
  const copy = row.querySelector(".game-action button");
  const linkId = row.querySelector("a").id;
  const warning = panel.querySelector("p");
  warning.id = linkId + "-warning";
  panel.id = linkId + "-confirmation";
  toggle.setAttribute("aria-controls", panel.id);
  toggle.setAttribute("aria-describedby", linkId);
  for (const button of [cancel, confirm]) button.setAttribute("aria-describedby", linkId + " " + warning.id);

  function show(open) {
    if (confirm.hasAttribute("aria-disabled")) return;
    status.textContent = "";
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    (open ? cancel : toggle).focus();
  }
  toggle.addEventListener("click", () => show(panel.hidden));
  cancel.addEventListener("click", () => show(false));
  panel.addEventListener("keydown", event => {
    if (event.key === "Escape") show(false);
  });

  const active = () => !signal.aborted && row.isConnected && !document.hidden && location.hash === "#my-games";
  confirm.addEventListener("click", async () => {
    if (panel.hidden || !active() || confirm.hasAttribute("aria-disabled")) return;
    if (copy?.hasAttribute("aria-busy")) {
      status.textContent = "Wait for the link to finish copying, then try again.";
      return;
    }
    // Keep focus on the confirmation while blocking repeated activation.
    confirm.setAttribute("aria-disabled", "true");
    toggle.disabled = cancel.disabled = true;
    if (copy) copy.disabled = true;
    status.textContent = "Deleting game…";
    try {
      const account = await currentMidwaySession(route.base, viewTag, signal, route.id);
      if (!active()) return;
      if (!account) return expired();
      const response = await pilotFetch(route.base, `${suffix}/delete`, {
        data: { scenarioId: route.id, confirm: true }, viewTag, signal
      });
      if (response.status !== 200 || (await response.json())?.deleted !== true) {
        throw new Error("Unconfirmed deletion");
      }
      if (active()) await refresh({ deletedView: viewTag });
    } catch (error) {
      if (!active()) return;
      if (error.status === 401) return expired();
      status.textContent = "Couldn’t confirm deletion. Refresh your games before trying again.";
    } finally {
      confirm.removeAttribute("aria-disabled");
      toggle.disabled = cancel.disabled = false;
      if (copy) copy.disabled = false;
    }
  });
}

function midwayEntry({ game, target }, session) {
  const row = document.querySelector("#midway-game").content.firstElementChild.cloneNode(true);
  const link = row.querySelector("a");
  link.href = target.hash;
  link.id = "game-" + game.id;
  link.querySelector("h3").textContent = target.route.title;
  const detail = [savedEdition(game), modes.get(game.mode), sides.get(game.side)].filter(Boolean).join(" · ");
  link.querySelector("span").textContent = detail;
  const time = link.querySelector("time");
  const date = new Date(Number.isFinite(game.updatedAt) ? game.updatedAt : NaN);
  if (Number.isFinite(date.getTime())) {
    time.dateTime = date.toISOString();
    time.title = date.toLocaleString(document.documentElement.lang);
    time.textContent = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) +
      " · " + date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  }
  const multiplayer = game.mode === "pvp";
  const open = game.phase === "setup" || game.phase === "play";
  function render() {
    const phase = phases.get(game.phase);
    const state = open && multiplayer && game.joined === false ? "Waiting for opponent" :
      open && game.paused ? "Paused" : phase;
    link.querySelector("strong").textContent = state;
    link.title = [target.route.title, detail, state, state !== phase && phase, time.title].filter(Boolean).join(" · ");
    link.setAttribute("aria-label", link.title);
  }
  render();
  if (session.openGame) {
    link.addEventListener("click", event => session.openGame(event, game, target, session));
  }
  const action = row.querySelector(".game-action");
  if (game.role === "host" && multiplayer && open && typeof game.joined === "boolean") {
    action.querySelector("button").setAttribute("aria-describedby", link.id);
    enableRoomLink(action, target, game, session, render);
  } else action.remove();
  if (game.role === "host") enableRoomDeletion(row, target, session);
  else {
    row.querySelector(".delete-game").remove();
    row.querySelector(".delete-confirmation").remove();
  }
  return row;
}

function installedGames(entries, session) {
  const byRole = new Map([["host", []], ["guest", []]]);
  const legacy = [];
  for (const entry of entries) {
    const { game, target } = entry;
    if (target.route.id === "midway-1942" && byRole.has(game.role)) byRole.get(game.role).push(entry);
    // Older services do not report roles. Keep re-entry without guessing ownership.
    else legacy.push(gameEntry(target, game, true));
  }
  const groups = [];
  for (const [role, games] of byRole) {
    if (!games.length) continue;
    const group = document.createElement("li");
    group.className = "game-group";
    const heading = document.createElement("h2");
    heading.textContent = role === "host" ? "Games I host" : "Games I joined";
    const rows = document.createElement("ul");
    rows.append(...games.map(entry => midwayEntry(entry, session)));
    group.append(heading, rows);
    groups.push(group);
  }
  return groups.concat(legacy);
}

function enableSavedRoomSwitch(base, listStatus) {
  const dialog = document.querySelector("[data-game-switch]");
  const cancel = dialog.querySelector("[data-switch-cancel]");
  const confirm = dialog.querySelector("[data-switch-confirm]");
  const status = dialog.querySelector("[data-switch-status]");
  let selection;
  let checking;
  let saving = false;

  const inGames = ({ signal }) => !signal.aborted && location.hash === "#my-games";
  const checkSession = session => request(base, "access/view", {
    viewTag: session.viewTag, signal: session.signal
  });
  const description = (title, game) => [
    title, savedEdition(game), modes.get(game.mode), sides.get(game.side),
    Number.isFinite(game.updatedAt) ? new Date(game.updatedAt).toLocaleString(document.documentElement.lang) : "",
    game.id.slice(0, 8)
  ].filter(Boolean).join(" · ");

  function close() {
    selection = null;
    saving = false;
    if (dialog.open) dialog.close();
    dialog.querySelector("[data-switch-source]").textContent = "";
    dialog.querySelector("[data-switch-destination]").textContent = "";
    status.textContent = "";
  }

  window.addEventListener("hashchange", () => {
    if (location.hash !== "#my-games") close();
  });
  cancel.addEventListener("click", close);
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    if (!saving) close();
  });
  confirm.addEventListener("click", async () => {
    const current = selection;
    if (!current || saving || !inGames(current.session)) return;
    const { game, target, confirmation, session } = current;
    saving = cancel.disabled = confirm.disabled = true;
    status.textContent = "Saving your current game…";
    let retry = true;
    try {
      const { switched } = await request(base, "switch-room", {
        data: { destination: game.id, confirmation }, viewTag: session.viewTag, signal: session.signal
      });
      await checkSession(session);
      if (selection !== current || !inGames(session)) return;
      if (switched !== game.id) throw new Error("Unexpected saved-room switch response");
      close();
      location.hash = target.hash;
    } catch (error) {
      if (selection !== current || !inGames(session)) return;
      if (error.status === 401) return session.expired();
      retry = ![403, 404, 409].includes(error.status);
      status.textContent = !retry ? "The current game or your access changed. Cancel and select the game again." :
        error.status === 503 ? "We couldn’t save your current game. Try again." :
          "We couldn’t confirm the switch. Try again.";
    } finally {
      if (selection === current) {
        saving = cancel.disabled = false;
        confirm.disabled = !retry;
      }
    }
  });

  return async (event, game, target, session) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (selection || !inGames(session) || (checking && !checking.signal.aborted)) return;
    checking = session;
    listStatus.textContent = "Checking your current game…";
    try {
      const result = await request(base, "switch-room", {
        data: { destination: game.id }, viewTag: session.viewTag, signal: session.signal
      });
      await checkSession(session);
      if (!inGames(session)) return;
      listStatus.textContent = "";
      if (result.open === game.id) {
        location.hash = target.hash;
        return;
      }
      if (result.destination !== game.id || !/^[a-f0-9]{48}$/.test(result.confirmation) ||
          !/^[a-f0-9]{24}$/.test(result.source?.id) || result.source.id === game.id) {
        throw new Error("Unexpected saved-room selection");
      }
      const current = selection = { game, target, confirmation: result.confirmation, session };
      session.signal.addEventListener("abort", () => {
        if (selection === current) close();
      }, { once: true });
      dialog.querySelector("[data-switch-source]").textContent = description(target.route.title, result.source);
      dialog.querySelector("[data-switch-destination]").textContent = description(target.route.title, game);
      cancel.disabled = confirm.disabled = false;
      dialog.showModal();
    } catch (error) {
      if (!inGames(session)) return;
      if (error.status === 401) return session.expired();
      listStatus.textContent = "We couldn’t check whether this game can open. Select it again to retry.";
    } finally {
      if (checking === session) checking = null;
    }
  };
}

export function enableEmailForm(form, base, onSignIn, signal) {
  const email = form.querySelector('input[type="email"]');
  const code = form.querySelector('input[autocomplete="one-time-code"]');
  const submit = form.querySelector('[type="submit"]');
  const reset = form.querySelector("[data-pilot-reset]");
  const status = form.querySelector("[data-login-status]");
  let awaitingCode = false;

  function showCode(show) {
    awaitingCode = show;
    email.readOnly = show;
    email.hidden = show;
    code.hidden = reset.hidden = !show;
    code.disabled = !show;
    code.required = show;
    code.value = "";
    submit.textContent = show ? "Verify Code" : "Sign In";
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    submit.disabled = reset.disabled = true;
    status.textContent = awaitingCode ? "Verifying your code…" : "Requesting your code…";
    try {
      if (awaitingCode) {
        await request(base, "access/email/verify", {
          data: { email: email.value.trim(), token: code.value.trim() }, signal
        });
        if (signal?.aborted) return;
        form.reset();
        showCode(false);
        await onSignIn();
      } else {
        await request(base, "access/email/send", { data: { email: email.value.trim() }, signal });
        if (signal?.aborted) return;
        showCode(true);
        status.textContent = "Check your email for the one-time code.";
        code.focus();
      }
    } catch (error) {
      if (signal?.aborted) return;
      if (error.status === 429 && !awaitingCode) {
        showCode(true);
        status.textContent = "Please wait before requesting another code. If you already received a code, enter it here.";
        code.focus();
      } else {
        status.textContent = error.status === 429 ? "Too many verification attempts. Wait a minute before trying again." :
          awaitingCode ? "We couldn’t verify the code. Check it or start over." :
            "We couldn’t send a code. Try again.";
      }
    } finally {
      submit.disabled = reset.disabled = false;
    }
  });

  reset.addEventListener("click", () => {
    showCode(false);
    status.textContent = "";
    email.focus();
  });
}

export function enablePilotAccess(base, publicDemo, onSignedIn,
    { modalSignIn = false, familyPilot = false, installedMidway = false, routes,
      onPeerSessionChange, recheckRoomAfterSignOut }) {
  const login = document.querySelectorAll("[data-pilot-login]");
  const account = document.querySelectorAll("[data-pilot-account]");
  const logout = document.querySelector("[data-pilot-logout]");
  const accountEmail = document.querySelector("[data-pilot-email]");
  if (!logout) return;
  const error = document.querySelector("[data-pilot-error]");
  const form = document.querySelector("#pilot-login");
  const playerAccess = document.querySelector("#player-access");
  const fallback = document.querySelector("[data-login-fallback]");
  const panel = document.querySelector("[data-profile-games]");
  const profileSignIn = document.querySelector("[data-profile-sign-in]");
  const list = panel?.querySelector("[data-games-list]");
  const status = panel?.querySelector("[data-games-status]");
  const openGame = installedMidway && list && enableSavedRoomSwitch(base, status);
  const recovery = document.querySelector("[data-games-recovery]");
  const copyKey = installedMidway ? "installedCopy" : publicDemo ? "publicCopy" : "pilotCopy";
  const copySelector = installedMidway ? "[data-installed-copy]" : publicDemo ? "[data-public-copy]" : "[data-pilot-copy]";
  const copies = [...document.querySelectorAll(copySelector)]
    .map(node => [node, node.textContent]);
  const demo = document.querySelector("[data-midway-demo]");
  const originalDemoHref = demo?.getAttribute("href");
  const gameAccess = panel?.querySelector("[data-game-access]");
  const sessionChannel = typeof BroadcastChannel === "function"
    ? new BroadcastChannel(`pilot-session:${base.pathname}`) : null;
  let pending;
  let signingOut = false;

  function showCopy(enabled) {
    if (fallback) fallback.hidden = enabled;
    for (const [node, original] of copies) {
      const copy = (familyPilot && node.dataset.familyPilotCopy) || node.dataset[copyKey];
      node.textContent = enabled ? copy : original;
    }
    if (publicDemo && demo) demo.href = enabled ? new URL("demo", base) : originalDemoHref;
  }

  function showAccount(signedIn, email = "") {
    if (!signedIn && panel?.contains(document.activeElement)) {
      document.querySelector("#my-games-title").focus({ preventScroll: true });
    }
    for (const control of login) control.hidden = signedIn;
    for (const control of account) control.hidden = !signedIn;
    if (form) form.hidden = true;
    if (playerAccess) playerAccess.hidden = signedIn;
    if (panel) panel.hidden = !signedIn;
    if (profileSignIn) profileSignIn.hidden = signedIn;
    if (gameAccess) {
      gameAccess.hidden = true;
      gameAccess.textContent = "";
    }
    if (accountEmail) {
      accountEmail.textContent = typeof email === "string" ? email : "";
      accountEmail.hidden = !signedIn || !accountEmail.textContent;
    }
    list?.replaceChildren();
  }

  function showError(message) {
    error.textContent = message;
    error.hidden = !message;
  }

  function clearAccount() {
    pending?.abort();
    showAccount(false);
    if (status) status.textContent = "";
  }

  function showVerifiedAccount(access) {
    showAccount(true, modalSignIn ? access.accountEmail : "");
    if (gameAccess && access.publicPayments === true && access.publicDemo === false) {
      gameAccess.textContent = access.modes.includes("ai") && access.modes.includes("pvp")
        ? "Midway demo, AI and multiplayer are available."
        : installedMidway ? "Join a multiplayer game through a host’s invitation."
          : "Your account has access to the free Midway demo.";
      gameAccess.hidden = false;
    }
  }

  async function refresh({ room, deletedView } = {}) {
    if (signingOut) return;
    // Installed room navigation owns the account check, including on history
    // restoration and peer sign-in. A background refresh must not replace it.
    if (!room && installedMidway && modalSignIn && routes.fromHash(location.hash)?.suffix.startsWith("partida/")) return;
    pending?.abort();
    pending = new AbortController();
    const { signal } = pending;
    if (installedMidway && list?.contains(document.activeElement)) {
      document.querySelector("#my-games-title").focus({ preventScroll: true });
    }
    list?.replaceChildren();
    if (status) status.textContent = "Loading your games…";
    showError("");

    let viewTag;
    let savedRoomSwitch;
    try {
      const current = await requestAccess(base, { signal, scenarioId: room?.route.id });
      const { access } = current;
      viewTag = current.viewTag;
      if (signal.aborted) return;
      if (installedMidway && !matchesInstalledMidway(access, viewTag)) {
        showAccount(false);
        showCopy(false);
        showError("Midway sign-in is currently unavailable.");
        if (room) return { incompatible: true };
        return;
      }
      const paymentsEnabled = access.publicPayments === true && access.publicDemo === false;
      const demoOnly = access.publicDemo === true && !access.publicPayments;
      if (publicDemo && (access.supabaseLogin !== true || access.pilotLogin !== false ||
          (!paymentsEnabled && !demoOnly) || !Array.isArray(access.modes) ||
          access.modes.some(mode => !modes.has(mode) || (demoOnly && mode !== "demo")))) {
        showAccount(false);
        showCopy(false);
        return;
      }
      showCopy(true);
      if (paymentsEnabled && !familyPilot && !installedMidway) {
        for (const [node] of copies) {
          if (node.dataset.subscriptionCopy) node.textContent = node.dataset.subscriptionCopy;
        }
      }
      if (!access.signedIn || !access.accountSession) {
        showAccount(false);
        if (form && access.supabaseLogin && !modalSignIn) {
          showForm();
          if (location.hash === "#player-access") form.querySelector("#pilot-email").focus({ preventScroll: true });
        } else if (!access.supabaseLogin) showError("Sign-in is unavailable in this pilot.");
        return access.supabaseLogin === true ? false : undefined;
      }
      if (!installedMidway || !panel) showVerifiedAccount(access);
    } catch (error) {
      if (signal.aborted) return;
      showAccount(false);
      if (publicDemo || installedMidway) showCopy(false);
      if (room) throw error;
      if (!publicDemo) showError("We couldn’t check your sign-in. Refresh the page to try again.");
      return;
    }

    if (!panel) return true;
    try {
      const { games } = await request(base, "partidas", { signal, viewTag });
      if (signal.aborted) return;
      if (!Array.isArray(games)) throw new Error("Invalid saved-game list");
      const saved = games.map(game => ({ game, target: routes.room(game) })).filter(({ target }) => target);
      if (installedMidway) {
        // A delayed list can arrive after the browser switched sessions.
        const latest = await currentMidwaySession(base, viewTag, signal, room?.route.id);
        if (signal.aborted) return;
        if (!latest) {
          clearAccount();
          return false;
        }
        showVerifiedAccount(latest);
        savedRoomSwitch = latest.savedRoomSwitch === true;
      }
      if (room) return { allowed: saved.some(({ target }) => target.hash === room.hash) };
      const localRoutes = new Set(saved.map(({ target }) => target.route).filter(route => route.localOnly));
      const permitted = new Set(await Promise.all([...localRoutes].map(async route => {
        try {
          const { access } = await requestAccess(route.base, { scenarioId: route.id, signal, viewTag });
          if (access.supabaseLogin === true && access.signedIn === true && access.accountSession === true &&
              canLaunch(access, "", route)) return route;
        } catch (error) {
          if (error.status === 401) throw error;
        }
      })));
      if (signal.aborted) return;
      const entries = saved.filter(({ target }) => !target.route.localOnly || permitted.has(target.route));
      const expired = () => {
        clearAccount();
        showError("Your session changed. Sign in again.");
      };
      const rows = installedMidway ? installedGames(entries, {
        signal, viewTag, expired, refresh, openGame: savedRoomSwitch && openGame
      }) :
        entries.map(({ game, target }) => gameEntry(target, game, modalSignIn));
      list.replaceChildren(...rows);
      status.textContent = entries.length < games.length ? "Some games are unavailable." :
        entries.length ? "" : installedMidway ? "No games are available for this account right now." :
          "You don’t have any saved games yet.";
      if (deletedView && deletedView === viewTag) {
        status.textContent = ("Game deleted. " + status.textContent).trim();
      }
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) {
        showAccount(false);
        if (form && !modalSignIn) showForm();
        showError("Your session expired. Sign in again.");
        return false;
      }
      if (installedMidway) {
        clearAccount();
        if (room) throw error;
        panel.hidden = false;
        if (error.status === 403) {
          status.textContent = "No games are available for this account right now.";
          return;
        }
      }
      status.textContent = installedMidway ? "We couldn’t load your games. Try again." :
        "We couldn’t load your games. Refresh the page to try again.";
    }
    return true;
  }

  function showForm() {
    form.hidden = false;
    for (const control of login) control.hidden = true;
  }

  const notifySignedIn = () => sessionChannel?.postMessage("signed-in");
  if (form) enableEmailForm(form, base, async () => {
    notifySignedIn();
    await refresh();
    if (panel && !panel.hidden) {
      onSignedIn();
      location.hash = "my-games";
      document.querySelector("#my-games-title").focus();
    }
  });

  async function signOut() {
    if (signingOut) return false;
    signingOut = true;
    const buttons = document.querySelectorAll("[data-retry], [data-switch-account]");
    for (const button of buttons) button.disabled = true;
    clearAccount();
    for (const control of login) control.hidden = true;
    if (profileSignIn) profileSignIn.hidden = true;
    try {
      await request(base, "access/email/logout", { data: {} });
      sessionChannel?.postMessage("signed-out");
      document.querySelector("[data-demo-frame]")?.removeAttribute("src");
      clearAccount();
      return true;
    } catch {
      // The response can fail after the server has already ended the session.
    } finally {
      signingOut = false;
      for (const button of buttons) button.disabled = false;
    }
    await (recheckRoomAfterSignOut?.() ?? refresh());
    showError("We couldn’t sign you out. Try again.");
    return false;
  }

  logout.addEventListener("click", async () => {
    if (!await signOut()) return;
    await refresh();
    if (location.hash === "#my-games" || location.hash.startsWith("#play=")) location.hash = "scenarios-title";
    const email = form?.querySelector("#pilot-email");
    const focus = [email, login[0]].find(control => control?.getClientRects().length) ||
      document.querySelector(".menu-toggle");
    focus.focus();
  });

  sessionChannel?.addEventListener("message", event => {
    if (event.data !== "signed-out" && event.data !== "signed-in") return;
    clearAccount();
    onPeerSessionChange?.(event.data);
    refresh();
  });

  addEventListener("pagehide", clearAccount);
  addEventListener("pageshow", event => {
    if (event.persisted) refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (location.hash === "#my-games" && !document.hidden) refresh();
  });
  if (recovery && installedMidway) recovery.hidden = false;
  return { refresh, notifySignedIn, signOut, clearAccount };
}
