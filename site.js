import { scenarios } from "./scenarios.js?v=7";
import { enablePilotAccess } from "./pilot-access.js?v=signin-2";
import * as midwaySettings from "./pilot-settings.js?v=public-1";

const pilotBase = midwaySettings.midwayPilot ? new URL("../", location.href) : null;
const publicBase = midwaySettings.publicMidwayOrigin === location.origin ? new URL("/play/midway/", location.origin) : null;

const catalog = document.querySelector("#scenario-grid");
const cardTemplate = document.querySelector("#scenario-card");
if (catalog && cardTemplate) {
  const cards = document.createDocumentFragment();
  for (const [index, scenario] of scenarios.entries()) {
    const card = cardTemplate.content.cloneNode(true);
    const art = card.querySelector(".scenario-art");
    const summary = card.querySelector(".scenario-details");
    const detailsLink = card.querySelector("[data-scenario-link]");
    if (scenario.demoId) {
      const demo = card.querySelector(".scenario-actions a");
      demo.href = pilotBase ? new URL("demo", pilotBase) : `#${scenario.demoId}`;
      if (scenario.demoId === "midway-demo") demo.dataset.midwayDemo = "";
    }

    card.querySelector("h3").textContent = scenario.title;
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

const demoView = document.querySelector("#midway-demo");
if (demoView) {
  const homepage = document.querySelector("main");
  const frame = demoView.querySelector("[data-demo-frame]");
  const title = demoView.querySelector("h2");
  const skipLink = document.querySelector(".skip-link");
  skipLink.addEventListener("click", event => {
    if (demoView.hidden) return;
    event.preventDefault();
    title.focus();
  });

  function showCurrentView() {
    const showDemo = location.hash === "#midway-demo";
    if (showDemo && pilotBase) return location.replace(new URL("demo", pilotBase));
    if (showDemo === !demoView.hidden) return;
    homepage.hidden = showDemo;
    demoView.hidden = !showDemo;
    skipLink.href = showDemo ? "#demo-title" : "#main-content";
    if (showDemo) {
      if (!frame.hasAttribute("src")) frame.src = frame.dataset.demoSrc || "/proyectos/midway/";
      title.focus();
    } else {
      const destination = document.getElementById(location.hash.slice(1)) || homepage;
      destination.setAttribute("tabindex", "-1");
      destination.focus({ preventScroll: true });
      if (destination !== homepage) destination.scrollIntoView();
    }
  }

  // Keep the game loaded while the player browses the catalog.
  addEventListener("hashchange", showCurrentView);
  showCurrentView();
}

if (pilotBase || publicBase) enablePilotAccess(pilotBase || publicBase, !pilotBase, () => setMenuOpen(false));
