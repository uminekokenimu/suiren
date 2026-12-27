/**
 * Flows that share no arrow (DD-133): where they would be woven into each
 * other in a lane, they stand one below the other, the one that begins higher
 * first and of two that begin on the same row the one written first;
 * everything else is drawn as if the rule were not there.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { layout, parse } from "../dist/index.js";
import { flowNumbers } from "../dist/flows.js";
import { findPackGroups, barExcluded } from "../dist/packing.js";
import { findBackEdges, phaseStages } from "../dist/loops.js";
import { assignRanksAroundBars, buildAdjacencyList, buildPredecessorList, firstFreeRow, takeBlock, takeRow } from "../dist/ranks.js";
import { resolveMetrics, stepShapes } from "../dist/metrics.js";
import { checkLayout } from "./invariants.js";
import { randomDiagram, richDiagram } from "./generators.js";
import { samples } from "./tiers.js";
import { richOf } from "./sweeps.js";

/** The row of each step, by its ID, without routing anything */
function rowsById(parsed) {
  const { lanes, nodes, edges } = parsed;
  const stages = phaseStages(parsed);
  const back = findBackEdges(nodes, edges, stages);
  const forward = edges.filter((_, i) => !back.has(i));
  const m = resolveMetrics({});
  const packs = findPackGroups(nodes, edges, back, stepShapes(nodes, m), m);
  const laneIndex = new Map(lanes.map((l, i) => [l.alias, i]));
  const { ranks } = assignRanksAroundBars({
    nodes, adjacency: buildAdjacencyList(forward), predecessors: buildPredecessorList(forward), staircase: false, laneIndex, packs, stages, flows: flowNumbers(nodes, edges),
  });
  return { ranks, packs };
}

/** The row of each step, by its name */
function rows(source) {
  const parsed = parse(source);
  const { ranks } = rowsById(parsed);
  return Object.fromEntries(parsed.nodes.map((n) => [n.label, ranks.get(n.id)]));
}

/** Places where, in one lane and phase, a step of one flow stands between two steps of another */
function woven(source) {
  const parsed = parse(source);
  const flows = flowNumbers(parsed.nodes, parsed.edges);
  const { ranks, packs } = rowsById(parsed);
  const index = new Map(parsed.lanes.map((l, i) => [l.alias, i]));
  const excluded = barExcluded(packs);
  const lanes = new Map();
  for (const n of parsed.nodes) {
    const taken = new Set((n.lanes ?? [n.lane]).map((alias) => index.get(alias)));
    if (n.type === "parallel") {
      // A bar lies over the lanes of its branches (of one side, if only that side has several)
      const out = new Set(parsed.edges.filter((e) => e.from === n.id && !excluded.has(e.to)).map((e) => e.to));
      const nodes = parsed.nodes.filter((o) => out.has(o.id) && !o.lanes && ranks.get(o.id) > ranks.get(n.id));
      if (out.size >= 2) for (const o of nodes) taken.add(index.get(o.lane));
    }
    for (let lane = Math.min(...taken); lane <= Math.max(...taken); lane++) {
      const key = `${n.phase ?? ""}\u0000${lane}`;
      if (!lanes.has(key)) lanes.set(key, new Map());
      const ranges = lanes.get(key);
      const row = ranks.get(n.id);
      const [first, last] = ranges.get(flows.get(n.id)) ?? [row, row];
      ranges.set(flows.get(n.id), [Math.min(first, row), Math.max(last, row)]);
    }
  }
  const found = [];
  for (const [key, ranges] of lanes) {
    const list = [...ranges].sort((a, b) => a[1][0] - b[1][0]);
    for (let i = 1; i < list.length; i++) if (list[i][1][0] <= list[i - 1][1][1]) found.push(`${key.replace("\u0000", " lane ")}: flows ${list[i - 1][0]} and ${list[i][0]}`);
  }
  return found;
}

