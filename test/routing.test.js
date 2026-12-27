/**
 * Geometric invariant tests for edge routing.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout } from "../dist/index.js";
import { readdirSync, readFileSync } from "node:fs";
import { checkLayout, labelOverNode, sharingRule } from "./invariants.js";
import { randomDiagram, richDiagram } from "./generators.js";

const BUSINESS_DIR = new URL("../examples/business/", import.meta.url);
const BUSINESS_SAMPLES = Object.fromEntries(
  readdirSync(BUSINESS_DIR)
    .filter((f) => f.endsWith(".swim"))
    .map((f) => [`business sample ${f}`, readFileSync(new URL(f, BUSINESS_DIR), "utf8")])
);

const ORDER_EXAMPLE = `
swimlane
A = Customer
S = Sales
W = Warehouse
AC = Accounting
A: Submit Order --> S: Receive Order
S: Receive Order --> S: <Check Stock>
S: <Check Stock> --Yes--> W: Pick Items
W: Pick Items --> W: Ship
W: Ship --> A: Receive Package
S: <Check Stock> --No--> A: Backorder Notice
S: Receive Order --> AC: Create Invoice
AC: Create Invoice --> A: Receive Invoice
`;

const JAPANESE_EXAMPLE = `
swimlane
A = お客様
S = 営業部
W = 倉庫
A: 注文送信 --> S: 注文受付
S: 注文受付 --> S: <在庫確認>
S: <在庫確認> --あり--> W: ピッキング
W: ピッキング --> A: 商品受取
S: <在庫確認> --なし--> A: 欠品通知
`;

const SAME_LANE_SKIP = `
S = Sales
S: N1 --> S: N2
S: N2 --> S: N3
S: N1 --> S: N3
`;

const MANY_BACKWARD = `
A = Customer
S = Sales
W = Warehouse
A: Start --> W: Hub
W: Hub --> A: Back1
W: Hub --> A: Back2
W: Hub --> S: Mid
S: Mid --> A: Back3
W: Hub --> A: Back4
`;

const FAN_OUT_AND_IN = `
A = Lane A
B = Lane B
C = Lane C
D = Lane D
A: Start --> B: B1
A: Start --> C: C1
A: Start --> D: D1
B: B1 --> A: Join
C: C1 --> A: Join
D: D1 --> A: Join
A: Join --> D: Done
`;

const SAMPLES = {
  "order example": ORDER_EXAMPLE,
  "Japanese example": JAPANESE_EXAMPLE,
  "same-lane rank skip": SAME_LANE_SKIP,
  "many backward edges": MANY_BACKWARD,
  "fan-out and fan-in": FAN_OUT_AND_IN,
  ...BUSINESS_SAMPLES,
};

/** Returns the polyline of an edge. */
function points(edge) {
  return [edge.from, ...edge.waypoints, edge.to];
}

/** Returns the segments of an edge as [p, q] pairs. */
function segments(edge) {
  const pts = points(edge);
  return pts.slice(1).map((q, i) => [pts[i], q]);
}

/** Returns the bounding box of a node. */
function box(node) {
  return {
    left: node.x - node.width / 2,
    right: node.x + node.width / 2,
    top: node.y - node.height / 2,
    bottom: node.y + node.height / 2,
  };
}

/** True when an axis-aligned segment enters the open interior of a box. */
function segmentEntersBox(p, q, b) {
  const left = Math.min(p.x, q.x);
  const right = Math.max(p.x, q.x);
  const top = Math.min(p.y, q.y);
  const bottom = Math.max(p.y, q.y);
  return left < b.right && right > b.left && top < b.bottom && bottom > b.top;
}

/** True when two axis-aligned segments overlap collinearly with positive length. */
function collinearOverlap([a, b], [c, d]) {
  if (a.y === b.y && c.y === d.y && a.y === c.y) {
    const lo = Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
    const hi = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x));
    return hi - lo > 0.001;
  }
  if (a.x === b.x && c.x === d.x && a.x === c.x) {
    const lo = Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
    const hi = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y));
    return hi - lo > 0.001;
  }
  return false;
}

