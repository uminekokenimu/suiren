/**
 * Unit tests for layout.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { layout, layoutWithEffort } from "../dist/layout.js";
import { parse } from "../dist/parser.js";
import { getTextEm } from "../dist/utils.js";
import { checkLayout, titleProblems } from "./invariants.js";

describe("layout", () => {
  describe("lane positioning", () => {
    it("positions lanes sequentially", () => {
      const result = layout({
        lanes: [
          { alias: "A", displayName: "Lane A" },
          { alias: "B", displayName: "Lane B" },
        ],
        nodes: [],
        edges: [],
      });

      assert.strictEqual(result.lanes.length, 2);
      assert.strictEqual(result.lanes[0].x, 0);
      assert.ok(result.lanes[1].x > 0);
      assert.strictEqual(result.lanes[1].x, result.lanes[0].width);
    });

    it("calculates lane width based on content", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Short" }],
        nodes: [
          { id: "A:VeryLongNodeName", lane: "A", label: "VeryLongNodeName", type: "normal" },
        ],
        edges: [],
      });

      // Lane should be wide enough for the node
      assert.ok(result.lanes[0].width > 100);
    });
  });

  describe("node positioning", () => {
    it("positions nodes in their lanes", () => {
      const result = layout({
        lanes: [
          { alias: "A", displayName: "Lane A" },
          { alias: "B", displayName: "Lane B" },
        ],
        nodes: [
          { id: "A:Node1", lane: "A", label: "Node1", type: "normal" },
          { id: "B:Node2", lane: "B", label: "Node2", type: "normal" },
        ],
        edges: [{ from: "A:Node1", to: "B:Node2", label: null }],
      });

      const nodeA = result.nodes.find((n) => n.id === "A:Node1");
      const nodeB = result.nodes.find((n) => n.id === "B:Node2");
      const laneA = result.lanes.find((l) => l.alias === "A");
      const laneB = result.lanes.find((l) => l.alias === "B");

      // Node A should be in lane A's bounds
      assert.ok(nodeA.x >= laneA.x);
      assert.ok(nodeA.x <= laneA.x + laneA.width);

      // Node B should be in lane B's bounds
      assert.ok(nodeB.x >= laneB.x);
      assert.ok(nodeB.x <= laneB.x + laneB.width);
    });

    it("assigns ranks based on dependencies", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Lane A" }],
        nodes: [
          { id: "A:Start", lane: "A", label: "Start", type: "normal" },
          { id: "A:Middle", lane: "A", label: "Middle", type: "normal" },
          { id: "A:End", lane: "A", label: "End", type: "normal" },
        ],
        edges: [
          { from: "A:Start", to: "A:Middle", label: null },
          { from: "A:Middle", to: "A:End", label: null },
        ],
      });

      const start = result.nodes.find((n) => n.id === "A:Start");
      const middle = result.nodes.find((n) => n.id === "A:Middle");
      const end = result.nodes.find((n) => n.id === "A:End");

      // Each node should be lower than the previous
      assert.ok(start.y < middle.y);
      assert.ok(middle.y < end.y);
    });
  });

  describe("edge routing", () => {
    it("creates edges with waypoints", () => {
      const result = layout({
        lanes: [
          { alias: "A", displayName: "Lane A" },
          { alias: "B", displayName: "Lane B" },
        ],
        nodes: [
          { id: "A:Node1", lane: "A", label: "Node1", type: "normal" },
          { id: "B:Node2", lane: "B", label: "Node2", type: "normal" },
        ],
        edges: [{ from: "A:Node1", to: "B:Node2", label: null }],
      });

      assert.strictEqual(result.edges.length, 1);
      const edge = result.edges[0];
      assert.ok(edge.from.x !== undefined);
      assert.ok(edge.from.y !== undefined);
      assert.ok(edge.to.x !== undefined);
      assert.ok(edge.to.y !== undefined);
    });

    it("preserves edge labels", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Lane A" }],
        nodes: [
          { id: "A:Node1", lane: "A", label: "Node1", type: "normal" },
          { id: "A:Node2", lane: "A", label: "Node2", type: "normal" },
        ],
        edges: [{ from: "A:Node1", to: "A:Node2", label: "Yes" }],
      });

      assert.strictEqual(result.edges[0].label, "Yes");
    });
  });

  describe("lane-aware collision avoidance (DD-009)", () => {
    it("separates nodes that would land in same lane+rank", () => {
      // Two parallel branches both targeting nodes in lane A at the same computed rank
      const result = layout({
        lanes: [
          { alias: "A", displayName: "Lane A" },
          { alias: "B", displayName: "Lane B" },
          { alias: "C", displayName: "Lane C" },
        ],
        nodes: [
          { id: "A:Start", lane: "A", label: "Start", type: "normal" },
          { id: "B:Branch1", lane: "B", label: "Branch1", type: "normal" },
          { id: "C:Branch2", lane: "C", label: "Branch2", type: "normal" },
          { id: "A:End1", lane: "A", label: "End1", type: "normal" },
          { id: "A:End2", lane: "A", label: "End2", type: "normal" },
        ],
        edges: [
          { from: "A:Start", to: "B:Branch1", label: null },
          { from: "A:Start", to: "C:Branch2", label: null },
          { from: "B:Branch1", to: "A:End1", label: null },
          { from: "C:Branch2", to: "A:End2", label: null },
        ],
      });

      const end1 = result.nodes.find((n) => n.id === "A:End1");
      const end2 = result.nodes.find((n) => n.id === "A:End2");

      // Both nodes are in lane A but should have different y positions
      assert.strictEqual(end1.x, end2.x); // Same lane = same x
      assert.notStrictEqual(end1.y, end2.y); // Different ranks = different y
    });
  });

  describe("loops (DD-014)", () => {
    const node = (id) => ({ id: `A:${id}`, lane: "A", label: id, type: "normal" });
    const edge = (from, to) => ({ from: `A:${from}`, to: `A:${to}`, label: null });

    it("lays out a two-node loop", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Lane A" }],
        nodes: [node("Node1"), node("Node2")],
        edges: [edge("Node1", "Node2"), edge("Node2", "Node1")],
      });
      const [n1, n2] = result.nodes;
      assert.ok(n1.y < n2.y, "the first written node stays on top");
      assert.strictEqual(result.edges.length, 2);
    });

    it("keeps the main flow downward and routes the loop back up", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Lane A" }],
        nodes: [node("Start"), node("Check"), node("Fix"), node("Done")],
        edges: [edge("Start", "Check"), edge("Check", "Fix"), edge("Fix", "Check"), edge("Check", "Done")],
      });
      const y = Object.fromEntries(result.nodes.map((n) => [n.label, n.y]));
      assert.ok(y.Start < y.Check && y.Check < y.Fix, "forward edges point down");
      assert.ok(y.Check < y.Done);
      const back = result.edges.find((e) => e.source === "A:Fix" && e.target === "A:Check");
      assert.ok(back.to.y < back.from.y, "the loop edge points up");
    });

    it("lays out a graph where every node is on a cycle", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Lane A" }],
        nodes: [node("N1"), node("N2"), node("N3")],
        edges: [edge("N1", "N2"), edge("N2", "N3"), edge("N3", "N1")],
      });
      assert.deepStrictEqual(
        result.nodes.map((n) => n.label),
        ["N1", "N2", "N3"]
      );
      assert.ok(result.nodes[0].y < result.nodes[1].y && result.nodes[1].y < result.nodes[2].y);
    });

    it("draws a self-loop as a visible loop", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Lane A" }],
        nodes: [node("Retry")],
        edges: [edge("Retry", "Retry")],
      });
      const e = result.edges[0];
      assert.ok(e.waypoints.length >= 2);
      assert.ok(e.from.x !== e.to.x && e.from.y !== e.to.y, "leaves and enters on different sides");
    });
  });

  describe("dimensions", () => {
    it("calculates total width from lanes", () => {
      const result = layout({
        lanes: [
          { alias: "A", displayName: "Lane A" },
          { alias: "B", displayName: "Lane B" },
        ],
        nodes: [],
        edges: [],
      });

      const totalLaneWidth = result.lanes.reduce((sum, l) => sum + l.width, 0);
      assert.strictEqual(result.width, totalLaneWidth);
    });

    it("calculates height based on ranks", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Lane A" }],
        nodes: [
          { id: "A:N1", lane: "A", label: "N1", type: "normal" },
          { id: "A:N2", lane: "A", label: "N2", type: "normal" },
          { id: "A:N3", lane: "A", label: "N3", type: "normal" },
        ],
        edges: [
          { from: "A:N1", to: "A:N2", label: null },
          { from: "A:N2", to: "A:N3", label: null },
        ],
      });

      // Height should accommodate 3 ranks plus header
      assert.ok(result.height > 200);
    });
  });
  describe("same-row handoffs (DD-017)", () => {
    const lanes = [
      { alias: "A", displayName: "Lane A" },
      { alias: "B", displayName: "Lane B" },
    ];
    const nodes = [
      { id: "A:Order", lane: "A", label: "Order", type: "normal" },
      { id: "B:Receive", lane: "B", label: "Receive", type: "normal" },
      { id: "B:Check", lane: "B", label: "Check", type: "normal" },
    ];
    const edges = [
      { from: "A:Order", to: "B:Receive", label: null },
      { from: "B:Receive", to: "B:Check", label: null },
    ];

    it("keeps a handoff to another lane on the same row as a straight arrow", () => {
      const result = layout({ lanes, nodes, edges });
      const [order, receive, check] = result.nodes;
      assert.strictEqual(order.y, receive.y);
      assert.ok(check.y > receive.y, "a step in the same lane goes down");
      const handoff = result.edges[0];
      assert.strictEqual(handoff.waypoints.length, 0);
      assert.strictEqual(handoff.from.y, handoff.to.y);
    });

    it("moves down when the target cell is taken", () => {
      const result = layout({
        lanes,
        nodes: [
          { id: "A:Start", lane: "A", label: "Start", type: "normal" },
          { id: "B:Work", lane: "B", label: "Work", type: "normal" },
          { id: "A:Done", lane: "A", label: "Done", type: "normal" },
        ],
        edges: [
          { from: "A:Start", to: "B:Work", label: null },
          { from: "B:Work", to: "A:Done", label: null },
        ],
      });
      const y = Object.fromEntries(result.nodes.map((n) => [n.label, n.y]));
      assert.strictEqual(y.Start, y.Work);
      assert.ok(y.Done > y.Start);
    });

    it("puts every step one row lower with staircase: true", () => {
      const result = layout({ lanes, nodes, edges }, { staircase: true });
      const [order, receive, check] = result.nodes;
      assert.ok(order.y < receive.y && receive.y < check.y);
    });
  });

  describe("loop selection", () => {
    it("marks loop edges", () => {
      const result = layout({
        lanes: [{ alias: "A", displayName: "Lane A" }],
        nodes: ["Start", "Check", "Fix"].map((l) => ({ id: `A:${l}`, lane: "A", label: l, type: "normal" })),
        edges: [
          { from: "A:Start", to: "A:Check", label: null },
          { from: "A:Check", to: "A:Fix", label: null },
          { from: "A:Fix", to: "A:Check", label: null },
        ],
      });
      assert.deepStrictEqual(
        result.edges.map((e) => e.loop),
        [false, false, true]
      );
    });

    it("prefers the smallest set of return edges", () => {
      // Resolved? is reached early through a shortcut, but the real loop is Reopen --> Investigate
      const result = layout(
        parse(`
          U = User
          S = Support
          U: Report --> S: <Known?>
          S: <Known?> --Yes--> S: Workaround --> U: <Resolved?>
          S: <Known?> --No--> S: Investigate --> S: Fix --> U: <Resolved?>
          U: <Resolved?> --No--> U: Reopen --> S: Investigate
          U: <Resolved?> --Yes--> U: Close
        `)
      );
      assert.deepStrictEqual(
        result.edges.filter((e) => e.loop).map((e) => `${e.source} -> ${e.target}`),
        ["U:Reopen -> S:Investigate"]
      );
    });
  });
  describe("fork and join bars (DD-020)", () => {
    const source = `
      A = Lane A
      B = Lane B
      C = Lane C
      A: (Start) --> A: [= Fork =]
      A: [= Fork =] --> A: Task A
      A: [= Fork =] --> B: Task B
      A: [= Fork =] --> C: Task C
      A: Task A --> A: [= Join =]
      B: Task B --> A: [= Join =]
      C: Task C --> A: [= Join =]
      A: [= Join =] --> A: ((End))
    `;
    const result = layout(parse(source));
    const node = (label) => result.nodes.find((n) => n.label === label);

    it("puts branches one row below the fork and the join one row below them", () => {
      for (const task of ["Task A", "Task B", "Task C"]) {
        assert.ok(node(task).y > node("Fork").y);
        assert.ok(node(task).y < node("Join").y);
      }
    });

    it("stretches the bars across the lanes of their branches", () => {
      for (const bar of ["Fork", "Join"]) {
        const b = node(bar);
        assert.ok(b.x - b.width / 2 < node("Task A").x);
        assert.ok(b.x + b.width / 2 > node("Task C").x);
      }
    });

    it("drops each branch straight down from the fork", () => {
      for (const task of ["Task A", "Task B", "Task C"]) {
        const e = result.edges.find((x) => x.source === "A:Fork" && x.target.endsWith(task));
        assert.strictEqual(e.waypoints.length, 0, `${task} has bends`);
        assert.strictEqual(e.from.x, e.to.x);
      }
    });

    it("sizes start and end nodes as pills", () => {
      assert.strictEqual(node("Start").height, 40);
      assert.ok(node("Start").width >= 100);
    });
  });
});

describe("text metrics (DD-029)", () => {
  const widthOf = (source, options, id) => layout(parse(source), options).nodes.find((n) => n.id === id).width;

  it("sizes boxes by the real shape of the text", () => {
    const wide = widthOf("A = L\nA: WWWWWWWWWWWWWWWW", { wrapWidth: 0 }, "A:WWWWWWWWWWWWWWWW");
    const narrow = widthOf("A = L\nA: iiiiiiiiiiiiiiii", {}, "A:iiiiiiiiiiiiiiii");
    assert.ok(wide > 16 * 14 * 0.94, `wide ${wide}`);
    assert.strictEqual(narrow, 100); // minimum width
  });

  it("measures monospace fonts at 0.6 em per character, chosen by font name", () => {
    const source = "A = L\nA: iiiiiiiiiiiiiiiiiiii";
    const mono = widthOf(source, { fontFamily: "Noto Sans Mono CJK JP, monospace" }, "A:iiiiiiiiiiiiiiiiiiii");
    assert.strictEqual(mono, 20 * 14 * 0.6 + 40);
    assert.strictEqual(widthOf(source, { textMetrics: "monospace" }, "A:iiiiiiiiiiiiiiiiiiii"), mono);
    // 20 x 0.222 em x 1.1 x 14 px = 68.4 px, rounded up to 70, plus padding
    assert.strictEqual(
      widthOf(source, { fontFamily: "monospace", textMetrics: "proportional" }, "A:iiiiiiiiiiiiiiiiiiii"),
      110
    );
  });

  it("measures wide fonts with wide metrics, chosen by the first font name (DD-046)", () => {
    const source = "A = L\nA: iiiiiiiiiiiiiiiiiiii";
    const id = "A:iiiiiiiiiiiiiiiiiiii";
    // 20 x 0.278 em x 1.05 x 14 px = 81.7 px, rounded up to 82, plus padding
    for (const fontFamily of ["Verdana, sans-serif", "'DejaVu Sans', sans-serif", '"Bitstream Vera Sans"', "  geneva, Verdana"]) {
      assert.strictEqual(widthOf(source, { fontFamily }, id), 122, fontFamily);
    }
    assert.strictEqual(widthOf(source, { textMetrics: "wide" }, id), 122);
    // Only the first family counts: the browser draws in it when installed
    assert.strictEqual(widthOf(source, { fontFamily: "Helvetica, Verdana, sans-serif" }, id), 110);
    assert.strictEqual(widthOf(source, { fontFamily: "Verdana", textMetrics: "proportional" }, id), 110);
    // A monospace name wins over a wide one
    assert.strictEqual(widthOf(source, { fontFamily: "DejaVu Sans Mono" }, id), 208);
  });

  it("widens lane titles and edge labels in wide fonts", () => {
    const source = "A = illicit little filing\nB = L\nA: x --still filling it--> B: y";
    const plain = layout(parse(source));
    const wide = layout(parse(source), { fontFamily: "Verdana" });
    assert.ok(wide.lanes[0].width > plain.lanes[0].width, `${wide.lanes[0].width} ${plain.lanes[0].width}`);
    assert.ok(wide.edges[0].labelBox.width > plain.edges[0].labelBox.width);
  });

  it("scales the width of half-width characters by textWidthScale", () => {
    const source = "A = L\nA: iiiiiiiiiiiiiiiiiiii";
    // 68.4 px doubled is 136.8 px, rounded up to 138, plus padding
    assert.strictEqual(widthOf(source, { textWidthScale: 2 }, "A:iiiiiiiiiiiiiiiiiiii"), 178);
    const japanese = "A = L\nA: 日本語の工程です";
    assert.strictEqual(widthOf(japanese, { textWidthScale: 2 }, "A:日本語の工程です"), widthOf(japanese, {}, "A:日本語の工程です"));
  });

  it("rejects unknown text metrics and invalid width scales", () => {
    const parsed = parse("A = L\nA: x");
    assert.throws(() => layout(parsed, { textMetrics: "huge" }), (e) => e instanceof RangeError && /textMetrics/.test(e.message));
    for (const textWidthScale of [0, -1, Number.NaN, "2"]) {
      assert.throws(() => layout(parsed, { textWidthScale }), (e) => e instanceof RangeError && /textWidthScale/.test(e.message), String(textWidthScale));
    }
  });

  it("widens decisions so their text fits between the slanted sides", () => {
    const label = "Was the Warehouse Manager's Approval Received?";
    const result = layout(parse(`A = L\nA: <${label}>`), { wrapWidth: 0 });
    const node = result.nodes[0];
    const textWidth = 46 * 14 * 0.6; // generous lower bound of the drawn width
    // A text box (w x h) fits in the diamond when w / W + h / H <= 1
    assert.ok(textWidth / node.width + 14 / node.height <= 1, `${node.width} x ${node.height}`);
  });

  it("keeps all widths whole even numbers", () => {
    const result = layout(parse("A = Lane é\nB = Ωmega\nA: Mixed 日本 text --ok--> B: <Ωmega check?>"));
    for (const n of result.nodes) assert.strictEqual(n.width % 2, 0, `${n.id} ${n.width}`);
    for (const l of result.lanes) assert.strictEqual(l.width % 2, 0, `${l.alias} ${l.width}`);
  });
});

describe("fork/join bars (DD-030)", () => {
  const blocked = `A = Sales
B = Legal
C = Finance
A: (Order) --> B: Review contract --> B: Sign contract
A: Order --> A: [= Split =]
A: [= Split =] --> A: Prepare shipment
A: [= Split =] --> C: Check credit
A: Prepare shipment --> A: [= Join =]
C: Check credit --> A: [= Join =]
B: Review contract --> A: [= Join =]
A: [= Join =] --> A: ((Ship))`;

  it("moves a bar below a node that would block its span, so it reaches every branch", () => {
    const result = layout(parse(blocked));
    const bar = result.nodes.find((n) => n.id === "A:Split");
    const laneC = result.lanes.find((l) => l.alias === "C");
    assert.ok(bar.x + bar.width / 2 >= laneC.x + laneC.width / 2, "bar reaches lane C");
    for (const node of result.nodes) {
      if (node === bar) continue;
      const sameRow = Math.abs(node.y - bar.y) < 1;
      const inside = node.x > bar.x - bar.width / 2 && node.x < bar.x + bar.width / 2;
      assert.ok(!(sameRow && inside), `${node.id} sits on the bar's row inside its span`);
    }
    // The branch to lane C drops straight down from the bar
    const branch = result.edges.find((e) => e.source === "A:Split" && e.target === "C:Check credit");
    assert.deepStrictEqual(branch.waypoints, []);
    assert.strictEqual(branch.from.x, branch.to.x);
  });

  it("brings every arrow into a join bar separately, never merged", () => {
    const result = layout(parse(blocked));
    const ends = result.edges.filter((e) => e.target === "A:Join").map((e) => e.to.x);
    assert.strictEqual(ends.length, 3);
    assert.strictEqual(new Set(ends).size, 3, `entry points ${ends}`);
  });
});

describe("wrapping (DD-034)", () => {
  const long = "Create Purchase Request for Replacement Parts";

  it("wraps long labels into balanced lines instead of widening the box", () => {
    const result = layout(parse(`A = L\nA: ${long}`));
    const node = result.nodes[0];
    assert.deepStrictEqual(node.lines, ["Create Purchase", "Request for", "Replacement Parts"]);
    assert.ok(node.width <= 12 * 14 + 40, `width ${node.width}`);
    const unwrapped = layout(parse(`A = L\nA: ${long}`), { wrapWidth: 0 }).nodes[0];
    assert.ok(node.width < unwrapped.width - 100);
    assert.strictEqual(unwrapped.lines, undefined);
    // One line height more per extra line
    assert.strictEqual(node.height, unwrapped.height + 2 * result.lineHeight);
  });

  it("makes rows tall enough for the tallest node", () => {
    const result = layout(parse(`A = L\nA: ${long} and More Words to Wrap Again --> A: Next`));
    const [a, b] = result.nodes;
    assert.ok(b.y - b.height / 2 - (a.y + a.height / 2) >= 36, "corridor between rows");
  });

  it("wraps Japanese between characters, keeping punctuation off line starts", () => {
    const result = layout(parse("A = L\nA: 承認者は部長・本部長のいずれかですか、それとも役員ですか。"));
    const lines = result.nodes[0].lines;
    assert.ok(lines.length >= 2);
    for (const line of lines.slice(1)) assert.ok(!/^[、。・）ー]/.test(line), line);
    assert.strictEqual(lines.join(""), "承認者は部長・本部長のいずれかですか、それとも役員ですか。");
  });

  it("wraps decisions narrower and keeps their text inside the diamond", () => {
    const result = layout(parse("A = L\nA: <Was the Warehouse Manager's Approval Received?>"));
    const node = result.nodes[0];
    assert.ok(node.lines.length >= 3, JSON.stringify(node.lines));
    const widest = Math.max(...node.lines.map((l) => l.length)) * 14 * 0.6;
    const textHeight = node.lines.length * result.lineHeight;
    assert.ok(widest / node.width + textHeight / node.height <= 1, `${node.width} x ${node.height}`);
  });

  it("wraps long lane titles and makes the header taller", () => {
    const short = layout(parse("A = Sales\nA: X"));
    const result = layout(parse("A = Regional Scheduling and Customer Records Management Offices\nA: X"));
    assert.ok(result.lanes[0].titleLines.length >= 2);
    assert.strictEqual(result.headerHeight, short.headerHeight + (result.lanes[0].titleLines.length - 1) * result.lineHeight);
  });

  it("follows the wrapWidth option and rejects invalid values", () => {
    const narrow = layout(parse(`A = L\nA: ${long}`), { wrapWidth: 80 }).nodes[0];
    assert.ok(narrow.lines.length >= 3);
    assert.throws(() => layout(parse("A = L\nA: X"), { wrapWidth: -1 }), RangeError);
    assert.throws(() => layout(parse("A = L\nA: X"), { wrapWidth: Infinity }), RangeError);
  });
});

describe("uniform mode and width fitting (DD-035)", () => {
  const source = `A = Customer
B = Scheduling and Contract Management
C = QA
A: (Order) --> B: Check the order against the framework agreement --> B: <Approved?>
B: <Approved?> --yes--> C: Inspect --> A: ((Done))
B: <Approved?> --no--> A: Fix`;

  it("gives every box, lane, and row the same size in uniform mode", () => {
    const result = layout(parse(source), { uniform: true });
    const boxes = result.nodes.filter((n) => n.type === "normal");
    assert.ok(boxes.length >= 3);
    assert.strictEqual(new Set(boxes.map((n) => `${n.width}x${n.height}`)).size, 1);
    assert.strictEqual(new Set(result.lanes.map((l) => l.width)).size, 1);
    const ys = [...new Set(result.nodes.map((n) => n.y))].sort((a, b) => a - b);
    const gaps = new Set(ys.slice(1).map((y, i) => y - ys[i]));
    assert.strictEqual(gaps.size, 1, `row gaps ${[...gaps]}`);
    // Normal mode keeps natural sizes
    const natural = layout(parse(source)).nodes.filter((n) => n.type === "normal");
    assert.ok(new Set(natural.map((n) => n.width)).size > 1);
  });

  it("wraps narrower to fit maxWidth, and keeps the narrowest result when it cannot fit", () => {
    const long = `A = Requester
B = Approver
A: Prepare the purchase requisition with all attachments --> B: Review the requisition and the budget situation --> A: ((Done))`;
    const full = layout(parse(long));
    const width = (r) => r.width - r.offsetX;
    const fitted = layout(parse(long), { maxWidth: width(full) - 60 });
    assert.ok(width(fitted) <= width(full) - 60, `${width(fitted)} > ${width(full) - 60}`);
    const impossible = layout(parse(long), { maxWidth: 50 });
    assert.ok(width(impossible) <= width(fitted));
    assert.strictEqual(layout(parse(long), { maxWidth: 99999 }).width, full.width);
    assert.throws(() => layout(parse(long), { maxWidth: 0 }), RangeError);
  });
});

describe("packed groups side by side (DD-038)", () => {
  // Two kits in one lane: eight parts each, from the same order
  const parts = (kit, from) =>
    Array.from({ length: 8 }, (_, i) => `B: Order --> C: Part ${from + i} --> D: Kit ${kit}`).join("\n");
  const source = `A = Plan\nB = Buy\nC = Receive\nD = Stock\nA: (Plan) --> B: Order\n${parts(1, 1)}\n${parts(2, 11)}`;

  it("puts the groups of one lane on the same rows, left and right", () => {
    const stack = layout(parse(source));
    const side = layout(parse(source), { packedGroups: "side" });
    const rows = (result, kit) => {
      const ids = new Set(parse(source).edges.filter((e) => e.to === `D:Kit ${kit}`).map((e) => e.from));
      return result.nodes.filter((n) => ids.has(n.id));
    };
    const ys = (nodes) => [...new Set(nodes.map((n) => n.y))].sort((a, b) => a - b);
    // Stacked: the second kit starts below the first
    assert.ok(ys(rows(stack, 2))[0] > ys(rows(stack, 1)).at(-1));
    // Side by side: same first row, second kit entirely to the right
    assert.strictEqual(ys(rows(side, 2))[0], ys(rows(side, 1))[0]);
    assert.ok(Math.min(...rows(side, 2).map((n) => n.x - n.width / 2)) > Math.max(...rows(side, 1).map((n) => n.x + n.width / 2)));
    // Stacked groups are widened to keep the lane square (DD-040), so side by
    // side is no taller here
    assert.ok(side.height <= stack.height, `${side.height} <= ${stack.height}`);
    assert.deepStrictEqual(checkLayout(side), []);
  });

  it("changes nothing when a lane has one group", () => {
    const one = `A = Plan\nB = Buy\nC = Receive\nD = Stock\nA: (Plan) --> B: Order\n${parts(1, 1)}`;
    assert.deepStrictEqual(layout(parse(one), { packedGroups: "side" }), layout(parse(one)));
  });

  it("rejects unknown values", () => {
    assert.throws(() => layout(parse(source), { packedGroups: "grid" }), RangeError);
  });
});

describe("line-side kits (DD-042)", () => {
  it("places each kit right above the step that uses it, not as soon as its parts are ready", () => {
    // Five stations in a row; every station's kit gathers four parts that
    // are all ready at once
    const lines = ["P = Purchasing", "R = Receiving", "L = Line"];
    for (let s = 1; s <= 5; s++) {
      for (let k = 1; k <= 4; k++) lines.push(`P: Order --> R: S${s} part ${k} --> L: [= S${s} kit =]`);
      lines.push(`L: [= S${s} kit =] --> L: Station ${s}`);
      if (s > 1) lines.push(`L: Station ${s - 1} --> L: Station ${s}`);
    }
    const result = layout(parse(lines.join("\n")));
    assert.deepStrictEqual(checkLayout(result), []);
    const y = (id) => result.nodes.find((n) => n.id === id).y;
    const rows = [...new Set(result.nodes.map((n) => n.y))].sort((a, b) => a - b);
    for (let s = 1; s <= 5; s++) {
      // The kit is in the row just above its station
      assert.strictEqual(rows.indexOf(y(`L:S${s} kit`)) + 1, rows.indexOf(y(`L:Station ${s}`)), `kit ${s}`);
    }
    // The stations follow each other closely: one kit row between them
    assert.strictEqual(rows.indexOf(y("L:Station 5")) - rows.indexOf(y("L:Station 1")), 8);
  });
});

describe("horizontal lanes (DD-043)", () => {
  const source = "A = Customer\nB = Sales department\nA: (Order) --> B: <In stock?> --yes--> B: Ship --> A: ((Received))\nB: <In stock?> --no--> A: Backorder notice";

  it("ends arrows on the outline of start and end pills, not inside them", () => {
    const across = layout(parse("A = L\nA: (Start) --> A: Work --> A: ((Done))"), { orientation: "horizontal" });
    const byId = new Map(across.nodes.map((n) => [n.id, n]));
    for (const e of across.edges) {
      for (const [id, point] of [[e.source, e.from], [e.target, e.to]]) {
        const n = byId.get(id);
        if (n.type !== "start" && n.type !== "end") continue;
        // The pill's round end is at its left or right edge
        assert.strictEqual(Math.abs(point.x - n.x), n.width / 2, `${id} ${point.x}`);
        assert.strictEqual(point.y, n.y, id);
      }
    }
  });

  it("turns lanes into rows and lets the flow run from left to right", () => {
    const down = layout(parse(source));
    const across = layout(parse(source), { orientation: "horizontal" });
    assert.strictEqual(across.orientation, "horizontal");
    assert.deepStrictEqual(checkLayout(across), []);
    // Lanes are rows below each other, starting at the top
    assert.strictEqual(across.lanes[0].y, 0);
    assert.strictEqual(across.lanes[1].y, across.lanes[0].height);
    const byId = new Map(across.nodes.map((n) => [n.id, n]));
    // Steps keep their drawn size and sit in their lane's row
    for (const n of down.nodes) {
      const m = byId.get(n.id);
      assert.strictEqual(m.width, n.width, n.id);
      assert.strictEqual(m.height, n.height, n.id);
      const lane = across.lanes.find((l) => m.y > l.y && m.y < l.y + l.height);
      assert.ok(lane && n.id.startsWith(`${lane.alias}:`), n.id);
    }
    // The flow runs right: each step is right of the one before it, or in the same column
    assert.ok(byId.get("B:Ship").x > byId.get("B:In stock?").x);
    assert.ok(byId.get("A:Received").x > byId.get("B:Ship").x);
    // Nothing is in the header column
    for (const n of across.nodes) assert.ok(n.x - n.width / 2 >= across.headerHeight, n.id);
  });

  it("takes the orientation from the source and lets the option override it", () => {
    assert.strictEqual(layout(parse(`swimlane horizontal\n${source}`)).orientation, "horizontal");
    assert.strictEqual(layout(parse(`swimlane horizontal\n${source}`), { orientation: "vertical" }).orientation, undefined);
    assert.throws(() => layout(parse(source), { orientation: "diagonal" }), RangeError);
  });

  it("lays out an empty diagram", () => {
    const result = layout(parse("swimlane horizontal\nA = Customer\nB = Sales"));
    assert.strictEqual(result.lanes.length, 2);
    assert.ok(result.width > result.headerHeight);
  });
});

describe("labels on their own line (DD-048)", () => {
  it("puts nearly every label on its line rather than beside it", async () => {
    const { readdirSync, readFileSync } = await import("node:fs");
    const { readability } = await import("../tools/readability.mjs");
    const root = new URL("../examples/", import.meta.url);
    let labels = 0;
    let beside = 0;
    let twins = 0;
    for (const dir of ["business", "service", "horizontal", "technical", "stress"]) {
      for (const f of readdirSync(new URL(dir, root)).filter((f) => f.endsWith(".swim"))) {
        const result = layout(parse(readFileSync(new URL(`${dir}/${f}`, root), "utf8")));
        labels += result.edges.filter((e) => e.labelBox).length;
        const counts = readability(result);
        beside += counts.besideLabels;
        twins += counts.twinLabels;
      }
    }
    // 36 of 163 sat beside their line before DD-048; a few spots on lines are
    // blocked, and a spot beside the line at the decision beats one on the
    // line far from it (DD-062). Where two branches leave one side of a
    // decision next to each other instead of crossing, each label stands on
    // the outer side of its line (DD-074): counted apart. The approval through
    // many ranks (ringi) has six of the rest: returns that join one line right
    // below their decisions
    assert.ok(labels > 150 && beside / labels < 0.12, `${beside} of ${labels} beside their line`);
    assert.ok(twins / labels < 0.07, `${twins} of ${labels} at twin exits`);
  });
});

describe("line kinds (DD-048)", () => {
  it("merges arrows into one step only with arrows of the same kind", () => {
    const flow = (arrow) => `A = Lane A\nB = Lane B\nC = Lane C\nA: Start --> B: Left ${arrow} A: Join\nA: Start --> C: Right ${arrow} A: Join\nA: Start --> A: Middle ${arrow} A: Join`;
    const ends = (r) => new Set(r.edges.filter((e) => e.target === "A:Join").map((e) => `${e.line ?? "solid"}@${e.to.x},${e.to.y}`));
    assert.ok(ends(layout(parse(flow("-->")))).size < 3, "solid arrows merge");
    assert.ok(ends(layout(parse(flow("..>")))).size < 3, "dotted arrows merge with each other");
    // One dotted arrow among solid ones never shares their entry
    const mixed = layout(parse(flow("-->").replace("C: Right --> A: Join", "C: Right ..> A: Join")));
    const into = mixed.edges.filter((e) => e.target === "A:Join");
    const dotted = into.find((e) => e.line === "dotted");
    assert.ok(into.filter((e) => e !== dotted).every((e) => e.to.x !== dotted.to.x || e.to.y !== dotted.to.y));
    assert.deepStrictEqual(checkLayout(mixed), []);
  });

  it("keeps a step with two kinds of arrows out of a grid of parts, where one port serves each side", () => {
    const parts = ["Bolt", "Nut", "Washer", "Spring", "Clip"];
    const source = (extra) => `A = Store\nB = Line\n${parts.map((p) => `A: ${p} --> B: Assemble`).join("\n")}\n${extra}`;
    const rowsOf = (r) => new Set(r.nodes.filter((n) => n.lane === "A").map((n) => n.y)).size;
    // Five equal parts make a grid; the clip that also sends a thick arrow has a row of its own
    const plain = layout(parse(source("")));
    const mixed = layout(parse(source("A: Clip <==> B: Assemble")));
    assert.deepStrictEqual(checkLayout(plain), []);
    assert.deepStrictEqual(checkLayout(mixed), []);
    assert.ok(rowsOf(plain) < 5, "five parts are packed");
    const clip = mixed.nodes.find((n) => n.id === "A:Clip");
    assert.ok(mixed.nodes.every((n) => n === clip || n.lane !== "A" || n.y !== clip.y), "the clip shares no row");
    // Its two arrows leave from different ports
    const [thin, thick] = [undefined, "thick"].map((line) => mixed.edges.find((e) => e.source === "A:Clip" && e.line === line));
    assert.ok(thin.from.x !== thick.from.x || thin.from.y !== thick.from.y);
  });

  it("keeps line kinds and the legend in the layout result", () => {
    const r = layout(parse("A = L\nA: a ==> A: b <..> A: c\nlegend ==> = Material"), { orientation: "horizontal" });
    assert.deepStrictEqual(r.edges.map((e) => [e.line, e.heads]), [["thick", undefined], ["dotted", "both"]]);
    assert.deepStrictEqual(r.legend, [{ line: "thick", heads: "end", text: "Material" }]);
  });
});

describe("attached records (DD-048)", () => {
  const nodeOf = (r, id) => r.nodes.find((n) => n.id === id);

  it("puts a record that one step writes to beside that step, on its row", () => {
    for (const arrow of ["---", "..>"]) {
      const r = layout(parse(`D = Doctor\nL = Lab\nD: (Order) --> L: Test --> D: ((Done))\nL: Test ${arrow} L: [(Lab system)]`));
      const step = nodeOf(r, "L:Test");
      const store = nodeOf(r, "L:Lab system");
      assert.strictEqual(store.y, step.y, arrow);
      assert.ok(store.x > step.x, arrow);
      assert.deepStrictEqual(checkLayout(r), []);
    }
  });

  it("keeps the step on the line of its lane, so the flow through it stays straight (DD-074)", () => {
    const r = layout(parse("S = Sales\nA = Accounting\nS: (Order) --> S: [/Order form/] --> A: Issue invoice --> A: ((Invoiced))\nA: Issue invoice --- A: [(Ledger)]"));
    const [step, store, end] = ["A:Issue invoice", "A:Ledger", "A:Invoiced"].map((id) => nodeOf(r, id));
    const lane = r.lanes.find((l) => l.alias === "A");
    assert.strictEqual(end.x, step.x);
    assert.ok(store.x > step.x);
    for (const [from, to] of [["S:Order form", "A:Issue invoice"], ["A:Issue invoice", "A:Invoiced"], ["A:Issue invoice", "A:Ledger"]]) {
      assert.deepStrictEqual(r.edges.find((e) => e.source === from && e.target === to).waypoints, [], `${from} -> ${to}`);
    }
    // The lane is as wide as its widest step, the gap, and the record, with the padding on both sides;
    // its line is left of its middle by half of what the record adds
    const gap = store.x - store.width / 2 - (step.x + step.width / 2);
    const widest = Math.max(step.width, end.width);
    assert.strictEqual(lane.width, 50 + widest / 2 + step.width / 2 + gap + store.width + 50);
    assert.strictEqual(step.x, lane.x + 50 + widest / 2);
    assert.strictEqual(store.x + store.width / 2, lane.x + lane.width - 50);
    assert.ok(gap >= 50);
    assert.deepStrictEqual(checkLayout(r), []);
  });

  it("puts the record on the other side of a step that hands over to its right (DD-074)", () => {
    const side = (source) => {
      const r = layout(parse(source));
      assert.deepStrictEqual(checkLayout(r), []);
      return { r, left: nodeOf(r, "A:Ledger").x < nodeOf(r, "A:Lock").x };
    };
    // To the right on its row, and nothing on the left: the record stands on the left, and the handoff is straight
    const right = side("A = Accounting\nC = Controller\nA: (Close) --> A: Lock --> C: Report\nA: Lock --- A: [(Ledger)]");
    assert.ok(right.left);
    assert.deepStrictEqual(right.r.edges.find((e) => e.target === "C:Report").waypoints, []);
    assert.strictEqual(nodeOf(right.r, "A:Close").x, nodeOf(right.r, "A:Lock").x);
    // From the left on its row; from both sides; and from a row above only: on the right, as always
    assert.ok(!side("S = Sales\nA = Accounting\nS: Ask --> A: Lock --> A: ((Done))\nA: Lock --- A: [(Ledger)]").left);
    assert.ok(!side("S = Sales\nA = Accounting\nC = Controller\nS: Ask --> A: Lock --> C: Report\nA: Lock --- A: [(Ledger)]").left);
    assert.ok(!side("A = Accounting\nC = Controller\nA: (Close) --> A: Lock --> A: Next --> C: Report\nA: Lock --- A: [(Ledger)]").left);
    // To the right, but to a step on another row: that arrow does not run along the row
    const lower = side("A = Accounting\nC = Controller\nA: (Close) --> A: Lock --> A: Next --> C: Report\nA: Lock --> C: Report\nA: Lock --- A: [(Ledger)]");
    assert.ok(nodeOf(lower.r, "C:Report").y > nodeOf(lower.r, "A:Lock").y);
    assert.ok(!lower.left);
    // An arrow that comes from the right on its row counts like one that goes there
    assert.ok(side("A = Accounting\nC = Controller\nC: (Ask) --> A: Lock --> A: ((Done))\nA: Lock --- A: [(Ledger)]").left);
  });

  it("stands beside its step with horizontal lanes, in uniform mode, and with packed groups side by side (DD-074)", () => {
    const source = "S = Sales\nA = Accounting\nS: (Order) --> A: Issue invoice --> A: ((Invoiced))\nA: Issue invoice --- A: [(Ledger)]";
    const flat = layout(parse(source), { orientation: "horizontal" });
    // Lanes are rows: the record is below its step, and the flow through the step runs straight to the right
    assert.strictEqual(nodeOf(flat, "A:Ledger").x, nodeOf(flat, "A:Issue invoice").x);
    assert.ok(nodeOf(flat, "A:Ledger").y > nodeOf(flat, "A:Issue invoice").y);
    assert.strictEqual(nodeOf(flat, "A:Invoiced").y, nodeOf(flat, "A:Issue invoice").y);
    assert.deepStrictEqual(checkLayout(flat), []);
    for (const options of [{ uniform: true }, { packedGroups: "side" }, { mode: "screen" }, { staircase: true }]) {
      const r = layout(parse(source), options);
      assert.strictEqual(nodeOf(r, "A:Invoiced").x, nodeOf(r, "A:Issue invoice").x, JSON.stringify(options));
      assert.strictEqual(nodeOf(r, "A:Ledger").y, nodeOf(r, "A:Issue invoice").y, JSON.stringify(options));
      assert.deepStrictEqual(checkLayout(r), [], JSON.stringify(options));
    }
  });

  it("gives the label of a handoff its room from a lane whose line is not in its middle (DD-063, DD-074)", () => {
    const label = "a label that is rather long for the gap";
    const record = "A: Check --> A: Lock\nA: Lock --- A: [(General ledger of the company)]";
    // Out of the lane on the side of its records, and into it on the other side, where its steps stand nearer to the edge
    for (const [source, a, b] of [
      [`A = Accounting\nC = Controller\nA: Check --${label}--> C: Report\n${record}`, "A:Check", "C:Report"],
      [`S = Sales\nA = Accounting\nS: Ask --${label}--> A: Check\n${record}`, "S:Ask", "A:Check"],
    ]) {
      const { result: r, effort } = layoutWithEffort(parse(source));
      // at once, not by trying again with more room everywhere
      assert.strictEqual(effort.passes, 1, a);
      const edge = r.edges.find((e) => e.source === a && e.target === b);
      const [from, to] = [nodeOf(r, a), nodeOf(r, b)];
      assert.deepStrictEqual(edge.waypoints, []);
      assert.ok(edge.labelBox.x >= from.x + from.width / 2 && edge.labelBox.x + edge.labelBox.width <= to.x - to.width / 2, `${a}: ${JSON.stringify(edge.labelBox)}`);
      assert.deepStrictEqual(checkLayout(r), []);
    }
    // No more room than the label needs, 30 px beside its own width (DD-063): the lanes are as wide as without the label, but for what it lacks
    const plain = layout(parse(`S = Sales\nA = Accounting\nS: Ask --> A: Check\n${record}`));
    const labeled = layout(parse(`S = Sales\nA = Accounting\nS: Ask --${label}--> A: Check\n${record}`));
    const gap = (r) => nodeOf(r, "A:Check").x - nodeOf(r, "A:Check").width / 2 - (nodeOf(r, "S:Ask").x + nodeOf(r, "S:Ask").width / 2);
    const needed = labeled.edges.find((e) => e.target === "A:Check").labelBox.width;
    assert.ok(gap(plain) < needed && gap(labeled) >= needed && gap(labeled) <= needed + 30, `${gap(plain)} ${gap(labeled)} ${needed}`);
  });

  it("leaves line in sight before and after the label of a straight arrow (DD-063)", () => {
    for (const label of ["yes", "差戻し", "a label that is rather long for the gap", "（担当者の確認が必要）"]) {
      for (const orientation of ["vertical", "horizontal"]) {
        for (const second of ["A: t", "B: t"]) {
          const { result: r, effort } = layoutWithEffort(parse(`A = a\nB = b\nA: r --> A: s --${label}--> ${second}`), { orientation });
          const name = `${label} ${orientation} ${second}`;
          assert.strictEqual(effort.passes, 1, name);
          const { from, to, waypoints, labelBox } = r.edges[1];
          assert.ok(waypoints.length === 0 && (from.x === to.x || from.y === to.y), `${name}: ${JSON.stringify([from, waypoints, to])}`);
          const [axis, size, across, thick] = from.y === to.y ? ["x", "width", "y", "height"] : ["y", "height", "x", "width"];
          const [start, end] = [from[axis], to[axis]].sort((p, q) => p - q);
          assert.ok(labelBox[across] < from[across] && labelBox[across] + labelBox[thick] > from[across], `${name}: beside its line`);
          const [before, after] = [labelBox[axis] - start, end - labelBox[axis] - labelBox[size]];
          // The label is on the line, 10 px of it are bare on both sides, and the head has its own 10
          assert.ok(before >= 10 && after >= 10 && before + after >= 30, `${name}: ${before} ${after}`);
        }
      }
    }
  });

  it("leaves the grids of a lane where they are when a step of the lane has a record (DD-038, DD-074)", () => {
    // Parts side by side in one lane, and a step with a record whose name is long
    const parts = (record) => `A = Assembly\nA: (Start) --> {\n  Part one\n  Part two\n  Part three\n  Part four\n  Part five\n  Part six\n} --> A: [= Kit =] --> A: Build${record}`;
    const withRecord = layout(parse(parts("\nA: Build --- A: [(A record with a name that is long enough to matter)]")), { packedGroups: "side" });
    const without = layout(parse(parts("")), { packedGroups: "side" });
    const xOf = (r, id) => nodeOf(r, id).x - r.lanes[0].x;
    const [step, store] = [nodeOf(withRecord, "A:Build"), nodeOf(withRecord, "A:A record with a name that is long enough to matter")];
    // The lane grows by what the record reaches beyond the grid, on its side only
    const reach = step.width / 2 + (store.x - store.width / 2 - (step.x + step.width / 2)) + store.width;
    const grid = without.lanes[0].width - 100;
    assert.strictEqual(withRecord.lanes[0].width, 50 + grid / 2 + Math.max(grid / 2, reach) + 50);
    assert.strictEqual(xOf(withRecord, "A:Part one"), xOf(without, "A:Part one"));
    assert.deepStrictEqual(checkLayout(withRecord), []);
  });

  it("keeps a plain arrow, a shared record, or a record in another lane in the flow", () => {
    const below = (source) => {
      const r = layout(parse(source));
      return nodeOf(r, "L:Lab system").y > nodeOf(r, "L:Test").y;
    };
    assert.ok(below("L = Lab\nL: Test --> L: [(Lab system)]"));
    assert.ok(below("L = Lab\nL: Test --- L: [(Lab system)]\nL: Other --- L: [(Lab system)]"));
    const r = layout(parse("L = Lab\nS = Store\nL: Test --- S: [(Lab system)]"));
    assert.strictEqual(nodeOf(r, "S:Lab system").y, nodeOf(r, "L:Test").y); // other lanes already share the row
  });
});

describe("branch labels at their decision (DD-062)", () => {
  /** Distance between a label box and the bounding box of a node */
  const distance = (b, n) => {
    const dx = Math.max(0, Math.abs(b.x + b.width / 2 - n.x) - b.width / 2 - n.width / 2);
    const dy = Math.max(0, Math.abs(b.y + b.height / 2 - n.y) - b.height / 2 - n.height / 2);
    return Math.hypot(dx, dy);
  };
  const labelDistance = (result, label) => {
    const edge = result.edges.find((e) => e.label === label);
    return distance(edge.labelBox, result.nodes.find((n) => n.id === edge.source));
  };

  it("slides a label along the first stretch instead of jumping to the next one", () => {
    // "Yes" leaves the right tip by a short stub and runs down beside the
    // other branch; its label used to sit at the arrowhead, 175 px away
    const source = [
      "C = Customer",
      "A = Accounts",
      "C: Pay Invoice --> A: <Paid on Time?>",
      "A: <Paid on Time?> --No--> A: Send Reminder --> C: Contact Customer --> A: Close Order",
      "A: <Paid on Time?> --Yes--> A: Close Order",
    ].join("\n");
    const result = layout(parse(source));
    // Right under the tip, in the empty corner of the diamond's bounding box
    assert.ok(labelDistance(result, "Yes") < 2, `Yes is ${labelDistance(result, "Yes")} px from its decision`);
    assert.ok(labelDistance(result, "No") < 20);
  });

  it("keeps every branch label nearer to its own decision than to another one", () => {
    const source = [
      "M = Manager",
      "H = HR",
      "H: Screen --> M: <Pass?>",
      "M: <Pass?> --ok--> H: Schedule --> M: <Rate>",
      "M: <Pass?> --reject--> H: Decline",
      "M: <Rate> --good--> H: Offer",
      "M: <Rate> --reject--> H: Decline",
    ].join("\n");
    const result = layout(parse(source));
    for (const edge of result.edges.filter((e) => e.labelBox)) {
      const own = distance(edge.labelBox, result.nodes.find((n) => n.id === edge.source));
      const others = result.nodes.filter((n) => n.type === "decision" && n.id !== edge.source).map((n) => distance(edge.labelBox, n));
      assert.ok(own <= Math.min(...others), `${edge.source} --${edge.label}: ${own} px from its own decision, ${Math.min(...others)} from another`);
    }
  });

  it("may use the empty corners of a decision's bounding box, but not the diamond", () => {
    const source = "A = Lane\nA: Start --> A: <A long question to decide?>\nA: <A long question to decide?> --yes--> A: Go\nA: <A long question to decide?> --no--> A: Stop --> A: Go";
    const result = layout(parse(source));
    const decision = result.nodes.find((n) => n.type === "decision");
    for (const edge of result.edges.filter((e) => e.labelBox)) {
      const b = edge.labelBox;
      // The point of the label nearest to the center lies outside the diamond
      const px = Math.min(Math.max(decision.x, b.x), b.x + b.width);
      const py = Math.min(Math.max(decision.y, b.y), b.y + b.height);
      assert.ok(Math.abs(px - decision.x) / (decision.width / 2) + Math.abs(py - decision.y) / (decision.height / 2) >= 1, `${edge.label} lies on the diamond`);
      assert.ok(distance(b, decision) < 20, `${edge.label} is at the decision`);
    }
    const inCorner = result.edges.filter((e) => e.labelBox && distance(e.labelBox, decision) < 2);
    assert.ok(inCorner.length > 0, "a label sits in a corner of the bounding box");
  });

  it("counts only the part of a segment that other arrows run on as shared", () => {
    // The arrow from Claim joins the "ours" branch 100 px from the decision;
    // before that point the line is the branch's own, and its label sits there
    const source = [
      "CS = Service",
      "QA = Quality",
      "PU = Purchasing",
      "QA: Inspect --> QA: <Cause?>",
      "QA: <Cause?> --ours--> CS: Decide",
      "QA: <Cause?> --part--> PU: Claim --> CS: Decide",
    ].join("\n");
    const result = layout(parse(source));
    assert.ok(labelDistance(result, "ours") < 30, `ours is ${labelDistance(result, "ours")} px from its decision`);
  });
});

