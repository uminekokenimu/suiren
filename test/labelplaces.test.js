/**
 * Tests for labels.ts: which place a label takes on or beside its line.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { placeLabels } from "../dist/labels.js";

const m = { labelFontSize: 12, labelHeight: 16, text: {}, transposed: false, headerHeight: 0 };
const P = (x, y) => ({ x, y });
/** The place of the one label of an arrow from A along `route` */
const place = (route, others = [], nodes = []) => {
  const edges = [{ from: "A", label: "yes" }, ...others.map(() => ({ from: "B", label: null }))];
  return placeLabels(edges, [route, ...others], nodes, m).boxes[0];
};

describe("among places that cover equally many lines (DD-063)", () => {
  it("takes the first in the order of trying", () => {
    const route = [P(100, 0), P(100, 200)];
    // Two lines close on both sides, far past the ends: nowhere is a place free of them.
    // A place on the line covers both, a place beside it covers one
    const others = [98, 102].map((x) => [P(x, -500), P(x, 700)]);
    const box = place(route, others);
    // The first place beside the line: to its right, near the start
    assert.deepStrictEqual([box.x, box.y], [104, 10]);
  });
});

describe("the margin around a diamond (DD-062)", () => {
  const route = [P(200, 0), P(200, 200)];
  // Its top is 3 px below the place on the line that a label takes first (y 10 to 26)
  const step = { id: "B", x: 200, y: 59, width: 100, height: 60 };

  it("is wider than around a box", () => {
    const byBox = place(route, [], [step]);
    assert.deepStrictEqual([byBox.x + byBox.width / 2, byBox.y], [200, 10]);
    const byDiamond = place(route, [], [{ ...step, outline: "diamond" }]);
    assert.deepStrictEqual([byDiamond.x, byDiamond.y], [204, 10]);
  });
});
