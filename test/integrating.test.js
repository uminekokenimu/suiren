/**
 * Tests for integrating.ts (DD-143): with stand-in parts that give prepared
 * data, the rounds it tries, in which order, where it stops, and which
 * drawing it keeps; with the parts of the tool, that its own orders choose
 * the round with the least of 100 for a conflict and the label penalty.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { parse } from "../dist/index.js";
import { layoutWithEffort } from "../dist/layout.js";
import { integrate, ORDERS } from "../dist/integrating.js";
import { better, plainSums } from "../dist/evaluation.js";
import { place } from "../dist/placement.js";
import { ask } from "../dist/asking.js";
import { route, workLimitError } from "../dist/routing.js";
import { even, label } from "../dist/labelling.js";
import { finish, leastArea, withMarks, withTitle } from "../dist/finishing.js";
import { evaluate } from "./evaluation.js";
import { richDiagram } from "./generators.js";

const PARTS = { place, ask, route, label, even, finish, withTitle, withMarks, leastArea, plainSums };

/** What one round was asked, in a word: "room 2", "narrow 0.8, room 1", or "first" */
const asked = (hints) => hints.map((h) => `${h.ask} ${h.ask === "room" ? h.times : h.share}`).join(", ") || "first";

/**
 * Stand-in parts: every round gives what `rounds` says of it, by its hints
 * and settings (conflicts, penalty, work, width, height, corners), and notes what it was asked
 * and how it was measured.
 */
function standIns(rounds) {
  const log = { rounds: [], limits: [], evened: [], measured: [] };
  const of = ({ name, hints }) => ({ conflicts: 0, penalty: 0, work: 10, width: 100, height: 100, ...rounds(asked(hints), name) });
  const picture = (placed, more) => ({ nodes: [], edges: [], width: of(placed).width, height: of(placed).height, offsetX: 0, round: asked(placed.hints), hints: placed.hints, name: placed.name, ...more });
  const parts = {
    // As data a placed diagram is its ground, by which two of them are told apart
    place: (content, { name }, hints = []) => ({ name, hints, toJSON: () => of({ name, hints }).ground ?? `${name}: ${asked(hints)}` }),
    ask: (placed) => ({ placed }),
    route: ({ placed, limit = Infinity }) => {
      log.rounds.push(placed.name ? `${placed.name}: ${asked(placed.hints)}` : asked(placed.hints));
      log.limits.push(limit);
      const { conflicts, work } = of(placed);
      if (work > limit) throw workLimitError(limit);
      return { lines: [], conflicts, work };
    },
    label: ({ placed }) => ({ boxes: [], penalty: of(placed).penalty }),
    even: ({ placed }) => {
      log.evened.push(asked(placed.hints));
      return { lines: [], boxes: [], evened: true };
    },
    finish: (placed, drawn) => picture(placed, drawn?.evened ? { evened: true, ...of(placed).evened } : {}),
    withTitle: (result, title) => ({ ...result, height: result.height + 20, title }),
    withMarks: (result, content, mode) => ({ ...result, mode }),
    leastArea: (placed) => of(placed).least ?? 0,
    evaluate: (drawing, said) => {
      log.measured.push("in full");
      const { corners = 0 } = of({ name: drawing.name, hints: drawing.hints });
      const measures = evaluate(drawing, said);
      return { ...measures, whole: { ...measures.whole, corners } };
    },
    plainSums: (drawing, said) => {
      log.measured.push("plain");
      return plainSums(drawing, said);
    },
  };
  return { parts, log };
}

/** Runs the integrating part on stand-ins; `rounds` as for {@link standIns} */
function run(rounds, { settings = {}, content = {}, orders, ...task } = {}) {
  const { parts, log } = standIns(rounds);
  const { result, effort } = integrate({ content: { nodes: [{ id: "a" }], edges: [], ...content }, mode: "document", settings, maxWork: Infinity, ...task }, parts, orders);
  return { ...log, result, effort };
}

