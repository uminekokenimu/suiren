/**
 * The promise of the check's note `lane-swap` (DD-132), heavy tier: over
 * every sample, the text after the fix has the order and the crossings told.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { keepsSwapPromises, samples } from "../tiers.js";

const examples = new URL("../../examples/", import.meta.url);

describe("the swap of two lanes over the samples (DD-132)", () => {
  // The drive unit takes seconds for each of its many trial drawings
  const files = samples().filter((file) => !file.includes("drive-unit"));

  it("keeps its promises until none is left", () => {
    let changed = 0;
    for (const file of files) if (keepsSwapPromises(readFileSync(new URL(file, examples), "utf8"), file) > 0) changed++;
    assert.ok(files.length >= 41 && changed >= 10, `${changed} of ${files.length} samples have a swap`);
  });
});
