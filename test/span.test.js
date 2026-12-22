/**
 * Tests of a step that lies across several lanes ("S+L+C: Name"): the
 * written form and its rules, the rows, the placement of the box, its
 * drawing, and the routes to it.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse } from "../dist/parser.js";
import { layout } from "../dist/layout.js";
import { render, DEFAULT_COLORS, DARK_COLORS, MONOCHROME_COLORS } from "../dist/index.js";
import { tiePieces, lineMarks } from "../dist/linemarks.js";

const HEAD = `swimlane
S = Sales
L = Legal
C = Customer
F = Finance
`;

/** Parses the lanes above and the given lines */
const read = (body) => parse(HEAD + body);

/** The parse error of the lanes above and the given lines */
function failure(body) {
  try {
    read(body);
  } catch (error) {
    return error;
  }
  assert.fail("expected a parse error");
}

describe("a step across lanes: the written form", () => {
  it("reads 'S+L+C: Name' as one step of home lane S covering three lanes", () => {
    const { nodes } = read("S+L+C: Joint review\n");
    assert.deepStrictEqual(nodes, [{ id: "S:Joint review", lane: "S", label: "Joint review", type: "normal", lanes: ["S", "L", "C"] }]);
  });

  it("allows spaces around '+', the full-width '＋' and the full-width colon", () => {
    for (const written of ["S + L: Joint review", "S＋L: Joint review", "S ＋ L：Joint review"]) {
      const { nodes } = read(`${written}\n`);
      assert.deepStrictEqual(nodes[0].lanes, ["S", "L"], written);
      assert.strictEqual(nodes[0].id, "S:Joint review", written);
    }
  });

  it("keeps the covered lanes in the order of the lanes and the home as written first", () => {
    const { nodes } = read("C+L: Joint review\n");
    assert.strictEqual(nodes[0].id, "C:Joint review");
    assert.strictEqual(nodes[0].lane, "C");
    assert.deepStrictEqual(nodes[0].lanes, ["L", "C"]);
  });

  it("reads every full form of the name as the same step, before or after the first", () => {
    const { nodes, edges } = read("L+S+C: Joint review --> F: Pay\nS: Order --> S+L+C: Joint review\nC ＋ L ＋ S: Joint review --> C: Sign\n");
    const ids = nodes.map((n) => n.id);
    assert.deepStrictEqual(ids.filter((id) => id.endsWith("Joint review")), ["L:Joint review"]);
    assert.deepStrictEqual(
      edges.map((e) => `${e.from} > ${e.to}`),
      ["L:Joint review > F:Pay", "S:Order > L:Joint review", "L:Joint review > C:Sign"]
    );
  });

  it("refuses the name with one covered lane alone, before or after the full form, naming both lines", () => {
    for (const [body, line, first, firstLine, here] of [
      ["S: Order --> S+L+C: Joint review\nC: Joint review --> C: Sign\n", 7, "S+L+C", 6, "C"],
      ["L: Joint review --> F: Pay\nS: Order --> S+L+C: Joint review\n", 6, "S+L+C", 7, "L"],
      ["S+L: Joint review\nS: Order\nS: Joint review --> C: Sign\n", 8, "S+L", 6, "S"],
    ]) {
      const error = failure(body);
      assert.strictEqual(
        error.message,
        `Step 'Joint review' is written across '${first}' on line ${firstLine} and with '${here}' here; write all its lanes here too ('${first}: Joint review'), or give one of the two steps another name`
      );
      assert.strictEqual(error.line, line);
    }
  });

  it("refuses the name with a smaller set of its lanes", () => {
    const error = failure("S+L+C: Joint review\nL+C: Joint review --> F: Pay\n");
    assert.match(error.message, /across 'S\+L\+C' on line 6 and with 'L\+C' here; write all its lanes here too/);
    assert.strictEqual(error.line, 7);
  });

  it("refuses the name with one covered lane in a note, a mark, a link and a list", () => {
    for (const line of ["note L: Joint review = Read twice", "mark C: Joint review", "link S: Joint review = https://example.com", "S: Order --> {\n  L: Joint review\n}", "L: Order --> {\n  Joint review\n}"]) {
      const error = failure(`S+L+C: Joint review\n${line}\n`);
      assert.match(error.message, /written across 'S\+L\+C' on line 6 and with '[SLC]' here/, line);
    }
  });

  it("takes the full form in a note, a mark and a link, and names the step with all its lanes in an error", () => {
    const { nodes } = read("S+L+C: Joint review\nnote C+L+S: Joint review = Read twice\nmark L+S+C: Joint review\nlink S+L+C: Joint review = https://example.com\n");
    assert.deepStrictEqual(nodes, [
      { id: "S:Joint review", lane: "S", lanes: ["S", "L", "C"], label: "Joint review", type: "normal", link: "https://example.com", notes: ["Read twice"], marked: true },
    ]);
    const twice = failure("S+L: Joint review\nlink S+L: Joint review = a.svg\nlink L+S: Joint review = b.svg\n");
    assert.match(twice.message, /'S\+L: Joint review' already links to 'a.svg'/);
  });

  it("keeps the name in a lane it does not cover a step of its own", () => {
    const { nodes } = read("S+L: Joint review --> F: Joint review\n");
    assert.deepStrictEqual(nodes.map((n) => [n.id, n.lanes]), [["S:Joint review", ["S", "L"]], ["F:Joint review", undefined]]);
  });

  it("works with Japanese names", () => {
    const { nodes } = parse("swimlane\nE = 営業\nH = 法務\nE+H: 合同レビュー\nE+H: 合同レビュー --> H: 契約書作成\n");
    assert.deepStrictEqual(
      nodes.map((n) => [n.id, n.lanes]),
      [["E:合同レビュー", ["E", "H"]], ["H:契約書作成", undefined]]
    );
  });

  it("allows a subprocess, a data store and a document", () => {
    for (const shape of ["[[Joint review]]", "[(Joint review)]", "[/Joint review/]"]) {
      const { nodes } = read(`S+L: ${shape}\n`);
      assert.deepStrictEqual(nodes[0].lanes, ["S", "L"], shape);
      assert.strictEqual(nodes[0].label, "Joint review", shape);
    }
  });

  it("refuses a decision, a start, an end, a fork/join bar, a timer and a message", () => {
    for (const [shape, type] of [
      ["<Joint review>", "decision"],
      ["(Joint review)", "start"],
      ["((Joint review))", "end"],
      ["[=Joint review=]", "parallel"],
      ["[@Joint review@]", "timer"],
      ["[>Joint review>]", "message"],
    ]) {
      const error = failure(`S: Order --> S+L: ${shape}\n`);
      assert.match(error.message, /cannot lie across lanes/, shape);
      assert.strictEqual(error.line, 6, shape);
      assert.strictEqual(error.details.shape, type, shape);
    }
  });

  it("refuses the shape when a covered lane's reference gives it", () => {
    const error = failure("S+L: Joint review\nL+S: <Joint review> --> C: Sign\n");
    assert.match(error.message, /'S\+L: Joint review' is a decision/);
  });

  it("reads lanes that are not neighbours as one step of those lanes only", () => {
    const { nodes } = read("S: Order\nC+S: Joint review\n");
    assert.deepStrictEqual(nodes[1], { id: "C:Joint review", lane: "C", label: "Joint review", type: "normal", lanes: ["S", "C"] });
    assert.deepStrictEqual(read("S+L+F: X\n").nodes[0].lanes, ["S", "L", "F"]);
    assert.deepStrictEqual(read("S＋F: X\n").nodes[0].lanes, ["S", "F"]);
  });

  it("keeps the name in a lane in between a step of its own", () => {
    const { nodes } = read("S+C: Joint review --> L: Joint review\n");
    assert.deepStrictEqual(nodes.map((n) => [n.id, n.lanes]), [["S:Joint review", ["S", "C"]], ["L:Joint review", undefined]]);
  });

  it("refuses a part of the lanes and another set when the lanes are not neighbours", () => {
    assert.match(failure("S+C: X\nS: X\n").message, /written across 'S\+C' on line 6/);
    assert.match(failure("S+C: X\nS+L+C: X\n").message, /written across 'S\+C' on line 6/);
  });

  it("refuses a lane written twice", () => {
    const error = failure("S+L+S: Joint review\n");
    assert.match(error.message, /'S' is written twice/);
  });

  it("refuses two full forms with different lanes, naming both lines", () => {
    const error = failure("S+L: Joint review\nS: Order\nL+C: Joint review\n");
    assert.match(error.message, /across 'S\+L' on line 6 and with 'L\+C' here; write all its lanes here too \('S\+L: Joint review'\)/);
    assert.strictEqual(error.line, 8);
  });

  it("takes the same lanes written in another order as the same step", () => {
    const { nodes } = read("S+L: Joint review\nL+S: Joint review --> C: Sign\n");
    assert.deepStrictEqual(nodes.map((n) => n.id), ["S:Joint review", "C:Sign"]);
  });

  it("keeps the meaning of today when a part is not a defined alias", () => {
    // After a step, an unmatched text is a name in the lane of the step before it
    const { nodes } = read("S: Order --> S+X: Joint review\n");
    assert.deepStrictEqual(nodes.map((n) => [n.id, n.lanes]), [["S:Order", undefined], ["S:S+X: Joint review", undefined]]);
    // At the start of a line it is an error, as today
    assert.throws(() => read("S+X: Joint review\n"), /Joint review/);
  });

  it("gives a step without the form no new field", () => {
    const { nodes } = read("S: Order --> L: Check\n");
    for (const node of nodes) assert.ok(!("lanes" in node));
  });
});

