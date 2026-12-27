/**
 * A long label on an arrow is written on two lines (DD-156): placement makes
 * room for the two lines, labelling places them, and the renderer writes them.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { layout, layoutWithEffort } from "../dist/layout.js";
import { integrate } from "../dist/integrating.js";
import { ask } from "../dist/asking.js";
import { plainSums } from "../dist/evaluation.js";
import { route } from "../dist/routing.js";
import { even, label } from "../dist/labelling.js";
import { placeLabels } from "../dist/labels.js";
import { place } from "../dist/placement.js";
import { finish, leastArea, withMarks, withTitle } from "../dist/finishing.js";
import { richDiagram } from "./generators.js";
import { parse } from "../dist/parser.js";
import { render } from "../dist/renderer.js";
import { getTextEm } from "../dist/utils.js";
import { textMeasure } from "../dist/metrics.js";
import { evaluate } from "./evaluation.js";
import { checkLayout } from "./invariants.js";

/** Font size of labels under the default options, the height of a tag with one line, and of one with two */
const [FONT, ONE_LINE, TWO_LINES] = [12, 16, 30];
/** Room beside the text in its tag, on each side */
const PADDING = 4;
/** What placement leaves of a straight line beside its label: 20 px bare and 10 for the head (DD-146) */
const BESIDE = 30;

const LONG = "a label that is rather long for the gap";

/** The label of the first arrow that has one, with its box and the lines written in the drawing */
function labelOf(source, options = {}) {
  const { result, effort } = layoutWithEffort(parse(source), options);
  const edge = result.edges.find((e) => e.label);
  const svg = render(result, options);
  const text = /<text class="suiren-edge-label"[^>]*>(.*?)<\/text>/.exec(svg)[1];
  const lines = text.includes("<tspan") ? [...text.matchAll(/<tspan[^>]*>(.*?)<\/tspan>/g)].map((m) => m[1]) : [text];
  return { result, effort, edge, box: edge.labelBox, svg, text, lines };
}

/** Free length between the two steps of an arrow along the straight line that joins them */
function gapOf(result, edge) {
  const [a, b] = [edge.source, edge.target].map((id) => result.nodes.find((n) => n.id === id));
  return Math.max(Math.abs(a.x - b.x) - (a.width + b.width) / 2, Math.abs(a.y - b.y) - (a.height + b.height) / 2);
}

/** Width of a tag around these lines */
function tagWidth(lines, options = {}) {
  return Math.ceil((Math.max(...lines.map((line) => getTextEm(line, textMeasure(options)))) * FONT) / 2 - 1e-9) * 2 + 2 * PADDING;
}

