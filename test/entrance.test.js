/**
 * Data that a caller made or changed by hand is checked once, where it comes
 * in (DD-152): content handed to the layout and the two suggestions, and a
 * drawing handed to the renderer, the scroll box and the line anchors. What
 * is wrong is a RangeError that names the field and says what was expected;
 * everything that `parse` and `layout` give passes.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { layout, lineAnchors, locate, parse, renderLayout, scrollableHtml, suggestLaneOrder, suggestLaneSwap, unitedDiagram } from "../dist/index.js";
import { hubDiagram, randomDiagram, richDiagram } from "./generators.js";
import { samples } from "./diffpairs.js";

const SOURCE = `swimlane
title Order
A = Sales
B = Stock
C = Cash
D = Desk
group A, B = Inside
phase Morning
A: Take --> B: Pick --> C: Pay
B+C: Agree --> A: Take
link A: Take = page.html
note B: Pick = Two people
legend ..> = Information
`;

/** The content of SOURCE with a damage done to it */
const damaged = (source, damage) => {
  const content = structuredClone(parse(source));
  damage(content);
  return content;
};
const copied = (data) => JSON.parse(JSON.stringify(data));
/** Asserts that a call throws a RangeError whose message is exactly the one given */
const refuses = (call, message) => assert.throws(call, (e) => (assert.strictEqual(`${e.name}: ${e.message}`, `RangeError: ${message}`), true), message);

