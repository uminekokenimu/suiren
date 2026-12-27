/**
 * Room for the label of a straight arrow (DD-063, DD-146) at a step with a
 * record beside it, on an arrow with a head at both ends, and beside a grid.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { layoutWithEffort } from "../dist/layout.js";
import { parse } from "../dist/parser.js";
import { place } from "../dist/placement.js";
import { evaluate } from "./evaluation.js";
import { richDiagram } from "./generators.js";
import { checkLayout } from "./invariants.js";

/** The least of an arrow's line that stays in sight beside its label (DD-146) */
const BARE = 20;
/** What a head takes of its line */
const HEAD = 10;

/** A drawing with its measures, made in one pass: room is made at once, not by trying again */
function drawn(source, options = {}) {
  const { result, effort } = layoutWithEffort(parse(source), options);
  assert.strictEqual(effort.passes, 1, source);
  assert.deepStrictEqual(checkLayout(result), [], source);
  return { result, ...evaluate(result) };
}

/** The measures of the arrow between two steps, with the arrow itself */
function arrowOf({ result, arrows }, from, to) {
  const index = result.edges.findIndex((e) => e.source === from && e.target === to);
  return { ...arrows.find((a) => a.arrow === index), edge: result.edges[index] };
}

/** Free length between two steps along the straight line that joins them */
function gapOf({ result }, from, to) {
  const [a, b] = [from, to].map((id) => result.nodes.find((n) => n.id === id));
  const [dx, dy] = [Math.abs(a.x - b.x) - (a.width + b.width) / 2, Math.abs(a.y - b.y) - (a.height + b.height) / 2];
  return Math.max(dx, dy);
}

/** The label's length along its line: a line is as wide as the label, or as high */
function extentOf({ edge }) {
  return edge.from.y === edge.to.y ? edge.labelBox.width : edge.labelBox.height;
}

const BOTH = ["vertical", "horizontal"];

describe("room for a label at a step with a record beside it (DD-063, DD-074)", () => {
  it("shows the line of the sample that hid it", () => {
    const sample = drawn(readFileSync(new URL("../examples/stress/step-text-horizontal.swim", import.meta.url), "utf8"));
    const arrow = arrowOf(sample, "O:Complete?", "O:Register");
    assert.deepStrictEqual([arrow.edge.label, arrow.corners, arrow.textBare >= BARE, sample.whole.textsHideLine], ["yes", 0, true, 0], `${arrow.textBare}`);
  });

  it("is made along the lane, into the step and out of it", () => {
    const record = "A: Register --- A: [(Ledger)]";
    for (const orientation of BOTH) {
      for (const label of ["yes", "差戻し", "a label that is rather long"]) {
        for (const [source, from, to] of [
          [`A = a\nA: Ask --${label}--> A: Register --> A: End\n${record}`, "A:Ask", "A:Register"],
          [`A = a\nA: Ask --> A: Register --${label}--> A: End\n${record}`, "A:Register", "A:End"],
        ]) {
          const made = drawn(source, { orientation });
          const arrow = arrowOf(made, from, to);
          const name = `${orientation} ${label} ${from}`;
          assert.deepStrictEqual([arrow.corners, arrow.textBare >= BARE, made.whole.textsHideLine], [0, true, 0], `${name}: ${arrow.textBare}`);
          // As much as the label needs and no more: where the gap had to grow, it is the label, the bare line and the head
          const plain = gapOf(drawn(source.replace(`--${label}-->`, "-->"), { orientation }), from, to);
          const needed = extentOf(arrow) + BARE + HEAD;
          assert.strictEqual(gapOf(made, from, to), Math.max(plain, needed), name);
        }
      }
    }
  });

  it("is made across to another lane when the record stands on the other side", () => {
    const label = "a longer label";
    for (const [source, from, to] of [
      [`A = a\nB = b\nA: Register --${label}--> B: Check\nA: Register --- A: [(Ledger)]`, "A:Register", "B:Check"],
      [`A = a\nB = b\nA: Ask --${label}--> B: Register\nB: Register --- B: [(Ledger)]`, "A:Ask", "B:Register"],
      [`A = a\nB = b\nB: Register --${label}--> A: Check\nB: Register --- B: [(Ledger)]`, "B:Register", "A:Check"],
    ]) {
      const made = drawn(source);
      const arrow = arrowOf(made, from, to);
      assert.deepStrictEqual([arrow.corners, arrow.textBare >= BARE, made.whole.textsHideLine], [0, true, 0], `${from}: ${arrow.textBare}`);
      assert.strictEqual(gapOf(made, from, to), extentOf(arrow) + BARE + HEAD, from);
    }
  });

  it("is not made where the record stands in the way of the line", () => {
    // Arrows to both sides: the record stands on the right, and the arrow to the right goes around it
    const source = (label) => `A = a\nB = b\nC = c\nA: Ask --> B: Register --${label}--> C: Check\nB: Register --- B: [(Ledger)]`;
    const widths = (label) => drawn(source(label)).result.lanes.map((l) => l.width);
    assert.deepStrictEqual(widths("a label that is rather long for a gap"), widths("x"));
  });
});

