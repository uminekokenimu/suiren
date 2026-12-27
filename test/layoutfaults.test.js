/**
 * Faults of the layout that were found by hand or by random diagrams, each
 * with a small case: a fork/join bar that ran over a step beside it, a limit of
 * work that refused a diagram of which a drawing was there, rounds that
 * added room in a direction that had enough, lists too long to be spread
 * into a call, and a fork bar so short that an arrow left it against the
 * flow. What takes seconds is in test/heavy/growth.test.js.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { layout, parse, renderLayout, SwimlaneProcessingError } from "../dist/index.js";
import { ask } from "../dist/asking.js";
import { integrate } from "../dist/integrating.js";
import { layoutWithEffort } from "../dist/layout.js";
import { resolveMetrics } from "../dist/metrics.js";
import { place } from "../dist/placement.js";
import { calculateLaneWidths } from "../dist/positions.js";
import { linesMissing, route, workLimitError } from "../dist/routing.js";
import { plainSums } from "../dist/evaluation.js";
import { checkLayout, points, rectsOverlap } from "./invariants.js";
import { rng } from "./generators.js";

/** What is drawn of a step: one box, or one over each run of the lanes it covers and the ties between them. */
const boxesOf = ({ x, y, width, height, parts, joins = [] }) => (parts ? [...parts, ...joins] : [{ x: x - width / 2, y: y - height / 2, width, height }]);

/** Every fork/join bar that lies over another step, as "bar over step". */
function struckOut(result) {
  const bars = result.nodes.filter((n) => n.type === "parallel");
  return bars.flatMap((bar) =>
    result.nodes
      .filter((n) => n !== bar && boxesOf(n).some((box) => rectsOverlap(boxesOf(bar)[0], box)))
      .map((n) => `${bar.id} over ${n.id}`)
  );
}

describe("a fork/join bar and a step across lanes on the row beside it", () => {
  const LANES = "S = Sales\nW = Warehouse\nA = Accounting\n";
  const orientations = ["vertical", "horizontal"];
  /** A bar in the last lane, a step of another flow in the lane between, on the bar's row */
  const cases = {
    "the branch lies across lanes that are not neighbours": "W: Pick items\nA: [= Prepare =] --> A+S: Agree on terms\n",
    "the branch lies across three neighbours": "W: Pick items\nA: [= Prepare =] --> A+W+S: Agree on terms\n",
    "the arrow leads from the step into the bar": "A+S: Agree on terms --> A: [= Prepare =]\nW: Pick items\n",
  };
  for (const [name, body] of Object.entries(cases)) {
    for (const orientation of orientations) {
      it(`${name}, ${orientation} lanes`, () => {
        const result = layout(parse(LANES + body), { orientation });
        const at = (label) => result.nodes.find((n) => n.label === label);
        const across = orientation === "vertical" ? "y" : "x";
        assert.strictEqual(at("Prepare")[across], at("Pick items")[across], "the case has the two on one row");
        assert.deepStrictEqual(struckOut(result), []);
      });
    }
  }

  it("still reaches the middle of the step where nothing stands between", () => {
    const result = layout(parse(`${LANES}A: [= Prepare =] --> A+S: Agree on terms\n`));
    const [bar, step] = ["Prepare", "Agree on terms"].map((label) => result.nodes.find((n) => n.label === label));
    assert.ok(bar.x - bar.width / 2 < step.x && step.x < bar.x + bar.width / 2);
  });
});

describe("a fork bar that may not reach the middle of a step across lanes", () => {
  const source = `R = Reception
K = Kitchen
B = Bookkeeping
R: (Booking) --> K: Order food --> K: Cook
R: (Booking) --> B: [= Open the account =]
B: [= Open the account =] --> B+R: Agree on the price
B: [= Open the account =] --> B: Send the invoice
`;

  for (const orientation of ["vertical", "horizontal"]) {
    it(`is wide enough for every arrow to leave it with the flow, ${orientation} lanes`, () => {
      const result = layout(parse(source), { orientation });
      const bar = result.nodes.find((n) => n.label === "Open the account");
      const [along, size] = orientation === "vertical" ? ["y", "height"] : ["x", "width"];
      const upstream = bar[along] - bar[size] / 2;
      const against = result.edges
        .filter((e) => e.source === bar.id)
        .filter((e) => {
          const [start, next] = points(e);
          return Math.abs(start[along] - upstream) < 1 && next[along] < start[along];
        })
        .map((e) => result.nodes.find((n) => n.id === e.target).label);
      assert.deepStrictEqual(against, []);
      assert.deepStrictEqual(struckOut(result), []);
    });
  }
});

