/**
 * Unit tests for parser.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { locate, parse } from "../dist/parser.js";
import { layout } from "../dist/layout.js";
import { richDiagram } from "./generators.js";

describe("parse", () => {
  describe("lane definitions", () => {
    it("parses simple lane definition", () => {
      const result = parse(`
        A = Customer
        B = Sales
      `);
      assert.strictEqual(result.lanes.length, 2);
      assert.deepStrictEqual(result.lanes[0], { alias: "A", displayName: "Customer" });
      assert.deepStrictEqual(result.lanes[1], { alias: "B", displayName: "Sales" });
    });

    it("parses lane with underscores in alias", () => {
      const result = parse(`
        my_lane = My Lane
      `);
      assert.strictEqual(result.lanes[0].alias, "my_lane");
    });

    it("parses lane with CJK display name", () => {
      const result = parse(`
        A = お客様
      `);
      assert.strictEqual(result.lanes[0].displayName, "お客様");
    });

    it("throws on duplicate lane alias", () => {
      assert.throws(
        () => parse(`
          A = Customer
          A = Another
        `),
        /Duplicate lane alias 'A'/
      );
    });
  });

  describe("flow definitions", () => {
    it("parses simple flow", () => {
      const result = parse(`
        A = Customer
        B = Sales
        A: Order --> B: Receive
      `);
      assert.strictEqual(result.nodes.length, 2);
      assert.strictEqual(result.edges.length, 1);
      assert.deepStrictEqual(result.edges[0], {
        from: "A:Order",
        to: "B:Receive",
        label: null,
      });
    });

    it("parses flow with label", () => {
      const result = parse(`
        A = Customer
        B = Sales
        A: Order --submit--> B: Receive
      `);
      assert.strictEqual(result.edges[0].label, "submit");
    });

    it("parses decision node", () => {
      const result = parse(`
        A = Customer
        A: Start --> A: <Decision>
      `);
      assert.strictEqual(result.nodes.length, 2);
      const decisionNode = result.nodes.find((n) => n.id === "A:Decision");
      assert.strictEqual(decisionNode.type, "decision");
      assert.strictEqual(decisionNode.label, "Decision");
    });

    it("parses branching from decision", () => {
      const result = parse(`
        A = Lane
        B = Other
        A: <Check> --Yes--> B: DoA
        A: <Check> --No--> B: DoB
      `);
      assert.strictEqual(result.nodes.length, 3);
      assert.strictEqual(result.edges.length, 2);
      assert.strictEqual(result.edges[0].label, "Yes");
      assert.strictEqual(result.edges[1].label, "No");
    });

    it("reuses same node when referenced multiple times", () => {
      const result = parse(`
        A = Lane
        B = Other
        A: Start --> B: End
        A: Other --> B: End
      `);
      // End node should only appear once
      const endNodes = result.nodes.filter((n) => n.label === "End");
      assert.strictEqual(endNodes.length, 1);
    });
  });

  describe("comments and header", () => {
    it("ignores comments", () => {
      const result = parse(`
        # This is a comment
        A = Customer
        # Another comment
        B = Sales
      `);
      assert.strictEqual(result.lanes.length, 2);
    });

    it("handles optional swimlane header", () => {
      const result = parse(`
        swimlane
        A = Customer
        B = Sales
      `);
      assert.strictEqual(result.lanes.length, 2);
    });

    it("reads the orientation from the header (DD-043)", () => {
      assert.strictEqual(parse("swimlane horizontal\nA = Customer").orientation, "horizontal");
      assert.strictEqual(parse("Swimlane Vertical\nA = Customer").orientation, "vertical");
      assert.strictEqual(parse("swimlane\nA = Customer").orientation, undefined);
      assert.throws(() => parse("swimlane diagonal\nA = Customer"), /ParseError|Invalid|expected/);
    });

    it("handles case-insensitive header", () => {
      const result = parse(`
        SWIMLANE
        A = Customer
      `);
      assert.strictEqual(result.lanes.length, 1);
    });
  });

  describe("error handling", () => {
    it("throws on undefined lane in flow", () => {
      assert.throws(
        () => parse(`
          A = Customer
          X: Order --> A: Receive
        `),
        /Undefined lane alias 'X'/
      );
    });

    it("throws on invalid syntax", () => {
      assert.throws(
        () => parse(`
          A = Customer
          this is invalid
        `),
        /Invalid syntax/
      );
    });

    it("throws when no lanes defined", () => {
      assert.throws(
        () => parse(`
          # Just a comment
        `),
        /No lane definitions found/
      );
    });

    it("includes line number in error", () => {
      try {
        parse(`
          A = Customer
          X: Order --> A: Receive
        `);
        assert.fail("Should have thrown");
      } catch (e) {
        assert.strictEqual(e.line, 3);
      }
    });
  });

  describe("CJK support", () => {
    it("parses Japanese node names", () => {
      const result = parse(`
        A = お客様
        B = 営業部
        A: 注文送信 --> B: 注文受付
      `);
      assert.strictEqual(result.nodes[0].label, "注文送信");
      assert.strictEqual(result.nodes[1].label, "注文受付");
    });

    it("parses Japanese edge labels", () => {
      const result = parse(`
        A = お客様
        A: 確認 --はい--> A: 完了
      `);
      assert.strictEqual(result.edges[0].label, "はい");
    });
  });
  describe("chained flows", () => {
    it("splits a chain into consecutive edges", () => {
      const result = parse(`
        A = Customer
        B = Sales
        C = Warehouse
        A: Order --> B: Receive --> C: Ship
      `);
      assert.deepStrictEqual(
        result.edges.map((e) => [e.from, e.to]),
        [
          ["A:Order", "B:Receive"],
          ["B:Receive", "C:Ship"],
        ]
      );
      assert.strictEqual(result.nodes.length, 3);
    });

    it("keeps each label on its own arrow", () => {
      const result = parse(`
        S = Sales
        W = Warehouse
        S: <Check> --No--> S: Notify --> W: Pick
      `);
      assert.deepStrictEqual(
        result.edges.map((e) => e.label),
        ["No", null]
      );
    });

    it("parses the merge example from docs/DSL.md", () => {
      const result = parse(`
        S = Sales
        W = Warehouse
        S: <Check> --Yes--> W: Pick
        S: <Check> --No--> S: Notify --> W: Pick  # merges at Pick
      `);
      assert.strictEqual(result.nodes.length, 3);
      assert.strictEqual(result.edges.filter((e) => e.to === "W:Pick").length, 2);
    });

    it("reports a missing node after an arrow", () => {
      assert.throws(
        () => parse(`
          S = Sales
          S: A -->
        `),
        /Missing node/
      );
    });
  });

  describe("inline comments", () => {
    it("ignores text after ' # '", () => {
      const result = parse(`
        S = Sales # the sales team
        S: A --> S: B # done
      `);
      assert.strictEqual(result.lanes[0].displayName, "Sales");
      assert.strictEqual(result.nodes[1].label, "B");
    });

    it("keeps '#' that is part of a name", () => {
      const result = parse(`
        S = Sales
        S: Item #1 --> S: C#
      `);
      assert.deepStrictEqual(
        result.nodes.map((n) => n.label),
        ["Item #1", "C#"]
      );
    });

    it("ignores comment lines without a space after '#'", () => {
      const result = parse(`
        #comment
        S = Sales
      `);
      assert.strictEqual(result.lanes.length, 1);
    });
  });

  describe("standalone nodes", () => {
    it("declares a node without edges", () => {
      const result = parse(`
        S = Sales
        S: Alone
      `);
      assert.deepStrictEqual(result.nodes, [
        { id: "S:Alone", lane: "S", label: "Alone", type: "normal" },
      ]);
      assert.strictEqual(result.edges.length, 0);
    });

    it("declares a decision node", () => {
      const result = parse(`
        S = Sales
        S: <Approve?>
      `);
      assert.strictEqual(result.nodes[0].type, "decision");
    });

    it("lays out isolated nodes", () => {
      const result = layout(
        parse(`
          S = Sales
          W = Warehouse
          S: Alone
          W: Also Alone
        `)
      );
      assert.strictEqual(result.nodes.length, 2);
    });
  });

  describe("node identity", () => {
    it("lets the decision form win over the plain form", () => {
      const result = parse(`
        S = Sales
        S: Check --> S: Next
        S: <Check> --Yes--> S: Other
      `);
      const check = result.nodes.filter((n) => n.label === "Check");
      assert.strictEqual(check.length, 1);
      assert.strictEqual(check[0].type, "decision");
    });

    it("keeps one copy of identical edges", () => {
      const result = parse(`
        S = Sales
        S: A --> S: B
        S: A --> S: B
        S: A --Again--> S: B
      `);
      assert.strictEqual(result.edges.length, 2);
    });
  });

  describe("node shapes", () => {
    const shapes = [
      ["(Start)", "start", "Start"],
      ["((End))", "end", "End"],
      ["[= Fork =]", "parallel", "Fork"],
      ["[[ Sub ]]", "subprocess", "Sub"],
      ["[(DB)]", "datastore", "DB"],
      ["[/Doc/]", "document", "Doc"],
      ["<Check>", "decision", "Check"],
    ];
    for (const [written, type, label] of shapes) {
      it(`parses ${written} as ${type}`, () => {
        const result = parse(`
          S = Sales
          S: ${written} --> S: Next
        `);
        assert.deepStrictEqual(result.nodes[0], { id: `S:${label}`, lane: "S", label, type });
      });
    }

    it("lets a shaped reference turn a plain node into that shape", () => {
      const result = parse(`
        S = Sales
        S: Receive --> S: Archive
        S: Archive --> S: ((Archive))
      `);
      assert.strictEqual(result.nodes.find((n) => n.label === "Archive").type, "end");
    });

    it("rejects two different shapes for one node", () => {
      assert.throws(
        () => parse(`
          S = Sales
          S: <Check> --> S: Next
          S: [(Check)] --> S: Other
        `),
        /used as both decision and datastore/
      );
    });

    it("accepts parentheses inside a longer name", () => {
      const result = parse(`
        S = Sales
        S: Review (optional) --> S: Done
      `);
      assert.strictEqual(result.nodes[0].label, "Review (optional)");
      assert.strictEqual(result.nodes[0].type, "normal");
    });
  });

  describe("links (DD-024)", () => {
    it("attaches a link target to a node", () => {
      const result = parse("A = Lane\nA: [[ Repair ]] --> A: ((Done))\nlink A: [[Repair]] = repair.svg");
      assert.strictEqual(result.nodes[0].link, "repair.svg");
      assert.strictEqual(result.nodes[0].type, "subprocess");
      assert.strictEqual(result.nodes[1].link, undefined);
      assert.ok(!("link" in result.nodes[1]));
    });

    it("may come before the flow and declares the node", () => {
      const result = parse("A = Lane\nlink A: Start = https://example.com/a?b=c#d\nA: Start --> A: End");
      assert.strictEqual(result.nodes.length, 2);
      assert.strictEqual(result.nodes[0].link, "https://example.com/a?b=c#d");
    });

    it("takes the last token as the target, so names may contain '='", () => {
      const result = parse("A = Lane\nlink A: x = y = ../other/z.svg");
      assert.strictEqual(result.nodes[0].label, "x = y");
      assert.strictEqual(result.nodes[0].link, "../other/z.svg");
    });

    it("accepts fragments, mailto, and CJK paths", () => {
      const result = parse("A = Lane\nlink A: P = #top\nlink A: Q = mailto:a@example.com\nlink A: 修理 = 修理.svg");
      assert.deepStrictEqual(result.nodes.map((n) => n.link), ["#top", "mailto:a@example.com", "修理.svg"]);
    });

    it("rejects script and other schemes", () => {
      for (const target of ["javascript:alert(1)", "JavaScript:x", "data:text/html,x", "vbscript:x"]) {
        assert.throws(() => parse(`A = Lane\nlink A: X = ${target}`), (e) => {
          assert.strictEqual(e.type, "ParseError");
          assert.strictEqual(e.line, 2);
          assert.strictEqual(e.column, 13);
          return true;
        });
      }
    });

    it("rejects two different targets for one node", () => {
      assert.throws(
        () => parse("A = Lane\nlink A: X = a.svg\nlink A: X = b.svg"),
        /already links to 'a.svg'/
      );
      assert.strictEqual(parse("A = Lane\nlink A: X = a.svg\nlink A: X = a.svg").nodes[0].link, "a.svg");
    });

    it("reports undefined lanes in link lines", () => {
      assert.throws(() => parse("A = Lane\nlink B: X = a.svg"), /Undefined lane alias 'B'/);
    });

    it("leaves a lane named 'link' usable", () => {
      const result = parse("link = Links\nlink: Step --> link: Next");
      assert.strictEqual(result.lanes[0].alias, "link");
      assert.strictEqual(result.edges.length, 1);
    });
  });

  describe("error positions", () => {
    it("reports the column of an undefined lane alias", () => {
      try {
        parse(`
S = Sales
S: Order --> X: Receive
`);
        assert.fail("Should have thrown");
      } catch (e) {
        assert.strictEqual(e.line, 3);
        assert.strictEqual(e.column, 14);
      }
    });

    it("rejects non-ASCII lane aliases, and says what to write instead (DD-065)", () => {
      assert.throws(() => parse("客 = お客様"), /Invalid lane alias '客': an alias takes half-width letters.*write 'S = お客様'/);
      assert.throws(() => parse("営業 部 ＝ 営業部"), /Invalid lane alias '営業 部'/);
      assert.throws(() => parse("1st = First"), /Invalid lane alias '1st'/);
      // A line that is no lane at all stays what it was
      assert.throws(() => parse("A = Lane\nwhat is this"), /Invalid syntax: 'what is this'/);
    });

    it("accepts CRLF line endings", () => {
      const result = parse("S = Sales\r\nS: A --> S: B\r\n");
      assert.strictEqual(result.edges.length, 1);
      assert.strictEqual(result.nodes[1].label, "B");
    });
  });
  describe("error objects", () => {
    it("serialize to the documented structure", () => {
      try {
        parse("S = Sales\nS: A --> X: B");
        assert.fail("Should have thrown");
      } catch (e) {
        assert.strictEqual(e.name, "SwimlaneProcessingError");
        assert.deepStrictEqual(e.toJSON(), {
          type: "ParseError",
          message: "Undefined lane alias 'X' in node 'X: B'",
          line: 2,
          column: 10,
          details: { alias: "X" },
        });
      }
    });

    it("reports the column of an invalid line", () => {
      try {
        parse("S = Sales\n   what is this");
        assert.fail("Should have thrown");
      } catch (e) {
        assert.strictEqual(e.line, 2);
        assert.strictEqual(e.column, 4);
      }
    });
  });

  describe("lane carry-over (DD-047)", () => {
    const edges = (r) => r.edges.map((e) => `${e.from}>${e.to}${e.label ? `|${e.label}` : ""}`);

    it("puts a node without a lane in the lane of the node before it", () => {
      const r = parse("A = L\nB = M\nA: x --> y --> <ok?> --yes--> B: z --> w");
      assert.deepStrictEqual(edges(r), ["A:x>A:y", "A:y>A:ok?", "A:ok?>B:z|yes", "B:z>B:w"]);
      assert.strictEqual(r.nodes.find((n) => n.id === "A:ok?").type, "decision");
    });

    it("means the same as writing every lane", () => {
      const short = parse("A = L\nB = M\nA: x --> y --> B: z --> w");
      const long = parse("A = L\nB = M\nA: x --> A: y --> B: z --> B: w");
      assert.deepStrictEqual(short, long);
    });

    it("keeps names with colons that do not start with a lane alias", () => {
      const r = parse("A = L\nA: x --> Step 1: check --> 手順: 確認");
      assert.deepStrictEqual(r.nodes.map((n) => n.id), ["A:x", "A:Step 1: check", "A:手順: 確認"]);
    });

    it("still reads 'Word:' as a lane reference", () => {
      assert.throws(() => parse("A = L\nA: x --> Note: y"), /Undefined lane alias 'Note'/);
    });

    it("requires a lane for the first node of a line", () => {
      assert.throws(() => parse("A = L\nx --> A: y"), /Invalid node reference 'x'/);
    });
  });

  describe("lists (DD-047)", () => {
    const edges = (r) => r.edges.map((e) => `${e.from}>${e.to}${e.label ? `|${e.label}` : ""}`);
    const LANES = "P = Purchasing\nW = Warehouse\nK = Kitting\n";

    it("connects the node before and after a list to every member", () => {
      const r = parse(`${LANES}P: Order --> {\n  W: Bolt M4\n  Nut M4   # same lane as Bolt\n  P: Motor\n} --ready--> K: [= Kit =] --> K: Assemble`);
      assert.deepStrictEqual(edges(r), [
        "P:Order>W:Bolt M4", "W:Bolt M4>K:Kit|ready", "K:Kit>K:Assemble",
        "P:Order>W:Nut M4", "W:Nut M4>K:Kit|ready",
        "P:Order>P:Motor", "P:Motor>K:Kit|ready",
      ]);
      assert.strictEqual(r.nodes.find((n) => n.id === "K:Kit").type, "parallel");
    });

    it("means the same as one line per member", () => {
      const list = parse(`${LANES}P: Order --> {\n  W: a\n  b\n} --> K: Kit`);
      const lines = parse(`${LANES}P: Order --> W: a --> K: Kit\nP: Order --> W: b --> K: Kit`);
      assert.deepStrictEqual(list, lines);
    });

    it("takes the first member's lane from the node before the list", () => {
      const r = parse(`${LANES}W: Pick --> {\n  Bolt\n  Nut\n}`);
      assert.deepStrictEqual(edges(r), ["W:Pick>W:Bolt", "W:Pick>W:Nut"]);
    });

    it("allows fan-in lists, chains as members, a label into the list, comments, and blank lines", () => {
      const r = parse(`${LANES}{\n  # parts\n  W: Bolt --> Wash\n\n  P: Motor\n} --> K: Kit\nP: Order --late--> {\n  W: Rush\n}`);
      assert.deepStrictEqual(edges(r), ["W:Bolt>W:Wash", "W:Wash>K:Kit", "P:Motor>K:Kit", "P:Order>W:Rush|late"]);
    });

    it("reports list mistakes with their position", () => {
      const cases = [
        [`${LANES}P: Order --> {\n  W: a`, /not closed/, 4],
        [`${LANES}P: Order --> {\n}`, /Empty list/, 4],
        [`${LANES}}`, /without an open list/, 4],
        [`${LANES}P: Order --> {\n  W: a --> {`, /cannot be nested/, 5],
        [`${LANES}P: Order --> {\n  X = Lane`, /Only steps/, 5],
        [`${LANES}P: Order --> {\n  W: a\n} K: Kit`, /arrow after '}'/, 6],
        [`${LANES}P: Order --> { --> K: Kit`, /must end its line/, 4],
        [`${LANES}{\n  a\n}`, /first member of a list that no step leads into must name its lane/, 5],
        [`${LANES}P: Order --> {\n  --> W: a\n}`, /Missing node/, 5],
      ];
      for (const [source, message, line] of cases) {
        assert.throws(() => parse(source), (e) => message.test(e.message) && e.line === line, `${message}`);
      }
    });

    it("reports two arrows in a row before a list as it does without the list", () => {
      const head = "S = S\nT = T\n";
      const list = " {\n  T: A\n  T: B\n}\n";
      const cases = [
        ["S: X --> --> T: A\n", "3:10"],
        ["S: X -->\n", "3:6", /the text ends here/],
        [`S: X --> -->${list}`, "3:10"],
        [`S: X ..> ==>${list}`, "3:10"],
        [`S: X --- ---${list}`, "3:10"],
        [`S: X --> --yes-->${list}`, "3:10"],
        [`S: X -->\nT: Y --> -->${list}`, "4:10"],
      ];
      for (const [source, place, message = /Missing node before or after an arrow/] of cases) {
        assert.throws(() => parse(head + source), (e) => message.test(e.message) && (`${e.line}:${e.column}` === place || assert.fail(`${source}: ${e.line}:${e.column}`)), source);
      }
    });

    it("keeps names that only contain braces", () => {
      const r = parse("A = L\nA: config {x} --> A: {draft}");
      assert.deepStrictEqual(r.nodes.map((n) => n.label), ["config {x}", "{draft}"]);
    });
  });
});

describe("line kinds and legend (DD-048)", () => {
  const kinds = (source) => parse(`A = L\nB = M\n${source}`).edges.map((e) => [e.label, e.line ?? "solid", e.heads ?? "end"]);

  it("reads dotted, thick, headless, and two-way arrows, with labels", () => {
    assert.deepStrictEqual(kinds("A: a ..> B: b ==> A: c --- B: d <--> A: e"), [
      [null, "dotted", "end"], [null, "thick", "end"], [null, "solid", "none"], [null, "solid", "both"],
    ]);
    assert.deepStrictEqual(kinds("A: a ..info..> B: b ==go==> A: c --note--- B: d <..sync..> A: e <==swap==> B: f"), [
      ["info", "dotted", "end"], ["go", "thick", "end"], ["note", "solid", "none"], ["sync", "dotted", "both"], ["swap", "thick", "both"],
    ]);
  });

  it("leaves the defaults unwritten, so earlier results are unchanged", () => {
    const [edge] = parse("A = L\nA: a --yes--> A: b").edges;
    assert.deepStrictEqual(edge, { from: "A:a", to: "A:b", label: "yes" });
  });

  it("keeps arrows of different kinds between the same steps apart", () => {
    assert.strictEqual(parse("A = L\nA: a --> A: b\nA: a ..> A: b\nA: a --> A: b").edges.length, 2);
  });

  it("works in lists and with the same-lane shorthand", () => {
    const r = parse("A = L\nB = M\nA: a ..> {\n  b\n  B: c\n} ==> B: d");
    assert.deepStrictEqual(r.edges.map((e) => `${e.from}>${e.to}:${e.line}`), ["A:a>A:b:dotted", "A:b>B:d:thick", "A:a>B:c:dotted", "B:c>B:d:thick"]);
  });

  it("reads legend lines", () => {
    const r = parse("A = L\nA: a --> A: b\nlegend ..> = Information\nlegend <==> = Material, both ways\nlegend --- = Record");
    assert.deepStrictEqual(r.legend, [
      { line: "dotted", heads: "end", text: "Information" },
      { line: "thick", heads: "both", text: "Material, both ways" },
      { line: "solid", heads: "none", text: "Record" },
    ]);
    assert.strictEqual(parse("A = L\nA: a").legend, undefined);
    assert.throws(() => parse("A = L\nlegend --x--> = y"), (e) => /Invalid legend arrow/.test(e.message) && e.line === 2);
    assert.throws(() => parse("A = L\nlegend => = y"), /Invalid legend arrow/);
  });

  it("tells a legend line without its meaning, and reads every other line as before", () => {
    // An arrow and "=" with nothing after them that shows
    for (const line of ["legend --> =", "legend ==> =", "legend ==>=", "legend <==> = \u200b", "legend ..> ＝ \u200b\u2060 "]) {
      assert.throws(() => parse(`A = L\n${line}\nA: a`), (e) => /Expected the meaning of the arrow after '='/.test(e.message) && e.line === 2 && e.column === 1, line);
    }
    // A meaning may begin with "=", and may be "="
    assert.deepStrictEqual(parse("A = L\nA: a\nlegend -->==\nlegend ==> = =>").legend, [
      { line: "solid", heads: "end", text: "=" },
      { line: "thick", heads: "end", text: "=>" },
    ]);
    // No arrow before the "=": the arrow is what is wrong
    assert.throws(() => parse("A = L\nlegend =>=="), /Invalid legend arrow '=>'/);
    // A lane may be called legend
    assert.deepStrictEqual(parse("legend = Legal\nlegend: a").lanes, [{ alias: "legend", displayName: "Legal" }]);
  });
});

describe("locate (DD-053)", () => {
  it("finds lane definitions and the first mention of every node, in parse order", async () => {
    const source = [
      "swimlane",
      "A = One",
      "  B = Two # indented",
      "# a comment",
      "A: (Start) --> B: <Ok?> --yes--> Next",
      "B: <Ok?> --> {",
      "  X1",
      "  A: X2",
      "} --> A: ((End))",
      "link B: Far = x.svg",
      "A: Start --> B: Next",
    ].join("\n");
    const located = locate(source);
    assert.deepStrictEqual(located.lanes, [
      { alias: "A", line: 2, column: 1 },
      { alias: "B", line: 3, column: 3 },
    ]);
    assert.deepStrictEqual(located.nodes, [
      { id: "A:Start", line: 5, column: 1 },
      { id: "B:Ok?", line: 5, column: 16 },
      { id: "B:Next", line: 5, column: 34 },
      { id: "B:X1", line: 7, column: 3 },
      { id: "A:End", line: 9, column: 7 },
      { id: "A:X2", line: 8, column: 3 },
      { id: "B:Far", line: 10, column: 6 },
    ]);
    // Same order as parse, which it does not change
    assert.deepStrictEqual(located.nodes.map((n) => n.id), parse(source).nodes.map((n) => n.id));
  });

  it("throws the same errors as parse", async () => {
    assert.throws(() => locate("A = One\nQ: x"), /Undefined lane alias 'Q'/);
  });
});

describe("locate: every mention (DD-055)", () => {
  it("lists every place a step is written, once each, in source order", async () => {
    const source = "A = One\nB = Two\nA: (S) --> B: <Ok?> --yes--> Next\nB: <Ok?> --> {\n  X1\n  A: X2\n} --> A: ((End))\nlink B: Far = x.svg\nA: S --> B: Next";
    assert.deepStrictEqual(
      locate(source).mentions.map((m) => `${m.line}:${m.column} ${m.id}`),
      ["3:1 A:S", "3:12 B:Ok?", "3:30 B:Next", "4:1 B:Ok?", "5:3 B:X1", "6:3 A:X2", "7:7 A:End", "8:6 B:Far", "9:1 A:S", "9:10 B:Next"]
    );
  });
});

describe("link lines and steps named like them (DD-073)", () => {
  it("takes a step whose name starts with the word link as a step, in a list too", () => {
    const parsed = parse("A = One\nA: (S) --> {\n  link budget\n  link to the plan\n} --> A: ((E))\nA: link later");
    assert.deepStrictEqual(parsed.nodes.map((n) => n.label), ["S", "link budget", "E", "link to the plan", "link later"]);
    assert.ok(parsed.nodes.every((n) => n.link === undefined));
  });

  it("refuses a link line among the members of a list", () => {
    assert.throws(() => parse("A = One\nA: (S) --> {\n  link A: S = x.svg\n} --> A: ((E))"), /Only steps can be listed between '\{' and '\}'/);
  });

  it("reads the target as the last word, around an equals sign with or without spaces", () => {
    for (const line of ["link A: S = x.svg", "link A: S=x.svg", "link A: S ＝ x.svg", "link   A: S   =   x.svg", "link A: (S) =x.svg"]) {
      assert.strictEqual(parse(`A = One\nA: (S) --> A: ((E))\n${line}`).nodes[0].link, "x.svg", line);
    }
    // A name may hold an equals sign: the last one before the target counts
    const named = parse("A = One\nA: a = b --> A: ((E))\nlink A: a = b = https://example.com/?q=1");
    assert.deepStrictEqual([named.nodes[0].label, named.nodes[0].link], ["a = b", "https://example.com/?q=1"]);
  });
});

describe("locate: where the name itself is written (DD-070)", () => {
  /** The text of the name at every mention, with what is known about its lane */
  const names = (source) => {
    const lines = source.split(/\r?\n/);
    return locate(source).mentions.map((m) => `${lines[m.line - 1].slice(m.nameColumn - 1, m.nameEndColumn - 1)}${m.laneWritten ? "" : " (carried)"}`);
  };

  it("gives the name past the lane and the markers of every shape", () => {
    const shapes = ["Name", "<Name>", "(Name)", "((Name))", "[= Name =]", "[[ Name ]]", "[(Name)]", "[/Name/]", "[@ Name @]", "[> Name >]", "(  Name  )", "[[Name]]"];
    for (const shape of shapes) {
      const source = `A = One\nA: (S) --> A:   ${shape}  # note\nA: (S) --> ${shape}`;
      assert.deepStrictEqual(names(source), ["S", "Name", "S", "Name (carried)"], shape);
      const [, first, , second] = locate(source).mentions;
      assert.deepStrictEqual([first.column, first.nameColumn - first.column, second.nameColumn - second.column], [12, 5 + shape.indexOf("Name"), shape.indexOf("Name")], shape);
    }
  });

  it("keeps spaces inside a name, and finds names in lists, link lines, and after a full-width colon", () => {
    const source = "A = 受付\nShip = Shipping\nA: (開始) --> Ship：[= Ship =] --> {\n  [[ 検品  全数 ]]\n  A: 梱包 --> 発送\n} --> A: (( 完了 ))\nlink Ship: [[検品  全数]] = x.svg\n  Ship :   Ship";
    assert.deepStrictEqual(names(source), ["開始", "Ship", "検品  全数 (carried)", "梱包", "発送 (carried)", "完了", "検品  全数", "Ship"]);
    // The alias stands at the mention's column where the lane is written
    const lines = source.split("\n");
    for (const m of locate(source).mentions.filter((x) => x.laneWritten)) {
      const alias = m.id.slice(0, m.id.indexOf(":"));
      assert.strictEqual(lines[m.line - 1].slice(m.column - 1, m.column - 1 + alias.length), alias, `${m.line}:${m.column}`);
    }
  });

  it("gives the node's label at every mention of random diagrams, hostile names too", () => {
    let mentions = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { source } = richDiagram(seed, { hostile: seed % 2 === 0 });
      const lines = source.split(/\r?\n/);
      for (const m of locate(source).mentions) {
        // Control characters are read as spaces (DD-059), one for one
        const written = lines[m.line - 1].slice(m.nameColumn - 1, m.nameEndColumn - 1).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029]/g, " ");
        assert.strictEqual(written, m.id.slice(m.id.indexOf(":") + 1), `richDiagram(${seed}) ${m.line}:${m.column}`);
        mentions++;
      }
    }
    assert.ok(mentions > 1500, `${mentions} mentions`);
  });
});