/** True when two rectangles overlap. */
function rectsOverlap(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

for (const [name, source] of Object.entries(SAMPLES)) {
  describe(`routing invariants: ${name}`, () => {
    const result = layout(parse(source));

    it("uses only horizontal and vertical segments", () => {
      for (const edge of result.edges) {
        for (const [p, q] of segments(edge)) {
          assert.ok(p.x === q.x || p.y === q.y, `diagonal segment in ${edge.source} -> ${edge.target}`);
        }
      }
    });

    it("never routes an edge through a node", () => {
      for (const edge of result.edges) {
        for (const [p, q] of segments(edge)) {
          for (const node of result.nodes) {
            // The stubs start and end on the outline of their own nodes
            if (node.id === edge.source || node.id === edge.target) {
              const b = box(node);
              const inset = { left: b.left + 1, right: b.right - 1, top: b.top + 1, bottom: b.bottom - 1 };
              const isEnd = p === edge.from || q === edge.to;
              if (isEnd && ["decision", "start", "end"].includes(node.type)) continue;
              assert.ok(
                !segmentEntersBox(p, q, inset),
                `${edge.source} -> ${edge.target} enters its own node ${node.id}`
              );
              continue;
            }
            // Arrows may cross other steps' fork/join bars vertically (DD-036)
            if (node.type === "parallel" && p.x === q.x) continue;
            assert.ok(
              !segmentEntersBox(p, q, box(node)),
              `${edge.source} -> ${edge.target} crosses node ${node.id}`
            );
          }
        }
      }
    });

    it("never lets two edges share a line segment, except merges and fan-out bundles", () => {
      const edges = result.edges;
      const share = sharingRule(result);
      for (let i = 0; i < edges.length; i++) {
        for (let j = i + 1; j < edges.length; j++) {
          if (share(edges[i], edges[j])) continue;
          for (const s1 of segments(edges[i])) {
            for (const s2 of segments(edges[j])) {
              assert.ok(
                !collinearOverlap(s1, s2),
                `${edges[i].source} -> ${edges[i].target} overlaps ${edges[j].source} -> ${edges[j].target}`
              );
            }
          }
        }
      }
    });

    it("gives every target node its own end points", () => {
      // Arrows into the same node may share an entry point; arrows into different nodes never do
      const owner = new Map();
      for (const e of result.edges) {
        const key = `${e.to.x},${e.to.y}`;
        assert.ok(!owner.has(key) || owner.get(key) === e.target, `end point ${key} shared by two nodes`);
        owner.set(key, e.target);
      }
    });

    it("keeps everything inside the drawing area", () => {
      for (const edge of result.edges) {
        for (const p of points(edge)) {
          assert.ok(p.x >= result.offsetX && p.x <= result.width, `x=${p.x} outside`);
          assert.ok(p.y >= 0 && p.y <= result.height, `y=${p.y} outside`);
        }
        if (edge.labelBox) {
          const b = edge.labelBox;
          assert.ok(b.x >= result.offsetX && b.x + b.width <= result.width, "label outside horizontally");
          assert.ok(b.y >= 0 && b.y + b.height <= result.height, "label outside vertically");
        }
      }
    });

    it("keeps labels off nodes and off each other", () => {
      const labels = result.edges.filter((e) => e.labelBox).map((e) => e.labelBox);
      for (const label of labels) {
        for (const node of result.nodes) {
          // A decision as the diamond it is drawn as (DD-062)
          assert.ok(!labelOverNode(label, node), `label overlaps node ${node.id}`);
        }
      }
      for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) {
          assert.ok(!rectsOverlap(labels[i], labels[j]), "labels overlap");
        }
      }
    });
  });
}

describe("a decision with more arrows than ports that reach the grid (DD-121)", () => {
  // Seed 20265555 with phases and records, made small: nine arrows at Wait 8, whose
  // slant ports beyond the two nearest its side tips never reach the grid
  const source = (more) => [
    "swimlane Horizontal screen",
    "lane_0 = Lane 0",
    "lane_0: 確認 5 <--はい--> lane_0: [= 𠮷田 =] --> 完了 --> Wait 8",
    "lane_0: <Wait 8> <--> lane_0: x=y",
    "lane_0: <Wait 8> ..> lane_0: 完了",
    "lane_0: <Tést ünïcode 15> ..> lane_0: Wait 8",
    "lane_0: <Wait 8> --> {",
    "  Part 20265555-0",
    "  部品 20265555-1",
    "  Part 20265555-2",
    "  lane_0: Part 20265555-3",
    "}",
    ...(more ? ["lane_0: <Wait 8> ..> lane_0: [/台帳 20265555-1/]"] : []),
  ].join("\n");
  // The ends at Wait 8, as offsets from its center
  const ends = (result) => {
    const w = result.nodes.find((n) => n.id === "lane_0:Wait 8");
    const at = (e, p) => (e === w.id ? [`${Math.round(p.x - w.x)},${Math.round(p.y - w.y)}`] : []);
    return result.edges.flatMap((e) => [...at(e.source, e.from), ...at(e.target, e.to)]);
  };
  for (const options of [{}, { orientation: "horizontal" }, { mode: "overview" }]) {
    it(`takes a slant port of its own for the ninth arrow, not one of another arrow: ${JSON.stringify(options)}`, () => {
      const result = layout(parse(source(true)), options);
      assert.deepStrictEqual(checkLayout(result), []);
      assert.strictEqual(new Set(ends(result)).size, 9);
    });
  }
  it("with eight arrows keeps the ports it had: the tips and the four slant ports next to the side tips", () => {
    // Drawn so before DD-121, in the transposed space of these lanes
    const result = layout(parse(source(false)));
    assert.deepStrictEqual(checkLayout(result), []);
    assert.deepStrictEqual(ends(result).sort(), ["-36,-10", "-36,10", "-60,0", "0,-25", "0,25", "36,-10", "36,10", "60,0"]);
  });
});

