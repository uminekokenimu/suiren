/**
 * Heavy tier: the drawings of some hundreds of seeded random diagrams under
 * six option sets, the dense ones of DD-091 among them, byte for byte
 * (DD-091). See ../fingerprints.js for how to write them again after a
 * change that is meant to alter drawings.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { render } from "../../dist/index.js";
import { checkFingerprints } from "../fingerprints.js";

describe("fingerprints of drawings, heavy tier (DD-091)", () => {
  it("draws some hundreds of seeded diagrams byte for byte as stored", () => {
    const compared = checkFingerprints(render, "heavy", new URL("fingerprints.json", import.meta.url));
    assert.ok(process.env.SUIREN_UPDATE_FINGERPRINTS || compared === 303, `${compared} drawings`);
  });
});
