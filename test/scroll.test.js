/**
 * Sticky lane names while scrolling (DD-037): header and body parts, and
 * the scrollable HTML around them. The real scrolling is checked in
 * Chromium by tools/visual-interaction.mjs.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout, render, renderLayout, renderScrollable, scrollableHtml } from "../dist/index.js";
import { renderMarkdown } from "../dist/markdown.js";

const source = "A = Customer\nB = Sales Department\nA: (Order) --> B: <Approve?> --yes--> B: Ship --> A: ((Done))";

describe("diagram parts", () => {
  const result = layout(parse(source));

  it("draws only the lane header band in the header part, hidden from assistive technology", () => {
    const svg = renderLayout(result, { part: "header", idPrefix: "h" });
    assert.match(svg, new RegExp(`height="${result.headerHeight}" viewBox="0 0 [\\d.]+ ${result.headerHeight}" aria-hidden="true"`));
    assert.match(svg, /class="suiren-lane-title"/);
    assert.doesNotMatch(svg, /suiren-node|suiren-edge|<title id=/);
  });

  it("draws everything below the header in the body part", () => {
    const svg = renderLayout(result, { part: "body", idPrefix: "b" });
    const height = result.height - result.headerHeight;
    assert.match(svg, new RegExp(`height="${height}" viewBox="0 ${result.headerHeight} [\\d.]+ ${height}" role="img"`));
    assert.match(svg, /suiren-node-group/);
    assert.match(svg, /<title id="b-title">/);
  });

  it("draws the whole diagram by default", () => {
    const svg = renderLayout(result);
    assert.match(svg, new RegExp(`height="${result.height}" viewBox="0 0 `));
  });
});

describe("renderScrollable", () => {
  it("puts a sticky header above the body inside a scroll box", () => {
    const html = renderScrollable(source, { interactive: true, theme: "auto" });
    assert.match(html, /^<div class="suiren-scroll" id="[\w-]+-box" style="overflow: auto; max-height: 80vh">/);
    assert.match(html, /<div class="suiren-scroll-header" style="position: sticky; top: 0; z-index: 1; width: max-content; line-height: 0"><svg [^>]*suiren-diagram-header/);
    assert.match(html, /<div class="suiren-scroll-body" style="width: max-content; line-height: 0"><svg [^>]*suiren-diagram-body/);
    // Distinct IDs, so both styles stay scoped to their own part
    const ids = [...html.matchAll(/<svg [^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
    assert.strictEqual(ids.length, 2);
    assert.strictEqual(ids[0], `${ids[1]}-header`);
    // Deterministic
    assert.strictEqual(renderScrollable(source), renderScrollable(source));
  });

  it("takes a maximum height, a CSS length and nothing else (DD-108)", () => {
    assert.match(renderScrollable(source, { maxHeight: "50vh" }), /max-height: 50vh/);
    assert.throws(() => scrollableHtml(layout(parse(source)), { maxHeight: '1px"><x' }), RangeError);
  });

  it("uses a given ID prefix for both parts", () => {
    const html = renderScrollable(source, { idPrefix: "flow" });
    assert.match(html, /id="flow-header"/);
    assert.match(html, /id="flow"/);
  });
});

describe("a printed scroll box (DD-114)", () => {
  /** The rules for print of a box, and the ID they are scoped to */
  const printRules = (html) => {
    const id = /^<div class="suiren-scroll" id="([\w-]+)"/.exec(html)?.[1];
    const style = /^<style>@media print \{ (.*) \}<\/style>$/m.exec(html)?.[1];
    return { id, rules: style === undefined ? [] : [...style.matchAll(/(\S[^{]*?) \{ ([^}]*) \}/g)].map((m) => ({ selector: m[1], body: m[2] })) };
  };

  it("carries rules that show the whole diagram, the lane names once, and scale it to the page", () => {
    const html = renderScrollable(source, { idPrefix: "flow" });
    const { id, rules } = printRules(html);
    assert.strictEqual(id, "flow-box");
    // Right after the box opens, so the box carries it wherever it is pasted
    assert.match(html, /^<div class="suiren-scroll" [^>]*>\n<style>@media print \{/);
    const body = (selector) => rules.filter((r) => r.selector === selector).map((r) => r.body).join(" ");
    assert.match(body('[id="flow-box"]'), /overflow: visible !important; max-height: none !important;/);
    assert.match(body('[id="flow-box"] .suiren-scroll-header'), /position: static !important;/);
    assert.match(body('[id="flow-box"] svg'), /max-width: 100%; height: auto;/);
  });

  it("reaches only its own box: every rule is scoped to its ID, and two boxes have two", () => {
    for (const html of [renderScrollable(source), renderScrollable(`swimlane horizontal\ntitle T\n${source}`, { idPrefix: "9 odd\"id" })]) {
      const { id, rules } = printRules(html);
      assert.ok(rules.length >= 4);
      for (const { selector } of rules) {
        for (const part of selector.split(", ")) assert.ok(part.startsWith(`[id="${id}"]`), `${part} is scoped to ${id}`);
      }
      assert.match(id, /^[A-Za-z0-9_-]+$/);
    }
    assert.notStrictEqual(printRules(renderScrollable(source, { idPrefix: "a" })).id, printRules(renderScrollable(source, { idPrefix: "b" })).id);
  });

  it("shares the width between the lane names and the drawing of horizontal lanes in the proportion of theirs", () => {
    const html = renderScrollable(`swimlane horizontal\n${source}`, { idPrefix: "h" });
    const width = (cls) => Number(new RegExp(`class="${cls}"[^>]*><svg [^>]*?\\swidth="([\\d.]+)"`).exec(html)[1]);
    const [names, drawing] = [width("suiren-scroll-header"), width("suiren-scroll-body")];
    const share = (cls) => Number(new RegExp(`\\.${cls} \\{ width: ([\\d.]+)% !important`).exec(html)[1]);
    assert.ok(Math.abs(share("suiren-scroll-header") - (100 * names) / (names + drawing)) < 0.001);
    assert.ok(Math.abs(share("suiren-scroll-body") - (100 * drawing) / (names + drawing)) < 0.001);
    assert.ok(share("suiren-scroll-header") + share("suiren-scroll-body") <= 100);
  });
});

