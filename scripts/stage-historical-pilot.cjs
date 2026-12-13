"use strict";

const path = require("node:path");
const { stagePilot } = require("./stage-pilot.cjs");

if (process.argv.length !== 3) throw new Error("Usage: node scripts/stage-historical-pilot.cjs NEW_DIRECTORY");

const settings = [
  "export const midwayPilot = true;",
  "export const scenarioPlay = true;",
  "export const historicalPilot = true;",
  ""
].join("\n");

stagePilot(path.resolve(process.argv[2]), settings);