describe("a kit's trunk (fresh seeds of 2026-12-10)", () => {
  it("is shared by no loop: a branch below its join keeps its own way in", () => {
    // Five branches into a join bar (a kit), one of them from below it (a loop)
    assert.deepStrictEqual(checkLayout(layout(parse(richDiagram(20262531, { phases: true, records: true }).source))), []);
  });

  it("is shared by no loop in a united diagram either (a damaged copy of seed 193)", () => {
    // A phase puts one branch below the join; its arrow into the join is a loop
    const source = [
      "L2 = Lane 2", "lane_3 = A very long lane title that wraps", "L4 = A very long lane title that wraps", "L5x = X",
      "phase Plan", "L5x: [= Fork 193 =] --> L2: Branch 193-0 --> L5x: [= Join 193 =]",
      "phase Day 1", "L5x: [= Fork 193 =] --> L5x: Branch 193-1 --> L5x: [= Join 193 =]",
      "phase Plan", "L5x: [= Fork 193 =] --> L2: Branch 193-2 --> L5x: [= Join 193 =]",
      "L5x: [= Fork 193 =] --> lane_3: Branch 193-3 --> L5x: [= Join 193 =]",
      "L5x: [= Fork 193 =] --> L2 lane_3: Branch 193-3 --> L5x: [= Join 193 =]",
      "L5x: [= Join 193 =] --> L5x: Wait 6",
    ].join("\n");
    for (const options of [{}, { orientation: "horizontal" }]) assert.deepStrictEqual(checkLayout(layout(parse(source), options)), [], JSON.stringify(options));
  });
});

describe("routing details", () => {
  it("attaches edges to the diamond outline of decision nodes", () => {
    const result = layout(
      parse(`
        S = Sales
        W = Warehouse
        S: <Check Stock> --Yes--> W: Pick
      `)
    );
    const diamond = result.nodes.find((n) => n.type === "decision");
    const { from } = result.edges[0];
    // A point on the diamond outline satisfies |dx|/hw + |dy|/hh = 1
    const ratio =
      Math.abs(from.x - diamond.x) / (diamond.width / 2) +
      Math.abs(from.y - diamond.y) / (diamond.height / 2);
    assert.ok(Math.abs(ratio - 1) < 1e-6, `ratio ${ratio}`);
  });

  it("routes a direct same-lane edge as a single vertical segment", () => {
    const result = layout(
      parse(`
        S = Sales
        S: A --> S: B
      `)
    );
    const edge = result.edges[0];
    assert.strictEqual(edge.waypoints.length, 0);
    assert.strictEqual(edge.from.x, edge.to.x);
    assert.ok(edge.from.y < edge.to.y);
  });

  it("does not need a margin left of the first lane for backward edges", () => {
    const result = layout(parse(MANY_BACKWARD));
    assert.strictEqual(result.offsetX, 0);
  });

  it("places the label of a same-lane edge away from the target node", () => {
    const result = layout(
      parse(`
        S = Sales
        S: <Check> --Yes--> S: Done
      `)
    );
    const done = result.nodes.find((n) => n.id === "S:Done");
    const label = result.edges[0].labelBox;
    assert.ok(label.y + label.height <= done.y - done.height / 2, "label overlaps the target");
  });

  it("is deterministic", () => {
    const a = JSON.stringify(layout(parse(ORDER_EXAMPLE)));
    const b = JSON.stringify(layout(parse(ORDER_EXAMPLE)));
    assert.strictEqual(a, b);
  });
});

describe("merged entries", () => {
  it("lets arrows into the same node share one entry point", () => {
    const result = layout(
      parse(`
        A = Lane A
        B = Lane B
        C = Lane C
        A: Start --> B: Left --> A: Join
        A: Start --> C: Right --> A: Join
        A: Start --> A: Middle --> A: Join
      `)
    );
    const ends = new Set(result.edges.filter((e) => e.target === "A:Join").map((e) => `${e.to.x},${e.to.y}`));
    assert.ok(ends.size < 3, "at least two arrows merge");
  });

  it("does not merge a loop with the main flow", () => {
    const result = layout(
      parse(`
        A = Lane
        A: Start --> A: <Check>
        A: <Check> --No--> A: Fix --> A: <Check>
      `)
    );
    const intoCheck = result.edges.filter((e) => e.target === "A:Check");
    assert.notDeepStrictEqual(intoCheck[0].to, intoCheck[1].to);
  });
});

describe("broadcast trunks (DD-048)", () => {
  it("sends arrows to three other lanes out through one trunk", () => {
    const r = layout(parse("E = Events\nA = Billing\nB = Mail\nC = Stats\nE: Published --> A: Charge\nE: Published --> B: Send mail\nE: Published --> C: Record"));
    const starts = new Set(r.edges.map((e) => `${e.from.x},${e.from.y}`));
    assert.strictEqual(starts.size, 1);
  });

  it("leaves two arrows to other lanes on their own", () => {
    const r = layout(parse("E = Events\nA = Billing\nB = Mail\nE: Published --> A: Charge\nE: Published --> B: Send mail"));
    assert.strictEqual(new Set(r.edges.map((e) => `${e.from.x},${e.from.y}`)).size, 2);
  });
});