describe("characters that come along with pasted text (DD-059)", () => {
  it("reads control characters and line separators as spaces", () => {
    for (const c of ["\u0000", "\u0008", "\u000B", "\u000C", "\u001F", "\u007F", "\u0085", "\u2028", "\u2029"]) {
      const parsed = parse(`A = Sales${c}East\nA: Check${c}stock --re${c}try--> A: Ship`);
      const code = `U+${c.codePointAt(0).toString(16)}`;
      assert.strictEqual(parsed.lanes[0].displayName, "Sales East", code);
      assert.deepStrictEqual(parsed.nodes.map((n) => n.label), ["Check stock", "Ship"], code);
      assert.strictEqual(parsed.edges[0].label, "re try", code);
    }
  });

  it("keeps a name the same node whether written with a space or with such a character", () => {
    const parsed = parse("A = L\nA: Check stock --> A: Ship\nA: Check\u000Bstock --> A: Pack");
    assert.strictEqual(parsed.nodes.length, 3);
  });

  it("keeps columns where they are", () => {
    const error = (source) => {
      try {
        parse(source);
      } catch (e) {
        return `${e.line}:${e.column}`;
      }
      return "no error";
    };
    assert.strictEqual(error("A = L\nA: x\u000B\u000B --> Q: y"), error("A = L\nA: x   --> Q: y"));
    assert.strictEqual(error("A = L\nA: x\u2028 --> Q: y"), "2:11");
  });
});

