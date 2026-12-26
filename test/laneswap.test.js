/**
 * Tests for laneswap.ts and the check's finding `lane-swap` (DD-132): the
 * one swap of two neighbouring lanes that leaves the fewest crossings.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { applyEdits, checkDiagram, checkFixes, layout, parse, suggestLaneSwap } from "../dist/index.js";
import { crossingCount } from "../dist/linemarks.js";
import { keepsSwapPromises } from "./tiers.js";

const FLOW = `C: (Order) --> S: Confirm --> W: Pick --> W: Pack --> W: Ship --> C: ((Receive))
S: Confirm --> C: Pay --> S: Book --> S: ((Close))
`;
const SOURCE = `C = Customer
W = Warehouse
S = Sales
${FLOW}`;
const SWAP = { lanes: ["W", "S"], order: ["C", "S", "W"], crossings: { before: 2, after: 0 }, lanesPassed: { before: 8, after: 6 } };
const swapOf = (source, options) => suggestLaneSwap(parse(source), options);
const found = (source, options = true) => checkDiagram(source, { laneSwap: options }).filter((f) => f.kind === "lane-swap");
const fixesOf = (source) => found(source).flatMap((f) => checkFixes(source, f));

describe("suggestLaneSwap (DD-132)", () => {
  it("names the two lanes, the order after the swap, and both pairs of numbers", () => {
    assert.deepStrictEqual(swapOf(SOURCE), SWAP);
    assert.strictEqual(swapOf(SOURCE.replace("W = Warehouse\nS = Sales", "S = Sales\nW = Warehouse")), null);
  });

  it("draws the trials with the options given: lanes as rows, and nothing for an order that is chosen anyway", () => {
    const rows = swapOf(SOURCE, { orientation: "horizontal" });
    assert.deepStrictEqual(rows, { ...SWAP, crossings: { before: 1, after: 0 } });
    assert.deepStrictEqual(swapOf(`swimlane horizontal\n${SOURCE}`), rows);
    assert.strictEqual(swapOf(SOURCE, { laneOrder: "auto" }), null);
    assert.throws(() => swapOf(SOURCE, { limits: { nodes: 2 } }), /the limit is 2/);
  });

  it("never moves the first lane, also where that would help", () => {
    // The group leaves only the swap of the first two lanes, which would leave fewer crossings
    const source = SOURCE.replace("C: (Order)", "group C, W = Together\nC: (Order)");
    const [now, freed] = [source, source.replace("C = Customer\nW = Warehouse", "W = Warehouse\nC = Customer")].map((s) => crossingCount(layout(parse(s)).edges));
    assert.ok(freed < now, `${freed} instead of ${now}`);
    assert.strictEqual(swapOf(source), null);
  });

  it("never pulls a step across neighbouring lanes apart, also where that would help", () => {
    // Swapping W and S would leave no crossing, and S between the two lanes of the handover
    const across = SOURCE.replace("W: Ship", "C+W: Handover");
    assert.strictEqual(crossingCount(layout(parse(across)).edges), 2);
    assert.strictEqual(swapOf(across), null);
    assert.deepStrictEqual(found(across), []);
    assert.deepStrictEqual(swapOf(SOURCE.replace("W: Ship", "W: Handover"))?.lanes, ["W", "S"]);
  });

  it("keeps the lanes of a group together", () => {
    const grouped = (line) => SOURCE.replace("C: (Order)", `${line}\nC: (Order)`);
    // The first two lanes are one group: no other lane comes between them
    assert.strictEqual(swapOf(grouped("group C, W = Together")), null);
    assert.deepStrictEqual(swapOf(grouped("group W, S = Our company")), SWAP);
    assert.deepStrictEqual(swapOf(grouped("group W = Alone")), SWAP);
  });

  it("says nothing where nothing crosses", () => {
    assert.strictEqual(swapOf("A = One\nB = Two\nC = Three\nA: (Go) --> B: Do --> C: ((End))"), null);
    assert.strictEqual(swapOf("A = One\nB = Two\nA: (Go) --> B: ((End))"), null);
  });

  it("counts the lanes passed from the nearest lane of a step across lanes", () => {
    const swap = swapOf(SOURCE.replace("C: ((Receive))", "C: ((Receive))\nW+S: Review --> C: Pay"));
    assert.deepStrictEqual(swap?.lanesPassed, { before: 9, after: 7 });
  });
});

describe("the crossings a reader counts (DD-132)", () => {
  const edge = (points, more = {}) => ({ source: "a", target: "b", label: null, labelBox: null, loop: false, from: points[0], to: points.at(-1), waypoints: points.slice(1, -1), ...more });
  const P = (x, y) => ({ x, y });
  const trunk = [edge([P(0, 50), P(200, 50)]), edge([P(0, 50), P(150, 50), P(150, 90)])];

  it("counts a trunk of several arrows once where a line crosses it, and an arrow drawn as stubs not at all", () => {
    assert.strictEqual(crossingCount([...trunk, edge([P(100, 0), P(100, 200)])]), 1);
    assert.strictEqual(crossingCount([...trunk, edge([P(100, 0), P(100, 200)]), edge([P(50, 0), P(50, 200)], { loop: true })]), 2);
    assert.strictEqual(crossingCount([...trunk, edge([P(100, 0), P(100, 200)], { connector: true })]), 0);
  });
});

describe("the check's note lane-swap (DD-132)", () => {
  it("is found only when asked for, at the line of the first of the two lanes", () => {
    assert.deepStrictEqual(checkDiagram(SOURCE), []);
    assert.deepStrictEqual(checkDiagram(SOURCE, { laneSwap: false }), []);
    const message = "Swapping the lanes 'Warehouse' and 'Sales' leaves 0 crossings of arrows instead of 2 (lanes passed by arrows: 8 before, 6 after)";
    const finding = { severity: "note", kind: "lane-swap", message, line: 2, column: 1, nodes: [] };
    assert.deepStrictEqual(checkDiagram(SOURCE, { laneSwap: true }), [finding]);
    assert.deepStrictEqual(checkDiagram(SOURCE, { laneSwap: { fontSize: null } }), [finding]);
    assert.match(found(SOURCE, { orientation: "horizontal" })[0].message, /instead of 1 /);
    assert.deepStrictEqual(found(SOURCE, { laneOrder: "auto" }), []);
  });

  it("has a fix that exchanges the two definitions, comments on their lines included", () => {
    const source = SOURCE.replace("W = Warehouse", "  W = Warehouse  # rented").replace("\nS = Sales", "\n\nS = Sales");
    const [fix, ...rest] = fixesOf(source);
    assert.deepStrictEqual([fix.title, fix.preferred, rest], ["Swap the lanes 'Warehouse' and 'Sales'", undefined, []]);
    assert.strictEqual(applyEdits(source, fix.edits), `C = Customer\n  S = Sales\n\nW = Warehouse  # rented\n${FLOW}`);
    const crlf = SOURCE.replaceAll("\n", "\r\n");
    assert.strictEqual(applyEdits(crlf, fixesOf(crlf)[0].edits), SOURCE.replace("W = Warehouse\nS = Sales", "S = Sales\nW = Warehouse").replaceAll("\n", "\r\n"));
  });

  it("has no fix where the text gives no clean place for it", () => {
    const without = {
      "a comment above the first of the two": SOURCE.replace("W =", "# Rented\nW ="),
      "a comment above the second": SOURCE.replace("S =", "# Open on weekdays\nS ="),
      "a step written before the second lane": SOURCE.replace("S =", "W: Pick\nS ="),
      "a group written before the second lane": SOURCE.replace("S =", "group W = Ours\nS ="),
    };
    for (const [what, source] of Object.entries(without)) {
      assert.strictEqual(found(source).length, 1, what);
      assert.deepStrictEqual(fixesOf(source), [], what);
    }
    // Between the two, what does not depend on them stays where it is
    assert.strictEqual(fixesOf(SOURCE.replace("S =", "group C = Outside\nS =")).length, 1);
    assert.strictEqual(fixesOf(SOURCE.replace("C =", "# The lanes\nC =")).length, 1);
  });

  it("keeps its promises: the order and the crossings after the fix, and an end (a few samples; all in test/heavy/)", () => {
    const swaps = ["business/contract-review", "business/hiring", "technical/batch-plant"].map((name) => keepsSwapPromises(readFileSync(new URL(`../examples/${name}.swim`, import.meta.url), "utf8"), name));
    assert.deepStrictEqual(swaps.map((s) => s > 0), [true, true, true]);
  });
});
