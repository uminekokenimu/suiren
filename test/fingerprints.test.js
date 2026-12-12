/**
 * The drawings of seeded random diagrams, byte for byte (DD-091): a faster
 * router has to draw the same. The heavy tier holds some hundreds more; see
 * fingerprints.js for how to write them again after a change that is meant
 * to alter drawings.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { render } from "../dist/index.js";
import { checkFingerprints } from "./fingerprints.js";

describe("fingerprints of drawings (DD-091)", () => {
  it("draws a few dozen seeded diagrams byte for byte as stored", () => {
    const compared = checkFingerprints(render, "fast", new URL("fingerprints.json", import.meta.url));
    assert.ok(process.env.SUIREN_UPDATE_FINGERPRINTS || compared === 28, `${compared} drawings`);
  });
});