describe("random diagrams of bars and steps across lanes", () => {
  /** A few flows through bars, with steps across any two or more lanes among them. */
  function barsAndSpans(seed) {
    const r = rng(seed * 101 + 7);
    const below = (n) => Math.floor(r() * n);
    const lanes = Array.from({ length: 3 + below(4) }, (_, i) => `L${i}`);
    const step = (i) => {
      const p = r();
      const own = lanes[below(lanes.length)];
      if (p < 0.3) return `${own}: [= Bar ${i} =]`;
      if (p < 0.6) {
        const others = lanes.filter((lane) => lane !== own && r() < 0.4);
        return `${[own, ...others].join("+")}: Step ${i}`;
      }
      return `${own}: Step ${i}`;
    };
    const steps = Array.from({ length: 5 + below(10) }, (_, i) => step(i));
    const lines = lanes.map((lane) => `${lane} = Lane ${lane}`);
    // Most arrows lead on, so that branches stand below their bar
    steps.forEach((from, i) => {
      lines.push(from);
      for (let k = below(3); k > 0; k--) {
        const to = steps[r() < 0.9 ? Math.min(steps.length - 1, i + 1 + below(4)) : below(steps.length)];
        if (to !== from) lines.push(`${from} --> ${to}`);
      }
    });
    return lines.join("\n");
  }

  for (const orientation of ["vertical", "horizontal"]) {
    it(`no bar lies over another step, ${orientation} lanes`, () => {
      const found = [];
      for (let seed = 1; seed <= 300; seed++) {
        const over = struckOut(layout(parse(barsAndSpans(seed)), { orientation }));
        if (over.length > 0) found.push(`seed ${seed}: ${over.join(", ")}`);
      }
      assert.deepStrictEqual(found, []);
    });
  }
});

describe("a limit of work that ends the second routing of a round (DD-073, DD-095)", () => {
  // The first routing ends with conflicts, so it is done once more without mending
  const arrows = ["Draft --> Review", "Review --> Print", "Review --> Bind", "Print --> Pack", "Draft --> Fold", "Draft --> Trim", "Fold --> Bind", "Print --> Review", "Trim --> Draft"];
  const content = parse(["P = Press", ...arrows.map((arrow) => `P: ${arrow.replace("--> ", "--> P: ")}`)].join("\n"));
  /** The steps of the search after which the first routing is complete (the number moves with the router) */
  const FIRST = 2963;
  const drawn = (work) => layoutWithEffort(content, { limits: { work } });

  it("refuses the diagram one step below the first complete routing, and names the limit", () => {
    assert.throws(
      () => drawn(FIRST - 1),
      (e) => e instanceof SwimlaneProcessingError && e.details.limit === "work" && e.details.max === FIRST - 1 && e.message.includes(`(${FIRST - 1} steps`)
    );
  });

  it("draws the first complete routing with exactly its work and with a little more", () => {
    const { result, effort } = drawn(FIRST);
    assert.deepStrictEqual(effort, { passes: 1, work: FIRST });
    assert.strictEqual(result.edges.length, arrows.length);
    for (const work of [FIRST + 1, FIRST + 1000]) {
      const more = drawn(work);
      assert.deepStrictEqual(more.effort, { passes: 1, work });
      assert.strictEqual(renderLayout(more.result), renderLayout(result));
    }
  });

  it("never refuses it above that, and draws it as without a limit once there is enough", () => {
    const free = layoutWithEffort(content);
    for (let work = FIRST; work < free.effort.work; work += 487) assert.ok(drawn(work).effort.work <= work, `${work} steps`);
    assert.deepStrictEqual(drawn(free.effort.work), free);
  });
});

