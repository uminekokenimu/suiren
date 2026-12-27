/**
 * Heavy tier: every diagram with a long label on most arrows, and the seeded
 * random diagrams in document mode, against the same diagram with one line
 * for every label (DD-156). The fast tier draws a few of the first (test/labelguard.test.js,
 * DD-110).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { richDiagram } from "../generators.js";
import { LONG_LABEL_SEEDS, againstOneLine, isInDocumentMode, longLabelDiagram } from "../longlabels.js";

/** The diagrams larger than with one line for every label, each with its share; how many are smaller; and the area of all as a share of the other's */
function compared(diagrams) {
  const larger = [];
  let [smaller, area, withOneLine] = [0, 0, 0];
  for (const [name, source, options] of diagrams) {
    const { result, oneLine, share } = againstOneLine(source, options);
    area += result.width * result.height;
    withOneLine += oneLine.width * oneLine.height;
    if (share > 1) larger.push({ name, share });
    else if (share < 1) smaller++;
  }
  return { larger, smaller, share: area / withOneLine, said: larger.map(({ name, share }) => `${name} x${share.toFixed(3)}`).join(", ") };
}

describe("two lines of a long label against one line for every label, heavy tier (DD-156)", () => {
  it("900 diagrams with a long label on most arrows: seven are larger, none by more than 15 %", () => {
    const { larger, smaller, share, said } = compared(Array.from({ length: LONG_LABEL_SEEDS }, (_, seed) => [`seed ${seed}`, longLabelDiagram(seed), {}]));
    // Six of the seven take one round either way, and a line or a label reaches 7 to 46 px further beside the
    // lanes (1.5 to 4 % of the area). In the seventh (seed 247) the first round with one line for every label
    // has the same fault, and the rounds with more room end 13.5 % larger. Before the order of trying and the
    // first round with one line for every label (DD-156, items 7 and 8), 18 were larger, one of them 2.27 times
    assert.ok(larger.length <= 7, `${larger.length} are larger than with one line for every label: ${said}`);
    assert.ok(larger.every((one) => one.share <= 1.15), `by more than 15 %: ${said}`);
    // 634 are smaller and 259 as large; together they take 86 % of the area
    assert.ok(smaller >= 620, `only ${smaller} are smaller`);
    assert.ok(share <= 0.87, `${(100 * share).toFixed(1)} % of the area with one line for every label`);
  });

  // 218 of the 300 seeds; the others say overview mode, which draws a diagram twice and keeps the smaller (DD-126)
  for (const [title, options, fewest] of [["as written", {}, 17], ["horizontal", { orientation: "horizontal" }, 34]]) {
    it(`the seeded random diagrams in document mode, ${title}: none is larger`, () => {
      const seeded = Array.from({ length: 300 }, (_, k) => [`seed ${k + 1}`, richDiagram(k + 1).source, options]);
      const diagrams = seeded.filter(([, source]) => isInDocumentMode(source, options));
      assert.ok(diagrams.length >= 200, `${diagrams.length} diagrams in document mode`);
      const { larger, smaller, said } = compared(diagrams);
      assert.deepStrictEqual(larger, [], `larger than with one line for every label: ${said}`);
      // A long label is in every third of them: 19 are smaller as written and 38 horizontal, the others as large
      assert.ok(smaller >= fewest, `only ${smaller} are smaller`);
    });
  }
});
