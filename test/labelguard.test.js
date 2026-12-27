/**
 * Two lines of a long label cost a drawing no room (DD-156): the first round
 * is drawn again with one line for every label where the second lines cost a
 * label its place, and the ways to write a label are tried place by place
 * along its arrow. With stand-in parts, when the round with one line is
 * asked for and what follows from it; with the parts of the tool, the
 * diagrams that showed the two faults, and a few of the diagrams with a long
 * label on most arrows (the heavy tier draws all of them, DD-110).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse } from "../dist/index.js";
import { layoutWithEffort } from "../dist/layout.js";
import { integrate } from "../dist/integrating.js";
import { plainSums } from "../dist/evaluation.js";
import { workLimitError } from "../dist/routing.js";
import { placeLabels } from "../dist/labels.js";
import { place } from "../dist/placement.js";
import { LONG_LABEL_SEEDS, againstOneLine, drawnWithOneLine, longLabelDiagram } from "./longlabels.js";

/** The height of a tag with one line under the default options, and of one with two */
const [ONE_LINE, TWO_LINES] = [16, 30];

/** What a round was asked, in words: "first", "room 2", "one line", "one line, room 1", "narrow 0.8" */
const asked = (hints) => hints.map((hint) => (hint.ask === "room" ? `room ${hint.times}` : hint.ask === "narrow" ? `narrow ${hint.share}` : "one line")).join(", ") || "first";

/**
 * Draws with stand-in parts. Every round reports what `reports` says of it by
 * what it was asked (`penalty` of its labels, `conflicts`, `work`; nothing
 * and 10 of work where it says none) and stands on the `ground` it names, its
 * own where it names none. `reports` is a table by what was asked, or a
 * function of it.
 *
 * @returns The rounds that were drawn, in their order, the one that was kept, and the passes
 */
function rounds(reports, { secondLook = true, ...task } = {}) {
  const made = [];
  const of = (hints) => ({ conflicts: 0, penalty: 0, work: 10, ...(typeof reports === "function" ? reports(asked(hints)) : reports[asked(hints)]) });
  const parts = {
    // As data a placed diagram is its ground, by which two of them are told apart
    place: (content, settings, hints = []) => ({ hints, ...(hints.some((hint) => hint.ask === "oneLine") && { oneLineLabels: true }), toJSON: () => of(hints).ground ?? asked(hints) }),
    ask: (placed) => ({ placed }),
    route: ({ placed, limit = Infinity }) => {
      made.push(asked(placed.hints));
      const { conflicts, work } = of(placed.hints);
      if (work > limit) throw workLimitError(limit);
      return { lines: [], conflicts, work };
    },
    label: ({ placed }) => ({ boxes: [], penalty: of(placed.hints).penalty }),
    ...(secondLook && { labelOnOneLine: (request, lines, content, placed, settings, labels) => labels }),
    even: () => ({ lines: [], boxes: [] }),
    finish: (placed) => ({ nodes: [], edges: [], width: 100, height: 100, offsetX: 0, round: asked(placed.hints) }),
    withTitle: (result) => result,
    withMarks: (result) => result,
    leastArea: () => 0,
    plainSums,
  };
  const { result, effort } = integrate({ content: { nodes: [{ id: "a" }], edges: [] }, mode: "document", settings: {}, maxWork: Infinity, ...task }, parts);
  return { made, kept: result.round, passes: effort.passes };
}

