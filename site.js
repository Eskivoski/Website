import { scenarios } from "./scenarios.js?v=play-1";
import { enableEmailForm, enablePilotAccess, matchesInstalledMidway, request, requestAccess } from "./pilot-access.js?v=midway-return-1";
import { scenarioRoutes, destination, matchesService, canLaunch, historicalAirId } from "./scenario-routes.js?v=historical-pilot-1";
import * as midwaySettings from "./pilot-settings.js?v=midway-install-1";

const installedMidway = midwaySettings.installedMidway === true;
const pilotBase = !installedMidway && midwaySettings.midwayPilot ? new URL("../", location.href) : null;
const publicBase = !installedMidway && midwaySettings.publicMidwayOrigin === location.origin
  ? new URL("/play/midway/", location.origin) : null;
const installedBase = installedMidway && location.protocol === "https:" ? new URL("/play/midway/", location.origin) : null;
const gameBase = pilotBase || publicBase || installedBase;
let navigationId = 0;
let approvedLaunch;

const dialog = document.querySelector("[data-play-login]");
const signInTemplate = dialog?.querySelector(".play-login-form").cloneNode(true);
let signInAttempt;
const playEnabled = Boolean(dialog && (pilotBase ? midwaySettings.scenarioPlay === true : gameBase));
const historicalPilot = playEnabled && pilotBase && midwaySettings.historicalPilot === true;
const localPilotScenario = playEnabled && pilotBase && midwaySettings.localPilotScenario;
const playCatalog = historicalPilot ? scenarios.map(scenario => scenario.cardArtwork === "scenario-battle-of-britain"
  ? { ...scenario, id: historicalAirId, launchBase: "britain/", localOnly: true } : scenario) : [...scenarios];
if (localPilotScenario) playCatalog.push({ ...localPilotScenario, localOnly: true });
const routes = gameBase && scenarioRoutes(playCatalog, gameBase);

const catalog = document.querySelector("#scenario-grid");
const cardTemplate = document.querySelector("#scenario-card");
if (catalog && cardTemplate) {
  const cards = document.createDocumentFragment();
  const packScenarios = document.querySelector("[data-pack-scenarios]");
  for (const [index, scenario] of playCatalog.entries()) {
    const card = cardTemplate.content.cloneNode(true);
    const art = card.querySelector(".scenario-art");
    const summary = card.querySelector(".scenario-details");
    const detailsLink = card.querySelector("[data-scenario-link]");
    if (scenario.demoId) {
      const demo = card.querySelector("[data-scenario-demo]");
      demo.href = pilotBase ? new URL("demo", pilotBase) : `#${scenario.demoId}`;
      if (scenario.demoId === "midway-demo") demo.dataset.midwayDemo = "";
    }

    if (playEnabled) {
      const play = card.querySelector("[data-scenario-play]");
      const status = card.querySelector(".scenario-play-status");
      card.querySelector("[data-scenario-demo]").hidden = true;
      play.hidden = false;
      if (scenario.id) play.dataset.scenarioId = scenario.id;
      play.setAttribute("aria-label", "Play: " + scenario.title);
      play.addEventListener("click", () => startScenario(scenario.id, play, status));
    }
    const heading = card.querySelector("h3");
    if (scenario.title === "Battle of Britain") {
      const smallWord = document.createElement("span");
      smallWord.className = "scenario-title-small-word";
      smallWord.textContent = "of";
      heading.replaceChildren("Battle ", smallWord, " Britain");
    } else {
      heading.textContent = scenario.title;
    }
    if (scenario.cardArtwork) {
      const artwork = `assets/artwork/cards/${scenario.cardArtwork}`;
      const image = document.createElement("img");
      image.alt = "";
      image.loading = "lazy";
      image.decoding = "async";
      image.width = 443;
      image.height = 246;
      image.sizes = "auto, (max-width: 760px) 50vw, (max-width: 1264px) 26vw, 320px";
      image.srcset = `${artwork}-443.png 443w, ${artwork}-886.png 886w`;
      image.src = `${artwork}-443.png`;
      art.replaceChildren(image);
    }
    summary.id = `scenario-details-${index + 1}`;
    summary.textContent = scenario.summary;
    detailsLink.href = `#${summary.id}`;
    detailsLink.setAttribute("aria-expanded", "false");
    detailsLink.setAttribute("aria-controls", summary.id);
    detailsLink.addEventListener("click", event => {
      const expanded = summary.hidden;
      summary.hidden = !expanded;
      detailsLink.setAttribute("aria-expanded", String(expanded));
      if (!expanded) event.preventDefault();
    });
    for (const link of card.querySelectorAll("a")) {
      link.setAttribute("aria-label", `${link.textContent}: ${scenario.title}`);
    }
    const packScenario = scenarios[index];
    if (packScenarios && packScenario) {
      const packCard = document.createElement("article");
      packCard.dataset.packScenario = packScenario.id ?? "";
      const copy = document.createElement("div");
      const titleRow = document.createElement("div");
      titleRow.className = "welcome-pack-card-title";
      const demo = document.createElement("button");
      demo.type = "button";
      demo.className = "button welcome-pack-demo";
      demo.textContent = "Demo";
      demo.setAttribute("aria-label", `Demo: ${scenario.title}`);
      demo.disabled = !(playEnabled && routes.get(packScenario.id));
      const status = document.createElement("p");
      status.className = "scenario-play-status";
      status.setAttribute("role", "status");
      status.hidden = true;
      if (!demo.disabled) demo.addEventListener("click", () => startScenario(packScenario.id, demo, status, true));
      const description = document.createElement("p");
      description.textContent = scenario.summary;
      titleRow.append(heading.cloneNode(true), demo);
      copy.append(titleRow, description, status);
      packCard.append(art.cloneNode(true), copy);
      packScenarios.append(packCard);
    }
    cards.append(card);
  }
  catalog.append(cards);
}

