import { scenarios } from "./scenarios.js?v=play-1";
import { enableEmailForm, enablePilotAccess, request } from "./pilot-access.js?v=welcome-pack-2";
import * as midwaySettings from "./pilot-settings.js?v=public-1";

const pilotBase = midwaySettings.midwayPilot ? new URL("../", location.href) : null;
const publicBase = midwaySettings.publicMidwayOrigin === location.origin ? new URL("/play/midway/", location.origin) : null;
const gameBase = pilotBase || publicBase;

const dialog = document.querySelector("[data-play-login]");
const playEnabled = Boolean(dialog && (pilotBase ? midwaySettings.scenarioPlay === true : publicBase));

const catalog = document.querySelector("#scenario-grid");
const cardTemplate = document.querySelector("#scenario-card");
if (catalog && cardTemplate) {
  const cards = document.createDocumentFragment();
  const packScenarios = document.querySelector("[data-pack-scenarios]");
  for (const [index, scenario] of scenarios.entries()) {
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
    if (packScenarios) {
      const packCard = document.createElement("article");
      packCard.dataset.packScenario = scenario.id ?? "";
      const copy = document.createElement("div");
      const titleRow = document.createElement("div");
      titleRow.className = "welcome-pack-card-title";
      const demo = document.createElement("button");
      demo.type = "button";
      demo.className = "button welcome-pack-demo";
      demo.textContent = "Demo";
      demo.setAttribute("aria-label", `Demo: ${scenario.title}`);
      demo.disabled = !(playEnabled && scenario.id && scenario.launchBase);
      const status = document.createElement("p");
      status.className = "scenario-play-status";
      status.setAttribute("role", "status");
      status.hidden = true;
      if (!demo.disabled) demo.addEventListener("click", () => startScenario(scenario.id, demo, status));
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
if (demoView) {
  const content = document.querySelector("main");
  const homepage = content.querySelector("[data-home-view]");
  const welcomePack = content.querySelector("#welcome-pack");
  const profile = content.querySelector("#my-games");
  const frame = demoView.querySelector("[data-demo-frame]");
  const title = demoView.querySelector("h2");

  function gameFromHash() {
    if (!playEnabled || !location.hash.startsWith("#play=")) return null;
    try {
      const path = decodeURIComponent(location.hash.slice(6));
      const game = new URL(path, location.origin);
      if (game.origin !== location.origin || game.pathname !== path || game.search || game.hash) return null;
      return scenarios.some(scenario => {
        if (!scenario.launchBase) return false;
        const base = new URL(scenario.launchBase, gameBase);
        if (base.origin !== location.origin || !path.startsWith(base.pathname)) return false;
        return /^(?:demo|partida\/[a-f0-9]{24})?$/.test(path.slice(base.pathname.length));
      }) ? game : null;
    } catch {
      return null;
    }
  }

  function showCurrentView() {
    const game = gameFromHash();
    const legacyDemo = location.hash === "#midway-demo";
    const frameSource = game?.href || (legacyDemo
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
    demoView.hidden = !frameSource;
    if (frameSource) {
      if (frame.getAttribute("src") !== frameSource) frame.src = frameSource;
      title.focus();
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

  addEventListener("hashchange", showCurrentView);
  showCurrentView();
}

const refreshAccess = gameBase
  ? enablePilotAccess(gameBase, !pilotBase, () => setMenuOpen(false), { modalSignIn: playEnabled })
  : null;
const signInTemplate = dialog?.querySelector(".play-login-form").cloneNode(true);

function showSignIn(base, description, resume) {
  if (dialog.open) return;
  const form = signInTemplate.cloneNode(true);
  dialog.querySelector(".play-login-form").replaceWith(form);
  dialog.querySelector("#play-login-description").textContent = description;
  enableEmailForm(form, base, async () => {
    if (!dialog.open || !form.isConnected) return;
    dialog.close();
    await resume();
  });
  dialog.showModal();
}

if (gameBase && document.querySelector("[data-pack-purchase]")) {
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
      if (![...included].every(id => scenarios.some(scenario => scenario.id === id && scenario.launchBase))) {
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
if (gameBase && legalSeller) {
  request(gameBase, "welcome-pack/offer").then(({ seller, renewal }) => {
    legalSeller.textContent = `${seller.name} · ${seller.address} · ${seller.email}`;
    if (renewal === "automatic") {
      document.querySelector("[data-pack-renewal-terms]").textContent =
        "The subscription renews at the interval shown at checkout. Cancel in PayPal to stop future charges and keep your paid access until it expires.";
    }
  }).catch(() => {});
}

async function startScenario(scenarioId, button, status) {
  button.disabled = true;
  status.hidden = false;
  status.textContent = "Checking access…";
  try {
    const scenario = scenarioId && scenarios.find(item => item.id === scenarioId);
    if (!scenario?.launchBase) {
      status.textContent = "This scenario is not available to play yet.";
      return;
    }
    const base = new URL(scenario.launchBase, gameBase);
    if (base.origin !== location.origin || !base.pathname.endsWith("/") || base.search || base.hash) {
      throw new Error("Invalid scenario launch path");
    }
    const access = await request(base, "access?" + new URLSearchParams({ scenarioId }));
    // The existing public Midway demo reports its mode without a scenario ID.
    const publicMidwayDemo = base.href === publicBase?.href && scenario.demoId === "midway-demo" &&
      access.publicDemo === true && !access.publicPayments && access.scenarioId === undefined;
    if (access.scenarioId !== scenarioId && !publicMidwayDemo) {
      status.textContent = "The game service does not match this scenario.";
      return;
    }
    if (access.supabaseLogin !== true) throw new Error("Scenario sign-in unavailable");
    if (access.signedIn !== true || access.accountSession !== true) {
      status.hidden = true;
      showSignIn(base, "Sign in with your email to play " + scenario.title + ".", openVerifiedProfile);
      return;
    }
    const available = Array.isArray(access.modes) ? access.modes : [];
    const destination = available.includes("ai") || available.includes("pvp") ? base :
      available.includes("demo") ? new URL("demo", base) : null;
    if (!destination) {
      status.textContent = "Your account cannot access this scenario.";
      return;
    }
    status.hidden = true;
    status.textContent = "";
    location.hash = "play=" + encodeURIComponent(destination.pathname);
  } catch (error) {
    status.textContent = error.status === 404 ? "This scenario is not available to play yet." :
      "We couldn’t verify access to this scenario. Try again.";
  } finally {
    button.disabled = false;
  }
}

function showMyGames() {
  setMenuOpen(false);
  location.hash = "my-games";
}

async function openVerifiedProfile() {
  if (await refreshAccess() === true) showMyGames();
}

if (playEnabled) {
  let accountCheck;
  function checkAccount() {
    accountCheck ??= refreshAccess().finally(() => { accountCheck = null; });
    return accountCheck;
  }
  async function openAccount() {
    const signedIn = await checkAccount();
    if (signedIn === true) showMyGames();
    if (signedIn === false) {
      showSignIn(gameBase, "Use your email to receive a one-time code.", openVerifiedProfile);
    }
  }
  document.querySelector("[data-pilot-login]").addEventListener("click", event => {
    event.preventDefault();
    openAccount();
  });
  addEventListener("hashchange", () => {
    if (location.hash === "#player-access") openAccount();
    if (location.hash === "#my-games") checkAccount();
  });
  if (location.hash === "#player-access") openAccount();
  else checkAccount();
} else {
  refreshAccess?.();
}
