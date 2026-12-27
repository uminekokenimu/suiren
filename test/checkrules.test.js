/**
 * The check as a list of rules (DD-144): the order of the list, for each rule
 * a text on which it alone speaks, and each rule on facts written by hand,
 * without any text. What the rules say of texts is held by check.test.js.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { checkDiagram } from "../dist/index.js";
import { RULES } from "../dist/check.js";
import { factsOf } from "../dist/checkfacts.js";
import { readSource } from "../dist/parser.js";
import { sourceLines } from "../dist/helpers.js";

/** Facts of a diagram without anything in it, but for what is given */
const facts = (given) => ({
  source: "",
  lines: [],
  refs: [],
  broken: [],
  comments: [],
  arrows: [],
  ...Object.fromEntries(["arrowsOn", "laneName", "laneAt", "phaseAt", "nodeById", "nodeAt", "arrowsOut"].map((name) => [name, new Map()])),
  ...Object.fromEntries(["aliases", "namedLikeLane", "hasIn", "hasOut", "single"].map((name) => [name, new Set()])),
  ...given,
  result: { lanes: [], nodes: [], edges: [], ...given.result },
  locations: { lanes: [], nodes: [], edges: [], mentions: [], phases: [], groups: [], ...given.locations },
});
const lane = (alias, displayName) => ({ alias, displayName });
const step = (id, type = "normal", more = {}) => ({ id, lane: id.split(":")[0], label: id.slice(id.indexOf(":") + 1), type, ...more });
const edge = (from, to, label = null, more = {}) => ({ from, to, label, ...more });
const byId = (...nodes) => new Map(nodes.map((n) => [n.id, n]));
const at = (line, column) => ({ line, column });
const ref = (id, line, column, endColumn) => ({ id, line, column, endColumn });