const menuButton = document.querySelector(".menu-toggle");
const navigation = document.querySelector("#primary-nav");
const mobileMenu = matchMedia("(max-width: 760px)");
const playerAccess = document.querySelector("#player-access");

function setMenuOpen(open) {
  menuButton.setAttribute("aria-expanded", String(open));
}

menuButton.addEventListener("click", () => {
  setMenuOpen(menuButton.getAttribute("aria-expanded") === "false");
});

navigation.addEventListener("click", event => {
  if (event.target.closest('a:not([href="#player-access"]), [data-pilot-logout]') &&
      menuButton.getAttribute("aria-expanded") === "true") {
    menuButton.focus();
    setMenuOpen(false);
  }
});

document.querySelector(".site-header").addEventListener("keydown", event => {
  if (event.key === "Escape" && menuButton.getAttribute("aria-expanded") === "true") {
    menuButton.focus();
    setMenuOpen(false);
  }
});

if (playerAccess) {
  function showPlayerAccess() {
    if (mobileMenu.matches) setMenuOpen(true);
    playerAccess.querySelector("form:not([hidden]) input:not([hidden])")?.focus({ preventScroll: true });
  }

  addEventListener("hashchange", () => {
    if (location.hash === "#player-access") showPlayerAccess();
  });
  document.addEventListener("click", event => {
    if (!event.defaultPrevented && event.target.closest('a[href="#player-access"]')) showPlayerAccess();
  });
  if (location.hash === "#player-access") showPlayerAccess();
}

mobileMenu.addEventListener("change", () => {
  setMenuOpen(mobileMenu.matches && !!playerAccess && location.hash === "#player-access");
});

const isSubscriptionView = () => location.hash === "#welcome-pack-subscribe";
const isWelcomePackView = () => location.hash === "#welcome-pack" || isSubscriptionView();
const demoView = document.querySelector("#midway-demo");
let onPeerSessionChange;
let recheckRoomAfterSignOut;
const { refresh: refreshAccess, notifySignedIn, signOut, clearAccount } = (gameBase && enablePilotAccess(
  gameBase, Boolean(publicBase), () => setMenuOpen(false),
  { modalSignIn: playEnabled, familyPilot: Boolean(localPilotScenario || historicalPilot), installedMidway, routes,
    onPeerSessionChange: change => onPeerSessionChange?.(change),
    recheckRoomAfterSignOut: () => recheckRoomAfterSignOut?.() }
)) || {};