describe("renderScrollable with horizontal lanes (DD-043)", () => {
  it("puts the lane names in a sticky column at the left", () => {
    const html = renderScrollable(`swimlane horizontal\n${source}`);
    assert.match(html, /^<div class="suiren-scroll" id="[\w-]+-box" style="overflow: auto; max-height: 80vh; display: flex; align-items: flex-start">/);
    assert.match(html, /<div class="suiren-scroll-header" style="position: sticky; left: 0; z-index: 1; flex: none; line-height: 0"><svg [^>]*suiren-diagram-header/);
    assert.match(html, /<div class="suiren-scroll-body" style="flex: none; line-height: 0"><svg [^>]*suiren-diagram-body/);
  });
});

describe("a visible title in the parts and the scroll box (DD-081)", () => {
  const titled = `title Order handling\n${source}`;
  const box = (svg) => /width="([\d.]+)" height="([\d.]+)" viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(svg).slice(1).map(Number);

  for (const orientation of ["vertical", "horizontal"]) {
    it(`gives the title a part of its own above the others, which leave it out (${orientation} lanes)`, () => {
      const result = layout(parse(titled), { orientation });
      const plain = layout(parse(source), { orientation });
      const size = result.title.size;
      const title = renderLayout(result, { part: "title", idPrefix: "t" });
      assert.deepStrictEqual(box(title), [result.width - result.offsetX, size, result.offsetX, result.offsetY, result.width - result.offsetX, size]);
      assert.match(title, /class="suiren-diagram suiren-diagram-title suiren-theme-light" .* aria-hidden="true">/);
      assert.match(title, /<text class="suiren-title-text"[^>]*>Order handling<\/text>/);
      assert.doesNotMatch(title, /suiren-lane|suiren-node|<title|<desc/);
      // Header and body show what they showed without a title, and no title
      for (const part of ["header", "body"]) {
        const svg = renderLayout(result, { part, idPrefix: "p" });
        assert.deepStrictEqual(box(svg), box(renderLayout(plain, { part, idPrefix: "p" })), part);
        assert.doesNotMatch(svg, /suiren-title-text/, part);
      }
      // The whole drawing holds the title's band on top
      const all = box(renderLayout(result));
      assert.deepStrictEqual(all.slice(3), [result.offsetY, ...all.slice(4)]);
      assert.strictEqual(all[1], box(renderLayout(plain))[1] + size);
    });
  }

  /** The divs of a scroll box in order, with their styles */
  const divs = (html) => [...html.matchAll(/<div class="(suiren-scroll[\w-]*)"(?: id="[\w-]+")? style="([^"]*)">/g)].map((m) => `${m[1]}: ${m[2]}`);
  /** The content of one div of the box */
  const inside = (html, name) => new RegExp(`<div class="${name}"[^>]*>([\\s\\S]*?)</div>`).exec(html)[1];

  it("puts the title above the sticky lane names, outside them, so that it scrolls away", () => {
    const html = renderScrollable(titled, { theme: "auto" });
    assert.deepStrictEqual(divs(html), [
      "suiren-scroll: overflow: auto; max-height: 80vh",
      "suiren-scroll-title: width: max-content; line-height: 0",
      "suiren-scroll-header: position: sticky; top: 0; z-index: 1; width: max-content; line-height: 0",
      "suiren-scroll-body: width: max-content; line-height: 0",
    ]);
    assert.match(inside(html, "suiren-scroll-title"), /suiren-diagram-title[\s\S]*>Order handling<\/text>/);
    assert.doesNotMatch(inside(html, "suiren-scroll-header"), /suiren-title-text/);
    // Its own ID, next to the body's; the colors of the reader for its text
    const bodyId = /class="suiren-scroll-body"[^>]*><svg [^>]*id="([^"]+)"/.exec(html)[1];
    assert.match(inside(html, "suiren-scroll-title"), new RegExp(`id="${bodyId}-heading"[\\s\\S]*#${bodyId}-heading \\.suiren-title-text \\{ fill: `));
    // The body names the diagram by the title
    assert.match(inside(html, "suiren-scroll-body"), /<title id="[^"]+">Order handling<\/title>/);
    // Without a title, the box is as it was
    assert.doesNotMatch(renderScrollable(source), /suiren-scroll-title|suiren-scroll-row/);
  });

  it("puts the title above the row of horizontal lanes, which is as wide as the diagram", () => {
    const html = renderScrollable(`swimlane horizontal\ntitle Order handling\n${source}`);
    assert.deepStrictEqual(divs(html), [
      "suiren-scroll: overflow: auto; max-height: 80vh",
      "suiren-scroll-title: width: max-content; line-height: 0",
      "suiren-scroll-row: display: flex; align-items: flex-start; width: max-content",
      "suiren-scroll-header: position: sticky; left: 0; z-index: 1; flex: none; line-height: 0",
      "suiren-scroll-body: flex: none; line-height: 0",
    ]);
    assert.ok(html.endsWith("</div>\n</div>\n</div>"));
    assert.deepStrictEqual(divs(renderScrollable(`swimlane horizontal\n${source}`))[0], "suiren-scroll: overflow: auto; max-height: 80vh; display: flex; align-items: flex-start");
  });
});

