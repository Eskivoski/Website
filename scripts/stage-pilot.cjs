"use strict";

const fs = require("node:fs");
const path = require("node:path");

const source = path.resolve(__dirname, "..");
const websiteFiles = ["index.html", "policies.html", "styles.css", "site.js", "scenarios.js",
  "scenario-routes.js", "cookie-preferences.js", "pilot-access.js", "assets"];

function copyPilot(target, settings, extraFiles = []) {
  for (const name of websiteFiles) {
    fs.cpSync(path.join(source, name), path.join(target, name), { recursive: true });
  }
  for (const [from, to] of extraFiles) {
    fs.copyFileSync(path.join(source, from), path.join(target, to));
  }
  fs.writeFileSync(path.join(target, "pilot-settings.js"), settings);
}

function stagePilot(target, settings, extraFiles) {
  // Claim the path before copying so concurrent runs cannot replace a copy.
  fs.mkdirSync(target);
  try {
    copyPilot(target, settings, extraFiles);
  } catch (error) {
    fs.rmSync(target, { recursive: true, force: true });
    throw error;
  }
}

module.exports = { copyPilot, stagePilot };
