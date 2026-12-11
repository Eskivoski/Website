"use strict";

const fs = require("node:fs");
const path = require("node:path");

if (process.argv.length !== 3) throw new Error("Usage: node scripts/stage-midway-pilot.cjs NEW_DIRECTORY");

const source = path.resolve(__dirname, "..");
const target = path.resolve(process.argv[2]);
if (fs.existsSync(target)) throw new Error("The pilot directory must not already exist");

const staging = fs.mkdtempSync(path.join(path.dirname(target), ".midway-website-"));
try {
  for (const name of ["index.html", "welcome-pack.html", "welcome-pack.css", "policies.html", "styles.css", "site.js", "scenarios.js",
    "cookie-preferences.js", "pilot-access.js", "assets"]) {
    fs.cpSync(path.join(source, name), path.join(staging, name), { recursive: true });
  }
  fs.writeFileSync(path.join(staging, "pilot-settings.js"), "export const midwayPilot = true;\n");
  fs.renameSync(staging, target);
} finally {
  if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true });
}