describe("findings of the fuzz campaign (DD-057)", () => {
  const route = (edge) => [edge.from, ...edge.waypoints, edge.to];
  const straight = (edge) => edge.waypoints.length === 0 && (edge.from.x === edge.to.x || edge.from.y === edge.to.y);

  it("keeps routing tracks in the gutters next to a lane that owns a fork or join bar", () => {
    // Horizontal lanes with bars reaching across them: the two-way arrow into
    // Approve used to find no path and was drawn as a straight line through steps
    const source = [
      "swimlane horizontal",
      "L0 = Lane 0",
      "L1 = Lane 1",
      "L2 = Customer",
      "L3 = Warehouse",
      "L4 = Sales",
      "L1: Notify <..> L0: Approve",
      "L3: Confirm --> L0: [= Ready =]",
      "L0: Approve --> L4: [= Fork =]",
      "{",
      "  L2: Part 0",
      "  L2: Part 1",
      "  L1: Bolt --> Wash",
      "} --> L0: Approve",
    ].join("\n");
    const result = layout(parse(source));
    assert.deepStrictEqual(checkLayout(result), []);
    const vertical = layout(parse(source), { orientation: "vertical" });
    assert.deepStrictEqual(checkLayout(vertical), []);
  });

  it("gives a decision in horizontal lanes ports on its slanted sides, so many arrows need not share a tip", () => {
    const source = [
      "swimlane horizontal screen",
      "L0 = Lane 0",
      "L2 = Lane 2",
      "L3 = Lane 3",
      "L4 = IT",
      "L5 = Lane 5",
      "L5: Done 9 --> L3: Done",
      "L5: Ship <--> L3: Check <--> L5: Good",
      "L0: Ready --> L3: Check",
      "L3: Done --> L3: Check",
      "L5: Done 9 <==> L3: <Check>",
      "L3: Check --> {",
      "  L4: Part 0",
      "  L2: Part 1",
      "  L4: Part 2",
      "  L0: Part 3",
      "} --> L5: Done 9",
    ].join("\n");
    assert.deepStrictEqual(checkLayout(layout(parse(source))), []);
  });

  it("leaves a decision's side tip to the branch whose target lies that way", () => {
    // "unclear" is shorter and routed first; it must not take the right tip
    // from "yes", which would otherwise loop around the diamond
    const source = [
      "D = Doctor",
      "W = Ward",
      "D: (Start) --> D: [= Tests =]",
      "D: [= Tests =] --> W: Test --> D: [= Results =]",
      "D: [= Results =] --> D: <Admit?>",
      "D: <Admit?> --yes--> W: Admit",
      "D: <Admit?> --no--> D: Plan",
      "D: <Admit?> --unclear--> D: Observe",
    ].join("\n");
    const result = layout(parse(source));
    assert.deepStrictEqual(checkLayout(result), []);
    const yes = result.edges.find((e) => e.label === "yes");
    assert.ok(straight(yes), `yes should run straight to Admit: ${JSON.stringify(route(yes))}`);
    const unclear = result.edges.find((e) => e.label === "unclear");
    const decision = result.nodes.find((n) => n.id === "D:Admit?");
    assert.ok(unclear.from.x < decision.x, "unclear leaves by the left tip");
  });

  it("gives a step in horizontal lanes the spread ports on its long sides, so a hub does not run out", () => {
    const source = [
      "L0 = X",
      "L1 = Lane 1",
      "L2 = Lane 2",
      "L3 = Customer",
      "L1: Ready --> Kit --> L3: Wait",
      "L3: Wait --> L2: [= Split =] --> L0: A very long step name that keeps going on",
      "L0: Done --> L3: Observe --> L1: Check --> L0: Receive",
      "L0: Receive --> L3: Wait",
      "L3: Wait --> L0: Done",
      "L1: <Observe?> <--> L0: Receive",
      "L1: Ready --> {",
      "  Bolt",
      "}",
    ].join("\n");
    const result = layout(parse(source), { orientation: "horizontal", mode: "screen", laneOrder: "auto" });
    assert.deepStrictEqual(checkLayout(result), []);
  });

  it("keeps two bars in the same row apart when their branches' lanes overlap", () => {
    const source = ["B = Two", "A = One", "C = Three", "B: [= Done =] --> A: Q&A", "C: [= Fork =] --> A: Branch --> C: [= Join =]"].join("\n");
    const result = layout(parse(source));
    assert.deepStrictEqual(checkLayout(result), []);
    const bars = result.nodes.filter((n) => n.type === "parallel");
    assert.strictEqual(bars.length, 3);
  });

  it("lets a wrapped step's ports reach past a grid line inside its own clearance", () => {
    // Another step's side ports put a grid line 3 px below this step's bottom;
    // the stub used to end there, inside the step's clearance, and the arrow
    // was drawn straight through other steps
    const source = ["D = Device", "S = Sales", "T = Team", "S: OK --> D: 確認 --> T: OK", "S: 顧客へ通知", "D: Ready --- D: 確認"].join("\n");
    for (const options of [{ lanePadding: 1, wrapWidth: 8 }, { wrapWidth: 8 }, {}]) {
      assert.deepStrictEqual(checkLayout(layout(parse(source), options)), [], JSON.stringify(options));
    }
  });

  it("keeps a bar's ports at large font sizes, past a side-port line inside its clearance", () => {
    // A step of the bar's row in another lane puts a side-port line 3 px beyond the
    // taller bar's ports; the bar used to lose every port and its branches were drawn straight
    const source = ["A = One", "B = Two", "C = Three", "A: (S) --> A: [= F =]", "A: [= F =] --> A: X --> A: [= J =]", "A: [= F =] --> B: Y --> A: [= J =]", "C: Other --> C: Next"].join("\n");
    for (const fontSize of [14, 20, 24]) assert.deepStrictEqual(checkLayout(layout(parse(source), { fontSize })), [], `font size ${fontSize}`);
  });

  it("does not let a merging arrow join the stretch another arrow shares with its fan-out", () => {
    // C fans out to four steps; A's arrow into B may join C's arrow into B,
    // but not where that arrow still runs with C's other branches
    const source = ["L0 = Lane 0", "L1 = Warehouse", "L0: A --> L1: B", "L1: C --> L1: B", "L1: C --> L0: A", "L1: C --> {", "  L1: P0", "  P1", "}"].join("\n");
    for (const options of [{}, { mode: "screen" }, { orientation: "horizontal" }]) {
      assert.deepStrictEqual(checkLayout(layout(parse(source), options)), [], JSON.stringify(options));
    }
  });

  it("does not let a fan-out branch leave its trunk where the trunk's arrow runs with a merge", () => {
    // The mirror case, found with horizontal lanes: the arrow that laid the
    // trunk had joined a merge into its target, and the other branches left
    // the trunk on that merged stretch
    const { source } = richDiagram(149);
    assert.deepStrictEqual(checkLayout(layout(parse(source), { orientation: "horizontal" })), []);
  });

  it("keeps a loop into a bar off the column drop of a plain arrow into it", () => {
    // Both arrive from the same column; the loop is drawn dashed (DD-014)
    // and used to share the plain arrow's last stretch into the bar
    const source = ["L1 = Lane", "L1: OK --> Check --> Test --> Bill", "L1: Bill --> L1: [= Check =]"].join("\n");
    for (const options of [{ textWidthScale: 2, fontSize: 8 }, {}]) {
      assert.deepStrictEqual(checkLayout(layout(parse(source), options)), [], JSON.stringify(options));
    }
  });

  it("draws orthogonal routes at every font size (scaled lengths are whole pixels)", () => {
    const source = [
      "A = One",
      "B = Two",
      "C = Three",
      "A: (Start) --> B: <Decide?> --yes--> C: [[ Sub ]] --> A: [= Fork =]",
      "A: [= Fork =] --> B: Work --> A: [= Join =]",
      "A: [= Fork =] --> C: More --> A: [= Join =]",
      "A: [= Join =] --> B: [(Store)] --- C: ((Done))",
      "B: <Decide?> --no--> C: ((Done))",
    ].join("\n");
    for (const fontSize of [8, 11, 13, 18, 24]) {
      const result = layout(parse(source), { fontSize });
      assert.deepStrictEqual(checkLayout(result), [], `font size ${fontSize}`);
      for (const e of result.edges) {
        for (const p of route(e)) assert.ok(Number.isInteger(p.x * 100) && Number.isInteger(p.y * 100), `coordinates on a 0.01 px grid at ${fontSize}: ${p.x},${p.y}`);
      }
    }
  });
});

