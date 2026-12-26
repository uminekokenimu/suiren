/**
 * Heavy tier (npm run test:heavy): 400 random diagrams; the fast tier runs
 * the first 60. Also the seeds of the cases of rich diagrams that the fast
 * tier leaves out (test/tiers.js, DD-110). Run this after changes to
 * the layout or the router.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout, SwimlaneProcessingError } from "../../dist/index.js";
import { checkLayout } from "../invariants.js";
import { randomDiagram, richDiagram } from "../generators.js";
import { wrapProblems } from "../generators.js";
import { connectorTagCase, drawsTheSmaller, farSpansCase, fixesShowTogether, groupsCase, spansCase, heavySeeds, hostileCase, lineEndCase, mutationFailures, notesCase, overviewSizeCase, phasesCase, richCase, SEEDS, titleCase, titleShapes } from "../tiers.js";

describe("random diagrams (400 seeds)", () => {
  it("lay out without breaking invariants", () => {
    const failures = [];
    for (let seed = 1; seed <= 400; seed++) {
      const source = randomDiagram(seed);
      try {
        const parsed = parse(source);
        const problems = checkLayout(layout(parsed));
        if (problems.length > 0) failures.push(`seed ${seed}: ${problems.join("; ")}`);
        // Every fourth also with horizontal lanes (DD-043)
        if (seed % 4 === 0) {
          const rows = checkLayout(layout(parsed, { orientation: "horizontal" }));
          if (rows.length > 0) failures.push(`seed ${seed} (horizontal): ${rows.join("; ")}`);
        }
      } catch (e) {
        if (!(e instanceof SwimlaneProcessingError) || e.type !== "ParseError") throw e;
      }
    }
    assert.deepStrictEqual(failures, []);
  });
});

describe("seeds that broke an invariant before (DD-058, DD-061, DD-063)", () => {
  // Found on seeds the suite did not run: an arrow that merges ran along the
  // trunk another arrow shares with its fan-out; two kinds of arrows left a
  // step in a grid on one stub; labels of loops and of arrows at bars lay
  // over a step
  it("stay clean", () => {
    const failures = [];
    const check = (name, source, options = {}) => {
      for (const p of checkLayout(layout(parse(source), options))) failures.push(`${name}: ${p}`);
    };
    for (const seed of [444, 734, 985]) check(`randomDiagram(${seed})`, randomDiagram(seed));
    for (const seed of [425, 1249, 1252, 2041, 20261188]) check(`richDiagram(${seed})`, richDiagram(seed).source);
    check("richDiagram(2484), horizontal", richDiagram(2484).source, { orientation: "horizontal" });
    for (const seed of [3043, 4466, 4609]) check(`richDiagram(${seed})`, richDiagram(seed).source);
    for (const seed of [3551, 4592]) check(`richDiagram(${seed}), horizontal`, richDiagram(seed).source, { orientation: "horizontal" });
    assert.deepStrictEqual(failures, []);
  });

  it("stay clean where more passes or the width fit were needed (fresh seeds of 2026-12-10)", () => {
    const failures = [];
    const check = (name, source, options = {}) => {
      for (const p of checkLayout(layout(parse(source), options))) failures.push(`${name}: ${p}`);
    };
    // A single lane of 49 arrows: a few conflicts after six passes, none after seven
    check("richDiagram(20262107)", richDiagram(20262107).source);
    // Fitted into 600 px with notes: a few conflicts in every narrower drawing after six passes
    check("richDiagram(20261813) with notes, 600 px", richDiagram(20261813, { notes: true, marks: true, numbered: true }).source, { maxWidth: 600 });
    // Fitted into 600 px: the narrowest drawing had arrows over each other, one between them none
    check("richDiagram(20262107) with notes, 600 px", richDiagram(20262107, { notes: true, marks: true, numbered: true }).source, { maxWidth: 600 });
    // Fitted into 600 px: no narrower drawing as clean as the first; the narrowest had ten conflicts
    check("richDiagram(20270445) with notes and phases, 600 px", richDiagram(20270445, { notes: true, marks: true, numbered: true, phases: true }).source, { maxWidth: 600 });
    assert.deepStrictEqual(failures, []);
  });
});

describe("the seeds and samples that the fast tier leaves out (DD-110)", () => {
  const cases = { rich: richCase, phases: phasesCase, groups: groupsCase, notes: notesCase, title: titleCase, hostile: hostileCase, lineEnds: lineEndCase, connectorTags: connectorTagCase, overviewSize: overviewSizeCase, spans: spansCase, farSpans: farSpansCase };
  for (const [name, check] of Object.entries(cases)) {
    it(`${name}: ${heavySeeds(name).join(", ")}`, () => heavySeeds(name).forEach((seed) => check(seed)));
  }
  for (const kind of ["mutated", "mutatedPhases", "mutatedGroups", "mutatedNotes", "mutatedTitle"]) {
    it(`${kind}: ${heavySeeds(kind).join(", ")}`, () => assert.deepStrictEqual(heavySeeds(kind).flatMap((seed) => mutationFailures(kind, seed)), []));
  }
  it("had titles that wrap and one wider than its drawing among 40 seeds", () => {
    const { wrapped, wider } = titleShapes(SEEDS.titleShapes);
    assert.ok(wrapped.length >= 3 && wider.length >= 2, `${wrapped.length} wrapped, ${wider.length} wider than the drawing`);
  });
  for (const name of ["fixHostile", "fixPhases", "fixGroups", "fixNotations"]) {
    it(`${name}: all ${SEEDS[name].length} seeds, the fast ones too`, () => fixesShowTogether(name, SEEDS[name]));
  }
});

describe("the overview mode draws the smaller of two layouts (DD-126)", () => {
  it("in random diagrams under several options", () => {
    let document = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { source } = richDiagram(seed, { nodes: 8 + (seed % 25), lanes: 2 + (seed % 5), phases: seed % 3 === 0, groups: seed % 4 === 0 });
      for (const options of [{}, { orientation: "horizontal" }, { maxWidth: 700 }, { laneOrder: "auto", uniform: true }]) if (drawsTheSmaller(source, options, `seed ${seed}`)) document++;
    }
    // Both routed, the first with more work than a label is worth (DD-066): the second still gets its passes
    drawsTheSmaller(richDiagram(172, { nodes: 26, lanes: 4 }).source, {}, "seed 172");
    assert.ok(document > 20 && document < 200, `${document} of 240 drawn as in document mode`);
  });
});

describe("Every wrapped name gives itself back, whatever its characters (DD-119)", () => {
  it("keeps the property over 4,000 random names at 8 widths", () => {
    const base = Number(process.env.SUIREN_SEED_BASE ?? 0);
    assert.deepStrictEqual(wrapProblems(1000 + base, 200, 20).slice(0, 5), []);
  });
});
