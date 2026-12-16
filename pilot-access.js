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
  link.textContent = [target.route.title, ...labels, date].filter(Boolean).join(" · ");
  entry.append(link);
  return entry;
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
    { modalSignIn = false, familyPilot = false, installedMidway = false, routes, onPeerSessionChange }) {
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
    if (gameAccess) gameAccess.hidden = true;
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

  async function refresh() {
    pending?.abort();
    pending = new AbortController();
    const { signal } = pending;
    list?.replaceChildren();
    if (status) status.textContent = "Loading your games…";
    showError("");

    let viewTag;
    try {
      const current = await requestAccess(base, { signal });
      const { access } = current;
      viewTag = current.viewTag;
      if (signal.aborted) return;
      if (installedMidway && !matchesInstalledMidway(access, viewTag)) {
        showAccount(false);
        showCopy(false);
        showError("Midway sign-in is currently unavailable.");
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
      showAccount(true, modalSignIn ? access.accountEmail : "");
      if (gameAccess && paymentsEnabled) {
        gameAccess.textContent = access.modes.includes("ai") && access.modes.includes("pvp")
          ? "Midway demo, AI and multiplayer are available."
          : installedMidway ? "Join a multiplayer game through a host’s invitation."
            : "Your account has access to the free Midway demo.";
        gameAccess.hidden = false;
      }
    } catch {
      if (!signal.aborted) {
        showAccount(false);
        if (publicDemo || installedMidway) showCopy(false);
        if (!publicDemo) showError("We couldn’t check your sign-in. Refresh the page to try again.");
      }
      return;
    }

    if (!panel) return true;
    try {
      const { games } = await request(base, "partidas", { signal, viewTag });
      if (signal.aborted) return;
      if (!Array.isArray(games)) throw new Error("Invalid saved-game list");
      const saved = games.map(game => ({ game, target: routes.room(game) })).filter(({ target }) => target);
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
      const entries = saved.filter(({ target }) => !target.route.localOnly || permitted.has(target.route))
        .map(({ game, target }) => gameEntry(target, game, modalSignIn));
      list.replaceChildren(...entries);
      status.textContent = entries.length < games.length ? "Some games are unavailable." :
        entries.length ? "" : "You don’t have any saved games yet.";
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) {
        showAccount(false);
        if (form && !modalSignIn) showForm();
        showError("Your session expired. Sign in again.");
        return false;
      } else {
        status.textContent = "We couldn’t load your games. Refresh the page to try again.";
      }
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

  logout.addEventListener("click", async () => {
    logout.disabled = true;
    pending?.abort();
    list?.replaceChildren();
    try {
      await request(base, "access/email/logout", { data: {} });
      sessionChannel?.postMessage("signed-out");
      document.querySelector("[data-demo-frame]")?.removeAttribute("src");
      await refresh();
      if (location.hash === "#my-games" || location.hash.startsWith("#play=")) location.hash = "scenarios-title";
      const email = form?.querySelector("#pilot-email");
      const focus = [email, login[0]].find(control => control?.getClientRects().length) ||
        document.querySelector(".menu-toggle");
      focus.focus();
    } catch {
      await refresh();
      showError("We couldn’t sign you out. Try again.");
    } finally {
      logout.disabled = false;
    }
  });

  sessionChannel?.addEventListener("message", event => {
    if (event.data !== "signed-out" && event.data !== "signed-in") return;
    pending?.abort();
    showAccount(false);
    onPeerSessionChange?.(event.data);
    refresh();
  });

  addEventListener("pagehide", () => {
    pending?.abort();
    showAccount(false);
  });
  addEventListener("pageshow", event => {
    if (event.persisted) refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (location.hash === "#my-games" && !document.hidden) refresh();
  });
  return { refresh, notifySignedIn };
}
