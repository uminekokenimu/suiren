/**
 * Swimlane blocks where a Markdown reader finds them (DD-107): in quotes and
 * list items, after a byte order mark; what the finder cannot read surely,
 * told; the drawing and the image link written inside the block's
 * containers; the command's check and sync on such documents.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findSwimlaneBlocks, renderMarkdown, syncMarkdownImages } from "../dist/index.js";
import { run, watchFiles } from "../dist/cli.js";
import MarkdownIt from "markdown-it";
import { markdownItSuiren } from "../dist/markdown-it.js";
import { remarkSuiren } from "../dist/remark.js";
import { rng } from "./generators.js";
import { japaneseProblems } from "./japanese.js";

const brief = (markdown) => findSwimlaneBlocks(markdown).map((b) => (b.problem ? `${b.startLine}: problem at ${b.problem.line}:${b.problem.column}` : `${b.startLine}-${b.endLine}: ${JSON.stringify(b.source)} ${JSON.stringify(b.offsets)}`));

describe("findSwimlaneBlocks in quotes and list items (DD-107)", () => {
  it("finds the blocks of the review: in a quote, in a nested list item, in an item '10.'", () => {
    assert.deepStrictEqual(brief("> ```swimlane\n> A = L\n> A: X --> A: Y\n> ```"), ['1-4: "A = L\\nA: X --> A: Y" [2,2,2]']);
    assert.deepStrictEqual(brief("- a\n  - b\n\n    ```swimlane\n    A = L\n    ```"), ['4-6: "A = L" [4,4]']);
    assert.deepStrictEqual(brief("10. step\n\n    ```swimlane\n    A = L\n    ```"), ['3-5: "A = L" [4,4]']);
  });

  it("reads quotes and items in each other, a quote's mark without its space, and a blank line in an item", () => {
    assert.deepStrictEqual(brief("> - ```swimlane\n>   A = L\n>\n>   A: X\n>   ```"), ['1-5: "A = L\\n\\nA: X" [4,1,4,4]']);
    assert.deepStrictEqual(brief("1. > ```swimlane\n   >A = L\n   > ```"), ['1-3: "A = L" [4,5]']);
    assert.deepStrictEqual(brief("- x\n\n  ```swimlane\n  A = L\n\n  A: X\n  ```"), ['3-7: "A = L\\n\\nA: X" [2,0,2,2]']);
  });

  it("ends a block with its container: a line without the quote's mark, or less indented than the item", () => {
    assert.deepStrictEqual(brief("> ```swimlane\n> A = L\nA: X\n> ```"), ['1-2: "A = L" [2,2]']);
    assert.deepStrictEqual(brief("- ```swimlane\n  A = L\nA: X"), ['1-2: "A = L" [2,2]']);
  });

  it("does not take a fence inside code, or a paragraph's lazy line, or a list marker that cannot interrupt a paragraph, for a block", () => {
    assert.deepStrictEqual(brief("    ```swimlane\n    A = L\n    ```"), []);
    assert.deepStrictEqual(brief("````md\n> ```swimlane\n> A = L\n> ```\n````"), []);
    // Lazy: the line goes on with the quote's paragraph, and Markdown shows it as text; that is told
    assert.deepStrictEqual(brief("> Text\n    ```swimlane\nA = L"), ["2: problem at 2:5"]);
    assert.match(findSwimlaneBlocks("> Text\n    ```swimlane")[0].problem.message, /text to Markdown/);
    // "2." cannot interrupt a paragraph: the fence after it is no block in a list item, but the paragraph goes on
    assert.deepStrictEqual(brief("Text\n2. ```swimlane\nA = L\n```"), ["2: problem at 2:4"]);
  });

  it("counts a tab to the next stop of 4, and takes a tab across a container's column in part, as CommonMark does", () => {
    // What is left of the tab stays in the line: whitespace, at the document's columns
    const markdown = "1. a\n\n   ```swimlane\n\t  A = L\n   ```\n\n```swimlane\nA = L\n```";
    // A tab in the marks a list item's line goes on with is counted differently by the readers: told
    assert.deepStrictEqual(brief(markdown), ["3: problem at 4:1", '7-9: "A = L" [0,0]']);
    assert.deepStrictEqual(syncMarkdownImages(markdown).images.map((i) => i.path), ["diagrams/diagram-1.svg"]);
    // A tab after a list marker on the fence's own line is read: "-" and a tab put the content at column 4, "1." and a tab too
    assert.deepStrictEqual(brief("-\t```swimlane\n    A = L\n    ```"), ['1-3: "A = L" [4,4]']);
    assert.deepStrictEqual(brief("1.\t```swimlane\n    A = L\n    ```"), ['1-3: "A = L" [4,4]']);
    // A tab after ">" gives the marker one column: a line ">" and a tab goes on with the quote and its block
    const quoted = "> ```swimlane\n> A = A\n> B = B\n>\t\n> A: x --> B: y\n> ```\n\nAfter.\n";
    assert.deepStrictEqual(brief(quoted), ['1-6: "A = A\\nB = B\\n\\t\\nA: x --> B: y" [2,2,1,2,2]']);
    assert.deepStrictEqual(syncMarkdownImages(quoted).errors, []);
    assert.deepStrictEqual(brief(">\t```swimlane\n>\tX = X\n>\t```\n"), ['1-3: "X = X" [2,2]']);
    // A tab in the indentation of a line that goes on with a list item: told
    assert.deepStrictEqual(brief("-\t```swimlane\n\tA = L\n    ```"), ["1: problem at 2:1"]);
  });

  it("counts what is left of a tab after '>' as spaces before a heading or a break, which ends the quote (DD-107)", () => {
    // ">", a tab, and "#" is a heading, "* * *" and "---" breaks: no paragraph, so "</pre>" (no lazy line) opens an HTML
    // block that holds the fence, as markdown-it reads it: the fence is text there, and told
    assert.deepStrictEqual(brief(">\t#\n</pre>\n```swimlane"), ["3: problem at 3:1"]);
    assert.deepStrictEqual(brief(">\t * * *\n</script>\n>    ```swimlane"), ["3: problem at 3:6"]);
    assert.deepStrictEqual(brief(">\t ---\n</pre>\n-    ```swimlane"), ["3: problem at 3:6"]);
    assert.match(findSwimlaneBlocks(">\t#\n</pre>\n```swimlane")[0].problem.message, /text to Markdown/);
    // Before text, the line is a paragraph and the fence after "</pre>" is a block
    assert.deepStrictEqual(brief(">\tx\n</pre>\n```swimlane\nA = L\n```"), ['3-5: "A = L" [0,0]']);
  });

  it("reads a tab that is part of a line inside the block as the diagram's text, as a file has it (DD-107)", () => {
    const source = "A = One\nA: (S) --> {\n\ty\n} --> A: End";
    for (const [first, further] of [["", ""], ["> ", "> "], ["- ", "  "], ["1. > ", "   > "]]) {
      const lines = ["```swimlane", ...source.split("\n"), "```"];
      const doc = lines.map((line, k) => (k === 0 ? first : further) + line).join("\n");
      const [block] = findSwimlaneBlocks(doc);
      assert.deepStrictEqual([block.problem, block.source], [undefined, source], JSON.stringify(doc));
      assert.deepStrictEqual(syncMarkdownImages(doc).errors, [], JSON.stringify(doc));
    }
    // Four spaces or a tab before a ">" are text too where the block stands in no quote
    for (const line of ["    > y", "\t> y"]) assert.deepStrictEqual(brief(`\`\`\`swimlane\nA = L\n${line}\n\`\`\``), [`1-4: ${JSON.stringify(`A = L\n${line}`)} [0,0,0]`]);
  });

  it("names the line of what leaves a block unread, and a tab only where there is one (DD-107)", () => {
    const told = (doc) => findSwimlaneBlocks(doc).map((b) => [b.problem.line, b.problem.column, /^A tab in the indentation/.test(b.problem.message) ? "tab" : /4 spaces or more/.test(b.problem.message) ? "spaces" : b.problem.message]);
    assert.deepStrictEqual(told("Text\n\n- ```swimlane\n  A = L\n\tA: x\n  ```"), [[5, 1, "tab"]]);
    assert.deepStrictEqual(told("> ```swimlane\n> A = L\n    > y\n> ```"), [[3, 5, "spaces"]]);
    // Before the block: the mark that the two readers take differently
    assert.deepStrictEqual(told(`> x\n\t>\n</pre>\n~~~swimlane\nA = L\n~~~`), [[2, 1, "tab"]]);
    assert.deepStrictEqual(told(`> x\n    >\n</pre>\n~~~swimlane\nA = L\n~~~`), [[2, 5, "spaces"]]);
    assert.match(findSwimlaneBlocks("> x\n    >\n</pre>\n~~~swimlane\nA = L\n~~~", { locale: "ja" })[0].problem.message, /4 文字以上の空白/);
  });

  const FENCE = "~~~swimlane\nA = L\n~~~";
  /** The blocks as [line, drawn or told with which message] */
  const read = (text) => findSwimlaneBlocks(text).map((b) => [b.startLine, b.problem?.message.replace(/^This swimlane block is text.*/, "text").replace(/^A tab in the indentation.*/, "tab").replace(/^A mark of Markdown stands behind 4 spaces.*/, "spaces") ?? "drawn"]);

  it("ends a paragraph at a setext underline of any length, which makes it a heading, so the HTML after it holds the fence (DD-107)", () => {
    for (const underline of ["-", "--", "=", "===", "   ===", "== ", "=\t"]) assert.deepStrictEqual(read(`word\n${underline}\n</pre>\n${FENCE}`), [[4, "text"]], underline);
    assert.deepStrictEqual(read(`> word\n> ==\n> </pre>\n> ${FENCE.replaceAll("\n", "\n> ")}`), [[4, "text"]]);
    assert.deepStrictEqual(read(`- word\n  --\n</pre>\n${FENCE}`), [[4, "text"]]);
    // An item numbered other than 1 interrupts a heading, not a paragraph
    assert.deepStrictEqual(read("word\n==\n2. ~~~swimlane\n   A = L\n   ~~~"), [[3, "drawn"]]);
  });

  it("ends a table where readers end it, so the HTML after it holds the fence, and any list item after it is one (DD-107)", () => {
    const fence = "~~~swimlane\nA = L\n~~~";
    const kind = (text) => findSwimlaneBlocks(text).map((b) => (b.problem ? (/HTML block/.test(b.problem.message) ? "html" : "told") : "block"));
    for (const end of ["  -", "    code", "\u3000\n\ntext\n==="]) assert.deepStrictEqual(kind(`a | b\n--|--\n${end}\n</pre>\n${fence}`), ["html"], end);
    // A row is no end, and a line outside the table's list item or quote is
    assert.deepStrictEqual(kind(`a | b\n--|--\n</pre>\n${fence}`), ["block"]);
    assert.deepStrictEqual(kind(`- x\n\n  a | b\n  --|--\n</pre>\n${fence}`), ["html"]);
    assert.deepStrictEqual(kind(`> a | b\n> --|--\n</pre>\n${fence}`), ["html"]);
    // An item that may not interrupt a paragraph ends a table
    assert.deepStrictEqual(kind("a | b\n--|--\n2. ~~~swimlane\n   A = L\n   ~~~"), ["block"]);
  });

  it("tells a block after a mark behind a tab while HTML is open in a quote, which some readers read on there (DD-107)", () => {
    const block = "> ~~~swimlane\n> A = L\n> ~~~";
    for (const [open, mark] of [["<script>", "\t>"], ["<!--", "    >"], ["<pre>", "\t> x"]]) {
      const [found] = findSwimlaneBlocks(`> ${open}\n${mark}\n${block}`);
      assert.match(found.problem.message, mark.includes("\t") ? /A tab in the indentation/ : /4 spaces or more/, open);
    }
    // The HTML ended before the block, for them too
    assert.ok(!findSwimlaneBlocks(`> <!--\n\t>\n> -->\n${block}`)[0].problem);
    assert.ok(!findSwimlaneBlocks(`> <div>\n\t> x\n>\n${block}`)[0].problem);
  });

  it("takes no underline where there is none: a lazy line, too much indentation, other characters, a definition, a table (DD-107)", () => {
    for (const start of ["> word\n===", "- word\n===", "word\n    ===", "word\n== =", "word\n=-", "[a]: /u\n===", "a | b\n--|--\n==", "==="]) {
      const line = start.split("\n").length + 2;
      assert.deepStrictEqual(read(`${start}\n</pre>\n${FENCE}`), [[line, "drawn"]], start);
    }
  });

  it("tells a block after a link reference definition and a line that is one HTML tag, which some readers read as HTML that holds the fence (DD-107)", () => {
    const definitions = ["[a]: /u", "[a]:\n/u", "[a]: <u v>", '[a]: /u "t"', "[a]: /u\n't'", "[a]: /u (t\nt)", "[a\nb]: /u", "[a]: /u\n[b]: /v", "[a]: /u\n    code"];
    for (const start of definitions) for (const tag of ["</span>", "<span>"]) {
      assert.deepStrictEqual(read(`${start}\n${tag}\n${FENCE}`), [[start.split("\n").length + 2, "text"]], start);
      // A blank line ends the HTML, and one before the tag makes the readers alike
      assert.deepStrictEqual(read(`${start}\n${tag}\n\n${FENCE}`), [[start.split("\n").length + 3, "drawn"]], start);
    }
    assert.deepStrictEqual(read(`> [a]: /u\n> </span>\n> ${FENCE.replaceAll("\n", "\n> ")}`), [[3, "text"]]);
    assert.match(findSwimlaneBlocks(`[a]: /u\n</span>\n${FENCE}`)[0].problem.message, /it stands in an HTML block, .*put a blank line before it$/);
    // Text before the tag, and lines that are no definition: a paragraph that the tag goes on with
    for (const start of ["[a]: /u\ntext", "text\n[a]: /u", "[a]:", "[]: /u", "[a]: /u x", '[a]: /u "t" x', "[a[b]: /u", "[a]: <u", "[a]: javascript:x"]) assert.deepStrictEqual(read(`${start}\n</span>\n${FENCE}`), [[start.split("\n").length + 2, "drawn"]], start);
    // The text after a definition may be a heading; so may a line that only looks like one
    for (const start of ["[a]: /u\ntext\n===", '[a]: /u "t" x\n===']) assert.deepStrictEqual(read(`${start}\n</pre>\n${FENCE}`), [[start.split("\n").length + 2, "text"]], start);
    // An image region in such HTML is none: the block before it gets its own
    const image = "<!-- suiren:begin x -->\n![x](diagrams/x.svg)\n<!-- suiren:end -->";
    const synced = syncMarkdownImages(`${FENCE.replace("swimlane", "swimlane x")}\n\n[a]: /u\n</span>\n${image}`).markdown;
    assert.strictEqual(synced, `${FENCE.replace("swimlane", "swimlane x")}\n\n${image}\n\n[a]: /u\n</span>\n${image}`);
    assert.strictEqual(syncMarkdownImages(synced).markdown, synced);
  });

  it("tells a block after a link reference definition where one reader has it in code that the other has not, naming the definition (DD-107)", () => {
    // The HTML of the one ends at the blank line, and the first block's closing fence then opens code that holds the second
    const blocks = findSwimlaneBlocks("[a]: /u\n</span>\n~~~swimlane\nA = L\n\n~~~\n\n~~~swimlane\nA = L\n~~~");
    assert.deepStrictEqual(blocks.map((b) => [b.startLine, b.problem?.column]), [[3, 1], [8, 1]]);
    assert.match(blocks[1].problem.message, /after a link reference definition above it .*put a blank line after the definition$/);
  });

  it("takes spaces and tabs alone for blank: a line of U+3000, U+00A0, or U+2003 is text (DD-107)", () => {
    for (const wide of ["\u3000", "\u00A0", "\u2003", " \u3000\t"]) {
      const name = JSON.stringify(wide);
      // It ends no HTML block, and starts a paragraph that a lone tag goes on with
      assert.deepStrictEqual(read(`<div>\n${wide}\n${FENCE}`), [[3, "text"]], name);
      assert.deepStrictEqual(read(`text\n${wide}\n</span>\n${FENCE}`), [[4, "drawn"]], name);
      assert.deepStrictEqual(read(`${wide}\n</span>\n${FENCE}`), [[3, "drawn"]], name);
      // An item that holds it is not empty, a fence with it behind does not close, and an underline is not one
      assert.deepStrictEqual(read(`text\n- ${wide}\n</span>\n${FENCE}`), [[4, "drawn"]], name);
      assert.strictEqual(findSwimlaneBlocks(`${FENCE}${wide}\nA: X`)[0].endLine, 4, name);
      assert.deepStrictEqual(read(`text\n${wide}===\n</pre>\n${FENCE}`), [[4, "drawn"]], name);
      // The word after the fence ends at any space, as in markdown-it
      assert.strictEqual(findSwimlaneBlocks(FENCE.replace("swimlane", `swimlane${wide}a`))[0].name, "a", name);
      // The sync takes no such line away: a region after it is not right after the block
      const doc = `~~~swimlane a\nA = L\n~~~\n${wide}\n<!-- suiren:begin old -->\n![old](diagrams/old.svg)\n<!-- suiren:end -->`;
      const synced = syncMarkdownImages(doc).markdown;
      assert.strictEqual(synced, doc.replace(`~~~\n${wide}`, `~~~\n\n<!-- suiren:begin a -->\n![a](diagrams/a.svg)\n<!-- suiren:end -->\n${wide}`), name);
      assert.strictEqual(syncMarkdownImages(synced).markdown, synced, name);
    }
  });

  it("tells a block after a quote's paragraph and a mark behind a tab, where the readers differ on what holds the fence (DD-107)", () => {
    for (const start of ["> x\n\t>", "> x\n    >", "> x\n\t> ---", ">>word\n\t*", "> > x\n\t1. y"]) assert.deepStrictEqual(read(`${start}\n</pre>\n${FENCE}`), [[4, start.includes("\t") ? "tab" : "spaces"]], start);
    // Up to the blank line that ends the HTML of the one reader; and only where they differ
    assert.deepStrictEqual(read(`> x\n\t>\n</pre>\n\n${FENCE}`), [[5, "drawn"]]);
    for (const start of ["> x\n\t>", "> x\n\t>\ntext\n</pre>", "> x\n\t> y\n</pre>", "> x\n\t*\n</pre>"]) assert.deepStrictEqual(read(`${start}\n${FENCE}`), [[start.split("\n").length + 1, "drawn"]], start);
  });

  it("reads a chain of marks behind tabs to its end, as both readers do (DD-107)", () => {
    // The last mark has text: a paragraph that the tag goes on with, for both
    for (const chain of ["\t>\n\t> y", "    >\n    > y", "\t> ===\n\t> y", "\t>\n\t> y\n\t> z"]) {
      assert.deepStrictEqual(read(`> x\n${chain}\n</pre>\n${FENCE}`), [[chain.split("\n").length + 3, "drawn"]], chain);
    }
    // For markdown-it the marks hold a script or a fence, and the tag after them starts HTML that holds the block
    for (const chain of ["\t> <script>", "\t> ~~~\n\t> ~~~", "\t> # y", "\t> y\n\t>"]) {
      assert.deepStrictEqual(read(`> x\n${chain}\n</pre>\n${FENCE}`), [[chain.split("\n").length + 3, "tab"]], chain);
    }
  });

  it("draws no block after a random chain of marks that markdown-it does not have, and misses none (DD-107)", () => {
    const heads = ["> x", "> x", "> > x", "- > x", ">x", "> - x"];
    const further = ["\t>", "\t>", "    >", "\t> y", "\t> y", "    > y", "</pre>", "</pre>", "<span>", "word", ">", "> z", "\t> </pre>", "\t> # h", "\t> - i", "\t> ===", "\t>> q", "> > w", "===", "\t> ~~~", "\t*", "[a]: /u", "\t> <script>", "", "- k", "\ttext"];
    const md = new MarkdownIt({ html: true });
    // Blocks that the loaded markdown-it shows and that are told: because readers read a line above them differently
    // (the error names that line, with the sentence for a mark behind a tab or behind four spaces), or for another cause
    const told = { differently: 0, otherwise: 0 };
    for (let seed = 1; seed <= 5000; seed++) {
      const r = rng(seed);
      const pick = (list) => list[Math.floor(r() * list.length)];
      const lines = [pick(heads)];
      for (let k = 1 + Math.floor(r() * 6); k > 0; k--) lines.push(pick(further));
      const doc = `${lines.join("\n")}\n${FENCE}`;
      const theirs = md.parse(doc, {}).filter((t) => t.type === "fence" && t.info === "swimlane").map((t) => t.map[0] + 1);
      const found = findSwimlaneBlocks(doc);
      const drawn = found.filter((b) => !b.problem).map((b) => b.startLine);
      assert.ok(drawn.every((line) => theirs.includes(line)), `seed ${seed}: drawn, but not there: ${JSON.stringify(doc)}`);
      assert.ok(theirs.every((line) => found.some((b) => b.startLine === line)), `seed ${seed}: neither drawn nor told: ${JSON.stringify(doc)}`);
      for (const line of theirs.filter((line) => !drawn.includes(line))) {
        const { message, line: at, column } = found.find((b) => b.startLine === line).problem;
        const before = lines[at - 1]?.slice(0, column - 1);
        if (/^A tab in the indentation/.test(message)) assert.strictEqual(lines[at - 1]?.[column - 1], "\t", `seed ${seed}: no tab at ${at}:${column}: ${JSON.stringify(doc)}`);
        else if (/^A mark of Markdown stands behind 4 spaces/.test(message)) assert.match(before, / {4}$/, `seed ${seed}: no four spaces before ${at}:${column}: ${JSON.stringify(doc)}`);
        else {
          told.otherwise++;
          continue;
        }
        assert.ok(at < line, `seed ${seed}: told at line ${at}, not above the block: ${JSON.stringify(doc)}`);
        told.differently++;
      }
    }
    // How many are told because readers differ follows the reader that is loaded. One that takes a ">" behind a tab for
    // the mark of the quote above it (markdown-it up to 15.0) is the second reading of the finder itself: what it shows
    // is told for no such line. One that reads the mark as CommonMark does (markdown-it 15.2) shows some 280 blocks
    // where the other shows none: those are told
    const takesMark = md.parse("> x\n\t>\n</pre>\n~~~\n~~~", {}).every((t) => t.type !== "fence");
    if (takesMark) assert.strictEqual(told.differently, 0, `${told.differently} blocks told because readers differ`);
    else assert.ok(told.differently > 0, "no block told because readers differ");
    // The others: those that CommonMark reads otherwise than the loaded reader
    assert.ok(told.otherwise <= 20, `${told.otherwise} blocks told for another cause`);
  });

  it("takes an underline below lazy lines that look like a table (DD-107)", () => {
    assert.deepStrictEqual(read(`- text\na | b\n--|--\n  -\n<span>\n${FENCE}`), [[6, "text"]]);
  });

  it("does not lose the first block after a byte order mark", () => {
    assert.deepStrictEqual(brief("﻿```swimlane\nA = L\n```"), ['1-3: "A = L" [0,0]']);
  });
});

