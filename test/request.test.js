/**
 * The request to the routing (DD-141): made from a placed diagram and the
 * content alone, plain data that says nothing of a swimlane, and enough for
 * the routing to draw the lines from.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { layout, parse } from "../dist/index.js";
import { place } from "../dist/placement.js";
import { ask } from "../dist/asking.js";
import { isWorkLimitError, route as routeAsGiven } from "../dist/routing.js";
import { integrate } from "../dist/integrating.js";
import { finish, leastArea, withMarks, withTitle } from "../dist/finishing.js";
import { even, label } from "../dist/labelling.js";
import { plainSums } from "../dist/evaluation.js";
import { evaluate } from "./evaluation.js";
import { findLines } from "./routelines.js";
import { checkRequest, routeChecked as route } from "./requestcheck.js";
import { samples } from "./tiers.js";

const contents = samples()
  .filter((name) => !name.startsWith("stress/") && !name.startsWith("large/"))
  .map((name) => ({ name, content: parse(readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8")) }));

/** What passes through a file */
const copied = (data) => JSON.parse(JSON.stringify(data));

/** The settings that change what is asked: packed blocks side by side, and lanes that are turned */
const settings = [{}, { packedGroups: "side", wrapWidth: 120 }, { orientation: "horizontal" }];

/** A request and its lines as the evaluation reads a drawing */
const drawingOf = ({ boxes, links }, { lines }) => ({
  nodes: boxes,
  edges: links.map((l, k) => ({ source: l.from, target: l.to, from: lines[k][0], waypoints: lines[k].slice(1, -1), to: lines[k].at(-1), line: l.kind, heads: l.heads, loop: l.back })),
});

/** The pieces of the lines that run through a box, more than a pixel inside its edges */
const through = ({ boxes }, { lines }) =>
  lines.flatMap((line, k) =>
    line.slice(1).flatMap((b, i) =>
      boxes
        .filter((n) => Math.min(line[i].x, b.x) < n.x + n.width / 2 - 1 && Math.max(line[i].x, b.x) > n.x - n.width / 2 + 1)
        .filter((n) => Math.min(line[i].y, b.y) < n.y + n.height / 2 - 1 && Math.max(line[i].y, b.y) > n.y - n.height / 2 + 1)
        .map((n) => `link ${k} through ${n.id}`)
    )
  );

