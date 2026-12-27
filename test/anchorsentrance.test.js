/**
 * What `lineAnchors` asks of a drawing (DD-152): the steps, which are all it
 * reads of it, each checked as in a whole drawing.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { layout, lineAnchors, locate, parse } from "../dist/index.js";

const SOURCE = "swimlane\nA = Sales\nB = Shipping\nA: x --> B: y\nA+B: z\n";
const drawing = layout(parse(SOURCE));
const places = locate(SOURCE);

/** Holds that the drawing is refused with a `RangeError` whose message names the field. */
function refuses(given, field) {
  assert.throws(() => lineAnchors(places, given), (error) => error instanceof RangeError && error.message.startsWith(`Argument '${field}' must be`));
}

describe("what lineAnchors asks of a drawing", () => {
  it("is the steps alone", () => {
    const anchors = lineAnchors(places, drawing);
    assert.ok(anchors.length > 0);
    assert.deepEqual(lineAnchors(places, { nodes: drawing.nodes }), anchors);
  });

  it("is that the drawing is an object with a list of steps", () => {
    for (const given of [undefined, null, 5, "drawing", []]) refuses(given, "drawing");
    for (const nodes of [undefined, null, 5, {}]) refuses({ nodes }, "drawing.nodes");
  });

  it("is that each step is as in a whole drawing", () => {
    const [first, ...rest] = drawing.nodes;
    refuses({ nodes: [null] }, "drawing.nodes[0]");
    for (const field of ["x", "y", "width", "height"]) refuses({ nodes: [{ ...first, [field]: NaN }, ...rest] }, `drawing.nodes[0].${field}`);
    refuses({ nodes: [first, { ...rest[0], id: 7 }] }, "drawing.nodes[1].id");
    refuses({ nodes: [{ ...first, parts: [] }] }, "drawing.nodes[0].parts");
  });
});