describe("room where lines are missing (DD-154)", () => {
  /** One lane whose steps go down one by one, with a loop from the last to the first, the one before it to the second, and so on */
  const loopsInLoops = (steps) => {
    const down = Array.from({ length: steps - 1 }, (_, i) => `P: s${i} --> P: s${i + 1}`);
    const back = Array.from({ length: Math.floor(steps / 2) - 1 }, (_, i) => `P: s${steps - 1 - i} --> P: s${i}`);
    return parse(["P = Press", ...down, ...back].join("\n"));
  };

  it("widens a lane that lacks lines for its loops, and leaves its rows as they are", () => {
    // With as much room between the rows as beside the steps: 7 rounds, 7.9 million steps, still in conflict
    const content = loopsInLoops(50);
    const { result, effort } = layoutWithEffort(content);
    assert.strictEqual(result.height, place(content, {}).height);
    assert.ok(effort.work < 2_000_000, JSON.stringify(effort));
    assert.deepStrictEqual(checkLayout(result, {}, content), []);
  });

  it("finds a line missing only where the routing ends with conflicts", () => {
    let missing = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const r = rng(seed * 37 + 11);
      const pick = (n) => Math.floor(r() * n);
      const [lanes, steps] = [1 + pick(2), 10 + pick(14)];
      const laneOf = Array.from({ length: steps }, () => pick(lanes));
      const name = (i) => `L${laneOf[i]}: s${i}`;
      const arrows = Array.from({ length: steps * 3 }, () => [pick(steps), pick(steps)]).filter(([a, b]) => a !== b);
      const content = parse([...Array.from({ length: lanes }, (_, i) => `L${i} = Lane ${i}`), ...arrows.map(([a, b]) => `${name(a)} --> ${name(b)}`)].join("\n"));
      const request = ask(place(content, {}), content);
      const { down, across } = linesMissing(request);
      if (down <= 0 && across <= 0) continue;
      missing++;
      assert.ok(route(request).conflicts > 0, `seed ${seed}: ${down} down, ${across} across`);
    }
    assert.ok(missing >= 10, `${missing} requests that lack lines`);
  });

  /**
   * Runs the integrating part on stand-ins, which know a round by a word: its
   * number, or "aimed" for one with room where it is missing.
   */
  function rounds(of, maxWork = Infinity) {
    const drawn = [];
    const about = (round) => ({ conflicts: 0, penalty: 0, missing: 0, ...of(round) });
    const parts = {
      place: (content, { aimed }, hints = []) => ({ round: aimed ? "aimed" : hints[0]?.times ?? 0 }),
      ask: ({ round }) => ({ round }),
      linesMissing: ({ round }) => ({ down: about(round).missing, across: -1 }),
      roomier: (settings) => ({ ...settings, aimed: true }),
      route: ({ round, limit = Infinity }) => {
        drawn.push(round);
        if (limit < 10) throw workLimitError(limit);
        return { lines: [], conflicts: about(round).conflicts, work: 10 };
      },
      label: ({ round }) => ({ boxes: [], penalty: about(round).penalty }),
      even: () => ({ lines: [], boxes: [] }),
      finish: ({ round }) => ({ nodes: [], edges: [], width: 100, height: 100, offsetX: 0, round }),
      withTitle: (result) => result,
      withMarks: (result) => result,
      leastArea: () => 0,
      plainSums,
    };
    const task = { content: { nodes: [{ id: "a" }], edges: [] }, mode: "document", settings: {}, maxWork, labelRetryWork: 45 };
    const { result, effort } = integrate(task, parts);
    return { drawn, kept: result.round, work: effort.work };
  }

  it("passes over the rounds that are certain to end with conflicts, when a later one comes out clean", () => {
    const { drawn, kept } = rounds((round) => (round < 4 ? { conflicts: 9, missing: 2 } : {}));
    assert.deepStrictEqual([drawn, kept], [[0, 4], 4]);
  });

  it("draws two such rounds, and any that may come out clean", () => {
    assert.deepStrictEqual(rounds((round) => (round < 3 ? { conflicts: 9, missing: 2 } : {})).drawn, [0, 1, 2, 3]);
    assert.deepStrictEqual(rounds((round) => (round < 4 ? { conflicts: 9 } : {})).drawn, [0, 1, 2, 3, 4]);
  });

  it("adds room where it is missing when no round comes out clean, and at once when that is certain", () => {
    assert.deepStrictEqual(rounds((round) => (round === "aimed" ? {} : { conflicts: 9, missing: 2 })), { drawn: [0, "aimed"], kept: "aimed", work: 20 });
    const { drawn, kept } = rounds((round) => (round === "aimed" ? {} : { conflicts: 9, missing: round < 5 ? 2 : 0 }));
    assert.deepStrictEqual([drawn, kept], [[0, 5, 6, "aimed"], "aimed"]);
  });

  it("goes back to the rounds passed over when room there did not help, and keeps the drawing with the fewest conflicts", () => {
    const missing = (round) => (round === "aimed" ? 0 : 2);
    const better = rounds((round) => ({ conflicts: round === 4 ? 3 : 9, missing: missing(round) }));
    assert.deepStrictEqual([better.drawn, better.kept], [[0, "aimed", 1, 2, 3, 4, 5, 6], 4]);
    assert.strictEqual(rounds((round) => ({ conflicts: round === "aimed" ? 2 : 9, missing: missing(round) })).kept, "aimed");
  });

  it("draws the rounds passed over too when a label has no place, so that the work spent decides as before", () => {
    // Five rounds take 50 steps, more than the 45 up to which a label gets another one
    const { drawn, kept } = rounds((round) => (round < 4 ? { conflicts: 9, missing: 2 } : { penalty: 1 }));
    assert.deepStrictEqual([drawn, kept], [[0, 4, 1, 2, 3], 4]);
  });

  it("keeps the best drawing so far when the work is used up on the way", () => {
    assert.strictEqual(rounds((round) => (round < 4 ? { conflicts: 9, missing: 2 } : {}), 15).kept, 0);
    assert.strictEqual(rounds((round) => ({ conflicts: round === 0 ? 9 : 2, missing: round < 5 ? 2 : 0 }), 25).kept, 5);
  });
});

