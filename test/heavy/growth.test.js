/**
 * A diagram whose arrows need many lines beside each other gets that room and
 * no other (DD-154): room between the rows too makes the fan below taller, and
 * every search in it longer, from round to round. And a diagram of more steps
 * than a call takes arguments gets its places. The small cases are in
 * test/layoutfaults.test.js.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse } from "../../dist/index.js";
import { layoutWithEffort } from "../../dist/layout.js";
import { place } from "../../dist/placement.js";
import { checkLayout } from "../invariants.js";

/** One step that sends to many, each with a step after it: the arrows to those pass all others on their way */
const fan = (branches) =>
  parse(["D = Dispatch", "T = Teams", ...Array.from({ length: branches }, (_, i) => `D: Hand out --> T: Take ${i} --> T: Report ${i}`)].join("\n"));

describe("a fan of many branches (DD-154)", () => {
  it("of fifty branches stays as high as its rows, and takes less than half the work", () => {
    // With room in both directions in every round: 784 x 24,450 px, 41 million steps, 25 conflicts left
    const content = fan(50);
    const { result, effort } = layoutWithEffort(content);
    assert.strictEqual(result.height, place(content, {}).height);
    assert.ok(result.height < 12_000 && result.width < 1_400, `${result.width} x ${result.height}`);
    assert.ok(effort.work < 20_000_000, `${effort.work} steps in ${effort.passes} passes`);
    assert.deepStrictEqual(checkLayout(result, {}, content), []);
  });
});

describe("a chain of more steps than a call takes arguments (DD-108)", () => {
  it("is placed, its rows even or not", () => {
    const nodes = Array.from({ length: 200_000 }, (_, i) => ({ id: `P:s${i}`, lane: "P", label: `s${i}`, type: "normal" }));
    const edges = nodes.slice(1).map((n, i) => ({ from: nodes[i].id, to: n.id, label: null }));
    const content = { lanes: [{ alias: "P", displayName: "Press" }], nodes, edges };
    assert.strictEqual(place(content, {}).rows.length, nodes.length);
    assert.strictEqual(place(content, { evenRows: true }).rows.length, nodes.length);
  });
});