/** Every kind of wrong content, by what is wrong: the damage, and the message */
const WRONG_CONTENT = {
  "an arrow to a step that does not exist": [(c) => (c.edges[0].to = "nope"), `Argument 'content.edges[0].to' must be the id of a step of the content, got "nope"`],
  "an arrow from a step that does not exist": [(c) => (c.edges[1].from = "nope"), `Argument 'content.edges[1].from' must be the id of a step of the content, got "nope"`],
  "an arrow without an end": [(c) => delete c.edges[0].to, "Argument 'content.edges[0].to' must be the id of a step of the content, got undefined"],
  "arrows without their steps": [(c) => (c.nodes = []), `Argument 'content.edges[0].from' must be the id of a step of the content, got "A:Take"`],
  "an arrow that is null": [(c) => (c.edges[0] = null), "Argument 'content.edges[0]' must be an arrow, got null"],
  "an arrow whose text is a number": [(c) => (c.edges[0].label = 42), "Argument 'content.edges[0].label' must be a text or null, got 42"],
  "an arrow with an unknown line": [(c) => (c.edges[0].line = "dashed"), `Argument 'content.edges[0].line' must be "solid", "dotted", or "thick", got "dashed"`],
  "an arrow with unknown heads": [(c) => (c.edges[0].heads = "start"), `Argument 'content.edges[0].heads' must be "end", "both", or "none", got "start"`],
  "an arrow with an unknown change": [(c) => (c.edges[0].change = "new"), `Argument 'content.edges[0].change' must be "added", "removed", or "changed", got "new"`],
  "a step that is null": [(c) => (c.nodes[0] = null), "Argument 'content.nodes[0]' must be a step, got null"],
  "a step in a lane that does not exist": [(c) => (c.nodes[1].lane = "Z"), `Argument 'content.nodes[1].lane' must be the alias of a lane of the content, got "Z"`],
  "steps without their lanes": [(c) => (c.lanes = []), `Argument 'content.nodes[0].lane' must be the alias of a lane of the content, got "A"`],
  "two steps with one id": [(c) => (c.nodes[1].id = c.nodes[0].id), `Argument 'content.nodes[1].id' must be an id that no other step has, got "A:Take"`],
  "an id that is no text": [(c) => (c.nodes[0].id = 7), "Argument 'content.nodes[0].id' must be a text, got 7"],
  "a step of an unknown kind": [(c) => (c.nodes[0].type = "weird"), `Argument 'content.nodes[0].type' must be "normal", "decision", "start", "end", "parallel", "subprocess", "datastore", "document", "timer", or "message", got "weird"`],
  "a step whose name is a number": [(c) => (c.nodes[0].label = 42), "Argument 'content.nodes[0].label' must be a text, got 42"],
  "a step without a name": [(c) => delete c.nodes[0].label, "Argument 'content.nodes[0].label' must be a text, got undefined"],
  "a step whose phase is a number": [(c) => (c.nodes[0].phase = 1), "Argument 'content.nodes[0].phase' must be a text, got 1"],
  "a note that is no list": [(c) => (c.nodes[0].notes = "Two people"), `Argument 'content.nodes[0].notes' must be a list of texts, got "Two people"`],
  "a step with an unknown change": [(c) => (c.nodes[0].change = '"x'), `Argument 'content.nodes[0].change' must be "added", "removed", or "changed", got "\\"x"`],
  "a link that is a number": [(c) => (c.nodes[0].link = 4), "Argument 'content.nodes[0].link' must be a relative path or an http(s) or mailto address, got 4"],
  "a link that runs a script": [(c) => (c.nodes[0].link = "javascript:alert(1)"), `Argument 'content.nodes[0].link' must be a relative path or an http(s) or mailto address, got "javascript:alert(1)"`],
  "a bar across lanes": [(c) => (c.nodes[3].type = "parallel"), `Argument 'content.nodes[3].type' must be another shape than a fork or join bar for a step across lanes, got "parallel"`],
  "a step across a lane that does not exist": [(c) => (c.nodes[3].lanes = ["B", "Z"]), `Argument 'content.nodes[3].lanes' must be a list of aliases of lanes of the content, each once, in the order of the lanes, got ["B","Z"]`],
  "a step across lanes in another order": [(c) => (c.nodes[3].lanes = ["C", "B"]), `Argument 'content.nodes[3].lanes' must be a list of aliases of lanes of the content, each once, in the order of the lanes, got ["C","B"]`],
  "a step across no lane": [(c) => (c.nodes[3].lanes = []), "Argument 'content.nodes[3].lanes' must be a list of aliases of lanes of the content, each once, in the order of the lanes, got []"],
  "a lane that is null": [(c) => (c.lanes[0] = null), "Argument 'content.lanes[0]' must be a lane, got null"],
  "two lanes with one alias": [(c) => (c.lanes[3].alias = "A"), `Argument 'content.lanes[3].alias' must be an alias that no other lane has, got "A"`],
  "an alias that is a number": [(c) => (c.lanes[3].alias = 4), "Argument 'content.lanes[3].alias' must be a text, got 4"],
  "a lane without a name": [(c) => delete c.lanes[0].displayName, "Argument 'content.lanes[0].displayName' must be a text, got undefined"],
  "a group of no lane": [(c) => (c.groups[0].lanes = []), "Argument 'content.groups[0].lanes' must be a list with the alias of at least one lane of the content, got []"],
  "a lane in two groups": [(c) => c.groups.push({ name: "More", lanes: ["B", "C"] }), `Argument 'content.groups[1].lanes' must be a list of aliases of lanes that are in no other group, got ["B","C"]`],
  "a group without a name": [(c) => delete c.groups[0].name, "Argument 'content.groups[0].name' must be a text, got undefined"],
  "a phase whose name is a number": [(c) => (c.phases[0].name = 1), "Argument 'content.phases[0].name' must be a text, got 1"],
  "phases that are no list": [(c) => (c.phases = "Morning"), `Argument 'content.phases' must be a list, got "Morning"`],
  "a legend without its text": [(c) => delete c.legend[0].text, "Argument 'content.legend[0].text' must be a text, got undefined"],
  "a title that is a number": [(c) => (c.title = 4), "Argument 'content.title' must be a text, got 4"],
  "an unknown mode": [(c) => (c.mode = "poster"), `Argument 'content.mode' must be "document", "screen", or "overview", got "poster"`],
  "an unknown orientation": [(c) => (c.orientation = "sideways"), `Argument 'content.orientation' must be "vertical" or "horizontal", got "sideways"`],
  "no list of lanes": [(c) => delete c.lanes, "Argument 'content.lanes' must be a list, got undefined"],
  "no list of steps": [(c) => (c.nodes = {}), "Argument 'content.nodes' must be a list, got {}"],
  "no list of arrows": [(c) => delete c.edges, "Argument 'content.edges' must be a list, got undefined"],
};

