const preferenceKey = "eskivoski.cookie-preferences";
const policyVersion = 1;
const lifetime = 180 * 24 * 60 * 60 * 1000;
const status = document.querySelector("[data-cookie-status]");
const dialog = document.querySelector("[data-cookie-dialog]");
const trigger = document.querySelector("[data-cookie-trigger]");

function hasCurrentPreference() {
  try {
    const preference = JSON.parse(localStorage.getItem(preferenceKey));
    return preference?.version === policyVersion && Number.isFinite(preference.savedAt) &&
      preference.savedAt <= Date.now() && Date.now() - preference.savedAt < lifetime &&
      preference.choice === "essential-only";
  } catch {
    return false;
  }
}

for (const button of document.querySelectorAll("[data-keep-essential]")) {
  button.hidden = false;
  button.addEventListener("click", () => {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify({
        version: policyVersion,
        savedAt: Date.now(),
        choice: "essential-only",
      }));
      status.textContent = "Saved for this browser. Optional technologies remain off.";
      if (dialog) dialog.close();
    } catch {
      status.textContent = "Your browser could not save this choice. Optional technologies remain off.";
    }
  });
}

if (dialog && typeof dialog.showModal === "function") {
  trigger.addEventListener("click", event => {
    event.preventDefault();
    dialog.showModal();
  });
  if (!hasCurrentPreference()) dialog.showModal();
} else if (hasCurrentPreference()) {
  status.textContent = "Current preference: essential only.";
}
