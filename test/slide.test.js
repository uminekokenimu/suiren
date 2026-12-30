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
import { routeChecked as route } from "./requestcheck.js";
import { integrate } from "../dist/integrating.js";
import { place, roomier } from "../dist/placement.js";
import { ask } from "../dist/asking.js";
import { linesMissing, route as routed } from "../dist/routing.js";
import { even, label, labelOnOneLine } from "../dist/labelling.js";
import { finish, leastArea, withMarks, withTitle } from "../dist/finishing.js";
import { plainSums } from "../dist/evaluation.js";
import { labelHeight } from "../dist/labelsizes.js";
import { textMeasure } from "../dist/metrics.js";
import { labelsAfterSlide } from "../dist/labels.js";
import { slide } from "../dist/routeslide.js";
import { readability } from "../tools/readability.mjs";
import { hubDiagram, richDiagram } from "./generators.js";
import { checkLayout } from "./invariants.js";
import { boundariesOf, boundaryFaults, crossingsAndCloseRuns, linesOf, pushed } from "./lines.js";
import { samples } from "./tiers.js";

const BOUNDARY = 200;

/** Five rows of steps, 100 wide and 40 high, in two lanes that meet at x = 200: l0 to l4, and r0 to r4 beside them */
const step = (id, x, row) => ({ id, group: id[0], x, y: 110 + 100 * row, width: 100, height: 40 });
const STEPS = [0, 1, 2, 3, 4].flatMap((row) => [step(`l${row}`, 100, row), step(`r${row}`, 300, row)]);

const input = (arrows, { offsets = [-36, -12, 12, 36], steps = STEPS } = {}) => ({
  boxes: steps,
  links: arrows.split(", ").map((arrow) => {
    const [from, to] = arrow.split(" > ");
    return { from, to };
  }),
  lines: {
    down: offsets.map((o) => ({ at: BOUNDARY + o, choice: Math.round(Math.abs(o) / 12) - 1, about: BOUNDARY })),
    across: [60, 160, 260, 360, 460].map((at) => ({ at })),
  },
});

/** Where the inner pieces of each line along the flow stand, from the boundary */
const places = (lines) => lines.map((line) => line.slice(1, -2).flatMap((a, k) => (a.x === line[k + 2].x ? [a.x - BOUNDARY] : [])));

/** Slides lines without labels, or with those given and what they do after a move */
const slid = (lines, { boxes: steps, links, lines: { down } }, boxes = lines.map(() => null), carry = (move) => move.was.boxes) => slide({ lines, boxes }, links, steps, down, carry);