describe("findings of the review (DD-058, DD-061)", () => {
  it("keeps an arrow that merges off the trunk the other arrow shares with its fan-out, wherever the search goes", () => {
    // 承認 sends four arrows out (a bundle); Approve 7 also leads to Review
    // Order 9 and may join 承認's arrow into it, but only past the trunk
    const source = [
      "L0 = Lane 0 部門",
      "L1 = Lane 1 部門",
      "L1: Approve 7",
      "L1: 承認 8 --> L1: Review Order 9",
      "L1: 承認 8 --> L1: [(Approve 5)]",
      "L1: 承認 8 --> L0: [(Review Order 4)]",
      "L1: Approve 7 --> L1: Review Order 9",
      "L0: [(Review Order 4)] --> L1: Review Order 9",
      "L1: 承認 8 --> L1: A 3",
    ].join("\n");
    for (const options of [{}, { orientation: "horizontal" }, { mode: "screen" }]) {
      assert.deepStrictEqual(checkLayout(layout(parse(source), options)), [], JSON.stringify(options));
    }
  });

  it("keeps the seeds that shared a trunk stretch clean", () => {
    assert.deepStrictEqual(checkLayout(layout(parse(randomDiagram(734)))), []);
    assert.deepStrictEqual(checkLayout(layout(parse(richDiagram(1252).source))), []);
  });

  it("shares a port rather than drawing a line through steps when a step's free ports cannot reach the grid", () => {
    // A decision with nine arrows in horizontal lanes: the loop from the join
    // found no port and was drawn as a direct line across three steps
    const source = [
      "L0x = Lane 0",
      "L1x = Sales",
      "L0x: ((顧客へ通知 3)) --> L1x: <発送 4> --> L0x: Start 5 <==> L1x: [@ Done 6 @]",
      "L1x: [@ Done 6 @] --> L0x: 出荷準備完了 7",
      "L0x: 出荷準備完了 7 --> L1x: 👍 Good --> L0x: 再確認 <--> L1x: とても長い工程名がここに続きますがどこかで折り返されるはずです",
      "L1x: とても長い工程名がここに続きますがどこかで折り返されるはずです --> L0x: OrderCreated 11",
      "L0x: OrderCreated 11 --> Notify customer 12",
      "L0x: Notify customer 12 --> L0x: [= Fork 1217 =]",
      "L0x: [= Fork 1217 =] --> L0x: Branch 1217-0 --> L0x: [= Join 1217 =]",
      "L0x: [= Fork 1217 =] --> L1x: Branch 1217-1 --> L0x: [= Join 1217 =]",
      "L0x: [= Fork 1217 =] --> L0x: Branch 1217-2 --> L0x: [= Join 1217 =]",
      "L0x: [= Join 1217 =] --> L0x: <Start 5>",
      "L0x: Start 5 --> {",
      "  Bolt M4×12 1217-0",
      "  Bolt M4×12 1217-1",
      "  L1x: Part 1217-2",
      "  L1x: Bolt M4×12 1217-3",
      "  L1x: 部品 1217-4",
      "  L0x: Bolt M4×12 1217-5",
      "}",
    ].join("\n");
    const problems = checkLayout(layout(parse(source), { orientation: "horizontal" }));
    assert.deepStrictEqual(problems.filter((p) => /diagonal segment|edge through node/.test(p)), []);
  });
});

