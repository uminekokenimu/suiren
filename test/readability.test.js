/**
 * Readability budgets (DD-048, DD-074): measures from tools/readability.mjs
 * over all samples may only go down. Lower a budget when a change improves
 * it; a new sample brings its own counts.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { parse, layout, unitedDiagram } from "../dist/index.js";
import { readability } from "../tools/readability.mjs";

/**
 * Totals over every sample except examples/large/. Before DD-074 the
 * samples of that time had 18 arrows that bent where a straight line was
 * free, 34 crossings of arrows that share a step, and 2 close runs in
 * opposite directions (now 5: what ran on a row's line beside a straight
 * arrow runs in the corridor beside others). The two bent arrows left
 * are of packed parts, whose ports are fixed. With phases (DD-075) three
 * samples changed: eight labels fewer stand beside their lines, and the
 * approval through many ranks has four crossings of arrows of one step
 * where it had none (each approver sends a return up and a rejection down;
 * the rejections join the line of the first of them, which lies above the
 * later approvers, and their returns then cross their own siblings).
 * With notes on steps (DD-078) the move's counters grew taller, and one
 * return of the child allowance now crosses an arrow of its own step (it
 * had none), and one more arrow climbs against the flow (four where it
 * had three); each of its notes alone does the same, so the cause is the
 * size of the steps. The sample pair of a difference (DD-090) brought one
 * climb of its own: the removed "yes" of the first approval leaves its
 * decision's top tip for the step it no longer reaches. Lines that step
 * aside and pairs of arrows that cross twice are counted since TODO 1:
 * none of the first, and 33 pairs, 30 of them among the parts of the
 * drive unit. With DD-095 the trunk of a kit passes no longer over the
 * stub of the way into a part of the next column, so the arrows into the
 * parts cross no trunk there: 3 pairs, and one crossing at a head where
 * there were 9, all of them at the drive unit.
 */
const BUDGET = { hiddenHeads: 0, crowdedHeads: 0, besideLabels: 16, twinLabels: 10, farLabels: 1, opposite: 5, unmarkedJoins: 0, bentStraights: 2, kinCrossings: 16, headCrossings: 1, climbs: 132, stepsAside: 0, doubleCrossings: 3 };

