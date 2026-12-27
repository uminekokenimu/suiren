/**
 * Tests for evaluation.ts and the full evaluation beside it (DD-137, DD-147): each measure on a small drawing written
 * by hand, which of two drawings is better, and the measures of the samples.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { parse, layout } from "../dist/index.js";
import { better, plainSums, PLAIN_SUMS } from "../dist/evaluation.js";
import { crossingCount } from "../dist/linemarks.js";
import { evaluate, ORDER } from "./evaluation.js";
import { rng } from "./generators.js";

const P = (x, y) => ({ x, y });
/** A box of 120 x 40 px about a point */
const box = (id, x, y, more = {}) => ({ id, x, y, width: 120, height: 40, ...more });
/** An arrow between two boxes over its points */
const arrow = (source, target, points, more = {}) => ({ source, target, from: points[0], to: points[points.length - 1], waypoints: points.slice(1, -1), ...more });

/** Three boxes and four arrows, as a person could write them in a file */
const BY_HAND = {
  nodes: [box("a", 100, 60), box("b", 320, 200), box("c", 100, 200)],
  edges: [
    arrow("a", "b", [P(160, 60), P(300, 60), P(300, 180)]),
    arrow("a", "c", [P(100, 80), P(100, 180)]),
    arrow("c", "b", [P(160, 200), P(260, 200)]),
    arrow("c", "b", [P(120, 180), P(120, 130), P(330, 130), P(330, 180)]),
  ],
};

describe("evaluate: a drawing written by hand (DD-137)", () => {
  it("gives every measure as plain data", () => {
    const near = { side: "top", part: "near the middle" };
    const middle = (side) => ({ side, part: "in the middle" });
    assert.deepStrictEqual(evaluate(BY_HAND), {
      arrows: [
        { arrow: 0, from: "a", to: "b", corners: 1, leaves: middle("right"), enters: near, length: 260, crossings: 1 },
        { arrow: 1, from: "a", to: "c", corners: 0, leaves: middle("bottom"), enters: middle("top"), length: 100, crossings: 0 },
        { arrow: 2, from: "c", to: "b", corners: 0, leaves: middle("right"), enters: middle("left"), length: 100, crossings: 0 },
        { arrow: 3, from: "c", to: "b", corners: 2, leaves: near, enters: near, length: 310, crossings: 1 },
      ],
      steps: [{ step: "b", side: "top", fault: "arrowheads beside each other", arrows: [0, 3], apart: 30 }],
      areas: [],
      whole: { arrows: 4, overlaps: 0, labelsOnStep: 0, labelsOnLine: 0, textsHideLine: 0, corners: 3, endsOffMiddle: 3, headsBeside: 1, crossings: 1, crowdedGaps: 0, length: 770 },
    });
  });

  it("passes on the size of the drawing and what its makers reported, when they are given", () => {
    const { whole } = evaluate({ ...BY_HAND, width: 400, height: 300, offsetX: -20, offsetY: -10 }, { conflicts: 2, labelPenalty: 11 });
    assert.deepStrictEqual([whole.width, whole.height, whole.conflicts, whole.labelPenalty], [420, 310, 2, 11]);
  });

  it("gives the sums that need no look at the lines by themselves too, the same ones", () => {
    const said = { conflicts: 2, labelPenalty: 11 };
    const drawing = { ...BY_HAND, width: 420, height: 260, offsetX: -10, offsetY: 5 };
    const { whole } = evaluate(drawing, said);
    assert.deepStrictEqual(plainSums(drawing, said), { width: 430, height: 255, area: 430 * 255, conflicts: 2, labelPenalty: 11, reportedFaults: 211 });
    assert.deepStrictEqual(plainSums(drawing, said), Object.fromEntries(PLAIN_SUMS.map((sum) => [sum, whole[sum]])));
    // What is not said is no sum
    assert.deepStrictEqual(plainSums(BY_HAND), {});
    assert.deepStrictEqual(plainSums({ ...BY_HAND, width: 420 }, { conflicts: 0 }), { width: 420, conflicts: 0 });
  });

  it("names the step that an arrow asks for and the drawing does not have", () => {
    assert.throws(() => evaluate({ nodes: [box("a", 0, 0)], edges: [arrow("a", "受注", [P(60, 0), P(200, 0)])] }), { name: "RangeError", message: /"受注"/ });
  });
});

