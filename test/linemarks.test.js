/**
 * Tests for linemarks.ts (DD-048): junction dots, crossing gaps by
 * importance, and solid patches on dashed lines.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { lineMarks } from "../dist/linemarks.js";

const edge = (points, loop = false) => ({
  source: "a", target: "b", label: null, labelBox: null, loop,
  from: points[0], to: points[points.length - 1], waypoints: points.slice(1, -1),
});
const P = (x, y) => ({ x, y });

describe("lineMarks (DD-048)", () => {
  it("dots the point where one arrow's line leaves another one's", () => {
    // Both run down from (0,0); one turns right at (0,100), the other goes on
    const a = edge([P(0, 0), P(0, 200)]);
    const b = edge([P(0, 0), P(0, 100), P(100, 100)]);
    assert.deepStrictEqual(lineMarks([a, b], false).junctions, [P(0, 100)]);
  });

  it("dots a line that joins another one's from the side", () => {
    const a = edge([P(0, 0), P(200, 0)]);
    const b = edge([P(80, -100), P(80, 0), P(200, 0)]);
    assert.deepStrictEqual(lineMarks([a, b], false).junctions, [P(80, 0)]);
  });

  it("does not dot lines that only cross, run together, or merge into one arrowhead", () => {
    const cross = [edge([P(0, 0), P(200, 0)]), edge([P(100, -100), P(100, 100)])];
    assert.deepStrictEqual(lineMarks(cross, false).junctions, []);
    const together = [edge([P(0, 0), P(0, 100), P(100, 100)]), edge([P(0, 0), P(0, 100), P(100, 100)])];
    assert.deepStrictEqual(lineMarks(together, false).junctions, []);
    // Joining 10 px before the shared tip: the lines meet in the arrowhead
    const nearTip = [edge([P(0, 0), P(200, 0)]), edge([P(190, -100), P(190, 0), P(200, 0)])];
    assert.deepStrictEqual(lineMarks(nearTip, false).junctions, []);
  });

  it("cuts the gap into the line across the flow", () => {
    const h = edge([P(0, 50), P(200, 50)]);
    const v = edge([P(100, 0), P(100, 200)]);
    const down = lineMarks([h, v], false);
    assert.deepStrictEqual(down.gaps, [[[100]], [[]]]);
    // Horizontal lanes: the flow runs across, so the vertical line yields
    const across = lineMarks([h, v], true);
    assert.deepStrictEqual(across.gaps, [[[]], [[50]]]);
    assert.deepStrictEqual(down.patches, []);
  });

  it("lets a loop-back yield to the flow and patches a dashed line that passes over", () => {
    const loopV = edge([P(100, 0), P(100, 200)], true);
    const flowH = edge([P(0, 50), P(200, 50)]);
    const marks = lineMarks([flowH, loopV], false);
    assert.deepStrictEqual(marks.gaps, [[[]], [[50]]]);
    assert.deepStrictEqual(marks.patches, []);
    // A loop crossing a loop: the across line yields, the other gets a solid patch
    const loopH = edge([P(0, 50), P(200, 50)], true);
    const both = lineMarks([loopH, loopV], false);
    assert.deepStrictEqual(both.gaps, [[[100]], [[]]]);
    assert.deepStrictEqual(both.patches, [[P(100, 43), P(100, 57)]]);
  });

  it("ignores crossings at the very end of a segment", () => {
    const h = edge([P(0, 50), P(100, 50)]);
    const v = edge([P(100, 0), P(100, 200)]);
    assert.deepStrictEqual(lineMarks([h, v], false).gaps, [[[]], [[]]]);
  });

  it("cuts no gap where an upright line only ends on another, and one where it goes through", () => {
    const h = edge([P(0, 50), P(200, 50)]);
    for (const v of [edge([P(100, 0), P(100, 50)]), edge([P(100, 50), P(100, 100)])]) {
      // Both directions of the flow: whichever line would yield
      for (const across of [false, true]) assert.deepStrictEqual(lineMarks([h, v], across).gaps, [[[]], [[]]]);
    }
    assert.deepStrictEqual(lineMarks([h, edge([P(100, 0), P(100, 100)])], false).gaps, [[[100]], [[]]]);
  });
});

describe("lineMarks with line kinds (DD-048)", () => {
  const kinded = (points, line) => ({ ...edge(points), line });

  it("ranks thick over solid over dotted", () => {
    const h = (line) => kinded([P(0, 50), P(200, 50)], line);
    const v = (line) => kinded([P(100, 0), P(100, 200)], line);
    // A thick line across the flow keeps going; the solid flow line yields
    assert.deepStrictEqual(lineMarks([h("thick"), v("solid")], false).gaps, [[[]], [[50]]]);
    // A dotted line yields to a solid one, and a dotted winner gets a patch
    assert.deepStrictEqual(lineMarks([h("solid"), v("dotted")], false).gaps, [[[]], [[50]]]);
    const dotted = lineMarks([h("dotted"), v("dotted")], false);
    assert.deepStrictEqual(dotted.gaps, [[[100]], [[]]]);
    assert.strictEqual(dotted.patches.length, 1);
  });
});
