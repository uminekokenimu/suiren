/**
 * Unit tests for markdown.ts (DD-032)
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import MarkdownIt from "markdown-it";
import { findSwimlaneBlocks, renderMarkdown, renderSwimlaneHtml, syncMarkdownImages } from "../dist/index.js";
import { refusedBlocks } from "../dist/markdown.js";

const DOC = `# Title

\`\`\`swimlane order-flow
# Order flow
A = Customer
S = Sales
A: (Order) --> S: Ship
\`\`\`

Text between.

\`\`\`\`md
\`\`\`swimlane
A = Not a diagram, inside another fence
\`\`\`
\`\`\`\`

  ~~~swimlane
  A = 顧客
  A: 受付 --> A: 完了
  ~~~
`;

describe("findSwimlaneBlocks", () => {
  it("finds swimlane fences with their name, content, and lines", () => {
    const blocks = findSwimlaneBlocks(DOC);
    assert.strictEqual(blocks.length, 2);
    assert.deepStrictEqual(
      { ...blocks[0], source: blocks[0].source.split("\n").length },
      { name: "order-flow", source: 4, startLine: 3, endLine: 8, offsets: [0, 0, 0, 0, 0] }
    );
    assert.strictEqual(blocks[1].name, null);
    assert.strictEqual(blocks[1].source, "A = 顧客\nA: 受付 --> A: 完了");
    assert.deepStrictEqual([blocks[1].startLine, blocks[1].endLine], [18, 21]);
  });

  it("skips swimlane examples inside longer fences and other languages", () => {
    assert.deepStrictEqual(findSwimlaneBlocks("```js\nA = X\n```\n````\n```swimlane\nA = Y\n```\n````"), []);
  });

  it("ignores invalid names, and tells a backtick fence with backticks in the info, which is text (DD-107)", () => {
    const [block] = findSwimlaneBlocks("```swimlane ../evil\nA = L\n```");
    assert.strictEqual(block.name, null);
    // Text to Markdown, with a reason; its third line opens a fence of another language
    const found = findSwimlaneBlocks("```swimlane `x`\nA = L\n```");
    assert.deepStrictEqual(found.map((b) => [b.source, b.startLine, b.problem?.line, b.problem?.column]), [["", 1, 1, 1]]);
    assert.match(found[0].problem.message, /backtick/);
  });

  it("treats an unclosed block as running to the end", () => {
    const [block] = findSwimlaneBlocks("text\n```swimlane\nA = L\nA: X");
    assert.strictEqual(block.source, "A = L\nA: X");
    assert.strictEqual(block.endLine, 4);
  });

  it("accepts CRLF line endings", () => {
    const [block] = findSwimlaneBlocks("```swimlane\r\nA = L\r\n```\r\n");
    assert.strictEqual(block.source, "A = L");
  });
});

describe("renderMarkdown", () => {
  it("replaces each block with inline SVG and keeps everything else", () => {
    const html = renderMarkdown(DOC);
    assert.strictEqual((html.match(/<div class="suiren-diagram-block">\n<div class="suiren-scroll" /g) ?? []).length, 2);
    assert.ok(html.includes("Text between."));
    assert.ok(html.includes("A = Not a diagram, inside another fence"));
    assert.ok(!html.includes("```swimlane order-flow"));
  });

  it("titles diagrams by their first comment and gives each unique IDs", () => {
    const html = renderMarkdown(DOC);
    assert.match(html, /<title id="suiren-order-flow-title">Order flow<\/title>/);
    assert.match(html, /id="suiren-diagram-1"/);
    assert.match(renderMarkdown(DOC, { namePrefix: "readme", idPrefix: "x" }), /id="x-readme-1"/);
  });

  it("uses the auto theme unless told otherwise", () => {
    assert.match(renderMarkdown(DOC), /suiren-theme-auto/);
    assert.match(renderMarkdown(DOC, { theme: "dark" }), /suiren-theme-dark/);
  });

  it("keeps a broken block visible with an error above it", () => {
    const html = renderMarkdown("intro\n\n```swimlane\nA = L\nB: X --> A: Y\n```\n");
    assert.match(html, /<p class="suiren-error"><strong>Swimlane diagram error<\/strong> \(line 5, column 1\): Undefined lane alias &#39;B&#39;/);
    assert.ok(html.includes("```swimlane\nA = L\nB: X --> A: Y\n```"));
  });

  it("shows the source below an error as written, also where a tab stands before the fence", () => {
    const below = (markdown) => renderMarkdown(markdown).split("</p>\n\n")[1];
    assert.strictEqual(below("-\t```swimlane\n    A = One\n    Q: x\n    ```\n"), "    ```swimlane\n    A = One\n    Q: x\n    ```\n");
    assert.strictEqual(below("- a\n\n\t```swimlane\n\tA = One\n\tQ: x\n\t```\n"), "    ```swimlane\n\tA = One\n\tQ: x\n\t```\n");
    assert.strictEqual(below("-\t~~~~swimlane 受注\n    A = 受付\n    Q: 依頼\n    ~~~~\n"), "    ~~~~swimlane 受注\n    A = 受付\n    Q: 依頼\n    ~~~~\n");
  });

  it("shows the source below an error as one fenced block, also where a tab follows the marks of quotes", () => {
    // The source's lines keep their own marks, so a space of a tab may stay before their text
    const fences = (markdown) =>
      new MarkdownIt({ html: true }).parse(renderMarkdown(markdown), {}).filter((t) => t.type === "fence").map((t) => t.content.replace(/^ +/gm, ""));
    assert.deepStrictEqual(fences(">>\t```swimlane\n>>\tA = One\n>>\tQ: x\n>>\t```\n\nAfter\n"), ["A = One\nQ: x\n"]);
    assert.deepStrictEqual(fences("> >\t>\t```swimlane\n> >\t>\tA = 受付\n> >\t>\tQ: 依頼\n> >\t>\t```\n\nあと\n"), ["A = 受付\nQ: 依頼\n"]);
  });

  it("returns documents without diagrams unchanged", () => {
    assert.strictEqual(renderMarkdown("# Just text\r\n"), "# Just text\r\n");
  });
});

describe("syncMarkdownImages", () => {
  it("returns an SVG per block and adds image links after the blocks", () => {
    const result = syncMarkdownImages(DOC, { namePrefix: "readme" });
    assert.deepStrictEqual(result.images.map((i) => i.path), ["diagrams/order-flow.svg", "diagrams/readme-1.svg"]);
    assert.ok(result.images.every((i) => i.svg.startsWith("<svg ")));
    assert.ok(
      result.markdown.includes(
        "```\n\n<!-- suiren:begin order-flow -->\n![Order flow](diagrams/order-flow.svg)\n<!-- suiren:end -->\n\nText between."
      )
    );
    assert.ok(result.markdown.includes("<!-- suiren:begin readme-1 -->\n![readme-1](diagrams/readme-1.svg)"));
    assert.deepStrictEqual(result.errors, []);
  });

  it("is idempotent and updates links in place", () => {
    const once = syncMarkdownImages(DOC).markdown;
    assert.strictEqual(syncMarkdownImages(once).markdown, once);
    // A renamed block replaces its old link instead of adding a second one
    const renamed = once.replace("```swimlane order-flow", "```swimlane orders");
    const updated = syncMarkdownImages(renamed).markdown;
    assert.strictEqual((updated.match(/suiren:begin/g) ?? []).length, 2);
    assert.ok(updated.includes("![Order flow](diagrams/orders.svg)"));
  });

  it("updates a region where it was moved, such as above a folded block", () => {
    const doc = [
      "<!-- suiren:begin a -->",
      "![old link](old.svg)",
      "<!-- suiren:end -->",
      "",
      "<details>",
      "",
      "```swimlane a",
      "# Folded",
      "A = L",
      "```",
      "",
      "</details>",
    ].join("\n");
    const { markdown } = syncMarkdownImages(doc);
    assert.strictEqual(
      markdown,
      doc.replace("![old link](old.svg)", "![Folded](diagrams/a.svg)")
    );
  });

  it("ignores markers inside code blocks", () => {
    const doc = "```md\n<!-- suiren:begin a -->\nx\n<!-- suiren:end -->\n```\n\n```swimlane a\nA = L\n```";
    const { markdown } = syncMarkdownImages(doc);
    assert.ok(markdown.startsWith("```md\n<!-- suiren:begin a -->\nx\n<!-- suiren:end -->\n```"));
    assert.ok(markdown.endsWith("```\n\n<!-- suiren:begin a -->\n![a](diagrams/a.svg)\n<!-- suiren:end -->"));
  });

  it("uses the image folder option and encodes paths", () => {
    const result = syncMarkdownImages("```swimlane a\nA = L\n```", { imageDir: "docs/my images/" });
    assert.strictEqual(result.images[0].path, "docs/my images/a.svg");
    assert.match(result.markdown, /!\[a\]\(docs\/my%20images\/a\.svg\)/);
    assert.strictEqual(syncMarkdownImages("```swimlane a\nA = L\n```", { imageDir: "" }).images[0].path, "a.svg");
  });

  it("escapes brackets in alt text", () => {
    const { markdown } = syncMarkdownImages("```swimlane a\n# Step [1]\nA = L\n```");
    assert.ok(markdown.includes("![Step \\[1\\]](diagrams/a.svg)"));
  });

  it("keeps the marks of Markdown in a title as text of the alt text", () => {
    const titles = [
      "a *b* c", "**急ぎ**", "受注 *至急*", "_a_", "_受注_", "a_ b", "run `npm`", "~~old~~ new", "a <b> c", "<https://example.com>",
      "&lt; &amp; &#38; &#x26;", "Step [1] \\ 2", "a_b", "R&D", "受注_出荷", "v2_1 & R&D;",
    ];
    const unescape = (text) => text.replace(/&(lt|gt|quot|amp);/g, (_, n) => ({ lt: "<", gt: ">", quot: '"', amp: "&" })[n]);
    for (const title of titles) {
      const { markdown } = syncMarkdownImages(`\`\`\`swimlane a\ntitle ${title}\nA = L\n\`\`\``);
      const alt = /<img [^>]*alt="([^"]*)"/.exec(new MarkdownIt().render(markdown));
      assert.strictEqual(alt && unescape(alt[1]), title, markdown);
      assert.strictEqual(syncMarkdownImages(markdown).markdown, markdown);
    }
    for (const title of ["a_b", "R&D", "受注_出荷"]) {
      assert.ok(syncMarkdownImages(`\`\`\`swimlane a\ntitle ${title}\nA = L\n\`\`\``).markdown.includes(`![${title}](`), title);
    }
  });

  it("takes the alt text and the diagram's title from a title line, over the first comment and the options (DD-081)", () => {
    const { markdown, images } = syncMarkdownImages("```swimlane a\n# A comment [1]\ntitle Order [handling]\nA = L\n```", { title: "option" });
    assert.ok(markdown.includes("![Order \\[handling\\]](diagrams/a.svg)"), markdown);
    assert.match(images[0].svg, /<title id="suiren-a-title">Order \[handling\]<\/title>/);
    assert.match(images[0].svg, /class="suiren-title-text"/);
    // Without one, the first comment line names it as before
    assert.ok(syncMarkdownImages("```swimlane a\n# A comment\nA = L\n```").markdown.includes("![A comment](diagrams/a.svg)"));
    const html = renderMarkdown("```swimlane b\n# A comment\ntitle 受注から出荷まで\nA = L\n```\n", { title: "option" });
    assert.match(html, /<title id="suiren-b-title">受注から出荷まで<\/title>/);
    assert.doesNotMatch(html, /A comment<\/title>|option/);
  });

  it("reports errors with document lines and keeps the old image link", () => {
    const doc = syncMarkdownImages("```swimlane a\nA = L\n```").markdown.replace("A = L", "A = L\nB: X");
    const result = syncMarkdownImages(doc);
    assert.deepStrictEqual(result.errors, [
      { name: "a", message: "Undefined lane alias 'B' in node 'B: X'", line: 3, column: 1 },
    ]);
    assert.strictEqual(result.markdown, doc);
    assert.deepStrictEqual(result.images, []);
  });

  it("gives an error in an indented block the column of the document (DD-086)", () => {
    // Under a list item: the block's lines lost two spaces, and one line of a block indented by three lost only one
    const listed = "- Item\n\n  ```swimlane a\n  A = L\n  Q: x\n  ```\n";
    const shallow = "   ```swimlane b\n   A = L\n Q: x\n   ```\n";
    const plain = "```swimlane c\nA = L\n  Q: x\n```\n";
    const place = (doc) => syncMarkdownImages(doc).errors.map((e) => [e.line, e.column]);
    assert.deepStrictEqual(place(listed), [[5, 3]]);
    assert.deepStrictEqual(place(shallow), [[3, 2]]);
    assert.deepStrictEqual(place(plain), [[3, 3]]);
    // The same in the error that renderMarkdown shows above the block
    assert.match(renderMarkdown(listed), /\(line 5, column 3\): Undefined lane alias/);
    assert.match(renderMarkdown(shallow), /\(line 3, column 2\): Undefined lane alias/);
    // One block's source alone has no document to count in: the column of the source (the plugins pass the document, DD-093)
    assert.deepStrictEqual(renderSwimlaneHtml("A = L\nQ: x", { startLine: 3 }).error, { name: "diagram", message: "Undefined lane alias 'Q' in node 'Q: x'", line: 5, column: 1 });
  });

  it("keeps CRLF line endings", () => {
    const { markdown } = syncMarkdownImages("```swimlane a\r\nA = L\r\n```\r\n");
    assert.ok(markdown.includes("<!-- suiren:begin a -->\r\n![a](diagrams/a.svg)\r\n<!-- suiren:end -->"));
    assert.ok(!/[^\r]\n/.test(markdown));
  });

  it("adds a link when an unterminated marker follows", () => {
    const { markdown } = syncMarkdownImages("```swimlane a\nA = L\n```\n<!-- suiren:begin a -->\nleft over");
    assert.strictEqual((markdown.match(/suiren:end/g) ?? []).length, 1);
    assert.ok(markdown.endsWith("<!-- suiren:begin a -->\nleft over"));
  });
});

describe("syncMarkdownImages: work that grows with the document (DD-073)", () => {
  /** Lines read (String#trim) and fences looked through (Array#some, by length) while the document is synced */
  const work = (markdown) => {
    const [trim, some] = [String.prototype.trim, Array.prototype.some];
    let count = 0;
    String.prototype.trim = function () {
      count++;
      return trim.call(this);
    };
    Array.prototype.some = function (...args) {
      count += this.length;
      return some.apply(this, args);
    };
    try {
      syncMarkdownImages(markdown);
    } finally {
      [String.prototype.trim, Array.prototype.some] = [trim, some];
    }
    return count;
  };

  it("reads each line once, however many begin markers lack an end and however many code blocks there are", () => {
    const n = 3000;
    // Begin markers without an end: each one read on to the end of the document before
    const unended = "<!-- suiren:begin a -->\n".repeat(n);
    assert.ok(work(unended) <= 4 * n, `${work(unended)} for ${n} lines`);
    // Many code blocks, then many regions: each marker looked through every block before
    const fenced = "```\n```\n".repeat(n) + "<!-- suiren:begin a -->\n<!-- suiren:end -->\n".repeat(n);
    assert.ok(work(fenced) <= 4 * 4 * n, `${work(fenced)} for ${4 * n} lines`);
    // A begin marker with another one before the next end has no end (DD-107): b's region stays, a gets one after its block
    const nested = "<!-- suiren:begin a -->\n<!-- suiren:begin b -->\nx\n<!-- suiren:end -->\n```swimlane a\nA = L\nA: X\n```\n";
    const synced = syncMarkdownImages(nested).markdown;
    assert.strictEqual(synced, `${nested}\n<!-- suiren:begin a -->\n![a](diagrams/a.svg)\n<!-- suiren:end -->\n`);
    assert.strictEqual(syncMarkdownImages(synced).markdown, synced);
  });
});

describe("what is no text, given where a document's text goes", () => {
  it("is refused with the argument's name", () => {
    const functions = [
      [findSwimlaneBlocks, "markdown"],
      [renderMarkdown, "markdown"],
      [syncMarkdownImages, "markdown"],
      [refusedBlocks, "markdown"],
      [renderSwimlaneHtml, "source"],
    ];
    for (const [fn, name] of functions) {
      for (const value of [undefined, null, 5, {}, ["A = L"], Buffer.from("A = L")]) {
        assert.throws(() => fn(value), (e) => e instanceof RangeError && e.message.includes(`'${name}'`) && /a text/.test(e.message), `${fn.name}(${String(value)})`);
      }
    }
  });
});
