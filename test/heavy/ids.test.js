/** The forms of ids (DD-130) on many random texts, each drawn, and on the samples in the options the fast tier leaves out. */

import { describe, it } from "node:test";
import assert from "node:assert";
import { FAST_SEEDS, SEEDS, formProblems, generated, samples } from "../idforms.js";

describe("ids of steps, there and back (DD-130)", () => {
  for (let from = FAST_SEEDS + 1; from <= SEEDS; from += 24) {
    const to = Math.min(SEEDS, from + 23);
    it(`seeds ${from} to ${to}`, () => {
      for (let seed = from; seed <= to; seed++) for (const [name, text] of generated(seed)) assert.deepStrictEqual(formProblems(text, { seed, draw: seed % 6 === 0 ? { numbered: true, interactive: true } : undefined }), [], name);
    });
  }

  it("draws every sample but the large ones the same, whatever the form", () => {
    for (const [name, text] of samples()) if (!name.includes("/large/")) assert.deepStrictEqual(formProblems(text, { seed: 7, draw: { interactive: true, orientation: "horizontal" } }), [], name);
  });
});
