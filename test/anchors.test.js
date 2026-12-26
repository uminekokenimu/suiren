/**
 * Tests for anchors.ts (DD-055): where steps are written and drawn, the
 * longest run of them in order, and the map between lines and scroll
 * positions; and the line anchors of inline Markdown diagrams.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { layout, lineAnchors, locate, parse, renderMarkdown, renderSwimlaneHtml } from "../dist/index.js";
import { increasingAnchors, lineMap, lineOfPosition, positionOfLine, rowStarts } from "../dist/anchors.js";
import { remarkSuiren } from "../dist/remark.js";

const SOURCE = "C = Customer\nS = Sales\nC: (Order) --> S: <Ok?> --yes--> S: Ship\nS: <Ok?> --no--> C: ((Cancel))\nS: Ship --> C: ((Received))";

describe("lineAnchors", () => {
  it("puts one anchor per line at the first step written on it, also one written before, where it is drawn", () => {
    const result = layout(parse(SOURCE));
    const anchors = lineAnchors(locate(SOURCE), result);
    // Lines 4 and 5 start with steps written on line 3
    assert.deepStrictEqual(anchors.map((a) => [a.line, a.id]), [[3, "C:Order"], [4, "S:Ok?"], [5, "S:Ship"]]);
    const node = (id) => result.nodes.find((n) => n.id === id);
    const order = node("C:Order");
    const ok = node("S:Ok?");
    // Its row is topped by the decision beside it, which is taller
    assert.strictEqual(order.y, ok.y);
    assert.ok(ok.height > order.height);
    assert.deepStrictEqual(anchors[0], { line: 3, id: "C:Order", x: order.x - order.width / 2, y: order.y - order.height / 2, width: order.width, height: order.height, rowTop: ok.y - ok.height / 2 });
    assert.strictEqual(anchors[1].rowTop, anchors[0].rowTop);
    assert.strictEqual(anchors[2].rowTop, anchors[2].y);
  });
});

describe("rowStarts", () => {
  it("gives each step the start of the steps centered with it", () => {
    const starts = rowStarts([
      { start: 80, end: 120 }, // a box
      { start: 175, end: 225 },
      { start: 75, end: 125 }, // a decision beside the box
      { start: 79.6, end: 120.2 }, // measured, off by a fraction
      { start: 300, end: 340 },
    ]);
    assert.deepStrictEqual(starts, [75, 175, 75, 75, 300]);
    assert.deepStrictEqual(rowStarts([]), []);
  });

  it("keeps steps side by side in order where their own tops would not be", () => {
    const shapes = [{ start: 80, end: 120 }, { start: 75, end: 125 }];
    assert.strictEqual(increasingAnchors(shapes, (e) => e.start).length, 1);
    const rows = rowStarts(shapes);
    assert.strictEqual(increasingAnchors(shapes, (e) => rows[shapes.indexOf(e)]).length, 2);
  });

  it("skips an extent without a finite center, and gives the others their rows", () => {
    for (const broken of [{ start: 90 }, { end: 100 }, { start: 90, end: NaN }, { start: 90, end: Infinity }, {}]) {
      const starts = rowStarts([{ start: 80, end: 120 }, broken, { start: 75, end: 125 }, { start: 300, end: 340 }]);
      assert.deepStrictEqual(starts, [75, NaN, 75, 300]);
      assert.deepStrictEqual(rowStarts([broken]), [NaN]);
      // The map drops the place that has no position
      const points = starts.map((position, i) => ({ line: i + 1, position }));
      assert.deepStrictEqual(lineMap(points, { line: 9, position: 500 }).points.map((p) => p.line), [0, 1, 3, 4, 9]);
    }
  });
});

describe("increasingAnchors", () => {
  const y = (a) => a;
  it("keeps the longest run that never goes back, equal positions included", () => {
    assert.deepStrictEqual(increasingAnchors([10, 20, 20, 30], y), [10, 20, 20, 30]);
    assert.deepStrictEqual(increasingAnchors([10, 50, 20, 30, 40], y), [10, 20, 30, 40]);
    assert.deepStrictEqual(increasingAnchors([], y), []);
  });

  it("does not let one step drawn low early on drop the rest, as a greedy filter would", () => {
    const run = increasingAnchors([0, 900, 100, 200, 300, 400, 950], y);
    assert.deepStrictEqual(run, [0, 100, 200, 300, 400, 950]);
    // A greedy filter (keep what is not below the last one kept) keeps 0, 900, 950
    const greedy = [];
    for (const p of [0, 900, 100, 200, 300, 400, 950]) if (!greedy.length || p >= greedy.at(-1)) greedy.push(p);
    assert.deepStrictEqual(greedy, [0, 900, 950]);
  });

  it("leaves out positions that are no finite numbers", () => {
    assert.deepStrictEqual(increasingAnchors([100, NaN], y), [100]);
    assert.deepStrictEqual(increasingAnchors([NaN, 10, NaN, 20, NaN, 30], y), [10, 20, 30]);
    assert.deepStrictEqual(increasingAnchors([-Infinity, 10, Infinity, 20], y), [10, 20]);
    assert.deepStrictEqual(increasingAnchors([NaN, Infinity], y), []);
  });

  it("keeps the anchors' order and objects; of runs as long, the one that stays lowest", () => {
    const anchors = [{ line: 1, y: 5 }, { line: 2, y: 1 }, { line: 3, y: 9 }];
    assert.deepStrictEqual(increasingAnchors(anchors, (a) => a.y), [anchors[1], anchors[2]]);
  });
});

describe("lineMap", () => {
  const map = lineMap(
    [
      { line: 10, position: 100 },
      { line: 20, position: 100 },
      { line: 30, position: 300 },
      { line: 25, position: 50 }, // out of order: dropped
    ],
    { line: 40, position: 500 }
  );

  it("starts at 0, keeps points in order, and ends at the last line and the largest position", () => {
    assert.deepStrictEqual(map.points, [
      { line: 0, position: 0 },
      { line: 10, position: 100 },
      { line: 20, position: 100 },
      { line: 30, position: 300 },
      { line: 40, position: 500 },
    ]);
    assert.deepStrictEqual(lineMap([{ line: 5, position: 999 }], { line: 9, position: 200 }).points, [
      { line: 0, position: 0 },
      { line: 5, position: 200 },
      { line: 9, position: 200 },
    ]);
  });

  it("maps lines to positions and back, between and at the points", () => {
    assert.strictEqual(positionOfLine(map, 5), 50);
    assert.strictEqual(positionOfLine(map, 25), 200);
    assert.strictEqual(positionOfLine(map, -3), 0);
    assert.strictEqual(positionOfLine(map, 99), 500);
    assert.strictEqual(lineOfPosition(map, 200), 25);
    assert.strictEqual(lineOfPosition(map, 400), 35);
    assert.strictEqual(lineOfPosition(map, -1), 0);
    assert.strictEqual(lineOfPosition(map, 9999), 40);
    for (const line of [0, 3, 12.5, 27, 31, 40]) {
      const back = lineOfPosition(map, positionOfLine(map, line));
      if (line < 10 || line > 20) assert.ok(Math.abs(back - line) < 1e-9, `${line} -> ${back}`);
    }
  });

  it("gives the first of several lines that share a position", () => {
    assert.strictEqual(lineOfPosition(map, 100), 10);
    const flatEnd = lineMap([{ line: 5, position: 300 }], { line: 9, position: 300 });
    assert.strictEqual(lineOfPosition(flatEnd, 300), 5);
  });
});

describe("line anchors in Markdown (DD-055)", () => {
  const md = `# Doc\n\nText.\n\n\`\`\`swimlane flow\n${SOURCE}\n\`\`\`\n`;

  it("draws the diagram at full height with anchors at the steps, lines counted from 0 in the document", () => {
    const html = renderMarkdown(md, { lineAnchors: true, theme: "light" });
    assert.match(html, /<div class="suiren-diagram-block" style="position: relative" data-suiren-lines="[^"]+">/);
    assert.match(html, /max-height: none/);
    // The block starts on line 5 (1-based); its third line is line 7 (0-based)
    const lines = [...html.matchAll(/<span class="suiren-line-anchor" data-line="(\d+)"/g)].map((m) => Number(m[1]));
    assert.deepStrictEqual(lines, [7, 8, 9]);
    const steps = JSON.parse(/data-suiren-lines="([^"]+)"/.exec(html)[1].replace(/&quot;/g, '"'));
    assert.deepStrictEqual(steps, { 7: ["C:Order", "S:Ok?", "S:Ship"], 8: ["S:Ok?", "C:Cancel"], 9: ["S:Ship", "C:Received"] });
  });

  it("leaves anchors in order of position only, below the lane names", () => {
    const { html } = renderSwimlaneHtml(SOURCE, { lineAnchors: true, anchorClass: "code-line", startLine: 1 });
    const tops = [...html.matchAll(/data-line="\d+" aria-hidden="true" style="position: absolute; left: 0; top: (\d+)px/g)].map((m) => Number(m[1]));
    assert.deepStrictEqual(tops, [...tops].sort((a, b) => a - b));
    assert.match(html, /class="suiren-line-anchor code-line"/);
  });

  it("maps a title line above the steps to the top of the drawing, and keeps the steps right below its band (DD-081)", () => {
    const plain = renderSwimlaneHtml(SOURCE, { lineAnchors: true, startLine: 1 }).html;
    const { html } = renderSwimlaneHtml(`title Orders\n${SOURCE}`, { lineAnchors: true, startLine: 1 });
    const anchors = (text) => [...text.matchAll(/data-line="(\d+)" aria-hidden="true" style="position: absolute; left: 0; top: (\d+)px/g)].map((m) => [Number(m[1]), Number(m[2])]);
    const size = layout(parse(`title Orders\n${SOURCE}`)).title.size;
    // The title line is the block's first; the steps are one line further down and the band's height lower
    assert.deepStrictEqual(anchors(html), [[1, 0], ...anchors(plain).map(([line, top]) => [line + 1, top + size])]);
    // A title line written below steps gets no anchor of its own
    const below = renderSwimlaneHtml(`${SOURCE}\ntitle Orders`, { lineAnchors: true, startLine: 1 }).html;
    assert.deepStrictEqual(anchors(below), anchors(plain).map(([line, top]) => [line, top + size]));
  });

  it("changes nothing without the option", () => {
    const html = renderMarkdown(md);
    assert.doesNotMatch(html, /suiren-line-anchor|data-suiren-lines|max-height: none"/);
    assert.match(html, /<div class="suiren-diagram-block">/);
  });

  it("works in the remark plugin, with the lines of the Markdown file", () => {
    const root = { type: "root", children: [{ type: "code", lang: "swimlane", value: SOURCE, position: { start: { line: 5, column: 1 } } }] };
    remarkSuiren({ lineAnchors: true })(root);
    assert.deepStrictEqual([...root.children[0].value.matchAll(/data-line="(\d+)"/g)].map((m) => Number(m[1])), [7, 8, 9]);
  });
});
