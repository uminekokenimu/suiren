/**
 * Unit tests for laneorder.ts (DD-022).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout, suggestLaneOrder } from "../dist/index.js";

describe("suggestLaneOrder", () => {
  it("keeps an order that is already optimal", () => {
    const p = parse("A = A\nB = B\nC = C\nA: x --> B: y --> C: z");
    assert.deepStrictEqual(suggestLaneOrder(p), ["A", "B", "C"]);
  });

  it("moves lanes with many handoffs next to each other", () => {
    // A talks to C three times, B only once: C belongs next to A
    const p = parse(`
      A = A
      B = B
      C = C
      A: a1 --> C: c1 --> A: a2 --> C: c2
      A: a2 --> B: b1
    `);
    const order = suggestLaneOrder(p);
    assert.strictEqual(Math.abs(order.indexOf("A") - order.indexOf("C")), 1);
    // Optimal: B,A,C has total handoff distance 4 (A-C 3 x 1, A-B 1 x 1)
    assert.deepStrictEqual(order, ["B", "A", "C"]);
  });

  it("puts the lane where the process starts on the left when orders tie", () => {
    const p = parse("B = B\nA = A\nC = C\nA: start --> B: next");
    assert.deepStrictEqual(suggestLaneOrder(p), ["A", "B", "C"]);
  });

  it("returns every lane exactly once", () => {
    const lanes = Array.from({ length: 10 }, (_, i) => `L${i}`);
    const src = [
      ...lanes.map((l) => `${l} = ${l}`),
      ...lanes.slice(1).map((l, i) => `${lanes[(i * 7) % 10]}: n${i} --> ${l}: m${i}`),
    ].join("\n");
    const order = suggestLaneOrder(parse(src));
    assert.deepStrictEqual([...order].sort(), [...lanes].sort());
  });

  it("is used by layout only with laneOrder: auto", () => {
    const src = "A = A\nB = B\nC = C\nA: a1 --> C: c1 --> A: a2 --> C: c2\nA: a2 --> B: b1";
    const plain = layout(parse(src));
    const auto = layout(parse(src), { laneOrder: "auto" });
    assert.deepStrictEqual(plain.lanes.map((l) => l.alias), ["A", "B", "C"]);
    assert.deepStrictEqual(auto.lanes.map((l) => l.alias), suggestLaneOrder(parse(src)));
  });

  it("shortens handoffs in a realistic sample", () => {
    const src = `
      U = User
      SD = Service Desk
      L2 = L2
      DEV = Dev
      OPS = Ops
      U: Report --> SD: Log --> L2: Investigate
      L2: Investigate --> OPS: Fix Config --> U: Verify
      L2: Investigate --> OPS: Restart --> U: Verify
    `;
    const span = (r) =>
      r.edges.reduce((sum, e) => sum + Math.abs(e.from.x - e.to.x), 0);
    assert.ok(span(layout(parse(src), { laneOrder: "auto" })) <= span(layout(parse(src))));
  });
});

describe("the lanes of a group stay together (DD-076)", () => {
  it("suggests the best order among those that keep a group in one piece", () => {
    // A and C hand over to each other, and so do B and D: A, C, B, D is the shortest
    const flows = "A: p --> C: q --> A: r --> C: s\nB: t --> D: u";
    const lanes = "A = a\nB = b\nC = c\nD = d\n";
    assert.deepStrictEqual(suggestLaneOrder(parse(lanes + flows)), ["A", "C", "B", "D"]);
    // With A and B as a group, C cannot stand between them: it stands beside A
    assert.deepStrictEqual(suggestLaneOrder(parse(`${lanes}group A, B = G\n${flows}`)), ["C", "A", "B", "D"]);
    // A group of lanes that would move apart anyway
    assert.deepStrictEqual(suggestLaneOrder(parse(`${lanes}group B, C = G\n${flows}`)), ["A", "C", "B", "D"]);
  });

  it("moves a group past its neighbour in one piece, where there are more lanes than every order can be tried for", () => {
    const names = Array.from({ length: 10 }, (_, i) => `L${i}`);
    const lanes = names.map((n) => `${n} = ${n}`).join("\n");
    const order = (groups, flows) => suggestLaneOrder(parse(`${lanes}\n${groups}${flows}`)).join(" ");
    // L0 hands over to L3, across a group: the group steps aside as a whole, as its lanes would one by one
    const across = "L0: a --> L3: b --> L0: c --> L3: d";
    assert.strictEqual(order("", across), "L1 L2 L0 L3 L4 L5 L6 L7 L8 L9");
    assert.strictEqual(order("group L1, L2 = G\n", across), "L1 L2 L0 L3 L4 L5 L6 L7 L8 L9");
    // Handoffs between the far ends: without groups one lane walks over; with groups each walks in one piece,
    // and inside them the lanes that hand over come to stand side by side
    const far = "L0: a --> L9: b --> L0: c --> L9: d --> L0: e --> L9: f\nL3: g --> L4: h";
    assert.strictEqual(order("", far), "L1 L2 L3 L4 L5 L6 L7 L8 L0 L9");
    assert.strictEqual(order("group L0, L1, L2 = G\ngroup L7, L8, L9 = H\n", far), "L3 L4 L5 L6 L1 L2 L0 L9 L7 L8");
    // Two lanes of one group change places like any two lanes
    assert.strictEqual(order("group L4, L5, L6 = G\n", "L4: a --> L6: b --> L4: c --> L6: d\nL0: x --> L1: y"), "L0 L1 L4 L6 L5 L2 L3 L7 L8 L9");
    // Two groups side by side change places as two pieces
    assert.strictEqual(order("group L0, L1 = G\ngroup L2, L3 = H\n", "L4: a --> L1: b --> L4: c --> L0: d --> L4: e"), "L2 L3 L4 L0 L1 L5 L6 L7 L8 L9");
    // and the layout draws the groups over their lanes in the new order
    const result = layout(parse(`${lanes}\ngroup L0, L1, L2 = G\ngroup L7, L8, L9 = H\n${far}`), { laneOrder: "auto" });
    assert.deepStrictEqual(result.laneGroups.map((g) => [g.name, g.start, g.size]), [["G", 800, 600], ["H", 1400, 600]]);
    assert.deepStrictEqual(result.lanes.map((l) => l.alias).join(" "), "L3 L4 L5 L6 L1 L2 L0 L9 L7 L8");
  });
});

describe("the lanes of a step across lanes stay together (DD-124)", () => {
  // A chain A-D-C-B would be shortest, but the step across A and B needs them side by side
  const SOURCE = `swimlane
A = A
B = B
C = C
D = D
A: Go --> D: d1 --> A: a2 --> D: d2
D: d2 --> C: c1 --> D: d3 --> C: c2
C: c2 --> B: b1 --> C: c3 --> B: b2
B: b2 --> A+B: Together
`;

  it("keeps the covered lanes next to each other, where the order without it would part them", () => {
    assert.deepStrictEqual(suggestLaneOrder(parse(SOURCE.replace("A+B: Together", "A: Together"))), ["A", "D", "C", "B"]);
    const order = suggestLaneOrder(parse(SOURCE));
    assert.strictEqual(Math.abs(order.indexOf("A") - order.indexOf("B")), 1, order.join(" "));
  });

  it("lets lanes written apart stay apart, at a cost for each lane in between (DD-124)", () => {
    // Written A, C, B, D: the step across A and B has C in between; the chain A-D-C-B is shortest
    const apart = SOURCE.replace("B = B\nC = C\n", "C = C\nB = B\n");
    const order = suggestLaneOrder(parse(apart));
    assert.strictEqual(order.length, 4);
    assert.notDeepStrictEqual(order, ["A", "C", "B", "D"]);
    // The step's lanes follow the new order and its parts cover them
    const result = layout(parse(apart), { laneOrder: "auto" });
    const step = result.nodes.find((n) => n.lanes);
    for (const alias of step.lanes) {
      const lane = result.lanes.find((l) => l.alias === alias);
      assert.ok((step.parts ?? [{ x: step.x - step.width / 2, width: step.width }]).some((p) => p.x < lane.x + lane.width / 2 && p.x + p.width > lane.x + lane.width / 2), alias);
    }
  });

  it("gives the step its lanes in the new order, so the box still covers them", () => {
    // Lanes written B, A, ...: the suggestion may turn them round
    const turned = SOURCE.replace("A = A\nB = B\n", "B = B\nA = A\n");
    const result = layout(parse(turned), { laneOrder: "auto" });
    const order = result.lanes.map((l) => l.alias);
    const step = result.nodes.find((n) => n.lanes);
    assert.deepStrictEqual([...step.lanes], [...step.lanes].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    for (const alias of step.lanes) {
      const lane = result.lanes.find((l) => l.alias === alias);
      assert.ok(step.x - step.width / 2 < lane.x + lane.width / 2 && step.x + step.width / 2 > lane.x + lane.width / 2, alias);
    }
  });
});