/** Two random diagrams, each one flow, written one below the other in the same lanes */
function pair(seed) {
  const isLane = (l) => /^L\d = /.test(l);
  const [a, b] = [randomDiagram(1000 + seed), randomDiagram(2000 + seed)].map((s) => s.split("\n").slice(1));
  const lanes = new Map([...a, ...b].filter(isLane).map((l) => [l.slice(0, 2), l]));
  const other = b.filter((l) => !isLane(l)).map((l) => l.replace(/(L\d: (?:\[\[ |\[\(|\[\/|\(\(|\(|<)?)/g, "$1Z "));
  return ["swimlane", ...lanes.values(), ...a.filter((l) => !isLane(l)), ...other].join("\n");
}

describe("flows that share no arrow (DD-133)", () => {
  const TWO = "R = Reception\nR: (Take a call) --> R: Record it --> R: ((Pass it on))\nR: (Greet a visitor) --> R: Hand out a badge --> R: ((Show to the room))";

  it("draws two flows of one lane one below the other, every arrow straight", () => {
    assert.deepStrictEqual(rows(TWO), { "Take a call": 0, "Record it": 1, "Pass it on": 2, "Greet a visitor": 3, "Hand out a badge": 4, "Show to the room": 5 });
    for (const options of [{}, { orientation: "horizontal" }, { mode: "screen" }, { mode: "overview" }]) {
      const result = layout(parse(TWO), options);
      assert.deepStrictEqual(checkLayout(result), []);
      assert.deepStrictEqual(result.edges.map((e) => e.waypoints.length), [0, 0, 0, 0], JSON.stringify(options));
    }
  });

  it("keeps the order written of flows that begin on the same row or in turn, also when the arrows of the flows are written in turn", () => {
    assert.deepStrictEqual(rows("A = One\nA: a1 --> A: a2\nA: b1 --> A: b2\nA: alone\nA: c1 --> A: c2\nA: a2 --> A: a3\nA: b2 --> A: b3"), { a1: 0, a2: 1, a3: 2, b1: 3, b2: 4, b3: 5, alone: 6, c1: 7, c2: 8 });
  });

  // A small flow written first begins below the loose steps of its lane, the main flow after it on the first row
  const FORMS = "A = Desk\nB = Office\nX = Outside\nD = Archive\n";
  const SMALL = "X: form1\nX: form2\nX: form3\nX: lookup --> B: search";
  const MAIN = "A: m1 --> A: m2 --> A: m3 --> B: m4 --> B: m5 --> B: m6";

  it("puts the flow that begins higher above, also when it is written later", () => {
    const main = { m1: 0, m2: 1, m3: 2, m4: 2, m5: 3, m6: 4 };
    assert.deepStrictEqual(rows(`${FORMS}${SMALL}\n${MAIN}`), { form1: 0, form2: 1, form3: 2, lookup: 5, search: 5, ...main });
    for (const options of [{}, { orientation: "horizontal" }, { mode: "screen" }, { mode: "overview" }]) {
      assert.deepStrictEqual(checkLayout(layout(parse(`${FORMS}${SMALL}\n${MAIN}`), options)), [], JSON.stringify(options));
    }
  });

  it("puts the flow written first above when both begin on the same row", () => {
    // Lane B weaves them; the sizes do not count
    const other = "X: s1 --> B: s2 --> X: s3 --> X: s4 --> X: s5 --> B: s6";
    const longer = `${MAIN} --> B: m7`;
    const first = rows(`${FORMS}${other}\n${longer}`);
    assert.deepStrictEqual([first.s1, first.s6, first.m1], [0, 3, 4], JSON.stringify(first));
    const second = rows(`${FORMS}${longer}\n${other}`);
    assert.deepStrictEqual([second.m1, second.m7, second.s1], [0, 5, 6], JSON.stringify(second));
    // The same on a lower row: two loose steps stand above each of them
    const loose = "A: a1\nA: a2\nX: x1\nX: x2";
    const lower = rows(`${FORMS}${loose}\n${other}\n${longer}`);
    assert.deepStrictEqual([lower.s1, lower.s6, lower.m1], [2, 5, 6], JSON.stringify(lower));
  });

  it("puts three woven flows in the order of the rows on which they begin", () => {
    // All three meet in lane B: the last one written begins on the first row, the first one on the fourth, the second on the second
    const found = rows(`${FORMS}${SMALL}\nD: paper\nD: t1 --> D: t2 --> B: t3 --> B: t4\n${MAIN}`);
    assert.deepStrictEqual([found.m1, found.m6, found.t1, found.t4, found.lookup, found.search], [0, 4, 5, 7, 8, 8], JSON.stringify(found));
  });

  it("orders by the row within each phase, whatever the order in the other phases", () => {
    // In P the flow written first begins higher; in Q three loose steps push it below the start of the other
    const source = `${FORMS}phase P\nB: p1 --> B: p2\nB: r1 --> B: r2\nphase Q\nX: form1\nX: form2\nX: form3\nB: p2 --> X: p3 --> B: p4\nB: r2 --> A: r3 --> A: r4 --> A: r5 --> B: r6 --> B: r7`;
    const found = rows(source);
    assert.deepStrictEqual([found.p1, found.p2, found.r1, found.r2], [0, 1, 2, 3]);
    assert.ok(found.r3 === 4 && found.p3 > found.r7, JSON.stringify(found));
    assert.deepStrictEqual(checkLayout(layout(parse(source))), []);
  });

  it("orders by the row when a step across lanes weaves the flows", () => {
    const found = rows(`${FORMS}X: form1\nX: lookup --> D: d1 --> D: d2 --> D: d3 --> X: found\nA: m1 --> A: m2 --> A+B+X: meet --> A: m3`);
    assert.ok(found.m1 === 0 && found.lookup > found.meet, JSON.stringify(found));
  });

  it("leaves flows that share no lane beside each other", () => {
    assert.deepStrictEqual(rows("A = One\nB = Two\nA: a1 --> A: a2 --> A: a3\nB: b1 --> B: b2"), { a1: 0, a2: 1, a3: 2, b1: 0, b2: 1 });
    // The third follows the first, whose lane it shares, and not the second
    assert.deepStrictEqual(rows("A = One\nB = Two\nA: a1 --> A: a2\nB: b1 --> B: b2 --> B: b3 --> B: b4\nA: c1 --> A: c2"), { a1: 0, a2: 1, b1: 0, b2: 1, b3: 2, b4: 3, c1: 2, c2: 3 });
  });

  it("leaves flows that share a lane and are not woven as they were", () => {
    assert.deepStrictEqual(rows("A = One\nB = Two\nA: a1 --> B: a2\nA: b1 --> B: b2"), { a1: 0, a2: 0, b1: 1, b2: 1 });
    assert.deepStrictEqual(rows("A = One\nB = Two\nA: a1 --> B: a2\nB: b1"), { a1: 0, a2: 1, b1: 0 });
  });

  it("orders the flows within each phase, and keeps the phases", () => {
    const source = "A = One\nphase P\nA: a1 --> A: a2\nA: b1 --> A: b2\nphase Q\nA: a2 --> A: a3 --> A: a4\nA: b2 --> A: b3 --> A: b4";
    assert.deepStrictEqual(rows(source), { a1: 0, a2: 1, b1: 2, b2: 3, a3: 4, a4: 5, b3: 6, b4: 7 });
    assert.deepStrictEqual(checkLayout(layout(parse(source))), []);
  });

  it("does not draw a bar or a step across lanes through another flow", () => {
    // The second flow leaves lane B and comes back to it: the first one's bar, or its step, would lie in between
    const lanes = "A = One\nB = Two\nC = Three\nD = Four\n";
    const other = "B: b1 --> D: d1 --> D: d2 --> D: d3 --> B: b2";
    const bar = rows(`${lanes}A: a1 --> A: [= Split =]\nA: Split --> A: a2\nA: Split --> C: a3\n${other}`);
    assert.ok(bar.b1 > bar.a2 && bar.a2 > bar.Split, JSON.stringify(bar));
    const across = rows(`${lanes}A: a1 --> A+B+C: Meet --> A: a2\n${other}`);
    assert.ok(across.b1 > across.a2 && across.a2 > across.Meet, JSON.stringify(across));
  });

  it("weaves no two flows of random diagrams, and the drawings are sound", () => {
    for (let seed = 1; seed <= 300; seed++) {
      assert.deepStrictEqual(woven(pair(seed)), [], `pair ${seed}`);
      assert.deepStrictEqual(woven(richOf(seed)), [], `rich ${seed}`);
    }
    for (let seed = 1; seed <= 8; seed++) {
      for (const options of [{}, { orientation: "horizontal", packedGroups: "side" }]) {
        assert.deepStrictEqual(checkLayout(layout(parse(pair(seed)), options)), [], `pair ${seed}`);
      }
    }
  });

  it("ends soon with hundreds of flows", () => {
    const lines = Array.from({ length: 300 }, (_, i) => `L${i % 6}: a${i} --> L${(i * 7 + 1) % 6}: b${i} --> L${i % 6}: c${i}`);
    const source = [...Array.from({ length: 6 }, (_, i) => `L${i} = Lane ${i}`), ...lines].join("\n");
    const start = process.cpuUsage();
    assert.deepStrictEqual(woven(source), []);
    assert.ok(process.cpuUsage(start).user < 5e6, "over five seconds");
  });

  it("gives the steps of a diagram of one flow the rows they had before the rule", () => {
    const hash = createHash("sha256");
    let count = 0;
    const add = (source) => {
      const parsed = parse(source);
      if ([...flowNumbers(parsed.nodes, parsed.edges).values()].some((f) => f > 0)) return;
      hash.update(JSON.stringify([...rowsById(parsed).ranks].sort(([a], [b]) => (a < b ? -1 : 1))));
      count++;
    };
    for (const name of samples()) add(readFileSync(new URL(`../examples/${name}`, import.meta.url), "utf8"));
    const checked = count;
    for (let seed = 1; seed <= 300; seed++) {
      add(randomDiagram(seed));
      add(richOf(seed));
      add(richDiagram(seed, { spans: true }).source);
    }
    // The rows as the ranking gave them before DD-133 (written with that build). After a change
    // that is meant to move steps, or a new sample, take the numbers of the failure
    assert.deepStrictEqual({ checked, count, rows: hash.digest("hex").slice(0, 16) }, { checked: 41, count: 881, rows: "eafce7fadb714018" });
  });
});

describe("the grid that the steps get their rows in", () => {
  const lane = (at) => ({ lo: at, hi: at });

  it("gives the first row that is free in every lane asked for", () => {
    const grid = new Map();
    takeRow(grid, lane(0), 0);
    takeRow(grid, { lo: 1, hi: 2 }, 1);
    assert.deepStrictEqual([0, 1, 2, 3].map((at) => firstFreeRow(grid, lane(at), 0)), [1, 0, 0, 0]);
    assert.strictEqual(firstFreeRow(grid, { lo: 0, hi: 2 }, 0), 2);
    assert.strictEqual(firstFreeRow(grid, lane(0), 4), 4);
  });

  it("puts groups beside each other in the places they may take, else below, and never beside a step alone", () => {
    const grid = new Map();
    takeRow(grid, lane(0), 0);
    assert.deepStrictEqual(takeBlock(grid, 0, 2, 0, 2), { row: 1, side: 0 });
    assert.deepStrictEqual(takeBlock(grid, 0, 1, 0, 2), { row: 1, side: 1 });
    // Row 2 has a place left at the right, row 1 has none
    assert.deepStrictEqual(takeBlock(grid, 0, 2, 0, 2), { row: 2, side: 1 });
    // Where only the leftmost place will do, row 3 is the first that has it free
    assert.deepStrictEqual(takeBlock(grid, 0, 1, 0, 1), { row: 3, side: 0 });
    assert.strictEqual(firstFreeRow(grid, lane(0), 0), 4);
    assert.deepStrictEqual(takeBlock(grid, 1, 1, 0, 1), { row: 0, side: 0 });
  });
});