describe("a long label on an arrow (DD-156)", () => {
  it("is written on two lines, and two lanes move apart by the wider line alone", () => {
    const source = (label) => `S = Sales\nA = Accounting\nS: Ask --${label}--> A: Check`;
    const { result, effort, edge, box, lines } = labelOf(source(LONG));
    assert.strictEqual(effort.passes, 1);
    assert.deepStrictEqual(lines, ["a label that is rather", "long for the gap"]);
    assert.deepStrictEqual([box.width, box.height], [tagWidth(lines), TWO_LINES]);
    // On one line it took 228 px of the gap, and the lanes with it
    assert.ok(tagWidth([LONG]) > 1.7 * box.width, `${tagWidth([LONG])} ${box.width}`);
    assert.strictEqual(gapOf(result, edge), box.width + BESIDE);
    assert.deepStrictEqual([edge.waypoints, evaluate(result).whole.textsHideLine, checkLayout(result)], [[], 0, []]);
  });

  it("takes half the length of a row with horizontal lanes too", () => {
    const { result, effort, edge, box, lines } = labelOf(`A = a\nA: Ask --${LONG}--> A: Check`, { orientation: "horizontal" });
    assert.strictEqual(effort.passes, 1);
    assert.deepStrictEqual([lines.length, box.width, box.height], [2, tagWidth(lines), TWO_LINES]);
    assert.strictEqual(gapOf(result, edge), box.width + BESIDE);
    assert.deepStrictEqual([evaluate(result).whole.textsHideLine, checkLayout(result)], [0, []]);
  });

  it("breaks where names break: between words, and in Japanese between phrases", () => {
    for (const [label, expected] of [
      ["A long label on an arrow", ["A long label", "on an arrow"]],
      ["担当者が内容を確認してから差し戻す", ["担当者が内容を", "確認してから差し戻す"]],
      ["Approved by the 部長 after review", ["Approved by the", "部長 after review"]],
      ["（担当者の確認が必要です）", ["（担当者の確認が", "必要です）"]],
    ]) {
      assert.deepStrictEqual(labelOf(`A = a\nB = b\nA: Ask --${label}--> B: Check`).lines, expected);
    }
  });

  it("stays whole when it is a single word, and when it is no wider than 120 px", () => {
    for (const label of ["Supercalifragilisticexpialidocious", "https://example.com/a/long/path", "yes", "差戻し", "確認してから差し戻す"]) {
      const { box, text, svg } = labelOf(`A = a\nB = b\nA: Ask --${label}--> B: Check`);
      assert.deepStrictEqual([box.width, box.height, text], [tagWidth([label]), ONE_LINE, label], label);
      assert.ok(!/<text class="suiren-edge-label"[^>]*><(title|tspan)/.test(svg), label);
    }
    // The limit is the width of the text: 10 em of the label's size
    assert.deepStrictEqual([getTextEm("確認してから差し戻す") * FONT, getTextEm("確認してから差し戻す。") * FONT], [120, 132]);
    assert.deepStrictEqual(labelOf("A = a\nB = b\nA: Ask --確認してから差し戻す。--> B: Check").lines, ["確認してから", "差し戻す。"]);
  });

  it("is one label for a screen reader, and the tag holds both lines", () => {
    const { svg, box, lines } = labelOf(`A = a\nB = b\nA: Ask --${LONG}--> B: Check`, { interactive: true });
    // The whole label is the name of the text, as for a wrapped name of a group of lanes; the descriptions of the two steps say it whole too
    assert.ok(svg.includes(`<title>${LONG}</title><tspan`), svg);
    assert.strictEqual(svg.match(/<desc[^>]*>[^<]*a label that is rather long for the gap/g).length, 2);
    const ys = [...svg.matchAll(/<tspan x="([\d.]+)" y="([\d.]+)">[^<]*<\/tspan>/g)].filter((m) => lines.includes(m[0].replace(/<[^>]*>/g, ""))).map((m) => [Number(m[1]), Number(m[2])]);
    assert.strictEqual(ys.length, 2);
    for (const [x, y] of ys) assert.ok(x === box.x + box.width / 2 && y - FONT > box.y - 1 && y < box.y + box.height, `${x} ${y} ${JSON.stringify(box)}`);
    assert.strictEqual(ys[1][1] - ys[0][1], TWO_LINES - ONE_LINE);
    // The corners of the tag stay those of a tag with one line
    assert.ok(svg.includes(`width="${box.width}" height="${box.height}" rx="${ONE_LINE / 2}"`));
  });

  it("has the same two lines however text is measured: the tag is made for the lines that are written", () => {
    for (const options of [{ textMetrics: "monospace" }, { textMetrics: "wide" }, { textWidthScale: 1.5 }, { fontFamily: "Courier New, monospace" }]) {
      for (const label of [LONG, "担当者が内容を確認してから差し戻す"]) {
        const { box, lines } = labelOf(`A = a\nB = b\nA: Ask --${label}--> B: Check`, options);
        assert.deepStrictEqual([lines, box.width, box.height], [labelOf(`A = a\nB = b\nA: Ask --${label}--> B: Check`).lines, tagWidth(lines, options), TWO_LINES], JSON.stringify(options));
      }
    }
  });

  it("is written on one line in a tag of one line, as a drawing from outside may have it", () => {
    const result = layout(parse(`A = a\nB = b\nA: Ask --${LONG}--> B: Check`));
    const edges = result.edges.map((e) => ({ ...e, labelBox: { ...e.labelBox, width: tagWidth([LONG]), height: ONE_LINE } }));
    assert.ok(render({ ...result, edges }).includes(`text-anchor="middle">${LONG}</text>`));
  });
});

/** The label of the seeded drawings: 152 px wide on one line, 78 px on two */
const SEEDED = "A long label on an arrow";
/** The sizes of labels under the default options */
const SIZES = { labelFontSize: FONT, labelHeight: ONE_LINE, text: {}, transposed: false, headerHeight: 0 };