describe("ids", () => {
  const phased = "phase Take\nA: (Order) --> B: <Approve?>\nphase Send\nB: <Approve?> --yes--> B: Ship\nB: Ship --> A: ((Done))";
  const lanes = "A = Customer\nB = Sales Department";
  const sources = ["", " horizontal"].flatMap((words) =>
    ["", "title Order handling\n"].flatMap((title) =>
      ["", "group A, B = Our company\n"].flatMap((group) => [phased, phased.replace(/^phase .*\n/gm, "")].map((flow) => `swimlane${words}\n${title}${lanes}\n${group}${flow}`))
    )
  );
  const outputs = {
    "a plain SVG": (s, options) => render(s, options),
    "a scroll box": (s, options) => renderScrollable(s, options),
    "the HTML of a Markdown document": (s, options) => renderMarkdown(`\`\`\`swimlane one\n${s}\n\`\`\`\n\n\`\`\`swimlane\n${s}\n\`\`\`\n`, options),
  };
  for (const [name, draw] of Object.entries(outputs)) {
    it(`stand once in ${name}, and what names the drawing is its <title>`, () => {
      for (const source of sources) {
        for (const options of [{}, { interactive: true, theme: "auto" }]) {
          const html = draw(source, options);
          const ids = [...html.matchAll(/<([\w-]+)[^>]*? id="([^"]*)"/g)].map((m) => [m[2], m[1]]);
          const elements = new Map(ids);
          assert.ok(ids.length > 2);
          assert.deepStrictEqual(ids.map(([id]) => id).filter((id, i, all) => all.indexOf(id) !== i), [], source);
          const named = [...html.matchAll(/aria-labelledby="([^" ]+)/g)].map((m) => elements.get(m[1]));
          assert.ok(named.length > 0 && named.every((element) => element === "title"), source);
        }
      }
    });
  }
});
