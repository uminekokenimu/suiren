/**
 * Even lines about a lane's boundary (DD-129) by sliding the lines of a
 * finished routing (DD-136): which track a line goes to, when it stays, what
 * its label does, and that no drawing gets worse than its routing.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { layout } from "../dist/layout.js";
import { parse } from "../dist/parser.js";
import { routeEdges } from "../dist/router.js";
import { labelsAfterSlide } from "../dist/labels.js";
import { slide } from "../dist/routeslide.js";
import { readability } from "../tools/readability.mjs";
import { hubDiagram, richDiagram } from "./generators.js";
import { checkLayout } from "./invariants.js";
import { boundariesOf, boundaryFaults, crossingsAndCloseRuns, linesOf, pushed } from "./lines.js";
import { samples } from "./tiers.js";

const BOUNDARY = 200;

/** Five rows of steps, 100 wide and 40 high, in two lanes that meet at x = 200: l0 to l4, and r0 to r4 beside them */
const step = (id, x, row) => ({ id, label: id, lane: id[0], type: "process", x, y: 110 + 100 * row, width: 100, height: 40 });
const STEPS = [0, 1, 2, 3, 4].flatMap((row) => [step(`l${row}`, 100, row), step(`r${row}`, 300, row)]);

const input = (arrows, { offsets = [-36, -12, 12, 36], steps = STEPS } = {}) => ({
  nodes: steps,
  edges: arrows.split(", ").map((arrow) => {
    const [from, to] = arrow.split(" > ");
    return { from, to, loop: false, labeled: false, kind: "solid|end" };
  }),
  trackXs: offsets.map((o) => ({ position: BOUNDARY + o, preference: Math.round(Math.abs(o) / 12) - 1, boundary: BOUNDARY })),
  trackYs: [60, 160, 260, 360, 460].map((position) => ({ position, preference: 0 })),
});

/** Where the inner pieces of each line along the flow stand, from the boundary */
const places = (lines) => lines.map((line) => line.slice(1, -2).flatMap((a, k) => (a.x === line[k + 2].x ? [a.x - BOUNDARY] : [])));

/** Slides lines without labels, or with those given and what they do after a move */
const slid = (lines, { edges, nodes, trackXs }, boxes = lines.map(() => null), carry = (move) => move.was.boxes) => slide({ lines, boxes }, edges, nodes, trackXs, carry);

/** Routes "l0 > l2, ..." with tracks at some distances from the boundary, and gives the places before and after the slide */
function both(arrows, options) {
  const given = input(arrows, options);
  const { routes } = routeEdges(given);
  return { before: places(routes), after: places(slid(routes, given).lines) };
}

/** A line out of a step at `y1` over a track to a step at `y2` */
const line = (from, at, to, y1, y2) => [{ x: from, y: y1 }, { x: BOUNDARY + at, y: y1 }, { x: BOUNDARY + at, y: y2 }, { x: to, y: y2 }];

