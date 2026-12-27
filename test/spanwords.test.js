/**
 * A word that is wider than the box of a step across lanes (DD-155): the
 * box is as wide as its lanes make it, so the word is broken in it.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { layout, parse } from "../dist/index.js";
import { getTextEm } from "../dist/utils.js";

const FONT_SIZE = 14;
const PADDING = 20;

/** The step of a source that lies across lanes. */
const spanOf = (source, options) => layout(parse(source), options).nodes.find((n) => n.lanes);

/** The boxes of a step across lanes, each with the lines of the name in it. */
const boxesOf = (step) => (step.parts ?? [step]).map(({ width, lines }) => ({ width, lines: lines ?? step.lines ?? [step.label] }));

/** Holds that every line of a name stands within its box and that nothing of the name is lost. */
function fitsIn(step, prefix = 0) {
  for (const { width, lines } of boxesOf(step)) {
    lines.forEach((line, k) => {
      const wide = getTextEm(line) * FONT_SIZE + (k === 0 ? prefix : 0);
      assert.ok(wide <= width - 2 * PADDING + 0.5, `${line}: ${wide} px in a box of ${width}`);
    });
    assert.equal(lines.join("").replaceAll(" ", ""), step.label.replaceAll(" ", ""));
  }
}

const TWO = "S = Sales\nW = Warehouse\n";
const THREE = `${TWO}A = Accounting\n`;

describe("a word wider than the box of a step across lanes", () => {
  it("is broken where it is one long run of letters", () => {
    const step = spanOf(`${TWO}S+W: WarehouseManagementSystemInterfaceSpecification\n`);
    assert.equal(boxesOf(step)[0].lines.length, 2);
    fitsIn(step);
    fitsIn(spanOf(`${THREE}S+W+A: ${"abcdefghij".repeat(9)}\n`));
  });

  it("is broken where it is a path with dots and underscores", () => {
    fitsIn(spanOf(`${TWO}S: (Start) --> S+W: stock_level_synchronisation_job_v3_settings.json\n`));
    fitsIn(spanOf(`${THREE}S+W: https://wiki.example.com/handbook/deliveries/2025/late_parcels\n`));
  });

  it("is broken where it is Japanese without a space", () => {
    fitsIn(spanOf(`${TWO}S+W: ${"カスタマーサポートセンター".repeat(2)}\n`));
    fitsIn(spanOf(`${TWO}S+W: ${"在庫管理".repeat(4)}システムインターフェースエラー一覧\n`));
  });

  it("leaves the words beside it whole", () => {
    const step = spanOf(`${TWO}S+W: Synchronise stock_level_synchronisation_job_v3_settings.json thoroughly\n`);
    fitsIn(step);
    const lines = boxesOf(step)[0].lines;
    assert.match(lines[0], /^Synchronise/);
    assert.match(lines.at(-1), /thoroughly$/);
  });

  it("is broken in each of the boxes over lanes that are not neighbours", () => {
    const step = spanOf(`${THREE}D = Delivery\nS+W+D: stock_level_synchronisation_job_v3_settings.json\n`);
    assert.equal(step.parts.length, 2);
    fitsIn(step);
  });

  it("leaves room for the number of the step", () => {
    const step = spanOf(`swimlane numbered\n${TWO}S+W: stock_level_synchronisation_job_v3_settings.json\n`);
    assert.equal(step.number, 1);
    fitsIn(step, (getTextEm("1.", { bold: true }) + getTextEm(" ")) * FONT_SIZE);
  });
});

describe("a word that fits in the box of a step across lanes", () => {
  it("stays whole, also where it is wider than a line of a step", () => {
    const name = "stock_level_synchronisation";
    assert.ok(getTextEm(name) > 12);
    const step = spanOf(`${TWO}S+W: Check ${name} again\n`);
    assert.ok(boxesOf(step)[0].lines.some((line) => line.includes(name)));
    // Over one lane the box is as wide as the word makes it
    const apart = spanOf(`${THREE}S+A: ${name}\n`);
    assert.deepEqual(boxesOf(apart).map(({ lines }) => lines), [[name], [name]]);
  });
});

describe("a word that lies inside the box of a step across lanes", () => {
  /** The other steps give the lanes, and so the box, a width that a long word can reach into. */
  const LANES = `${TWO}S: a long name of a step in here\nW: another long name of one step\n`;
  const WORD = "order_history_export_file_name_and_more_text.csv".repeat(2);

  it("stays whole, also where it reaches into the padding", () => {
    const step = spanOf(`${LANES}S+W: ${WORD.slice(0, 53)}\n`);
    assert.deepEqual(boxesOf(step)[0].lines, [step.label]);
    assert.ok(getTextEm(step.label) * FONT_SIZE > step.width - 2 * PADDING);
    assert.equal(step.height, spanOf(`${LANES}S+W: short\n`).height);
  });

  // The sides of a subprocess lie 8 px inside its box
  const cases = [
    ["a plain step", "", (name) => name, 0, 0],
    ["a subprocess", "", (name) => `[[${name}]]`, 16, 0],
    ["a numbered step", "swimlane numbered\n", (name) => name, 0, (getTextEm("3.", { bold: true }) + getTextEm(" ")) * FONT_SIZE]
  ];
  for (const [what, head, written, sides, prefix] of cases) {
    it(`is broken only when it is wider than the box: ${what}`, () => {
      let whole = 0;
      for (let n = 30; n <= WORD.length; n++) {
        const step = spanOf(`${head}${LANES}S+W: ${written(WORD.slice(0, n))}\n`);
        const inner = step.width - sides - prefix;
        const wide = getTextEm(step.label) * FONT_SIZE;
        const lines = boxesOf(step)[0].lines;
        assert.equal(lines.length === 1, wide <= inner + 0.5, `${step.label}: ${wide} px, room for ${inner}`);
        if (lines.length > 1) {
          for (const line of lines.slice(1)) assert.ok(getTextEm(line) * FONT_SIZE <= inner + prefix - 2 * PADDING + 0.5, line);
          break;
        }
        whole = wide - (inner + prefix - 2 * PADDING);
      }
      assert.ok(whole > 0, "some whole word reaches into the padding");
    });
  }
});
