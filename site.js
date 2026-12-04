import { scenarios } from "./scenarios.js";

const catalog = document.querySelector("#scenario-grid");
const cardTemplate = document.querySelector("#scenario-card");
const cards = document.createDocumentFragment();

for (const scenario of scenarios) {
  const card = cardTemplate.content.cloneNode(true);
  const art = card.querySelector(".scenario-art");

  card.querySelector("h3").textContent = scenario.title;
  if (scenario.art) art.dataset.art = scenario.art;
  if (scenario.artwork) {
    const image = document.createElement("img");
    image.src = scenario.artwork;
    image.alt = "";
    image.loading = "lazy";
    art.replaceChildren(image);
  }
  for (const link of card.querySelectorAll("a")) {
    link.setAttribute("aria-label", `${link.textContent}: ${scenario.title}`);
  }
  cards.append(card);
}
catalog.append(cards);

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