describe("the rounds with more room (DD-143, DD-029)", () => {
  it("is one round when nothing is at fault, and its lines are evened", () => {
    const { rounds, evened, result, effort } = run(() => ({}));
    assert.deepStrictEqual(rounds, ["first"]);
    assert.deepStrictEqual(evened, ["first"]);
    assert.deepStrictEqual([result.evened, result.mode], [true, "document"]);
    assert.deepStrictEqual(effort, { passes: 1, work: 10 });
  });

  it("goes on for a label up to six rounds, for a conflict up to seven, and keeps the first of the best", () => {
    const room = ["first", "room 1", "room 2", "room 3", "room 4", "room 5", "room 6"];
    const labels = { first: 12, "room 1": 11, "room 2": 1, "room 3": 5, "room 4": 1 };
    const forLabels = run((round) => ({ penalty: labels[round] ?? 9 }));
    assert.deepStrictEqual(forLabels.rounds, room.slice(0, 6));
    assert.strictEqual(forLabels.result.round, "room 2");
    assert.deepStrictEqual(forLabels.evened, ["room 2"]);

    const forConflicts = run((round) => ({ conflicts: round === "room 3" ? 1 : 2 }));
    assert.deepStrictEqual(forConflicts.rounds, room);
    assert.strictEqual(forConflicts.result.round, "room 3");
    // Lines over each other stay as they are
    assert.deepStrictEqual(forConflicts.evened, []);
  });

  it("stops at the first round without a fault", () => {
    assert.deepStrictEqual(run((round) => ({ conflicts: { first: 3, "room 1": 1 }[round] ?? 0 })).rounds, ["first", "room 1", "room 2"]);
  });

  it("weighs a conflict as a hundred, a label by its penalty", () => {
    // One conflict less for a penalty higher by 100 is no gain, by 99 it is
    for (const [penalty, kept] of [[100, "first"], [99, "room 1"]]) {
      assert.strictEqual(run((round) => (round === "first" ? { conflicts: 1 } : { penalty })).result.round, kept);
    }
  });

  it("tries no more room for a label once the routing has cost much, but does for a conflict (DD-066)", () => {
    const costly = { labelRetryWork: 20 };
    assert.deepStrictEqual(run(() => ({ penalty: 1 }), costly).rounds, ["first", "room 1"]);
    assert.strictEqual(run(() => ({ conflicts: 1 }), costly).rounds.length, 7);
    assert.deepStrictEqual(run((round) => (round === "room 2" ? { penalty: 1 } : { conflicts: 1 }), costly).rounds, ["first", "room 1", "room 2"]);
  });

  it("keeps the evened lines only where the drawing stays as large as it was", () => {
    assert.strictEqual(run(() => ({ evened: { width: 101 } })).result.evened, undefined);
    assert.strictEqual(run(() => ({ evened: { offsetX: -1 } })).result.evened, undefined);
  });

  it("draws the boxes alone where there is no step, and asks nothing of the routing", () => {
    const { rounds, result, effort } = run(() => ({}), { content: { nodes: [] } });
    assert.deepStrictEqual([rounds, result.round, effort], [[], "first", { passes: 0, work: 0 }]);
  });
});

describe("the limit of work (DD-143, DD-073)", () => {
  it("gives each round what the ones before it left, and keeps the best drawing when it is used up", () => {
    const { rounds, limits, result, effort } = run((round) => ({ conflicts: round === "room 1" ? 1 : 2 }), { maxWork: 35 });
    assert.deepStrictEqual(rounds, ["first", "room 1", "room 2", "room 3"]);
    assert.deepStrictEqual(limits, [35, 25, 15, 5]);
    assert.strictEqual(result.round, "room 1");
    // The round that was cut short took all that was left, and is no pass
    assert.deepStrictEqual(effort, { passes: 3, work: 35 });
  });

  it("is an error that names the limit as given when it does not give one drawing", () => {
    assert.throws(() => run(() => ({}), { maxWork: 5 }), (e) => e.message === workLimitError(5).message);
  });

  it("ends the tries for a width too, with the narrowest drawing so far", () => {
    const widths = { first: 100, "narrow 1": 90, "narrow 0.8": 80 };
    const { rounds, result } = run((round) => ({ width: widths[round] ?? 10 }), { settings: { maxWidth: 50 }, maxWork: 35 });
    assert.deepStrictEqual(rounds, ["first", "narrow 1", "narrow 0.8", "narrow 0.65"]);
    assert.strictEqual(result.round, "narrow 0.8");
  });
});

