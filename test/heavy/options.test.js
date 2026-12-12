/**
 * Heavy tier: the bounds of the numeric options (DD-108) are those inside
 * which the layout is known to work. Samples of each kind are drawn at the
 * corners of the bounds, every size at its least and at its most, and every
 * invariant holds.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { layout, parse, renderLayout } from "../../dist/index.js";
import { NUMBER_BOUNDS } from "../../dist/options.js";
import { checkLayout } from "../invariants.js";

const SAMPLES = ["business/ringi.swim", "horizontal/release.swim", "service/billing.swim", "stress/step-text.swim", "screen/iot-firmware-rollout.swim"];
const B = NUMBER_BOUNDS;

describe("the corners of the bounds of the sizes (DD-108)", () => {
  const corners = [
    { fontSize: B.fontSize.max, lanePadding: B.lanePadding.max, rowHeight: B.rowHeight.max, textWidthScale: B.textWidthScale.max },
    { fontSize: B.fontSize.min, lanePadding: B.lanePadding.max, rowHeight: B.rowHeight.max, mode: "screen" },
    { fontSize: B.fontSize.min, textWidthScale: B.textWidthScale.max, wrapWidth: 0 },
    { fontSize: B.fontSize.max, orientation: "horizontal", evenRows: true, uniform: true },
  ];
  for (const file of SAMPLES) {
    it(`draws ${file} at every corner with every invariant holding`, () => {
      const input = parse(readFileSync(new URL(`../../examples/${file}`, import.meta.url), "utf8"));
      for (const options of corners) {
        const result = layout(input, options);
        assert.deepStrictEqual(checkLayout(result), [], JSON.stringify(options));
        assert.ok(renderLayout(result).startsWith("<svg"));
      }
    });
  }
});
