"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { copyPilot } = require("./stage-pilot.cjs");

if (process.argv.length !== 3) throw new Error("Usage: node scripts/stage-family-pilot.cjs NEW_DIRECTORY");

const circuit = {
  id: "t05a-circuit",
  title: "Glider Circuit",
  launchBase: "circuit/",
  cardArtwork: "scenario-glider-circuit",
  summary: "A fictional gliding exercise for Luna and Sol. Round the Nube and Arco beacons in order."
};
const artwork = [443, 886].map(width => {
  const name = `${circuit.cardArtwork}-${width}.png`;
  return [`fixtures/family-pilot/${name}`, `assets/artwork/cards/${name}`];
});

const settings = [
  "export const midwayPilot = true;",
  "export const scenarioPlay = true;",
  `export const localPilotScenario = ${JSON.stringify(circuit)};`,
  ""
].join("\n");

const target = path.resolve(process.argv[2]);
// Claim the output path exclusively. A competing run or an existing path
// fails before any files are copied or removed.
fs.mkdirSync(target);
try {
  copyPilot(target, settings, artwork);
} catch (error) {
  fs.rmSync(target, { recursive: true, force: true });
  throw error;
}
