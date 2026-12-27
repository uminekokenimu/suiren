/**
 * Tests for accessibility.ts and its words: the generated text for screen
 * readers.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { layout, parse } from "../dist/index.js";
import { describeSteps } from "../dist/accessibility.js";

describe("a long list of names (DD-045)", () => {
  /** What is said of a decision with this many answers, one step each */
  const decisionText = (count) => {
    const arrows = Array.from({ length: count }, (_, i) => `A: <Which?> --> A: Step${i + 1}`);
    const drawn = layout(parse(["swimlane", "A = One", ...arrows, ""].join("\n")));
    const traced = drawn.nodes.map(() => ({ before: 0, after: 0 }));
    return describeSteps(drawn, traced).find((step) => step.name === "Which?").description;
  };

  it("names all of twelve and says of no more", () => {
    const text = decisionText(12);
    for (let i = 1; i <= 12; i++) assert.match(text, new RegExp(`Step${i}\\b`));
    assert.doesNotMatch(text, /more/);
  });

  it("names twelve of thirteen and says one more", () => {
    const text = decisionText(13);
    assert.match(text, /Step12\b.*and 1 more/);
    assert.doesNotMatch(text, /Step13\b/);
  });
});