/** Every rule in its order: its name, its kinds, a text on which it alone speaks, facts by hand, and what it finds in them */
const TABLE = [
  {
    name: "similar-names",
    kinds: ["similar-names"],
    alone: "A = L\nA: (Go) --> A: Pack --> A: ((End))\nA: (Go) --> A: ＰＡＣＫ --> A: ((End))",
    facts: { result: { nodes: [step("A:Pack"), step("B:pack"), step("A:pack")] }, nodeAt: new Map([["A:pack", at(7, 3)]]) },
    found: ["warning similar-names 7:3 A:Pack A:pack"],
  },
  {
    name: "variant-names",
    kinds: ["variant-names"],
    alone: "A = L\nA: (Go) --> A: サーバー --> A: ((End))\nA: (Go) --> A: サーバ --> A: ((End))",
    facts: { result: { nodes: ["A:Shipping", "A:Receive", "A:Recieve", "A:Shiping"].map((id) => step(id)) }, nodeAt: new Map([["A:Recieve", at(2, 1)], ["A:Shiping", at(1, 1)]]) },
    found: ["note variant-names 1:1 A:Shipping A:Shiping", "note variant-names 2:1 A:Receive A:Recieve"],
  },
  {
    name: "arrow-lanes",
    kinds: ["looks-like-arrow"],
    alone: "S = L\nC => S: Order\nC: (Go) --> C: ((End))\nS: (Begin) --> S: ((Stop))",
    facts: { result: { lanes: [lane("S", "Sales"), lane("C", "> S: Order"), lane("D", "> X: Order")] }, aliases: new Set(["S", "C", "D"]), laneAt: new Map([["C", at(2, 1)]]) },
    found: ["warning looks-like-arrow 2:1"],
  },
  {
    name: "empty-lanes",
    kinds: ["empty-lane"],
    alone: "A = L\nB = 倉庫\nA: (Go) --> A: ((End))",
    facts: { result: { lanes: ["A", "B", "C"].map((a) => lane(a, a)), nodes: [step("A:x", "normal", { lanes: ["A", "B"] })] }, laneAt: new Map([["C", at(3, 1)]]) },
    found: ["warning empty-lane 3:1"],
  },
  {
    name: "empty-phases",
    kinds: ["empty-phase"],
    alone: "A = L\nphase P\nphase Q\nA: (Go) --> A: ((End))",
    facts: {
      result: { nodes: [step("A:x", "normal", { phase: "P" })], phases: [{ name: "P" }, { name: "Q" }] },
      locations: { phases: [{ name: "P", ...at(1, 1) }, { name: "Q", ...at(3, 1) }] },
      refs: [ref("A:x", 2, 1, 5), ref("A:x", 4, 1, 5)],
      phaseAt: new Map([["Q", at(3, 1)]]),
    },
    found: ["warning empty-phase 3:1 A:x"],
  },
  {
    name: "similar-phases",
    kinds: ["similar-phases"],
    alone: "A = L\nphase P\nA: (Go)\nphase Ｐ\nA: ((End))\nA: (Go) --> A: ((End))",
    facts: { result: { phases: [{ name: "Plan" }, { name: "Do" }, { name: "plan" }] }, phaseAt: new Map([["plan", at(5, 1)]]) },
    found: ["warning similar-phases 5:1"],
  },
  {
    name: "syntax-in-names",
    kinds: ["looks-like-arrow", "looks-like-label", "looks-like-lane", "looks-like-shape"],
    alone: "A = L\nA: (Go) --> A: |yes| x -> A: [y], --> A: ((End))",
    facts: {
      aliases: new Set(["A", "B"]),
      result: { nodes: [step("A:|yes| x -> B: y,"), step("A:Ｂ: x"), step("A:B"), step("A:（開始）"), step("A:Box[a]")] },
      namedLikeLane: new Set(["A:B"]),
    },
    found: [
      "warning looks-like-arrow A:|yes| x -> B: y,",
      "warning looks-like-label A:|yes| x -> B: y,",
      "warning looks-like-shape A:|yes| x -> B: y,",
      "warning looks-like-lane A:Ｂ: x",
      "warning looks-like-lane A:B",
      "warning looks-like-shape A:（開始）",
      "warning looks-like-shape A:Box[a]",
    ],
  },
  {
    name: "step-labels",
    kinds: ["looks-like-step"],
    alone: "S = L\nS: (Go) --S: Pick--> S: ((End))",
    facts: {
      aliases: new Set(["S"]),
      result: { edges: [edge("S:a", "S:b", "S: Pick"), edge("S:a", "S:b", "Q: which?")] },
      nodeById: byId(step("S:a"), step("S:b")),
      refs: [ref("S:a", 1, 1, 5), ref("S:b", 1, 20, 24)],
      arrowsOn: new Map([[1, [{ ...at(1, 6), endColumn: 19, label: "S: Pick" }]]]),
    },
    found: ["warning looks-like-step 1:6 S:a S:b"],
  },
  {
    name: "single-branches",
    kinds: ["single-branch"],
    alone: "A = L\nA: (Go) --> A: <Paid?> --yes--> A: ((End))",
    facts: { single: new Set(["A:Paid?"]), nodeById: byId(step("A:Paid?", "decision")), nodeAt: new Map([["A:Paid?", at(4, 2)]]) },
    found: ["note single-branch 4:2 A:Paid?"],
  },
  {
    name: "unlabeled-branches",
    kinds: ["unlabeled-branch"],
    alone: "A = L\nA: (Go) --> A: <Paid?> --yes--> A: ((End))\nA: Paid? --> A: ((Stop))",
    facts: {
      // The second decision has one way out: that is told of the decision, and not of its arrow
      arrows: [edge("A:Q", "A:a"), edge("A:Q", "A:b", "yes"), edge("A:R", "A:a")],
      single: new Set(["A:R"]),
      nodeById: byId(step("A:Q", "decision"), step("A:R", "decision"), step("A:a"), step("A:b")),
      nodeAt: new Map([["A:Q", at(1, 1)], ["A:R", at(2, 1)]]),
    },
    found: ["note unlabeled-branch 1:1 A:Q A:a"],
  },
  {
    name: "repeated-answers",
    kinds: ["repeated-answer"],
    alone: "A = L\nA: (Go) --> A: <Paid?> --yes--> A: ((End))\nA: Paid? --Yes--> A: ((Stop))",
    facts: {
      result: { nodes: [step("A:Q", "decision")], edges: [edge("A:Q", "A:a", "yes"), edge("A:Q", "A:b", "no"), edge("A:Q", "A:c", "Yes")] },
      nodeById: byId(step("A:Q", "decision"), step("A:a"), step("A:c")),
      nodeAt: new Map([["A:Q", at(1, 1)]]),
    },
    found: ["note repeated-answer 1:1 A:Q A:a A:c"],
  },
  {
    name: "unindented-lines",
    kinds: ["unindented-line"],
    alone: "A = L\nA: (Go) -->\nA: ((End))",
    facts: { lines: ["A: x -->", "A: y -->", "  A: z"], broken: [{ line: 1, end: 8, next: 2 }, { line: 2, end: 8, next: 3 }], refs: [ref("A:x", 1), ref("A:y", 2), ref("A:z", 3)] },
    found: ["warning unindented-line 2:1 A:x A:y"],
  },
  {
    name: "arrows-in-comments",
    kinds: ["arrow-in-comment"],
    alone: "A = L\nA: (Go) --> A: ((End)) # 42 --> A: Fix",
    facts: { lines: ["A: x # 42 --> A: y", "A: y # plain"], comments: [at(1, 6), at(2, 6)], refs: [ref("A:x", 1), ref("A:y", 2)] },
    found: ["note arrow-in-comment 1:6 A:x"],
  },
  {
    name: "closed-loops",
    kinds: ["closed-loop"],
    alone: "A = L\nA: (Go) --> A: x --> A: y --> A: x",
    facts: {
      result: { nodes: ["A:a", "A:b", "A:c", "A:d", "A:e"].map((id) => step(id)) },
      // a and b go round and c leaves them; d and e go round for ever
      arrows: [edge("A:a", "A:b"), edge("A:b", "A:a"), edge("A:b", "A:c"), edge("A:e", "A:d"), edge("A:d", "A:e")],
      nodeAt: new Map([["A:d", at(9, 1)]]),
    },
    found: ["note closed-loop 9:1 A:d A:e"],
  },
  {
    name: "loose-ends",
    kinds: ["no-way-in", "no-way-out"],
    alone: "A = L\nA: x --> A: y",
    facts: {
      result: { nodes: [step("A:x"), step("A:Q", "decision"), step("A:go", "start"), step("A:end", "end"), step("A:y")] },
      hasIn: new Set(["A:Q", "A:y"]),
      hasOut: new Set(["A:Q", "A:go"]),
    },
    // A decision whose lines out all lack a head is a loose end as well
    found: ["note no-way-in A:x", "note no-way-out A:x", "note no-way-out A:Q", "note no-way-in A:end", "note no-way-out A:y"],
  },
  {
    name: "missing-ids",
    kinds: ["missing-id"],
    alone: "A = L\nids 1\nA@1: (Go) --> A: ((End))",
    facts: { locations: { ids: { ...at(2, 1), endColumn: 4 } }, result: { nodes: [step("A:x", "normal", { idNumber: 1 }), step("A:y"), step("A:z")] }, nodeAt: new Map([["A:y", at(5, 1)]]) },
    found: ["note missing-id 5:1 A:y A:z"],
  },
  {
    name: "low-ids-line",
    kinds: ["low-ids-line"],
    alone: "A = L\nids 1\nA@1: (Go) --> A@2: ((End))",
    facts: { locations: { ids: { ...at(2, 1), endColumn: 6, highest: 3 } }, result: { nodes: [step("A:x", "normal", { idNumber: 7 })] } },
    found: ["note low-ids-line 2:1"],
  },
];
const rule = (name) => RULES.find((r) => r.name === name);