describe("writing inside the containers of a block (DD-107)", () => {
  const QUOTE = "> Note:\n>\n> ```swimlane\n> A = L\n> A: (X) --> A: ((Y))\n> ```\nAfter.";

  it("puts the image link inside the quote or the list item, and finds it there next time", () => {
    const synced = syncMarkdownImages(QUOTE);
    assert.strictEqual(synced.markdown, "> Note:\n>\n> ```swimlane\n> A = L\n> A: (X) --> A: ((Y))\n> ```\n> <!-- suiren:begin diagram-1 -->\n> ![diagram-1](diagrams/diagram-1.svg)\n> <!-- suiren:end -->\nAfter.");
    assert.strictEqual(syncMarkdownImages(synced.markdown).markdown, synced.markdown);
    const list = "1. Step\n\n   - ```swimlane flow\n     A = L\n     ```\n2. Next";
    const linked = syncMarkdownImages(list).markdown;
    assert.strictEqual(linked, "1. Step\n\n   - ```swimlane flow\n     A = L\n     ```\n     <!-- suiren:begin flow -->\n     ![flow](diagrams/flow.svg)\n     <!-- suiren:end -->\n2. Next");
    assert.strictEqual(syncMarkdownImages(linked).markdown, linked);
  });

  it("keeps a byte order mark in a document written back", () => {
    const synced = syncMarkdownImages("﻿```swimlane\nA = L\n```\n");
    assert.strictEqual(synced.images.length, 1);
    assert.ok(synced.markdown.startsWith("﻿```swimlane\nA = L\n```\n\n<!-- suiren:begin diagram-1 -->"));
  });

  it("links no block without a closing fence, and says why", () => {
    const { markdown, images, errors } = syncMarkdownImages("> ```swimlane\n> A = L\n\nText");
    assert.strictEqual(markdown, "> ```swimlane\n> A = L\n\nText");
    assert.deepStrictEqual(images, []);
    assert.deepStrictEqual(errors.map((e) => [e.line, e.column]), [[1, 3]]);
    assert.match(errors[0].message, /no closing fence/);
  });

  it("draws a block in a quote with the quote's marks on every line, and ends the drawing before the next line", () => {
    const html = renderMarkdown(QUOTE);
    const lines = html.split("\n");
    const drawn = lines.slice(2, lines.lastIndexOf(">"));
    assert.ok(drawn.length > 10 && drawn.every((line) => line.startsWith("> ")), "every line of the drawing in the quote");
    assert.match(drawn[0], /^> <div class="suiren-diagram-block">/);
    assert.deepStrictEqual(lines.slice(-2), [">", "After."]);
    // An error in a list item, with the item's marks and the document's place
    const broken = renderMarkdown("- ```swimlane\n  A = L\n  A: X --> Q: Y\n  ```");
    assert.match(broken, /^- <p class="suiren-error">.*\(line 3, column 12\).*\n\n  ```swimlane\n  A = L\n/);
  });
});

describe("the command on blocks in quotes and list items (DD-107)", () => {
  let dir;
  before(() => (dir = mkdtempSync(join(tmpdir(), "suiren-blocks-"))));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = (...args) => {
    const out = [];
    const err = [];
    const code = run(args, { out: (l) => out.push(l), err: (l) => err.push(l), write: (t) => out.push(t) }, "0.0.0");
    return { code, out, err };
  };

  it("checks a block in a quote at the document's places, and fails on a line that only looks like a block", () => {
    const file = join(dir, "quote.md");
    writeFileSync(file, "> Note:\n>\n> ```swimlane\n> A = L\n> A: X -> A: Y\n> ```\n");
    const report = JSON.parse(cli("check", "--json", file).out.join("\n"));
    const arrow = report.find((f) => f.kind === "looks-like-arrow");
    assert.deepStrictEqual([arrow.line, arrow.column], [5, 3]);
    assert.deepStrictEqual(arrow.fixes[0].edits, [{ line: 5, column: 8, endLine: 5, endColumn: 10, text: "-->" }]);
    assert.strictEqual(cli("check", file).code, 1);
    writeFileSync(file, "Text\n    ```swimlane\nA = L\n");
    const told = cli("check", file);
    assert.strictEqual(told.code, 1);
    assert.match(told.err[0], /quote\.md:2:5: This swimlane block is text to Markdown/);
  });

  it("finds the first block of a file with a byte order mark, and keeps the mark", () => {
    const file = join(dir, "bom.md");
    writeFileSync(file, "﻿```swimlane\nA = L\nA: (X) --> A: ((Y))\n```\n");
    assert.deepStrictEqual(cli("markdown", file).out, [`${file}: 1 diagram, updated diagrams/bom-1.svg, bom.md`]);
    assert.ok(readFileSync(file, "utf8").startsWith("﻿```swimlane"));
  });
});

describe("HTML blocks around swimlane blocks (DD-107)", () => {
  it("hides a block in a comment that runs over blank lines, or in a script, without a word", () => {
    assert.deepStrictEqual(brief("Intro\n\n<!--\nOld version:\n\n```swimlane\nA = L\nA: X\n```\n\n-->\n"), []);
    assert.deepStrictEqual(brief("<script>\n```swimlane\nA = L\n```\n</script>"), []);
    // A comment ends at its first "-->": the block after it is read again
    assert.deepStrictEqual(brief("<!-- old -->\n```swimlane\nA = L\n```"), ['2-4: "A = L" [0,0]']);
  });

  it("finds a block after a blank line inside <details>, and tells one that the element's HTML takes in", () => {
    assert.deepStrictEqual(brief("<details>\n<summary>Flow</summary>\n\n```swimlane\nA = L\n```\n\n</details>"), ['4-6: "A = L" [0,0]']);
    const taken = findSwimlaneBlocks("<details>\n```swimlane\nA = L\n```\n</details>");
    assert.deepStrictEqual(taken.map((b) => [b.startLine, b.problem?.line, b.problem?.column]), [[2, 2, 1]]);
    assert.match(taken[0].problem.message, /HTML block/);
    // An inline tag alone on a line does not interrupt a paragraph, nor take a fence in
    assert.deepStrictEqual(brief("Text\n<span>\n```swimlane\nA = L\n```"), ['3-5: "A = L" [0,0]']);
  });

  it("keeps the sync's own markers working next to blocks, and pairs each region's markers", () => {
    const linked = syncMarkdownImages("```swimlane a\nA = L\n```\n```swimlane b\nA = L\n```\n").markdown;
    assert.deepStrictEqual(findSwimlaneBlocks(linked).map((b) => b.name), ["a", "b"]);
    assert.strictEqual(syncMarkdownImages(linked).markdown, linked);
    // A begin marker without an end does not take the next region's end
    const unended = "- <!-- suiren:begin x -->\n\n```swimlane\nA = L\n```\n";
    const once = syncMarkdownImages(unended).markdown;
    assert.strictEqual(syncMarkdownImages(once).markdown, once);
    // A region never holds a block: markers around one are no region, and the block stays
    const around = "<!-- suiren:begin diagram-1 -->\n\n```swimlane\nA = L\n```\n<!-- suiren:end -->\n";
    assert.strictEqual(findSwimlaneBlocks(syncMarkdownImages(around).markdown).length, 1);
    // Markers inside a comment are none
    const commented = "<!--\n<!-- suiren:begin a -->\n![a](diagrams/a.svg)\n<!-- suiren:end -->\n\n-->\n```swimlane a\nA = L\n```\n";
    assert.match(syncMarkdownImages(commented).markdown, /```\n\n<!-- suiren:begin a -->\n!\[a\]\(diagrams\/a\.svg\)\n<!-- suiren:end -->\n$/);
  });

  it("leaves a line that only looks like a block as it is when drawing, and tells it in the check", () => {
    const text = "<details>\n```swimlane\nA = L\n```\n</details>\n";
    assert.strictEqual(renderMarkdown(text), text);
    assert.deepStrictEqual(syncMarkdownImages(text).errors.map((e) => e.line), [2]);
  });
});

describe("the image sync: a reason that is true, one region per block, one image per name (DD-107)", () => {
  it("says that an item numbered other than 1 cannot interrupt a paragraph, in both languages", () => {
    const text = "para\n2. ```swimlane\n   A = A\n   ```";
    assert.match(findSwimlaneBlocks(text)[0].problem.message, /numbered other than 1 cannot interrupt the paragraph/);
    assert.match(findSwimlaneBlocks(text, { locale: "ja" })[0].problem.message, /1 以外の番号で始まるリスト項目は段落を中断できない/);
    // A fence indented too far after a paragraph keeps its own reason
    assert.match(findSwimlaneBlocks("para\n    ```swimlane")[0].problem.message, /fence stands at most 3 spaces/);
  });

  it("gives a region named after one block to that block, not to another block it follows; a second run changes nothing", () => {
    const text = "```swimlane a\nX = X\nX: s\n```\n\n```swimlane b\nX = X\nX: t\n```\n<!-- suiren:begin a -->\n![a](diagrams/a.svg)\n<!-- suiren:end -->\n";
    const synced = syncMarkdownImages(text).markdown;
    assert.deepStrictEqual([...synced.matchAll(/suiren:begin (\w+)/g)].map((m) => m[1]), ["b", "a"]);
    assert.strictEqual(syncMarkdownImages(synced).markdown, synced);
  });

  it("writes a new region before a later block's own region that stands right after an earlier block, every marker with its partner", () => {
    // The earlier block's new region and the later block's region rewritten start at one line: the region is rewritten first
    const text = "```swimlane\nA = L\n```\n<!-- suiren:begin n1 -->\n![n](diagrams/n1.svg)\n<!-- suiren:end -->\n```swimlane n1\nA = L\n```";
    const synced = syncMarkdownImages(text).markdown;
    assert.strictEqual(synced, "```swimlane\nA = L\n```\n\n<!-- suiren:begin diagram-1 -->\n![diagram-1](diagrams/diagram-1.svg)\n<!-- suiren:end -->\n<!-- suiren:begin n1 -->\n![n1](diagrams/n1.svg)\n<!-- suiren:end -->\n```swimlane n1\nA = L\n```");
    assert.strictEqual(syncMarkdownImages(synced).markdown, synced);
  });

  it("leaves a region outside its block's list item or quote where it is when the lines after it would be read otherwise or stand deeper inside, and loses or adds no block", () => {
    const region = (first, rest = first, name = "old") => `${first}<!-- suiren:begin ${name} -->\n${rest}![${name}](diagrams/${name}.svg)\n${rest}<!-- suiren:end -->`;
    const block = (first, rest, name) => `${first}~~~swimlane ${name}\n${rest}A = L\n${rest}~~~`;
    const cases = [
      // An indented fence at the top is code; inside the item it would be a block
      [`${block("1. ", "   ", "a")}\n${region("")}\n\n${block("    ", "    ", "b")}`, `${block("1. ", "   ", "a")}\n${region("", "", "a")}\n\n${block("    ", "    ", "b")}`],
      // Indented code at the top would be the item's text
      [`${block("- ", "  ", "a")}\n\n${region("")}\n\n    npm install`, `${block("- ", "  ", "a")}\n\n${region("", "", "a")}\n\n    npm install`],
      // The other way round: without the item of the region, the block in it would be code
      [`${block("", "", "a")}\n\n${region("-   ", "    ")}\n\n${block("    ", "    ", "b")}`, `${block("", "", "a")}\n\n${region("-   ", "    ", "a")}\n\n${block("    ", "    ", "b")}\n${region("    ", "    ", "b")}`],
      // Text, HTML, a list, and a table that keep their kind and would become the item's
      ...["\n  text", "\n  <div>", "  - x", "\n  | a |\n  |---|"].map((after) => [`${block("- ", "  ", "a")}\n${region("")}\n${after}`, `${block("- ", "  ", "a")}\n${region("", "", "a")}\n${after}`]),
      // The other way round: the text of the region's item would leave it
      [`${block("", "", "a")}\n\n${region("- ", "  ")}\n\n  text`, `${block("", "", "a")}\n\n${region("- ", "  ", "a")}\n\n  text`],
      // Two lists that join keep their items as deep as they are: the region goes into the item
      [`${block("- ", "  ", "a")}\n${region("")}\n- x\n  - y`, `${block("- ", "  ", "a")}\n${region("  ", "  ", "a")}\n- x\n  - y`],
      // Lines that are read alike either way: the region goes into the item or the quote
      [`${block("- ", "  ", "a")}\n\n${region("")}\n\nText\n\n    code`, `${block("- ", "  ", "a")}\n${region("  ", "  ", "a")}\n\nText\n\n    code`],
      [`${block("> ", "> ", "a")}\n\n${region("")}\n\n    code`, `${block("> ", "> ", "a")}\n${region("> ", "> ", "a")}\n\n    code`],
    ];
    for (const [text, expected] of cases) {
      const synced = syncMarkdownImages(text).markdown;
      assert.strictEqual(synced, expected);
      assert.strictEqual(syncMarkdownImages(synced).markdown, synced);
      assert.deepStrictEqual(findSwimlaneBlocks(synced).map((b) => b.name), findSwimlaneBlocks(text).map((b) => b.name));
    }
  });

  it("writes the mark of a list item once, on the first line of a region that begins there, and a quote's on each line (DD-107)", () => {
    const block = "~~~swimlane a\nA = L\n~~~";
    const region = (first, rest) => `${first}<!-- suiren:begin a -->\n${rest}![a](diagrams/a.svg)\n${rest}<!-- suiren:end -->`;
    for (const [first, rest] of [["- ", "  "], ["1. ", "   "], ["10)  ", "     "], ["- - ", "    "], ["> - ", ">   "], ["- > ", "  > "], ["> ", "> "], ["-\t", " \t"]]) {
      const doc = `${block}\n\n${region(first, rest)}\n\n${first}after`;
      assert.strictEqual(syncMarkdownImages(doc).markdown, doc, first);
      // Three items, as a region was written before, are one again
      assert.strictEqual(syncMarkdownImages(`${block}\n\n${region(first, first)}\n\n${first}after`).markdown, doc, first);
    }
  });

  it("leaves a region taken apart by hand as it is where writing it would change or lose a line outside it, and says what to do (DD-107)", () => {
    const a = "```swimlane a\nA = L\n```\n\n";
    const [begin, link, end] = ["<!-- suiren:begin a -->", "![a](diagrams/a.svg)", "<!-- suiren:end -->"];
    const cases = [
      // Without the item of the end marker the second block would be code
      [`${begin}\n${link}\n-   ${end}`, "\n\n    ```swimlane b\n    A = L\n    ```", /lines 5 to 7\) stand in different list items or quotes.*put the three lines together/, /別々のリスト項目や引用の中/],
      // The text would leave the item of the end marker
      [`${begin}\n${link}\n- ${end}`, "\n\n  text", /stand in different list items or quotes/, /5～7 行目/],
      // A line of a person's, or a picture, between the markers would be gone
      [`${begin}\nA note.\n${link}\n${end}`, "", /something other than one image link stands between .*\(lines 5 to 8\).*move it out/, /画像リンク 1 つのほかにも内容/],
      [`${begin}\n![photo](photo.png)\n${end}`, "", /something other than one image link/, /画像リンク 1 つのほかにも内容/],
      // The end marker goes on with the link's paragraph, and so does the text
      [`${begin}\n${link}\n    ${end}`, "\ntext", /its three lines \(5 to 7\) anew .*put a blank line after the end marker/, /終了の印の後に空行/],
    ];
    for (const [region, after, en, ja] of cases) {
      const doc = a + region + after;
      const { markdown, images, kept, errors } = syncMarkdownImages(doc);
      assert.ok(markdown.startsWith(doc), markdown);
      assert.ok(!images.some((i) => i.path === "diagrams/a.svg"));
      assert.deepStrictEqual(kept.map((k) => k.path), ["diagrams/a.svg"]);
      assert.deepStrictEqual(errors.map((e) => [e.name, e.line, e.column]), [["a", 5, 1]]);
      assert.match(errors[0].message, en);
      assert.match(syncMarkdownImages(doc, { locale: "ja" }).errors[0].message, ja);
      assert.strictEqual(syncMarkdownImages(markdown).markdown, markdown);
      // The three lines together, or none of them, are in order
      for (const cured of [`${begin}\n${link}\n${end}\n`, ""]) assert.deepStrictEqual(syncMarkdownImages(a + cured + after).errors, []);
    }
    // Where nothing after it needs them apart, they are put together
    assert.strictEqual(syncMarkdownImages(`${a}${begin}\n${link}\n- ${end}\n\nText`).markdown, `${a}${begin}\n${link}\n${end}\n\nText`);
    // Other blocks of the document get their images
    const both = syncMarkdownImages(`${a}${begin}\nA note.\n${end}\n\n\`\`\`swimlane b\nA = L\n\`\`\``);
    assert.deepStrictEqual([both.images.map((i) => i.path), both.errors.length], [["diagrams/b.svg"], 1]);
  });

  it("keeps a byte order mark on the first line alone when a block's region there is rewritten in the line's marks", () => {
    const text = "\uFEFF- <!-- suiren:begin d-1 -->\n<!-- suiren:end -->\n>  ~~~swimlane\n> A = L\n>  ~~~";
    const synced = syncMarkdownImages(text, { namePrefix: "d" }).markdown;
    assert.strictEqual(synced, "\uFEFF- <!-- suiren:begin d-1 -->\n  ![d-1](diagrams/d-1.svg)\n  <!-- suiren:end -->\n>  ~~~swimlane\n> A = L\n>  ~~~");
    assert.strictEqual(syncMarkdownImages(synced, { namePrefix: "d" }).markdown, synced);
  });

  it("refuses two blocks of one name, naming both places, and writes neither", () => {
    const text = "```swimlane a\nA = A\nA: one\n```\n\n```swimlane a\nC = C\nC: three\n```\n";
    const { markdown, images, errors } = syncMarkdownImages(text);
    assert.strictEqual(markdown, text);
    assert.deepStrictEqual(images, []);
    assert.deepStrictEqual(errors.map((e) => [e.line, e.column, /line (\d+)/.exec(e.message)[1]]), [[1, 1, "6"], [6, 1, "1"]]);
    assert.match(syncMarkdownImages(text, { locale: "ja" }).errors[0].message, /6 行目のスイムレーンのブロックにも名前「a」があり/);
  });

  it("refuses two names that differ only in the case of their letters, and says so", () => {
    const block = (words) => `\`\`\`${words}\nA = A\nA: one\n\`\`\`\n`;
    const told = (errors) => errors.map((e) => [e.name, e.line, e.column, /line (\d+)/.exec(e.message)[1], /'([^']+)'/.exec(e.message)[1], /only in the case/.test(e.message)]);
    const text = `${block("swimlane A")}\n${block("swimlane a")}`;
    const { markdown, images, kept, errors } = syncMarkdownImages(text);
    assert.strictEqual(markdown, text);
    assert.deepStrictEqual(images, []);
    assert.deepStrictEqual(kept.map((k) => k.path), ["diagrams/A.svg", "diagrams/a.svg"]);
    assert.deepStrictEqual(told(errors), [["A", 1, 1, "6", "a", true], ["a", 6, 1, "1", "A", true]]);
    assert.match(syncMarkdownImages(text, { locale: "ja" }).errors[0].message, /6 行目のスイムレーンのブロックの名前「a」は、このブロックの名前と大文字・小文字が違うだけ/);
    // A name beside a number's name
    const numbered = syncMarkdownImages(`${block("swimlane Doc-1")}\n${block("swimlane")}`, { namePrefix: "doc" });
    assert.deepStrictEqual(numbered.images, []);
    assert.deepStrictEqual(told(numbered.errors), [["Doc-1", 1, 1, "6", "doc-1", true], ["doc-1", 6, 1, "1", "Doc-1", true]]);
    // A block of the exact name is named first
    const three = syncMarkdownImages(`${block("swimlane A")}\n${block("swimlane a")}\n${block("swimlane A")}`);
    assert.deepStrictEqual(three.images, []);
    assert.deepStrictEqual(told(three.errors), [["A", 1, 1, "11", "A", false], ["a", 6, 1, "1", "A", true], ["A", 11, 1, "1", "A", false]]);
    // One block of a capital name keeps its region
    const synced = syncMarkdownImages(block("swimlane A"));
    assert.deepStrictEqual(synced.errors, []);
    assert.ok(synced.markdown.includes("<!-- suiren:begin A -->"));
    const again = syncMarkdownImages(synced.markdown);
    assert.deepStrictEqual([again.markdown, again.errors, again.images.map((i) => i.path)], [synced.markdown, [], ["diagrams/A.svg"]]);
  });
});

describe("the command: an image region taken apart by hand (DD-107)", () => {
  it("leaves the document as it is, names the place, and exits with 1, with and without --check", () => {
    const dir = mkdtempSync(join(tmpdir(), "suiren-apart-"));
    try {
      const file = join(dir, "doc.md");
      const doc = "```swimlane a\nA = L\n```\n\n<!-- suiren:begin a -->\n![a](diagrams/a.svg)\n- <!-- suiren:end -->\n\n  text\n";
      writeFileSync(file, doc);
      for (const args of [[file], [file, "--check"], [file]]) {
        const err = [];
        assert.strictEqual(run(["markdown", ...args], { out: () => {}, err: (l) => err.push(l), write: () => {} }, "0.0.0"), 1);
        assert.ok(err[0].startsWith(`${file}:5:1: a: The image link of this swimlane block is left as it is`), err[0]);
        assert.strictEqual(readFileSync(file, "utf8"), doc);
        assert.ok(!existsSync(join(dir, "diagrams")));
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("the command: blocks of two documents that would write one image (DD-107)", () => {
  let dir;
  before(() => (dir = mkdtempSync(join(tmpdir(), "suiren-twins-"))));
  after(() => rmSync(dir, { recursive: true, force: true }));
  it("refuses them before anything is written, naming both places and what to do, as a problem of the documents (exit 1)", () => {
    const [x, y, z] = [join(dir, "x.md"), join(dir, "y.md"), join(dir, "z.md")];
    writeFileSync(x, "```swimlane a\nA = A\nA: one\n```\n");
    writeFileSync(y, "Text\n\n```swimlane a\nC = C\nC: three\n```\n");
    writeFileSync(z, "```swimlane z\nA = A\nA: one\n```\n");
    const markdown = (...args) => {
      const err = [];
      const code = run(["markdown", ...args], { out: () => {}, err: (l) => err.push(l), write: () => {} }, "0.0.0");
      return { code, err };
    };
    const { code, err } = markdown(x, y, z);
    // No option is wrong: no hint about the help; a document that clashes with nothing is not written either, and that is said
    assert.strictEqual(code, 1);
    assert.deepStrictEqual(err.length, 2);
    assert.match(err[0], /x\.md:1 and .*y\.md:3 would both be written to .*a\.svg; give one of the blocks a name of its own, or render the documents into different folders$/);
    assert.strictEqual(err[1], "Nothing was written.");
    assert.strictEqual(readFileSync(x, "utf8"), "```swimlane a\nA = A\nA: one\n```\n");
    assert.strictEqual(readFileSync(z, "utf8"), "```swimlane z\nA = A\nA: one\n```\n");
    assert.throws(() => readFileSync(join(dir, "diagrams", "a.svg")));
    assert.throws(() => readFileSync(join(dir, "diagrams", "z.svg")));
    // With --check, as for any document that is not in order
    assert.strictEqual(markdown("--check", x, y).code, 1);
    // In Japanese, by the rules of DD-120
    const ja = markdown("--locale", "ja", x, y).err;
    assert.match(ja[0], /x\.md:1 と .*y\.md:3 が同じ画像 .*a\.svg に書かれます。どちらかのブロックに別の名前を付けるか、文書を別のフォルダーに描いてください$/);
    assert.strictEqual(ja[1], "どの文書も書いていません。");
    assert.deepStrictEqual([...ja.map((line) => japaneseProblems(line.replace(/\S*\.(?:md|svg)(?::\d+)?/g, "x")))].flat(), []);
    // The same document given twice is no clash
    assert.strictEqual(markdown(x, x).code, 0);
  });

  it("refuses names of two documents that differ only in the case of their letters, naming both, in both languages", () => {
    const folder = mkdtempSync(join(dir, "case-"));
    const [x, y] = [join(folder, "x.md"), join(folder, "y.md")];
    const textX = "```swimlane A\nA = A\nA: one\n```\n";
    const textY = "Text\n\n```swimlane a\nC = C\nC: three\n```\n";
    writeFileSync(x, textX);
    writeFileSync(y, textY);
    const markdown = (...args) => {
      const err = [];
      const code = run(["markdown", ...args], { out: () => {}, err: (l) => err.push(l), write: () => {} }, "0.0.0");
      return { code, err };
    };
    const { code, err } = markdown(x, y);
    assert.strictEqual(code, 1);
    assert.strictEqual(err.length, 2, err.join("\n"));
    assert.match(err[0], /x\.md:1 and .*y\.md:3 would be written to .*A\.svg and .*a\.svg, which are one file where a file system ignores case; give one of the blocks another name, or render the documents into different folders$/);
    assert.strictEqual(err[1], "Nothing was written.");
    assert.deepStrictEqual([readFileSync(x, "utf8"), readFileSync(y, "utf8"), readdirSync(folder).sort()], [textX, textY, ["x.md", "y.md"]]);
    assert.strictEqual(markdown("--check", x, y).code, 1);
    const ja = markdown("--locale", "ja", x, y).err;
    assert.match(ja[0], /x\.md:1 と .*y\.md:3 の画像 .*A\.svg と .*a\.svg は、大文字と小文字を区別しないファイルシステムでは同じファイルになります。/);
    assert.deepStrictEqual(ja.map((line) => japaneseProblems(line.replace(/\S*\.(?:md|svg)(?::\d+)?/g, "x"))).flat(), []);
  });

});

describe("the command: the clash of names in watch mode, and the folder of --dir (DD-107)", () => {
  let dir;
  before(() => (dir = mkdtempSync(join(tmpdir(), "suiren-watch-clash-"))));
  after(() => rmSync(dir, { recursive: true, force: true }));

  it("checks a changed document against all the documents it watches, tells the clash, writes nothing, and goes on", async () => {
    const [a, b] = [join(dir, "a.md"), join(dir, "b.md")];
    writeFileSync(a, "```swimlane flow\nA = A\nA: one\n```\n");
    writeFileSync(b, "```swimlane flow2\nB = B\nB: two\n```\n");
    assert.strictEqual(run(["markdown", a, b], { out: () => {}, err: () => {}, write: () => {} }, "0.0.0"), 0);
    const image = readFileSync(join(dir, "diagrams", "flow.svg"), "utf8");
    const err = [];
    const watching = watchFiles(["markdown", a, b, "--watch"], { out: () => {}, err: (l) => err.push(l), write: () => {} }, "9.9.9", 20);
    try {
      writeFileSync(b, "```swimlane flow\nB = B\nB: two\n```\n");
      for (let i = 0; i < 200 && !err.some((l) => l === "Nothing was written."); i++) await new Promise((r) => setTimeout(r, 25));
      assert.ok(err.some((l) => /would both be written to/.test(l)), err.join("\n"));
      assert.strictEqual(readFileSync(join(dir, "diagrams", "flow.svg"), "utf8"), image);
    } finally {
      watching.close();
    }
  });

  it("refuses an absolute --dir on every system as wrong usage (exit 2), for one document and for two, and writes nothing", () => {
    const sub = join(dir, "abs-sub");
    mkdirSync(sub, { recursive: true });
    const [a, a2] = [join(dir, "c.md"), join(sub, "c2.md")];
    const [textA, textA2] = ["```swimlane same\nA = A\nA: one\n```\n", "```swimlane same\nB = B\nB: two\n```\n"];
    writeFileSync(a, textA);
    writeFileSync(a2, textA2);
    const before = [readdirSync(dir).sort(), readdirSync(sub).sort()];
    // On this system only the first is absolute to node:path; the others are refused by the rule, so that a document is refused alike everywhere
    for (const folder of ["/abs/out", "\\abs\\out", "C:\\img", "C:/img", "c:img"]) {
      for (const files of [[a], [a, a2]]) {
        const err = [];
        const code = run(["markdown", ...files, "--dir", folder], { out: () => {}, err: (l) => err.push(l), write: () => {} }, "0.0.0");
        assert.strictEqual(code, 2, folder);
        assert.deepStrictEqual(err, [`--dir ${folder} is absolute or begins with a drive letter; the image folder is next to each document, so that the link in the document leads to it from where the document is: write a relative folder such as diagrams or ../img\nRun 'suiren markdown --help' for its options and an example.`]);
      }
    }
    assert.deepStrictEqual([readdirSync(dir).sort(), readdirSync(sub).sort()], before);
    assert.deepStrictEqual([readFileSync(a, "utf8"), readFileSync(a2, "utf8")], [textA, textA2]);
  });

  it("writes two images for documents of two folders with one relative --dir; a --dir ../img from two folders of one parent is a clash", () => {
    const [left, right] = [join(dir, "left"), join(dir, "right")];
    mkdirSync(left, { recursive: true });
    mkdirSync(right, { recursive: true });
    const [a, b] = [join(left, "d.md"), join(right, "d2.md")];
    writeFileSync(a, "```swimlane same\nA = A\nA: one\n```\n");
    writeFileSync(b, "```swimlane same\nB = B\nB: two\n```\n");
    const markdown = (...args) => {
      const err = [];
      const code = run(["markdown", ...args], { out: () => {}, err: (l) => err.push(l), write: () => {} }, "0.0.0");
      return { code, err };
    };
    const ok = markdown(a, b, "--dir", "img");
    assert.strictEqual(ok.code, 0, ok.err.join("\n"));
    assert.notStrictEqual(readFileSync(join(left, "img", "same.svg"), "utf8"), readFileSync(join(right, "img", "same.svg"), "utf8"));
    // Both would write <dir>/img/same.svg: the clash check finds the image where the writing puts it
    const clash = markdown(a, b, "--dir", "../img");
    assert.strictEqual(clash.code, 1);
    assert.match(clash.err[0], /d\.md:1 and .*d2\.md:1 would both be written to .*img.same\.svg;/);
    assert.strictEqual(clash.err[1], "Nothing was written.");
    assert.throws(() => readFileSync(join(dir, "img", "same.svg")));
  });
});

describe("blocks that cannot be drawn keep their image's name (DD-107)", () => {
  let dir;
  before(() => (dir = mkdtempSync(join(tmpdir(), "suiren-kept-"))));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const markdown = (...args) => {
    const err = [];
    const code = run(["markdown", ...args], { out: () => {}, err: (l) => err.push(l), write: () => {} }, "0.0.0");
    return { code, err };
  };

  it("lists the image of a twin, of a diagram with an error, and of a block not closed; not of a block that is text to Markdown", () => {
    const text = "```swimlane t\nA = A\nA: one\n```\n\n```swimlane t\nC = C\nC: three\n```\n\n```swimlane e\nA = A\nA: one --> Z: nowhere\n```\n\n> Text\n    ```swimlane p\nA = A\n\n```swimlane u\nA = A\nA: one\n";
    const { kept, images, errors } = syncMarkdownImages(text, { imageDir: "img" });
    assert.deepStrictEqual(images, []);
    assert.deepStrictEqual(kept.map((k) => [k.path, k.block.startLine]), [["img/t.svg", 1], ["img/t.svg", 6], ["img/e.svg", 11], ["img/u.svg", 20]]);
    assert.deepStrictEqual(kept.map((k) => k.block), findSwimlaneBlocks(text).filter((b) => !b.problem));
    assert.strictEqual(errors.length, 5);
    assert.deepStrictEqual(syncMarkdownImages("```swimlane a\nA = A\nA: one\n```\n").kept, []);
  });

  it("refuses a block of another document of a broken block's name, writes nothing, also with --check", () => {
    const [a, b] = [join(dir, "a.md"), join(dir, "b.md")];
    writeFileSync(a, "```swimlane flow\nA = Alice\nA: Step\n```\n");
    writeFileSync(b, "```swimlane flow2\nA = Alice\nA: Step\n```\n");
    assert.strictEqual(markdown(a, b).code, 0);
    const image = readFileSync(join(dir, "diagrams", "flow.svg"), "utf8");
    const linked = readFileSync(a, "utf8");
    const broken = linked.replace("A: Step\n", "A: Step --> Z: nowhere\n");
    writeFileSync(a, broken);
    const renamed = readFileSync(b, "utf8").replace("```swimlane flow2", "```swimlane flow");
    writeFileSync(b, renamed);
    const { code, err } = markdown(a, b);
    assert.strictEqual(code, 1);
    assert.match(err[0], /a\.md:1 and .*b\.md:1 would both be written to .*flow\.svg/);
    assert.strictEqual(err[1], "Nothing was written.");
    assert.strictEqual(readFileSync(join(dir, "diagrams", "flow.svg"), "utf8"), image);
    assert.strictEqual(readFileSync(a, "utf8"), broken);
    assert.strictEqual(readFileSync(b, "utf8"), renamed);
    const checked = markdown("--check", a, b);
    assert.strictEqual(checked.code, 1);
    assert.strictEqual(checked.err[1], "Nothing was written.");
  });

  it("finds no clash within one document: its errors are told, and nothing is written (DD-123)", () => {
    const c = join(dir, "c.md");
    const text = "```swimlane bad\nA = A\nA: one --> Z: nowhere\n```\n\n```swimlane two\nA = A\nA: one\n```\n\n```swimlane two\nB = B\nB: two\n```\n\n```swimlane good\nA = A\nA: one\n```\n";
    writeFileSync(c, text);
    const { code, err } = markdown(c);
    assert.strictEqual(code, 1);
    assert.ok(!err.some((l) => /would both be written/.test(l)), err.join("\n"));
    assert.strictEqual(err.filter((l) => /c\.md:\d+/.test(l)).length, 3, err.join("\n"));
    // A run with an error writes nothing: no image of the good block, the document as it was
    assert.strictEqual(err.at(-1), "Nothing was written.");
    assert.ok(!existsSync(join(dir, "diagrams", "good.svg")));
    assert.strictEqual(readFileSync(c, "utf8"), text);
  });
});

describe("YAML front matter at the top of a document (DD-107)", () => {
  const BLOCK = ["```swimlane", "A = One", "A: x", "```"];
  const FRONT = ["---", "title: x", "diagram: |", ...BLOCK.map((line) => `  ${line}`), "---"];
  const doc = (lines, eol = "\n") => lines.join(eol) + eol;
  const page = (text) => new MarkdownIt({ html: true }).use(markdownItSuiren).render(text);
  /** The types of the nodes after the remark plugin, for code nodes at these lines of a file's text */
  const remark = (value, ...starts) => {
    const children = starts.map((line) => ({ type: "code", lang: "swimlane", value: "A = One\nA: x", position: { start: { line, column: 1 } } }));
    remarkSuiren()({ type: "root", children }, { value });
    return children;
  };

  it("leaves a block inside it alone, through all entrances", () => {
    const texts = [
      doc([...FRONT, "", "Text"]),
      doc([...FRONT, "", "Text"], "\r\n"),
      doc([...FRONT.slice(0, -1), "...", "", "Text"]),
      doc(["--- \t", ...FRONT.slice(1, -1), "---  ", "", "Text"]),
      `\uFEFF${doc([...FRONT, "", "Text"])}`,
      doc(["---", "題: 注文", "図: |", "  ```swimlane", "  客 = お客様", "  客: 注文する", "  ```", "---", "", "本文"]),
    ];
    for (const text of texts) {
      assert.deepStrictEqual(findSwimlaneBlocks(text), [], text);
      assert.strictEqual(renderMarkdown(text), text);
      const { markdown, images, kept, errors } = syncMarkdownImages(text);
      assert.strictEqual(markdown, text);
      assert.deepStrictEqual([images, kept, errors], [[], [], []], text);
      assert.ok(!page(text).includes("suiren-"), text);
      assert.strictEqual(remark(text, 4)[0].type, "code", text);
    }
    const dir = mkdtempSync(join(tmpdir(), "suiren-front-"));
    try {
      const file = join(dir, "doc.md");
      writeFileSync(file, texts[0]);
      const err = [];
      assert.strictEqual(run(["markdown", file], { out: () => {}, err: (line) => err.push(line), write: () => {} }, "0.0.0"), 0);
      assert.deepStrictEqual([err, readFileSync(file, "utf8"), readdirSync(dir)], [[], texts[0], ["doc.md"]]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("numbers the blocks after it from 1, with the lines of the document", () => {
    const text = doc([...FRONT, "", "```swimlane", "A = One", "A: x --> Q: y", "```"]);
    assert.deepStrictEqual(findSwimlaneBlocks(text).map((b) => b.startLine), [10]);
    const { errors } = syncMarkdownImages(text);
    assert.deepStrictEqual(errors.map((e) => [e.name, e.line]), [["diagram-1", 12]]);
    assert.ok(renderMarkdown(text).includes("(line 12, column "));
    assert.match(page(text), /\(line 12, column \d+\)/);
    const good = text.replace("Q: y", "A: y");
    assert.deepStrictEqual(syncMarkdownImages(good).images.map((i) => i.path), ["diagrams/diagram-1.svg"]);
    assert.ok(renderMarkdown(good).includes('id="suiren-diagram-1"'));
    assert.ok(page(good).includes('id="suiren-diagram-1"'));
    const [inside, after] = remark(good, 4, 10);
    assert.strictEqual(inside.type, "code");
    assert.ok(after.value.includes('id="suiren-diagram-1"'));
  });

  it("is none without a closing line, or where the document does not begin with it", () => {
    const texts = [
      doc(["---", "", ...BLOCK]),
      doc(["***", "", ...BLOCK, "", "---"]),
      doc(["", "---", ...BLOCK, "---"]),
      doc([" ---", ...BLOCK, "---"]),
      doc([...BLOCK, "", "<!-- suiren:begin diagram-1 -->", "<!-- suiren:end -->", "---", ...BLOCK]),
    ];
    for (const text of texts) {
      const blocks = findSwimlaneBlocks(text);
      assert.ok(blocks.length > 0, text);
      assert.strictEqual(syncMarkdownImages(text).images.length, blocks.length, text);
      assert.ok(renderMarkdown(text).includes('id="suiren-diagram-1"'), text);
      assert.ok(page(text).includes('id="suiren-diagram-1"'), text);
      assert.strictEqual(remark(text, blocks[0].startLine)[0].type, "html", text);
    }
    const synced = syncMarkdownImages(texts[4]).markdown;
    assert.strictEqual(syncMarkdownImages(synced).markdown, synced);
  });
});

describe("the time of reading a Markdown document", () => {
  it("grows with its length, however deep a line's list marks go and however many lines go on in them", () => {
    const marks = "- ".repeat(40000);
    // A reading that takes the square of the number of marks needs ten seconds and more for each of these
    const documents = [`${marks}x`, `${marks}x\n${"\n".repeat(40000)}`, `${marks}x\n${"y\n".repeat(40000)}`, `${marks}x\n\n${" ".repeat(80000)}y`, `${marks}\`\`\`swimlane\n${"\n".repeat(40000)}`];
    for (const document of documents) {
      const from = performance.now();
      findSwimlaneBlocks(document);
      assert.ok(performance.now() - from < 2000, `${JSON.stringify(document.slice(-20))}: ${Math.round(performance.now() - from)} ms`);
    }
  });
});
