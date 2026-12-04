import { scenarios } from "./scenarios.js";

const catalog = document.querySelector("#scenario-grid");
const cardTemplate = document.querySelector("#scenario-card");
if (catalog && cardTemplate) {
  const cards = document.createDocumentFragment();
  for (const [index, scenario] of scenarios.entries()) {
    const card = cardTemplate.content.cloneNode(true);
    const art = card.querySelector(".scenario-art");
    const summary = card.querySelector(".scenario-details");
    const detailsLink = card.querySelector("[data-scenario-link]");

    card.querySelector("h3").textContent = scenario.title;
    if (scenario.art) art.dataset.art = scenario.art;
    if (scenario.artwork) {
      const image = document.createElement("img");
      image.src = scenario.artwork;
      image.alt = "";
      image.loading = "lazy";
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

function setMenuOpen(open) {
  menuButton.setAttribute("aria-expanded", String(open));
}

menuButton.addEventListener("click", () => {
  setMenuOpen(menuButton.getAttribute("aria-expanded") === "false");
});

navigation.addEventListener("click", event => {
  if (event.target.closest("a") && menuButton.getAttribute("aria-expanded") === "true") {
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

matchMedia("(max-width: 760px)").addEventListener("change", () => setMenuOpen(false));
