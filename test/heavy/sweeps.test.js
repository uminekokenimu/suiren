/**
 * The properties of test/sweeps.js over many seeds (the fast tier runs a few):
 * the check, the scenarios, the policy, the difference of two versions, the
 * columns of Markdown, and the command line. A failure names its seed.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkProblems, cliProblems, crossingLoopProblems, diffProblems, markdownBlockProblems, markdownProblems, markdownRegionProblems, policyProblems, scenarioProblems } from "../sweeps.js";

const seeds = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const sweep = (property, list) => list.flatMap((seed) => property(seed));

describe("properties over random diagrams (heavy tier)", () => {
  it("the check, 60 seeds, each with four damaged copies", () => assert.deepStrictEqual(sweep(checkProblems, seeds(1, 60)), []));
  it("the scenarios, 200 seeds and a damaged copy of each", () => assert.deepStrictEqual(sweep(scenarioProblems, [...seeds(1, 200), 210]), []));
  it("the scenarios of loops that cross, 900 seeds: no course runs into itself (DD-088)", () => assert.deepStrictEqual(sweep(crossingLoopProblems, seeds(1, 900)), []));
  it("the policy, 3,000 small diagrams", () => assert.deepStrictEqual(sweep(policyProblems, seeds(1, 3000)), []));
  it("the difference, 300 seeds", () => assert.deepStrictEqual(sweep(diffProblems, seeds(1, 300)), []));
  it("the difference drawn, 60 seeds in both orientations", () => assert.deepStrictEqual(sweep((seed) => diffProblems(seed, { drawn: true }), seeds(1, 60)), []));
  it("Markdown, 3,000 documents", () => assert.deepStrictEqual(sweep(markdownProblems, seeds(1, 3000)), []));
  it("Markdown blocks against markdown-it, 6,000 documents, one with a region outside a block's list item, and six with underlines and tabbed marks; tables and link reference definitions among them (DD-107)", () => assert.deepStrictEqual(sweep(markdownBlockProblems, [...seeds(1, 6000), 6099, 12504, 16641, 17975, 19280, 19322, 29042]), []));
  it("Markdown regions outside their block's list item or quote, 6,000 documents: what follows stays as deep as it was (DD-107)", () => assert.deepStrictEqual(sweep(markdownRegionProblems, seeds(1, 6000)), []));
  it("Markdown regions taken apart by hand, 6,000 documents: nothing outside them is lost, added, or moved (DD-107)", () => assert.deepStrictEqual(sweep((seed) => markdownRegionProblems(seed, true), seeds(1, 6000)), []));
  describe("the command line", () => {
    let dir;
    before(() => (dir = mkdtempSync(join(tmpdir(), "suiren-sweep-"))));
    after(() => rmSync(dir, { recursive: true, force: true }));
    it("40 seeds", () => assert.deepStrictEqual(sweep((seed) => cliProblems(seed, dir), seeds(1, 40)), []));
  });
});