describe("syntax typed with a Japanese input method (DD-065)", () => {
  const head = "A = 受付\nB = 倉庫\n";
  /** What a source parses to, without the arrows' spelling */
  const same = (wide, narrow) => assert.deepStrictEqual(parse(head + wide), parse(head + narrow), wide);

  it("reads arrows typed in full width as the half-width ones", () => {
    same("A: 受付 ーー＞ B: 出荷", "A: 受付 --> B: 出荷");
    same("A: 受付 －－＞ B: 出荷", "A: 受付 --> B: 出荷");
    same("A: 受付 ーー> B: 出荷", "A: 受付 --> B: 出荷");
    same("A: 受付 --＞ B: 出荷", "A: 受付 --> B: 出荷");
    same("A: 受付 ＝＝＞ B: 出荷", "A: 受付 ==> B: 出荷");
    same("A: 受付 。。＞ B: 出荷", "A: 受付 ..> B: 出荷");
    same("A: 受付 ．．＞ B: 出荷", "A: 受付 ..> B: 出荷");
    same("A: 受付 ＜ーー＞ B: 出荷", "A: 受付 <--> B: 出荷");
    same("A: 受付 ーーー B: [(台帳)]", "A: 受付 --- B: [(台帳)]");
    same("A: 受付 ーー＞ B: 検品 ーー＞ B: 出荷 ＝＝＞ A: 完了", "A: 受付 --> B: 検品 --> B: 出荷 ==> A: 完了");
  });

  it("reads labeled arrows, also where the label ends in kana", () => {
    same("A: 受付 ーーはいーー＞ B: 出荷", "A: 受付 --はい--> B: 出荷");
    same("A: 受付 ーーエラーーー＞ B: 出荷", "A: 受付 --エラー--> B: 出荷");
    same("A: 受付 －－いいえ－－＞ B: 出荷", "A: 受付 --いいえ--> B: 出荷");
    same("A: 受付 ＝＝主な流れ＝＝＞ B: 出荷", "A: 受付 ==主な流れ==> B: 出荷");
    same("A: 受付 。。情報。。＞ B: 出荷", "A: 受付 ..情報..> B: 出荷");
    same("A: 受付 ＜ーー往復ーー＞ B: 出荷", "A: 受付 <--往復--> B: 出荷");
    same("A: 受付 ーー添付ーーー B: [(台帳)]", "A: 受付 --添付--- B: [(台帳)]");
    // The closing typed in full width after a half-width opening
    same("A: 受付 --はいーー＞ B: 出荷", "A: 受付 --はい--> B: 出荷");
    // An opening in full width takes a closing in full width: this is a name with a dash in it
    assert.deepStrictEqual(parse(head + "A: 受付 ーーはい--> B: 出荷").nodes.map((n) => n.label), ["受付 ーーはい", "出荷"]);
  });

  it("keeps a long vowel mark with the word it ends", () => {
    same("A: サーバー ーー＞ B: キー", "A: サーバー --> B: キー");
    same("A: コピー ーーエラーーー＞ B: キー", "A: コピー --エラー--> B: キー");
    // Right after kana the marks are read as part of the name: nobody can
    // tell サーバー and a short arrow from サーバ and a long one
    assert.deepStrictEqual(parse(head + "A: サーバーーー＞ B: 出荷").nodes.map((n) => n.label), ["サーバーーー＞ B: 出荷"]);
    assert.deepStrictEqual(parse(head + "A: サーバー-> B: 出荷").nodes.map((n) => n.label), ["サーバー-> B: 出荷"]);
    // Half-width arrows after such a word were arrows before and are now
    same("A: エラー--> B: 出荷", "A: エラー --> B: 出荷");
  });

  it("leaves the columns where they are", () => {
    const wide = locate(head + "A: 受付 ーーはいーー＞ B: 出荷 ーー＞ A: 完了");
    const narrow = locate(head + "A: 受付 --はい--> B: 出荷 --> A: 完了");
    assert.deepStrictEqual(wide, narrow);
    // And an error behind a full-width arrow points to its own column
    assert.throws(() => parse(head + "A: 受付 ーー＞ X: 出荷"), (e) => e.line === 3 && e.column === 11);
  });

  it("reads a full-width colon after a lane's alias, and only there", () => {
    same("A：受付 --> B： 出荷", "A: 受付 --> B: 出荷");
    same("B：検品", "B: 検品");
    // After anything else it is part of a name
    assert.deepStrictEqual(parse(head + "A: 受付 --> 注意：高温").nodes.map((n) => n.id), ["A:受付", "A:注意：高温"]);
    assert.deepStrictEqual(parse(head + "A: 受付 --> PC：設定").nodes.map((n) => n.id), ["A:受付", "A:PC：設定"]);
  });

  it("reads ＃ as a comment, ＝ in a lane, a legend, and a link, and ｛ ｝ around a list", () => {
    same("＃ 受注の流れ\nA: 受付 ＃ 窓口\nA: 受付 --> B: 出荷", "A: 受付\nA: 受付 --> B: 出荷");
    assert.deepStrictEqual(parse("A ＝ 受付\nB＝倉庫\nA: x --> B: y"), parse("A = 受付\nB = 倉庫\nA: x --> B: y"));
    same("legend ーー＞ ＝ 物の流れ\nA: x ーー＞ B: y", "legend --> = 物の流れ\nA: x --> B: y");
    same("link A: 受付 ＝ other.swim\nA: 受付", "link A: 受付 = other.swim\nA: 受付");
    same("A: 受付 ーー＞ ｛\n  B: 梱包\n  B: 検品\n｝ ーー＞ A: 完了", "A: 受付 --> {\n  B: 梱包\n  B: 検品\n} --> A: 完了");
  });

  it("leaves names alone that hold such characters", () => {
    // "――" is the Japanese dash: with a half-width arrow later on the line it opens no label
    for (const name of ["えーーと", "注文（至急）＝特急", "A＞B の比較", "手順 ーー 補足", "検査 ―― 再確認", "検査 ――＞ 再確認", "数量。。確認", "＃1 の件", "｛仮｝"]) {
      const result = parse(`${head}A: 開始 --> ${name} --> B: 終了`);
      assert.deepStrictEqual(result.nodes.map((n) => n.label), ["開始", name, "終了"], name);
    }
  });

  it("says what to write for a lane's alias in full width", () => {
    assert.throws(() => parse(head + "Ａ: 受付 --> B: 出荷"), /Invalid node reference 'Ａ: 受付' \(expected 'LANE: Node Name', the lane's alias in half-width letters\)/);
  });

  it("reads the same whether the arrows of a random diagram are typed in half or full width", () => {
    // The parser's own arrows, typed with the input method left on
    const ARROW = /(<)?(?:(-->)|(---)|(\.\.>)|(==>)|--(?![->])(.+?)(-->|---)|\.\.(?![.>])(.+?)\.\.>|==(?![=>])(.+?)==>)/g;
    const widen = (text) => Array.from(text, (c) => ({ "-": "ー", ">": "＞", "<": "＜", "=": "＝", ".": "。" })[c] ?? c).join("");
    let arrows = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { source } = richDiagram(seed);
      const wide = source
        .split("\n")
        .map((line) =>
          line.replace(ARROW, (token, both, ...rest) => {
            const offset = rest[rest.length - 2];
            // Between spaces, as the generator writes them
            if (line[offset - 1] !== " " || line[offset + token.length] !== " ") return token;
            const label = rest[4] ?? rest[6] ?? rest[7];
            arrows++;
            if (label === undefined) return widen(token);
            const opening = token.slice(0, token.indexOf(label));
            return widen(opening) + label + widen(token.slice(opening.length + label.length));
          })
        )
        .join("\n");
      assert.notStrictEqual(wide, source);
      assert.deepStrictEqual(parse(wide), parse(source), `richDiagram(${seed})`);
      assert.deepStrictEqual(locate(wide), locate(source), `richDiagram(${seed})`);
    }
    assert.ok(arrows > 500, `${arrows} arrows widened`);
  });
});

describe("phases (DD-075)", () => {
  const SOURCE = ["A = Sales", "B = Stock", "A: (Order)", "phase Plan  # the first days", "A: Order --> A: Check --> B: Reserve", "phase Do", "B: Reserve --> B: Pick --> A: Bill", "phase Plan", "A: Check --> A: Ask again"].join("\n");

  it("gives a step the phase under which it is first written", () => {
    const result = parse(SOURCE);
    assert.deepStrictEqual(result.phases, [{ name: "Plan" }, { name: "Do" }]);
    assert.deepStrictEqual(
      result.nodes.map((n) => [n.label, n.phase]),
      [["Order", undefined], ["Check", "Plan"], ["Reserve", "Plan"], ["Pick", "Do"], ["Bill", "Do"], ["Ask again", "Plan"]]
    );
    // A step written above the first phase has no phase at all, not an empty one
    assert.ok(!("phase" in result.nodes[0]));
  });

  it("leaves a diagram without phase lines as it was", () => {
    const result = parse("A = Sales\nA: Order --> A: Check");
    assert.ok(!("phases" in result));
    assert.deepStrictEqual(Object.keys(result.nodes[0]), ["id", "lane", "label", "type"]);
    assert.deepStrictEqual(locate("A = Sales\nA: Order").phases, []);
  });

  it("tells where every phase line is, also the ones that go on with a phase", () => {
    assert.deepStrictEqual(locate(SOURCE).phases, [
      { name: "Plan", line: 4, column: 1 },
      { name: "Do", line: 6, column: 1 },
      { name: "Plan", line: 8, column: 1 },
    ]);
    assert.deepStrictEqual(locate("A = a\n   phase　起案").phases, [{ name: "起案", line: 2, column: 4 }]);
  });

  it("takes everything after the word as the name", () => {
    const names = (line) => parse(`A = a\n${line}\nA: x`).phases.map((p) => p.name);
    assert.deepStrictEqual(names("phase Day 1: sub-ledgers"), ["Day 1: sub-ledgers"]);
    assert.deepStrictEqual(names("phase Plan --> Do"), ["Plan --> Do"]);
    assert.deepStrictEqual(names("phase A = B"), ["A = B"]);
    assert.deepStrictEqual(names("phase   回付・審査   "), ["回付・審査"]);
    assert.deepStrictEqual(names("phase Item #1"), ["Item #1"]);
    assert.deepStrictEqual(names("phase Plan ＃ 注"), ["Plan"]);
    // A control character that came along with pasted text is a space (DD-059)
    assert.deepStrictEqual(names("phase\u000BPlan\u0001"), ["Plan"]);
  });

  it("keeps the word as a lane's alias before = and :", () => {
    const result = parse("phase = Phase\nphase: Check --> phase : Done\nphase Late\nphase: After");
    assert.deepStrictEqual(result.lanes, [{ alias: "phase", displayName: "Phase" }]);
    assert.deepStrictEqual(result.phases, [{ name: "Late" }]);
    assert.deepStrictEqual(result.nodes.map((n) => [n.id, n.phase]), [["phase:Check", undefined], ["phase:Done", undefined], ["phase:After", "Late"]]);
    assert.deepStrictEqual(parse("phase ＝ フェーズ\nphase：確認").nodes.map((n) => n.id), ["phase:確認"]);
  });

  it("needs a name", () => {
    for (const line of ["phase", "  phase   ", "phase  # nothing"]) {
      assert.throws(
        () => parse(`A = a\n${line}`),
        (e) => e.type === "ParseError" && /Expected a name after 'phase'/.test(e.message) && e.line === 2 && e.column === line.indexOf("phase") + 1
      );
    }
  });

  it("reads a line of a list as a member, also one that begins with the word", () => {
    // Lists are older than phases, and a part may be called "phase shifter"
    const result = parse("A = a\nphase One\nA: Kit --> {\n  phase shifter\n  Bolt\n} --> A: Done");
    assert.deepStrictEqual(result.phases, [{ name: "One" }]);
    assert.deepStrictEqual(result.nodes.map((n) => n.label), ["Kit", "phase shifter", "Done", "Bolt"]);
    assert.ok(result.nodes.every((n) => n.phase === "One"));
  });

  it("puts a step that stands alone on a line into the phase of that line, wherever it is written first", () => {
    // An end that several phases lead to: first written under the first of them
    const lines = ["A = a", "phase Review", "A: <ok?> --no--> A: ((Rejected))", "phase Decide", "A: <ok?> --yes--> A: <sign?> --no--> A: ((Rejected))", "phase Result", "A: <sign?> --yes--> A: ((Done))"];
    assert.strictEqual(parse(lines.join("\n")).nodes.find((n) => n.label === "Rejected").phase, "Review");
    const placed = parse([...lines, "A: ((Rejected))"].join("\n"));
    assert.deepStrictEqual(placed.nodes.map((n) => [n.label, n.phase]), [["ok?", "Review"], ["Rejected", "Result"], ["sign?", "Decide"], ["Done", "Result"]]);
    // Written without its shape, and before its first arrow, all the same
    assert.strictEqual(parse(["A = a", "phase Result", "A: Rejected", "phase Review", "A: <ok?> --no--> A: ((Rejected))"].join("\n")).nodes[0].phase, "Result");
    // Again under the same phase is no harm; under another one it is a mistake
    assert.strictEqual(parse([...lines, "A: ((Rejected))", "A: Rejected"].join("\n")).nodes[1].phase, "Result");
    assert.throws(
      () => parse([...lines, "A: ((Rejected))", "phase Decide", "  A: Rejected"].join("\n")),
      (e) => e.type === "ParseError" && e.line === 10 && e.column === 3 && /Node 'A: Rejected' stands alone under two phases \('Result' and 'Decide'\)/.test(e.message)
    );
    // Above the first phase line a step alone on its line is in no phase, as before
    assert.ok(!("phase" in parse("A = a\nA: Archive\nphase One\nA: x --> A: Archive").nodes[0]));
  });

  it("puts a step that only a link line names into the phase of that line", () => {
    const result = parse("A = a\nphase One\nA: x\nphase Two\nlink A: [[Detail]] = detail.svg\nlink A: x = x.svg");
    assert.deepStrictEqual(result.nodes.map((n) => [n.label, n.phase, n.link]), [["x", "One", "x.svg"], ["Detail", "Two", "detail.svg"]]);
  });

  it("reads phase lines among the other lines of rich random diagrams, without changing them", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const plain = parse(richDiagram(seed).source);
      const phased = parse(richDiagram(seed, { phases: true }).source);
      const without = { ...phased, nodes: phased.nodes.map(({ phase, ...node }) => node) };
      delete without.phases;
      assert.deepStrictEqual(without, plain, `seed ${seed}`);
      const used = new Set(phased.nodes.map((n) => n.phase).filter((p) => p !== undefined));
      for (const name of used) assert.ok(phased.phases.some((p) => p.name === name), `seed ${seed}: ${name}`);
    }
  });
});