describe("the first round again with one line for every label (DD-156)", () => {
  it("is the drawing where a label had no clear place and it reports less", () => {
    assert.deepStrictEqual(rounds({ first: { penalty: 1 } }), { made: ["first", "one line"], kept: "one line", passes: 2 });
  });

  it("goes on with its own rounds, each with one line for every label", () => {
    const reports = { first: { penalty: 12 }, "one line": { penalty: 1 }, "one line, room 1": { penalty: 1 }, "one line, room 2": {} };
    assert.deepStrictEqual(rounds(reports), { made: ["first", "one line", "one line, room 1", "one line, room 2"], kept: "one line, room 2", passes: 4 });
  });

  it("is left where it reports no less, and the rounds go on as they always did", () => {
    const made = ["first", "one line", "room 1"];
    assert.deepStrictEqual(rounds({ first: { penalty: 1 }, "one line": { penalty: 1 } }), { made, kept: "room 1", passes: 3 });
    assert.deepStrictEqual(rounds({ first: { penalty: 1 }, "one line": { conflicts: 1 } }), { made, kept: "room 1", passes: 3 }, "arrows in conflict are the greater fault");
  });

  it("is not asked for after a first round without a fault of a label, or with arrows in conflict", () => {
    assert.deepStrictEqual(rounds({}), { made: ["first"], kept: "first", passes: 1 });
    assert.deepStrictEqual(rounds({ first: { conflicts: 1, penalty: 1 } }), { made: ["first", "room 1"], kept: "room 1", passes: 2 });
  });

  it("is not drawn where one line for every label places everything where it stood", () => {
    assert.deepStrictEqual(rounds({ first: { penalty: 1 }, "one line": { ground: "first" } }), { made: ["first", "room 1"], kept: "room 1", passes: 2 });
  });

  it("is a pass for a label: not made once the drawing has cost much (DD-066)", () => {
    assert.deepStrictEqual(rounds({ first: { penalty: 1, work: 20 } }, { labelRetryWork: 20 }), { made: ["first"], kept: "first", passes: 1 });
  });

  it("ends as every round does where the work allowed is used up: the drawing so far is the one (DD-073)", () => {
    const { made, kept } = rounds({ first: { penalty: 1 } }, { maxWork: 15 });
    assert.deepStrictEqual([made, kept], [["first", "one line"], "first"]);
  });

  it("is not asked for by parts that have no second look at labels: they write each one way", () => {
    assert.deepStrictEqual(rounds({ first: { penalty: 1 } }, { secondLook: false }), { made: ["first", "room 1"], kept: "room 1", passes: 2 });
  });

  it("is not asked for in a drawing that is made narrower to fit a width: one line for every label moves lanes apart", () => {
    // Every drawing is 100 px wide, so each narrower one is tried; the first round of each has a label without a place
    const { made } = rounds((round) => (/^narrow [\d.]+$/.test(round) ? { penalty: 1 } : {}), { settings: { maxWidth: 50 } });
    assert.ok(made.includes("narrow 1") && made.includes("narrow 1, room 1"), made.join("; "));
    assert.deepStrictEqual(made.filter((round) => round.includes("one line")), []);
  });

  it("is placed with the room of one line, and says so", () => {
    const content = parse("A = A\nB = B\nA: one --a label that is rather long for the gap--> B: two\n");
    const [twoLines, oneLine] = [place(content, {}), place(content, {}, [{ ask: "oneLine" }])];
    assert.deepStrictEqual([twoLines.oneLineLabels, oneLine.oneLineLabels], [undefined, true]);
    assert.ok(oneLine.width > twoLines.width, `${oneLine.width} against ${twoLines.width} px`);
    const { result } = drawnWithOneLine("A = A\nB = B\nA: one --a label that is rather long for the gap--> B: two\n");
    assert.strictEqual(result.edges[0].labelBox.height, ONE_LINE);
  });
});

/** The diagram of seven lines in which the second line of one label cost another its place */
const SEVEN_LINES = `swimlane horizontal
A = Lane A
C = Lane C
A: Pack goods? --> C: Send bill
C: Send bill --a label that is rather long for the gap--> C: File it
A: Pack goods? --approved by the manager after review--> C: File it
C: File it --> A: Take order
`;

describe("where the second lines cost a label its place (DD-156)", () => {
  // With two lines the rounds went on to a third and a fifth round with more room: 611 x 344 px instead of
  // 659 x 280, and 1047 x 1082 instead of 874 x 570
  for (const [name, source] of [["a diagram of seven lines", SEVEN_LINES], ["a diagram of fifteen", longLabelDiagram(307)]]) {
    it(`${name} is drawn with one line for every label, in its first round`, () => {
      const { result, effort } = layoutWithEffort(parse(source));
      assert.deepStrictEqual(result, drawnWithOneLine(source).result);
      assert.strictEqual(effort.passes, 2, "the first round, and the same with one line for every label");
    });
  }
});

