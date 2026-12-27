/**
 * Swimlane blocks in a quote inside a list item (DD-107): where one is not
 * read, the message holds in the item, and the error names the line that
 * readers take differently, if there is one.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { findSwimlaneBlocks } from "../dist/index.js";

const MarkdownIt = createRequire(import.meta.url)("markdown-it");
const SOURCE = "A = a\nA: x";

/** The swimlane blocks that markdown-it shows, as "first line: source" */
const shown = (doc) =>
  new MarkdownIt()
    .parse(doc, {})
    .filter((t) => t.type === "fence" && t.info === "swimlane")
    .map((t) => `${t.map[0] + 1}: ${t.content.trimEnd()}`);

/** Where a document's only block is told, and which of the two sentences tells it */
function told(doc) {
  const blocks = findSwimlaneBlocks(doc);
  assert.equal(blocks.length, 1, doc);
  const { problem } = blocks[0];
  assert.ok(problem, `not read: ${JSON.stringify(doc)}`);
  return [problem.line, problem.column, /^A mark of Markdown stands behind 4 spaces or more/.test(problem.message) ? "spaces" : /^A tab in the indentation/.test(problem.message) ? "tab" : problem.message];
}

// Both readers show these blocks, and the tool does not read them: a line of theirs has 4 spaces or more before its ">",
// the item's own among them. [name, document, line told, column told]
const TOLD = [
  ["an item with a wide number", "10. > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 2, 5],
  ["a mark with spaces behind it", "-   > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 2, 5],
  ["an item of the second level", "- a\n  - b\n\n    > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 5, 5],
  ["two marks on one line", "1. - > ```swimlane\n     > A = a\n     > A: x\n     > ```\n", 2, 6],
  ["a quote on a line of its own", "10. a\n\n    > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 4, 5],
];

for (const [name, doc, line, column] of TOLD) {
  test(`a block in a quote inside a list item is told in words that hold there: ${name}`, () => {
    assert.equal(shown(doc).length, 1, "markdown-it shows it");
    assert.deepEqual(told(doc), [line, column, "spaces"]);
    const [english] = findSwimlaneBlocks(doc);
    const [japanese] = findSwimlaneBlocks(doc, { locale: "ja" });
    // The readers read it alike, and fewer spaces would put the line outside the item
    assert.doesNotMatch(english.problem.message, /differently|indent the line/);
    assert.match(english.problem.message, /in a list item take the block out of the quote/);
    assert.doesNotMatch(japanese.problem.message, /読み手|行の字下げ/);
    assert.match(japanese.problem.message, /リスト項目の中ではブロックを引用の外に出してください/);
    // As the advice says: without the quote's marks the item holds the block, and it is read
    const out = doc.replaceAll("> ", "");
    const [{ problem, source }] = findSwimlaneBlocks(out);
    assert.deepEqual([problem, source], [undefined, SOURCE]);
    assert.match(shown(out)[0], /A = a\nA: x$/);
  });
}

test("a block in a quote of an item whose text is at column 2 is read", () => {
  const doc = "- > ```swimlane\n  > A = a\n  > A: x\n  > ```\n";
  assert.deepEqual(shown(doc), [`1: ${SOURCE}`]);
  assert.deepEqual(findSwimlaneBlocks(doc).map((b) => [b.problem, b.source, b.startLine, b.endLine]), [[undefined, SOURCE, 1, 4]]);
});

test("in a list item, the error names the line of the block whose mark is unsure", () => {
  assert.deepEqual(told("10. > ```swimlane\n    > A = a\n        > A: x\n    > ```\n"), [3, 9, "spaces"]);
  assert.deepEqual(told("10. > ```swimlane\n    > A = a\n    \t> A: x\n    > ```\n"), [3, 5, "tab"]);
});

test("in a list item, the error names the line before the block whose mark is unsure", () => {
  assert.deepEqual(told("10. > a\n        > b\n    > ```swimlane\n    > A = a\n    > A: x\n    > ```\n"), [2, 9, "spaces"]);
  assert.deepEqual(told("10. > a\n        >\n    > </pre>\n    > ```swimlane\n    > A = a\n    > A: x\n    > ```\n"), [2, 9, "spaces"]);
  // The second mark of the line is the item's own quote; the third is the unsure one
  assert.deepEqual(told("> 10. > > a\n>     >     >\n>     > > </pre>\n>     > > ```swimlane\n>     > > A = a\n>     > > ```\n"), [2, 13, "spaces"]);
});

test("an unsure mark in another item is not named", () => {
  assert.deepEqual(told("10. > a\n        > b\n11. > ```swimlane\n    > A = a\n    > A: x\n    > ```\n"), [4, 5, "spaces"]);
});

test("a quote's mark behind 4 spaces or a tab of its own leaves the block unread", () => {
  assert.deepEqual(told("> ```swimlane\n> A = a\n    > A: x\n> ```\n"), [3, 5, "spaces"]);
  assert.deepEqual(told("> ```swimlane\n> A = a\n\t> A: x\n> ```\n"), [3, 1, "tab"]);
  assert.deepEqual(told("- > ```swimlane\n  > A = a\n      > A: x\n  > ```\n"), [3, 7, "spaces"]);
  assert.deepEqual(told("- > ```swimlane\n  > A = a\n\t> A: x\n  > ```\n"), [3, 1, "tab"]);
});