describe("the check as a list of rules (DD-144)", () => {
  it("has its rules in the order that decides between findings on one line", () => {
    assert.deepStrictEqual(RULES.map(({ name, kinds }) => ({ name, kinds })), TABLE.map(({ name, kinds }) => ({ name, kinds })));
  });

  it("has a rule for every kind but the swap of two lanes, which draws the diagram", () => {
    const type = /export type CheckKind =([^;]*);/.exec(readFileSync(new URL("../src/check.ts", import.meta.url), "utf8"))[1];
    const kinds = [...type.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual([...new Set(RULES.flatMap((r) => r.kinds)), "lane-swap"].sort(), kinds.sort());
  });

  for (const { name, kinds, alone, facts: given, found } of TABLE) {
    it(`${name}: a text on which it alone speaks`, () => {
      const read = factsOf(alone, sourceLines(alone), readSource(alone));
      assert.deepStrictEqual(RULES.filter((r) => r.find(read).length > 0).map((r) => r.name), [name]);
      const told = checkDiagram(alone).map((f) => f.kind);
      assert.ok(told.length > 0 && told.every((kind) => kinds.includes(kind)), told.join(", "));
    });

    it(`${name}: on facts written by hand`, () => {
      const told = rule(name).find(facts(given)).map((f) => [f.severity, f.kind, ...(f.at ? [`${f.at.line}:${f.at.column}`] : []), ...f.nodes].join(" "));
      assert.deepStrictEqual(told, found);
    });
  }

  it("proposes a fix with what must be true after it, and tries nothing itself", () => {
    // Lines that are no diagram: only the place that offers fixes would read them
    const answers = rule("repeated-answers").find(
      facts({
        lines: ["--yes--> --YES-->"],
        result: { nodes: [step("A:Q", "decision")], edges: [edge("A:Q", "A:a", "yes"), edge("A:Q", "A:a", "YES")] },
        nodeById: byId(step("A:Q", "decision"), step("A:a")),
        nodeAt: new Map([["A:Q", at(1, 1)]]),
        refs: [ref("A:Q", 1, 1, 1), ref("A:a", 1, 40, 44)],
        arrowsOn: new Map([[1, [{ ...at(1, 1), endColumn: 9, label: "yes" }, { ...at(1, 10), endColumn: 18, label: "YES" }]]]),
      })
    );
    const proposed = answers[0].fixes();
    assert.deepStrictEqual(proposed.map((p) => p.edits), [
      [{ line: 1, column: 12, endLine: 1, endColumn: 15, text: "yes" }],
      [{ line: 1, column: 3, endLine: 1, endColumn: 6, text: "YES" }],
    ]);
    const after = (...labels) => ({ nodes: [step("A:Q", "decision")], edges: labels.map((label) => edge("A:Q", "A:a", label)) });
    assert.deepStrictEqual([after("yes", "yes"), after("yes", "YES")].map((diagram) => proposed[0].holds(diagram)), [true, false]);
  });

  it("finds the same in any order: no rule changes the facts or waits for another", () => {
    const source = TABLE.map(({ alone }) => alone.split("\n").filter((line) => !/^\w+ = |^ids|@/.test(line)).join("\n"));
    const text = ["A = L", "S = M", "B = N", ...source].join("\n");
    const read = factsOf(text, sourceLines(text), readSource(text));
    const told = (r) => JSON.stringify(r.find(read));
    const there = RULES.map(told);
    assert.ok(there.filter((found) => found !== "[]").length > 10);
    assert.deepStrictEqual([...RULES].reverse().map(told).reverse(), there);
  });
});