describe("the ways to write a long label, place by place along its arrow (DD-156, DD-062)", () => {
  const LONG = "A long label on an arrow";
  const SIZES = { labelFontSize: 12, labelHeight: ONE_LINE, text: {}, transposed: false, headerHeight: 0 };
  const OWN = [{ x: 0, y: 100 }, { x: 600, y: 100 }];
  /** Two other lines 15 px above and below the first `length` px: 16 px of tag fit between them, 30 do not */
  const beside = (length) => [[{ x: 0, y: 85 }, { x: length, y: 85 }], [{ x: 0, y: 115 }, { x: length, y: 115 }]];
  const placed = (others) => placeLabels([{ from: "a", label: LONG }, ...others.map(() => ({ from: "b", label: null }))], [OWN, ...others], [], SIZES);

  it("at one place two lines come before one", () => {
    const { boxes, penalty } = placed([]);
    assert.deepStrictEqual([boxes[0].height, penalty], [TWO_LINES, 0]);
    assert.ok(boxes[0].x < 20, `at the start of the arrow, not at ${boxes[0].x}`);
  });

  it("one line near the start comes before two lines further along", () => {
    // Past the two other lines, from 300 px on, two lines have a clear place
    const { boxes, penalty } = placed(beside(300));
    assert.deepStrictEqual([boxes[0].height, penalty], [ONE_LINE, 0]);
    assert.ok(boxes[0].x < 20, `at the start of the arrow, not at ${boxes[0].x}`);
  });

  it("a label keeps one line at its decision rather than move along its arrow", () => {
    const source = longLabelDiagram(261);
    const { result, oneLine } = againstOneLine(source);
    const labelOf = (drawing) => {
      const edge = drawing.edges.find((e) => e.label === "ask the customer for the missing papers");
      const from = drawing.nodes.find((node) => node.id === edge.source);
      const box = edge.labelBox;
      return { height: box.height, way: Math.abs(box.x + box.width / 2 - from.x) + Math.abs(box.y + box.height / 2 - from.y) };
    };
    // With every place of the way that placement made room for tried first, it stood 680 px from its decision,
    // and the drawing was 945 px wide instead of 830
    assert.deepStrictEqual(labelOf(result), labelOf(oneLine), "as far from its decision as with one line for every label");
    assert.strictEqual(labelOf(result).height, ONE_LINE);
    assert.ok(result.width <= oneLine.width, `${result.width} px wide against ${oneLine.width}`);
  });
});

describe("diagrams with a long label on most arrows (DD-156)", () => {
  // A few of the seeds, with every number of lanes, both orientations and every language; the heavy tier draws all of them (DD-110)
  const seeds = Array.from({ length: LONG_LABEL_SEEDS }, (_, seed) => seed).filter((seed) => seed % 13 === 0);

  it(`${seeds.length} of them: most are smaller than with one line for every label, and one is larger`, () => {
    const shares = seeds.map((seed) => [seed, againstOneLine(longLabelDiagram(seed)).share]);
    const larger = shares.filter(([, share]) => share > 1);
    const said = larger.map(([seed, share]) => `seed ${seed} x${share.toFixed(3)}`).join(", ");
    // Seed 247 is the one: with one line for every label its first round has the same fault, and the rounds
    // with more room end with a narrower and higher drawing, 13.5 % larger
    assert.ok(larger.length <= 1, `larger than with one line for every label: ${said}`);
    assert.ok(larger.every(([, share]) => share <= 1.15), `by more than 15 %: ${said}`);
    // 53 of the 70 are smaller, 16 as large
    const smaller = shares.filter(([, share]) => share < 1).length;
    assert.ok(smaller >= 50, `only ${smaller} of ${seeds.length} are smaller`);
  });
});
