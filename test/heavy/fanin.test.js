/**
 * Heavy tier (npm run test:heavy): 40 random fan-in/fan-out hubs in both
 * packing modes (DD-033, DD-038). The fast tier runs the first few.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout, render } from "../../dist/index.js";
import { checkLayout } from "../invariants.js";
import { hubDiagram } from "../generators.js";

describe("many arrows into one step (40 seeds, both packing modes)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    it(`seed ${seed}`, () => {
      const source = hubDiagram(seed);
      for (const packedGroups of ["stack", "side"]) {
        const started = performance.now();
        const result = layout(parse(source), { packedGroups });
        const elapsed = performance.now() - started;
        assert.deepStrictEqual(checkLayout(result), [], `seed ${seed} (${packedGroups}):\n${source}`);
        assert.ok(elapsed < 5000, `seed ${seed} (${packedGroups}) took ${elapsed.toFixed(0)} ms`);
      }
      assert.strictEqual(render(source), render(source));
    });
  }
});