describe("the slide of a finished line (DD-136)", () => {
  it("puts a line whose two ends lie on one side on that side's track nearest to the boundary", () => {
    for (const [arrow, side] of [["l0 > l2", -1], ["r0 > r2", 1], ["l3 > l1", -1]]) {
      const { before, after } = both(arrow);
      assert.deepStrictEqual([before, after], [[[36 * side]], [[12 * side]]], arrow);
    }
  });

  it("keeps it on its own side: with no nearer track there it stays where it is", () => {
    assert.deepStrictEqual(both("l0 > l2", { offsets: [-36, 12, 36] }).after, [[-36]]);
  });

  it("leaves a line where a nearer track is taken", () => {
    // l1 > r4 stands at -12 beside all of l2 > l4 but its ends
    const { before, after } = both("l0 > r3, l1 > r4, l2 > l4");
    assert.deepStrictEqual(after[2], before[2]);
    assert.ok(after[2][0] < -12, `${after[2]}`);
  });

  it("puts lines that join the two sides half on each side", () => {
    for (const arrows of ["l0 > r3, l1 > r4", "l0 > r3, r1 > l4", "l0 > r4, l1 > r3"]) {
      const sides = both(arrows).after.map(([at]) => Math.sign(at));
      assert.deepStrictEqual(sides.sort(), [-1, 1], arrows);
    }
  });

  it("puts one line more on the side where more of its steps lie", () => {
    // Three steps of one lane into one of the other share a line
    assert.deepStrictEqual(both("l0 > r4, l1 > r4, l2 > r4").after, [[-12], [-12], [-12]]);
    assert.deepStrictEqual(both("r0 > l4, r1 > l4, r2 > l4").after, [[12], [12], [12]]);
  });

  it("moves a trunk with all its branches, and no arrow alone", () => {
    const given = input("l0 > l3, l1 > l3");
    const lines = [line(150, -36, 150, 110, 410), line(150, -36, 150, 210, 410)];
    assert.deepStrictEqual(places(slid(lines, given).lines), [[-12], [-12]]);
    // One of them cannot come nearer: its way leads to a step in the gap
    const near = [line(150, -36, 150, 110, 410), line(180, -36, 150, 210, 410)];
    assert.deepStrictEqual(places(slid(near, given).lines), [[-36], [-36]]);
  });

  it("goes past no line, no step and no arrowhead", () => {
    const given = input("l0 > l3, l1 > l2, r1 > l2");
    const own = line(150, -36, 150, 110, 410);
    // A line between the two tracks; an arrow that ends right beside the track; the same lines out of the way
    assert.deepStrictEqual(places(slid([own, line(150, -24, 150, 190, 230)], given).lines)[0], [-36]);
    assert.deepStrictEqual(places(slid([own, [{ x: 250, y: 210 }, { x: 180, y: 210 }]], given).lines)[0], [-36]);
    assert.deepStrictEqual(places(slid([own, line(150, -24, 150, 430, 450)], given).lines)[0], [-12]);
    const between = { ...given, nodes: [...STEPS, { ...step("l9", 180, 2), width: 16 }] };
    assert.deepStrictEqual(places(slid([own], between).lines)[0], [-36]);
  });

  it("makes room for a lane's own line where a line that joins the two sides stands as well on the other", () => {
    const given = input("l0 > l3, l1 > r2");
    const lines = [line(150, -36, 150, 110, 410)];
    // The joining line begins right after the end of the other one
    assert.deepStrictEqual(places(slid([lines[0], line(150, -12, 250, 420, 490)], given).lines), [[-12], [12]]);
    // Not where the other side has one already
    const third = { ...given, edges: [...given.edges, { ...given.edges[1], from: "l2", to: "r4" }] };
    assert.deepStrictEqual(places(slid([lines[0], line(150, -12, 250, 420, 490), line(150, 12, 250, 440, 480)], third).lines)[0], [-36]);
  });

  it("asks for the labels of every move, and leaves the line where one has no place", () => {
    const given = input("l0 > l2");
    const lines = [line(150, -36, 150, 110, 310)];
    const label = { x: 150, y: 200, width: 28, height: 16 };
    const moves = [];
    const carried = slid(lines, given, [label], (move) => (moves.push(move), [{ ...label, x: label.x + move.to - move.from }]));
    assert.deepStrictEqual(carried.boxes, [{ ...label, x: 174 }]);
    assert.deepStrictEqual(moves.map((m) => [m.members, m.from, m.to, m.lo, m.hi]), [[[0], 164, 188, 110, 310]]);
    const refused = slid(lines, given, [label], () => null);
    assert.deepStrictEqual([refused.lines, refused.boxes], [lines, [label]]);
  });

  it("counts lines on the other side, stretches with uneven sides, and distances", () => {
    const at = (from, x, to, top = 0) => [{ x: from, y: top }, { x, y: top }, { x, y: top + 100 }, { x: to, y: top + 100 }];
    assert.deepStrictEqual(boundaryFaults([at(100, 188, 100), at(300, 236, 300)], [BOUNDARY]), [0, 0, 36, 48]);
    assert.deepStrictEqual(boundaryFaults([at(100, 212, 100)], [BOUNDARY]), [1, 0, 12, 12]);
    // Two joining lines on one side, beside each other over half of their length
    assert.deepStrictEqual(boundaryFaults([at(100, 188, 300), at(100, 164, 300, 50)], [BOUNDARY]), [0, 50, 36, 48]);
    assert.deepStrictEqual(boundaryFaults([at(100, 188, 300), at(100, 212, 300, 50)], [BOUNDARY]), [0, 0, 12, 24]);
    // Two that follow each other on one track are one line there
    assert.deepStrictEqual(boundaryFaults([at(100, 188, 300), at(100, 188, 300, 100)], [BOUNDARY]), [0, 0, 12, 24]);
  });
});

