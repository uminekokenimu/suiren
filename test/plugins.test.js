/**
 * Tests for the markdown-it and remark plugins (DD-050). markdown-it is a
 * development dependency, so its plugin is tested in the real parser; the
 * remark plugin is tested on syntax trees shaped as remark-parse makes them.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import MarkdownIt from "markdown-it";
import { markdownItSuiren } from "../dist/markdown-it.js";
import { remarkSuiren } from "../dist/remark.js";
import { renderMarkdown, renderSwimlaneHtml } from "../dist/markdown.js";

const DOC = [
  "# Title",
  "",
  "```swimlane order",
  "# 注文の流れ",
  "A = 顧客",
  "S = 営業",
  "A: 注文 --> S: 受付",
  "```",
  "",
  "```js",
  "const x = 1 < 2;",
  "```",
  "",
  "```swimlane",
  "A = One",
  "A: x --> Q: y",
  "```",
  "",
].join("\n");

describe("renderSwimlaneHtml", () => {
  it("renders a diagram in a scroll box, titled by its first comment", () => {
    const { html, error } = renderSwimlaneHtml("# Order\nA = One\nA: x --> A: y", { name: "order" });
    assert.strictEqual(error, undefined);
    assert.match(html, /^<div class="suiren-diagram-block">/);
    assert.match(html, /<title id="suiren-order-title">Order<\/title>/);
    assert.match(html, /suiren-theme-auto/);
  });

  it("shows an error with its line in the document, then the source", () => {
    const { html, error } = renderSwimlaneHtml("A = One\nA: x --> Q: <y>", { startLine: 10 });
    assert.deepStrictEqual({ line: error.line, column: error.column }, { line: 12, column: 10 });
    assert.match(html, /<p class="suiren-error">.*\(line 12, column 10\)/);
    assert.match(html, /<pre><code class="language-swimlane">A = One\nA: x --&gt; Q: &lt;y&gt;<\/code><\/pre>/);
  });
});

describe("markdown-it plugin (DD-050)", () => {
  it("renders swimlane blocks and leaves other code blocks to markdown-it", () => {
    const errors = [];
    const md = new MarkdownIt().use(markdownItSuiren, { onError: (e) => errors.push(e) });
    const html = md.render(DOC);
    assert.match(html, /<h1>Title<\/h1>/);
    assert.strictEqual((html.match(/<div class="suiren-diagram-block">/g) ?? []).length, 1);
    assert.match(html, /<title id="suiren-order-title">注文の流れ<\/title>/);
    assert.match(html, /<pre><code class="language-js">const x = 1 &lt; 2;/);
    // The broken block: error at its line in the document, source kept
    assert.strictEqual(errors.length, 1);
    assert.deepStrictEqual({ name: errors[0].name, line: errors[0].line, column: errors[0].column }, { name: "diagram-1", line: 16, column: 10 });
    assert.match(html, /<p class="suiren-error">/);
  });

  it("numbers unnamed blocks per document and passes the options on", () => {
    const md = new MarkdownIt().use(markdownItSuiren, { mode: "screen", theme: "dark", namePrefix: "fig" });
    const block = "```swimlane\nA = One\nA: x --> A: y\n```\n";
    const html = md.render(`${block}\n${block}`);
    assert.match(html, /id="suiren-fig-1-title"/);
    assert.match(html, /id="suiren-fig-2-title"/);
    assert.match(html, /data-mode="screen"/);
    assert.match(html, /suiren-theme-dark/);
    // A new document starts counting again
    assert.match(md.render(block), /id="suiren-fig-1-title"/);
  });

  it("gives an error in a block of a list item or a quote the line and the column of the document (DD-093)", () => {
    const doc = ["# T", "", "- Item", "", "  ```swimlane", "  A = One", "  A: x --> Q: y", "  ```", "", "> ```swimlane", "> A = One", ">     A: x --> Q: y", "> ```", ""].join("\n");
    const errors = [];
    const html = new MarkdownIt().use(markdownItSuiren, { onError: (e) => errors.push(e) }).render(doc);
    // 'Q' stands in column 12 of line 7 and in column 16 of line 12
    assert.deepStrictEqual(errors.map((e) => [e.line, e.column]), [[7, 12], [12, 16]]);
    assert.deepStrictEqual((html.match(/\(line \d+, column \d+\)/g) ?? []), ["(line 7, column 12)", "(line 12, column 16)"]);
    // Without markdown-it's core rules there is no document: the column of the block's source
    const md = { renderer: { rules: {} } };
    markdownItSuiren(md, { onError: (e) => errors.push(e) });
    md.renderer.rules.fence([{ info: "swimlane", content: "A = One\nA: x --> Q: y\n", map: [4, 8] }], 0, {}, {}, null);
    assert.deepStrictEqual([errors[2].line, errors[2].column], [7, 10]);
    // A token without its lines (made by another plugin) is not looked up in the document
    let rule;
    const withCore = { renderer: { rules: {} }, core: { ruler: { push: (name, r) => (rule = r) } } };
    markdownItSuiren(withCore, { onError: (e) => errors.push(e) });
    const tokens = [{ info: "swimlane", content: "A = One\nA: x --> Q: y\n", map: null }];
    rule({ src: "```swimlane\nA = One\n> A: x --> Q: y\n```\n", tokens });
    withCore.renderer.rules.fence(tokens, 0, {}, {}, null);
    assert.deepStrictEqual([errors[3].line, errors[3].column], [3, 10]);
  });

  it("renders other fences itself when markdown-it has no fence rule", () => {
    const md = { renderer: { rules: {} } };
    markdownItSuiren(md);
    const tokens = [{ info: "text", content: "a < b\n", map: [0, 2] }];
    assert.strictEqual(md.renderer.rules.fence(tokens, 0, {}, {}, null), "<pre><code>a &lt; b\n</code></pre>\n");
  });
});

describe("remark plugin (DD-050)", () => {
  /** A tree as remark-parse makes it for DOC */
  const tree = () => ({
    type: "root",
    children: [
      { type: "heading", depth: 1, children: [{ type: "text", value: "Title" }] },
      { type: "code", lang: "swimlane", meta: "order", value: "# 注文の流れ\nA = 顧客\nS = 営業\nA: 注文 --> S: 受付", position: { start: { line: 3, column: 1 } } },
      { type: "code", lang: "js", meta: null, value: "const x = 1 < 2;" },
      {
        type: "blockquote",
        children: [{ type: "code", lang: "swimlane", meta: null, value: "A = One\nA: x --> Q: y", position: { start: { line: 14, column: 3 } } }],
      },
    ],
  });

  it("replaces swimlane code nodes with HTML nodes, also nested ones", () => {
    const root = tree();
    const messages = [];
    const errors = [];
    remarkSuiren({ onError: (e) => errors.push(e) })(root, { message: (reason, place) => messages.push({ reason, place }) });
    const [heading, diagram, js, quote] = root.children;
    assert.strictEqual(heading.type, "heading");
    assert.strictEqual(diagram.type, "html");
    assert.match(diagram.value, /<title id="suiren-order-title">注文の流れ<\/title>/);
    assert.deepStrictEqual(diagram.position, { start: { line: 3, column: 1 } });
    assert.strictEqual(js.type, "code");
    const broken = quote.children[0];
    assert.strictEqual(broken.type, "html");
    assert.match(broken.value, /<p class="suiren-error">/);
    assert.strictEqual(errors[0].name, "diagram-1");
    assert.deepStrictEqual(messages, [{ reason: "Swimlane diagram error: Undefined lane alias 'Q' in node 'Q: y'", place: { line: 16, column: 10 } }]);
  });

  it("gives an error in a block of a list item or a quote the column of the document when the file has its text (DD-093)", () => {
    const doc = ["- Item", "", "  ```swimlane", "  A = One", "  A: x --> Q: y", "  ```", "", "> ```swimlane", "> A = One", ">     A: x --> Q: y", "> ```", ""].join("\n");
    // As remark-parse makes it: the lines of each block without the marks before them
    const tree = () => ({
      type: "root",
      children: [
        { type: "list", children: [{ type: "listItem", children: [{ type: "code", lang: "swimlane", value: "A = One\nA: x --> Q: y", position: { start: { line: 3, column: 3 } } }] }] },
        { type: "blockquote", children: [{ type: "code", lang: "swimlane", value: "A = One\n    A: x --> Q: y", position: { start: { line: 8, column: 3 } } }] },
      ],
    });
    for (const value of [doc, new TextEncoder().encode(doc)]) {
      const messages = [];
      const errors = [];
      const root = tree();
      remarkSuiren({ onError: (e) => errors.push(e) })(root, { value, message: (reason, place) => messages.push(place) });
      assert.deepStrictEqual(messages, [{ line: 5, column: 12 }, { line: 10, column: 16 }]);
      assert.deepStrictEqual(errors.map((e) => e.column), [12, 16]);
      assert.match(root.children[0].children[0].children[0].value, /\(line 5, column 12\)/);
    }
  });

  it("gives no column where the block's line is not the end of the document's line (a tab read as spaces)", () => {
    const errors = [];
    const code = (line) => ({ type: "root", children: [{ type: "code", lang: "swimlane", value: "A = One\n  A: x --> Q: y", position: { start: { line, column: 1 } } }] });
    // The document has a tab where the block has spaces; and a block placed past the document's end
    remarkSuiren({ onError: (e) => errors.push(e) })(code(1), { value: "```swimlane\nA = One\n\tA: x --> Q: y\n```\n" });
    remarkSuiren({ onError: (e) => errors.push(e) })(code(9), { value: "```swimlane\nA = One\n  A: x --> Q: y\n```\n" });
    assert.deepStrictEqual(errors.map((e) => [e.line, "column" in e]), [[3, false], [11, false]]);
    // A node without a position is not looked up in the document
    remarkSuiren({ onError: (e) => errors.push(e) })({ type: "root", children: [{ type: "code", lang: "swimlane", value: "A = One\nA: x --> Q: y" }] }, { value: "A = One\nx\n> A: x --> Q: y\n" });
    assert.deepStrictEqual([errors[2].line, errors[2].column], [3, 10]);
  });

  it("works without a file or positions, and counts per tree", () => {
    const transform = remarkSuiren({ namePrefix: "fig" });
    for (let k = 0; k < 2; k++) {
      const root = { type: "root", children: [{ type: "code", lang: "swimlane", value: "A = One\nA: x" }] };
      transform(root);
      assert.match(root.children[0].value, /id="suiren-fig-1-title"/);
    }
  });
});