describe("room for labels on straight arrows (DD-063)", () => {
  const LONG = "A long label on an arrow that keeps going";
  const label = (result) => result.edges.find((e) => e.label === LONG);

  it("opens the gap between two steps of a lane as far as the label between them needs", () => {
    for (const options of [{ orientation: "horizontal" }, { orientation: "horizontal", textWidthScale: 2 }, { rowHeight: 40 }, { fontSize: 24, rowHeight: 40 }]) {
      const result = layout(parse(`L = Lane\nL: Item --${LONG}--> L: Pack --> L: Ship`), options);
      assert.deepStrictEqual(checkLayout(result), [], JSON.stringify(options));
      // On the straight arrow, between the two steps
      const edge = label(result);
      const b = edge.labelBox;
      assert.strictEqual(edge.waypoints.length, 0);
      const between = options.orientation === "horizontal" ? b.x > edge.from.x && b.x + b.width < edge.to.x : b.y > edge.from.y && b.y + b.height < edge.to.y;
      assert.ok(between, `${JSON.stringify(options)}: ${JSON.stringify(b)} between ${JSON.stringify(edge.from)} and ${JSON.stringify(edge.to)}`);
    }
  });

  it("makes room only where the label is: the other gaps keep their size", () => {
    const withLabel = layout(parse(`swimlane horizontal\nL = Lane\nL: Item --${LONG}--> L: Pack --> L: Ship`));
    const without = layout(parse("swimlane horizontal\nL = Lane\nL: Item --> L: Pack --> L: Ship"));
    const gap = (r, a, b) => r.nodes.find((n) => n.id === b).x - r.nodes.find((n) => n.id === a).x;
    assert.ok(gap(withLabel, "L:Item", "L:Pack") > gap(without, "L:Item", "L:Pack") + 100);
    assert.strictEqual(gap(withLabel, "L:Pack", "L:Ship"), gap(without, "L:Pack", "L:Ship"));
  });

  it("widens the two lanes of a handoff as far as its label needs, and no other lane", () => {
    const source = (arrow) => `A = One\nB = Two\nC = Three\nA: Ask ${arrow} B: Answer --> C: File`;
    const withLabel = layout(parse(source(`--${LONG}-->`)));
    const without = layout(parse(source("-->")));
    assert.deepStrictEqual(checkLayout(withLabel), []);
    const width = (r, alias) => r.lanes.find((l) => l.alias === alias).width;
    assert.ok(width(withLabel, "A") > width(without, "A"));
    assert.ok(width(withLabel, "B") > width(without, "B"));
    assert.strictEqual(width(withLabel, "C"), width(without, "C"));
    // On the straight arrow, between the two steps
    const edge = label(withLabel);
    assert.strictEqual(edge.waypoints.length, 0);
    assert.ok(edge.labelBox.x > edge.from.x && edge.labelBox.x + edge.labelBox.width < edge.to.x);
  });

  it("keeps rows the same distance apart where they must be (even rows)", () => {
    const result = layout(parse(`swimlane horizontal\nL = Lane\nL: Item --${LONG}--> L: Pack --> L: Ship --> L: Bill`), { evenRows: true });
    assert.deepStrictEqual(checkLayout(result), []);
    const xs = result.nodes.map((n) => n.x);
    const steps = xs.slice(1).map((x, i) => x - xs[i]);
    assert.ok(steps.every((s) => s === steps[0]), `rows are ${steps.join(", ")} apart`);
  });

  it("moves a label that fits nowhere on or beside its line to the nearest free spot, not over a step", () => {
    const sources = [
      // A bar's loop to itself is a hook a few px long; the label of the arrow below takes the spot beside it
      "A = One\nA: Start --> A: [= Bar =] --part--> A: Next\nA: [= Bar =] --ok--> A: [= Bar =]",
      // The arrow out of the bar bends, and neither stretch is as long as the label
      "swimlane horizontal\nA = One\nA: Start --> A: [= Bar =] --A long label on an arrow--> A: Next\nA: [= Bar =] --> A: [= Bar =]",
    ];
    for (const source of sources) {
      const result = layout(parse(source));
      assert.deepStrictEqual(checkLayout(result), [], source);
      for (const edge of result.edges.filter((e) => e.labelBox)) {
        // Near its own line
        const b = edge.labelBox;
        const points = [edge.from, ...edge.waypoints, edge.to];
        const away = Math.min(...points.slice(1).map((q, i) => {
          const p = points[i];
          const dx = Math.max(0, b.x - Math.max(p.x, q.x), Math.min(p.x, q.x) - (b.x + b.width));
          const dy = Math.max(0, b.y - Math.max(p.y, q.y), Math.min(p.y, q.y) - (b.y + b.height));
          return Math.hypot(dx, dy);
        }));
        assert.ok(away <= 24, `${edge.label}: ${away} px from its line`);
      }
    }
  });

  it("moves a label that would lie across another arrow to a free spot of its own close by", () => {
    // Horizontal lanes: beside the loop, the long label would lie across the arrow to the next lane
    const result = layout(parse("swimlane horizontal\nA = One\nB = Two\nA: Poll --完了するまで繰り返す--> A: Poll\nA: Poll --> B: Done"));
    assert.deepStrictEqual(checkLayout(result), []);
    const b = result.edges.find((e) => e.label).labelBox;
    const distance = (edge) => {
      const points = [edge.from, ...edge.waypoints, edge.to];
      return Math.min(...points.slice(1).map((q, i) => {
        const p = points[i];
        const dx = Math.max(0, b.x - Math.max(p.x, q.x), Math.min(p.x, q.x) - (b.x + b.width));
        const dy = Math.max(0, b.y - Math.max(p.y, q.y), Math.min(p.y, q.y) - (b.y + b.height));
        return Math.hypot(dx, dy);
      }));
    };
    const [loop, handoff] = [result.edges.find((e) => e.label), result.edges.find((e) => !e.label)];
    assert.ok(distance(handoff) > distance(loop), `loop ${distance(loop)} px, the other arrow ${distance(handoff)} px`);
    assert.ok(distance(loop) <= 40);
  });

  it("keeps labels out of the band with the lane names", () => {
    for (const options of [{}, { orientation: "horizontal" }]) {
      const result = layout(parse(`A = One\nB = Two\nB: (Start) --> A: Step\nA: Step <..${LONG}..> A: Step`), options);
      assert.deepStrictEqual(checkLayout(result).filter((p) => /label o/.test(p)), [], JSON.stringify(options));
    }
  });
});