describe("content handed to the layout by hand (DD-152)", () => {
  for (const [name, [damage, message]] of Object.entries(WRONG_CONTENT)) {
    it(`refuses ${name}`, () => {
      const content = damaged(SOURCE, damage);
      for (const door of [layout, suggestLaneOrder, suggestLaneSwap]) refuses(() => door(content), message);
    });
  }

  it("refuses what is no content at all", () => {
    for (const [given, shown] of [[undefined, "undefined"], [null, "null"], [SOURCE, JSON.stringify(`${SOURCE.slice(0, 40)}…`)], [[], "[]"]]) {
      refuses(() => layout(given), `Argument 'content' must be the content of a diagram, as parse gives it, got ${shown}`);
    }
  });

  it("lets through what may be left out, fields it does not know, and what is drawn rightly", () => {
    const drawing = (content) => renderLayout(layout(content), { idPrefix: "d" });
    const whole = drawing(parse(SOURCE));
    const same = {
      "a field that is not known": (c) => Object.assign(c, { author: 1 }) && Object.assign(c.nodes[0], { x: "?" }) && Object.assign(c.edges[0], { weight: null }),
      "an arrow without a label": (c) => delete c.edges[0].label,
      "null for what an arrow leaves out": (c) => Object.assign(c.edges[0], { line: null, heads: null, change: null }),
      "null for what a step leaves out": (c) => Object.assign(c.nodes[2], { notes: null, marked: null, idNumber: null, change: null, oldName: null }),
      "null for what the content leaves out": (c) => Object.assign(c, { mode: null, orientation: null, numbered: null }),
    };
    for (const [name, change] of Object.entries(same)) assert.strictEqual(drawing(damaged(SOURCE, change)), whole, name);
    const drawn = {
      "an arrow back into its own step": (c) => (c.edges[0].to = c.edges[0].from),
      "names without a letter": (c) => (c.nodes[0].label = c.lanes[0].displayName = c.edges[0].label = ""),
      "a step across one lane": (c) => (c.nodes[3].lanes = ["B"]),
      "a decision across lanes": (c) => (c.nodes[3].type = "decision"),
      "steps of a phase that is gone": (c) => delete c.phases,
      "a group that names a lane that is gone": (c) => (c.groups[0].lanes = ["A", "Z"]),
      "a group of lanes that stand apart, as a difference may have them": (c) => (c.groups[0].lanes = ["A", "C"]),
      "a group with its lanes in another order": (c) => (c.groups[0].lanes = ["B", "A"]),
      "no more than the three lists": (c) => ["title", "groups", "phases", "legend"].forEach((key) => delete c[key]),
      "nothing": (c) => (c.lanes = c.nodes = c.edges = []) && ["groups", "legend"].forEach((key) => delete c[key]),
    };
    for (const [name, change] of Object.entries(drawn)) assert.doesNotMatch(drawing(damaged(SOURCE, change)), /undefined|NaN/, name);
  });
});

