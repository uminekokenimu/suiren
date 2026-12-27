/**
 * Swimlane blocks beside lines that readers take differently (DD-107): the
 * sentence of an error says what stands on the line it names, and a block
 * below a list item's paragraph is told where a line between them begins a
 * block behind four spaces or more, which markdown-it and CommonMark read
 * differently.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import MarkdownIt from "markdown-it";
import { findSwimlaneBlocks } from "../dist/index.js";
import { rng } from "./generators.js";

const md = new MarkdownIt({ html: true });
const BLOCK = ["~~~swimlane", "A = L", "~~~"];

/** A source without the spaces that a reader keeps or drops before its lines and at its end */
const trimmed = (source) => source.replace(/\s+$/, "").replace(/^[ \t]+/gm, "");

/** The swimlane blocks that the loaded markdown-it shows, as "first line: source" */
const shown = (doc) =>
  md
    .parse(doc, {})
    .filter((t) => t.type === "fence" && t.info.trim() === "swimlane")
    .map((t) => `${t.map[0] + 1}: ${trimmed(t.content)}`);

/** The blocks of the finder: [line, "drawn"], or [line, the sentence that tells it, where] */
function found(doc) {
  return findSwimlaneBlocks(doc).map((b) => {
    if (!b.problem) return [b.startLine, "drawn"];
    const { message, line, column } = b.problem;
    return [b.startLine, /^A mark of Markdown stands behind 4 spaces or more/.test(message) ? "spaces" : /^A tab in the indentation/.test(message) ? "tab" : message, `${line}:${column}`];
  });
}

/** Nothing is drawn that the loaded markdown-it does not show so, and nothing that it shows is passed over without a word */
function faults(doc) {
  const blocks = findSwimlaneBlocks(doc);
  const theirs = shown(doc);
  const drawn = blocks.filter((b) => !b.problem && !theirs.includes(`${b.startLine}: ${trimmed(b.source)}`)).map((b) => `line ${b.startLine} is drawn, and markdown-it does not show it so`);
  const missed = theirs.map((t) => Number(t.split(":")[0])).filter((line) => !blocks.some((b) => b.startLine === line));
  return [...drawn, ...missed.map((line) => `line ${line} is neither drawn nor told`)];
}

// The sentence of an unread block

test("a mark behind four spaces among the lines of a block in a quote of a quote is told as spaces, at its line", () => {
  // (the outer quote's mark, four spaces, and the inner mark: no tab anywhere)
  assert.deepEqual(found("> > ~~~swimlane\n> > A = L\n>     > A: x\n> > ~~~\n"), [[1, "spaces", "3:7"]]);
  assert.deepEqual(found("- > > ~~~swimlane\n  > > A = L\n  >     > A: x\n  > > ~~~\n"), [[1, "spaces", "3:9"]]);
  assert.deepEqual(found("> - > ~~~swimlane\n>   > A = L\n>       > A: x\n>   > ~~~\n"), [[1, "spaces", "3:9"]]);
});

test("a fence whose own mark stands behind four spaces is told as spaces, at its own line", () => {
  assert.deepEqual(found("> # h\n    > ~~~swimlane\n> A = L\n> ~~~\n"), [[2, "spaces", "2:5"]]);
  assert.deepEqual(found("> > # h\n>     > ~~~swimlane\n>     > A = L\n>     > ~~~\n"), [[2, "spaces", "2:7"]]);
  // A line above that readers take differently too is not the nearest one
  assert.deepEqual(found("> x\n    >\n\n> # h\n    > ~~~swimlane\n> A = L\n> ~~~\n"), [[5, "spaces", "5:5"]]);
});

test("the sentence of the tab is kept for a tab: with one at the place told", () => {
  assert.deepEqual(found("> > ~~~swimlane\n> > A = L\n> \t> A: x\n> > ~~~\n"), [[1, "tab", "3:3"]]);
  assert.deepEqual(found("> # h\n\t> ~~~swimlane\n> A = L\n> ~~~\n"), [[2, "tab", "2:1"]]);
});

test("no block is told of a tab in a document without one (blocks in quotes of quotes, marks behind spaces)", () => {
  const marks = ["> > ", "> > ", ">> ", ">     > ", ">    > ", "    > > ", "> ", "   > > "];
  const heads = ["> > x", "> > # h", "> # h", "> > x\n>", "- > > x"];
  for (let seed = 1; seed <= 3000; seed++) {
    const r = rng(seed);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const doc = [pick(heads), ...BLOCK.map((line) => pick(marks) + line), ...(r() < 0.5 ? BLOCK.map((line) => pick(marks) + line) : [])].join("\n");
    for (const [line, sentence, at] of found(doc)) assert.notEqual(sentence, "tab", `seed ${seed}: line ${line} told of a tab at ${at}: ${JSON.stringify(doc)}`);
  }
});

// A block below a list item's paragraph and a line that begins a block behind four spaces

