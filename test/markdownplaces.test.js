/**
 * The guide's table of the places where a swimlane block in Markdown is
 * drawn, left alone, or refused (DD-107), held to the tool as its other
 * tables are (DD-072): for every row the command, `renderMarkdown`, and the
 * markdown-it plugin run on texts of that kind; and what the guide says can be
 * relied on in the output.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findSwimlaneBlocks, renderMarkdown, syncMarkdownImages } from "../dist/index.js";
import { run } from "../dist/cli.js";
import { markdownItSuiren } from "../dist/markdown-it.js";
import { remarkSuiren } from "../dist/remark.js";
import MarkdownIt from "markdown-it";

const guide = readFileSync(new URL("../docs/GUIDE.md", import.meta.url), "utf8");
const section = guide.split("\n### Where a block is drawn, and what to rely on\n")[1].split(/\n#{2,3} /)[0];

const FENCE = "```";
const DIAGRAM = ["A = One", "A: x --> A: y"];
/** A block with these words after its fence */
const block = (words = "swimlane") => [FENCE + words, ...DIAGRAM, FENCE];
/** The lines with marks before the first and before the others */
const marked = (first, others = first, lines = block()) => lines.map((line, i) => (i === 0 ? first : others) + line);

/** Texts for each row of the table, by its first cell */
const SAMPLES = {
  "At the top, indented by 3 spaces at most, blank lines around it or not": [
    block(),
    marked("   "),
    ["Text", ...block(), "Text"],
    ["", ...block(), ""],
    ["~~~swimlane", ...DIAGRAM, "~~~"],
  ],
  "In a list item at any depth, also below the item's text": [
    marked("- ", "  "),
    marked("10. ", "    "),
    ["- One", ...marked("  - ", "    ")],
    ["1. One", "   1. Two", ...marked("      1. ", "         ")],
    ["- Text", "", ...marked("  ")],
    ["- Text", ...marked("  ")],
  ],
  "In a quote, or a quote in a quote": [marked("> "), marked(">"), marked("> > "), ["> Text", ...marked("> ")]],
  "In a quote in a list item, or a list item in a quote": [marked("- > ", "  > "), marked("> - ", ">   ")],
  "Between HTML tags (`<details>`, `<td>`), after a blank line": [
    ["<details>", "", ...block(), "", "</details>"],
    ["<table><tr><td>", "", ...block(), "", "</td></tr></table>"],
  ],
  "Between HTML tags, without a blank line before it": [
    ["<details>", ...block(), "</details>"],
    ["<details><summary>More</summary>", ...block(), "</details>"],
    ["<div>", ...block(), "</div>"],
  ],
  "In an HTML comment or a `<script>`": [
    ["<!--", ...block(), "-->"],
    ["<!--", "", ...block(), "", "-->"],
    ["<script>", "", ...block(), "</script>"],
  ],
  "Indented by 4 spaces or more after a blank line: code": [["Text", "", ...marked("    ")], ["- Text", "", ...marked("      ")]],
  "Indented by 4 spaces or more right below text": [["Text", ...marked("    ")], ["- Text", ...marked("      ")]],
  "In a list item numbered other than 1, right below text": [["Text", ...marked("2. ", "   ")]],
  "In another code block (a longer fence, or one of tildes)": [["````md", ...block(), "````"], ["~~~md", ...block(), "~~~"]],
  "In a cell of a table written with bars": [["| a | b |", "|---|---|", `| ${FENCE}swimlane A = One ${FENCE} | c |`]],
  "In front matter (from a first line `---` to the next line `---` or `...`)": [
    ["---", "title: x", "diagram: |", ...marked("  "), "---", "", "Text"],
    ["---", "title: x", "diagram: |", ...marked("  "), "...", "", "Text"],
  ],
  "With a first word other than `swimlane` (`Swimlane`, `swim`, `swimlane{a=b}`)": [block("Swimlane"), block("swim"), block("swimlane{a=b}")],
  "With a backtick after a fence of backticks": [block("swimlane `a`")],
  "With a tab in the indentation that goes on with a list item": [["- Text", "", ...marked("\t")]],
  "Without a closing fence": [block().slice(0, -1), marked("> ").slice(0, -1)],
  "Two blocks of one name": [[...block("swimlane a"), "", ...block("swimlane a")]],
  "With an error in the diagram": [[`${FENCE}swimlane`, ...DIAGRAM, "A: x --> Q: y", FENCE]],
};

