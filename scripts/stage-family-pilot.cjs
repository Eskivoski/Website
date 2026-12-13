"use strict";

const path = require("node:path");
const { stagePilot } = require("./stage-pilot.cjs");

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

stagePilot(path.resolve(process.argv[2]), settings, artwork);
