/**
 * The placed diagram and finishing (DD-140): where everything stands is plain
 * data, from which the finished diagram follows with what was drawn on it.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { layout, parse, renderLayout } from "../dist/index.js";
import { keepPlans, place } from "../dist/placement.js";
import { ask } from "../dist/asking.js";
import { label } from "../dist/labelling.js";
import { routeChecked as route } from "./requestcheck.js";
import { finish, withMarks, withTitle } from "../dist/finishing.js";
import { samples } from "./tiers.js";

const contents = samples()
  .filter((name) => !name.startsWith("stress/"))
  .map((name) => ({ name, content: parse(readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8")) }));

/** What passes through a file */
const copied = (data) => JSON.parse(JSON.stringify(data));

/** The settings under which the samples are drawn here, and the hints that their last round can have had */
const rooms = Array.from({ length: 7 }, (_, times) => (times === 0 ? [] : [{ ask: "room", times }]));
const narrower = [1, 0.8, 0.65, 0.5].map((share) => ({ ask: "narrow", share }));
const cases = [
  { settings: {}, hints: rooms },
  { settings: { packedGroups: "side", wrapWidth: 120 }, hints: rooms },
  { settings: { maxWidth: 500 }, most: 20, hints: [...rooms, ...narrower.flatMap((n) => rooms.map((r) => [n, ...r]))] },
];

/** The lines and labels of a finished diagram, turned back so that the flow runs down */
function drawnOf(result) {
  const across = result.orientation === "horizontal";
  const point = (p) => (across ? { x: p.y, y: p.x } : p);
  return {
    lines: result.edges.map((e) => [e.from, ...e.waypoints, e.to].map(point)),
    boxes: result.edges.map(({ labelBox: b }) => b && (across ? { x: b.y, y: b.x, width: b.height, height: b.width } : b)),
  };
}