describe("readability budgets (DD-048)", () => {
  it("keeps every measure within its budget", () => {
    const root = new URL("../examples/", import.meta.url);
    const totals = Object.fromEntries(Object.keys(BUDGET).map((k) => [k, 0]));
    const worst = {};
    for (const dir of ["business", "service", "horizontal", "manufacturing", "technical", "stress", "screen", "ai"]) {
      for (const f of readdirSync(new URL(dir, root)).filter((f) => f.endsWith(".swim"))) {
        const counts = readability(layout(parse(readFileSync(new URL(`${dir}/${f}`, root), "utf8"))));
        for (const k of Object.keys(BUDGET)) {
          totals[k] += counts[k];
          if (counts[k] > 0) (worst[k] ??= []).push(`${dir}/${f}: ${counts[k]}`);
        }
      }
    }
    // The pairs of versions (DD-090): the layout of their united diagram, which is what is drawn
    for (const f of readdirSync(new URL("diff", root)).filter((f) => f.endsWith(".new.swim"))) {
      const read = (name) => readFileSync(new URL(`diff/${name}`, root), "utf8");
      const counts = readability(layout(unitedDiagram(read(f.replace(".new.swim", ".old.swim")), read(f))));
      for (const k of Object.keys(BUDGET)) {
        totals[k] += counts[k];
        if (counts[k] > 0) (worst[k] ??= []).push(`diff/${f}: ${counts[k]}`);
      }
    }
    for (const [k, limit] of Object.entries(BUDGET)) {
      assert.ok(totals[k] <= limit, `${k}: ${totals[k]} > ${limit} (${(worst[k] ?? []).join(", ")})`);
    }
  });

  /** A laid-out diagram of boxes at the given places and arrows along the given points */
  const diagram = (boxes, arrows) => ({
    nodes: Object.entries(boxes).map(([id, [x, y, type = "normal"]]) => ({ id, type, x, y, width: 100, height: 40, label: id, lane: "A" })),
    edges: arrows.map(([source, target, points, more = {}]) => ({ source, target, label: null, labelBox: null, loop: false, from: points[0], to: points.at(-1), waypoints: points.slice(1, -1), ...more })),
    lanes: [],
  });
  const P = (x, y) => ({ x, y });

  it("counts an arrow that bends although a straight line is free, on a row or down a line (DD-074)", () => {
    const boxes = { a: [100, 100], b: [400, 100], c: [100, 300] };
    const hooked = [P(100, 120), P(100, 140), P(250, 140), P(250, 100), P(350, 100)];
    assert.strictEqual(readability(diagram(boxes, [["a", "b", hooked]])).bentStraights, 1);
    assert.strictEqual(readability(diagram(boxes, [["a", "b", [P(150, 100), P(350, 100)]]])).bentStraights, 0);
    assert.strictEqual(readability(diagram(boxes, [["a", "c", [P(150, 100), P(180, 100), P(180, 300), P(150, 300)]]])).bentStraights, 1);
    // A step between the two, a loop, and a bar excuse the bend
    assert.strictEqual(readability(diagram({ ...boxes, between: [250, 100] }, [["a", "b", hooked]])).bentStraights, 0);
    assert.strictEqual(readability(diagram(boxes, [["a", "b", hooked, { loop: true }]])).bentStraights, 0);
    assert.strictEqual(readability(diagram({ ...boxes, b: [400, 100, "parallel"] }, [["a", "b", hooked]])).bentStraights, 0);
  });

  it("counts crossings of arrows that share a step, and crossings at an arrowhead (DD-074)", () => {
    const boxes = { d: [300, 100], x: [100, 300], y: [500, 300], z: [700, 100] };
    // Two branches of d, one inside the other: no crossing
    const inner = [P(290, 120), P(290, 200), P(100, 200), P(100, 280)];
    const outer = [P(310, 120), P(310, 240), P(500, 240), P(500, 280)];
    assert.strictEqual(readability(diagram(boxes, [["d", "x", inner], ["d", "y", outer]])).kinCrossings, 0);
    // The same branches from each other's side cross below d; between strangers the same lines count nothing
    const crossed = [[P(310, 120), P(310, 200), P(100, 200), P(100, 280)], [P(290, 120), P(290, 240), P(500, 240), P(500, 280)]];
    assert.strictEqual(readability(diagram(boxes, [["d", "x", crossed[0]], ["d", "y", crossed[1]]])).kinCrossings, 1);
    assert.strictEqual(readability(diagram(boxes, [["d", "x", crossed[0]], ["z", "y", crossed[1]]])).kinCrossings, 0);
    // The way into a step and the way out of it are kin too
    assert.strictEqual(readability(diagram(boxes, [["z", "d", crossed[0]], ["d", "y", crossed[1]]])).kinCrossings, 1);
    // A line that passes 10 px before a head, and one that passes 40 px before it
    const into = ["d", "y", [P(350, 100), P(500, 100), P(500, 280)]];
    const near = ["z", "x", [P(700, 120), P(700, 270), P(100, 270), P(100, 280)]];
    const far = ["z", "x", [P(700, 120), P(700, 240), P(100, 240), P(100, 280)]];
    assert.strictEqual(readability(diagram(boxes, [into, near])).headCrossings, 1);
    assert.strictEqual(readability(diagram(boxes, [into, far])).headCrossings, 0);
    assert.strictEqual(readability(diagram(boxes, [[...into, { heads: "none" }], near])).headCrossings, 0);
  });

  it("counts arrows that go against the flow, and tells a label at a twin exit from one beside any line (DD-074)", () => {
    const boxes = { a: [100, 300], b: [400, 300], d: [300, 100, "decision"], x: [100, 500], y: [500, 500] };
    const over = [P(100, 280), P(100, 240), P(400, 240), P(400, 280)];
    assert.strictEqual(readability(diagram(boxes, [["a", "b", over]])).climbs, 1);
    assert.strictEqual(readability(diagram(boxes, [["a", "b", over, { loop: true }]])).climbs, 0);
    assert.strictEqual(readability({ ...diagram(boxes, [["a", "b", [P(150, 300), P(200, 300), P(200, 340), P(120, 340), P(120, 360)]]]), orientation: "horizontal" }).climbs, 1);
    // Two arrows leave d side by side; each label stands outside its own line
    const one = (labelBox) => ["d", "x", [P(292, 120), P(292, 400), P(100, 400), P(100, 480)], { label: "no", labelBox }];
    const two = ["d", "y", [P(308, 120), P(308, 440), P(500, 440), P(500, 480)], { label: "yes", labelBox: { x: 312, y: 130, width: 30, height: 16 } }];
    const outside = readability(diagram(boxes, [one({ x: 258, y: 130, width: 30, height: 16 }), two]));
    assert.deepStrictEqual([outside.twinLabels, outside.besideLabels], [2, 0]);
    // A label that stands 40 px away on the twin's side is beside its line like any other
    const between = readability(diagram(boxes, [one({ x: 340, y: 130, width: 30, height: 16 }), two]));
    assert.deepStrictEqual([between.twinLabels, between.besideLabels], [1, 1]);
    const alone = readability(diagram(boxes, [one({ x: 258, y: 130, width: 30, height: 16 })]));
    assert.deepStrictEqual([alone.twinLabels, alone.besideLabels], [0, 1]);
  });

  it("counts a line that steps aside and back, and two arrows that cross each other twice (TODO 1)", () => {
    const boxes = { a: [100, 100], b: [100, 500], c: [300, 100], d: [300, 500] };
    // Down x = 100, 12 px to the right for a while, and back onto x = 100
    const aside = [P(100, 120), P(100, 200), P(112, 200), P(112, 260), P(100, 260), P(100, 480)];
    assert.strictEqual(readability(diagram(boxes, [["a", "b", aside]])).stepsAside, 1);
    // 30 px is a track of its own, not a step aside; nor is going on 12 px further over (a jog)
    const wide = [P(100, 120), P(100, 200), P(130, 200), P(130, 260), P(100, 260), P(100, 480)];
    const jog = [P(100, 120), P(100, 200), P(112, 200), P(112, 260), P(124, 260), P(124, 480)];
    assert.strictEqual(readability(diagram(boxes, [["a", "b", wide], ["c", "d", jog]])).stepsAside, 0);
    // A hook between two steps side by side is no step aside: it leaves no track
    const hook = [P(150, 100), P(162, 100), P(162, 500), P(150, 500)];
    assert.strictEqual(readability(diagram(boxes, [["a", "b", hook]])).stepsAside, 0);
    // A line that turns back where it went over does not go on along its track
    const back = [P(100, 120), P(100, 200), P(112, 200), P(112, 260), P(100, 260), P(100, 140)];
    assert.strictEqual(readability(diagram(boxes, [["a", "b", back]])).stepsAside, 0);
    // Over and back across the line from a to d: twice; across once: not twice
    const over = ["a", "d", [P(100, 120), P(100, 300), P(300, 300), P(300, 480)]];
    const twice = ["c", "d", [P(300, 120), P(300, 200), P(200, 200), P(200, 400), P(350, 400), P(350, 480)]];
    const once = ["c", "b", [P(300, 120), P(300, 200), P(200, 200), P(200, 480)]];
    assert.strictEqual(readability(diagram(boxes, [over, twice])).doubleCrossings, 1);
    assert.strictEqual(readability(diagram(boxes, [over, once])).doubleCrossings, 0);
  });

  it("finds an arrowhead hidden inside a step", () => {
    const node = (id, type, x) => ({ id, type, x, y: 100, width: 120, height: 40, label: id, lane: "A" });
    const edge = (toX) => ({ source: "a", target: "b", label: null, labelBox: null, loop: false, from: { x: 60, y: 100 }, to: { x: toX, y: 100 }, waypoints: [] });
    const result = (toX) => ({ nodes: [node("a", "normal", 0), node("b", "end", 300)], edges: [edge(toX)], lanes: [] });
    assert.strictEqual(readability(result(240)).hiddenHeads, 0); // on the outline
    assert.strictEqual(readability(result(255)).hiddenHeads, 1); // 15 px inside the pill
  });
});