describe("room for the label of an arrow with a head at both ends (DD-146)", () => {
  it("leaves as much line in sight as beside one head", () => {
    for (const orientation of BOTH) {
      for (const label of ["yes", "差戻し", "a longer label"]) {
        for (const second of ["A: Register", "B: Register"]) {
          for (const [both, one] of [["<--", "--"], ["<==", "=="], ["<..", ".."]]) {
            const source = (tail) => `A = a\nB = b\nA: Ask ${tail}${label}${one}> ${second}`;
            const [from, to] = ["A:Ask", second.replace(": ", ":")];
            const made = drawn(source(both), { orientation });
            const arrow = arrowOf(made, from, to);
            const name = `${orientation} ${source(both).split("\n")[2]}`;
            assert.deepStrictEqual([arrow.edge.heads, arrow.corners, arrow.textBare >= BARE, made.whole.textsHideLine], ["both", 0, true, 0], `${name}: ${arrow.textBare}`);
            // One head more than the same arrow with one head, where that one had to make room too
            const single = drawn(source(one), { orientation });
            const plain = gapOf(drawn(source(one).replace(`${one}${label}${one}>`, `${one}>`), { orientation }), from, to);
            const needed = extentOf(arrow) + BARE + 2 * HEAD;
            assert.strictEqual(gapOf(made, from, to), Math.max(plain, needed), name);
            assert.strictEqual(gapOf(single, from, to), Math.max(plain, needed - HEAD), name);
          }
        }
      }
    }
  });

  it("shows the lines of seeded diagrams that hid them", () => {
    // Seeds whose only hidden lines were straight arrows with two heads
    for (const [seed, orientation] of [[9, "vertical"], [132, "vertical"], [151, "vertical"], [207, "vertical"], [234, "vertical"], [35, "horizontal"], [68, "horizontal"], [90, "horizontal"]]) {
      const { whole } = evaluate(layoutWithEffort(parse(richDiagram(seed).source), { orientation }).result);
      assert.strictEqual(whole.textsHideLine, 0, `seed ${seed} ${orientation}`);
    }
  });
});

describe("a label beside a grid of equal steps (DD-033, DD-063)", () => {
  it("has its room: a step with a label on an arrow stands outside the grid", () => {
    const parts = [1, 2, 3, 4, 5].map((k) => `A: Start --> B: Part ${k} --> B: End`).join("\n");
    for (const orientation of BOTH) {
      for (const labeled of ["A: Start --yes--> B: Part 6 --no--> B: End", "A: Start --> B: Part 6 <--a longer label--> B: Extra"]) {
        const source = `A = a\nB = b\n${parts}\n${labeled}`;
        const grid = (place(parse(source), { orientation }).blocks ?? []).filter((b) => b.comb).flatMap((b) => b.slots.map((s) => s.step));
        assert.deepStrictEqual(grid, [1, 2, 3, 4, 5].map((k) => `B:Part ${k}`), source);
        const { whole } = evaluate(layoutWithEffort(parse(source), { orientation }).result);
        assert.strictEqual(whole.textsHideLine, 0, `${orientation} ${labeled}`);
      }
    }
  });
});

describe("the room for a label is what a drawing pays for it (DD-146)", () => {
  it("is not paid again with more room everywhere when another line crosses it", () => {
    // Seeded drawing 165 is 1536 x 1558 px without the room for both heads of its long label. A line crosses that
    // room: with one line the label found no clear place on it, and a round with more room made it 1716 x 1918
    const { result, effort } = layoutWithEffort(parse(richDiagram(165).source));
    assert.ok(result.width * result.height <= 1.02 * 1536 * 1558, `${result.width}x${result.height}`);
    assert.strictEqual(effort.passes, 1, "no round with more room");
  });

  it("is given to every row where the rows are even: one arrow with two heads makes each row 10 px higher", () => {
    // Seeded drawing 234 has screen mode's even rows, 6 of them below a first one: 60 px for the second head of one arrow
    const source = richDiagram(234).source;
    const oneHead = source.replace("<..はい..>", "..はい..>");
    assert.notStrictEqual(oneHead, source);
    const [withTwo, withOne] = [source, oneHead].map((text) => layoutWithEffort(parse(text)).result);
    assert.deepStrictEqual([withTwo.width, withTwo.height - withOne.height], [withOne.width, 6 * 10]);
  });
});