/** The month-end close before it had phases (DD-075): a timer for each working day */
const CLOSE_WITH_TIMERS = [
  "swimlane",
  "# Month-end close by working day",
  "SA = Sales",
  "PU = Purchasing",
  "WH = Warehouse",
  "HR = Payroll",
  "AC = Accounting",
  "CT = Controller",
  "DH = Department Heads",
  "CF = CFO",
  "",
  "AC: (Announce the calendar) --> AC: [@ Last day @]",
  "AC: [@ Last day @] ..> SA: Invoice every shipment",
  "AC: [@ Last day @] ..> PU: Enter supplier invoices",
  "AC: [@ Last day @] ..> WH: Count the stock",
  "AC: [@ Last day @] ..> HR: Run payroll",
  "SA: Invoice every shipment --> AC: [@ Day 1 @]",
  "PU: Enter supplier invoices --> PU: List goods received, not invoiced --> AC: [@ Day 1 @]",
  "WH: Count the stock --> WH: Post count differences --> AC: [@ Day 1 @]",
  "HR: Run payroll --> HR: Post the payroll journal --> AC: [@ Day 1 @]",
  "AC: [@ Day 1 @] --> AC: Close receivables and payables --> AC: Reconcile the banks --> AC: [@ Day 2 @]",
  "AC: [@ Day 2 @] --> AC: Run depreciation --> AC: Book accruals and deferrals --> AC: Revalue foreign currency --> AC: [@ Day 3 @]",
  "AC: [@ Day 3 @] --> AC: Allocate overheads --> AC: Trial balance --> CT: <Balances explained?>",
  "CT: <Balances explained?> --no--> AC: Correcting entries --> AC: Trial balance",
  "CT: <Balances explained?> --yes--> CT: [@ Day 4 @] --> CT: Compare with budget ..> DH: Explain variances --> CT: Management report",
  "CT: Management report --> CF: <Sign off?>",
  "CF: <Sign off?> --changes--> AC: Correcting entries",
  "CF: <Sign off?> --approved--> AC: Lock the period --> CT: Report to the group --> CT: ((Closed on day 5))",
  "AC: Lock the period --- AC: [(General ledger)]",
].join("\n");