describe("the request to the routing (DD-141)", () => {
  it("is made from the placed diagram and the content, and is all the routing needs: both can pass through a file", () => {
    for (const { name, content } of contents) {
      for (const set of settings) {
        const placed = place(content, set);
        const request = ask(placed, content);
        assert.deepStrictEqual(ask(copied(placed), copied(content)), request, name);
        assert.deepStrictEqual(copied(request), request, name);
      }
      const request = ask(place(content, {}), content);
      const lines = route(request);
      assert.deepStrictEqual(route(copied(request)), lines, name);
      assert.strictEqual(lines.lines.length, content.edges.length, name);
    }
  });

  it("means the same whatever the boxes and groups are called", () => {
    for (const { name, content } of contents) {
      const request = ask(place(content, {}), content);
      const ids = new Map(request.boxes.map((b, k) => [b.id, `box ${request.boxes.length - k}`]));
      const groups = [...new Set(request.boxes.map((b) => b.group))];
      const renamed = {
        ...request,
        boxes: request.boxes.map((b) => ({ ...b, id: ids.get(b.id), group: `a:${groups.indexOf(b.group)}` })),
        links: request.links.map((l) => ({ ...l, from: ids.get(l.from), to: ids.get(l.to) })),
      };
      assert.deepStrictEqual(route(renamed), route(request), name);
    }
  });

  it("holds boxes, links, and lines, and no lane, phase, decision, rank, or track", () => {
    const keys = (all) => [...new Set(all.flatMap((o) => Object.keys(o)))].sort();
    // A step across lanes that are not neighbours is in no sample
    const apart = parse("swimlane\nA = One\nB = Two\nC = Three\nA: Go --> B: Do\nA+C: Meet\nB: Do --> A+C: Meet");
    const all = [...contents.map((c) => c.content), apart].flatMap((content) => settings.map((set) => ask(place(content, set), content)));
    assert.deepStrictEqual(keys(all), ["bands", "boxes", "lines", "links"]);
    assert.deepStrictEqual(keys(all.flatMap((r) => r.boxes)), ["across", "comb", "group", "height", "id", "outline", "parts", "thin", "ties", "width", "x", "y"]);
    assert.deepStrictEqual([...new Set(all.flatMap((r) => r.boxes.map((b) => b.outline)))].sort(), ["diamond", "pill", undefined]);
    assert.deepStrictEqual(keys(all.flatMap((r) => r.links)), ["back", "from", "heads", "kind", "labelled", "to"]);
    assert.deepStrictEqual(keys(all.map((r) => r.lines)), ["across", "down"]);
    assert.deepStrictEqual(keys(all.flatMap((r) => [...r.lines.down, ...r.lines.across])), ["about", "at", "choice"]);
    assert.deepStrictEqual(keys(all.flatMap((r) => r.bands ?? [])), ["width", "x"]);
  });

  it("is made for a swimlane placed by hand, and its lines are drawn", () => {
    const content = {
      lanes: [{ alias: "F", displayName: "Front desk" }, { alias: "K", displayName: "Kitchen" }],
      nodes: [{ id: "F:Take order", lane: "F", label: "Take order", type: "normal" }, { id: "K:Cook", lane: "K", label: "Cook", type: "end" }],
      edges: [{ from: "F:Take order", to: "K:Cook", label: "order" }, { from: "K:Cook", to: "F:Take order", label: null, line: "dotted" }],
      errors: [],
    };
    const placed = {
      width: 420, height: 282, turned: false, headerHeight: 40, fontSize: 14, labelFontSize: 12, lineHeight: 18,
      lanes: [{ alias: "F", displayName: "Front desk", x: 0, width: 210 }, { alias: "K", displayName: "Kitchen", x: 210, width: 210 }],
      phases: [{ name: "Order", start: 40, size: 115 }, { name: "Meal", start: 155, size: 127 }], phaseHeaderSize: 60,
      rows: [{ y: 40, height: 127, middle: 97 }, { y: 167, height: 115, middle: 224 }],
      steps: [
        { id: "F:Take order", x: 105, y: 97, width: 130, height: 40, type: "normal", label: "Take order" },
        { id: "K:Cook", x: 315, y: 224, width: 130, height: 40, type: "end", label: "Cook" },
      ],
    };
    const request = ask(placed, content);
    assert.deepStrictEqual(request, {
      boxes: [
        { id: "F:Take order", x: 105, y: 97, width: 130, height: 40, group: "F" },
        { id: "K:Cook", x: 315, y: 224, width: 130, height: 40, outline: "pill", group: "K" },
      ],
      links: [{ from: "F:Take order", to: "K:Cook", labelled: true }, { from: "K:Cook", to: "F:Take order", kind: "dotted", back: true }],
      lines: {
        // Left of the first lane's step, about the boundary of the lanes at 210, right of the last lane's step
        down: [
          { at: 20, choice: 0 },
          { at: 198, choice: 0, about: 210 }, { at: 222, choice: 0, about: 210 }, { at: 186, choice: 1, about: 210 }, { at: 234, choice: 1, about: 210 },
          { at: 400, choice: 0 },
        ],
        // Above the first row, about the line of the phases at 155, below the last row
        across: [
          { at: 58.5, choice: 0 },
          { at: 143, choice: 0, about: 155 }, { at: 167, choice: 0, about: 155 }, { at: 131, choice: 1, about: 155 }, { at: 179, choice: 1, about: 155 }, { at: 191, choice: 2, about: 155 },
          { at: 263, choice: 0 },
        ],
      },
    });
    const drawn = route(request);
    assert.strictEqual(drawn.conflicts, 0);
    assert.deepStrictEqual(through(request, drawn), []);
    assert.strictEqual(evaluate(drawingOf(request, drawn)).whole.overlaps, 0);
  });

  /** Six boxes placed freely and seven links: no lanes, no rows */
  const free = {
    boxes: [
      { id: "sensor", x: 110, y: 70, width: 120, height: 48 },
      { id: "filter", x: 400, y: 50, width: 120, height: 48 },
      { id: "good?", x: 420, y: 210, width: 120, height: 70, outline: "diamond" },
      { id: "store", x: 690, y: 250, width: 120, height: 48 },
      { id: "alarm", x: 170, y: 330, width: 120, height: 48 },
      { id: "report", x: 640, y: 420, width: 120, height: 48 },
    ],
    links: [
      { from: "sensor", to: "filter" },
      { from: "filter", to: "good?" },
      { from: "good?", to: "store" },
      { from: "good?", to: "alarm" },
      { from: "store", to: "report" },
      { from: "alarm", to: "report" },
      { from: "alarm", to: "sensor", back: true },
    ],
    lines: {
      down: [{ at: 20 }, { at: 285 }, { at: 297, choice: 1 }, { at: 555 }, { at: 567, choice: 1 }, { at: 780 }],
      across: [{ at: 10 }, { at: 125 }, { at: 137, choice: 1 }, { at: 280 }, { at: 292, choice: 1 }, { at: 375 }, { at: 470 }],
    },
  };

  it("can be written by hand for a picture that is no swimlane", () => {
    const before = copied(free);
    const drawn = route(free);
    assert.deepStrictEqual(free, before);
    assert.strictEqual(drawn.conflicts, 0);
    assert.strictEqual(drawn.lines.length, free.links.length);
    for (const [k, line] of drawn.lines.entries()) {
      for (const [p, id] of [[line[0], free.links[k].from], [line.at(-1), free.links[k].to]]) {
        const box = free.boxes.find((b) => b.id === id);
        assert.ok(Math.abs(p.x - box.x) <= box.width / 2 && Math.abs(p.y - box.y) <= box.height / 2, `link ${k} ends at ${id}`);
      }
      line.slice(1).forEach((p, i) => assert.ok((p.x === line[i].x) !== (p.y === line[i].y), `link ${k} runs straight across or down`));
    }
    assert.deepStrictEqual(through(free, drawn), []);
    assert.strictEqual(evaluate(drawingOf(free, drawn)).whole.overlaps, 0);
  });

  const box = (id, x, y, width = 120) => ({ id, x, y, width, height: 48 });
  const links = (text) => text.split(", ").map((pair) => ({ from: pair.split(" > ")[0], to: pair.split(" > ")[1] }));
  /** Pictures that are no swimlane, without a word of where lines may run */
  const pictures = {
    "boxes in a ring": {
      boxes: [box("n", 300, 60), box("ne", 480, 140), box("se", 480, 280), box("s", 300, 360), box("sw", 120, 280), box("nw", 120, 140)],
      links: links("n > ne, ne > se, se > s, s > sw, sw > nw, nw > n"),
    },
    "a small tree": {
      boxes: [box("root", 300, 40), box("a", 150, 160), box("b", 450, 160), box("a1", 80, 280, 100), box("a2", 220, 280, 100), box("b1", 380, 280, 100), box("b2", 520, 280, 100)],
      links: links("root > a, root > b, a > a1, a > a2, b > b1, b > b2"),
    },
    "two rows": {
      boxes: [1, 2, 3, 4].flatMap((k) => [box(`t${k}`, k * 170 - 80, 60), box(`u${k}`, k * 170 - 80, 200)]),
      links: links("t1 > u2, t2 > u1, t3 > u4, t4 > u3, t1 > t2, u2 > u3"),
    },
    "six boxes placed freely": { boxes: free.boxes, links: free.links },
  };

  it("gets its lines from the boxes where it names none by hand: between them and around them (DD-145, DD-147)", () => {
    for (const [name, picture] of Object.entries(pictures)) {
      const drawn = route(picture);
      assert.strictEqual(drawn.conflicts, 0, name);
      assert.strictEqual(drawn.lines.length, picture.links.length, name);
      for (const [k, line] of drawn.lines.entries()) {
        for (const [p, id] of [[line[0], picture.links[k].from], [line.at(-1), picture.links[k].to]]) {
          const end = picture.boxes.find((b) => b.id === id);
          assert.ok(Math.abs(p.x - end.x) <= end.width / 2 && Math.abs(p.y - end.y) <= end.height / 2, `${name}: link ${k} ends at ${id}`);
        }
        assert.ok(line.every((p) => p.x >= 0 && p.y >= 0), `${name}: link ${k} stays on the ground`);
      }
      assert.deepStrictEqual(through(picture, drawn), [], name);
      assert.strictEqual(evaluate(drawingOf(picture, drawn)).whole.overlaps, 0, name);
      assert.deepStrictEqual(routeAsGiven({ ...picture, lines: findLines(picture.boxes) }), drawn, name);
    }
  });

  it("gets a line through the middle of each gap, others beside it where there is room, and lines around", () => {
    // Two boxes 60 apart in one row, a third close below the first, the ground's edge right above
    const found = findLines([box("a", 80, 24), box("b", 260, 24), box("c", 80, 80)]);
    assert.deepStrictEqual(found.down, [{ at: 10, choice: 0 }, { at: 158, choice: 1 }, { at: 170, choice: 0 }, { at: 182, choice: 1 }, { at: 332, choice: 1 }, { at: 344, choice: 0 }, { at: 356, choice: 1 }]);
    // The gap between a and c is 8 high: no line fits. Below b, and below c
    assert.deepStrictEqual(found.across, [{ at: 60, choice: 1 }, { at: 72, choice: 0 }, { at: 84, choice: 1 }, { at: 116, choice: 1 }, { at: 128, choice: 0 }, { at: 140, choice: 1 }]);
    assert.deepStrictEqual(findLines([]), { down: [], across: [] });
  });

  it("is read by its own names only: the router asks for nothing that the form does not have (DD-145)", () => {
    const form = {
      request: ["boxes", "links", "lines", "bands", "limit"],
      boxes: ["id", "x", "y", "width", "height", "outline", "thin", "across", "parts", "ties", "group", "comb"],
      links: ["from", "to", "kind", "heads", "back", "labelled"],
      lines: ["at", "choice", "about"],
      bands: ["x", "width"],
    };
    const read = Object.fromEntries(Object.keys(form).map((kind) => [kind, new Set()]));
    const watched = (kind, object) => new Proxy(object, { get: (target, key) => (read[kind].add(key), target[key]) });
    const all = (kind, list) => list.map((o) => watched(kind, o));
    const apart = parse("swimlane\nA = One\nB = Two\nC = Three\nA: Go --> B: Do\nA+C: Meet\nB: Do --> A+C: Meet");
    for (const content of [...contents.slice(0, 12).map((c) => c.content), apart]) {
      const { boxes, links: wanted, lines, bands } = ask(place(content, {}), content);
      routeAsGiven(watched("request", {
        boxes: all("boxes", boxes), links: all("links", wanted), lines: { down: all("lines", lines.down), across: all("lines", lines.across) },
        ...(bands ? { bands: all("bands", bands) } : {}),
      }));
    }
    for (const [kind, names] of Object.entries(form)) assert.deepStrictEqual([...read[kind]].filter((key) => !names.includes(key)), [], kind);
  });

  it("is checked: what is wrong is told with its place, what is allowed there, and what was given (DD-145)", () => {
    const [a, b] = [{ id: "a", x: 100, y: 50, width: 80, height: 40 }, { id: "b", x: 100, y: 200, width: 80, height: 40 }];
    const good = { boxes: [a, b], links: [{ from: "a", to: "b" }], lines: { down: [{ at: 20 }], across: [{ at: 120 }] } };
    assert.strictEqual(route(good).conflicts, 0);
    const rect = { x: 60, y: 30, width: 20, height: 40 };
    const ground = (side) => `a number of half its ${side} or more, so that the box lies on the ground, which begins at 0`;
    const faults = [
      [null, "The request must be an object, got null"],
      [{ ...good, boxes: undefined }, "'boxes' must be a list, got undefined"],
      [{ ...good, boxes: [a, null] }, "'boxes[1]' must be an object, got null"],
      [{ ...good, boxes: [a, { ...b, id: 7 }] }, "'boxes[1].id' must be a text, got 7"],
      [{ ...good, boxes: [a, b, a] }, `'boxes[2].id' must be an id that no other box has, got "a"`],
      [{ ...good, boxes: [{ ...a, width: 0 }, b] }, "'boxes[0].width' must be a number above 0, got 0"],
      [{ ...good, boxes: [a, { ...b, height: undefined }] }, "'boxes[1].height' must be a number above 0, got undefined"],
      [{ ...good, boxes: [{ ...a, x: NaN }, b] }, `'boxes[0].x' must be ${ground("width")}, got NaN`],
      [{ ...good, boxes: [{ ...a, y: 10 }, b] }, `'boxes[0].y' must be ${ground("height")}, got 10`],
      [{ ...good, boxes: [{ ...a, outline: "decision" }, b] }, `'boxes[0].outline' must be "diamond" or "pill", got "decision"`],
      [{ ...good, boxes: [{ ...a, outline: "pill", thin: true }, b] }, `'boxes[0].outline' must be left out for a thin bar, got "pill"`],
      [{ ...good, boxes: [{ ...a, thin: "yes" }, b] }, `'boxes[0].thin' must be true or left out, got "yes"`],
      [{ ...good, boxes: [a, { ...b, across: false }] }, "'boxes[1].across' must be true or left out, got false"],
      [{ ...good, boxes: [{ ...a, group: 1 }, b] }, "'boxes[0].group' must be a text, got 1"],
      [{ ...good, boxes: [{ ...a, comb: 0.5 }, b] }, "'boxes[0].comb' must be a whole number of 0 or more, got 0.5"],
      [{ ...good, boxes: [{ ...a, parts: [] }, b] }, "'boxes[0].parts' must be a list of one part or more, got []"],
      [{ ...good, boxes: [{ ...a, parts: [{ ...rect, x: "60" }] }, b] }, `'boxes[0].parts[0].x' must be a number, got "60"`],
      [{ ...good, boxes: [{ ...a, parts: [rect], ties: [{ ...rect, width: -1 }] }, b] }, "'boxes[0].ties[0].width' must be a number above 0, got -1"],
      [{ ...good, boxes: [{ ...a, parts: [rect, { x: 900, y: 900, width: 5, height: 5 }] }, b] }, `'boxes[0].parts[1]' must be a rectangle inside its box, got {"x":900,"y":900,"width":5,"height":5}`],
      [{ ...good, boxes: [{ ...a, parts: [{ ...rect, x: 59 }] }, b] }, `'boxes[0].parts[0]' must be a rectangle inside its box, got {"x":59,"y":30,"width":20,"height":40}`],
      [{ ...good, boxes: [{ ...a, parts: [rect], ties: [{ ...rect, y: 31 }] }, b] }, `'boxes[0].ties[0]' must be a rectangle inside its box, got {"x":60,"y":31,"width":20,"height":40}`],
      [{ ...good, boxes: [{ ...a, ties: [] }, b] }, "'boxes[0].ties' must be left out for a box without parts, got []"],
      [{ ...good, links: {} }, "'links' must be a list, got {}"],
      [{ ...good, links: [{ from: "c", to: "b" }] }, `'links[0].from' must be the id of a box, got "c"`],
      [{ ...good, links: [...good.links, { from: "a" }] }, "'links[1].to' must be the id of a box, got undefined"],
      [{ ...good, links: [{ from: "a", to: "b", kind: 1 }] }, "'links[0].kind' must be a text, got 1"],
      [{ ...good, links: [{ from: "a", to: "b", heads: "start" }] }, `'links[0].heads' must be "end", "both", or "none", got "start"`],
      [{ ...good, links: [{ from: "a", to: "b", back: 3 }] }, "'links[0].back' must be true or left out, got 3"],
      [{ ...good, links: [{ from: "a", to: "b", labelled: "yes" }] }, `'links[0].labelled' must be true or left out, got "yes"`],
      [{ ...good, lines: undefined }, "'lines' must be an object, got undefined"],
      [{ ...good, lines: [] }, "'lines' must be an object, got []"],
      [{ ...good, lines: { down: [] } }, "'lines.across' must be a list, got undefined"],
      [{ ...good, lines: { ...good.lines, down: [{ at: -5 }] } }, "'lines.down[0].at' must be a number of 0 or more, got -5"],
      [{ ...good, lines: { ...good.lines, across: [{ at: 1 }, { at: Infinity }] } }, "'lines.across[1].at' must be a number of 0 or more, got Infinity"],
      [{ ...good, lines: { ...good.lines, across: [{ at: 1, choice: -1 }] } }, "'lines.across[0].choice' must be a number of 0 or more, got -1"],
      [{ ...good, lines: { ...good.lines, across: [{ at: 1, about: null }] } }, "'lines.across[0].about' must be a number, got null"],
      [{ ...good, bands: [{ x: 0, width: 0 }] }, "'bands[0].width' must be a number above 0, got 0"],
      [{ ...good, bands: [{ width: 5 }] }, "'bands[0].x' must be a number, got undefined"],
      [{ ...good, limit: NaN }, "'limit' must be a number, got NaN"],
    ];
    for (const [request, words] of faults) {
      assert.throws(() => checkRequest(request), (error) => {
        assert.ok(error instanceof RangeError, `${error}`);
        assert.strictEqual(error.message, words.startsWith("The") ? words : `In the request, ${words}`);
        return true;
      });
    }
  });

  it("passes the check whatever the tool asks for the examples, in every round of every mode (DD-147)", () => {
    const parts = { place, route: routeAsGiven, label, even, finish, withTitle, withMarks, leastArea, plainSums };
    const rounds = new Set();
    /** Places as the tool does, and notes what each round asks beyond the settings */
    const placing = (content, settings, hints = []) => {
      for (const hint of hints) rounds.add(hint.ask);
      return place(content, settings, hints);
    };
    /** Asks as the tool does, and checks what is asked */
    const asked = (name) => (placed, content) => {
      const request = ask(placed, content);
      try {
        checkRequest(request);
      } catch (error) {
        assert.fail(`${name}: ${error.message}`);
      }
      return request;
    };
    // The defaults that the modes set
    const modes = [
      { mode: "document", settings: {} },
      { mode: "screen", settings: { staircase: true, evenRows: true, rowHeight: 70, maxWidth: 1240 } },
      { mode: "overview", settings: { packedGroups: "side", wrapWidth: 120 }, rival: {} },
    ];
    const read = (name) => ({ name, content: parse(readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8")) });
    // Steps across lanes that are not neighbours, whose boxes have parts, are in no sample
    const apart = { name: "apart", content: parse("swimlane\nA = One\nB = Two\nC = Three\nA: Go --> B: Do\nA+C: Meet\nB: Do --> A+C: Meet") };
    for (const { name, content } of [...samples().map(read), apart]) {
      for (const task of modes) integrate({ content: { ...content }, maxWork: Infinity, ...task }, { ...parts, place: placing, ask: asked(`${name}, ${JSON.stringify(task)}`) });
    }
    assert.deepStrictEqual([...rounds].sort(), ["narrow", "room"]);
    // Turned lanes, and the largest one, which takes long to route: what is asked is made and checked without that
    const { name, content } = read("large/machine.swim");
    for (const settings of [...modes.map((mode) => mode.settings), { orientation: "horizontal" }]) asked(name)(place(content, settings), content);
    for (const { name, content } of contents) asked(name)(place(content, { orientation: "horizontal" }), content, []);
  });

  it("can say how much the routing may take, and the routing gives up there (DD-073)", () => {
    const { work } = route(free);
    assert.deepStrictEqual(route({ ...free, limit: work }), route(free));
    assert.throws(() => route({ ...free, limit: 1 }), isWorkLimitError);
  });

  it("gives the lines that the layout draws, but for the evening, which only moves them sideways", () => {
    let compared = 0;
    for (const { name, content } of contents) {
      const placed = place(content, {});
      const result = layout(content, { mode: "document" });
      // Turned, or drawn with more room than on the first round
      if (placed.turned || JSON.stringify(result.nodes) !== JSON.stringify(placed.steps)) continue;
      const { lines } = route(ask(placed, content));
      const downs = (line) => line.map((p) => p.y);
      assert.deepStrictEqual(lines.map(downs), result.edges.map((e) => downs([e.from, ...e.waypoints, e.to])), name);
      compared++;
    }
    assert.ok(compared > contents.length / 2, `${compared} of ${contents.length} samples`);
  });
});