if (demoView) {
  const content = document.querySelector("main");
  const homepage = content.querySelector("[data-home-view]");
  const welcomePack = content.querySelector("#welcome-pack");
  const profile = content.querySelector("#my-games");
  let frame = demoView.querySelector("[data-demo-frame]");
  const title = demoView.querySelector("h2");

  const routeStatus = demoView.querySelector("[data-route-status]");
  const recovery = demoView.querySelector("[data-route-recovery]");
  const gameEdges = [...document.querySelectorAll(".game-edge")].map(edge => {
    const button = edge.querySelector(".game-edge-toggle");
    const bar = document.getElementById(button.getAttribute("aria-controls"));
    let hovered = false;
    let pinned = false;
    const update = () => {
      const expanded = pinned || hovered || bar.contains(document.activeElement);
      bar.hidden = !button.hidden && !expanded;
      button.setAttribute("aria-expanded", String(!button.hidden && expanded));
      if (bar.hidden && bar.id === "site-header") setMenuOpen(false);
    };
    edge.addEventListener("pointerenter", event => {
      if (button.hidden || event.pointerType !== "mouse") return;
      hovered = true;
      update();
    });
    edge.addEventListener("pointerleave", () => {
      hovered = false;
      update();
    });
    bar.addEventListener("focusout", () => queueMicrotask(update));
    button.addEventListener("click", () => {
      pinned = bar.hidden;
      hovered = false;
      update();
    });
    return active => {
      if (active === !button.hidden) return;
      hovered = pinned = false;
      button.hidden = !active;
      update();
    };
  });

  function incomingRoomLink() {
    if (!installedMidway) return null;
    const match = /^(#play=[^&]+)&(invite|return)=([a-f0-9]{64})$/.exec(location.hash);
    const game = match && routes?.fromHash(match[1]);
    if (!game?.suffix.startsWith("partida/") || game.hash !== match[1]) return null;
    // Keep the secret in the fragment until Core consumes it. Only the room
    // bookmark belongs in the parent history.
    history.replaceState(history.state, "", game.hash);
    const url = new URL(game.url);
    url.hash = match[2] + "=" + match[3];
    return { game, url };
  }

  function showFrame(src) {
    recovery.hidden = true;
    frame.src = src;
    frame.hidden = false;
  }

  function clearFrame() {
    // History can restore a child document independently of the iframe's src.
    // Drop its browsing context before checking the current account.
    const blank = frame.cloneNode(false);
    blank.hidden = true;
    blank.removeAttribute("src");
    frame.replaceWith(blank);
    frame = blank;
  }

  function bookmarkedGame() {
    if (!playEnabled) return null;
    if (installedMidway && location.hash === "#midway-demo") {
      return destination(routes.get("midway-1942"), "demo");
    }
    return routes.fromHash(location.hash);
  }

  function signInToReopen(game, current) {
    if (installedMidway) {
      clearAccount();
      recovery.hidden = false;
    }
    routeStatus.textContent = "Sign in to open this game.";
    showSignIn(signInBase(game.route), "Sign in with your email to return to " + game.route.title + ".", async () => {
      if (current !== navigationId) return;
      if (installedMidway && game.suffix.startsWith("partida/")) {
        showCurrentView();
        return;
      }
      const signedIn = await refreshAccess();
      if (current !== navigationId) return;
      if (signedIn) showCurrentView();
      else routeStatus.textContent = "We couldn’t verify your session. Sign in again.";
    });
  }

  onPeerSessionChange = change => {
    const current = ++navigationId;
    approvedLaunch = null;
    discardSignIn();
    const game = bookmarkedGame();
    if (!game) return;
    if (change === "signed-in") {
      showCurrentView();
      return;
    }
    (installedMidway ? content : title).focus();
    clearFrame();
    routeStatus.hidden = false;
    signInToReopen(game, current);
  };

  if (playEnabled && installedMidway) {
    recovery.querySelector("[data-retry]").addEventListener("click", showCurrentView);

    recheckRoomAfterSignOut = () => {
      const game = bookmarkedGame();
      if (game) return reopen(game, navigationId);
    };

    for (const button of content.querySelectorAll("[data-switch-account]")) {
      button.addEventListener("click", async () => {
        const game = bookmarkedGame();
        const current = ++navigationId;
        approvedLaunch = null;
        clearFrame();
        const signedOut = await signOut();
        if (current !== navigationId) return;
        if (!signedOut) return;
        button.focus();
        if (game) signInToReopen(game, current);
        else showSignIn(gameBase, "Sign in with the email you used to play.", openVerifiedProfile);
      });
    }
    document.querySelector("[data-pilot-logout]").addEventListener("click", () => {
      clearFrame();
      if (bookmarkedGame()) {
        routeStatus.hidden = recovery.hidden = false;
        routeStatus.textContent = "Checking access…";
      }
    });
  }

  document.querySelector(".skip-link").addEventListener("click", event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    content.focus();
  });

  async function reopen(game, current) {
    routeStatus.hidden = false;
    routeStatus.textContent = "Checking access…";
    const unavailable = "This game is unavailable for your account.";
    try {
      if (installedMidway && game.suffix.startsWith("partida/")) {
        const result = await refreshAccess({ room: game });
        if (current !== navigationId || result === undefined) return;
        if (result === false) return signInToReopen(game, current);
        if (!result.allowed) {
          routeStatus.textContent = result.incompatible ? "The game service does not match this scenario." : unavailable;
          return;
        }
        routeStatus.hidden = true;
        showFrame(game.url.href);
        return;
      }
      const { access, viewTag } = await requestAccess(game.route.base, { scenarioId: game.route.id });
      if (current !== navigationId) return;
      if (!acceptsService(game.route, access, viewTag) || access.supabaseLogin !== true) {
        routeStatus.textContent = "The game service does not match this scenario.";
        return;
      }
      if (!verified(access)) {
        signInToReopen(game, current);
        return;
      }
      let allowed = canLaunch(access, game.suffix, game.route);
      // Sponsored guests can return without a creation mode. A local pilot
      // requires a current entitlement as well as a matching room in My Games.
      if (game.suffix.startsWith("partida/") &&
          (!game.route.localOnly || canLaunch(access, "", game.route))) {
        const { games } = await request(gameBase, "partidas", { viewTag });
        if (current !== navigationId) return;
        allowed = games.some(row => routes.room(row)?.hash === game.hash);
      }
      if (!allowed) {
        routeStatus.textContent = unavailable;
        return;
      }
      routeStatus.hidden = true;
      showFrame(game.url.href);
    } catch (error) {
      if (current !== navigationId) return;
      if (installedMidway && error.status === 401) return signInToReopen(game, current);
      routeStatus.textContent = error.status === 409 ? "This saved game requires a different scenario revision." :
        error.status === 403 ? unavailable : "We couldn’t verify access to this game.";
    } finally {
      if (installedMidway && current === navigationId) recovery.hidden = routeStatus.hidden;
    }
  }

  function showCurrentView() {
    const current = ++navigationId;
    const incoming = incomingRoomLink();
    const game = incoming?.game || bookmarkedGame();
    if (game && location.hash === "#midway-demo") history.replaceState(history.state, "", game.hash);
    const approved = approvedLaunch === location.hash;
    approvedLaunch = null;
    const legacyDemo = !installedMidway && location.hash === "#midway-demo";
    const frameSource = game?.url.href || (legacyDemo
      ? gameBase ? new URL("demo", gameBase).href : frame.dataset.demoSrc
      : null);
    const showProfile = location.hash === "#my-games";
    const showPack = Boolean(welcomePack && isWelcomePackView());
    const returningFromPack = welcomePack?.hidden === false && !location.hash;
    const showHome = !frameSource && !showProfile && !showPack;
    const changed = homepage.hidden === showHome ||
      profile.hidden === showProfile || demoView.hidden === Boolean(frameSource);
    homepage.hidden = !showHome;
    if (welcomePack) welcomePack.hidden = !showPack;
    profile.hidden = !showProfile;
    if (installedMidway) {
      const gamesLink = navigation.querySelector('[href="#my-games"]');
      if (showProfile) gamesLink.setAttribute("aria-current", "page");
      else gamesLink.removeAttribute("aria-current");
    }
    demoView.hidden = !frameSource;
    recovery.hidden = true;
    routeStatus.hidden = true;
    clearFrame();
    const gameView = installedMidway && Boolean(frameSource);
    document.body.classList.toggle("midway-game-view", gameView);
    if (gameView) content.focus({ preventScroll: true });
    for (const setActive of gameEdges) setActive(gameView);
    if (frameSource) {
      frame.title = game ? game.route.title + " game" : "Midway playable demo";
      if (incoming) {
        const child = frame;
        // Core can sign in and reload this room after admitting the guest.
        // Refresh the header without replacing the live frame or its OTP form.
        child.addEventListener("load", () => {
          if (current === navigationId && child.contentDocument?.location.pathname === game.url.pathname) {
            refreshAccess({ room: game }).catch(() => {});
          }
        });
        frame.hidden = false;
        frame.contentWindow.location.replace(incoming.url.href);
      } else if (game && !approved) reopen(game, current);
      else showFrame(frameSource);
      if (!gameView) title.focus();
    } else if (showProfile) {
      content.scrollTop = 0;
      document.querySelector("#my-games-title").focus({ preventScroll: true });
    } else if (showPack) {
      if (isSubscriptionView()) {
        const offerHeading = document.querySelector("#pack-offer-title");
        offerHeading.focus({ preventScroll: true });
        offerHeading.scrollIntoView({ block: "start" });
      } else {
        content.scrollTop = 0;
        document.querySelector("#welcome-pack-title").focus({ preventScroll: true });
      }
    } else if (changed) {
      const targetId = returningFromPack ? "pack-title" : location.hash.slice(1);
      const destination = document.getElementById(targetId) || content;
      destination.setAttribute("tabindex", "-1");
      destination.focus({ preventScroll: true });
      if (destination !== content) destination.scrollIntoView();
      else content.scrollTop = 0;
    }
  }

  addEventListener("hashchange", () => {
    discardSignIn();
    showCurrentView();
  });
  addEventListener("pagehide", event => {
    ++navigationId;
    approvedLaunch = null;
    discardSignIn();
    if (event.persisted && bookmarkedGame()) {
      clearFrame();
    }
  });
  addEventListener("pageshow", event => {
    if (event.persisted && bookmarkedGame()) showCurrentView();
  });
  showCurrentView();
}

