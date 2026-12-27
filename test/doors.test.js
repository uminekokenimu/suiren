/**
 * The doors of the package for a text: every exported function that takes
 * the text of a diagram or of a Markdown document as its first argument
 * refuses anything that is no text, with a RangeError naming the argument.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import * as suiren from "../dist/index.js";

/** The exports that take a text first, each with the name of that argument and with arguments to follow it */
const TAKE_A_TEXT = {
  applyEdits: ["source", []],
  checkDiagram: ["source"],
  checkFixes: ["source", { kind: "empty-lane", line: 1, column: 1, message: "", nodes: [] }],
  diffDiagrams: ["oldSource", "A = L"],
  findSwimlaneBlocks: ["markdown"],
  locate: ["source"],
  parse: ["source"],
  render: ["source"],
  renderDiff: ["oldSource", "A = L"],
  renderMarkdown: ["markdown"],
  renderScrollable: ["source"],
  renderSwimlaneHtml: ["source"],
  syncMarkdownImages: ["markdown"],
  unitedDiagram: ["oldSource", "A = L"],
  writeIds: ["source", "add"],
};

/** The exports that take something else first, or are no function */
const TAKE_SOMETHING_ELSE = [
  "DARK_COLORS",
  "DEFAULT_COLORS",
  "MONOCHROME_COLORS",
  "SwimlaneProcessingError",
  "diffText",
  "layout",
  "lineAnchors",
  "markdownItSuiren",
  "remarkSuiren",
  "renderLayout",
  "scrollableHtml",
  "suggestLaneOrder",
  "suggestLaneSwap",
];

describe("the exports that take a text", () => {
  it("are told apart from the others: a new export is put into one of the two lists", () => {
    assert.deepStrictEqual(Object.keys(suiren).sort(), [...Object.keys(TAKE_A_TEXT), ...TAKE_SOMETHING_ELSE].sort());
  });

  for (const [name, [argument, ...rest]] of Object.entries(TAKE_A_TEXT)) {
    it(`${name} refuses a number, a Buffer, and nothing, naming its argument`, () => {
      for (const value of [5, Buffer.from("A = L"), undefined]) {
        assert.throws(() => suiren[name](value, ...rest), (e) => e instanceof RangeError && e.message.includes(`'${argument}'`), `${name}(${String(value)})`);
      }
    });
  }

  for (const name of ["diffDiagrams", "renderDiff", "unitedDiagram"]) {
    it(`${name} names the version that is no text`, () => {
      for (const [versions, argument] of [[[5, "A = L"], "oldSource"], [["A = L", 5], "newSource"], [["A = L"], "newSource"]]) {
        assert.throws(() => suiren[name](...versions), { name: "RangeError", message: new RegExp(`^Argument '${argument}' must be a text, got `) });
      }
    });
  }
});