/** A source whose drawing has every part that a drawing may have, in the mode and with the options below */
const FULL = `${SOURCE}A+D: Apart --> B: Pick
A: Take --yes--> D: File
`;
const NUMBER = "must be a finite number";
/** Every kind of wrong drawing, by what is wrong: the damage, and the message */
const WRONG_DRAWING = {
  "a step whose place is a text": [(d) => (d.nodes[0].x = "left"), `Argument 'drawing.nodes[0].x' ${NUMBER}, got "left"`],
  "a step whose size is not finite": [(d) => (d.nodes[0].width = NaN), `Argument 'drawing.nodes[0].width' ${NUMBER}, got NaN`],
  "a step whose number is null": [(d) => (d.nodes[0].number = null), `Argument 'drawing.nodes[0].number' ${NUMBER}, got null`],
  "a step that is null": [(d) => (d.nodes[0] = null), "Argument 'drawing.nodes[0]' must be a step, got null"],
  "a step of an unknown kind": [(d) => (d.nodes[0].type = "weird"), `Argument 'drawing.nodes[0].type' must be "normal", "decision", "start", "end", "parallel", "subprocess", "datastore", "document", "timer", or "message", got "weird"`],
  "a step without a name": [(d) => delete d.nodes[0].label, "Argument 'drawing.nodes[0].label' must be a text, got undefined"],
  "a step with an unknown change": [(d) => (d.nodes[0].change = "new"), `Argument 'drawing.nodes[0].change' must be "added", "removed", or "changed", got "new"`],
  "a name whose lines are no list": [(d) => (d.nodes[0].lines = 2), "Argument 'drawing.nodes[0].lines' must be a list of texts, got 2"],
  "a note whose lines are texts": [(d) => (d.nodes[1].noteLines = ["Two people"]), `Argument 'drawing.nodes[1].noteLines[0]' must be a list of texts, got "Two people"`],
  "a link that runs a script": [(d) => (d.nodes[0].link = "javascript:alert(1)"), `Argument 'drawing.nodes[0].link' must be a relative path or an http(s) or mailto address, got "javascript:alert(1)"`],
  "a part of a step that is no box": [(d) => delete d.nodes[4].parts[1].height, `Argument 'drawing.nodes[4].parts[1].height' ${NUMBER}, got undefined`],
  "parts of a step without what joins them": [(d) => delete d.nodes[4].joins, "Argument 'drawing.nodes[4].joins' must be a list, got undefined"],
  "one part of a step alone": [(d) => d.nodes[4].parts.pop(), "Argument 'drawing.nodes[4].parts' must be a list of two boxes or more, got a list"],
  "an arrow without its points": [(d) => delete d.edges[0].waypoints, "Argument 'drawing.edges[0].waypoints' must be a list, got undefined"],
  "an arrow of one point": [(d) => delete d.edges[0].to, "Argument 'drawing.edges[0].to' must be a point, got undefined"],
  "a bend without its place": [(d) => (d.edges[0].waypoints = [{ x: 1, y: null }]), `Argument 'drawing.edges[0].waypoints[0].y' ${NUMBER}, got null`],
  "a label whose box has no width": [(d) => delete d.edges.find((e) => e.label).labelBox.width, `Argument 'drawing.edges[4].labelBox.width' ${NUMBER}, got undefined`],
  "an arrow with an unknown line": [(d) => (d.edges[0].line = "dashed"), `Argument 'drawing.edges[0].line' must be "solid", "dotted", or "thick", got "dashed"`],
  "a drawing without a width": [(d) => delete d.width, `Argument 'drawing.width' ${NUMBER}, got undefined`],
  "a drawing whose height has no end": [(d) => (d.height = Infinity), `Argument 'drawing.height' ${NUMBER}, got Infinity`],
  "a drawing without a size of its text": [(d) => delete d.fontSize, `Argument 'drawing.fontSize' ${NUMBER}, got undefined`],
  "a drawing of an unknown mode": [(d) => (d.mode = '"x'), `Argument 'drawing.mode' must be "document", "screen", or "overview", got "\\"x"`],
  "a lane that is null": [(d) => (d.lanes[0] = null), "Argument 'drawing.lanes[0]' must be a lane, got null"],
  "a lane without its place": [(d) => delete d.lanes[0].x, `Argument 'drawing.lanes[0].x' ${NUMBER}, got undefined`],
  "a group of lanes without its size": [(d) => delete d.laneGroups[0].size, `Argument 'drawing.laneGroups[0].size' ${NUMBER}, got undefined`],
  "a phase without its start": [(d) => delete d.phases[0].start, `Argument 'drawing.phases[0].start' ${NUMBER}, got undefined`],
  "a title without its lines": [(d) => delete d.title.lines, "Argument 'drawing.title.lines' must be a list of texts, got undefined"],
  "a title without its size": [(d) => delete d.title.size, `Argument 'drawing.title.size' ${NUMBER}, got undefined`],
  "a legend without its text": [(d) => delete d.legend[0].text, "Argument 'drawing.legend[0].text' must be a text, got undefined"],
  "no list of lanes": [(d) => delete d.lanes, "Argument 'drawing.lanes' must be a list, got undefined"],
  "no list of steps": [(d) => delete d.nodes, "Argument 'drawing.nodes' must be a list, got undefined"],
  "no list of arrows": [(d) => (d.edges = null), "Argument 'drawing.edges' must be a list, got null"],
};

