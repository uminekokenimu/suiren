/**
 * Swimlane blocks on which versions of markdown-it differ (DD-107). Both 15.0
 * and 15.2 read documents today, and they take some lines differently: a ">"
 * behind a tab or four spaces, the lines below a link reference definition,
 * a space that is no blank behind an HTML tag. Where they differ the finder
 * follows neither: the block is not drawn, and an error names the line.
 *
 * The tests state what the finder does, so they hold whichever version is
 * loaded. What a version shows is checked too where that version is loaded,
 * so that each shape stays one on which the two differ.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import MarkdownIt from "markdown-it";
import { findSwimlaneBlocks, syncMarkdownImages } from "../dist/index.js";

/** The loaded markdown-it, as "15.0" */
const VERSION = createRequire(import.meta.url)("markdown-it/package.json").version.split(".").slice(0, 2).join(".");

/** The sentences that tell a block, by a word for each */
const SENTENCES = {
  spaces: /^A mark of Markdown stands behind 4 spaces or more on this line, which readers read differently/,
  tab: /^A tab in the indentation of this swimlane block's lines leaves its columns unsure/,
  html: /^This swimlane block is text to Markdown, so it is not drawn: it stands in an HTML block/,
  lazy: /^This swimlane block is text to Markdown, so it is not drawn: it goes on with the paragraph above it \(a line without the marks/,
  number: /^This swimlane block is text to Markdown, so it is not drawn: a list item numbered other than 1 cannot interrupt the paragraph/,
};

/** How the loaded markdown-it reads a line (1-indexed): "block 2-4" with the block's lines, "code", "html", "comment", or "text" */
function reads(doc, line) {
  const owner = new MarkdownIt({ html: true }).parse(doc, {}).find((t) => t.map && ["fence", "code_block", "html_block"].includes(t.type) && t.map[0] < line && line <= t.map[1]);
  if (!owner) return "text";
  if (owner.type === "html_block") return owner.content.startsWith("<!--") ? "comment" : "html";
  return owner.type === "fence" && owner.map[0] === line - 1 && owner.info.trim() === "swimlane" ? `block ${line}-${owner.map[1]}` : "code";
}

/** What the finder makes of a document: for each block its line, and "drawn" or the sentence that tells it with its place */
function found(doc) {
  return findSwimlaneBlocks(doc).map((b) => {
    if (!b.problem) return [b.startLine, "drawn"];
    const sentence = Object.keys(SENTENCES).find((word) => SENTENCES[word].test(b.problem.message)) ?? b.problem.message;
    return [b.startLine, sentence, `${b.problem.line}:${b.problem.column}`];
  });
}

const BLOCK = "~~~swimlane\nA = L\n~~~";

// [name, document, the line that looks like a block, how each version reads it, what the finder tells]
const SHAPES = [
  // The mark is the quote's to 15.0: the paragraph ends, and the tag starts HTML that holds the fence. To 15.2, as to
  // CommonMark, the line goes on with the paragraph, and so does the tag
  ["a mark behind four spaces below a quote's paragraph, then a tag alone", `> x\n    >\n</pre>\n${BLOCK}`, 4, { "15.0": "html", "15.2": "block 4-6" }, [[4, "spaces", "2:5"]]],
  ["a mark behind a tab below a quote's paragraph, then a tag alone", `> x\n\t>\n</pre>\n${BLOCK}`, 4, { "15.0": "html", "15.2": "block 4-6" }, [[4, "tab", "2:1"]]],
  // After the quote's blank line the mark still goes on with the quote to 15.0, and the tag with its paragraph; to
  // 15.2 the line is indented code, and the tag starts HTML
  ["a mark behind a tab below a quote's blank line, then a tag alone", `> x\n>\n\t> y\n</pre>\n${BLOCK}`, 5, { "15.0": "block 5-7", "15.2": "html" }, [[5, "html", "5:1"]]],
  // Both show a block, with other lines: to 15.2 the third line ends the quote and the block
  ["a line of a block with its mark behind four spaces", "> ~~~swimlane\n> A = L\n    > A: x\n> ~~~", 1, { "15.0": "block 1-4", "15.2": "block 1-2" }, [[1, "spaces", "3:5"]]],
  ["a fence with its mark behind four spaces below a quote's paragraph", "> x\n    > ~~~swimlane\n    > A = L\n    > ~~~", 2, { "15.0": "block 2-4", "15.2": "text" }, [[2, "lazy", "2:7"]]],
  // 15.0 takes the definition away at once, so the tag follows no paragraph and starts HTML; to 15.2 the tag is a
  // paragraph, which the fence ends
  ["a tag alone below a link reference definition", `[a]: /u\n</span>\n${BLOCK}`, 3, { "15.0": "html", "15.2": "block 3-5" }, [[3, "html", "3:1"]]],
  // Neither shows a block: 15.0 shows the line as text in the HTML of the tag; to 15.2 the comment ends the tag's
  // paragraph and hides the line
  ["a tag alone and a comment below a link reference definition", `[a]: /u\n</span>\n<!--\n${BLOCK}\n-->`, 4, { "15.0": "html", "15.2": "comment" }, [[4, "html", "4:1"]]],
  // An item numbered other than 1 starts a list right after a definition to 15.0; to 15.2 it goes on with a paragraph
  ["an item numbered other than 1 below a link reference definition", "[a]: /u\n10. ~~~swimlane\n    A = L\n    ~~~", 2, { "15.0": "block 2-4", "15.2": "text" }, [[2, "number", "2:5"]]],
  // An ideographic space is a blank behind a tag to 15.0 alone
  ["a space that is no blank behind a tag alone", `</span>\u3000\n${BLOCK}`, 2, { "15.0": "html", "15.2": "block 2-4" }, [[2, "html", "2:1"]]],
];

for (const [name, doc, line, shown, told] of SHAPES) {
  test(`a block that readers take differently is told, not drawn: ${name}`, () => {
    assert.deepEqual(found(doc), told);
    assert.equal(findSwimlaneBlocks(doc)[0].source, "");
    if (VERSION in shown) assert.equal(reads(doc, line), shown[VERSION], `markdown-it ${VERSION}`);
  });
}

test("each of these shapes is one on which markdown-it 15.0 and 15.2 differ", () => {
  for (const [name, , , shown] of SHAPES) assert.notEqual(shown["15.0"], shown["15.2"], name);
});

test("without the line that readers take differently, the block is drawn", () => {
  assert.deepEqual(found(`> x\n</pre>\n${BLOCK}`), [[3, "drawn"]]);
  assert.deepEqual(found(`[a]: /u\n\n</span>\n\n${BLOCK}`), [[5, "drawn"]]);
  assert.deepEqual(found("> ~~~swimlane\n> A = L\n   > A: x\n> ~~~"), [[1, "drawn"]]);
});

// The image link of a block, where taking it into the block's list item would move what follows for one reader alone

/** The paragraphs of a document with how deep each stands, as the loaded markdown-it reads it */
const paragraphs = (doc) => {
  const tokens = new MarkdownIt({ html: true }).parse(doc, {});
  return tokens.flatMap((t, k) => (t.type === "paragraph_open" ? [`${tokens[k + 1].content} at ${t.level}`] : []));
};

test("an image link is not taken into its block's list item where the text below a link reference definition would follow it there for one reader", () => {
  // In the item, the definition begins a paragraph that the text goes on with, to CommonMark and markdown-it 15.2; to
  // 15.0 the definition is gone at once and the text stands outside the item, as it does for all before the sync
  const region = "<!-- suiren:begin old -->\n![old](diagrams/old.svg)\n<!-- suiren:end -->";
  const doc = `- ~~~swimlane flow\n  A = L\n  ~~~\n${region}\n  [a]: /u\ntext\n`;
  const synced = syncMarkdownImages(doc);
  assert.deepEqual(paragraphs(doc).filter((p) => p.startsWith("text")), ["text at 0"]);
  assert.deepEqual(paragraphs(synced.markdown).filter((p) => p.startsWith("text")), ["text at 0"]);
  assert.equal(synced.markdown, doc.replace(region, region.replaceAll("old", "flow")));
  assert.deepEqual([synced.errors, synced.images.map((i) => i.path)], [[], ["diagrams/flow.svg"]]);
  assert.equal(syncMarkdownImages(synced.markdown).markdown, synced.markdown);
});

test("an image link is taken into its block's list item where nothing follows the definition in its paragraph", () => {
  const doc = "- ~~~swimlane flow\n  A = L\n  ~~~\n<!-- suiren:begin old -->\n![old](diagrams/old.svg)\n<!-- suiren:end -->\n  [a]: /u\n\ntext\n";
  const lines = ["  <!-- suiren:begin flow -->", "  ![flow](diagrams/flow.svg)", "  <!-- suiren:end -->"];
  assert.equal(syncMarkdownImages(doc).markdown, `- ~~~swimlane flow\n  A = L\n  ~~~\n${lines.join("\n")}\n  [a]: /u\n\ntext\n`);
});