describe("evaluate: one measure at a time (DD-137)", () => {
  /** The measures of one arrow from box a at (100, 100) to a box b */
  const one = (b, points, more) => evaluate({ nodes: [box("a", 100, 100), b], edges: [arrow("a", "b", points, more)] });

  it("counts the corners of a line: none on a straight one, whatever points lie on it", () => {
    assert.strictEqual(one(box("b", 400, 100), [P(160, 100), P(340, 100)]).whole.corners, 0);
    assert.strictEqual(one(box("b", 400, 100), [P(160, 100), P(200, 100), P(300, 100), P(340, 100)]).whole.corners, 0);
    assert.strictEqual(one(box("b", 400, 300), [P(160, 100), P(200, 100), P(400, 100), P(400, 200), P(400, 280)]).whole.corners, 1);
  });

  it("says by which side and which part of it an arrow enters", () => {
    const b = { ...box("b", 400, 300), width: 100 };
    const enters = (x, more = {}) => one({ ...b, ...more }, [P(160, 100), P(x, 100), P(x, 280)]);
    // 5% of the side to each hand count as the middle, the outer thirds as nearer a corner
    for (const [x, part] of [[400, "in the middle"], [404, "in the middle"], [406, "near the middle"], [416, "near the middle"], [417, "nearer its right"], [383, "nearer its left"]]) {
      const { arrows, whole } = enters(x);
      assert.deepStrictEqual(arrows[0].enters, { side: "top", part }, `at ${x}`);
      assert.strictEqual(whole.endsOffMiddle, part === "in the middle" ? 0 : 1, `at ${x}`);
    }
    assert.deepStrictEqual(one(box("b", 400, 100), [P(160, 85), P(340, 85)]).arrows[0].leaves, { side: "right", part: "nearer its top" });
    assert.deepStrictEqual(one(box("b", 400, 100), [P(160, 115), P(340, 115)]).arrows[0].enters, { side: "left", part: "nearer its bottom" });
  });

  it("does not hold an end against the drawing where a bar or a step across lanes gives it its place", () => {
    const points = [P(160, 100), P(350, 100), P(350, 280)];
    for (const [more, forced] of [[{ type: "parallel" }, "bar"], [{ lanes: ["S", "W"] }, "across lanes"]]) {
      const { arrows, whole } = one(box("b", 400, 300, more), points);
      assert.deepStrictEqual(arrows[0].enters, { side: "top", part: "nearer its left", forced });
      assert.strictEqual(whole.endsOffMiddle, 0);
    }
  });

  /** Two arrows from boxes a and c down into the top of a box b, apart by so many px */
  const twoHeads = (apart, first = {}, second = {}) =>
    evaluate({
      nodes: [box("a", 100, 100), box("c", 700, 100), box("b", 400, 300)],
      edges: [arrow("a", "b", [P(160, 100), P(390, 100), P(390, 280)], first), arrow("c", "b", [P(640, 100), P(390 + apart, 100), P(390 + apart, 280)], second)],
    });

  it("finds two arrowheads right beside each other on one side of a step", () => {
    assert.deepStrictEqual(twoHeads(16).steps, [{ step: "b", side: "top", fault: "arrowheads beside each other", arrows: [0, 1], apart: 16 }]);
    assert.strictEqual(twoHeads(40).whole.headsBeside, 1);
    assert.strictEqual(twoHeads(41).whole.headsBeside, 0);
    // A line without a head is none, a head at the other end is one there
    assert.strictEqual(twoHeads(16, { heads: "none" }).whole.headsBeside, 0);
    const back = evaluate({
      nodes: [box("a", 100, 100), box("b", 100, 300)],
      edges: [arrow("a", "b", [P(90, 120), P(90, 280)], { heads: "both" }), arrow("b", "a", [P(120, 280), P(120, 120)])],
    });
    assert.deepStrictEqual(back.steps.map(({ step, side, apart }) => [step, side, apart]), [["a", "bottom", 30]]);
  });

  it("takes arrows of one kind joined into one line for one arrowhead, and for no arrows on top of each other", () => {
    const joined = twoHeads(0);
    assert.strictEqual(joined.whole.headsBeside, 0);
    assert.strictEqual(joined.whole.overlaps, 0);
    assert.ok(joined.arrows.every((a) => a.onTopOf === undefined));
  });

  it("finds arrows on top of each other that are not joined: of two kinds, or without a step in common", () => {
    for (const more of [{ line: "dotted" }, { heads: "both" }, { loop: true }]) {
      const { arrows, whole } = twoHeads(0, {}, more);
      assert.strictEqual(whole.overlaps, 1, JSON.stringify(more));
      assert.deepStrictEqual(arrows.map((a) => a.onTopOf), [[1], [0]]);
    }
    const apart = evaluate({
      nodes: [box("a", 100, 100), box("b", 500, 100), box("c", 100, 200), box("d", 500, 200)],
      edges: [arrow("a", "b", [P(160, 100), P(440, 100)]), arrow("c", "d", [P(160, 200), P(200, 200), P(200, 100), P(300, 100), P(300, 200), P(440, 200)])],
    });
    assert.strictEqual(apart.whole.overlaps, 1);
  });

  it("finds a label on a step, but not beside the tip of a diamond", () => {
    const labelled = (type, labelBox) => evaluate({ nodes: [box("a", 100, 100), box("b", 400, 100), box("n", 250, 200, { type })], edges: [arrow("a", "b", [P(160, 100), P(340, 100)], { labelBox })] }).whole.labelsOnStep;
    const corner = { x: 180, y: 170, width: 30, height: 16 };
    assert.strictEqual(labelled("process", corner), 1);
    assert.strictEqual(labelled("decision", corner), 0);
    assert.strictEqual(labelled("decision", { ...corner, x: 235, y: 190 }), 1);
    assert.strictEqual(labelled("process", { ...corner, y: 92 }), 0);
    assert.strictEqual(labelled("process", null), 0);
  });

  it("finds a label on another arrow's line, but not on its own", () => {
    const lines = (labelBox) =>
      evaluate({
        nodes: [box("a", 100, 100), box("b", 400, 100), box("c", 250, 0), box("d", 250, 200)],
        edges: [arrow("a", "b", [P(160, 100), P(340, 100)], { labelBox }), arrow("c", "d", [P(250, 20), P(250, 180)])],
      }).whole.labelsOnLine;
    assert.strictEqual(lines({ x: 180, y: 92, width: 30, height: 16 }), 0);
    assert.strictEqual(lines({ x: 235, y: 92, width: 30, height: 16 }), 1);
  });

  describe("tells how much of its line a text leaves bare", () => {
    /** The bare px of an arrow over the points, and whether its text hides it */
    const bare = (points, labelBox, more = {}) => {
      const nodes = [box("a", 0, 0), box("b", 900, 900)];
      const { arrows, whole } = evaluate({ nodes, edges: [arrow("a", "b", points, { labelBox, ...more })] });
      return [arrows[0].textBare, whole.textsHideLine];
    };
    /** A straight line of 100 px across, and a text on it from one place to another */
    const across = [P(100, 50), P(200, 50)];
    const text = (from, to) => ({ x: from, y: 42, width: to - from, height: 16 });

    it("where it covers the line, and where it leaves room", () => {
      // 100 px less the text less a head of 10 px
      assert.deepStrictEqual(bare(across, text(110, 180)), [20, 0]);
      assert.deepStrictEqual(bare(across, text(110, 181)), [19, 1]);
      assert.deepStrictEqual(bare(across, text(110, 140)), [60, 0]);
      assert.deepStrictEqual(bare(across, text(90, 210)), [0, 1]);
    });

    it("the same for lines in every direction", () => {
      const turn = ({ x, y }) => P(y, x);
      const turned = ({ x, y, width, height }) => ({ x: y, y: x, width: height, height: width });
      for (const [points, box_] of [[across, text(110, 185)], [across.toReversed(), text(115, 190)]]) {
        assert.deepStrictEqual(bare(points, box_), [15, 1]);
        assert.deepStrictEqual(bare(points.map(turn), turned(box_)), [15, 1]);
      }
    });

    it("with both heads, one, and none", () => {
      const covering = text(115, 180);
      assert.deepStrictEqual(bare(across, covering, { heads: "both" }), [15, 1]);
      assert.deepStrictEqual(bare(across, covering, { heads: "end" }), [25, 0]);
      assert.deepStrictEqual(bare(across, covering, { heads: "none" }), [35, 0]);
      // What lies under the text and under a head counts once
      assert.deepStrictEqual(bare(across, text(105, 195), { heads: "both" }), [0, 1]);
      assert.deepStrictEqual(bare(across, text(105, 195), { heads: "end" }), [5, 1]);
    });

    it("over the whole line: one that turns a corner and goes on in plain sight is seen", () => {
      assert.deepStrictEqual(bare([...across, P(200, 100)], text(105, 195)), [50, 0]);
      assert.deepStrictEqual(bare([...across, P(200, 60)], text(105, 195)), [10, 1]);
      // A point on a straight stretch changes nothing
      assert.deepStrictEqual(bare([across[0], P(195, 50), across[1]], text(110, 185)), [15, 1]);
    });

    it("and nothing for a text beside its line, or no text", () => {
      assert.deepStrictEqual(bare(across, { ...text(105, 195), y: 54 }), [undefined, 0]);
      assert.deepStrictEqual(bare(across, null), [undefined, 0]);
    });
  });

  it("counts a crossing for each arrow, and the points of crossing for the whole", () => {
    // Two joined arrows are crossed by one: one point, but two arrows that the one crosses
    const { arrows, whole } = evaluate({
      nodes: [box("a", 100, 100), box("b", 500, 100), box("c", 500, 300), box("d", 250, 0), box("e", 250, 400)],
      edges: [arrow("a", "b", [P(160, 100), P(440, 100)]), arrow("a", "c", [P(160, 100), P(300, 100), P(300, 300), P(440, 300)]), arrow("d", "e", [P(250, 20), P(250, 380)])],
    });
    assert.deepStrictEqual(arrows.map((a) => a.crossings), [1, 1, 2]);
    assert.strictEqual(whole.crossings, 1);
    // A line that ends on another one does not cross it
    assert.strictEqual(evaluate({ nodes: BY_HAND.nodes, edges: [arrow("a", "b", [P(160, 60), P(300, 60)]), arrow("a", "c", [P(300, 60), P(300, 180)])] }).whole.crossings, 0);
  });

  it("tells how many lines run in the gap between two lanes, and how many have room", () => {
    // 48 px between the boxes: 12 px free at each, so lines at 12, 24 and 36 have room
    const gap = (xs, orientation) => {
      const turn = (p) => (orientation ? P(p.y, p.x) : p);
      const nodes = [box("a", 60, 0), box("b", 228, 300)].map((n) => (orientation ? { ...n, x: n.y, y: n.x, width: 40, height: 120 } : n));
      const edges = xs.map((x) => arrow("a", "b", [P(120, 0), P(x, 0), P(x, 300), P(168, 300)].map(turn)));
      const lanes = orientation ? [{ alias: "S", x: 0, width: 400, y: 0, height: 144 }, { alias: "W", x: 0, width: 400, y: 144, height: 144 }] : [{ alias: "S", x: 0, width: 144 }, { alias: "W", x: 144, width: 144 }];
      return evaluate({ nodes, edges, lanes, orientation });
    };
    for (const orientation of [undefined, "horizontal"]) {
      assert.deepStrictEqual(gap([132, 132], orientation).areas, [{ between: ["S", "W"], lines: 1, fit: 3, crowded: "no" }]);
      assert.deepStrictEqual(gap([132, 144, 156], orientation).areas, [{ between: ["S", "W"], lines: 3, fit: 3, crowded: "full" }]);
      const over = gap([128, 136, 144, 152], orientation);
      assert.deepStrictEqual(over.areas, [{ between: ["S", "W"], lines: 4, fit: 3, crowded: "over" }]);
      assert.strictEqual(over.whole.crowdedGaps, 1);
    }
  });

  it("leaves out an arrow that is drawn as two stubs, and keeps the places of the others", () => {
    const { arrows, whole } = evaluate({ ...BY_HAND, edges: BY_HAND.edges.map((e, i) => (i === 0 ? { ...e, connector: true } : e)) });
    assert.deepStrictEqual(arrows.map((a) => a.arrow), [1, 2, 3]);
    assert.deepStrictEqual([whole.arrows, whole.crossings, whole.headsBeside], [3, 0, 0]);
  });
});

