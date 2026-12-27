/**
 * Tests for routecommit.ts: the conflicts that a committed route counts,
 * on a small grid made by hand.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { commitRoute } from "../dist/routecommit.js";

/** Grid points per row and per column */
const N = 5;
const at = (column, row) => row * N + column;
/** Directions as the router counts them */
const RIGHT = 0;
const DOWN = 1;

/**
 * Commits one route and then another that shares no box and no group with
 * it, and returns the conflicts of the second. A route is its grid points,
 * the side of the port it leaves, and the side of the port it enters.
 */
function conflictsOfSecond(first, second) {
  const lines = Array.from({ length: N }, (_, i) => 100 * i);
  const grid = { xs: lines, ys: lines, vBar: new Int32Array(N * N).fill(-1) };
  const empty = () => new Int32Array(N * N).fill(-1);
  const occ = {
    hSeg: empty(), vSeg: empty(), hPass: empty(), vPass: empty(), bend: empty(), anchor: empty(), head: empty(),
    group: ["first", "second"], bundle: [null, null], trunks: new Map(), ends: [[0, 1], [2, 3]],
    portUse: new Map(), sideUse: new Map(), ports: new Map(), portsByNumber: [],
  };
  const commit = (index, [points, from, into]) => {
    const port = (id, side) => ({ port: { box: { id }, side, key: `${id}|${side}`, point: { x: 0, y: 0 } } });
    const result = { points, source: port(`from${index}`, from), target: port(`into${index}`, into), cost: 0 };
    return commitRoute(index, result, grid, occ, { labelled: false });
  };
  assert.strictEqual(commit(0, first), 0, "nothing is in the way of the first route");
  return commit(1, second);
}

/** Down the middle column, from its top to its bottom */
const upright = [[at(2, 0), at(2, 1), at(2, 2), at(2, 3), at(2, 4)], DOWN, (DOWN + 2) % 4];
/** Down the middle column to its middle, then right to the edge */
const bent = [[at(2, 0), at(2, 1), at(2, 2), at(3, 2), at(4, 2)], DOWN, (RIGHT + 2) % 4];

describe("the conflicts that a committed route counts", () => {
  it("counts a stretch laid on another route's upright stretch, and each of its points", () => {
    const on = [[at(2, 1), at(2, 2)], DOWN, (DOWN + 2) % 4];
    // One stretch between grid points, and the two points at its ends
    assert.strictEqual(conflictsOfSecond(upright, on), 3);
  });

  // From the column on the left to the middle point, where the route ends or
  // turns: it shares no stretch with the middle column
  const reaching = (outDir) => [[at(1, 2), at(2, 2)], RIGHT, (outDir + 2) % 4];

  it("counts a bend on another route's straight line", () => {
    assert.strictEqual(conflictsOfSecond(upright, reaching(DOWN)), 1);
  });

  it("counts a line through another route's bend", () => {
    assert.strictEqual(conflictsOfSecond(bent, reaching(RIGHT)), 1);
  });
});