describe("phases (DD-075)", () => {
  const BASE = "A = Sales\nB = Stock\n";
  const nodeOf = (r, id) => r.nodes.find((n) => n.id === id);
  const edgeOf = (r, from, to) => r.edges.find((e) => e.source === from && e.target === to);
  const clean = (source, options = {}) => {
    const result = layout(parse(source), options);
    assert.deepStrictEqual(checkLayout(result), [], `${JSON.stringify(options)}\n${source}`);
    return result;
  };

  it("puts the steps of a phase below all steps of the phases before it", () => {
    // Without phases the handoff stays on its row
    const plain = clean(BASE + "A: x\nA: x --> B: y");
    assert.strictEqual(nodeOf(plain, "B:y").y, nodeOf(plain, "A:x").y);
    assert.ok(!("phases" in plain) && !("phaseHeaderSize" in plain) && plain.offsetX === 0);
    const result = clean(BASE + "phase One\nA: x\nphase Two\nA: x --> B: y");
    // One row further down, and the room for the line between the two phases
    assert.strictEqual(nodeOf(result, "B:y").y - nodeOf(result, "A:x").y, 100 + 24);
    assert.deepStrictEqual(result.phases, [{ name: "One", start: 50, size: 112 }, { name: "Two", start: 162, size: 112 }]);
    assert.deepStrictEqual(result.nodes.map((n) => n.phase), ["One", "Two"]);
  });

  it("holds for a long flow: every step of a later phase stands lower, also where the flow alone would put it higher", () => {
    // Steps written under "Late" that nothing leads to would stand in the first row
    const result = clean(BASE + "phase Early\nA: (go) --> A: a --> A: b --> A: c --> B: d\nphase Late\nB: (other start) --> B: e\nA: late --> B: e\nphase Early\nB: d --> B: f");
    const bottom = Math.max(...result.nodes.filter((n) => n.phase === "Early").map((n) => n.y + n.height / 2));
    for (const n of result.nodes.filter((m) => m.phase === "Late")) assert.ok(n.y - n.height / 2 > bottom, n.id);
    // "f" is written last and belongs to the first phase all the same
    assert.strictEqual(nodeOf(result, "B:f").phase, "Early");
  });

  it("draws an arrow to a step of an earlier phase as a way back, whatever the order of the lines", () => {
    // Read without phases, q comes first and p below it
    const plain = clean(BASE + "A: p\nA: q --> A: p\nA: q --> B: r");
    assert.ok(nodeOf(plain, "A:q").y < nodeOf(plain, "A:p").y && !edgeOf(plain, "A:q", "A:p").loop);
    const result = clean(BASE + "phase One\nA: p\nphase Two\nA: q --> A: p\nA: q --> B: r");
    assert.ok(nodeOf(result, "A:p").y < nodeOf(result, "A:q").y);
    assert.strictEqual(edgeOf(result, "A:q", "A:p").loop, true);
    assert.strictEqual(edgeOf(result, "A:q", "B:r").loop, false);
    // A loop among the steps of later phases is still found as before
    const cycle = clean(BASE + "phase One\nA: p\nphase Two\nA: p --> A: q --> B: r --> A: q");
    assert.deepStrictEqual(cycle.edges.map((e) => e.loop), [false, false, true]);
    // and of two ways to read a loop, the one that leads back to an earlier phase is taken
    const forced = clean(BASE + "phase One\nA: p\nphase Two\nB: r --> A: p --> B: r");
    assert.deepStrictEqual(forced.edges.map((e) => [e.source, e.loop]), [["B:r", true], ["A:p", false]]);
    // also when the step of the later phase is written first: the search for
    // loops starts there, and would take the way forward for the way back
    const first = clean(BASE + "phase One\nphase Two\nB: r\nphase One\nA: p\nB: r --> A: p --> B: r");
    assert.deepStrictEqual(first.edges.map((e) => [e.source, e.loop]), [["B:r", true], ["A:p", false]]);
    assert.ok(nodeOf(first, "A:p").y < nodeOf(first, "B:r").y);
  });

  it("lets the steps that belong to no phase stand first, above a line", () => {
    const result = clean(BASE + "A: (start) --> A: a\nphase One\nA: a --> A: b --> B: c\nphase Two\nB: c --> B: d");
    assert.deepStrictEqual(result.phases.map((p) => [p.name, p.start, p.size]), [["One", 262, 124], ["Two", 386, 112]]);
    assert.ok(nodeOf(result, "A:a").y + 20 < 262 && nodeOf(result, "A:b").y - 20 > 262);
    assert.strictEqual(result.height, 386 + 112);
  });

  it("draws no phase that has no steps", () => {
    const result = clean(BASE + "phase Empty\nphase One\nA: x --> B: y\nphase Also empty");
    assert.deepStrictEqual(result.phases.map((p) => p.name), ["One"]);
    assert.strictEqual(result.phases[0].start, result.headerHeight);
    // Nothing at all without steps
    const none = layout(parse(BASE + "phase One"));
    assert.ok(!("phases" in none) && none.offsetX === 0);
    // nor when every step stands above the only phase line
    const late = clean(BASE + "A: x --> B: y\nphase Late");
    assert.ok(!("phases" in late) && !("phaseHeaderSize" in late) && late.offsetX === 0);
    assert.deepStrictEqual(late, layout(parse(BASE + "A: x --> B: y")));
  });

  it("gives the titles a band of their own beside everything else", () => {
    const result = clean(BASE + "phase One\nA: x\nphase Two\nA: x --> B: y");
    // "One" in bold is 32.02 px wide, 34 as an even number: 12 px on each side of it and the rule
    assert.strictEqual(result.phaseHeaderSize, 34 + 2 * 12 + 4);
    assert.strictEqual(result.offsetX, -62);
    assert.strictEqual(result.lanes[0].x, 0);
    // With horizontal lanes the band is above them, one line high
    const rows = clean(BASE + "phase One\nA: x\nphase Two\nA: x --> B: y", { orientation: "horizontal" });
    assert.strictEqual(rows.phaseHeaderSize, 18 + 2 * 12 + 4);
    assert.deepStrictEqual([rows.offsetX, rows.offsetY], [0, -46]);
    assert.deepStrictEqual(rows.phases.map((p) => p.start), [rows.headerHeight, nodeOf(rows, "B:y").x - nodeOf(rows, "B:y").width / 2 - 37]);
    // and grows with the font
    const large = clean(BASE + "phase One\nA: x\nphase Two\nA: x --> B: y", { fontSize: 28 });
    assert.strictEqual(large.phaseHeaderSize, 66 + 2 * 24 + 4);
  });

  it("makes a band as long as its title needs", () => {
    const long = "A phase with a very long title that wraps into many lines in its narrow column at the left";
    const result = clean(BASE + `phase ${long}\nA: x\nphase Two\nA: x --> A: y`);
    const [first, second] = result.phases;
    assert.strictEqual(first.titleLines.length, 7);
    assert.ok(first.titleLines.every((line) => line.length <= 16), JSON.stringify(first.titleLines));
    // Seven lines and 12 px above and below them; the one row alone would take 112 px
    assert.strictEqual(first.size, 7 * 18 + 24);
    assert.ok(!("titleLines" in second));
    assert.strictEqual(nodeOf(result, "A:y").y, 200 + 12 + 50);
    // A band in the middle is measured from its own beginning
    const middle = clean(BASE + `phase One\nA: w\nphase ${long}\nA: w --> A: x\nphase Three\nA: x --> A: y`);
    assert.deepStrictEqual(middle.phases.map((p) => p.size), [112, 150, 112]);
    // The last band ends with the drawing
    const last = clean(BASE + `phase One\nA: x\nphase ${long}\nA: x --> A: y`);
    assert.strictEqual(last.phases[1].size, 150);
    assert.strictEqual(last.height, last.phases[1].start + 150);
    // With horizontal lanes a title stands above its band, as wide as the band at the most
    const rows = clean(`${BASE}phase A phase with a very long title that does not fit above one step\nA: x\nphase Two\nA: x --> A: y`, { orientation: "horizontal" });
    assert.strictEqual(rows.phases[0].titleLines.length, 3);
    assert.strictEqual(rows.phaseHeaderSize, 3 * 18 + 2 * 12 + 4);
    assert.ok(rows.phases[0].size >= 150 + 24 && rows.phases[0].size > rows.phases[1].size, JSON.stringify(rows.phases));
  });

  it("keeps arrows a track away from the line between two phases", () => {
    // Both arrows cross the line; each bends above or below it
    const result = clean(BASE + "phase One\nA: x\nB: z\nphase Two\nA: x --> B: y\nB: z --> A: w");
    const line = result.phases[1].start;
    const runs = result.edges.flatMap((e) => {
      const points = [e.from, ...e.waypoints, e.to];
      return points.slice(1).flatMap((q, i) => (points[i].y === q.y ? [q.y] : []));
    });
    assert.ok(runs.length >= 3 && runs.every((y) => Math.abs(y - line) >= 12), `${runs} against ${line}`);
    // Dense rows keep the rule: the diagram of the first test, with a merge on each side of the line
    for (const options of [{}, { orientation: "horizontal" }, { rowHeight: 40 }, { mode: "screen" }]) {
      clean(BASE + "phase One\nA: a\nA: b\nB: c\nB: d\nphase Two\nA: a --> B: e\nA: b --> B: e\nB: c --> A: f\nB: d --> A: f\nA: a --> A: f", options);
    }
  });

  it("counts the room between two phases as room for a label", () => {
    const along = (source) => {
      // In one pass: a retry for the label would add room of its own
      const { result: r, effort } = layoutWithEffort(parse(source), { orientation: "horizontal" });
      assert.strictEqual(effort.passes, 1, source);
      assert.deepStrictEqual(checkLayout(r), [], source);
      return nodeOf(r, "A:t").x - nodeOf(r, "A:s").x;
    };
    const plain = along("A = a\nA: s --> A: t");
    const phased = along("A = a\nphase One\nA: s\nphase Two\nA: s --> A: t");
    assert.strictEqual(phased, plain + 24);
    // A label that needs 18 px more than two steps have between them finds them in the 24 px
    assert.strictEqual(along("A = a\nA: s --a tag--> A: t"), plain + 18);
    assert.strictEqual(along("A = a\nphase One\nA: s\nphase Two\nA: s --a tag--> A: t"), phased);
    // and one that needs 68 px gets 44 more
    assert.strictEqual(along("A = a\nphase One\nA: s\nphase Two\nA: s --a longer label--> A: t"), plain + 68);
    // The room below the second of the two steps is not between them
    assert.strictEqual(along("A = a\nphase One\nA: s\nphase Two\nA: s --a longer label--> A: t\nphase Three\nA: t --> A: u"), plain + 68);
  });

  it("fits a width by wrapping the names of the phases narrower too", () => {
    // No step or lane name wraps differently; only the phase's name can
    const parsed = parse("A = a\nphase A phase with a long name for its band\nA: x --> A: y");
    const wide = layout(parsed);
    const fitted = layoutWithEffort(parsed, { maxWidth: 150 });
    assert.ok(fitted.effort.passes > 1, JSON.stringify(fitted.effort));
    assert.ok(fitted.result.phaseHeaderSize < wide.phaseHeaderSize, `${fitted.result.phaseHeaderSize} against ${wide.phaseHeaderSize}`);
    assert.ok(fitted.result.phases[0].titleLines.length > wide.phases[0].titleLines.length);
  });

  it("packs equivalent steps and puts a record beside its step only within one phase", () => {
    const grid = clean("A = a\nphase One\nA: s --> {\n p1\n p2\n p3\n p4\n p5\n p6\n}");
    assert.strictEqual(new Set(grid.nodes.filter((n) => n.id !== "A:s").map((n) => n.x)).size, 2);
    const split = clean("A = a\nphase One\nA: s --> {\n p1\n p2\n p3\n}\nphase Two\nA: s --> {\n p4\n p5\n p6\n}");
    assert.strictEqual(new Set(split.nodes.map((n) => n.x)).size, 1);
    const beside = clean("A = a\nphase One\nA: (go) --> A: s --> A: t\nA: s --- A: [(Ledger)]");
    assert.strictEqual(nodeOf(beside, "A:Ledger").y, nodeOf(beside, "A:s").y);
    const below = clean("A = a\nphase One\nA: (go) --> A: s --> A: t\nphase Two\nA: s --- A: [(Ledger)]");
    assert.strictEqual(nodeOf(below, "A:Ledger").x, nodeOf(below, "A:s").x);
    assert.ok(nodeOf(below, "A:Ledger").y > nodeOf(below, "A:t").y);
  });

  it("gives a grid that waited for its phase its rows once, right below the line", () => {
    // Every member is ready when the step before the list has its row, and each waits for the phase
    const result = clean("A = a\nphase One\nA: s\nphase Two\nA: s --> {\n p1\n p2\n p3\n p4\n}");
    const parts = result.nodes.filter((n) => n.id !== "A:s");
    assert.deepStrictEqual([...new Set(parts.map((n) => n.y))], [result.phases[1].start + 12 + 50, result.phases[1].start + 12 + 150]);
    assert.strictEqual(result.height, result.phases[1].start + 12 + 200);
  });

  it("lets a kit of a later phase than its parts wait once, for its phase and then for its step", () => {
    // The kit is ready after each of its four parts; it is held for its phase once
    const source = "A = a\nB = b\nphase One\nA: p1\nA: p2\nA: p3\nA: p4\nphase Two\n{\n A: p1\n p2\n p3\n p4\n} --> B: [= kit =]\nB: [= kit =] --> B: use\nB: (go) --> B: first --> B: use";
    const result = clean(source);
    assert.deepStrictEqual(result.nodes.filter((n) => /^A:p/.test(n.id)).map((n) => n.phase), ["One", "One", "One", "One"]);
    assert.strictEqual(nodeOf(result, "B:kit").phase, "Two");
    // Right above its step, below the steps before that one (DD-042)
    assert.strictEqual(nodeOf(result, "B:use").y - nodeOf(result, "B:kit").y, 100);
    assert.ok(nodeOf(result, "B:kit").y > nodeOf(result, "B:first").y);
  });

  it("keeps a kit in its phase when its step is in the next one", () => {
    // Without phases the kit waits right above the step it is for (DD-042)
    const source = (one, two) => `A = a\nB = b\n${one}{\n A: p1\n p2\n p3\n p4\n} --> B: [= kit =]\n${two}B: [= kit =] --> B: use\nB: (go) --> B: first --> B: second --> B: use`;
    const plain = clean(source("", ""));
    assert.strictEqual(nodeOf(plain, "B:use").y - nodeOf(plain, "B:kit").y, 100);
    const result = clean(source("phase One\n", "phase Two\n"));
    assert.ok(nodeOf(result, "B:kit").y < result.phases[1].start && nodeOf(result, "B:use").y > result.phases[1].start);
    // In one phase it still waits
    const one = clean(source("phase One\n", ""));
    assert.strictEqual(nodeOf(one, "B:use").y - nodeOf(one, "B:kit").y, 100);
  });

  it("holds under every option that moves rows and lanes", () => {
    const source = BASE + "C = Billing\nA: (Order)\nphase Plan\nA: Order --> A: <Stock?> --no--> B: Buy --> A: <Stock?>\nphase Do\nA: <Stock?> --yes--> B: [= pick =]\nB: [= pick =] --> B: Pick\nB: [= pick =] --> C: Bill\nB: Pick --> C: [= done =]\nC: Bill --> C: [= done =]\nphase Close\nC: [= done =] --> C: ((Closed))\nC: Bill --- C: [(Ledger)]\nC: ((Closed)) --reopen--> A: <Stock?>";
    for (const options of [{}, { orientation: "horizontal" }, { staircase: true }, { uniform: true }, { evenRows: true }, { mode: "screen" }, { mode: "overview" }, { maxWidth: 400 }, { fontSize: 22 }, { laneOrder: "auto" }, { packedGroups: "side" }, { wrapWidth: 60 }, { rowHeight: 40, lanePadding: 1 }]) {
      const result = clean(source, options);
      assert.deepStrictEqual(result.phases.map((p) => p.name), ["Plan", "Do", "Close"], JSON.stringify(options));
    }
  });
});