describe("a drawing handed to the renderer by hand (DD-152)", () => {
  const places = locate(FULL);
  const drawn = layout(parse(FULL), { numbered: true });
  for (const [name, [damage, message]] of Object.entries(WRONG_DRAWING)) {
    it(`refuses ${name}`, () => {
      const drawing = structuredClone(drawn);
      damage(drawing);
      // lineAnchors reads the steps alone, and so refuses only what concerns them
      const anchors = message.startsWith("Argument 'drawing.nodes") ? [(d) => lineAnchors(places, d)] : [];
      for (const door of [renderLayout, scrollableHtml, ...anchors]) refuses(() => door(drawing), message);
    });
  }

  it("refuses what is no drawing at all", () => {
    for (const given of [undefined, null]) refuses(() => renderLayout(given), `Argument 'drawing' must be the drawing of a diagram, as layout gives it, got ${given}`);
  });

  it("refuses an arrow that names no step where the drawing needs the step, and draws it where it does not", () => {
    for (const [end, value] of [["source", "Z: Gone"], ["target", "Z: Gone"], ["target", undefined]]) {
      // A plain arrow and one that closes a loop
      for (const loop of [false, true]) {
        const i = 0;
        const drawing = structuredClone(drawn);
        drawing.edges[i].loop = loop;
        drawing.edges[i][end] = value;
        const shown = value === undefined ? "undefined" : `"${value}"`;
        const field = `Argument 'drawing.edges[${i}].${end}' must be the id of a step of the drawing`;
        for (const door of [renderLayout, scrollableHtml]) {
          refuses(() => door(drawing, { interactive: true }), `${field}, by which an interactive drawing follows its arrows, got ${shown}`);
          assert.ok(door(drawing).includes("<svg"));
          assert.ok(door(drawing, { interactive: false }).includes("<svg"));
        }
        // The tag of a connector names the step, interactive or not
        drawing.edges[i].connector = true;
        refuses(() => renderLayout(drawing), `${field}, whose name the tag of a connector shows, got ${shown}`);
      }
    }
  });

  it("lets through what may be left out, and fields it does not know", () => {
    const svg = renderLayout(drawn, { idPrefix: "d" });
    const same = {
      "a field that is not known": (d) => Object.assign(d, { author: 1 }) && Object.assign(d.nodes[0], { colour: null }) && Object.assign(d.edges[0], { weight: "?" }),
      "null for what a drawing leaves out": (d) => Object.assign(d, { mode: null, orientation: null }) && Object.assign(d.nodes[0], { change: null, lines: null }) && Object.assign(d.edges[0], { line: null, heads: null, change: null }),
      "an arrow without a label": (d) => delete d.edges[0].label && delete d.edges[0].labelBox,
    };
    for (const [name, change] of Object.entries(same)) {
      const drawing = structuredClone(drawn);
      change(drawing);
      assert.strictEqual(renderLayout(drawing, { idPrefix: "d" }), svg, name);
    }
  });
});

