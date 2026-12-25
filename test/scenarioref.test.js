/**
 * The scenarios of every sample and of a few hundred random diagrams against
 * a plain reference written from the definition (scenarioref.js, DD-088). The
 * other seeds run in test/heavy/scenarioref.test.js.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { listScenarios, parse } from "../dist/index.js";
import { randomDiagram, smallFlow } from "./generators.js";
import { referenceSweep } from "./sweeps.js";
import { samples } from "./tiers.js";

const seeds = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/*
 * `split` is a known exception, counted and not hidden (docs/TODO.md, "A join
 * can stand in the middle of a part"): diagrams with a scenario whose join
 * comes before the end of a part that leads to it. The numbers fall to 0 when
 * the order is mended.
 */
describe("the scenarios against a plain reference (DD-088)", () => {
  it("every sample", () => {
    const sources = samples().map((path) => [path, readFileSync(new URL(`../examples/${path}`, import.meta.url), "utf8")]);
    assert.deepStrictEqual(referenceSweep(sources), { problems: [], compared: sources.length, cut: 0, split: 4 });
  });

  it("300 small flows, their loops crossing, nested, and with several ways in", () => {
    assert.deepStrictEqual(referenceSweep(seeds(1, 300).map((s) => [`smallFlow(${s})`, smallFlow(s)])), { problems: [], compared: 300, cut: 0, split: 8 });
  });

  it("60 random diagrams, one of them with more scenarios than the limit", () => {
    assert.deepStrictEqual(referenceSweep(seeds(1, 60).map((s) => [`randomDiagram(${s})`, randomDiagram(s)])), { problems: [], compared: 59, cut: 1, split: 1 });
  });

  it("the known exception at its smallest: the join J stands before X, which is still in part a", () => {
    const { scenarios } = listScenarios(parse("A = One\nA: (S) --> A: P\nA: (S) --> A: J\nA: P --> A: J\nA: P --> A: X"));
    assert.deepStrictEqual(scenarios.map((s) => s.steps.map((x) => `${x.id} [${x.branch}]`)), [["A:S []", "A:P [a]", "A:J []", "A:X [a.b]"]]);
  });
});