/** Routes "l0 > l2, ..." with tracks at some distances from the boundary, and gives the places before and after the slide */
function both(arrows, options) {
  const given = input(arrows, options);
  const { lines } = route(given);
  return { before: places(lines), after: places(slid(lines, given).lines) };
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
    const between = { ...given, boxes: [...STEPS, { ...step("l9", 180, 2), width: 16 }] };
    assert.deepStrictEqual(places(slid([own], between).lines)[0], [-36]);
  });

  it("makes room for a lane's own line where a line that joins the two sides stands as well on the other", () => {
    const given = input("l0 > l3, l1 > r2");
    const lines = [line(150, -36, 150, 110, 410)];
    // The joining line begins right after the end of the other one
    assert.deepStrictEqual(places(slid([lines[0], line(150, -12, 250, 420, 490)], given).lines), [[-12], [12]]);
    // Not where the other side has one already
    const third = { ...given, links: [...given.links, { ...given.links[1], from: "l2", to: "r4" }] };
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

describe("the steps, lines and labels of a drawing, kept for the moves that are asked of it (DD-165)", () => {
  const edges = [{ from: "a", to: "b", label: "yes" }, { from: "c", to: "d", label: null }];
  const nodes = [{ id: "a", label: "a", lane: "l", type: "process", x: 100, y: 110, width: 100, height: 40 }];
  const metrics = { labelFontSize: 12, labelHeight: 18, text: {}, transposed: false, headerHeight: 0 };
  const on = { x: 150, y: 150, width: 28, height: 18 };
  const was = { lines: [line(150, -36, 150, 110, 310), line(400, 300, 400, 0, 9)], boxes: [on, null] };
  const move = { was, lines: [line(150, -12, 150, 110, 310), was.lines[1]], members: [0], from: 164, to: 188, lo: 110, hi: 310 };

  it("are made again for other steps", () => {
    assert.deepStrictEqual(labelsAfterSlide(edges, move, nodes, metrics), [{ ...on, x: 174 }, null]);
    // Steps all along the new place of the line, for the drawing that was asked about a moment ago
    const wall = { ...nodes[0], id: "x", x: 205, y: 210, width: 30, height: 260 };
    assert.strictEqual(labelsAfterSlide(edges, move, [...nodes, wall], metrics), null);
    assert.deepStrictEqual(labelsAfterSlide(edges, move, nodes, metrics), [{ ...on, x: 174 }, null]);
  });

  it("are not changed by an answer: the same question has the same answer", () => {
    const first = labelsAfterSlide(edges, move, nodes, metrics);
    assert.deepStrictEqual(labelsAfterSlide(edges, move, nodes, metrics), first);
    assert.deepStrictEqual(was.boxes, [on, null]);
  });

  it("tell what an answer was read from: the way of the stretch, the places asked about, and the arrows", () => {
    const seen = { places: [], arrows: new Set() };
    labelsAfterSlide(edges, { ...move, seen }, nodes, metrics);
    const holds = (r, x, y) => r.x <= x && r.x + r.width >= x && r.y <= y && r.y + r.height >= y;
    // The way from 164 to 188, the label where it stood, and where it stands
    for (const [x, y] of [[176, 200], [164, 159], [188, 159]]) assert.ok(seen.places.some((r) => holds(r, x, y)), `${x}, ${y}`);
    assert.deepStrictEqual([...seen.arrows], [0]);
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
    assert.deepStrictEqual(total(seeded), [952, 126, 18, 3, 1346]);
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

describe("a refusal of the labels is kept while what it was read from stands (DD-165)", () => {
  /** How often the labels are asked for each line that moves, at most; asked again after every move it is five times as often here */
  const MOST_PER_LINE_MOVED = 6;

  /** How often the move of the first line, which is always refused, is asked for, while the second line moves; `tell` enters what the refusal was read from */
  function askedFor(tell) {
    const given = input("l0 > l2, r2 > r4");
    const { lines } = route(given);
    let asked = 0;
    const { lines: after } = slid(lines, given, undefined, (move) => {
      if (move.members[0] !== 0) return move.was.boxes;
      asked++;
      tell(move.seen);
      return null;
    });
    assert.deepStrictEqual([places(lines), places(after)], [[[-36], [36]], [[-36], [12]]]);
    return asked;
  }

  it("is asked for again where nothing is told of it", () => {
    assert.strictEqual(askedFor(() => {}), 2);
  });

  it("stands while no line and no label changes in a place it names, and no line of an arrow it names", () => {
    // The second line goes from x 236 to 212 between y 310 and 510: this place ends a pixel before it
    assert.strictEqual(askedFor((seen) => seen.places.push({ x: 150, y: 100, width: 61, height: 220 })), 1);
    assert.strictEqual(askedFor((seen) => seen.arrows.add(0)), 1);
  });

  it("is forgotten when a line moves in a place it names, or the line of an arrow it names", () => {
    assert.strictEqual(askedFor((seen) => seen.places.push({ x: 220, y: 450, width: 1, height: 1 })), 2);
    // A place that the way of the line only touches, at a corner, counts
    assert.strictEqual(askedFor((seen) => seen.places.push({ x: 150, y: 100, width: 62, height: 210 })), 2);
    assert.strictEqual(askedFor((seen) => seen.arrows.add(1)), 2);
  });

  /** 80 labelled arrows between 40 steps on each side of six lanes: the arrows share their steps, and many moves are refused */
  const source = `swimlane horizontal\n${Array.from({ length: 6 }, (_, i) => `L${i} = Team ${i}\n`).join("")}${Array.from({ length: 80 }, (_, i) => `L0: a${i % 40} --a label of several words ${i}--> L5: b${(i * 37) % 40}\n`).join("")}`;

  /** What `even` is given for the layout of a diagram that is drawn */
  function givenToEven(text) {
    let given;
    const parts = { place, roomier, ask, route: routed, linesMissing, label, labelOnOneLine, even: (...all) => even(...(given = all)), finish, withTitle, withMarks, leastArea, plainSums };
    integrate({ content: parse(text), mode: "document", settings: {}, maxWork: Infinity }, parts);
    return given;
  }

  /** Slides the lines as `even` does, and counts how often the labels are asked; without `told` the slide does not learn what an answer was read from */
  function slidAs([request, lines, labels, content, placed, settings], told) {
    const arrows = request.links.map(({ from }, k) => ({ from, label: content.edges[k].label }));
    const sizes = { labelFontSize: placed.labelFontSize, labelHeight: labelHeight(placed.labelFontSize), text: textMeasure(settings), transposed: placed.turned, headerHeight: placed.headerHeight, ...(placed.oneLineLabels && { oneLineLabels: true }) };
    let asked = 0;
    const drawn = slide({ lines: lines.lines, boxes: labels.boxes }, request.links, request.boxes, request.lines.down, (move) => {
      asked++;
      return labelsAfterSlide(arrows, told ? move : { ...move, seen: undefined }, request.boxes, sizes);
    });
    return { drawn, asked };
  }

  it("gives the lines and labels that asking every time gives, with far fewer questions", () => {
    const given = givenToEven(source);
    const [kept, plain] = [slidAs(given, true), slidAs(given, false)];
    assert.deepStrictEqual(kept.drawn, plain.drawn);
    assert.deepStrictEqual(kept.drawn, even(...given));
    const moved = kept.drawn.lines.filter((line, k) => JSON.stringify(line) !== JSON.stringify(given[1].lines[k])).length;
    assert.ok(moved >= 30, `${moved} lines moved`);
    assert.ok(kept.asked <= MOST_PER_LINE_MOVED * moved && plain.asked > 3 * kept.asked, `${kept.asked} questions with refusals kept, ${plain.asked} without, for ${moved} lines moved`);
  });
});