describe("a first step with a record beside it", () => {
  it("is laid out like any other step with a record", () => {
    // The record got its row together with its step and was then never
    // visited, so the layout ended with an internal error ("could not rank
    // nodes"): no generated diagram had a record at a step that nothing leads to
    for (const [source, record] of [
      ["A = a\nA: s --- A: [(Ledger)]", "A:Ledger"],
      ["A = a\nA: s --> A: t\nA: s --- A: [(Ledger)]", "A:Ledger"],
      ["A = a\nB = b\nA: s ..> A: [/Form/]\nA: s --> B: t", "A:Form"],
    ]) {
      for (const options of [{}, { orientation: "horizontal" }, { packedGroups: "side" }]) {
        const result = layout(parse(source), options);
        assert.deepStrictEqual(checkLayout(result), [], `${JSON.stringify(options)}\n${source}`);
        const [step, beside] = ["A:s", record].map((id) => result.nodes.find((n) => n.id === id));
        const row = options.orientation === "horizontal" ? "x" : "y";
        assert.strictEqual(beside[row], step[row], source);
      }
    }
  });
});

describe("groups of lanes (DD-076)", () => {
  const LANES = "C = Customer\nS = Sales\nW = Warehouse\nT = Carrier\n";
  const FLOW = "C: x --> S: y --> W: z --> T: w";
  const laid = (source, options = {}) => {
    const result = layout(parse(source), options);
    assert.deepStrictEqual(checkLayout(result), [], `${JSON.stringify(options)}\n${source}`);
    return result;
  };

  it("gives the names of the groups a part of the header band, above the names of the lanes", () => {
    const plain = laid(LANES + FLOW);
    assert.ok(!("laneGroups" in plain) && !("laneGroupHeaderSize" in plain) && plain.lanes.every((l) => !("group" in l)));
    const result = laid(`${LANES}group S, W = Our company\n${FLOW}`);
    // 36 px for a name of one line, and the lanes' own 50 below it
    assert.deepStrictEqual([result.laneGroupHeaderSize, result.headerHeight], [36, 86]);
    assert.deepStrictEqual(result.laneGroups, [{ name: "Our company", start: 200, size: 400 }]);
    assert.deepStrictEqual(result.lanes.map((l) => l.group), [undefined, "Our company", "Our company", undefined]);
    // Everything else moves down by as much, and nothing sideways
    assert.strictEqual(result.height, plain.height + 36);
    assert.deepStrictEqual(result.nodes.map((n) => [n.x, n.y - 36]), plain.nodes.map((n) => [n.x, n.y]));
    // It grows with the font, like the lanes' part
    const large = laid(`${LANES}group S, W = Our company\n${FLOW}`, { fontSize: 28 });
    assert.deepStrictEqual([large.laneGroupHeaderSize, large.headerHeight], [72, 172]);
    assert.deepStrictEqual(large.laneGroups, [{ name: "Our company", start: large.lanes[1].x, size: large.lanes[1].width + large.lanes[2].width }]);
    // An empty list of groups is no group at all
    assert.deepStrictEqual(layout({ ...parse(LANES + FLOW), groups: [] }), plain);
  });

  it("wraps a name as wide as the names of its lanes together", () => {
    const name = "A group with quite a long name";
    const one = laid(`${LANES}group S = ${name}\n${FLOW}`);
    assert.deepStrictEqual(one.laneGroups[0].titleLines, ["A group with", "quite a long name"]);
    const two = laid(`${LANES}group S, W = ${name}\n${FLOW}`);
    assert.ok(!("titleLines" in two.laneGroups[0]));
    assert.deepStrictEqual([two.laneGroupHeaderSize, two.lanes.map((l) => l.width)], [36, [200, 200, 200, 200]]);
    // Beside horizontal lanes a name has the width of a lane's name, however many lanes it has
    assert.deepStrictEqual(laid(`${LANES}group S, W = ${name}\n${FLOW}`, { orientation: "horizontal" }).laneGroups[0].titleLines, ["A group with", "quite a long name"]);
  });

  it("makes the lanes of a group as wide as its name needs, and the header as high as its lines", () => {
    const long = laid(`${LANES}group S = A group with a very long name that does not fit over one lane\n${FLOW}`);
    assert.deepStrictEqual(long.laneGroups[0].titleLines, ["A group with a very", "long name that does", "not fit over one lane"]);
    assert.deepStrictEqual([long.laneGroupHeaderSize, long.headerHeight], [36 + 2 * 18, 50 + 36 + 2 * 18]);
    // The widest line and 40 px on each side of it; the other lanes stay as they were
    assert.deepStrictEqual(long.lanes.map((l) => l.width), [200, 234, 200, 200]);
    // A word that cannot wrap widens its lanes, each by its share
    const word = laid(`${LANES}group S, W = Unternehmenskommunikationsabteilungsleitung\n${FLOW}`);
    assert.deepStrictEqual(word.lanes.map((l) => l.width), [200, 222, 222, 200]);
    assert.strictEqual(word.laneGroups[0].size, 444);
    assert.ok(!("titleLines" in word.laneGroups[0]));
  });

  it("puts the names at the left of the lanes' names when lanes are rows", () => {
    const rows = laid(`${LANES}group S, W = Our company\n${FLOW}`, { orientation: "horizontal" });
    const plain = laid(LANES + FLOW, { orientation: "horizontal" });
    // "Our company" in bold, 12 px on each side of it, and the rule
    assert.strictEqual(rows.laneGroupHeaderSize, 102 + 2 * 12 + 4);
    assert.strictEqual(rows.headerHeight, plain.headerHeight + 130);
    assert.deepStrictEqual(rows.laneGroups, [{ name: "Our company", start: rows.lanes[1].y, size: rows.lanes[1].height + rows.lanes[2].height }]);
    assert.deepStrictEqual(rows.nodes.map((n) => [n.x - 130, n.y]), plain.nodes.map((n) => [n.x, n.y]));
    // The text and the room beside it grow with the font, the rule does not
    assert.strictEqual(laid(`${LANES}group S, W = Our company\n${FLOW}`, { orientation: "horizontal", fontSize: 28 }).laneGroupHeaderSize, 204 + 2 * 24 + 4);
    // A name of many lines makes its rows as high as the lines are
    const tall = laid(`${LANES}group S = A group with a very long name that wraps into several lines beside its lane\n${FLOW}`, { orientation: "horizontal", wrapWidth: 40 });
    const lines = tall.laneGroups[0].titleLines.length;
    assert.ok(lines >= 10);
    assert.strictEqual(tall.lanes[1].height, lines * 18 + 80);
    assert.strictEqual(tall.lanes[0].height, plain.lanes[0].height);
  });

  it("draws the groups of a diagram without steps", () => {
    const result = laid(`${LANES}group S, W = Our company`);
    assert.deepStrictEqual([result.laneGroups, result.laneGroupHeaderSize, result.headerHeight], [[{ name: "Our company", start: 200, size: 400 }], 36, 86]);
  });

  it("lists the groups in the order of the lanes, whatever the order of the lines", () => {
    const result = laid(`${LANES}group T = Outside\ngroup W, S = Our company\ngroup C = Buyers\n${FLOW}`);
    assert.deepStrictEqual(result.laneGroups.map((g) => [g.name, g.start, g.size]), [["Buyers", 0, 200], ["Our company", 200, 400], ["Outside", 600, 200]]);
  });

  it("fits a width by wrapping the names of groups narrower, like those of lanes", () => {
    const parsed = parse(`${LANES}group S = A group with a very long name that does not fit over one lane\n${FLOW}`);
    const wide = layout(parsed);
    assert.deepStrictEqual([wide.laneGroups[0].titleLines.length, wide.lanes[1].width], [3, 234]);
    const fitted = layoutWithEffort(parsed, { maxWidth: 600 });
    assert.ok(fitted.effort.passes > 1);
    assert.deepStrictEqual([fitted.result.laneGroups[0].titleLines.length, fitted.result.lanes[1].width], [5, 184]);
    assert.deepStrictEqual([fitted.result.laneGroupHeaderSize, fitted.result.headerHeight], [36 + 4 * 18, 50 + 36 + 4 * 18]);
  });

  it("holds under every option that moves lanes and rows", () => {
    const source = `${LANES}group S, W = Our company\ngroup T = Outside\nphase One\nC: (Order) --> S: <ok?> --yes--> W: Pick --> T: Deliver\nphase Two\nS: <ok?> --no--> C: Ask\nT: Deliver --> C: ((Received))\nW: Pick --- W: [(Stock)]`;
    for (const options of [{}, { orientation: "horizontal" }, { staircase: true }, { uniform: true }, { mode: "screen" }, { mode: "overview" }, { maxWidth: 400 }, { fontSize: 22 }, { laneOrder: "auto" }, { orientation: "horizontal", laneOrder: "auto" }, { wrapWidth: 60 }, { rowHeight: 40, lanePadding: 1 }]) {
      const result = laid(source, options);
      assert.deepStrictEqual(result.laneGroups.map((g) => g.name).sort(), ["Our company", "Outside"], JSON.stringify(options));
    }
  });
});