describe("straight lines first, and arrows of one step that do not cross (DD-074)", () => {
  /** What tools/readability.mjs counts in a rich diagram's layout; a seed that several tests measure is laid out once */
  const counted = new Map();
  const measured = async (seed) => {
    const { readability } = await import("../tools/readability.mjs");
    if (!counted.has(seed)) counted.set(seed, readability(layout(parse(richDiagram(seed).source))));
    return counted.get(seed);
  };
  /**
   * Holds each seed's counts under its ceilings, given in the order of `keys`.
   * A ceiling, not an exact number: a drawing with fewer of these faults is as
   * good a result, and only more of them asks for a reason. A change that
   * lowers a count lowers its ceiling; one that raises a count says why here.
   */
  const noWorse = async (keys, ceilings) => {
    for (const [seed, ceiling] of Object.entries(ceilings)) {
      const counts = await measured(Number(seed));
      keys.forEach((k, i) => assert.ok(counts[k] <= ceiling[i], `seed ${seed}: ${counts[k]} ${k}, ${ceiling[i]} at most`));
    }
  };
  const edgeOf = (result, from, to) => result.edges.find((e) => e.source === from && e.target === to);
  /** How often two arrows cross each other */
  const crossings = (a, b) => {
    const pieces = (e) => [e.from, ...e.waypoints, e.to].slice(1).map((q, i, rest) => [i === 0 ? e.from : rest[i - 1], q]);
    let count = 0;
    for (const [p, q] of pieces(a)) {
      for (const [u, v] of pieces(b)) {
        const [[h1, h2], [v1, v2]] = p.y === q.y ? [[p, q], [u, v]] : [[u, v], [p, q]];
        if (h1.y !== h2.y || v1.x !== v2.x) continue;
        if (v1.x > Math.min(h1.x, h2.x) && v1.x < Math.max(h1.x, h2.x) && h1.y > Math.min(v1.y, v2.y) && h1.y < Math.max(v1.y, v2.y)) count++;
      }
    }
    return count;
  };

  it("draws a handoff on one row as one straight line, although another arrow could take the side it needs", () => {
    // The arrow into "Create verifier" from two lanes away, and the one out of
    // "Redirect": the shorter arrow from above used to take the facing side,
    // and the handoff went around below or above (three bends)
    const first = layout(parse("U = User\nB = Browser\nA = App\nS = Server\nU: (Open) --> A: Create verifier --> B: Redirect --> S: Show login"));
    assert.deepStrictEqual(edgeOf(first, "U:Open", "A:Create verifier").waypoints, []);
    assert.deepStrictEqual(edgeOf(first, "B:Redirect", "S:Show login").waypoints, []);
    // The arrow from the row above comes in from above instead
    const down = edgeOf(first, "A:Create verifier", "B:Redirect");
    assert.ok(down.to.y < first.nodes.find((n) => n.id === "B:Redirect").y, "enters at the top");
    assert.deepStrictEqual(checkLayout(first), []);

    // The step that is handed to sends on to the lane the handoff comes from
    const second = layout(parse("B = Browser\nA = App\nS = Server\nS: Issue code --> B: Redirect with code --> A: Exchange code"));
    assert.deepStrictEqual(edgeOf(second, "S:Issue code", "B:Redirect with code").waypoints, []);
    assert.deepStrictEqual(checkLayout(second), []);
  });

  it("gives the straight line to the arrow with the flow when one comes back between the same two steps", () => {
    // Also when the way back is written first
    for (const source of [
      "A = One\nB = Two\nA: Ask --> B: <Ok?> --no--> A: Ask\nB: <Ok?> --yes--> B: ((Done))",
      "A = One\nB = Two\nA: (Start) --> A: Ask\nB: <Ok?> --no--> A: Ask\nA: Ask --> B: <Ok?>\nB: <Ok?> --yes--> B: ((Done))",
    ]) {
      const loop = layout(parse(source));
      assert.ok(edgeOf(loop, "B:Ok?", "A:Ask").loop);
      assert.deepStrictEqual(edgeOf(loop, "A:Ask", "B:Ok?").waypoints, [], source);
      assert.ok(edgeOf(loop, "B:Ok?", "A:Ask").waypoints.length >= 2);
      assert.deepStrictEqual(checkLayout(loop), []);
    }
  });

  it("draws an arrow straight down its lane as one line, too", async () => {
    // Diagrams in which an arrow down a lane, over several rows, bent because
    // a shorter arrow to the next lane had taken the middle of the side
    for (const seed of [50, 205, 207, 211, 233, 249, 287, 291]) {
      assert.strictEqual((await measured(seed)).bentStraights, 0, `seed ${seed}`);
    }
  });

  it("lets two branches of a decision leave side by side rather than cross each other", () => {
    // The arrow into the decision takes the tip that faces the other lane; both branches go that way
    const offer = layout(parse("C = Customer\nS = Sales\nS: (Offer) --> C: <Sign?>\nC: <Sign?> --no--> S: ((Lost))\nC: <Sign?> --yes--> S: [/Contract/]"));
    assert.strictEqual(crossings(edgeOf(offer, "C:Sign?", "S:Lost"), edgeOf(offer, "C:Sign?", "S:Contract")), 0);
    assert.deepStrictEqual(checkLayout(offer), []);
    // An approval with rework: yes, no, and the way back cross nothing at all
    const approval = layout(parse("A = Applicant\nM = Manager\nA: (Request) --> M: <Approve?> --yes--> A: ((Approved))\nM: <Approve?> --no--> A: Revise --> M: <Approve?>"));
    for (let i = 0; i < approval.edges.length; i++) {
      for (let j = i + 1; j < approval.edges.length; j++) {
        assert.strictEqual(crossings(approval.edges[i], approval.edges[j]), 0, `${approval.edges[i].target} x ${approval.edges[j].target}`);
      }
    }
    assert.deepStrictEqual(checkLayout(approval), []);
  });

  it("does not cross the shared line of the arrows of its own step either", async () => {
    // Diagrams in which an arrow crossed the trunk that the arrows out of its
    // step, or into it, share (4, 6, 5, and 10 crossings of arrows with a step in common)
    for (const seed of [25, 39, 186, 253]) {
      assert.strictEqual((await measured(seed)).kinCrossings, 0, `seed ${seed}`);
    }
  });

  it("mends a route that crosses an arrow twice or runs close against one (DD-095)", async () => {
    // Diagrams with many pairs of arrows that cross twice before DD-095: 112 such
    // pairs, 32 close runs in opposite directions, and one step aside in all
    // (seed 282 has six of the pairs: its first drawing is kept, since its long label has a
    // clear place on two lines, DD-156; a drawing made again with more room would have three)
    await noWorse(["doubleCrossings", "opposite", "stepsAside"], {
      24: [5, 7, 1], 33: [3, 3, 0], 43: [2, 0, 0], 88: [3, 3, 0], 123: [1, 1, 0],
      189: [1, 1, 0], 197: [0, 0, 0], 210: [1, 1, 0], 282: [6, 0, 0], 287: [0, 10, 0],
    });
  });

  it("routes again without mending where mended routes left a later arrow no way but over another (DD-095)", () => {
    // A mended route took a line that a later arrow out of a packed part needed: a shared segment
    const { source } = richDiagram(53, { phases: true, records: true });
    assert.deepStrictEqual(checkLayout(layout(parse(source))), []);
  });

  it("takes steps aside out where the track they leave is free (DD-097)", async () => {
    // Diagrams with 15 steps aside before DD-097, most of them a line that moved its
    // crossing of another 12 px away from where that one leaves its step
    // The two left are both in seed 79
    await noWorse(["stepsAside"], { 19: [0], 28: [0], 79: [2], 141: [0], 165: [0], 270: [0], 281: [0] });
  });

  it("takes a step aside out only where that spoils nothing else that is counted (DD-097)", async () => {
    // Straight lines that would run over another arrow (424), cross an arrow of their
    // own step (118), cross an arrow twice (536), or cross at an arrowhead (512)
    await noWorse(["stepsAside", "kinCrossings", "doubleCrossings", "headCrossings", "opposite"], {
      424: [0, 2, 3, 0, 4], 118: [1, 0, 0, 0, 2], 536: [0, 3, 3, 0, 1], 512: [1, 4, 1, 1, 5],
    });
  });

  it("keeps a mended route only when it is no worse in what else is counted (DD-095)", async () => {
    // Mended routes that would cross arrows of their own steps (4 crossings in 208)
    // or step aside (one in 373 and one in 587), each wronging fewer arrows
    await noWorse(["kinCrossings", "stepsAside"], { 208: [0, 0], 373: [1, 0], 587: [3, 0] });
  });

  it("does not cross an arrow right before its head where there is a way around", async () => {
    // Diagrams in which an arrow crossed another one at its head (16 crossings in all)
    // as long as that cost no more than crossing an arrow of its own step
    let crossings = 0;
    for (const seed of [70, 76, 81, 89, 92, 104, 152, 287]) crossings += (await measured(seed)).headCrossings;
    assert.ok(crossings <= 1, `${crossings} crossings at a head`);
  });

  it("joins the arrows into one step along that step's row, not by climbing to where the first of them starts", () => {
    // Four lanes hand over to one step far to the right (the month-end close
    // as it was drawn before it had phases, with a timer for each day): with
    // the nearest part of the first arrow in the search window alone, the
    // others went up to its start
    const result = layout(parse(CLOSE_WITH_TIMERS));
    const day1 = result.nodes.find((n) => n.id === "AC:Day 1");
    const into = result.edges.filter((e) => e.target === "AC:Day 1" && e.line !== "dotted");
    assert.strictEqual(into.length, 4);
    for (const e of into) {
      const points = [e.from, ...e.waypoints, e.to];
      assert.ok(points.every((p, k) => k === 0 || p.y >= points[k - 1].y), `${e.source} climbs: ${points.map((p) => `${p.x},${p.y}`).join(" ")}`);
      assert.strictEqual(e.to.y, day1.y);
    }
    // and three of them reach it along its row, from the far left
    assert.strictEqual(into.filter((e) => e.waypoints.at(-1)?.y === day1.y || e.waypoints.length === 0).length, 4);
  });
});

