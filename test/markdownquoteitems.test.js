/**
 * Swimlane blocks in a quote inside a list item (DD-107): what counts before
 * the quote's mark is the indentation from the item's text on, not from the
 * first column of the line; where a block is not read, the error names the
 * line and the mark that readers take differently.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import MarkdownIt from "markdown-it";
import { findSwimlaneBlocks } from "../dist/index.js";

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

// Every line of these blocks has at most 3 spaces between its item's text and its ">": one block to CommonMark and to
// markdown-it. [name, document, first line of the block]
const READ = [
  ["an item with a wide number", "10. > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 1],
  ["a mark with spaces behind it", "-   > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 1],
  ["an item of the second level", "- a\n  - b\n\n    > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 4],
  ["two marks on one line", "1. - > ```swimlane\n     > A = a\n     > A: x\n     > ```\n", 1],
  ["a quote on a line of its own", "10. a\n\n    > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 3],
  ["an item whose text is at column 2", "- > ```swimlane\n  > A = a\n  > A: x\n  > ```\n", 1],
  ["up to 3 spaces more than the item's text", "10. > ```swimlane\n     > A = a\n      > A: x\n       > ```\n", 1],
  ["4 spaces, 2 of them the item's", "- > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 1],
  ["an item in a quote", "> 10. > ```swimlane\n>     > A = a\n>     > A: x\n>     > ```\n", 1],
  // The line of 8 spaces is the quote's text to both readers, and the block below it the same to both
  ["a paragraph with a mark behind 4 spaces before it", "10. > a\n        > b\n    > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 3],
  ["after an item whose quote has such a paragraph", "10. > a\n        > b\n11. > ```swimlane\n    > A = a\n    > A: x\n    > ```\n", 3],
];

for (const [name, doc, startLine] of READ) {
  test(`a block in a quote inside a list item is read: ${name}`, () => {
    assert.deepEqual(shown(doc), [`${startLine}: ${SOURCE}`], "markdown-it shows it");
    const blocks = findSwimlaneBlocks(doc);
    assert.deepEqual(blocks.map((b) => [b.problem, b.source, b.startLine, b.endLine]), [[undefined, SOURCE, startLine, startLine + 3]]);
    // Its lines letter for letter, at their places in the document
    const lines = doc.split("\n");
    assert.deepEqual(SOURCE.split("\n").map((_, k) => lines[startLine + k].slice(blocks[0].offsets[k])), SOURCE.split("\n"));
  });
}

test("in a list item, the error names the line of the block whose mark is unsure", () => {
  assert.deepEqual(told("10. > ```swimlane\n    > A = a\n        > A: x\n    > ```\n"), [3, 9, "spaces"]);
  assert.deepEqual(told("10. > ```swimlane\n    > A = a\n    \t> A: x\n    > ```\n"), [3, 5, "tab"]);
});

test("in a list item, the error names the line before the block whose mark is unsure", () => {
  assert.deepEqual(told("10. > a\n        >\n    > </pre>\n    > ```swimlane\n    > A = a\n    > A: x\n    > ```\n"), [2, 9, "spaces"]);
  // The second mark of the line is the item's own quote; the third is the unsure one
  assert.deepEqual(told("> 10. > > a\n>     >     >\n>     > > </pre>\n>     > > ```swimlane\n>     > > A = a\n>     > > ```\n"), [2, 13, "spaces"]);
});

test("a quote's mark behind 4 spaces or a tab of its own leaves the block unread", () => {
  assert.deepEqual(told("> ```swimlane\n> A = a\n    > A: x\n> ```\n"), [3, 5, "spaces"]);
  assert.deepEqual(told("> ```swimlane\n> A = a\n\t> A: x\n> ```\n"), [3, 1, "tab"]);
  assert.deepEqual(told("- > ```swimlane\n  > A = a\n      > A: x\n  > ```\n"), [3, 7, "spaces"]);
  assert.deepEqual(told("- > ```swimlane\n  > A = a\n\t> A: x\n  > ```\n"), [3, 1, "tab"]);
});

test("the advice for a mark behind 4 spaces holds in a list item", () => {
  const doc = "10. > ```swimlane\n    > A = a\n        > A: x\n    > ```\n";
  assert.match(findSwimlaneBlocks(doc)[0].problem.message, /in a list item, count from the item's text/);
  assert.match(findSwimlaneBlocks(doc, { locale: "ja" })[0].problem.message, /項目の本文の位置から数えます/);
  // As the advice says: 3 spaces from the item's text on
  assert.equal(findSwimlaneBlocks(doc.replace("        >", "       >"))[0].source, SOURCE);
});