describe("a diagram of more steps than a call takes arguments (DD-108)", () => {
  const MANY = 200_000;

  it("asks for lines beside a lane and a row of so many", () => {
    const lane = { alias: "P", displayName: "Press", x: 0, width: 400 };
    const step = (i) => ({ id: `s${i}`, x: 150 + (i % 100), y: 100, width: 100, height: 40, type: "normal", label: "s" });
    const steps = Array.from({ length: MANY }, (_, i) => step(i));
    const slots = steps.map(({ id, x }) => ({ step: id, left: x - 50, right: x + 50 }));
    const placed = { width: 400, height: 150, headerHeight: 50, lanes: [lane], rows: [{ y: 50, height: 100, middle: 100 }], steps, blocks: [{ comb: false, lane: "P", side: 0, slots }] };
    const { lines } = ask(placed, { lanes: [lane], nodes: steps.map(({ id }) => ({ id, lane: "P" })), edges: [] });
    const few = ask({ ...placed, steps: steps.slice(0, 100), blocks: [] }, { lanes: [lane], nodes: steps.slice(0, 100).map(({ id }) => ({ id, lane: "P" })), edges: [] }).lines;
    assert.deepStrictEqual(lines, few);
  });

  it("makes so many lanes equally wide", () => {
    const lanes = Array.from({ length: MANY }, (_, i) => ({ alias: `L${i}`, displayName: i === 7 ? "A lane with a longer name" : "L" }));
    const widths = calculateLaneWidths(lanes, [], new Map(), { ...resolveMetrics({}), uniform: true }, new Map(), new Map());
    assert.strictEqual(new Set(widths.values()).size, 1);
  });
});