/** Every diagram source of the examples, by its path */
const examples = () => {
  const root = new URL("../examples/", import.meta.url);
  return readdirSync(root, { recursive: true }).filter((file) => file.endsWith(".swim")).sort().map((file) => [file, readFileSync(new URL(file.replaceAll("\\", "/"), root), "utf8")]);
};
const EVERYTHING = { records: true, groups: true, notes: true, marks: true, numbered: true, title: true, phases: true, spans: true };
/** The generated diagrams: every kind of statement and shape, hostile names among them */
const generated = () =>
  Array.from({ length: 40 }, (_, seed) => [
    [`randomDiagram(${seed})`, randomDiagram(seed)],
    [`hubDiagram(${seed})`, hubDiagram(seed)],
    [`richDiagram(${seed})`, richDiagram(seed, { hostile: seed % 2 === 1, phases: seed % 3 === 0 }).source],
    [`richDiagram(${seed}) with everything`, richDiagram(seed, { ...EVERYTHING, hostile: seed % 2 === 1, far: seed % 3 === 0 }).source],
  ]).flat();

describe("everything that the tool itself made passes (DD-152)", () => {
  it("content from parse, also after a round through JSON", async () => {
    const { checkContent } = await import("../dist/entrance.js");
    const all = [...examples(), ...generated()];
    assert.ok(all.length > 180, `${all.length} diagrams`);
    for (const [name, source] of all) {
      const content = parse(source);
      assert.doesNotThrow(() => checkContent(content), name);
      assert.doesNotThrow(() => checkContent(copied(content)), `${name}, through JSON`);
    }
  });

  it("the united content of two versions, also after a round through JSON", async () => {
    const { checkContent } = await import("../dist/entrance.js");
    const pairs = samples().map((s) => [s.name, s.old, s.now]);
    for (let seed = 1; seed <= 20; seed++) pairs.push([`seeds ${seed} and ${seed + 1}`, ...[seed, seed + 1].map((s) => richDiagram(s, EVERYTHING).source)]);
    for (const [name, old, now] of pairs) {
      const content = unitedDiagram(old, now);
      assert.doesNotThrow(() => checkContent(content), name);
      assert.doesNotThrow(() => checkContent(copied(content)), `${name}, through JSON`);
    }
  });
});

describe("every drawing that the layout made passes (DD-152)", () => {
  it("in every mode and direction, also after a round through JSON", async () => {
    const { checkDrawing } = await import("../dist/entrance.js");
    const small = [...examples().map(([name, source]) => [name, parse(source)]), ...generated().map(([name, source]) => [name, parse(source)]), ...samples().map((s) => [s.name, unitedDiagram(s.old, s.now)])]
      .filter(([, content]) => content.nodes.length <= 30);
    assert.ok(small.length > 100, `${small.length} diagrams`);
    small.forEach(([name, content], i) => {
      const mode = ["document", "screen", "overview"][i % 3];
      const drawing = layout(content, { mode, ...(i % 4 === 3 && { orientation: "horizontal" }), numbered: i % 5 === 0 });
      assert.doesNotThrow(() => checkDrawing(drawing), name);
      assert.doesNotThrow(() => checkDrawing(copied(drawing)), `${name}, through JSON`);
    });
  });
});

describe("checked once, at the door (DD-152)", () => {
  it("only the package's entrance calls the checks: inside, the parts trust each other", () => {
    const src = new URL("../src/", import.meta.url);
    const callers = readdirSync(src).filter((file) => readFileSync(new URL(file, src), "utf8").includes('from "./entrance.js"'));
    assert.deepStrictEqual(callers, ["index.ts"]);
  });
});