/** A flow with a step across three of four lanes, arrows in from one lane and out to two */
const JOINT = `swimlane
C = Customer
S = Sales
G = Legal
F = Finance
C: (Ask) --> S: Quote --> S: Draft
S: Draft --> C+S+G: Joint review
C+S+G: Joint review --> G: Finish contract --> C: ((Sign))
C+S+G: Joint review --> F: Book invoice --> F: ((Send invoice))
C: Ask --> C: Wait --> C: Prepare --> C: Sign
G: Check law --> G: Finish contract
`;

/** The extent of a box across the lanes (x for vertical lanes, y for horizontal ones) and along the flow */
function across(box, horizontal) {
  return horizontal
    ? { lo: box.y - box.height / 2, hi: box.y + box.height / 2, flowLo: box.x - box.width / 2, flowHi: box.x + box.width / 2 }
    : { lo: box.x - box.width / 2, hi: box.x + box.width / 2, flowLo: box.y - box.height / 2, flowHi: box.y + box.height / 2 };
}

/** The extent of a lane across the lanes */
const laneSpan = (lane, horizontal) => (horizontal ? { lo: lane.y, hi: lane.y + lane.height } : { lo: lane.x, hi: lane.x + lane.width });

for (const horizontal of [false, true]) {
  const name = horizontal ? "horizontal" : "vertical";
  describe(`a step across lanes: the layout, ${name} lanes`, () => {
    const parsed = parse(JOINT.replace("swimlane", horizontal ? "swimlane horizontal" : "swimlane"));
    const result = layout(parsed);
    const wide = result.nodes.find((n) => n.id === "C:Joint review");
    const box = across(wide, horizontal);
    const laneOf = new Map(parsed.nodes.map((n) => [n.id, n.lane]));

    it("keeps its lanes on the positioned step", () => {
      assert.deepStrictEqual(wide.lanes, ["C", "S", "G"]);
    });

    it("covers the line of every lane it covers, and stays inside them", () => {
      const lanes = result.lanes.filter((l) => wide.lanes.includes(l.alias));
      assert.ok(box.lo >= laneSpan(lanes[0], horizontal).lo - 0.5);
      assert.ok(box.hi <= laneSpan(lanes[lanes.length - 1], horizontal).hi + 0.5);
      for (const lane of lanes) {
        const span = laneSpan(lane, horizontal);
        // The line of a lane is where its steps in one lane stand
        for (const other of result.nodes.filter((n) => laneOf.get(n.id) === lane.alias && !n.lanes)) {
          const line = horizontal ? other.y : other.x;
          assert.ok(line > box.lo && line < box.hi, `${other.id} on its line ${line} is under the box ${box.lo}..${box.hi}`);
        }
        assert.ok(box.hi > span.lo && box.lo < span.hi, `the box overlaps lane ${lane.alias}`);
      }
      // Its far side is half a step beyond the first and last lines, so it is wider than any lane
      assert.ok(box.hi - box.lo > Math.max(...lanes.map((l) => laneSpan(l, horizontal).hi - laneSpan(l, horizontal).lo)));
    });

    it("overlaps no other box", () => {
      for (const other of result.nodes) {
        if (other === wide) continue;
        const o = across(other, horizontal);
        const apart = o.hi <= box.lo || o.lo >= box.hi || o.flowHi <= box.flowLo || o.flowLo >= box.flowHi;
        assert.ok(apart, `${other.id} overlaps the box`);
      }
    });

    it("gives its row in every covered lane to no other step", () => {
      const row = horizontal ? wide.x : wide.y;
      for (const other of result.nodes) {
        if (other === wide || !wide.lanes.includes(laneOf.get(other.id))) continue;
        assert.notStrictEqual(horizontal ? other.x : other.y, row, `${other.id} stands on the row of the box`);
      }
    });

    it("takes arrows to and from covered lanes in the part over that lane, and the others at a side", () => {
      const at = (edge, end) => (horizontal ? edge[end].y : edge[end].x);
      const flow = (edge, end) => (horizontal ? edge[end].x : edge[end].y);
      const step = (id) => result.nodes.find((n) => n.id === id);
      for (const [source, target, end, other] of [
        ["S:Draft", "C:Joint review", "to", "S:Draft"],
        ["C:Joint review", "G:Finish contract", "from", "G:Finish contract"],
      ]) {
        const edge = result.edges.find((e) => e.source === source && e.target === target);
        const line = horizontal ? step(other).y : step(other).x;
        assert.ok(Math.abs(at(edge, end) - line) < 0.5, `${source} > ${target} meets the box on the line of ${other}`);
        assert.ok([box.flowLo, box.flowHi].some((side) => Math.abs(flow(edge, end) - side) < 3), `${source} > ${target} ends on the top or bottom`);
      }
      // Finance is not covered: its arrow leaves from the side facing it
      const out = result.edges.find((e) => e.source === "C:Joint review" && e.target === "F:Book invoice");
      assert.ok(Math.abs(at(out, "from") - box.hi) < 3, "the arrow to Finance leaves from the far side");
    });

    it("lets no arrow pass through the box", () => {
      for (const edge of result.edges) {
        if (edge.source === wide.id || edge.target === wide.id) continue;
        const points = [edge.from, ...edge.waypoints, edge.to];
        for (let k = 1; k < points.length; k++) {
          const [p, q] = [points[k - 1], points[k]].map((pt) => (horizontal ? { a: pt.y, f: pt.x } : { a: pt.x, f: pt.y }));
          const inside = Math.max(p.a, q.a) > box.lo && Math.min(p.a, q.a) < box.hi && Math.max(p.f, q.f) > box.flowLo && Math.min(p.f, q.f) < box.flowHi;
          assert.ok(!inside, `${edge.source} > ${edge.target} passes through the box`);
        }
      }
    });

    it("renders with a class of its own and its lanes", () => {
      const svg = render(JOINT.replace("swimlane", horizontal ? "swimlane horizontal" : "swimlane"));
      assert.match(svg, /<g class="suiren-node-group suiren-span" data-lanes="C S G" [^>]*data-id="C:Joint review"/);
      assert.strictEqual(svg.match(/suiren-span"/g).length, 1);
    });
  });
}

/** Many arrows pass the row of a step across three of five lanes, and two leave it for steps beside it */
const CROWDED = `swimlane
A = Desk
B = Review
C = Legal
D = Finance
E = Shipping
A: (Apply) --> A: Receive --> B: First review --> B+C+D: Joint board
A: Receive --> E: Prepare --> E: Check stock
A: Receive --> A: Check papers --> D: Check payment
A: Check papers --> E: Send papers
E: Check stock --> A: Tell stock
C: Check contract --> B+C+D: Joint board
B+C+D: Joint board --> E: Ship --> A: ((Done))
B+C+D: Joint board --> A: Tell result --> A: Done
B+C+D: Joint board --> C: File
`;

for (const horizontal of [false, true]) {
  describe(`a step across lanes: arrows to steps beside it, ${horizontal ? "horizontal" : "vertical"} lanes`, () => {
    const result = layout(parse(CROWDED.replace("swimlane", horizontal ? "swimlane horizontal" : "swimlane")));
    const wide = result.nodes.find((n) => n.id === "B:Joint board");
    const box = across(wide, horizontal);
    const lane = (alias) => laneSpan(result.lanes.find((l) => l.alias === alias), horizontal);

    it("meets them over the lane at its end that faces them, not under its middle", () => {
      for (const [target, end] of [["A:Tell result", "B"], ["E:Ship", "D"]]) {
        const edge = result.edges.find((e) => e.source === wide.id && e.target === target);
        const at = horizontal ? edge.from.y : edge.from.x;
        const part = lane(end);
        assert.ok(at >= Math.max(part.lo, box.lo) - 0.5 && at <= Math.min(part.hi, box.hi) + 0.5, `${target} leaves at ${at}, outside ${end}`);
      }
    });

    it("lets an arrow to a step beside it and rows below leave downwards over the end lane, not from the side", () => {
      const far = layout(parse(`swimlane${horizontal ? " horizontal" : ""}\nA = A\nB = B\nC = C\nD = D\nA: (S) --> A+B+C: Board\nA+B+C: Board --> A: One --> A: Two\nA+B+C: Board --> D: Far\nA+B+C: Board --> D: Near\nD: Pre --> D: Near --> D: Mid --> D: Far\n`));
      const board = far.nodes.find((n) => n.id === "A:Board");
      const edge = far.edges.find((e) => e.source === "A:Board" && e.target === "D:Far");
      const [at, flow] = horizontal ? [edge.from.y, edge.from.x] : [edge.from.x, edge.from.y];
      const c = laneSpan(far.lanes.find((l) => l.alias === "C"), horizontal);
      assert.ok(at > c.lo && at < across(board, horizontal).hi - 0.5, `leaves at ${at}, not over C`);
      assert.ok(Math.abs(flow - across(board, horizontal).flowHi) < 0.5, "leaves at the bottom");
    });

    it("keeps every invariant", async () => {
      const { checkLayout } = await import("./invariants.js");
      assert.deepStrictEqual(checkLayout(result), []);
    });
  });
}

describe("a step across lanes: the texts for screen readers and the checks", () => {
  it("names every lane it covers in its description, in English and in Japanese", async () => {
    const { describeSteps, describeDiagram } = await import("../dist/accessibility.js");
    const result = layout(parse(JOINT));
    const at = result.nodes.findIndex((n) => n.id === "C:Joint review");
    const traced = result.nodes.map(() => ({ before: 0, after: 0 }));
    assert.match(describeSteps(result, traced, "en")[at].description, /^Across 3 lanes: Customer; Sales; Legal\./);
    assert.match(describeSteps(result, traced, "ja")[at].description, /^レーン「Customer」、レーン「Sales」、レーン「Legal」にまたがる。/);
    // A step in one lane still names its own
    assert.match(describeSteps(result, traced, "en")[result.nodes.findIndex((n) => n.id === "S:Draft")].description, /^Lane: Sales\./);
    // The summary counts it once
    assert.match(describeDiagram(result, "en"), new RegExp(`${result.nodes.length} steps`));
  });

  it("counts a lane it covers as used: no empty lane", async () => {
    const { checkDiagram } = await import("../dist/index.js");
    const source = "swimlane\nA = A\nB = B\nC = C\nA: (Go) --> A+B+C: Together --> A: ((End))\n";
    assert.deepStrictEqual(checkDiagram(source).filter((f) => f.kind === "empty-lane"), []);
    // A lane that it does not cover is still empty
    const findings = checkDiagram(source.replace("C = C\n", "C = C\nD = D\n"));
    assert.deepStrictEqual(findings.filter((f) => f.kind === "empty-lane").map((f) => f.message), ["Lane D (D) has no steps"]);
  });
});

describe("a step across lanes: rows and grids", () => {
  it("is left out of a grid of equivalent steps", () => {
    const source = "swimlane\nA = A\nB = B\nA: (Go) --> {\nA: One\nA: Two\nA+B: Three\n}\n";
    const result = layout(parse(source));
    const three = result.nodes.find((n) => n.id === "A:Three");
    const rest = result.nodes.filter((n) => n.id === "A:One" || n.id === "A:Two");
    assert.ok(rest.every((n) => n.y !== three.y), "the step across lanes has a row of its own");
  });

  it("does not throw in the other modules", async () => {
    const index = await import("../dist/index.js");
    const parsed = parse(JOINT);
    index.checkDiagram(JOINT);
    index.listScenarios(parsed);
    index.suggestLaneOrder(parsed);
    index.diffText(index.diffDiagrams(JOINT, JOINT.replace("Book invoice", "Book the invoice")));
    index.renderDiff(JOINT, JOINT.replaceAll("C+S+G: Joint review", "S+G: Joint review"));
    render(JOINT, { interactive: true });
  });
});

describe("a step across lanes: its name wraps at the width of its box", () => {
  const LONG = "Joint review of the contract terms with the customer and the legal team before signing";
  const KANJI = "営業部と法務部と顧客が合同で契約条件と取引先の与信状況と納期を確認する";
  const source = (name, header = "swimlane") => `${header}\nS = Sales\nL = Legal\nC = Customer\nS: Start --> S+L+C: ${name}\nS+L+C: ${name} --> L: Archive\n`;
  const pick = (result) => result.nodes.find((n) => n.lanes);

  for (const [what, name] of [["Latin", LONG], ["Japanese", KANJI]]) {
    it(`uses the box's width, not a step's, with a ${what} name, and the row shrinks with it`, async () => {
      const { getTextEm } = await import("../dist/utils.js");
      const result = layout(parse(source(name)));
      const box = pick(result);
      const lines = box.lines ?? [box.label];
      // As a step of one lane the same name takes more lines
      const alone = layout(parse(`swimlane\nS = Sales\nS: ${name}\n`)).nodes[0];
      assert.ok(lines.length < (alone.lines ?? [alone.label]).length, `${lines.length} lines in the box, ${(alone.lines ?? []).length} alone`);
      assert.ok(lines.length <= 2, lines.join(" | "));
      // Every line fits inside the box
      for (const line of lines) assert.ok(getTextEm(line) * result.fontSize <= box.width - 16, `${line} in ${box.width}`);
      // The box is only as tall as its lines
      assert.strictEqual(box.height, 40 + (lines.length - 1) * result.lineHeight);
      // Nothing overlaps: the next step stands below it
      const archive = result.nodes.find((n) => n.id === "L:Archive");
      assert.ok(archive.y - archive.height / 2 > box.y + box.height / 2);
    });
  }

  it("keeps the width it adds beside its outer lanes: the lanes are as wide as before", () => {
    const result = layout(parse(source(LONG)));
    const short = layout(parse(source("Joint review")));
    // The lanes grow with the name's width as a step wraps it, not with its single line
    assert.ok(result.width < short.width + 400, `${result.width} against ${short.width}`);
  });

  it("wraps as a step does across horizontal lanes, where the box is a step wide", () => {
    const horizontal = pick(layout(parse(source(LONG, "swimlane horizontal"))));
    const alone = layout(parse(`swimlane\nS = Sales\nS: ${LONG}\n`)).nodes[0];
    assert.deepStrictEqual(horizontal.lines, alone.lines);
  });

  it("wraps as a step does in uniform mode", () => {
    const uniform = layout(parse(source(LONG)), { uniform: true });
    const alone = layout(parse(`swimlane\nS = Sales\nS: ${LONG}\n`), { uniform: true }).nodes[0];
    assert.deepStrictEqual(pick(uniform).lines, alone.lines);
  });
});

/** Sales and Finance together, Legal in between drafting above their row and reviewing below it (DD-124) */
const FAR = `swimlane
S = Sales
L = Legal
F = Finance
S: Quote --> L: Draft
L: Draft --> S+F: Agree on terms
S+F: Agree on terms --> L: Review --> S: Sign
L: Draft --> L: Review
S+F: Agree on terms --> F: Book
`;

describe("a step across lanes that are not neighbours", () => {
  const result = layout(parse(FAR));
  const step = result.nodes.find((n) => n.id === "S:Agree on terms");
  const lane = (alias) => result.lanes.find((l) => l.alias === alias);

  it("has a solid part over each of its lanes and none over the lane in between", () => {
    assert.strictEqual(step.parts.length, 2);
    const [left, right] = step.parts;
    assert.ok(left.x < lane("S").x + lane("S").width && left.x + left.width <= lane("L").x);
    assert.ok(right.x >= lane("L").x + lane("L").width && right.x < lane("F").x + lane("F").width);
    for (const part of step.parts) assert.deepStrictEqual([part.y, part.height], [step.y - step.height / 2, step.height]);
  });

  it("has its row to itself over its whole reach, the lane in between included", () => {
    for (const other of result.nodes.filter((n) => n !== step)) assert.ok(Math.abs(other.y - step.y) >= step.height, other.id);
  });

  it("lets the arrow of the lane in between pass straight through its thin part", () => {
    const edge = result.edges.find((e) => e.source === "L:Draft" && e.target === "L:Review");
    assert.deepStrictEqual(edge.waypoints, []);
    assert.strictEqual(edge.from.x, edge.to.x);
  });

  it("meets arrows of the lane in between on its nearest solid part, the earlier of two as near", () => {
    const [left] = step.parts;
    const into = result.edges.find((e) => e.source === "L:Draft" && e.target === step.id);
    const out = result.edges.find((e) => e.source === step.id && e.target === "L:Review");
    for (const x of [into.to.x, out.from.x]) assert.ok(x >= left.x && x <= left.x + left.width, `${x}`);
  });

  it("draws a box over each run of its lanes, tied by two thin lines under the arrows, by default", () => {
    for (const orientation of ["swimlane", "swimlane horizontal"]) {
      const svg = render(FAR.replace("swimlane", orientation));
      const tie = svg.match(/<path class="suiren-span-tie" d="([^"]+)" fill="none" stroke="#a8b1bb" stroke-width="1" \/>/);
      assert.ok(tie, orientation);
      assert.ok(svg.indexOf("suiren-span-tie") < svg.indexOf('class="suiren-edge-group"'), "under the arrows");
      assert.doesNotMatch(svg, /stroke-dasharray="5 4"|linearGradient|suiren-span-strip/);
      // Two lines 5 apart, each on the middle of a row of pixels
      const at = [...tie[1].matchAll(/M (\S+) (\S+) L (\S+) (\S+)/g)].map((m) => (orientation === "swimlane" ? +m[2] : +m[1]));
      assert.deepStrictEqual([...new Set(at)].map((v) => v % 1), [0.5, 0.5], orientation);
      assert.strictEqual(Math.abs(at[at.length - 1] - at[0]), 5, orientation);
    }
    assert.strictEqual(layout(parse(FAR)).nodes.find((n) => n.parts).joins[0].height, 12);
  });

  it("gives the tie the colour of every theme, settable through colors", () => {
    for (const [options, colors] of [[{}, DEFAULT_COLORS], [{ theme: "dark" }, DARK_COLORS], [{ colors: MONOCHROME_COLORS }, MONOCHROME_COLORS]]) {
      assert.match(render(FAR, options), new RegExp(`class="suiren-span-tie" [^>]*stroke="${colors.spanTie}"`), JSON.stringify(options));
    }
    assert.deepStrictEqual([DEFAULT_COLORS.spanTie, DARK_COLORS.spanTie, MONOCHROME_COLORS.spanTie], ["#a8b1bb", "#454d57", "#000000"]);
    assert.match(render(FAR, { theme: "auto" }), new RegExp(`\\.suiren-span-tie \\{ stroke: ${DARK_COLORS.spanTie}; \\}`));
    assert.match(render(FAR, { colors: { spanTie: "#123456" } }), /class="suiren-span-tie" [^>]*stroke="#123456"/);
  });

  it("ties three runs with two ties", () => {
    const source = "swimlane\nA = One\nB = Two\nC = Three\nD = Four\nE = Five\nA: Go --> A+C+E: Meet --> B: Two --> D: Four\n";
    const step = layout(parse(source)).nodes.find((n) => n.parts);
    assert.deepStrictEqual([step.parts.length, step.joins.length], [3, 2]);
    const d = render(source).match(/class="suiren-span-tie" d="([^"]+)"/)[1];
    for (const j of step.joins) assert.ok(d.includes(`M ${j.x} `), `${j.x}`);
  });

  it("leaves a gap in both lines of the tie where an arrow crosses it, and none elsewhere; the arrow keeps its line", () => {
    const join = { x: 100, y: 40, width: 200, height: 12 };
    const edge = (x, line) => ({ from: { x, y: 0 }, to: { x, y: 100 }, waypoints: [], loop: false, line });
    assert.deepStrictEqual(tiePieces(join, true, []).map((p) => [p[0].x, p[1].x]), [[100, 300], [100, 300]]);
    assert.deepStrictEqual(tiePieces(join, true, [edge(400)]).length, 2);
    const cut = tiePieces(join, true, [edge(150, "dotted")]);
    assert.deepStrictEqual(cut.map((p) => [p[0].x, p[1].x, p[0].y]), [[100, 144, 43.5], [156, 300, 43.5], [100, 144, 48.5], [156, 300, 48.5]]);
    // A dotted arrow over a tie gets neither a gap nor a patch
    const dotted = render(FAR.replace("L: Draft --> L: Review", "L: Draft ..> L: Review"));
    const path = dotted.match(/<path class="suiren-edge suiren-edge-dotted" d="([^"]+)"/)[1];
    assert.strictEqual(path.match(/M/g).length, 1);
    assert.deepStrictEqual(lineMarks(layout(parse(FAR.replace("L: Draft --> L: Review", "L: Draft ..> L: Review"))).edges, false).patches, []);
  });

  it("lets an arrow cross a tie in the middle of its stretch", () => {
    const source = `swimlane
A = Sales
B = Support
C = Legal
D = Finance
E = Audit
A: (Start) --> A: Order --> A+B+D: Plan the rollout
C: Prepare terms --> A+B+D: Plan the rollout
A+B+D: Plan the rollout --> D: Budget
A+B+D: Plan the rollout --> B: Train staff
D: Budget --> A+C+E: Sign off
B: Train staff --> A+C+E: Sign off
D: Check figures --> A+C+E: Sign off
A+C+E: Sign off --> E: Archive --> E: ((Done))
A+C+E: Sign off --> C: File contract
`;
    {
      const result = layout(parse(source));
      const joins = result.nodes.flatMap((n) => n.joins ?? []);
      for (const edge of result.edges) {
        const points = [edge.from, ...edge.waypoints, edge.to];
        for (let k = 1; k < points.length; k++) {
          const [p, q] = [points[k - 1], points[k]];
          if (p.x !== q.x) continue;
          for (const j of joins) {
            const [top, bottom] = [Math.min(p.y, q.y), Math.max(p.y, q.y)];
            if (p.x <= j.x || p.x >= j.x + j.width || top > j.y || bottom < j.y + j.height) continue;
            const at = (p.x - j.x) / j.width;
            assert.ok(at >= 0.3 && at <= 0.7, `${edge.source} crosses at ${at.toFixed(2)}`);
          }
        }
      }
    }
  });

  it("puts nothing new in a diagram without a lane in between", () => {
    const svg = render(FAR.replaceAll("S+F", "S+L"), { theme: "auto" });
    assert.doesNotMatch(svg, /suiren-span-(under|tie)|spanTie|linearGradient|clipPath/);
  });

  it("keeps its parts across horizontal lanes", () => {
    const horizontal = layout(parse(FAR.replace("swimlane", "swimlane horizontal")));
    const turned = horizontal.nodes.find((n) => n.id === step.id);
    assert.strictEqual(turned.parts.length, 2);
    assert.ok(turned.parts[0].y + turned.parts[0].height <= horizontal.lanes[1].y);
    assert.ok(turned.parts[1].y >= horizontal.lanes[1].y + horizontal.lanes[1].height);
  });

  it("gives a step over neighbouring lanes no parts", () => {
    assert.ok(!("parts" in layout(parse(FAR.replaceAll("S+F", "S+L"))).nodes.find((n) => n.lanes)));
  });
});