describe("the labels of lines that slid (DD-136)", () => {
  const edges = [{ from: "a", to: "b", label: "yes" }, { from: "c", to: "d", label: null }];
  const nodes = [{ id: "a", label: "a", lane: "l", type: "process", x: 100, y: 110, width: 100, height: 40 }];
  const metrics = { labelFontSize: 12, labelHeight: 18, text: {}, transposed: false, headerHeight: 0 };
  const own = (at) => line(150, at, 150, 110, 310);
  /** The label's box after its line went from -36 to -12, with another line there */
  const after = (box, other = line(400, 300, 400, 0, 9), more = []) => {
    const was = { lines: [own(-36), other], boxes: [box, null] };
    return labelsAfterSlide(edges, { was, lines: [own(-12), other], members: [0], from: 164, to: 188, lo: 110, hi: 310 }, [...nodes, ...more], metrics)?.[0];
  };
  const on = { x: 150, y: 150, width: 28, height: 18 };

  it("move with it, on it and beside it", () => {
    assert.deepStrictEqual(after(on), { ...on, x: 174 });
    assert.deepStrictEqual(after({ ...on, x: 168 }), { ...on, x: 192 });
  });

  it("stay where the line did not change", () => {
    const far = { ...on, y: 400 };
    assert.strictEqual(after(far), far);
  });

  it("are placed again where a step or another line is in their new place, or the line stays", () => {
    const block = { ...nodes[0], id: "x", x: 230, y: 160, width: 60, height: 40 };
    const again = after(on, undefined, [block]);
    assert.ok(again && (again.y >= 182 || again.y + 18 <= 138) && again.x + again.width / 2 === 188, JSON.stringify(again));
    const crossed = after(on, [{ x: 230, y: 160 }, { x: 185, y: 160 }]);
    assert.ok(crossed && (crossed.y > 163 || crossed.y + 18 < 157), JSON.stringify(crossed));
    // Steps all along the new place: no slide
    assert.strictEqual(after(on, undefined, [{ ...block, x: 205, y: 210, width: 30, height: 260 }]), undefined);
  });
});

describe("whole drawings with their lines slid (DD-136)", () => {
  /** What a layout is judged by: broken rules; crossings, close runs, and pairs that cross twice */
  const judged = (result) => ({ broken: checkLayout(result), counts: [...crossingsAndCloseRuns(linesOf(result)), readability(result).doubleCrossings] });
  const example = (name) => readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8");

  it("are no worse than their routing in what is counted, and leave no lines pushed against a box", () => {
    // Crossings, close runs, pairs that cross twice, lines pushed, uneven px. As routed, without
    // the slide: 3,029, 9, 3, 41, and 63 in the samples, 955, 124, 18, 37, and 2,675 in the seeded ones
    const total = (list) =>
      list.reduce(
        (sum, source) => {
          const result = layout(parse(source));
          const { broken, counts } = judged(result);
          assert.deepStrictEqual(broken, []);
          const [, uneven] = boundaryFaults(linesOf(result), boundariesOf(result));
          return [...counts, pushed(result), Math.round(uneven)].map((n, k) => n + sum[k]);
        },
        [0, 0, 0, 0, 0]
      );
    assert.deepStrictEqual(total(samples().map(example)), [3029, 9, 3, 4, 63]);
    const seeded = [...Array.from({ length: 30 }, (_, k) => richDiagram(k + 1).source), ...[2, 5, 9].map((seed) => hubDiagram(seed))];
    assert.deepStrictEqual(total(seeded), [955, 123, 18, 5, 1386]);
  });

  it("have the same lines and labels every time", () => {
    const parsed = parse(richDiagram(7).source);
    assert.deepStrictEqual(layout(parsed), layout(parsed));
  });

  it("make room for the lane's own line in contract-review", () => {
    const { edges, lanes } = layout(parse(example("business/contract-review.swim")));
    const loop = edges.find((e) => e.loop);
    assert.strictEqual(loop.waypoints[0].x, lanes[2].x - 12);
  });
});
