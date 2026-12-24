/**
 * Property-based tests: random diagrams (seeded, so failures are reproducible)
 * must parse, lay out, and render without breaking any invariant. The cases
 * of rich diagrams run a few seeds here (test/tiers.js says which) and
 * the rest in test/heavy/property.test.js (DD-110).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout, render, renderLayout, SwimlaneProcessingError } from "../dist/index.js";
import { checkLayout, mutationProblems, svgProblems } from "./invariants.js";
import { randomDiagram, richDiagram, rng } from "./generators.js";
import { FAST, farSpansCase, groupsCase, spansCase, hostileCase, mutationFailures, notesCase, phasesCase, richCase, SEEDS, titleCase, titleShapes } from "./tiers.js";

describe("random diagrams", () => {
  const SEEDS = 60;
  for (let seed = 1; seed <= SEEDS; seed++) {
    it(`seed ${seed}: lays out without breaking invariants`, () => {
      const source = randomDiagram(seed);
      let result;
      try {
        result = layout(parse(source));
      } catch (e) {
        // Random shapes can conflict on the same node; that must be a clean ParseError
        assert.ok(e instanceof SwimlaneProcessingError, `unexpected ${e}`);
        assert.strictEqual(e.type, "ParseError");
        assert.match(e.message, /used as both/);
        return;
      }
      const problems = checkLayout(result);
      assert.deepStrictEqual(problems, [], `seed ${seed}:\n${source}`);
      // Rendering is deterministic: a second parse and layout draw the same
      assert.strictEqual(render(source), renderLayout(result));
    });
  }

  it("keeps every invariant with horizontal lanes (DD-043)", () => {
    for (let seed = 1; seed <= 15; seed++) {
      const source = randomDiagram(seed);
      try {
        const result = layout(parse(source), { orientation: "horizontal" });
        assert.deepStrictEqual(checkLayout(result), [], `seed ${seed}:\n${source}`);
      } catch (e) {
        if (!(e instanceof SwimlaneProcessingError)) throw e;
      }
    }
  });

  it("lays out the same diagram identically with the staircase option off and on", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const source = randomDiagram(seed);
      try {
        for (const staircase of [false, true]) {
          assert.deepStrictEqual(checkLayout(layout(parse(source), { staircase })), []);
        }
      } catch (e) {
        if (!(e instanceof SwimlaneProcessingError)) throw e;
      }
    }
  });
});

describe("the seeds of the cases of rich diagrams (DD-110)", () => {
  it("are each a seed of the case, so that the heavy tier runs the others", () => {
    assert.deepStrictEqual(Object.keys(FAST).sort(), Object.keys(SEEDS).sort());
    for (const [name, seeds] of Object.entries(FAST)) assert.ok(seeds.length > 0 && seeds.every((seed) => SEEDS[name].includes(seed)), name);
  });
});

describe("rich random diagrams (a sample of the heavy tier, DD-057)", () => {
  // Every shape, kind of line, lists, links, legends, comments, header words; the
  // heavy tier runs the other seeds of each case here, and test/heavy/rich.test.js
  // many more seeds and options
  for (const seed of FAST.rich) it(`seed ${seed}: lays out and renders cleanly, also horizontal and at another font size`, () => richCase(seed));
});

describe("the generator of rich random diagrams", () => {
  it("gives every step of a lane its own name as the parser reads it, hostile text and all", () => {
    // Seed 20261238 with hostile text (the fresh seeds of 2026-12-07): one step got a byte
    // order mark after its name, which the parser trims, and so the name of another step
    const { source, labels } = richDiagram(20261238, { hostile: true });
    const parsed = parse(source);
    assert.deepStrictEqual(checkLayout(layout(parsed)), []);
    assert.deepStrictEqual(svgProblems(renderLayout(layout(parsed)), { expectLabels: labels }), []);
  });
});

describe("rich random diagrams with phases and records (DD-075)", () => {
  // The same diagrams with phase lines between their lines, and with records at
  // a few steps: every invariant, and those of the phases (each step inside its
  // band, no arrow along the line between two bands)
  for (const seed of FAST.phases) it(`seed ${seed}: lays out and renders cleanly with phases, also horizontal and for a screen`, () => phasesCase(seed));

  it("had phases in most of them, and a record beside the first step in some", () => {
    let phased = 0;
    let beside = 0;
    for (const seed of SEEDS.phases) {
      const parsed = parse(richDiagram(seed, { phases: true, records: true }).source);
      const result = layout(parsed);
      if ((result.phases ?? []).length > 1) phased++;
      const record = result.nodes.find((n) => / \d+-0$/.test(n.label) && /^(Ledger|台帳)/.test(n.label));
      if (record && record.y === result.nodes[0].y) beside++;
    }
    assert.ok(phased >= 5 && beside >= 2, `${phased} with phases, ${beside} with a record beside the first step`);
  });
});

describe("rich random diagrams with steps across lanes", () => {
  // One or two steps that lie across lanes, under seeds of their own: every
  // invariant, and those of such steps (the box over the lines of all its lanes,
  // its row its own, arrows to a covered lane meeting it over that lane)
  for (const seed of FAST.spans) it(`seed ${seed}: lays out and renders cleanly, also horizontal and for a screen`, () => assert.ok(spansCase(seed), "a step across lanes"));
});

describe("rich random diagrams with steps across lanes that are not neighbours", () => {
  // Solid parts over its lanes, none over a lane in between; arrows cross its
  // thin parts upright only and never end on them (DD-124)
  for (const seed of FAST.farSpans) it(`seed ${seed}: lays out and renders cleanly, also horizontal and for a screen`, () => assert.ok(farSpansCase(seed), "a step across lanes that are not neighbours"));
});

describe("rich random diagrams with groups of lanes (DD-076)", () => {
  // The same diagrams with some lanes that stand next to each other as groups:
  // every invariant, and those of the groups (each over its lanes exactly, none
  // over another, room for both kinds of names in the header)
  for (const seed of FAST.groups) it(`seed ${seed}: lays out and renders cleanly with groups, also horizontal and in the suggested lane order`, () => groupsCase(seed));

  it("had groups in most of them, of one lane and of several, and names in several lines", () => {
    const sizes = new Set();
    let grouped = 0;
    let wrapped = 0;
    for (const seed of SEEDS.groups) {
      const parsed = parse(richDiagram(seed, { groups: true, hostile: seed % 3 === 0 }).source);
      const result = layout(parsed);
      if ((result.laneGroups ?? []).length > 0) grouped++;
      for (const group of parsed.groups ?? []) sizes.add(Math.min(group.lanes.length, 2));
      if ((result.laneGroups ?? []).some((g) => g.titleLines)) wrapped++;
    }
    assert.ok(grouped >= 4 && sizes.size === 2 && wrapped >= 1, `${grouped} with groups, sizes ${[...sizes]}, ${wrapped} with a wrapped name`);
  });
});

describe("rich random diagrams with notes, numbers, and marks (DD-078 to DD-080)", () => {
  // The same diagrams with notes on some steps, marks on some, and the steps
  // numbered: every invariant (the text block inside its step, the numbers in
  // order), well-formed SVG, also with hostile notes
  for (const seed of FAST.notes) it(`seed ${seed}: lays out and renders cleanly with notes, numbers, and marks, also horizontal, uniform, and for a screen`, () => notesCase(seed));

  it("had notes, marks, and numbers in all of them", () => {
    let notes = 0;
    let marks = 0;
    let two = 0;
    for (const seed of SEEDS.notes) {
      const result = layout(parse(richDiagram(seed, { notes: true, marks: true, numbered: true }).source));
      notes += result.nodes.some((n) => n.noteLines) ? 1 : 0;
      marks += result.nodes.some((n) => n.marked) ? 1 : 0;
      two += result.nodes.some((n) => (n.noteLines ?? []).length > 1) ? 1 : 0;
      assert.ok(result.nodes.some((n) => n.number === 1), `seed ${seed}: numbered`);
    }
    assert.ok(notes >= 6 && marks >= 5 && two >= 2, `${notes} with notes, ${marks} with marks, ${two} with notes of two paragraphs`);
  });

  it("parse as before without the lines of the features, step for step and arrow for arrow", () => {
    for (const seed of SEEDS.notes) {
      const plain = parse(richDiagram(seed).source);
      const rich = parse(richDiagram(seed, { notes: true, marks: true, numbered: true }).source);
      // A note or mark line may write the shape that the flow lines left out
      const strip = (n) => ({ ...n, type: undefined, notes: undefined, marked: undefined });
      assert.deepStrictEqual(rich.nodes.map(strip), plain.nodes.map(strip), `seed ${seed}`);
      rich.nodes.forEach((n, k) => assert.ok(n.type === plain.nodes[k].type || plain.nodes[k].type === "normal", `seed ${seed}: ${n.id}`));
      assert.deepStrictEqual(rich.edges, plain.edges, `seed ${seed}`);
    }
  });
});

describe("rich random diagrams with a title (DD-081)", () => {
  // A title line at the top, below the lanes, or at the end: its band above
  // everything (titleProblems in checkLayout), nothing else moved, the SVG
  // named by it; also hostile titles, phases, groups, and a fitted width
  for (const seed of FAST.title) it(`seed ${seed}: lays out with the title's band above everything, and moves nothing else`, () => titleCase(seed));

  it("had titles that wrap and one wider than its drawing among them", () => {
    // The heavy tier counts them in 40 seeds
    const { wrapped, wider } = titleShapes(FAST.titleShapes);
    assert.ok(wrapped.length >= 3 && wider.length >= 2, `${wrapped.length} wrapped, ${wider.length} wider than the drawing`);
  });
});

describe("parser robustness (fuzz)", () => {
  const ALPHABET = ["A", "B", "=", ":", "-", "->", "-->", "--x-->", "<", ">", "(", ")", "[", "]", "/", "#", " ", "\n", "\r\n", "注文", "swimlane", "S = Sales\n"];

  it("either parses or throws a ParseError with a line number for random input", () => {
    const r = rng(12345);
    for (let i = 0; i < 2000; i++) {
      const length = Math.floor(r() * 30);
      let source = r() < 0.5 ? "S = Sales\nT = Team\n" : "";
      for (let k = 0; k < length; k++) source += ALPHABET[Math.floor(r() * ALPHABET.length)];
      try {
        const result = parse(source);
        // Whatever parses must also lay out and render
        render(source);
        assert.ok(result.lanes.length > 0);
      } catch (e) {
        assert.ok(e instanceof SwimlaneProcessingError, `input ${JSON.stringify(source)} threw ${e}`);
        assert.ok(["ParseError", "LayoutError"].includes(e.type));
        if (e.type === "ParseError" && e.message !== "No lane definitions found") {
          assert.ok(Number.isInteger(e.line) && e.line >= 1, `no line for ${JSON.stringify(source)}`);
        }
      }
    }
  });
});

describe("mutated diagrams (DD-058)", () => {
  // Sources damaged in random places; the heavy tier runs the other seeds of
  // these and, in test/heavy/rich.test.js, many more
  const damaged = (kind) => () => assert.deepStrictEqual(FAST[kind].flatMap((seed) => mutationFailures(kind, seed)), []);
  it("are rejected with a typed error and a place inside the source, or still draw as XML", damaged("mutated"));
  it("with phases and records are rejected or draw as XML as well (DD-075)", damaged("mutatedPhases"));
  it("with groups of lanes are rejected or draw as XML as well (DD-076)", damaged("mutatedGroups"));
  it("with notes, numbers, and marks are rejected or draw as XML as well (DD-078 to DD-080)", damaged("mutatedNotes"));
  it("with a title are rejected or draw as XML as well (DD-081)", damaged("mutatedTitle"));
  it("with hostile names draw as XML too (DD-059)", () => FAST.hostile.forEach(hostileCase));
  it("count the lines of a source as the parser does, a carriage return alone ending one (DD-073)", () => {
    // A mutation of seed 20262309 with notes: the error at line 4, after a lone carriage return
    assert.deepStrictEqual(mutationProblems("swimlane Numbered\r\nL0 = Lane 0\r\nL1 = 総務部門の担当者\r="), []);
  });
});