describe("ids of blocks of one name in a page", () => {
  const block = (name, body = "A = One\nA: x --> A: y") => `\`\`\`swimlane${name ? ` ${name}` : ""}\n${body}\n\`\`\`\n`;
  const page = (names) => names.map((n) => block(n)).join("\n");
  /** The same document as remark-parse reads it, as far as the plugin looks */
  const tree = (names) => ({ type: "root", children: names.map((meta) => ({ type: "code", lang: "swimlane", meta, value: "A = One\nA: x --> A: y" })) });
  const renderers = {
    renderMarkdown: (names) => renderMarkdown(page(names)),
    "markdown-it": (names) => new MarkdownIt().use(markdownItSuiren).render(page(names)),
    remark: (names) => {
      const root = tree(names);
      remarkSuiren()(root);
      return root.children.map((c) => c.value).join("");
    },
  };

  for (const [by, render] of Object.entries(renderers)) {
    it(`gives each block its own ids from ${by}`, () => {
      const cases = [
        [["a", "a", "a-2"], ["a", "a-2", "a-2-2"]],
        [["a-2", "a", "a"], ["a-2", "a", "a-3"]],
        [["", "diagram-1"], ["diagram-1", "diagram-1-2"]],
        [["A", "a"], ["A", "a"]],
        [["受注", "", ""], ["diagram-1", "diagram-2", "diagram-3"]],
      ];
      for (const [names, expected] of cases) {
        const html = render(names);
        const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]);
        assert.strictEqual(new Set(ids).size, ids.length, `${names}: ${ids}`);
        assert.deepStrictEqual([...html.matchAll(/<svg [^>]*?id="suiren-([^"]*)"/g)].map((m) => m[1]).filter((id) => !id.endsWith("-header")), expected, `${names}`);
      }
    });
  }

  for (const [by, render] of Object.entries(renderers)) {
    it(`gives a block whose ids an earlier one has inside it another name, from ${by}`, () => {
      const cases = [
        [["a", "a-title", "a-header"], ["a", "a-title-2", "a-header-2"]],
        [["a-title", "a"], ["a-title", "a-2"]],
        [["a-header", "a", "a"], ["a-header", "a-2", "a-3"]],
        // No id of the two is the same: both keep their names
        [["a", "a-heading", "a-b"], ["a", "a-heading", "a-b"]],
      ];
      for (const [names, expected] of cases) {
        const html = render(names);
        const ids = [...html.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]);
        assert.strictEqual(new Set(ids).size, ids.length, `${names}: ${ids}`);
        assert.deepStrictEqual([...html.matchAll(/class="suiren-scroll" id="suiren-([^"]*)-box"/g)].map((m) => m[1]), expected, `${names}`);
      }
    });
  }

  it("counts a block with an error, and names it by its own name", () => {
    const bad = "A = One\nA: x --> Q: y";
    const text = [block("a"), block("a", bad), block("a")].join("\n");
    const errors = [];
    const md = new MarkdownIt().use(markdownItSuiren, { onError: (e) => errors.push(e) });
    const root = { type: "root", children: ["A = One\nA: x", bad, "A = One\nA: x"].map((value) => ({ type: "code", lang: "swimlane", meta: "a", value })) };
    remarkSuiren({ onError: (e) => errors.push(e) })(root);
    for (const html of [renderMarkdown(text), md.render(text), root.children.map((c) => c.value).join("")]) {
      assert.match(html, /id="suiren-a-3"/);
      assert.doesNotMatch(html, /id="suiren-a-2"/);
    }
    assert.deepStrictEqual(errors.map((e) => e.name), ["a", "a"]);
  });
});