describe("a step across lanes that are not neighbours: the other modules", () => {
  it("never names a lane in between as one of its lanes", async () => {
    const index = await import("../dist/index.js");
    const svg = render(FAR, { interactive: true });
    assert.match(svg, /<desc id="[^"]*-step\d+">Across 2 lanes: Sales; Finance\./);
    const text = index.scenarioText(parse(FAR), index.listScenarios(parse(FAR)));
    assert.match(text, /Sales \+ Finance: Agree on terms/);
    assert.doesNotMatch(text, /Legal \+|\+ Legal/);
    assert.deepStrictEqual(index.checkDiagram(FAR).filter((f) => /Legal/.test(f.message ?? "")), []);
  });

  it("draws the union of two versions where the step loses or gains the lane in the middle", async () => {
    const index = await import("../dist/index.js");
    const three = FAR.replaceAll("S+F", "S+L+F");
    const lost = index.diffDiagrams(three, FAR);
    assert.match(index.diffText(lost), /lanes: S\+L\+F → S\+F/);
    // The lane in between keeps its place in the union, and the step is drawn in parts over Sales and Finance
    assert.match(index.renderDiff(three, FAR), /suiren-span-under[\s\S]*?data-lanes="S F"/);
    assert.match(index.renderDiff(FAR, three), /data-lanes="S L F"/);
  });

  it("lets the suggested lane order keep lanes apart that are written apart", async () => {
    const index = await import("../dist/index.js");
    assert.strictEqual(index.suggestLaneOrder(parse(FAR)).length, 3);
  });
});
