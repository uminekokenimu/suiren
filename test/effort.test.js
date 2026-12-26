/**
 * The cost of a drawing (DD-066): how many passes of the router it takes
 * and how many steps of its search, counted so that the numbers are the
 * same on every machine. Budgets over the samples and seeded diagrams may
 * only go down; raise one on purpose, with the reason in the commit.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { layout, layoutWithEffort } from "../dist/layout.js";
import { parse } from "../dist/parser.js";
import { checkLayout } from "./invariants.js";
import { richDiagram } from "./generators.js";

/** Labels that lie across another arrow's line */
function labelsOverLines(result) {
  const hits = (p, q, r) => Math.min(p.x, q.x) < r.x + r.width && Math.max(p.x, q.x) > r.x && Math.min(p.y, q.y) < r.y + r.height && Math.max(p.y, q.y) > r.y;
  return result.edges.filter(
    (e, i) => e.labelBox && result.edges.some((o, k) => k !== i && [o.from, ...o.waypoints, o.to].some((p, j, points) => j > 0 && hits(points[j - 1], p, e.labelBox)))
  ).length;
}

describe("the effort of a layout (DD-066)", () => {
  it("counts passes and work, the same every time, and draws what layout() draws", () => {
    const parsed = parse(richDiagram(7).source);
    const first = layoutWithEffort(parsed);
    const second = layoutWithEffort(parsed);
    assert.ok(first.effort.passes >= 1 && first.effort.work > 0);
    assert.deepStrictEqual(first.effort, second.effort);
    assert.deepStrictEqual(first.result, layout(parsed));
  });

  it("tries more room for a label only while the drawing has cost little", () => {
    // richDiagram(419): one label lies across a line; one pass with more room frees it
    const parsed = parse(richDiagram(419).source);
    const usual = layoutWithEffort(parsed);
    assert.strictEqual(usual.effort.passes, 2);
    assert.strictEqual(labelsOverLines(usual.result), 0);
    // With no work to spare the first pass stands, label and all
    const spent = layoutWithEffort(parsed, {}, 0);
    assert.strictEqual(spent.effort.passes, 1);
    assert.strictEqual(labelsOverLines(spent.result), 1);
    assert.deepStrictEqual(checkLayout(spent.result), []);
    assert.ok(spent.effort.work < usual.effort.work);
  });

  it("always tries more room while arrows share a stretch", () => {
    // richDiagram(19): two passes with conflicts, the third clean. Its first line names
    // the overview mode, which routes document mode's layout too (DD-126): its own alone here
    const parsed = parse(richDiagram(19).source);
    for (const labelRetryWork of [undefined, 0]) {
      const { result, effort } = layoutWithEffort(parsed, { mode: "document", packedGroups: "side", wrapWidth: 120 }, labelRetryWork);
      assert.strictEqual(effort.passes, 3);
      assert.deepStrictEqual(checkLayout(result), []);
    }
  });

  it("skips a width fit that would draw the same text again", () => {
    // Too wide for 300 px, and no name has anything to wrap: the first pass
    // and the one with tight lanes, not three more with narrower wrapping
    const short = parse("A = One\nB = Two\nC = Three\nD = Four\nE = Five\nF = Six\nA: a --> B: b --> C: c --> D: d --> E: e --> F: f");
    const fitted = layoutWithEffort(short, { maxWidth: 300 });
    assert.strictEqual(fitted.effort.passes, 2);
    assert.ok(fitted.result.width < layout(short).width);
    // Names that wrap narrower at every step take every step
    const long = parse("A = One\nB = Two\nC = Three\nA: Receive the order from the customer --> B: Check the stock of every item --> C: Prepare the shipment and the papers");
    assert.strictEqual(layoutWithEffort(long, { maxWidth: 300 }).effort.passes, 5);
    // A drawing that fits takes one pass
    assert.strictEqual(layoutWithEffort(short, { maxWidth: 2000 }).effort.passes, 1);
  });

  it("keeps the samples within their budget", () => {
    // Passes beyond the first of each sample (width fits and retries), and steps in all
    // (four samples came with DD-074: 55,000 steps; with phases, DD-075, two of them take a
    // second pass for a label between two decisions: 60,000 steps, and 25,000 less for the third)
    // 513,991 steps: the slide of the finished lines (DD-136) searches nothing
    const BUDGET = { morePasses: 9, work: 520_000 };
    const root = new URL("../examples/", import.meta.url);
    const total = { morePasses: 0, work: 0 };
    const heaviest = [];
    for (const dir of ["business", "service", "horizontal", "manufacturing", "technical", "stress", "screen", "ai"]) {
      for (const f of readdirSync(new URL(dir, root)).filter((f) => f.endsWith(".swim"))) {
        const { effort } = layoutWithEffort(parse(readFileSync(new URL(`${dir}/${f}`, root), "utf8")));
        total.morePasses += effort.passes - 1;
        total.work += effort.work;
        heaviest.push([effort.work, `${dir}/${f}: ${effort.passes} passes, ${effort.work} steps`]);
      }
    }
    const top = heaviest.sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, text]) => text).join("; ");
    assert.ok(total.morePasses <= BUDGET.morePasses, `${total.morePasses} passes beyond the first > ${BUDGET.morePasses} (${top})`);
    assert.ok(total.work <= BUDGET.work, `${total.work} steps > ${BUDGET.work} (${top})`);
  });

  it("keeps seeded random diagrams within their budget", () => {
    // 497,402 steps before DD-095; its second searches, and a routing done again
    // without them where it ends with conflicts, 537,989.
    // Three passes and 52,000 steps more for seed 19, whose overview mode routes two layouts (DD-126).
    // 590,363 steps (DD-136)
    const BUDGET = { passes: 28, work: 600_000 };
    const total = { passes: 0, work: 0 };
    for (let seed = 1; seed <= 20; seed++) {
      const { effort } = layoutWithEffort(parse(richDiagram(seed).source));
      total.passes += effort.passes;
      total.work += effort.work;
    }
    assert.ok(total.passes <= BUDGET.passes, `${total.passes} passes > ${BUDGET.passes}`);
    assert.ok(total.work <= BUDGET.work, `${total.work} steps > ${BUDGET.work}`);
  });
});