describe("the fits to a width (DD-143, DD-035)", () => {
  const fitted = (rounds) => run(rounds, { settings: { maxWidth: 50 } });

  it("wraps narrower step by step until the drawing fits", () => {
    const widths = { first: 100, "narrow 1": 80, "narrow 0.8": 60, "narrow 0.65": 50 };
    const { rounds, result } = fitted((round) => ({ width: widths[round] }));
    assert.deepStrictEqual(rounds, ["first", "narrow 1", "narrow 0.8", "narrow 0.65"]);
    assert.strictEqual(result.round, "narrow 0.65");
    assert.deepStrictEqual(fitted(() => ({ width: 50 })).rounds, ["first"]);
  });

  it("keeps the narrowest when none fits, and passes over a share that places everything as before", () => {
    const widths = { first: 100, "narrow 1": 70, "narrow 0.65": 80, "narrow 0.5": 70 };
    const { rounds, result } = fitted((round) => ({ width: widths[round], ground: /^narrow (1|0\.8)/.test(round) ? "one ground" : undefined }));
    assert.deepStrictEqual(rounds, ["first", "narrow 1", "narrow 0.65", "narrow 0.5"]);
    assert.strictEqual(result.round, "narrow 1");
  });

  it("takes no narrower drawing with more conflicts than the first has", () => {
    const { rounds, result } = fitted((round) => (round === "first" ? { width: 100 } : round.startsWith("narrow 0.5") ? { width: 45 } : { width: 40, conflicts: 1 }));
    assert.strictEqual(result.round, "narrow 0.5");
    // More room is tried for each of the narrower ones
    assert.strictEqual(rounds.filter((round) => round.startsWith("narrow 0.8")).length, 7);
  });
});

describe("overview mode's two drawings (DD-143, DD-126)", () => {
  const overview = (own, document, more = {}) => run((round, name) => (name === "own" ? own : document), { mode: "overview", settings: { name: "own", ...more.settings }, rival: { name: "document", ...more.settings }, ...more.task });

  it("draws the smaller as placed first, and the other only where it could be smaller", () => {
    assert.deepStrictEqual(overview({ least: 9000 }, { least: 10000 }).rounds, ["own: first"]);
    const both = overview({ least: 5000 }, { least: 6000, width: 90 });
    assert.deepStrictEqual(both.rounds, ["own: first", "document: first"]);
    assert.strictEqual(both.result.name, "document");
    assert.deepStrictEqual(both.effort, { passes: 2, work: 20 });
    assert.deepStrictEqual(overview({ least: 6000 }, { least: 5000 }).rounds, ["document: first", "own: first"]);
  });

  it("keeps its own of two as large as each other, and one that fits before one that does not", () => {
    assert.strictEqual(overview({ least: 6000 }, { least: 5000 }).result.name, "own");
    const wide = overview({ width: 50 }, { width: 60, height: 10 }, { settings: { maxWidth: 55 } });
    assert.strictEqual(wide.result.name, "own");
  });

  it("keeps the drawing that is there when the work is used up", () => {
    const { rounds, result } = overview({ least: 5000 }, { least: 6000, width: 90 }, { task: { maxWork: 15 } });
    assert.deepStrictEqual([rounds, result.name], [["own: first", "document: first"], "own"]);
  });

  it("compares them with their titles", () => {
    // 100 x 120 with the title: the bound of the other, 11,000, lies below that alone
    assert.deepStrictEqual(overview({ least: 5000 }, { least: 11000 }).rounds, ["own: first"]);
    assert.deepStrictEqual(overview({ least: 5000 }, { least: 11000 }, { task: { content: { title: "T" } } }).rounds, ["own: first", "document: first"]);
  });
});

describe("how far a round is measured (DD-143)", () => {
  const rounds = (round) => ({ penalty: 1, corners: round === "room 2" ? 3 : 4 });

  it("is by the sums that need no look at the lines, where no order reads another", () => {
    assert.deepStrictEqual(run(rounds).measured, Array(6).fill("plain"));
    assert.deepStrictEqual(run(rounds, { content: { nodes: [] } }).measured, ["plain"]);
    assert.strictEqual(run(rounds).result.round, "first");
  });

  it("is in full, and the round is chosen by it, where one order reads a sum of the lines", () => {
    const { measured, result } = run(rounds, { orders: { ...ORDERS, room: ["reportedFaults", "corners"] } });
    assert.deepStrictEqual(measured, Array(6).fill("in full"));
    assert.strictEqual(result.round, "room 2");
    // Any of the orders: asked once, for all rounds
    assert.deepStrictEqual(run(rounds, { orders: { ...ORDERS, small: ["area", "corners"] } }).measured, Array(6).fill("in full"));
  });

  it("is refused, before any round, where an order reads a sum of the lines and no full evaluation is handed in (DD-147)", () => {
    const { parts: all, log } = standIns(rounds);
    const parts = { ...all, evaluate: undefined };
    const task = { content: { nodes: [{ id: "a" }], edges: [] }, mode: "document", settings: {}, maxWork: Infinity };
    assert.throws(() => integrate(task, parts, { ...ORDERS, room: ["reportedFaults", "corners"] }), {
      name: "RangeError",
      message: "The order 'room' reads 'corners', which is none of the plain sums (width, height, area, conflicts, labelPenalty, reportedFaults): it needs a full evaluation, handed in as 'evaluate' with the parts",
    });
    assert.deepStrictEqual(log.rounds, []);
    // The orders of the tool need none
    assert.strictEqual(integrate(task, parts).result.round, "first");
    // With the evaluation of the tests and the parts of the tool, the choice by a measure of the lines works
    const content = parse("A = a\nB = b\nA: r --> B: s");
    const orders = { ...ORDERS, small: ["area", "corners"] };
    assert.throws(() => integrate({ ...task, content }, PARTS, orders), RangeError);
    assert.strictEqual(integrate({ ...task, content }, { ...PARTS, evaluate }, orders).result.nodes.length, 2);
  });
});