describe("better: which of two drawings (DD-137)", () => {
  const { whole } = evaluate(BY_HAND);
  const sums_ = (more) => ({ arrows: [], steps: [], areas: [], whole: { ...whole, ...more } });

  it("puts the faults first, then corners, ends off the middle, and arrowheads beside each other", () => {
    assert.deepStrictEqual(ORDER, ["overlaps", "labelsOnStep", "labelsOnLine", "textsHideLine", "corners", "endsOffMiddle", "headsBeside"]);
    // The first sum in which two differ decides, whatever stands behind it
    ORDER.forEach((criterion, i) => {
      const behind = Object.fromEntries(ORDER.slice(i + 1).map((c) => [c, whole[c] + 100]));
      const [less, more] = [sums_(behind), sums_({ [criterion]: whole[criterion] + 1 })];
      assert.deepStrictEqual(better(less, more, ORDER), { verdict: "better", in: criterion });
      assert.deepStrictEqual(better(more, less, ORDER), { verdict: "worse", in: criterion });
    });
  });

  it("calls two drawings the same when no sum of the order tells them apart", () => {
    assert.deepStrictEqual(better(sums_({}), sums_({ length: 1, crossings: 9 }), ORDER), { verdict: "same" });
  });

  it("takes another order, and passes over a sum that only one of the two has", () => {
    assert.deepStrictEqual(better(sums_({ crossings: 0 }), sums_({ corners: 0 }), ["crossings", "corners"]), { verdict: "better", in: "crossings" });
    assert.deepStrictEqual(better(sums_({ width: 100 }), sums_({}), ["width"]), { verdict: "same" });
  });
});