describe("notes, numbers, and emphasis on steps (DD-078 to DD-080)", () => {
  const LANES = "S = Sales\nW = Warehouse\n";
  const node = (result, label) => result.nodes.find((n) => n.label === label);
  const SHAPES = ["A", "<A>", "(A)", "((A))", "[[A]]", "[(A)]", "[/A/]", "[@A@]", "[>A>]"];

  it("makes a step with a note taller by the hairline and the lines of the note, and gives the renderer its lines", () => {
    const plain = layout(parse(`${LANES}S: A --> W: B`));
    const noted = layout(parse(`${LANES}S: A --> W: B\nnote S: A = one\nnote S: A = two`));
    const [a, b] = [node(plain, "A"), node(noted, "A")];
    // Two gaps around the hairline, one between the paragraphs, two lines of 16 px (12 px text)
    assert.strictEqual(b.height - a.height, 3 * 5 + 2 * 16);
    assert.deepStrictEqual(b.notes, ["one", "two"]);
    assert.deepStrictEqual(b.noteLines, [["one"], ["two"]]);
    assert.ok(b.textWidth > 0 && b.textWidth <= b.width - 40);
    assert.ok(!("noteLines" in a) && !("notes" in a) && !("textWidth" in a));
    assert.ok(!("noteLines" in node(noted, "B")));
    checkLayout(noted);
  });

  it("wraps a note about as wide as names, in the size of arrow labels, and widens the step for a long note", () => {
    const long = "Bring the residence card, the moving-out certificate, and a seal; the counter closes at five";
    const result = layout(parse(`${LANES}S: A\nnote S: A = ${long}`));
    const a = node(result, "A");
    assert.ok(a.noteLines[0].length > 1, "the note wraps");
    assert.strictEqual(a.noteLines[0].join(" "), long);
    // A line of a note at 12 px is about as wide as the 168 px of a name's line
    assert.ok(a.textWidth > 130 && a.textWidth <= 168 + 2, `${a.textWidth}`);
    assert.ok(a.width >= a.textWidth + 40);
    // Japanese wraps too
    const ja = layout(parse(`${LANES}S: 転入届\nnote S: 転入届 = 本人確認書類、マイナンバーカード、転出証明書、印鑑をお持ちください`));
    assert.ok(node(ja, "転入届").noteLines[0].length > 1);
    // At a larger font size, the note grows with it
    const big = layout(parse(`${LANES}S: A\nnote S: A = x`), { fontSize: 28 });
    // Gaps of 10 px, a line of 34 px (26 px text)
    assert.strictEqual(node(big, "A").height - layout(parse(`${LANES}S: A`), { fontSize: 28 }).nodes[0].height, 2 * 10 + 34);
  });

  it("fits name and note into every shape, in both orientations and in uniform sizes", () => {
    for (const shape of SHAPES) {
      for (const options of [{}, { orientation: "horizontal" }, { uniform: true }, { fontSize: 20 }]) {
        const source = `${LANES}S: ${shape}\nnote S: ${shape} = Within three business days of the request, by the clerk on duty`;
        const plain = layout(parse(`${LANES}S: ${shape}`), options).nodes[0];
        const result = layout(parse(source), options);
        const a = result.nodes[0];
        // On the page the text runs across in both orientations
        assert.ok(a.height > plain.height, `${shape} ${JSON.stringify(options)}: taller`);
        assert.ok(a.width >= a.textWidth + 20, `${shape} ${JSON.stringify(options)}: wide enough`);
        checkLayout(result);
      }
    }
  });

  it("keeps the corners of a tall pill's text inside its round ends", () => {
    const paragraphs = Array.from({ length: 12 }, (_, k) => `note S: (A) = Paragraph number ${k} of a long note`).join("\n");
    const a = layout(parse(`${LANES}S: (A)\n${paragraphs}`)).nodes[0];
    const r = a.height / 2;
    // The text block: the name's line and the note below it
    const half = (a.height - 40 + 18) / 2;
    const straight = a.width / 2 - r;
    const corner = a.textWidth / 2 + 10 - straight;
    assert.ok(corner <= 0 || Math.hypot(corner, half) <= r + 0.01, `${corner} ${half} ${r}`);
    assert.ok(a.width > a.textWidth + 40 + a.height / 2 - 1 || corner > 0);
  });

  it("numbers the steps of the work in the order written, and nothing else", () => {
    const source = `swimlane numbered\n${LANES}S: (Start) --> W: Pick --> W: <Stock?> --no--> W: [@Wait@] --> W: Pick\nW: <Stock?> --yes--> S: [[Ship]] --> S: [>Notify>] --> S: ((End))\nW: Pick --> W: [=Bar=] --> W: [(Store)] --> W: [/Form/]`;
    const result = layout(parse(source));
    assert.deepStrictEqual(
      result.nodes.map((n) => [n.label, n.number]),
      [["Start", undefined], ["Pick", 1], ["Stock?", 2], ["Wait", 3], ["Ship", 4], ["Notify", 5], ["End", undefined], ["Bar", undefined], ["Store", undefined], ["Form", undefined]]
    );
    // The same in every mode, orientation, and width
    for (const options of [{ mode: "screen" }, { mode: "overview" }, { orientation: "horizontal" }, { maxWidth: 300 }, { laneOrder: "auto" }]) {
      assert.deepStrictEqual(layout(parse(source), options).nodes.map((n) => n.number), result.nodes.map((n) => n.number), JSON.stringify(options));
    }
    // The option overrides the first line in both directions
    assert.ok(layout(parse(source), { numbered: false }).nodes.every((n) => !("number" in n)));
    assert.strictEqual(layout(parse(source.replace("swimlane numbered\n", "")), { numbered: true }).nodes[1].number, 1);
    assert.ok(layout(parse(source.replace("swimlane numbered\n", ""))).nodes.every((n) => !("number" in n)));
    assert.throws(() => layout(parse(source), { numbered: "yes" }), /Option 'numbered' must be true or false/);
  });

  it("makes room for the number before the first line, which never stands alone", () => {
    const plain = layout(parse(`${LANES}S: Receive the order`)).nodes[0];
    const numbered = layout(parse(`${LANES}S: Receive the order`), { numbered: true }).nodes[0];
    assert.ok(numbered.width > plain.width, "wider by the number");
    // A name that fills a line wraps in the width left beside the number
    const name = "Check the customer number";
    const wide = layout(parse(`${LANES}S: ${name}`), { wrapWidth: 200 }).nodes[0];
    const beside = layout(parse(`${LANES}S: ${name}`), { wrapWidth: 200, numbered: true }).nodes[0];
    assert.ok(!("lines" in wide));
    assert.deepStrictEqual(beside.lines, ["Check the", "customer number"]);
    assert.ok(beside.width <= 200 + 40, `${beside.width}`);
    // Decisions too; and a number widens a step as many digits as it has
    const ten = layout(parse(`${LANES}${Array.from({ length: 10 }, (_, k) => `S: Step ${k}`).join("\n")}\nS: <Same?>`), { numbered: true });
    assert.ok(ten.nodes[9].width >= ten.nodes[0].width);
    assert.ok(node(ten, "Same?").width > layout(parse(`${LANES}S: <Same?>`)).nodes[0].width);
  });

  it("measures the number and the space after it in the weight of a marked name", () => {
    const b = { bold: true };
    const name = "Receive order";
    const a = layout(parse(`${LANES}S: ${name}\nmark S: ${name}\nnote S: ${name} = x`), { numbered: true, wrapWidth: 0 }).nodes[0];
    assert.strictEqual(a.textWidth, Math.ceil(((getTextEm(name, b) + getTextEm("1.", b) + getTextEm(" ", b)) * 14) / 2) * 2);
  });

  it("wraps a numbered step apart from a step of the same name without a number", () => {
    const name = "Check the customer number";
    for (const source of [`${LANES}S: ${name}\nW: (${name})`, `${LANES}W: (${name})\nS: ${name}`]) {
      const result = layout(parse(source), { numbered: true, wrapWidth: 200 });
      assert.deepStrictEqual(result.nodes.map((n) => [n.type, n.lines ?? null]).sort(), [["normal", ["Check the", "customer number"]], ["start", null]]);
    }
  });

  it("still wraps a numbered name at a wrap width narrower than the number", () => {
    const lines = (options) => layout(parse(`${LANES}S: ab cd`), { wrapWidth: 10, ...options }).nodes[0].lines;
    assert.ok(lines({}).length >= 2);
    assert.ok(lines({ numbered: true }).length >= lines({}).length);
  });

  it("chooses the lines of a numbered decision with the number in its first line", () => {
    const result = layout(parse(`${LANES}S: <in all limit manager Check time?>`), { numbered: true });
    assert.deepStrictEqual(result.nodes[0].lines, ["in all limit", "manager", "Check time?"]);
  });

  it("tries every wrap that changes a line beside a number when it fits a width", () => {
    const result = layout(parse(`${LANES}S: enough by --> W: customer stock`), { numbered: true, maxWidth: 350 });
    assert.strictEqual(result.width - result.offsetX, 350);
    assert.deepStrictEqual(result.nodes.map((n) => n.lines ?? null), [null, ["customer", "stock"]]);
  });

  it("draws no note on a bar, also when a parse result is made by hand", () => {
    const result = layout({
      lanes: [{ alias: "S", displayName: "S" }],
      nodes: [
        { id: "S:A", lane: "S", label: "A", type: "normal" },
        { id: "S:B", lane: "S", label: "B", type: "parallel", notes: ["x"] },
      ],
      edges: [{ from: "S:A", to: "S:B", label: null }],
    });
    assert.ok(!("noteLines" in result.nodes[1]));
  });

  it("measures the name of a marked step as bold, and its note as regular", () => {
    const name = "Pick and pack all the ordered items";
    const plain = layout(parse(`${LANES}S: ${name}`), { wrapWidth: 0 }).nodes[0];
    const marked = layout(parse(`${LANES}S: ${name}\nmark S: ${name}`), { wrapWidth: 0 }).nodes[0];
    assert.strictEqual(marked.marked, true);
    assert.ok(marked.width > plain.width, `${marked.width} > ${plain.width}`);
    assert.ok(!("marked" in plain));
    // Wrapping measures bold too: the bold name breaks earlier
    const lines = (source, options) => layout(parse(source), options).nodes[0].lines;
    assert.notDeepStrictEqual(lines(`${LANES}S: Seventeen characters wide words here`, { wrapWidth: 150 }), lines(`${LANES}S: Seventeen characters wide words here\nmark S: Seventeen characters wide words here`, { wrapWidth: 150 }));
    // The note of a marked step keeps its regular width
    const note = "a note longer than the name of the step";
    const a = layout(parse(`${LANES}S: X\nnote S: X = ${note}`)).nodes[0];
    const b = layout(parse(`${LANES}S: X\nnote S: X = ${note}\nmark S: X`)).nodes[0];
    assert.strictEqual(a.textWidth, b.textWidth);
  });

  it("keeps the lines of names, notes, and numbers apart in the cache of one layout", () => {
    // The same name as a plain, a marked, and a numbered step in one diagram
    const source = `${LANES}S: Seventeen characters wide words --> W: Seventeen characters wide words\nmark W: Seventeen characters wide words\nnote W: Seventeen characters wide words = Seventeen characters wide words`;
    const result = layout(parse(source), { wrapWidth: 150 });
    const [s, w] = result.nodes;
    assert.notDeepStrictEqual(s.lines, w.lines);
    const numbered = layout(parse(`${LANES}S: Seventeen characters wide words --> W: x`), { wrapWidth: 150, numbered: true });
    assert.notDeepStrictEqual(numbered.nodes[0].lines, s.lines);
  });

  it("fits a width with notes: the notes wrap narrower with the names", () => {
    const long = "Bring the residence card, the moving-out certificate, and a seal; the counter closes at five";
    const source = `${LANES}S: A --> W: B\nnote S: A = ${long}\nnote W: B = ${long}`;
    const wide = layout(parse(source));
    const fitted = layout(parse(source), { maxWidth: 380 });
    assert.ok(fitted.width - fitted.offsetX < wide.width - wide.offsetX);
    assert.ok(fitted.nodes[0].noteLines[0].length > wide.nodes[0].noteLines[0].length);
  });
});