describe("groups of lanes (DD-076)", () => {
  const LANES = "C = Customer\nS = Sales\nW = Warehouse\nT = Carrier\n";

  it("reads the lanes of a group and its name", () => {
    const result = parse(`${LANES}group S, W = Our company  # inside\nC: Order --> S: Take`);
    assert.deepStrictEqual(result.groups, [{ name: "Our company", lanes: ["S", "W"] }]);
    // The lanes themselves are as they were
    assert.deepStrictEqual(result.lanes.map((l) => Object.keys(l)), Array(4).fill(["alias", "displayName"]));
    // Several groups, one lane alone in a group, and any text as a name
    const more = parse(`${LANES}group T = 外部 = 運送\ngroup W,S = A, B & <C>`);
    assert.deepStrictEqual(more.groups, [{ name: "外部 = 運送", lanes: ["T"] }, { name: "A, B & <C>", lanes: ["S", "W"] }]);
  });

  it("leaves a diagram without group lines as it was", () => {
    const result = parse(`${LANES}C: Order --> S: Take`);
    assert.ok(!("groups" in result));
    assert.deepStrictEqual(locate(`${LANES}C: Order`).groups, []);
  });

  it("reads commas and the equals sign typed in full width (DD-065)", () => {
    assert.deepStrictEqual(parse(`${LANES}group S，W、T ＝ 自社`).groups, [{ name: "自社", lanes: ["S", "W", "T"] }]);
  });

  it("tells where the line and each alias on it are written", () => {
    assert.deepStrictEqual(locate(`${LANES}  group W ,  S = Our company`).groups, [
      { name: "Our company", line: 5, column: 3, lanes: [{ alias: "W", column: 9 }, { alias: "S", column: 14 }] },
    ]);
    // However many spaces follow the word
    assert.deepStrictEqual(locate(`${LANES}group   S,W = X`).groups[0].lanes, [{ alias: "S", column: 9 }, { alias: "W", column: 11 }]);
  });

  it("wants lanes that are defined, once each, in one group, and next to each other", () => {
    const fails = (lines, line, column, message) =>
      assert.throws(
        () => parse(`${LANES}${lines}`),
        (e) => e.type === "ParseError" && e.line === line && e.column === column && message.test(e.message),
        lines
      );
    fails("group S, Q = X", 5, 10, /Undefined lane alias 'Q' in a group/);
    fails("group S, W, S = X", 5, 13, /Lane 'S' is written twice in the group/);
    fails("group S = A\ngroup W, S = B", 6, 10, /Lane 'S' is in the group 'A' already; a lane can be in one group/);
    fails("group C, W, T = X", 5, 1, /The lanes of group 'X' are not next to each other: 'S' stands between 'C' and 'W'/);
    // The first lane in between is named, at the word of an indented line
    fails("  group C, T = X", 5, 3, /The lanes of group 'X' are not next to each other: 'S' stands between 'C' and 'T'/);
    // A lane defined later stands after the others, so a group above it cannot hold it
    fails("group T, L = X\nL = Late", 5, 10, /Undefined lane alias 'L'/);
    assert.deepStrictEqual(parse(`${LANES}L = Late\ngroup L, T = X`).groups, [{ name: "X", lanes: ["T", "L"] }]);
  });

  it("says how a group line is written when it is written another way", () => {
    for (const line of ["group S W = X", "group S, = X", "group Our company = S, W", "  group S; W = X"]) {
      assert.throws(
        () => parse(`${LANES}${line}`),
        (e) => e.type === "ParseError" && e.line === 5 && e.column === line.indexOf("group") + 1 && /Expected the aliases of lanes, separated by commas, after 'group' \(group A, B = Name\)/.test(e.message),
        line
      );
    }
  });

  it("says that the name of a group is missing", () => {
    for (const line of ["group S, W =", "group S, W =   # no name"]) {
      assert.throws(() => parse(`${LANES}${line}`), /Expected the name of the group after '=' \(group A, B = Name\)/, line);
    }
  });

  it("keeps the word as a lane's alias before = and :, and as a step's name in a list", () => {
    const result = parse("group = Group\ngroup: Check --> group : Done\ngroup: Kit --> {\n  group S = of parts\n}");
    assert.deepStrictEqual(result.lanes, [{ alias: "group", displayName: "Group" }]);
    assert.ok(!("groups" in result));
    assert.deepStrictEqual(result.nodes.map((n) => n.label), ["Check", "Done", "Kit", "group S = of parts"]);
    // A name with an arrow after the word is a flow line with a name the parser does not know
    assert.throws(() => parse(`${LANES}group S --> W: x = y`), /Invalid node reference 'group S'/);
    // Also where the label of the arrow holds the equals sign, as with any other word before an arrow
    assert.throws(() => parse(`${LANES}group S --a=b--> W: x`), /Invalid node reference 'group S'/);
  });
});