/** An item's text, a line below it, and a block in the item; `marks` stands before every line (a quote's) */
const below = (start, item = "10.  ", indent = "    ", marks = "") => [`${item}a`, `${indent}${start}`, ...BLOCK.map((line) => " ".repeat(item.length) + line)].map((line) => marks + line).join("\n");

for (const start of ["> b", ">", "~~~", "```", "# h", "---", "* * *", "<div>", "<!-- c -->", "<pre>"]) {
  test(`a block below a list item's paragraph and a line "${start}" behind four spaces is told, at that line`, () => {
    // The line is less deep than the item's text and no block start to CommonMark, so it goes on with the paragraph,
    // and the fence opens a block in the item. markdown-it ends the paragraph and the item there: the line and the
    // fence are indented code
    assert.deepEqual(shown(below(start)), [], "markdown-it shows no block");
    assert.deepEqual(found(below(start)), [[3, "spaces", "2:5"]]);
    assert.deepEqual(found(below(start, "10.  ", "\t")), [[3, "tab", "2:1"]]);
    assert.deepEqual(found(below(start, "-    ", "    ", "> ")), [[3, "spaces", "2:7"]]);
    // In an item of an item, less deep than the inner one alone
    assert.deepEqual(shown(below(start, "- 10.  ", "      ")), []);
    assert.deepEqual(found(below(start, "- 10.  ", "      ")), [[3, "spaces", "2:7"]]);
  });
}

test("a closing fence behind four spaces below a paragraph of the next item leaves a block after it unread", () => {
  // The first block ends with its item; the fence meant to close it follows the next item's text
  const doc = "- ~~~swimlane\n10)  A = L\n    ~~~\n      ~~~swimlane\n      A = L\n      ~~~\n";
  assert.deepEqual(shown(doc), ["1: "]);
  assert.deepEqual(found(doc), [[1, "drawn"], [4, "spaces", "3:5"]]);
});

for (const start of ["- b", "2. b", "-", "</span>", "b", "| b |", "==="]) {
  test(`a block below a list item's paragraph and a line "${start}" behind four spaces is drawn`, () => {
    // No reader ends the paragraph there: an item's mark so far in is the paragraph's, and the others start no block
    assert.deepEqual(shown(below(start)), ["3: A = L"]);
    assert.deepEqual(found(below(start)), [[3, "drawn"]]);
  });
}

test("an item's mark behind four spaces ends the paragraph of an item of an item for markdown-it, and the block is told", () => {
  // Less deep than the text of the outer item too: markdown-it starts a list there, as it does below any item
  for (const start of ["- b", "2. b", "-"]) {
    const doc = below(start, "10.  - ");
    assert.deepEqual(shown(doc), [], start);
    assert.deepEqual(found(doc), [[3, "spaces", "2:5"]], start);
  }
});

test("three spaces at most before the mark, or the spaces of the item's text, and the block is read", () => {
  // (below a heading at the left, the lines of the block are indented code to every reader)
  assert.deepEqual(found(below("# h", "10.  ", "   ")), []);
  assert.deepEqual(found(below("# h", "10.  ", "     ")), [[3, "drawn"]]);
  assert.deepEqual(shown(below("# h", "10.  ", "     ")), ["3: A = L"]);
  // After a blank line the paragraph is over for every reader: the line and the block below it are indented code
  assert.deepEqual([found("10.  a\n\n    > b\n\n     ~~~swimlane\n     A = L\n     ~~~"), shown("10.  a\n\n    > b\n\n     ~~~swimlane\n     A = L\n     ~~~")], [[], []]);
});

test("random lines below a list item's paragraph: no block is drawn that markdown-it does not show, and none is passed over", () => {
  const items = ["10. ", "10.  ", "-    ", "1.   ", "- - ", "   -  ", "> 10.  ", "1. - ", "- ", "1. ", "10. > ", "100. "];
  const starts = ["> b", "> b", ">", "~~~", "```", "# h", "---", "* * *", "<div>", "<!-- c -->", "- b", "2. b", "1. b", "-", "</span>", "b", "===", "    b"];
  for (let seed = 1; seed <= 4000; seed++) {
    const r = rng(seed);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const item = pick(items);
    const lines = [item + pick(["a", "a", "a", "# a"])];
    const marks = item.startsWith(">") ? "> " : "";
    const width = item.length - marks.length;
    for (let k = 1 + Math.floor(r() * 3); k > 0; k--) lines.push(marks + (r() < 0.15 ? "\t" : " ".repeat(Math.floor(r() * (width + 3)))) + pick(starts));
    if (r() < 0.2) lines.push(marks.trim());
    const indent = marks + " ".repeat(r() < 0.75 ? width + Math.floor(r() * 2) : Math.floor(r() * 4));
    for (const line of BLOCK) lines.push(indent + line);
    const doc = lines.join("\n");
    assert.deepEqual(faults(doc), [], `seed ${seed}: ${JSON.stringify(doc)}`);
  }
});