describe("a visible title (DD-081)", () => {
  it("is held to the drawing's width as the layout measured it: with textWidthScale, a monospace or wide font", () => {
    const source = "title A title long enough to wrap over the width of a small drawing, with many words in it\nA = L\nA: X --> A: Y";
    for (const options of [{ textWidthScale: 0.5 }, { textWidthScale: 0.8 }, { textWidthScale: 2 }, { fontFamily: "Courier" }, { fontFamily: "Verdana" }, { textMetrics: "wide" }]) {
      const result = layout(parse(source), options);
      assert.deepStrictEqual(checkLayout(result, options), [], JSON.stringify(options));
    }
    // Measured with a wider scale than the layout's, its lines are too wide: the measure is the one given
    assert.match(titleProblems(layout(parse(source), { textWidthScale: 0.5 }), { textWidthScale: 2 })[0], /wider than the drawing/);
  });

  const SOURCE = "A = Customer\nB = Sales\nA: (Order) --> B: <In stock?> --yes--> B: Ship --> A: ((Received))\nB: <In stock?> --no--> A: Backorder notice\nlegend --> = Control";
  const titled = (title, source = SOURCE) => source.replace(/^(swimlane[^\n]*\n)?/, (head) => `${head}title ${title}\n`);
  /** The layout without what the title adds */
  const rest = ({ title, offsetY, width, ...r }) => r;

  it("adds a band above everything, and moves nothing else", () => {
    for (const source of [SOURCE, `swimlane horizontal\nphase One\n${SOURCE}`, `phase One\n${SOURCE}`, `swimlane screen\n${SOURCE}`, `swimlane overview numbered\n${SOURCE}`]) {
      const plain = layout(parse(source));
      const result = layout(parse(titled("Order handling", source)));
      assert.deepStrictEqual(rest(result), rest(plain), source);
      assert.strictEqual(result.width, plain.width, source);
      assert.strictEqual(result.offsetY, (plain.offsetY ?? 0) - result.title.size, source);
      assert.deepStrictEqual(result.title, { text: "Order handling", lines: ["Order handling"], fontSize: 19, lineHeight: 25, padding: 12, size: 49 });
      assert.deepStrictEqual(checkLayout(result), [], source);
    }
    // Without a title vertical lanes have no top edge above them, as before
    assert.ok(!("offsetY" in layout(parse(SOURCE))));
    assert.ok(!("title" in layout(parse(SOURCE))));
  });

  it("is a third larger than the names of steps, in bold, and scales with the font size", () => {
    const big = layout(parse(titled("Order handling")), { fontSize: 21 });
    assert.deepStrictEqual([big.title.fontSize, big.title.lineHeight, big.title.padding, big.title.size], [28, 36, 18, 72]);
    const small = layout(parse(titled("Order handling")), { fontSize: 9 });
    assert.deepStrictEqual([small.title.fontSize, small.title.padding], [12, 8]);
  });

  it("wraps to the width of the drawing, Japanese between phrases, and keeps every line within it", () => {
    const long = "A title long enough to wrap over the width of this small drawing, with many words in it and more";
    const result = layout(parse(titled(long)));
    const width = result.width - result.offsetX;
    assert.ok(result.title.lines.length >= 2, JSON.stringify(result.title.lines));
    assert.strictEqual(result.title.lines.join(" "), long);
    assert.strictEqual(result.title.size, result.title.lines.length * result.title.lineHeight + 2 * result.title.padding);
    for (const line of result.title.lines) assert.ok(getTextEm(line, { bold: true }) * 19 + 24 <= width, line);
    assert.strictEqual(result.width, layout(parse(SOURCE)).width);
    const ja = layout(parse(titled("転入の手続き（市民が窓口を回る：住民登録、国民健康保険、児童手当、転校）と、そのあとの学校の手続き")));
    assert.ok(ja.title.lines.length >= 2);
    // Between phrases: no line starts with a particle or punctuation
    for (const line of ja.title.lines.slice(1)) assert.doesNotMatch(line, /^[、。）：はがをにへとでもの]/, line);
    // With the measure of the options: a wide font wraps sooner
    const wide = layout(parse(titled(long)), { textMetrics: "wide" });
    assert.ok(wide.title.lines.length >= result.title.lines.length);
  });

  it("widens the drawing to the right for one word wider than it, and not the lanes", () => {
    const word = "Supercalifragilisticexpialidocious-and-a-word-longer-than-this-drawing-is-wide";
    for (const source of [SOURCE, `swimlane horizontal\n${SOURCE}`]) {
      const plain = layout(parse(source));
      const result = layout(parse(titled(word, source)));
      assert.deepStrictEqual(result.title.lines, [word]);
      const needed = Math.ceil((getTextEm(word, { bold: true }) * 19) / 2 - 1e-9) * 2 + 24;
      assert.ok(needed > plain.width - plain.offsetX);
      assert.strictEqual(result.width - result.offsetX, needed);
      assert.strictEqual(result.offsetX, plain.offsetX);
      assert.deepStrictEqual(result.lanes, plain.lanes);
      assert.deepStrictEqual(checkLayout(result), [], source);
    }
  });

  it("wraps to the fitted width, and fitting to a width is as without a title", () => {
    const wide = `${SOURCE}\nA: Order --> B: A step with a very long name that makes the drawing wide when it does not wrap at all`;
    const plain = layout(parse(wide), { maxWidth: 400 });
    const result = layout(parse(titled("A title that wraps when the drawing is fitted to a narrow width", wide)), { maxWidth: 400 });
    assert.deepStrictEqual(rest(result), rest(plain));
    assert.ok(result.title.lines.length >= 2);
    assert.ok(result.width - result.offsetX <= 400);
  });

  it("is laid out for an empty diagram too", () => {
    const result = layout(parse("title Nothing yet\nA = One"));
    assert.strictEqual(result.offsetY, -49);
    assert.deepStrictEqual(result.title.lines, ["Nothing yet"]);
  });
});