describe("evaluate: the fast search finds what a look at every pair finds (DD-137)", () => {
  /** The straight pieces of a line: [upright, where it stands, from, to] */
  const piecesOf = ({ from, waypoints, to }) => {
    // A point on a straight stretch is no turn
    const straight = (p, k, all) => k > 0 && k < all.length - 1 && ["x", "y"].some((c) => all[k - 1][c] === p[c] && all[k + 1][c] === p[c]);
    const points = [from, ...waypoints, to].filter((p, k, all) => !straight(p, k, all));
    return points.slice(1).map((q, k) => {
      const p = points[k];
      return p.x === q.x ? [true, p.x, Math.min(p.y, q.y), Math.max(p.y, q.y)] : [false, p.y, Math.min(p.x, q.x), Math.max(p.x, q.x)];
    });
  };
  const joined = (a, b) => a.line === b.line && a.heads === b.heads && (a.source === b.source || a.target === b.target);

  /** Crossings of each arrow, their points, the arrows on top of each other, and the labels on lines, piece by piece */
  function plainly(edges) {
    const all = edges.map(piecesOf);
    const crossings = edges.map(() => 0);
    const onTopOf = edges.map(() => []);
    const points = new Set();
    edges.forEach((one, i) =>
      edges.forEach((two, j) => {
        let shared = 0;
        for (const [upright, at, lo, hi] of all[i]) {
          for (const [other, place, from, to] of all[j]) {
            if (i === j) continue;
            if (upright === other) shared += Math.abs(at - place) < 0.5 ? Math.max(0, Math.min(hi, to) - Math.max(lo, from)) : 0;
            else if (at > from + 1 && at < to - 1 && place > lo + 1 && place < hi - 1) {
              crossings[i]++;
              points.add(upright ? `${at},${place}` : `${place},${at}`);
            }
          }
        }
        if (shared > 1 && !joined(one, two)) onTopOf[i].push(j);
      })
    );
    const labelsOnLine = edges.filter(({ labelBox: b }, i) => b && all.some((pieces, j) => j !== i && pieces.some(([upright, at, lo, hi]) =>
      upright ? at > b.x && at < b.x + b.width && lo < b.y + b.height && hi > b.y : at > b.y && at < b.y + b.height && lo < b.x + b.width && hi > b.x))).length;
    return { crossings, points: points.size, onTopOf, labelsOnLine };
  }

  it("for made-up lines that cross, touch, and lie on each other", () => {
    const random = rng(137);
    const pick = (list) => list[Math.floor(random() * list.length)];
    // Places a quarter of a pixel, one, and many apart, so that every threshold is met
    const spot = () => pick([0, 0.25, 1, 1.5, 20, 20.25, 21, 40, 60, 61, 80]);
    const seen = { points: 0, overlaps: 0, labels: 0 };
    for (let round = 0; round < 600; round++) {
      const nodes = ["a", "b", "c", "d"].map((id) => box(id, spot(), spot()));
      const edges = Array.from({ length: 2 + Math.floor(random() * 9) }, () => {
        const points = [P(spot(), spot())];
        for (let k = 1 + Math.floor(random() * 5); k > 0; k--) {
          const p = points[points.length - 1];
          points.push(random() < 0.5 ? P(p.x, spot()) : P(spot(), p.y));
        }
        const labelBox = random() < 0.5 ? { x: spot(), y: spot(), width: 12, height: 8 } : null;
        return arrow(pick("abcd"), pick("abcd"), points, { line: pick(["solid", "dotted"]), heads: pick(["end", "none"]), labelBox });
      });
      const { arrows, whole } = evaluate({ nodes, edges });
      const found = { crossings: arrows.map((a) => a.crossings), points: whole.crossings, onTopOf: arrows.map((a) => a.onTopOf ?? []), labelsOnLine: whole.labelsOnLine };
      assert.deepStrictEqual(found, plainly(edges), JSON.stringify(edges));
      seen.points += whole.crossings;
      seen.overlaps += whole.overlaps;
      seen.labels += whole.labelsOnLine;
    }
    assert.ok(Math.min(...Object.values(seen)) > 300, JSON.stringify(seen));
  });
});

