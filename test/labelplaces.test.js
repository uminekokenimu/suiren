/**
 * Tests for labels.ts and labelplaces.ts: which place a label takes on or
 * beside its line, and that the places made as far as they are asked for
 * are those of the whole list (DD-165).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { placeLabels } from "../dist/labels.js";
import { candidatesAlong, inOrder, placesAlong, someAlong } from "../dist/labelplaces.js";
import { rng } from "./generators.js";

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

describe("the places of a label, made as far as they are asked for (DD-165)", () => {
  const SIZES = { across: { width: 28, height: 16 }, down: { width: 28, height: 16 }, twoAcross: false, twoDown: false };
  /** Lengths of the stretches of a line: shorter than a label, and longer than the first few bands of places */
  const LENGTHS = [5, 20, 60, 150, 400, 1200, 2500];
  /** What a place by a shared stretch costs at least (`SHARED_COST` in labelplaces.ts) */
  const BY_SHARED = 1e9;
  /** Places made for the first of a line 4,000 px long are fewer than this; the line has 1,500 */
  const A_FEW = 100;

  /** A line of one to six stretches that turn at right angles, at whole and half pixels */
  function routeOf(r) {
    let [x, y] = [Math.round(r() * 400) / 2, Math.round(r() * 400) / 2];
    const route = [P(x, y)];
    let across = r() < 0.5;
    for (let n = 1 + Math.floor(r() * 6); n > 0; n--, across = !across) {
      const by = LENGTHS[Math.floor(r() * LENGTHS.length)] * (r() < 0.5 ? -1 : 1);
      [x, y] = across ? [x + by, y] : [x, y + by];
      route.push(P(x, y));
    }
    return route;
  }

  /** Stretches that other lines share with a line: parts of about half of its stretches, and now and then one beside it */
  function sharedOf(route, r) {
    const shared = [];
    for (let i = 1; i < route.length; i++) {
      if (r() < 0.5) continue;
      const [p, q] = [route[i - 1], route[i]];
      const down = p.x === q.x;
      const [from, to] = down ? [Math.min(p.y, q.y), Math.max(p.y, q.y)] : [Math.min(p.x, q.x), Math.max(p.x, q.x)];
      const lo = from + Math.floor(r() * (to - from) * 2) / 2;
      const hi = Math.min(to, lo + 1.5 + Math.floor(r() * (to - lo)));
      if (hi - lo > 1) shared.push({ down, at: down ? p.x : p.y, lo, hi });
    }
    if (r() < 0.2) shared.push({ down: true, at: route[0].x + 3, lo: route[0].y - 50, hi: route[0].y + 50 });
    return shared;
  }

  /** The sizes of a label, now and then with two lines on the stretches across or down */
  function sizesOf(r) {
    const size = () => ({ width: 2 * Math.round(10 + r() * 40), height: r() < 0.3 ? 30 : 16 });
    const [across, down] = [size(), size()];
    return { across, down, twoAcross: across.height > 16, twoDown: down.height > 16 };
  }

  const same = (a, b) =>
    a !== undefined && a.cost === b.cost && a.candidate.onSegment === b.candidate.onSegment && a.candidate.at === b.candidate.at && ["x", "y", "width", "height"].every((key) => a.candidate.box[key] === b.candidate.box[key]);

  it("are the whole list in its order, place by place", () => {
    let [places, byShared, lines] = [0, 0, 0];
    for (const seed of [1, 2, 3]) {
      const r = rng(seed);
      for (let n = 0; n < 60; n++) {
        const [route, sizes] = [routeOf(r), sizesOf(r)];
        const shared = sharedOf(route, r);
        const whole = inOrder(candidatesAlong(route, sizes), shared);
        const made = placesAlong(route, sizes, shared);
        // Now and then all are asked for in between, as for a label that has no clear place
        const allFrom = r() < 0.3 ? Math.floor(r() * whole.length) : -1;
        for (const [i, place] of whole.entries()) {
          if (i === allFrom) assert.deepStrictEqual(made.all(), whole);
          if (!same(made.get(i), place)) assert.fail(`seed ${seed}, line ${n}, place ${i}: ${JSON.stringify(made.get(i))}, not ${JSON.stringify(place)}`);
        }
        assert.strictEqual(made.get(whole.length), undefined);
        places += whole.length;
        byShared += whole.filter((place) => place.cost >= BY_SHARED).length;
        lines++;
      }
    }
    assert.ok(lines === 180 && places > 50_000 && byShared > 5_000, `${places} places of ${lines} lines, ${byShared} by a shared stretch`);
  });

  it("are made near the start of a long line only, until more are asked for", () => {
    const route = [P(100, 0), P(100, 4000)];
    let held = 0;
    // A stretch far from the line: each place that is made is held against it once
    const shared = Object.assign([{ down: true, at: 9000, lo: 0, hi: 10 }], {
      some(test) {
        held++;
        return Array.prototype.some.call(this, test);
      },
    });
    const places = placesAlong(route, SIZES, shared);
    assert.deepStrictEqual(places.get(0), inOrder(candidatesAlong(route, SIZES), [])[0]);
    assert.ok(held > 0 && held < A_FEW, `${held} places made for the first one`);
    let count = 0;
    while (places.get(count)) count++;
    assert.ok(count === candidatesAlong(route, SIZES).length && count > 10 * A_FEW && held >= count, `${count} places, ${held} made`);
  });

  it("are asked one at a time, in the order of the list, until one will do", () => {
    const route = [P(0, 0), P(0, 300), P(200, 300)];
    const asked = [];
    assert.ok(someAlong(route, SIZES, (c) => asked.push(c) === 7));
    assert.deepStrictEqual(asked, candidatesAlong(route, SIZES).slice(0, 7));
    assert.ok(!someAlong(route, SIZES, () => false));
  });
});