describe("two lines are given no more room than one (DD-156)", () => {
  it("a long label has one line where its two have no clear place", () => {
    // Two other lines run 15 px above and below: 16 px of tag fit between them, 30 do not
    const routes = [[{ x: 0, y: 100 }, { x: 400, y: 100 }], [{ x: 0, y: 85 }, { x: 400, y: 85 }], [{ x: 0, y: 115 }, { x: 400, y: 115 }]];
    const { boxes, penalty } = placeLabels([{ from: "a", label: SEEDED }, { from: "b", label: null }, { from: "c", label: null }], routes, [], SIZES);
    assert.deepStrictEqual([boxes[0].height, penalty], [ONE_LINE, 0]);
  });

  it("a label without a clear place on the room made for its two lines asks for no more room", () => {
    // 140 px between two steps carry two lines and not one; another line crosses them in the middle
    const routes = [[{ x: 0, y: 100 }, { x: 140, y: 100 }], [{ x: 62, y: 0 }, { x: 62, y: 300 }]];
    const arrows = [{ from: "a", label: SEEDED }, { from: "b", label: null }];
    for (const onOneLine of [false, true]) {
      const { boxes, penalty } = placeLabels(arrows, routes, [], SIZES, onOneLine);
      assert.deepStrictEqual([boxes[0].height, penalty], [TWO_LINES, 0], onOneLine ? "as one line would report" : "as written");
    }
  });

  /** A drawing of two steps whose rounds report what a test says: by round, the penalty of the labels as written and with one line each */
  function roundsReporting(asWritten, onOneLine) {
    const made = [];
    const round = new Map();
    const parts = {
      place, ask, route, even, finish, withTitle, withMarks, leastArea, plainSums,
      label: (request, lines, ...rest) => {
        round.set(lines, made.length);
        const labels = { ...label(request, lines, ...rest), penalty: asWritten[made.length] };
        made.push(labels);
        return labels;
      },
      labelOnOneLine: (request, lines, content, placed, settings, labels) => ({ ...labels, penalty: onOneLine[round.get(lines)] }),
    };
    const content = parse("A = A\nA: one -> A: two : ok\n");
    const { result, effort } = integrate({ content, mode: "document", settings: {}, maxWork: Infinity }, parts);
    const heights = made.map((_, times) => finish(place(content, {}, times === 0 ? [] : [{ ask: "room", times }]), null, content).height);
    return { kept: heights.indexOf(result.height), passes: effort.passes };
  }

  it("more room is not taken where it gives only the two lines a place", () => {
    assert.deepStrictEqual(roundsReporting([1, 1, 1, 0, 0, 0], [1, 1, 1, 1, 1, 1]), { kept: 0, passes: 6 });
  });

  it("two lines take the first round that is as good as the one that one line would be given", () => {
    assert.deepStrictEqual(roundsReporting([1, 0, 0, 0, 0, 0], [1, 1, 1, 1, 0, 0]), { kept: 1, passes: 5 });
    assert.deepStrictEqual(roundsReporting([0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1]), { kept: 0, passes: 1 }, "a first round without a fault is the drawing");
    assert.deepStrictEqual(roundsReporting([2, 1, 1, 1, 1, 1], [2, 2, 2, 1, 1, 1]), { kept: 1, passes: 6 }, "where no round is clean");
  });

  // The area of each drawing with one line for every label
  const WITH_ONE_LINE = [
    [220, {}, 508 * 2550, "more room gave only the two lines a place"],
    [130, {}, 2730 * 390, "the two lines had no clear place where one line had"],
    [220, { orientation: "horizontal" }, 4518 * 252, "the two lines had no clear place where one line had"],
    [282, {}, 1425 * 1348, "a line crossed the room made for the two lines"],
    [115, { orientation: "horizontal" }, 2399 * 680, "a line crossed the room made for the two lines"],
    [164, {}, 674 * 1256, "one line lost its place in lanes that two lines elsewhere made narrower"],
  ];
  for (const [seed, options, area, why] of WITH_ONE_LINE) {
    it(`seeded drawing ${seed}${options.orientation ? ", horizontal" : ""} is no larger than with one line: ${why}`, () => {
      const result = layout(parse(richDiagram(seed).source), options);
      assert.ok(result.width * result.height <= area, `${result.width}x${result.height} is larger than ${area} px²`);
    });
  }
});