describe("notes on steps (DD-078)", () => {
  const LANES = "S = Sales\nW = Warehouse\n";

  it("reads the step and the text of a note line", () => {
    const result = parse(`${LANES}S: Receive order --> W: Pick\nnote S: Receive order = Within 3 business days  # a comment`);
    assert.deepStrictEqual(result.nodes[0], { id: "S:Receive order", lane: "S", label: "Receive order", type: "normal", notes: ["Within 3 business days"] });
    assert.ok(!("notes" in result.nodes[1]));
    // Japanese, the full-width equals sign and colon (DD-065), and any text after it, arrows too
    assert.deepStrictEqual(parse(`${LANES}note S：転入届 ＝ 本人確認書類、マイナンバーカード`).nodes[0].notes, ["本人確認書類、マイナンバーカード"]);
    assert.deepStrictEqual(parse(`${LANES}note S: A = a --> b <c> & "d"`).nodes[0].notes, ['a --> b <c> & "d"']);
  });

  it("begins the text at the first equals sign between spaces, else at the first equals sign", () => {
    const note = (line) => parse(`${LANES}${line}`).nodes.map((n) => [n.label, n.notes]);
    assert.deepStrictEqual(note("note S: Set x=1 = see the manual"), [["Set x=1", ["see the manual"]]]);
    assert.deepStrictEqual(note("note S: A = b = c"), [["A", ["b = c"]]]);
    assert.deepStrictEqual(note("note S: 受付＝3営業日以内"), [["受付", ["3営業日以内"]]]);
    assert.deepStrictEqual(note("note S: a=b=c"), [["a", ["b=c"]]]);
    // Full-width spaces count as spaces
    assert.deepStrictEqual(note("note S: x=1　＝　説明"), [["x=1", ["説明"]]]);
    // An equals sign with a space on one side only is not between spaces
    assert.deepStrictEqual(note("note S: a =b = c"), [["a =b", ["c"]]]);
    assert.deepStrictEqual(note("note S: a= b"), [["a", ["b"]]]);
  });

  it("keeps each note line as a paragraph, in order, the same text once", () => {
    const result = parse(`${LANES}note S: A = one\nW: B\nnote S: A = two\nnote S: A = one`);
    assert.deepStrictEqual(result.nodes[0].notes, ["one", "two"]);
  });

  it("treats the reference as a link line's: shapes optional, declares the step, a mention, a phase", () => {
    const source = `${LANES}phase P1\nnote S: [[Check]] = by hand\nphase P2\nS: Check --> W: Ship\nnote W: Ship = by noon`;
    const result = parse(source);
    assert.deepStrictEqual(
      result.nodes.map((n) => [n.label, n.type, n.phase, n.notes]),
      [["Check", "subprocess", "P1", ["by hand"]], ["Ship", "normal", "P2", ["by noon"]]]
    );
    const places = locate(source);
    assert.deepStrictEqual(places.nodes[0], { id: "S:Check", line: 4, column: 6 });
    assert.deepStrictEqual(
      places.mentions.filter((m) => m.line === 4 || m.line === 7),
      [
        { id: "S:Check", line: 4, column: 6, nameColumn: 11, nameEndColumn: 16, laneWritten: true },
        { id: "W:Ship", line: 7, column: 6, nameColumn: 9, nameEndColumn: 13, laneWritten: true },
      ]
    );
  });

  it("refuses a note line without text, without an equals sign, and on a fork/join bar", () => {
    const fails = (lines, line, column, message) =>
      assert.throws(
        () => parse(`${LANES}${lines}`),
        (e) => e.type === "ParseError" && e.line === line && e.column === column && message.test(e.message),
        lines
      );
    fails("note S: A =", 3, 11, /Expected the text of the note after '='/);
    fails("  note S: A ＝   # nothing", 3, 13, /Expected the text of the note after '='/);
    fails("note S: A", 3, 1, /Expected '=' and the text of the note after the step/);
    fails("note", 3, 1, /Expected a step and its note after 'note'/);
    fails("note Q: A = x", 3, 6, /Undefined lane alias 'Q'/);
    fails("note A = x", 3, 6, /Invalid node reference 'A'/);
    // A bar shows no text: wherever its shape is written, at the note line
    fails("S: [=Bar=]\n  note S: Bar = x", 4, 3, /'S: Bar' is a fork\/join bar, which shows no note/);
    fails("note S: Bar = x\nS: A --> S: [=Bar=]", 3, 1, /'S: Bar' is a fork\/join bar, which shows no note/);
    // At the first of its lines
    fails("note S: Bar = x\n  mark S: Bar\nS: A --> S: [=Bar=]", 3, 1, /'S: Bar' is a fork\/join bar, which shows no note/);
  });

  it("keeps the word as a lane's alias before = and :, a step in a list, and a flow line with an arrow", () => {
    const result = parse("note = Notes\nnote: Check --> note : Done\nnote: Kit --> {\n  note note: Kit = x\n}");
    assert.deepStrictEqual(result.lanes, [{ alias: "note", displayName: "Notes" }]);
    assert.deepStrictEqual(result.nodes.map((n) => n.label), ["Check", "Done", "Kit", "note note: Kit = x"]);
    assert.ok(result.nodes.every((n) => !("notes" in n)));
    assert.deepStrictEqual(parse("note  =  Notes").lanes, [{ alias: "note", displayName: "Notes" }]);
    // The colon in full width after spaces too (DD-065)
    assert.deepStrictEqual(parse("note = Notes\nnote  ：受付").nodes.map((n) => n.id), ["note:受付"]);
    assert.deepStrictEqual(parse("mark = M\nmark ：受付").nodes.map((n) => n.id), ["mark:受付"]);
    assert.throws(() => parse(`${LANES}note S: A --> W: B = x`), /Invalid node reference 'note S: A'/);
    assert.throws(() => parse(`${LANES}note S: A --> W: B`), /Invalid node reference 'note S: A'/);
  });

  it("leaves a diagram without note lines as it was", () => {
    assert.ok(parse(`${LANES}S: A --> W: B`).nodes.every((n) => !("notes" in n) && !("marked" in n)));
  });
});