function discardSignIn() {
  if (!signInAttempt) return;
  signInAttempt.abort();
  signInAttempt = null;
  if (dialog.open) dialog.close();
  dialog.querySelector(".play-login-form").replaceWith(signInTemplate.cloneNode(true));
}

dialog?.addEventListener("close", () => {
  if (!dialog.open) discardSignIn();
});

function showSignIn(base, description, resume) {
  if (dialog.open) return;
  discardSignIn();
  const form = dialog.querySelector(".play-login-form");
  signInAttempt = new AbortController();
  dialog.querySelector("#play-login-description").textContent = description;
  enableEmailForm(form, base, async () => {
    if (!dialog.open || !form.isConnected) return;
    discardSignIn();
    notifySignedIn();
    await resume();
  }, signInAttempt.signal);
  dialog.showModal();
}

if (gameBase && !installedMidway && document.querySelector("[data-pack-purchase]")) {
  const purchase = document.querySelector("[data-pack-purchase]");
  const buy = purchase.querySelector("[data-pack-buy]");
  const status = document.querySelector("[data-pack-status]");
  const returnUrl = new URL(location.href);
  const outcome = returnUrl.searchParams.get("pack");
  let checkingPayment = outcome === "complete";
  let offer;

  if (outcome === "cancel" || outcome === "complete") {
    for (const key of ["pack", "token", "PayerID", "subscription_id", "ba_token"]) returnUrl.searchParams.delete(key);
    returnUrl.hash = "welcome-pack";
    history.replaceState(history.state, "", returnUrl);
    dispatchEvent(new HashChangeEvent("hashchange"));
  }

  function report(message) {
    status.hidden = !message;
    status.textContent = message;
  }

  async function loadOffer() {
    offer = null;
    purchase.hidden = true;
    const availability = document.querySelector("[data-pack-availability]");
    availability.hidden = false;
    try {
      const available = await request(gameBase, "welcome-pack/offer");
      const included = new Set(available.scenarios.map(item => item.id));
      if (![...included].every(id => routes.get(id)?.localOnly === false)) {
        return;
      }
      const formatted = new Intl.NumberFormat(document.documentElement.lang, {
        style: "currency", currency: available.currency
      }).format(Number(available.amount));
      const unit = available.intervalUnit.toLowerCase();
      const period = available.intervalCount === 1 ? unit : `${available.intervalCount} ${unit}s`;
      purchase.querySelector("[data-pack-price]").textContent =
        available.renewal === "manual" ? `${formatted} for ${period}. Renew manually when your access ends.` :
          `${formatted} every ${period}. Renews automatically until you cancel in PayPal.`;
      purchase.querySelector("[data-pack-included]").textContent = available.scenarios.map(item => item.title).join(" · ");
      purchase.querySelector("[data-pack-seller]").textContent =
        `${available.seller.name} · ${available.seller.address} · ${available.seller.email}`;
      for (const card of document.querySelectorAll("[data-pack-scenario]")) {
        card.hidden = !included.has(card.dataset.packScenario);
      }
      offer = available;
      purchase.hidden = false;
      availability.hidden = true;
    } catch (error) {
      if (error.status !== 404) report("The Welcome Pack price is unavailable. Try again later.");
    }
  }

  function showPaidAccess(paidThrough) {
    checkingPayment = true;
    buy.textContent = "Check access";
    const date = new Intl.DateTimeFormat(document.documentElement.lang, {
      dateStyle: "long", timeZone: "UTC"
    }).format(paidThrough);
    report(`Payment confirmed. Your current paid period runs through ${date} (UTC).`);
  }

  function showExpiredAccess() {
    checkingPayment = false;
    buy.textContent = offer?.renewal === "manual" ? "Renew with PayPal" : "Subscribe with PayPal";
    report("Your paid period has ended. You can renew with PayPal.");
  }

  async function checkout() {
    if (buy.disabled || (!checkingPayment && !offer)) return;
    buy.disabled = true;
    report(checkingPayment ? "Checking your PayPal payment…" : "Preparing your PayPal checkout…");
    try {
      const result = await request(gameBase, checkingPayment ? "welcome-pack/complete" : "welcome-pack/create", {
        data: checkingPayment ? {} : { offer: offer.key }, timeoutMs: 25000
      });
      if (result.approvalUrl) {
        const approval = new URL(result.approvalUrl);
        if (!["https://www.paypal.com", "https://www.sandbox.paypal.com"].includes(approval.origin) ||
            approval.username || approval.password) throw new Error("Invalid PayPal destination");
        location.assign(approval);
        return;
      }
      if (result.status === "paid") {
        showPaidAccess(result.paidThrough);
        await refreshAccess?.();
      } else if (result.status === "ended") {
        showExpiredAccess();
      } else if (result.status === "pending") {
        checkingPayment = true;
        buy.textContent = "Check payment again";
        report("PayPal has not confirmed your payment yet. Check again to update your access.");
      } else if (result.status === "linked") {
        checkingPayment = true;
        buy.textContent = "Check access";
        report("A PayPal subscription or checkout is already linked to this profile. Manage it in PayPal or contact support.");
      } else if (result.status === "offer-changed") {
        await loadOffer();
        report("The offer changed. Review the current price before continuing.");
      } else {
        checkingPayment = false;
        buy.textContent = "Subscribe with PayPal";
        report("We could not confirm a payment. You can continue to PayPal.");
      }
    } catch (error) {
      if (error.status === 401) {
        report("Sign in to link the payment to your player profile.");
        showSignIn(gameBase, "Sign in to purchase the Welcome Pack.", checkout);
      } else {
        report("PayPal could not confirm the checkout yet. Try again to check your subscription.");
      }
    } finally {
      buy.disabled = false;
    }
  }

  buy.addEventListener("click", checkout);
  let offerLoading;
  async function initializePackPurchase() {
    await loadOffer();
    if (outcome === "cancel") report("PayPal checkout was cancelled.");
    if (checkingPayment) await checkout();
    else if (outcome !== "cancel" && offer?.renewal === "manual") {
      buy.disabled = true;
      try {
        const result = await request(gameBase, "welcome-pack/complete", { data: {} });
        if (result.status === "paid") showPaidAccess(result.paidThrough);
        if (result.status === "ended") showExpiredAccess();
      } catch {
        // A signed-out visitor can still start checkout and sign in from the button.
      } finally {
        buy.disabled = false;
      }
    }
  }
  function showPackPurchase() {
    if (isWelcomePackView()) offerLoading ??= initializePackPurchase();
  }
  document.querySelector("[data-pack-subscribe]")?.addEventListener("click", async event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    showPackPurchase();
    await offerLoading;
    if (isWelcomePackView()) await checkout();
  });
  addEventListener("hashchange", showPackPurchase);
  showPackPurchase();
}