/** The rows of the table: the place, the outcome of the command, the outcome in a page, and what the command says */
const rows = section
  .split("\n")
  .filter((line) => line.startsWith("| "))
  .slice(1)
  .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));

const pageOutcome = (html) => (html.includes('class="suiren-error"') ? "error" : html.includes('class="suiren-diagram-block"') ? "drawn" : "left");
const plugin = (text, options = {}) => pageOutcome(new MarkdownIt({ html: true, ...options }).use(markdownItSuiren).render(text));

describe("where a swimlane block in Markdown is drawn: the guide's table (DD-107, DD-072)", () => {
  let dir;
  before(() => (dir = mkdtempSync(join(tmpdir(), "suiren-places-"))));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const file = () => join(dir, "doc.md");
  const cli = (...args) => {
    const err = [];
    const status = run(args, { out: () => {}, err: (line) => err.push(line), write: () => {} }, "0.0.0");
    return { status, err: err.join("\n") };
  };

  it("has a text for every row, and a row for every text", () => {
    assert.deepStrictEqual(rows.map(([place]) => place), Object.keys(SAMPLES));
    for (const row of rows) {
      assert.strictEqual(row.length, 4);
      // What is refused is told, and nothing else is
      assert.strictEqual(row[1] === "refused", row[3] !== "", row[0]);
    }
  });

  for (const [place, command, page, says] of rows) {
    it(`${place}: ${command}, in a page ${page}`, () => {
      for (const eol of ["\n", "\r\n"]) for (const lines of SAMPLES[place]) {
        const text = lines.join(eol) + eol;
        const images = join(dir, "diagrams");
        rmSync(images, { recursive: true, force: true });
        writeFileSync(file(), text);
        const checked = cli("markdown", "--check", file());
        assert.strictEqual(readFileSync(file(), "utf8"), text, "--check writes nothing");
        const { status, err } = cli("markdown", file());
        const written = readFileSync(file(), "utf8");
        assert.strictEqual(existsSync(images), command === "drawn", text);
        assert.strictEqual(status, command === "refused" ? 1 : 0, text);
        assert.strictEqual(checked.status, command === "left" ? 0 : 1, text);
        if (command === "drawn") {
          assert.ok(written.includes(`<!-- suiren:begin doc-1 -->${eol}`), text);
          // Nothing of the document is lost, and a second run and a check find nothing to do
          let from = 0;
          for (const line of lines) {
            const at = written.indexOf(line, from);
            assert.ok(at >= 0, `${JSON.stringify(line)} is still there`);
            from = at + line.length;
          }
          assert.strictEqual(cli("markdown", file()).status, 0);
          assert.strictEqual(readFileSync(file(), "utf8"), written);
          assert.strictEqual(cli("markdown", "--check", file()).status, 0);
        } else assert.strictEqual(written, text);
        if (command === "refused") {
          const words = /^"(.+)"$/.exec(says)?.[1] ?? "doc.md:4:10: doc-1: Undefined lane alias 'Q'";
          assert.ok(err.includes(words), err);
          assert.match(err, /doc\.md:\d+:\d+: /);
          assert.ok(checked.err.includes(words), checked.err);
        } else assert.strictEqual(err, "", text);

        const html = renderMarkdown(text);
        assert.strictEqual(pageOutcome(html), page, text);
        if (page === "left") assert.strictEqual(html, text);
        // A line that is refused as text is told by the finder; one left alone is no block to it
        const problems = findSwimlaneBlocks(text).filter((b) => b.problem);
        if (command === "left") assert.deepStrictEqual(findSwimlaneBlocks(text), []);
        if (command === "refused" && page === "left") assert.strictEqual(problems.length, 1);
        // The plugin draws what markdown-it reads as a code block: also a block with a tab
        assert.strictEqual(plugin(text), place.startsWith("With a tab") ? "drawn" : page, text);
      }
    });
  }
});