describe("step numbers (DD-079)", () => {
  it("reads the word on the first line, in any order and case, once", () => {
    assert.strictEqual(parse("swimlane numbered\nS = Sales").numbered, true);
    const all = parse("Swimlane Horizontal SCREEN Numbered\nS = Sales");
    assert.deepStrictEqual([all.numbered, all.orientation, all.mode], [true, "horizontal", "screen"]);
    assert.ok(!("numbered" in parse("swimlane screen\nS = Sales")));
    assert.throws(
      () => parse("swimlane numbered screen numbered\nS = Sales"),
      (e) => e.line === 1 && e.column === 26 && /The first line names 'numbered' twice/.test(e.message)
    );
    // Only on the first line
    assert.throws(() => parse("S = Sales\nswimlane numbered"), /Invalid syntax/);
  });
});

describe("emphasis (DD-080)", () => {
  const LANES = "S = Sales\nW = Warehouse\n";

  it("marks a step, also twice, and declares it like a link line", () => {
    const source = `${LANES}phase P\nmark W: <Pick items?>\nS: Order --> W: Pick items?\nmark W: Pick items?`;
    const result = parse(source);
    assert.deepStrictEqual(result.nodes[0], { id: "W:Pick items?", lane: "W", label: "Pick items?", type: "decision", phase: "P", marked: true });
    assert.ok(!("marked" in result.nodes[1]));
    assert.deepStrictEqual(
      locate(source).mentions.filter((m) => m.line === 4 || m.line === 6).map((m) => [m.line, m.column, m.nameColumn, m.nameEndColumn]),
      [[4, 6, 10, 21], [6, 6, 9, 20]]
    );
    assert.strictEqual(parse(`${LANES}mark S：受付`).nodes[0].marked, true);
  });

  it("refuses a mark on a fork/join bar, a mark without a step, and keeps the word elsewhere", () => {
    assert.throws(() => parse(`${LANES}mark S: Bar\nS: A --> S: [=Bar=]`), (e) => e.line === 3 && e.column === 1 && /cannot be marked/.test(e.message));
    assert.throws(() => parse(`${LANES}mark`), (e) => e.line === 3 && /Expected a step after 'mark'/.test(e.message));
    assert.throws(() => parse(`${LANES}mark S: A --> W: B`), /Invalid node reference 'mark S: A'/);
    const result = parse("mark = Marketing\nmark: Plan --> mark: Launch --> {\n  mark mark: Plan\n}");
    assert.deepStrictEqual(result.lanes, [{ alias: "mark", displayName: "Marketing" }]);
    assert.deepStrictEqual(result.nodes.map((n) => [n.label, n.marked]), [["Plan", undefined], ["Launch", undefined], ["mark mark: Plan", undefined]]);
  });
});

