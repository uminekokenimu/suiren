/**
 * The difference between two versions (DD-090) on more pairs and option
 * sets than the fast tier draws (test/diff.test.js runs the first of each).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { layout, render, renderDiff, renderLayout, unitedDiagram } from "../../dist/index.js";
import { checkLayout, svgProblems } from "../invariants.js";
import { richDiagram } from "../generators.js";
import { damaged, NEW, renameProblems, samples } from "../diffpairs.js";

describe("the difference of two versions (heavy tier)", () => {
  it("holds every layout invariant for random pairs, in both directions and orientations (seeds 7 to 24)", () => {
    let checked = 0;
    for (let seed = 7; seed <= 24; seed++) {
      const { source } = richDiagram(seed, { phases: seed % 2 === 0, records: seed % 4 === 0, notes: seed % 3 === 0, marks: seed % 3 === 0, numbered: seed % 5 === 0, groups: seed % 6 === 0, title: seed % 7 === 0 });
      for (const [a, b, name] of [[source, damaged(source, seed), `seed ${seed}`], [damaged(source, seed), source, `seed ${seed} back`]]) {
        let united;
        try {
          united = unitedDiagram(a, b);
        } catch {
          continue;
        }
        for (const options of [{}, { orientation: "horizontal" }]) {
          const result = layout(united, options);
          assert.deepStrictEqual(checkLayout(result), [], `${name} ${JSON.stringify(options)}:\n--- old\n${a}\n--- new\n${b}`);
          assert.deepStrictEqual(svgProblems(renderLayout(result, options)), [], name);
          checked++;
        }
      }
    }
    assert.ok(checked >= 60, `${checked} layouts checked`);
  });

  it("finds one change for any one step renamed in a diagram with ids (seeds 9 to 120)", () => {
    for (let seed = 9; seed <= 120; seed++) assert.deepStrictEqual(renameProblems(richDiagram(seed, { phases: seed % 2 === 0, records: seed % 4 === 0, notes: seed % 3 === 0, marks: seed % 5 === 0, groups: seed % 6 === 0 }).source, seed), [], `seed ${seed}`);
  });

  it("is the new version's drawing, byte for byte, without a difference, under every option set", () => {
    const sources = [NEW, ...samples().map((s) => s.now), ...[1, 2, 3, 4, 5, 6].map((seed) => richDiagram(seed, { phases: true, notes: true, marks: true, title: true }).source)];
    for (const source of sources) {
      for (const options of [{}, { theme: "auto", interactive: true }, { theme: "dark", orientation: "horizontal", locale: "ja" }, { mode: "screen" }]) {
        assert.ok(renderDiff(source, source, options) === render(source, options), JSON.stringify(options));
      }
    }
  });
});
