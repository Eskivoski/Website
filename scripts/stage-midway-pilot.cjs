"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { copyPilot } = require("./stage-pilot.cjs");

if (process.argv.length !== 3) throw new Error("Usage: node scripts/stage-midway-pilot.cjs NEW_DIRECTORY");

const target = path.resolve(process.argv[2]);
if (fs.existsSync(target)) throw new Error("The pilot directory must not already exist");

const staging = fs.mkdtempSync(path.join(path.dirname(target), ".midway-website-"));
try {
  copyPilot(staging, "export const midwayPilot = true;\n");
  fs.renameSync(staging, target);
} finally {
  if (fs.existsSync(staging)) fs.rmSync(staging, { recursive: true });
}