describe("what the guide says can be relied on in the output of Markdown", () => {
  const text = (lines) => `${lines.join("\n")}\n`;

  it("draws a block in HTML where the plugin's host shows HTML as text", () => {
    assert.strictEqual(plugin(text(["<div>", ...block(), "</div>"]), { html: false }), "drawn");
  });

  it("remark: draws the code blocks of the tree whose language is swimlane, and no other", () => {
    const code = (lang) => ({ type: "code", lang, meta: null, value: DIAGRAM.join("\n") });
    const tree = { type: "root", children: [code("swimlane"), code("Swimlane"), code("swim"), { type: "listItem", children: [code("swimlane")] }] };
    remarkSuiren()(tree);
    assert.deepStrictEqual(tree.children.map((c) => c.type), ["html", "code", "code", "listItem"]);
    assert.strictEqual(tree.children[3].children[0].type, "html");
  });

  it("names the image, and numbers a block whose word is no name", () => {
    const of = (words) => syncMarkdownImages(text(block(words)), { imageDir: "img" }).images[0].path;
    assert.strictEqual(of("swimlane a_B-1"), "img/a_B-1.svg");
    for (const words of ["swimlane", "swimlane 注文", "swimlane a/b", "swimlane -a", "swimlane {a=b}"]) assert.strictEqual(of(words), "img/diagram-1.svg", words);
  });

  it("writes the link as three lines, with the title, the first comment, or the name", () => {
    const link = (...first) => syncMarkdownImages(text([`${FENCE}swimlane a`, ...first, ...DIAGRAM, FENCE])).markdown.split("\n").slice(-4, -1);
    const lines = (words) => ["<!-- suiren:begin a -->", `![${words}](diagrams/a.svg)`, "<!-- suiren:end -->"];
    assert.deepStrictEqual(link("# Comment", "title Title"), lines("Title"));
    assert.deepStrictEqual(link("# Comment"), lines("Comment"));
    assert.deepStrictEqual(link(), lines("a"));
  });

  it("writes mixed line ends as one kind, and a page with line feeds", () => {
    assert.ok(!/[^\r]\n/.test(syncMarkdownImages(`Text\r\nText\n${text(block())}`).markdown));
    assert.ok(!renderMarkdown(text(block()).replaceAll("\n", "\r\n")).includes("\r"));
  });

  it("leaves the three lines of a deleted block", () => {
    const { markdown } = syncMarkdownImages(text(block("swimlane a")));
    const rest = markdown.slice(markdown.indexOf("<!-- suiren:begin"));
    const again = syncMarkdownImages(rest);
    assert.strictEqual(again.markdown, rest);
    assert.deepStrictEqual([again.images, again.errors], [[], []]);
  });

  it("gives a page the wrapper, the box, and the ids it names, from renderMarkdown and from the plugin", () => {
    const source = text(block("swimlane a"));
    for (const html of [renderMarkdown(source), new MarkdownIt().use(markdownItSuiren).render(source)]) {
      assert.match(html, /^<div class="suiren-diagram-block">\n<div class="suiren-scroll" id="suiren-a-box"/);
      assert.match(html, /<svg [^>]*id="suiren-a"/);
    }
    assert.deepStrictEqual([...renderMarkdown(source + source).matchAll(/ id="(suiren-a(?:-\d+)?)"/g)].map((m) => m[1]), ["suiren-a", "suiren-a-2"]);
    assert.match(renderMarkdown(text([`${FENCE}swimlane`, "Q: <b>", FENCE])), /^<p class="suiren-error">.*&lt;b&gt;.*<\/p>\n\n```swimlane\nQ: <b>\n```\n$/);
  });
});
