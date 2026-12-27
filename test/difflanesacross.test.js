/**
 * Where a removed lane stands in the united diagram of two versions
 * (DD-090) beside steps across lanes (DD-124): never among the lanes of one,
 * also where a move out of one step's lanes leads into another's.
 */

import assert from "node:assert";
import { describe, it } from "node:test";
import { layout, unitedDiagram } from "../dist/index.js";

/** A diagram with these lanes, in this order, and one flow over these steps */
const diagram = (aliases, steps, more = "") => `${aliases.map((alias) => `${alias} = Lane ${alias}\n`).join("")}${more}${steps.join(" --> ")}\n`;

/** The aliases of the lanes of the united diagram, in the order in which they are drawn */
const order = (old, now) => unitedDiagram(old, now).lanes.map((lane) => lane.alias).join(" ");

const OLD = diagram(["A", "X", "B", "C"], ["A: Ask", "X: Wait", "C: Close"]);

describe("a removed lane beside steps across lanes in the drawing of a difference (DD-124)", () => {
  it("moves on when the move out of one step's lanes leads into those of a step written before it", () => {
    const now = diagram(["A", "B", "C"], ["B+C: Review", "A+B: Meet"]);
    assert.strictEqual(order(OLD, now), "A B C X");
    const review = layout(unitedDiagram(OLD, now)).nodes.find((node) => node.id === "B:Review");
    assert.strictEqual(review.parts, undefined, "one box over its two lanes");
  });

  it("gives the same order whichever of the steps is written first", () => {
    assert.strictEqual(order(OLD, diagram(["A", "B", "C"], ["A+B: Meet", "B+C: Review"])), "A B C X");
  });

  it("moves no further than the last lane of the steps it stood among", () => {
    const old = diagram(["A", "X", "B", "C", "D"], ["A: Ask", "X: Wait", "D: Close"]);
    assert.strictEqual(order(old, diagram(["A", "B", "C", "D"], ["B+C: Review", "A+B: Meet", "D: Close"])), "A B C X D");
    assert.strictEqual(order(old, diagram(["A", "B", "C", "D"], ["C+D: Review", "A+B: Meet"])), "A B X C D");
  });

  it("moves out from among the lanes of a step with a lane in between, which keeps its place", () => {
    const old = diagram(["A", "X", "B", "C", "D"], ["A: Ask", "X: Wait", "D: Close"]);
    assert.strictEqual(order(old, diagram(["A", "B", "C", "D"], ["B+D: Review", "A+B: Meet", "C: Note"])), "A B C D X");
  });

  it("keeps out of a group and of every step's lanes at once", () => {
    const old = diagram(["A", "X", "B", "C", "D"], ["A: Ask", "X: Wait", "D: Close"]);
    const now = diagram(["A", "B", "C", "D"], ["C+D: Review", "A+B: Meet"], "group B, C = Team\n");
    assert.strictEqual(order(old, now), "A B C D X");
  });
});