const legalSeller = document.querySelector("[data-pack-legal-seller]");
if (gameBase && !installedMidway && legalSeller) {
  request(gameBase, "welcome-pack/offer").then(({ seller, renewal }) => {
    legalSeller.textContent = `${seller.name} · ${seller.address} · ${seller.email}`;
    if (renewal === "automatic") {
      document.querySelector("[data-pack-renewal-terms]").textContent =
        "The subscription renews at the interval shown at checkout. Cancel in PayPal to stop future charges and keep your paid access until it expires.";
    }
  }).catch(() => {});
}

function acceptsService(route, access, viewTag) {
  return installedMidway ? matchesInstalledMidway(access, viewTag) : access && matchesService(route, access, publicBase);
}

function signInBase(route) {
  return route.localOnly ? gameBase : route.base;
}

function verified(access) {
  return access.signedIn === true && access.accountSession === true;
}

async function startScenario(scenarioId, button, status, demoOnly = false) {
  const current = ++navigationId;
  button.disabled = true;
  status.hidden = false;
  status.textContent = "Checking access…";
  try {
    const route = routes.get(scenarioId);
    if (!route) {
      status.textContent = "This scenario is not available to play yet.";
      return;
    }
    const { access, viewTag } = await requestAccess(route.base, { scenarioId: route.id });
    if (current !== navigationId) return;
    if (!acceptsService(route, access, viewTag)) {
      status.textContent = "The game service does not match this scenario.";
      return;
    }
    if (access.supabaseLogin !== true) throw new Error("Scenario sign-in unavailable");
    if (!verified(access)) {
      status.hidden = true;
      showSignIn(signInBase(route), "Sign in with your email to play " + route.title + ".", async () => {
        const signedIn = await refreshAccess();
        if (current !== navigationId) return;
        if (!signedIn) {
          status.hidden = false;
          status.textContent = "We couldn’t verify your session. Sign in again.";
          return;
        }
        await startScenario(scenarioId, button, status, demoOnly);
      });
      return;
    }
    const suffix = !demoOnly && canLaunch(access, "", route) ? "" : "demo";
    if (!canLaunch(access, suffix, route)) {
      status.textContent = "Your account cannot access this scenario.";
      return;
    }
    status.hidden = true;
    status.textContent = "";
    approvedLaunch = destination(route, suffix).hash;
    location.hash = approvedLaunch;
  } catch (error) {
    status.textContent = error.status === 404 ? "This scenario is not available to play yet." :
      "We couldn’t verify access to this scenario. Try again.";
  } finally {
    if (current !== navigationId) status.hidden = true;
    button.disabled = false;
  }
}

