/**
 * The check on places that the raw line does not show: arrows typed in full
 * width, and control characters, which are read as spaces (DD-059, DD-139).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { applyEdits, checkDiagram, checkFixes } from "../dist/index.js";

const LANES = "A = L\nB = M\n";

/** The one finding of a kind in a text */
const only = (source, kind) => {
  const found = checkDiagram(source).filter((f) => f.kind === kind);
  assert.strictEqual(found.length, 1, `${kind} in ${JSON.stringify(source)}`);
  return found[0];
};
/** What each fix of the one finding of a kind makes of a text */
const fixed = (source, kind) => checkFixes(source, only(source, kind)).map((fix) => applyEdits(source, fix.edits));

describe("the check takes its places from the statements (DD-139)", () => {
  it("replaces the label alone in an arrow with both heads in full width", () => {
    for (const [open, close] of [["＜＝＝", "＝＝＞"], ["＜ーー", "ーー＞"], ["＜－－ ", " －－＞"], ["＜。。", "。。＞"]]) {
      const text = (first, second) => `${LANES}A: (S) --> A: <Q?>\nA: Q? ${open}${first}${close} B: ((E))\nA: Q? --${second}--> B: E`;
      assert.deepStrictEqual(fixed(text("yes", "Yes"), "repeated-answer"), [text("yes", "yes"), text("Yes", "Yes")]);
    }
  });

  it("takes no line without a head in full width for the arrow without a label", () => {
    for (const line of ["---", "ーーー", "－－－"]) {
      const { line: at, column } = only(`${LANES}A: (S) --> A: <Q?> ${line} B: E\nA: Q? --> B: E --> A: ((F))\nA: Q? --no--> A: F`, "unlabeled-branch");
      assert.deepStrictEqual([at, column], [4, 7], line);
    }
  });

  it("offers no step between two arrows for a line without a head or an arrow with both in full width", () => {
    const text = (open, close) => `${LANES}A: (S) --> A: Go ${open} B: Pick ${close} B: ((E))`;
    for (const [open, close] of [["--", "---"], ["ーー", "ーーー"], ["－－", "－－－"], ["<--", "-->"], ["＜ーー", "ーー＞"], ["＜＝＝", "＝＝＞"]]) {
      assert.deepStrictEqual(fixed(text(open, close), "looks-like-step"), [], open + close);
    }
    assert.deepStrictEqual(fixed(text("ーー", "ーー＞"), "looks-like-step"), [text("ーー>", "ーー＞")]);
  });

  it("replaces the label alone next to a control character", () => {
    const text = (first, second) => `${LANES}A: (S) --> A: <Q?>\nA: Q? --\u0001${first}\u000b--> B: ((E))\nA: Q? --${second}--> B: E`;
    assert.deepStrictEqual(fixed(text("yes", "Yes"), "repeated-answer"), [text("yes", "yes"), text("Yes", "Yes")]);
  });

  it("replaces the name of a phase alone next to a control character, and no comment", () => {
    for (const [before, after] of [["\u0001", ""], [" \u0001 ", ""], [" ", "\u0001"], [" ", "\u000b# keep"], [" ", " #\u0001keep"], [" ", " # keep"]]) {
      const text = (first, second) => `${LANES}phase ${first}\nA: (S) --> B: X\nphase${before}${second}${after}\nB: X --> B: ((E))`;
      assert.deepStrictEqual(fixed(text("One", "one"), "similar-phases"), [text("One", "One"), text("one", "one")], JSON.stringify([before, after]));
    }
  });

  it("takes a line that begins with a control character, read as a space, for indented", () => {
    const found = (rest) => checkDiagram(`${LANES}A: (S) -->\n${rest}`).filter((f) => f.kind === "unindented-line").map((f) => [f.line, f.column]);
    for (const rest of ["B: ((E))", "{\n  B: ((E))\n}"]) {
      assert.deepStrictEqual(["", " ", "\t", "\u0001", "\u000b", "\u2028"].map((start) => found(start + rest)), [[[4, 1]], [], [], [], [], []], rest);
    }
  });
});