describe("a visible title (DD-081)", () => {
  const LANES = "A = Office\nA: (In) --> A: Out\n";

  it("reads everything after the word as the title, anywhere outside a list, and tells where it is written", () => {
    const result = parse(`swimlane\n  title  Order processing: step 1 = done   # a comment\n${LANES}`);
    assert.strictEqual(result.title, "Order processing: step 1 = done");
    assert.deepStrictEqual(locate(`swimlane\n  title  Order processing\n${LANES}`).title, { line: 2, column: 3 });
    assert.strictEqual(parse(`${LANES}title 受付ーー＞出荷 ｛`).title, "受付ーー＞出荷 ｛");
    assert.deepStrictEqual(locate(`${LANES}title 受付から出荷まで`).title, { line: 3, column: 1 });
    // A tab or an ideographic space after the word
    assert.strictEqual(parse(`title\tTabbed\n${LANES}`).title, "Tabbed");
    assert.strictEqual(parse(`title　全角の空白\n${LANES}`).title, "全角の空白");
  });

  it("leaves a diagram without a title line as it was", () => {
    assert.ok(!("title" in parse(LANES)));
    assert.ok(!("title" in locate(LANES)));
  });

  it("keeps the word as a lane's alias before = and :, and as a step's name in a list", () => {
    const result = parse("title = Titles\nT＝Other\ntitle: Step --> title：Next --> {\n  title x\n  title: y\n}");
    assert.deepStrictEqual(result.lanes.map((l) => l.alias), ["title", "T"]);
    assert.ok(!("title" in result));
    assert.deepStrictEqual(result.nodes.map((n) => n.id), ["title:Step", "title:Next", "title:title x", "title:y"]);
    assert.deepStrictEqual(parse("title=Z\ntitle:a").lanes, [{ alias: "title", displayName: "Z" }]);
    // Also with the equals sign and the colon typed in full width (DD-065)
    assert.deepStrictEqual(parse("title ＝ 題名\ntitle ：手順").nodes.map((n) => n.id), ["title:手順"]);
    assert.ok(!("title" in parse("title ＝ 題名\ntitle ：手順")));
    // A word that only begins with it is no keyword
    assert.throws(() => parse(`titles Of the diagram\n${LANES}`), /Invalid syntax/);
  });

  it("refuses a second title, naming the line of the first, and a title without text", () => {
    assert.throws(
      () => parse(`title One\n${LANES}  title Two`),
      (e) => e.type === "ParseError" && e.line === 4 && e.column === 3 && /one title; it is written on line 1 already/.test(e.message) && e.details.line === 1
    );
    for (const source of [`title\n${LANES}`, `title   # nothing\n${LANES}`, `${LANES}  title  `]) {
      assert.throws(() => parse(source), (e) => e.type === "ParseError" && /Expected the text of the title after 'title'/.test(e.message) && e.column === source.split("\n")[e.line - 1].indexOf("title") + 1, source);
    }
  });

  it("changes nothing else that rich random diagrams hold", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const plain = parse(richDiagram(seed).source);
      const made = richDiagram(seed, { title: true });
      const titled = parse(made.source);
      const { title, ...rest } = titled;
      assert.deepStrictEqual(rest, plain, `seed ${seed}`);
      assert.strictEqual(title, made.title, `seed ${seed}`);
      // Hostile titles: control characters read as spaces, the rest kept
      const hostile = richDiagram(seed, { title: true, hostile: true });
      assert.strictEqual(parse(hostile.source).title.replace(/[\uFFFE\uFFFF]/g, "").trim(), hostile.title, `seed ${seed} (hostile)`);
    }
  });
});