describe("the tool's own orders (DD-143)", () => {
  const examples = new URL("../examples/", import.meta.url);
  const samples = readdirSync(examples, { recursive: true })
    .map((name) => name.replaceAll("\\", "/"))
    .filter((name) => name.endsWith(".swim") && !name.startsWith("large/") && !name.startsWith("stress/"))
    .map((name) => [name, readFileSync(new URL(name, examples), "utf8")]);

  /** The text of the decision, whose first round reports a conflict that its lines do not show */
  const UNSEEN = readFileSync(new URL("../docs/decisions/DD-143-the-integrating-part.md", import.meta.url), "utf8").replaceAll("\r\n", "\n").split("```\n")[1];

  /** Runs the tool's parts and notes every round, and the round whose lines are evened in the end */
  function watched(text, settings = {}) {
    const rounds = [];
    let chosen;
    const parts = {
      ...PARTS,
      route: (request) => {
        const lines = route(request);
        rounds.push({ lines, conflicts: lines.conflicts });
        return lines;
      },
      label: (...given) => {
        const labels = label(...given);
        rounds[rounds.length - 1].penalty = labels.penalty;
        return labels;
      },
      // The layout asks for the sums alone; the whole is looked at here
      plainSums: (drawing, said) => {
        rounds[rounds.length - 1].measures = evaluate(drawing, said);
        return plainSums(drawing, said);
      },
      even: (request, lines, ...rest) => {
        chosen = rounds.findIndex((round) => round.lines === lines);
        return even(request, lines, ...rest);
      },
    };
    const { result, effort } = integrate({ content: { ...parse(text) }, mode: "document", settings, maxWork: Infinity }, parts);
    return { rounds, chosen, result, effort };
  }

  it("give the drawing of every sample, the round with the least of 100 for a conflict and the label penalty", () => {
    let tried = 0;
    const crowded = [["DD-143", UNSEEN], ...[19, 61, 419].map((seed) => [`seed ${seed}`, richDiagram(seed).source])];
    for (const [name, text] of [...samples, ...crowded]) {
      const { rounds, chosen, result, effort } = watched(text);
      const scores = rounds.map(({ conflicts, penalty }) => conflicts * 100 + penalty);
      if (chosen !== undefined) assert.strictEqual(chosen, scores.indexOf(Math.min(...scores)), `${name}: ${scores}`);
      const usual = layoutWithEffort(parse(text), { mode: "document" });
      assert.deepStrictEqual([result, effort], [usual.result, usual.effort], name);
      if (rounds.length > 1) tried++;
    }
    assert.ok(tried >= 3, `${tried} diagrams with more than one round`);
  });

  it("read reports where the drawing shows no fault: the measures of what is seen would choose otherwise", () => {
    const { rounds, chosen } = watched(UNSEEN);
    assert.deepStrictEqual(rounds.map((round) => round.conflicts), [1, 1, 0]);
    assert.strictEqual(chosen, 2);
    const seen = ["overlaps", "labelsOnStep", "labelsOnLine"];
    assert.deepStrictEqual(rounds.map(({ measures }) => seen.map((key) => measures.whole[key])), [[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    assert.strictEqual(better(rounds[2].measures, rounds[0].measures, seen).verdict, "same");
    assert.strictEqual(better(rounds[2].measures, rounds[0].measures, ORDERS.room).verdict, "better");
  });
});
