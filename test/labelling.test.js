/**
 * Labelling as one part (DD-142): from plain data it gives the labels and the
 * evened lines that the layout draws, and it labels lines written by hand.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { layout, parse } from "../dist/index.js";
import { place } from "../dist/placement.js";
import { ask } from "../dist/asking.js";
import { routeChecked as route } from "./requestcheck.js";
import { finish } from "../dist/finishing.js";
import { even, label } from "../dist/labelling.js";
import { samples } from "./tiers.js";

const contents = samples()
  .filter((name) => !name.startsWith("stress/") && !name.startsWith("large/"))
  .map((name) => ({ name, content: parse(readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8")) }));

/** What passes through a file */
const copied = (data) => JSON.parse(JSON.stringify(data));

/** The settings that change what labelling reads: lanes that are turned, and how wide and how large text is */
const settings = [{}, { orientation: "horizontal" }, { textWidthScale: 1.2, fontSize: 16 }];

/** The rounds that a layout can have drawn */
const rooms = Array.from({ length: 7 }, (_, times) => (times === 0 ? [] : [{ ask: "room", times }]));

const steps = (result) => JSON.stringify(result.nodes.map((n) => [n.x, n.y, n.width, n.height]));

/** Whether a rectangle comes over a box, whose x and y are its middle */
const over = (r, b) => r.x < b.x + b.width / 2 && r.x + r.width > b.x - b.width / 2 && r.y < b.y + b.height / 2 && r.y + r.height > b.y - b.height / 2;
/** Whether a piece of a line runs through a rectangle or along its edge */
const crosses = (line, r) =>
  line.slice(1).some((b, i) => Math.min(line[i].x, b.x) <= r.x + r.width && Math.max(line[i].x, b.x) >= r.x && Math.min(line[i].y, b.y) <= r.y + r.height && Math.max(line[i].y, b.y) >= r.y);