describe("hints in the errors of lines of other notations (DD-083)", () => {
  const LANES = "C = Customer\nS = Sales";
  /** The error of a source, as the parts that must stay and the hint in parentheses after them */
  const error = (source) => {
    try {
      parse(source);
    } catch (e) {
      return e;
    }
    assert.fail(`parses: ${source}`);
  };
  const forms = [
    // A lane of another notation, with the names that the line gives
    ["lane B: Billing", "a lane is defined as 'B = Billing', and its steps are written 'B: Step'"],
    ["lane Billing", "a lane is defined as 'B = Billing'"],
    ["participant Billing", "a lane is defined as 'B = Billing'"],
    ["participant B as Billing", "a lane is defined as 'B = Billing'"],
    ['participant "Long name" as L', "a lane is defined as 'L = Long name'"],
    ['participant "Order desk"', "a lane is defined as 'O = Order desk'"],
    ["actor Customer", "a lane is defined as 'C = Customer'"],
    ["actor 顧客", "a lane is defined as 'L = 顧客'"],
    ["actor customer", "a lane is defined as 'C = customer'"],
    ["subgraph Warehouse", "a lane is defined as 'W = Warehouse'"],
    ["|Billing|", "a lane is defined as 'B = Billing'"],
    ["end", "'end' closes a subgraph of Mermaid; a lane is defined as 'S = Sales' and needs no end"],
    // The first line of another notation
    ["flowchart TD", "this is the first line of a Mermaid flowchart; a suiren diagram begins with 'swimlane' or with its lanes, 'S = Sales'"],
    ["graph LR", "this is the first line of a Mermaid flowchart"],
    ["sequenceDiagram", "this is the first line of a Mermaid sequence diagram"],
    ["stateDiagram-v2", "this is the first line of a Mermaid state diagram"],
    ["@startuml", "this is the first line of PlantUML"],
    // A word that the first line does not know
    ["swimlane LR", "the first line takes horizontal, vertical, document, screen, overview, numbered after 'swimlane'; for lanes as rows write 'swimlane horizontal'"],
    ["swimlane rl", "for lanes as rows write 'swimlane horizontal'"],
    ["swimlane TD", "lanes as columns, with the flow downward, are the default: 'swimlane' alone"],
    ["swimlane screen big", "the first line takes horizontal, vertical, document, screen, overview, numbered after 'swimlane')"],
    // A code fence
    ["```swimlane", "a code fence belongs to Markdown; a .swim file holds the diagram alone, without the fence"],
    ["````", "a code fence belongs to Markdown"],
    ["~~~ swimlane", "a code fence belongs to Markdown"],
    // Comment markers of other notations
    ["%% a comment", "a comment begins with '#'"],
    ["// a comment", "a comment begins with '#'"],
    ["' a comment", "a comment begins with '#'"],
    // An arrow of another notation with no step of this DSL before it
    ["C -> S: Order", "an arrow is '-->' between two steps, each with its lane: 'C: Order --> S: Receive'"],
    ["C->>S: Order", "an arrow is '-->' between two steps"],
    ["Order -> Paid", "an arrow is '-->' between two steps"],
    ["Order → Paid", "an arrow is '-->' between two steps"],
    ["Order -- Paid", "an arrow is '-->' between two steps"],
  ];

  for (const [line, hint] of forms) {
    it(`${line} → ${hint.slice(0, 40)}…`, () => {
      const atTop = /^(swimlane|flowchart|```)/.test(line);
      const e = error(atTop ? `${line}\n${LANES}` : `${LANES}\n  ${line}`);
      assert.strictEqual(e.type, "ParseError");
      assert.deepStrictEqual([e.line, e.column], atTop ? [1, 1] : [3, 3]);
      assert.deepStrictEqual(e.details, { line });
      assert.ok(e.message.startsWith(`Invalid syntax: '${line}' (`), e.message);
      assert.ok(e.message.endsWith(")"), e.message);
      assert.ok(e.message.includes(hint), `${e.message} has "${hint}"`);
    });
  }

  it("says where the first line's words belong when they stand later", () => {
    assert.match(error(`${LANES}\nswimlane horizontal`).message, /^Invalid syntax: 'swimlane horizontal' \('swimlane' and its words stand on the first line, with only comments before it\)$/);
  });

  it("adds nothing to a line it cannot tell, and keeps the hint of a lane alias that is not ASCII", () => {
    assert.strictEqual(error(`${LANES}\nwhat is this`).message, "Invalid syntax: 'what is this'");
    assert.strictEqual(error(`${LANES}\nlanes and more`).message, "Invalid syntax: 'lanes and more'");
    assert.match(error("顧 = 顧客").message, /^Invalid lane alias '顧'/);
  });
});

describe("the hint of a duplicate lane alias that was a line with '=>' (DD-084)", () => {
  const error = (source) => {
    try {
      parse(source);
    } catch (e) {
      return e;
    }
    assert.fail(`parses: ${source}`);
  };

  it("says that '=>' is no arrow, with the type, line, column, and details as before", () => {
    for (const [line, arrow] of [["C => S: Order", "=>"], ["C ==> S: Order", "==>"], ["C=>S:Order", "=>"]]) {
      const e = error(`C = Customer\nS = Sales\n  ${line}`);
      assert.strictEqual(e.type, "ParseError");
      assert.deepStrictEqual([e.line, e.column, e.details], [3, 3, { alias: "C" }]);
      assert.strictEqual(e.message, `Duplicate lane alias 'C' ('${arrow}' is no arrow; an arrow is '-->' between two steps, each with its lane: 'C: Order --> S: Receive')`, line);
    }
  });

  it("keeps the bare message for a plain duplicate", () => {
    for (const line of ["C = Other", "C = Orders > 10", "C = = x", "C = > 10", "C = > S", "C = >= 5 items"]) {
      const e = error(`C = Customer\n${line}`);
      assert.deepStrictEqual([e.type, e.message, e.line, e.column, e.details], ["ParseError", "Duplicate lane alias 'C'", 2, 1, { alias: "C" }], line);
    }
  });
});
