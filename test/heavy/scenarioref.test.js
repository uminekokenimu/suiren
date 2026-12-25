/**
 * Heavy tier: the scenarios of the random diagrams that the fast tier leaves
 * out against the plain reference (test/scenarioref.js, DD-088). `split`
 * counts the known exception that test/scenarioref.test.js tells of. `cut`:
 * diagrams with more scenarios than the limit, which are not compared.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { randomDiagram, richDiagram, smallFlow } from "../generators.js";
import { referenceSweep } from "../sweeps.js";

const seeds = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("the scenarios against a plain reference (DD-088)", () => {
  it("small flows, seeds 301 to 20,000", () => {
    assert.deepStrictEqual(referenceSweep(seeds(301, 20000).map((s) => [`smallFlow(${s})`, smallFlow(s)])), { problems: [], compared: 19663, cut: 37, split: 500 });
  });

  it("random diagrams, seeds 61 to 900", () => {
    assert.deepStrictEqual(referenceSweep(seeds(61, 900).map((s) => [`randomDiagram(${s})`, randomDiagram(s)])), { problems: [], compared: 799, cut: 41, split: 22 });
  });

  it("rich diagrams, seeds 1 to 40, those with at most 300 scenarios", () => {
    assert.deepStrictEqual(referenceSweep(seeds(1, 40).map((s) => [`richDiagram(${s})`, richDiagram(s).source]), 300), { problems: [], compared: 34, cut: 6, split: 15 });
  });
});