describe("labelling as one part (DD-142)", () => {
  for (const set of settings) {
    it(`gives the labels and the lines of the layout from copies of plain data: ${JSON.stringify(set)}`, () => {
      let [labels, moved, kept] = [0, 0, 0];
      for (const { name, content } of contents) {
        const result = layout(content, { mode: "document", ...set });
        const placed = rooms.map((hints) => place(content, set, hints)).find((p) => steps(finish(p, null, content)) === steps(result));
        assert.ok(placed, `${name}: a round with the steps of the drawing`);
        const request = ask(placed, content);
        const lines = route(request);
        const given = [request, lines].map(copied);
        const boxes = label(...given, copied(content), copied(placed), copied(set));
        assert.deepStrictEqual(copied(boxes), boxes, name);
        assert.deepStrictEqual(boxes.boxes.map((b) => b !== null), content.edges.map((e) => Boolean(e.label)), name);
        const evened = even(...given, copied(boxes), copied(content), copied(placed), copied(set));
        assert.deepStrictEqual(copied(evened), evened, name);
        assert.deepStrictEqual(given, [request, lines], `${name}: nothing given is changed`);

        const before = finish(placed, { lines: lines.lines, boxes: boxes.boxes }, content);
        const after = finish(placed, evened, content);
        // The layout draws the lines as routed where evening them would change the size, or where some conflict
        const same = ["width", "height", "offsetX", "offsetY"].every((key) => before[key] === after[key]);
        assert.deepStrictEqual(result.edges, (same && lines.conflicts === 0 ? after : before).edges, name);
        labels += boxes.boxes.filter((b) => b !== null).length;
        if (JSON.stringify(evened.lines) !== JSON.stringify(lines.lines)) moved++;
        if (!same) kept++;
      }
      assert.ok(labels > 100, `${labels} labels`);
      assert.ok(moved > 0 && kept < moved, `${moved} samples with lines that move, ${kept} drawn as routed`);
    });
  }

  /** Three boxes and a diamond, placed freely */
  const boxes = [
    { id: "sensor", x: 100, y: 60, width: 120, height: 40 },
    { id: "good?", x: 100, y: 200, width: 120, height: 60, outline: "diamond" },
    { id: "store", x: 400, y: 200, width: 120, height: 40 },
    { id: "alarm", x: 100, y: 340, width: 120, height: 40 },
  ];
  const ground = { labelFontSize: 12, headerHeight: 0, turned: false };

  it("puts each text on its own line and none on a box, for boxes and lines written by hand", () => {
    const links = [["sensor", "good?"], ["good?", "store"], ["good?", "alarm"], ["alarm", "store"]].map(([from, to]) => ({ from, to }));
    const lines = {
      lines: [
        [{ x: 100, y: 80 }, { x: 100, y: 170 }],
        [{ x: 160, y: 200 }, { x: 340, y: 200 }],
        [{ x: 100, y: 230 }, { x: 100, y: 320 }],
        [{ x: 160, y: 340 }, { x: 400, y: 340 }, { x: 400, y: 220 }],
      ],
      conflicts: 0,
      work: 0,
    };
    const content = { edges: ["every hour", "yes", "no", null].map((text) => ({ label: text })) };
    const { boxes: at, penalty } = label({ boxes, links, lines: { down: [], across: [] } }, lines, content, ground, {});
    assert.strictEqual(penalty, 0);
    assert.strictEqual(at[3], null);
    for (const [k, r] of at.slice(0, 3).entries()) {
      assert.ok(crosses(lines.lines[k], r), `label ${k} on its line`);
      assert.deepStrictEqual(boxes.filter((b) => over(r, b)).map((b) => b.id), [], `label ${k}`);
      assert.ok(lines.lines.every((line, i) => i === k || !crosses(line, r)), `label ${k} on no other line`);
      assert.strictEqual(r.height, 16);
    }
    assert.ok(at[0].width > at[1].width, "as wide as its text");
    // Turned, the labels lie on their sides; a header keeps them below it
    const turned = label({ boxes, links, lines: { down: [], across: [] } }, lines, content, { ...ground, turned: true }, {});
    assert.deepStrictEqual([turned.boxes[1].width, turned.boxes[1].height], [at[1].height, at[1].width]);
    const below = label({ boxes, links, lines: { down: [], across: [] } }, lines, content, { ...ground, headerHeight: 120 }, {});
    assert.ok(at[0].y < 120 && below.boxes[0].y >= 120, `${at[0].y}, ${below.boxes[0].y}`);
  });

  it("evens a line written by hand about the boundary that the request names, and its label goes along", () => {
    const pair = [{ ...boxes[0], x: 100 }, { ...boxes[3], x: 100 }];
    const request = { boxes: pair, links: [{ from: "sensor", to: "alarm" }], lines: { down: [{ at: 188, about: 200 }, { at: 212, about: 200 }, { at: 176, choice: 1, about: 200 }], across: [] } };
    const lines = { lines: [[{ x: 160, y: 60 }, { x: 176, y: 60 }, { x: 176, y: 340 }, { x: 160, y: 340 }]], conflicts: 0, work: 0 };
    const content = { edges: [{ label: "late" }] };
    const labels = label(request, lines, content, ground, {});
    const evened = even(request, lines, labels, content, ground, {});
    assert.deepStrictEqual(evened.lines, [[{ x: 160, y: 60 }, { x: 188, y: 60 }, { x: 188, y: 340 }, { x: 160, y: 340 }]]);
    assert.deepStrictEqual(evened.boxes, [{ ...labels.boxes[0], x: labels.boxes[0].x + 12 }]);
    // Without a boundary there is nothing to be even about
    const plain = { ...request, lines: { ...request.lines, down: request.lines.down.map(({ at }) => ({ at })) } };
    assert.deepStrictEqual(even(plain, lines, labels, content, ground, {}), { lines: lines.lines, boxes: labels.boxes });
  });
});
