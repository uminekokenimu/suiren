/**
 * Tests for positions.ts: where rows and lanes stand for the sizes of the
 * steps.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { layout, parse } from "../dist/index.js";

describe("room for a label between two rows (DD-063, DD-146)", () => {
  // Horizontal lanes: the rows stand side by side, and the label lies along the flow
  const drawn = (arrow) => layout(parse(`swimlane\nA = One\nA: First ${arrow} A: Second\n`), { orientation: "horizontal" });
  const gap = ({ nodes: [first, second] }) => second.x - first.x - (first.width + second.width) / 2;

  it("moves the rows apart by the few px that the label lacks", () => {
    const plain = drawn("-->");
    const labelled = drawn("--aa-->");
    // Bare line before and after the label (10 px each) and the arrowhead (10 px)
    const needed = labelled.edges[0].labelBox.width + 30;
    const missing = needed - gap(plain);
    assert.ok(missing > 0 && missing <= 8, `${missing}: the label lacks only a little room`);
    assert.strictEqual(gap(labelled), needed);
  });
});
