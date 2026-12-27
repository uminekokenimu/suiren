/**
 * Many arrows meeting at one point (DD-033): random hubs with heavy fan-in
 * and fan-out must lay out without breaking any invariant, merge arrows
 * into few entry points, and stay fast. More seeds: test/heavy/fanin.test.js.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout, render } from "../dist/index.js";
import { checkLayout } from "./invariants.js";
import { hubDiagram } from "./generators.js";

describe("many arrows into one step", () => {
  // A few seeds here; test/heavy/fanin.test.js runs 40 in both packing modes
  for (let seed = 1; seed <= 8; seed++) {
    it(`seed ${seed}: lays out cleanly and quickly`, () => {
      const source = hubDiagram(seed);
      const started = performance.now();
      const parsed = parse(source);
      const result = layout(parsed);
      const elapsed = performance.now() - started;
      assert.deepStrictEqual(checkLayout(result, {}, parsed), [], `seed ${seed}:\n${source}`);
      assert.ok(elapsed < 5000, `seed ${seed} took ${elapsed.toFixed(0)} ms`);
      assert.strictEqual(render(source), render(source));
    });
  }

  it("merges 40 arrows from six lanes into a few entry points", () => {
    const lines = ["swimlane", ...Array.from({ length: 6 }, (_, i) => `L${i} = Lane ${i}`), "L0: (Start)"];
    for (let k = 0; k < 40; k++) lines.push(`L0: (Start) --> L${k % 6}: Step ${k} --> L3: Assemble`);
    const parsed = parse(lines.join("\n"));
    const result = layout(parsed);
    assert.deepStrictEqual(checkLayout(result, {}, parsed), []);
    const entries = new Set(
      result.edges.filter((e) => e.target === "L3:Assemble").map((e) => `${e.to.x},${e.to.y}`)
    );
    assert.ok(entries.size <= 6, `${entries.size} entry points`);
  });

  it("bundles a fan-out of 30 plain arrows into at most two exits", () => {
    const lines = ["swimlane", "A = Planning", "B = Shop floor"];
    for (let k = 0; k < 30; k++) lines.push(`A: Release --> B: Job ${k} --> A: ((Closed))`);
    const parsed = parse(lines.join("\n"));
    const result = layout(parsed);
    assert.deepStrictEqual(checkLayout(result, {}, parsed), []);
    const exits = new Set(result.edges.filter((e) => e.source === "A:Release").map((e) => `${e.from.x},${e.from.y}`));
    assert.ok(exits.size <= 2, `${exits.size} exits`);
  });

  it("packs 30 equivalent parts into a grid instead of 30 rows", () => {
    const lines = ["swimlane", "P = Purchasing", "R = Receiving", "W = Warehouse"];
    for (let k = 0; k < 30; k++) lines.push(`P: Order --> R: Part ${k} --> W: [= Kit =]`);
    lines.push("W: [= Kit =] --> W: ((Kitted))");
    const parsed = parse(lines.join("\n"));
    const result = layout(parsed);
    assert.deepStrictEqual(checkLayout(result, {}, parsed), []);
    const parts = result.nodes.filter((n) => n.id.startsWith("R:Part"));
    const columns = new Set(parts.map((n) => n.x)).size;
    const rows = new Set(parts.map((n) => n.y)).size;
    assert.ok(columns >= 3 && rows <= 10, `${columns} columns x ${rows} rows`);
    // Every part enters on the left and leaves on the right
    for (const e of result.edges) {
      const part = parts.find((n) => n.id === e.target);
      if (part) assert.ok(e.to.x < part.x, `${e.target} entered from the left`);
      const from = parts.find((n) => n.id === e.source);
      if (from) assert.ok(e.from.x > from.x, `${e.source} left to the right`);
    }
  });

  it("does not pack parts that differ in their arrows or labels", () => {
    const lines = ["swimlane", "P = Purchasing", "R = Receiving", "W = Warehouse"];
    for (let k = 0; k < 6; k++) lines.push(`P: Order --> R: Part ${k} --${k}--> W: Kit`);
    const result = layout(parse(lines.join("\n")));
    const parts = result.nodes.filter((n) => n.id.startsWith("R:Part"));
    assert.strictEqual(new Set(parts.map((n) => n.x)).size, 1);
  });
});

describe("parallel branches in one lane", () => {
  it("puts a fork's branches into the same lane side by side, dropping straight from the bar", () => {
    const parsed = parse(`A = Dev
C = CI
A: Push --> C: [= Checks =]
C: [= Checks =] --> C: Tests --> C: [= Done =]
C: [= Checks =] --> C: Coverage --> C: [= Done =]
C: [= Checks =] --> C: Visual --> C: [= Done =]
C: [= Done =] --> A: ((Merged))`);
    const result = layout(parsed);
    assert.deepStrictEqual(checkLayout(result, {}, parsed), []);
    const jobs = result.nodes.filter((n) => ["C:Tests", "C:Coverage", "C:Visual"].includes(n.id));
    assert.strictEqual(new Set(jobs.map((n) => n.y)).size, 1, "one row");
    assert.strictEqual(new Set(jobs.map((n) => n.x)).size, 3, "three columns");
    for (const e of result.edges.filter((e) => e.source === "C:Checks")) {
      assert.strictEqual(e.from.x, e.to.x, `${e.target} drops straight`);
    }
  });
});
