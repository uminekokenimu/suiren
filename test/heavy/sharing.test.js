/**
 * Heavy tier: arrows that have nothing to do with each other running on one
 * line in diagrams of many lanes.
 *
 * Such a stretch reads as if the two arrows were joined; no diagram should
 * have one (DD-019). Diagrams of many lanes in which every arrow crosses most
 * of the others are where one is most likely: the lines need room that must
 * be added where it lacks (DD-154).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout } from "../../dist/index.js";
import { checkLayout } from "../invariants.js";

/** `lanes` lanes and as many arrows, each from a lane to one far from it: every arrow crosses most of the others */
function manyLanes(lanes) {
  const names = Array.from({ length: lanes }, (_, i) => `L${i} = Lane ${i}`);
  const arrows = Array.from({ length: lanes }, (_, i) => `L${i}: a --> L${(i * 37 + 5) % lanes}: b`);
  return [...names, ...arrows].join("\n");
}

describe("no unrelated arrows on one stretch with many lanes", () => {
  for (const lanes of [60, 80]) {
    it(`${lanes} lanes: no two arrows share a stretch, and nothing else is wrong`, () => {
      const content = parse(manyLanes(lanes));
      assert.deepStrictEqual(checkLayout(layout(content), {}, content), []);
    });
  }
});