function showMyGames() {
  setMenuOpen(false);
  location.hash = "my-games";
}

async function openVerifiedProfile() {
  const current = navigationId;
  if (await refreshAccess() === true && current === navigationId) showMyGames();
}

if (playEnabled) {
  document.querySelector("[data-pilot-logout]").addEventListener("click", () => {
    ++navigationId;
    approvedLaunch = null;
  });
  async function openAccount() {
    if (installedMidway && routes.fromHash(location.hash)?.suffix.startsWith("partida/")) {
      onPeerSessionChange("signed-out");
      return;
    }
    const current = navigationId;
    const signedIn = await refreshAccess();
    if (current !== navigationId) return;
    if (signedIn === true) showMyGames();
    if (signedIn === false) {
      showSignIn(gameBase, "Use your email to receive a one-time code.", openVerifiedProfile);
    }
  }
  if (installedMidway) {
    document.querySelector("[data-games-recovery] [data-retry]").addEventListener("click", openAccount);
    document.querySelector("[data-profile-sign-in] a").addEventListener("click", event => {
      event.preventDefault();
      openAccount();
    });
  }
  document.querySelector("[data-pilot-login]").addEventListener("click", event => {
    event.preventDefault();
    openAccount();
  });
  addEventListener("hashchange", () => {
    if (location.hash === "#player-access") openAccount();
    if (location.hash === "#my-games") refreshAccess();
  });
  if (location.hash === "#player-access") openAccount();
  else refreshAccess();
} else {
  refreshAccess?.();
}