describe("the placed diagram and finishing (DD-140)", () => {
  for (const { settings, most = Infinity, hints } of cases) {
    it(`is all that finishing needs beside the lines and the content: ${JSON.stringify(settings)}`, () => {
      for (const { name, content } of contents.filter((c) => c.content.nodes.length <= most)) {
        const result = layout(content, { mode: "document", ...settings });
        // The round that was drawn is the one whose steps stand where the drawing has them
        const steps = JSON.stringify(result.nodes.map((n) => [n.x, n.y, n.width, n.height]));
        const placed = hints.map((asked) => place(content, settings, asked)).find((p) => JSON.stringify(finish(p, null, content).nodes.map((n) => [n.x, n.y, n.width, n.height])) === steps);
        assert.ok(placed, `${name}: a round with the steps of the drawing`);
        assert.deepStrictEqual(copied(placed), placed, name);
        let finished = finish(copied(placed), drawnOf(result), content);
        if (content.title !== undefined) finished = withTitle(finished, content.title, settings);
        assert.deepStrictEqual(withMarks(finished, content, "document"), result, name);
      }
    });
  }

  it("gives a picture of the boxes alone when nothing is drawn", () => {
    let turned = 0;
    for (const { name, content } of contents) {
      const placed = place(content, {});
      const boxes = finish(placed, null, content);
      const { lines, boxes: labels } = { lines: content.edges.map(() => [{ x: 1, y: 60 }, { x: 1, y: placed.height + 50 }]), boxes: content.edges.map(() => null) };
      const full = finish(placed, { lines, boxes: labels }, content);
      assert.deepStrictEqual(boxes.edges, [], name);
      assert.deepStrictEqual(boxes.nodes, full.nodes, name);
      // The lanes reach as far as the drawing; where they stand beside each other is the same
      const across = boxes.orientation === "horizontal";
      const stand = (r) => r.lanes.map((l) => (across ? [l.alias, l.y, l.height] : [l.alias, l.x, l.width]));
      assert.deepStrictEqual(stand(boxes), stand(full), name);
      assert.strictEqual(across ? boxes.width : boxes.height, placed.height, name);
      assert.match(renderLayout(boxes), /<svg/, name);
      if (across) turned++;
    }
    assert.ok(turned > 0, "a sample with horizontal lanes");
  });

  it("can be written by hand, then finished and rendered", () => {
    const content = {
      lanes: [{ alias: "R", displayName: "Reader" }, { alias: "D", displayName: "Desk" }],
      nodes: [
        { id: "R:Ask", lane: "R", label: "Ask", type: "start" },
        { id: "D:In stock?", lane: "D", label: "In stock?", type: "decision" },
        { id: "D:Lend", lane: "D", label: "Lend", type: "end" },
      ],
      edges: [
        { from: "R:Ask", to: "D:In stock?", label: null },
        { from: "D:In stock?", to: "D:Lend", label: "yes" },
        { from: "D:In stock?", to: "R:Ask", label: "no", line: "dotted" },
      ],
      errors: [],
    };
    const placed = {
      width: 400, height: 260, turned: false, headerHeight: 50, fontSize: 14, labelFontSize: 12, lineHeight: 18,
      lanes: [{ alias: "R", displayName: "Reader", x: 0, width: 180 }, { alias: "D", displayName: "Desk", x: 180, width: 220 }],
      phases: [{ name: "Lending", start: 50, size: 210 }], phaseHeaderSize: 80,
      rows: [{ y: 50, height: 110, middle: 100 }, { y: 160, height: 100, middle: 210 }],
      steps: [
        { id: "R:Ask", x: 90, y: 100, width: 100, height: 40, type: "start", label: "Ask" },
        { id: "D:In stock?", x: 290, y: 100, width: 140, height: 50, type: "decision", label: "In stock?" },
        { id: "D:Lend", x: 290, y: 210, width: 100, height: 40, type: "end", label: "Lend" },
      ],
    };
    const drawn = {
      lines: [
        [{ x: 140, y: 100 }, { x: 220, y: 100 }],
        [{ x: 290, y: 125 }, { x: 290, y: 190 }],
        // Around below everything, and left of the first lane
        [{ x: 360, y: 100 }, { x: 420, y: 100 }, { x: 420, y: 280 }, { x: -20, y: 280 }, { x: -20, y: 100 }, { x: 40, y: 100 }],
      ],
      boxes: [null, { x: 296, y: 140, width: 30, height: 16 }, { x: 180, y: 284, width: 20, height: 16 }],
    };
    const result = finish(placed, drawn, content);
    // The drawing keeps 10 px beyond what leaves the ground, and the title of the phase stands beside all of it
    assert.deepStrictEqual([result.offsetX, result.width, result.height], [-30 - 80, 430, 310]);
    assert.deepStrictEqual(result.phases, [{ name: "Lending", start: 50, size: 260 }]);
    assert.deepStrictEqual(result.edges.map((e) => [e.loop, e.waypoints.length]), [[false, 0], [false, 0], [true, 4]]);
    const svg = renderLayout(result);
    for (const text of ["Reader", "Desk", "In stock?", "Lend", "Lending", "yes", "no"]) assert.ok(svg.includes(text), text);

    const sideways = finish({ ...placed, turned: true }, drawn, content);
    assert.deepStrictEqual([sideways.orientation, sideways.width, sideways.height, sideways.offsetX, sideways.offsetY], ["horizontal", 310, 430, 0, -110]);
    assert.deepStrictEqual(sideways.lanes[1], { alias: "D", displayName: "Desk", x: 0, y: 180, width: 310, height: 220 });
    assert.deepStrictEqual([sideways.nodes[2].x, sideways.nodes[2].y], [210, 290]);
  });

  it("holds places and names, and nothing of arrows, of the planning, or of measured texts", () => {
    const keys = (all) => [...new Set(all.flatMap((o) => Object.keys(o)))].sort();
    const all = contents.flatMap(({ content }) => cases.map(({ settings }) => place(content, settings)));
    assert.deepStrictEqual(keys(all), [
      "blocks", "fontSize", "headerHeight", "height", "labelFontSize", "laneGroupHeaderSize", "laneGroups", "lanes",
      "lineHeight", "phaseHeaderSize", "phases", "rows", "steps", "turned", "width",
    ]);
    assert.deepStrictEqual(keys(all.flatMap((p) => p.rows)), ["height", "middle", "y"]);
    const blocks = all.flatMap((p) => p.blocks ?? []);
    assert.deepStrictEqual(keys(blocks), ["comb", "lane", "side", "slots"]);
    assert.deepStrictEqual(keys(blocks.flatMap((b) => b.slots)), ["left", "right", "step"]);
    // The steps and lanes are those of the finished diagram, whose fields are public
    const finished = contents.flatMap(({ content }) => cases.map(({ settings }) => finish(place(content, settings), null, content)));
    for (const key of keys(all.flatMap((p) => p.steps))) assert.ok(keys(finished.flatMap((r) => r.nodes)).includes(key) && !/rank|track|em$/i.test(key), key);
  });

  it("has rows without gaps, each step in the middle of its own", () => {
    for (const { name, content } of contents) {
      const { rows, steps, headerHeight, height } = place(content, {}, [{ ask: "room", times: 2 }]);
      rows.forEach((row, r) => assert.strictEqual(row.y, r === 0 ? headerHeight : rows[r - 1].y + rows[r - 1].height, name));
      if (rows.length > 0) assert.ok(rows.at(-1).y + rows.at(-1).height <= height, name);
      for (const s of steps) assert.strictEqual(rows.find((row) => s.y >= row.y && s.y < row.y + row.height)?.middle, s.y, `${name}: ${s.id}`);
    }
  });

  it("stands for one ground when it is the same data: the same tracks, and the same drawing", () => {
    const [plain, packed] = [{}, { packedGroups: "side", wrapWidth: 120 }];
    let same = 0;
    for (const { name, content } of contents) {
      const [a, b] = [plain, packed].map((settings) => place(content, settings));
      if (JSON.stringify(a) !== JSON.stringify(b)) continue;
      same++;
      const request = ask(a, content);
      assert.deepStrictEqual(ask(b, content), request, name);
      const lines = route(request);
      assert.deepStrictEqual(label(request, lines, content, a, plain), label(request, lines, content, b, packed), name);
      assert.deepStrictEqual(layout(content, { mode: "document", ...packed }), layout(content, { mode: "document", ...plain }), name);
    }
    assert.ok(same > 0 && same < contents.length, `${same} of ${contents.length} samples are placed alike`);
  });

  it("can be the same for two paddings and differ with more room, so a width fit looks at both", () => {
    const content = parse("swimlane\nC = Customer Service Dept\nW = Warehouse Operations Dept\nC: Go --> W: Do\nW: Do --> C: End");
    const at = (hints) => [50, 24].map((lanePadding) => JSON.stringify(place(content, { lanePadding }, hints)));
    const [now, later] = [at([]), at([{ ask: "room", times: 6 }])];
    assert.strictEqual(now[0], now[1]);
    assert.notStrictEqual(later[0], later[1]);
  });

  it("follows from what is handed in alone: a content changed between two calls is placed as it is now (DD-150)", () => {
    const content = parse("swimlane\nA = Shop\nB = Store\nA: Go --> B: Do");
    const before = place(content, {});
    content.nodes[1].label = "Do something else that is much longer";
    const after = place(content, {});
    assert.strictEqual(after.steps[1].label, "Do something else that is much longer");
    assert.notStrictEqual(after.steps[1].height, before.steps[1].height);
    assert.deepStrictEqual(after, place(copied(content), {}));
  });

  it("is the same with the plans of the drawing kept, whatever was asked before (DD-150)", () => {
    for (const { name, content } of contents) {
      const kept = keepPlans(content);
      for (const { settings } of [...cases, ...cases]) {
        for (const hints of [[], [{ ask: "room", times: 2 }], [narrower[2]]]) assert.deepStrictEqual(place(content, settings, hints, kept), place(content, settings, hints), name);
      }
    }
    // Plans kept for one content say nothing of another
    const [one, other] = contents.map((c) => c.content);
    const kept = keepPlans(one);
    place(one, {}, [], kept);
    assert.deepStrictEqual(place(other, {}, [], kept), place(other, {}));
  });

  it("is planned anew for a drawing of a content that was changed", () => {
    const content = parse("swimlane\nA = Shop\nB = Store\nA: Go --> B: Do");
    layout(content);
    content.nodes[1].label = "Do something else";
    content.nodes[1].id = "B:Do something else";
    content.edges[0].to = "B:Do something else";
    assert.strictEqual(layout(content).nodes[1].label, "Do something else");
    assert.deepStrictEqual(layout(content), layout(copied(content)));
  });
});
