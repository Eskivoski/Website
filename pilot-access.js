const modes = new Map([["demo", "Demo"], ["ai", "Against the computer"], ["pvp", "Multiplayer"]]);
const sides = new Map([["us", "United States"], ["jp", "Japan"]]);
const phases = new Map([["setup", "Deployment"], ["play", "In progress"], ["end", "Finished"]]);

async function request(base, path, { data, signal } = {}) {
  const options = { credentials: "same-origin", cache: "no-store", signal };
  if (data) Object.assign(options, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Midway": "1" },
    body: JSON.stringify(data)
  });
  const response = await fetch(new URL(`api/${path}`, base), options);
  if (!response.ok) throw Object.assign(new Error("Pilot request failed"), { status: response.status });
  return response.json();
}

function gameEntry(base, game) {
  if (typeof game?.id !== "string" || !/^[a-f0-9]{24}$/.test(game.id)) return [];

  const entry = document.createElement("li");
  const link = document.createElement("a");
  const date = Number.isFinite(game.updatedAt) ? new Date(game.updatedAt).toLocaleString(document.documentElement.lang) : "";
  link.href = new URL(`partida/${game.id}`, base);
  link.textContent = [modes.get(game.mode) || "Midway", sides.get(game.side), phases.get(game.phase), date]
    .filter(Boolean).join(" · ");
  entry.append(link);
  return [entry];
}

function enableEmailForm(form, base, onSignIn) {
  const email = form.querySelector("#pilot-email");
  const code = form.querySelector("#pilot-code");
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
    status.textContent = "";
    try {
      if (awaitingCode) {
        await request(base, "access/email/verify", { data: { email: email.value.trim(), token: code.value.trim() } });
        form.reset();
        showCode(false);
        await onSignIn();
      } else {
        await request(base, "access/email/send", { data: { email: email.value.trim() } });
        showCode(true);
        status.textContent = "Check your email for the one-time code.";
        code.focus();
      }
    } catch (error) {
      status.textContent = error.status === 429 ? "Too many requests. Wait a moment and try again." :
        awaitingCode ? "We couldn’t verify the code. Check it or start over." :
          "We couldn’t send a code. Try again.";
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

export function enablePilotAccess(base, publicDemo, onSignedIn) {
  const login = document.querySelectorAll("[data-pilot-login]");
  const account = document.querySelectorAll("[data-pilot-account]");
  const logout = document.querySelector("[data-pilot-logout]");
  if (!logout) return;
  const error = document.querySelector("[data-pilot-error]");
  const form = document.querySelector("#pilot-login");
  const playerAccess = document.querySelector("#player-access");
  const fallback = document.querySelector("[data-login-fallback]");
  const panel = document.querySelector("#my-games");
  const list = panel?.querySelector("[data-games-list]");
  const status = panel?.querySelector("[data-games-status]");
  const copies = [...document.querySelectorAll(publicDemo ? "[data-public-copy]" : "[data-pilot-copy]")]
    .map(node => [node, node.textContent]);
  const demo = document.querySelector("[data-midway-demo]");
  const originalDemoHref = demo?.getAttribute("href");
  const lobby = panel?.querySelector("[data-midway-lobby]");
  let pending;

  if (lobby) lobby.href = new URL("demo", base);

  function showCopy(enabled) {
    if (fallback) fallback.hidden = enabled;
    for (const [node, original] of copies) {
      node.textContent = enabled ? node.dataset[publicDemo ? "publicCopy" : "pilotCopy"] : original;
    }
    if (publicDemo && demo) demo.href = enabled ? new URL("demo", base) : originalDemoHref;
  }

  function showAccount(signedIn) {
    for (const control of login) control.hidden = signedIn;
    for (const control of account) control.hidden = !signedIn;
    if (form) form.hidden = true;
    if (playerAccess) playerAccess.hidden = signedIn;
    if (panel) panel.hidden = !signedIn;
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
    showAccount(false);
    showError("");

    try {
      const access = await request(base, "access", { signal });
      if (signal.aborted) return;
      if (publicDemo && (access.publicDemo !== true || access.supabaseLogin !== true || access.pilotLogin !== false ||
          !Array.isArray(access.modes) || access.modes.some(mode => mode !== "demo"))) {
        showCopy(false);
        return;
      }
      showCopy(true);
      if (!access.signedIn || !access.accountSession) {
        if (form && access.supabaseLogin) {
          showForm();
          if (location.hash === "#player-access") form.querySelector("#pilot-email").focus({ preventScroll: true });
        } else if (!access.supabaseLogin) showError("Sign-in is unavailable in this pilot.");
        return;
      }
      showAccount(true);
      if (panel && location.hash === "#my-games") panel.scrollIntoView();
    } catch {
      if (!signal.aborted) {
        if (publicDemo) showCopy(false);
        else showError("We couldn’t check your sign-in. Refresh the page to try again.");
      }
      return;
    }

    if (!panel) return;
    status.textContent = "Loading your games…";
    try {
      const { games } = await request(base, "partidas", { signal });
      if (signal.aborted) return;
      const entries = games.flatMap(game => gameEntry(base, game));
      list.replaceChildren(...entries);
      status.textContent = entries.length ? "" : "You don’t have any saved games yet.";
    } catch (error) {
      if (signal.aborted) return;
      if (error.status === 401) {
        showAccount(false);
        if (form) showForm();
        showError("Your session expired. Sign in again.");
      } else {
        status.textContent = "We couldn’t load your games. Refresh the page to try again.";
      }
    }
  }

  function showForm() {
    form.hidden = false;
    for (const control of login) control.hidden = true;
  }

  if (form) enableEmailForm(form, base, async () => {
    await refresh();
    if (!panel.hidden) {
      onSignedIn();
      location.hash = "my-games";
      panel.querySelector("h2").focus();
    }
  });

  logout.addEventListener("click", async () => {
    logout.disabled = true;
    try {
      await request(base, "access/email/logout", { data: {} });
      await refresh();
      if (location.hash === "#my-games") history.replaceState(null, "", "#player-access");
      const email = form?.querySelector("#pilot-email");
      const focus = [email, login[0]].find(control => control?.getClientRects().length) ||
        document.querySelector(".menu-toggle");
      focus.focus();
    } catch {
      showError("We couldn’t sign you out. Try again.");
    } finally {
      logout.disabled = false;
    }
  });

  addEventListener("pagehide", () => {
    pending?.abort();
    showAccount(false);
  });
  addEventListener("pageshow", event => {
    if (event.persisted) refresh();
  });
  refresh();
}
