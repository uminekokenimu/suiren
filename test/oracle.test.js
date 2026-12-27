/**
 * The oracle itself (checkLayout in invariants.js): a good drawing passes,
 * and a copy of it that is damaged in one way is refused with a message that
 * names the fault. Every random diagram of the tests passes through it, so
 * what it accepts, those tests accept.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout } from "../dist/index.js";
import { checkLayout } from "./invariants.js";

const SOURCE = "A = a\nB = b\nA: s --> B: t\nB: t --go--> A: u\nA: u --> B: v\n";
const FORK = "A = a\nB = b\nC = c\nA: s --> A: [= f =]\nA: [= f =] --> A: x\nA: [= f =] --> B: y\nC: z --> C: w\n";

/** The problems of a damaged copy of the drawing of `source` */
function damaged(source, options, damage) {
  const content = parse(source);
  const result = structuredClone(layout(content, options));
  assert.deepStrictEqual(checkLayout(result, {}, content), []);
  damage(result);
  return checkLayout(result, {}, content);
}

const refuses = (problems, message) => assert.ok(problems.some((p) => message.test(p)), `expected ${message}, got ${JSON.stringify(problems)}`);

for (const orientation of ["vertical", "horizontal"]) {
  describe(`the oracle of the geometry, ${orientation} lanes`, () => {
    const options = { orientation };

    it("refuses a drawing with an arrow missing, or with all of them", () => {
      refuses(damaged(SOURCE, options, (r) => r.edges.pop()), /arrow without its line: A:u -> B:v/);
      refuses(damaged(SOURCE, options, (r) => (r.edges = [])), /arrow without its line: A:s -> B:t/);
    });

    it("refuses a line that no arrow of the content asks for", () => {
      refuses(damaged(SOURCE, options, (r) => r.edges.push(r.edges[0])), /line without its arrow: A:s -> B:t/);
    });

    it("refuses an arrow turned upside down", () => {
      const turn = (e) => Object.assign(e, { source: e.target, target: e.source, from: e.to, to: e.from, waypoints: [...e.waypoints].reverse() });
      refuses(damaged(SOURCE, options, (r) => turn(r.edges[1])), /arrow against the flow: A:u -> B:t/);
    });

    it("refuses a whole drawing whose flow runs backwards", () => {
      const problems = damaged(SOURCE, options, (r) => {
        const horizontal = orientation === "horizontal";
        const end = (horizontal ? r.width : r.height) + r.headerHeight;
        const mirror = (p) => (horizontal ? (p.x = end - p.x) : (p.y = end - p.y));
        r.nodes.forEach(mirror);
        for (const e of r.edges) {
          [e.from, e.to, ...e.waypoints].forEach(mirror);
          if (e.labelBox) e.labelBox[horizontal ? "x" : "y"] = end - e.labelBox[horizontal ? "x" : "y"] - e.labelBox[horizontal ? "width" : "height"];
        }
      });
      refuses(problems, /arrow against the flow: B:t -> A:u/);
    });

    it("refuses a label far from its own line", () => {
      const problems = damaged(SOURCE, options, (r) => {
        const box = r.edges[1].labelBox;
        box.x = r.width - box.width - 1;
        box.y = r.height - box.height - 1;
      });
      refuses(problems, /label far from its line: B:t -> A:u/);
    });

    it("refuses a step in another lane", () => {
      const problems = damaged(SOURCE, options, (r) => {
        const step = r.nodes.find((n) => n.id === "B:v");
        const other = r.lanes.find((l) => l.alias === "A");
        if (orientation === "horizontal") step.y = other.y + other.height / 2;
        else step.x = other.x + other.width / 2;
      });
      refuses(problems, /node B:v sticks out of its lane B/);
    });

    it("refuses a fork bar outside its own lane, or beyond the lanes of its arrows", () => {
      const lanesAt = (r, alias) => r.lanes.find((l) => l.alias === alias);
      const across = orientation === "horizontal" ? { at: "y", size: "height" } : { at: "x", size: "width" };
      refuses(damaged(FORK, options, (r) => {
        const bar = r.nodes.find((n) => n.type === "parallel");
        bar[across.at] = lanesAt(r, "C")[across.at] + lanesAt(r, "C")[across.size] / 2;
      }), /bar outside its lanes: A:f/);
      refuses(damaged(FORK, options, (r) => {
        const bar = r.nodes.find((n) => n.type === "parallel");
        const from = bar[across.at] - bar[across.size] / 2;
        const to = lanesAt(r, "C")[across.at] + 30;
        Object.assign(bar, { [across.at]: (from + to) / 2, [across.size]: to - from });
      }), /bar outside its lanes: A:f/);
    });
  });
}