describe("the measures of the samples (DD-137)", () => {
  const examples = new URL("../examples/", import.meta.url);
  const samples = new Map(
    readdirSync(examples, { recursive: true })
      .map((name) => name.replaceAll("\\", "/"))
      // The machine of 1000 parts takes seconds
      .filter((name) => name.endsWith(".swim") && !name.startsWith("large/"))
      .map((name) => [name.replace(".swim", ""), layout(parse(readFileSync(new URL(name, examples), "utf8")))])
  );

  it("count the crossings as linemarks.ts does, and every drawn arrow once", () => {
    assert.ok(samples.size > 30);
    for (const [name, result] of samples) {
      const { arrows, whole } = evaluate(result);
      assert.strictEqual(whole.crossings, crossingCount(result.edges), name);
      assert.deepStrictEqual(arrows.map((a) => a.arrow), result.edges.flatMap((e, i) => (e.connector ? [] : [i])), name);
    }
  });

  it("are plain data, and the same for a drawing that went through JSON", () => {
    for (const [name, result] of samples) {
      const measures = evaluate(result);
      assert.deepStrictEqual(JSON.parse(JSON.stringify(measures)), measures, name);
      assert.deepStrictEqual(evaluate(JSON.parse(JSON.stringify(result))), measures, name);
    }
  });

  it("name the texts that hide their line", () => {
    const hiding = [...samples].flatMap(([name, result]) => evaluate(result).arrows.filter((a) => a.textBare < 20).map((a) => `${name}: ${result.edges[a.arrow].label}`));
    assert.deepStrictEqual(hiding.sort(), [
      // Its arrow ends at a step with a record beside it, for which placement makes no room
      "stress/step-text-horizontal: yes",
    ]);
  });

  it("have these sums, so that a change of the measures is seen", () => {
    // When drawings change on purpose, look at them, then copy the new numbers
    // from the failure. When no drawing changed, the measures did: that needs
    // a word in DD-137
    const sums = {};
    for (const name of ["business/loan", "business/ringi", "horizontal/expense", "service/field-repair", "technical/iot-firmware-rollout"]) {
      const { whole } = evaluate(samples.get(name));
      sums[name] = [whole.corners, whole.endsOffMiddle, whole.headsBeside, whole.crossings, whole.length];
      assert.deepStrictEqual([whole.overlaps, whole.labelsOnStep, whole.labelsOnLine, whole.crowdedGaps], [0, 0, 0, 0], name);
    }
    // Corners, ends off the middle, pairs of arrowheads, crossings, length
    assert.deepStrictEqual(sums, {
      "business/loan": [20, 9, 0, 1, 5172],
      "business/ringi": [39, 8, 0, 6, 21171],
      "horizontal/expense": [12, 3, 0, 3, 2683],
      "service/field-repair": [9, 6, 1, 1, 4929],
      "technical/iot-firmware-rollout": [27, 10, 0, 12, 10511],
    });
  });
});
