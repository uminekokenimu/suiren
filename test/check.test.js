/**
 * Tests for check.ts (DD-047): likely mistakes that still parse.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { applyEdits, checkDiagram, checkFixes, parse } from "../dist/index.js";
import { richDiagram } from "./generators.js";
import { FAST, fixesShowTogether, soundFixes as sound } from "./tiers.js";

const kinds = (findings) => findings.map((f) => `${f.severity} ${f.kind} ${f.line ?? "-"}`);

describe("checkDiagram (DD-047)", () => {
  it("finds nothing in a diagram with marked starts and ends", () => {
    assert.deepStrictEqual(checkDiagram("A = L\nB = M\nA: (Start) --> B: Work --> <OK?> --yes--> A: ((Done))\nB: <OK?> --no--> B: Work"), []);
  });

  it("warns about one name written two ways", () => {
    const source = [
      "A = L",
      "A: (Start) --> A: DR1 部品揃い --> A: ((Done))",
      "A: (Start) --> A: DR1　部品揃い", // full-width space
      "A: (Start) --> A: Ｍ8 bolt --> A: ((Done))",
      "A: (Start) --> A: m8  Bolt --> A: ((Done))", // full-width letter, case, and spaces
    ].join("\n");
    const findings = checkDiagram(source);
    const similar = findings.filter((f) => f.kind === "similar-names");
    assert.strictEqual(similar.length, 2);
    assert.deepStrictEqual(similar[0].nodes, ["A:DR1 部品揃い", "A:DR1　部品揃い"]);
    assert.deepStrictEqual([similar[0].line, similar[0].column], [3, 16]);
    assert.deepStrictEqual([similar[1].line, similar[1].column], [5, 16]);
    assert.match(similar[0].message, /'DR1 部品揃い' and 'DR1　部品揃い' in lane A differ only/);
    // The stray spelling also leads nowhere
    assert.ok(findings.some((f) => f.kind === "no-way-out" && f.nodes[0] === "A:DR1　部品揃い"));
  });

  it("warns about lanes without steps", () => {
    const findings = checkDiagram("A = L\n  B = Unused\nA: (Start) --> A: ((Done))");
    assert.deepStrictEqual(kinds(findings), ["warning empty-lane 2"]);
  });

  it("notes loose ends unless their shape may start or end a flow", () => {
    const findings = checkDiagram([
      "A = L",
      "A: Begin --> A: Middle",
      "A: [(Store)] --> A: [/Report/]",
      "A: (Start) --> A: [[Sub]]",
      "A: Loop --> A: Loop",
    ].join("\n"));
    assert.deepStrictEqual(kinds(findings), [
      "note no-way-in 2",
      "note no-way-out 2",
      "note no-way-in 5",
      "note no-way-out 5",
    ]);
    assert.match(findings[0].message, /Nothing leads to 'Begin' in lane A \(L\)/);
    assert.match(findings[1].message, /'Middle' in lane A \(L\) leads nowhere/);
  });

  it("puts warnings first and finds names in lists and shapes", () => {
    const findings = checkDiagram("A = L\nB = Empty\nA: Order --> {\n  <Check?>\n}\n");
    assert.deepStrictEqual(kinds(findings), ["warning empty-lane 2", "note no-way-in 3", "note no-way-out 4"]);
  });

  it("throws parse errors", () => {
    assert.throws(() => checkDiagram("A = L\nX: a"), /Undefined lane alias/);
  });
});

describe("names that hold what was meant as syntax (DD-065)", () => {
  const head = "A = 受付\nB = 倉庫\nB: (入荷) --> B: ((完了))\n";
  const warnings = (source) => checkDiagram(head + source).filter((f) => f.severity === "warning");
  const found = (source) => warnings(source).map((f) => `${f.kind} ${f.line}:${f.column}`);

  it("warns about an arrow of another notation before a lane", () => {
    // With the nearest arrow of this DSL (DD-083)
    for (const [arrow, nearest] of [["->", "-->"], ["=>", "==>"], ["→", "-->"], ["⇒", "==>"], ["ー＞", "-->"], ["－>", "-->"], ["-.->", "..>"]]) {
      const list = warnings(`A: (開始) --> A: 受付 ${arrow} B: 出荷`);
      assert.deepStrictEqual(list.map((f) => `${f.kind} ${f.line}:${f.column}`), ["looks-like-arrow 4:13"], arrow);
      assert.match(list[0].message, new RegExp(`'受付 .+ B: 出荷' in lane A is one step: '.+' is no arrow; write ${nearest.replace(/\./g, "\\.")}$`), arrow);
      assert.deepStrictEqual(list[0].nodes, [`A:受付 ${arrow} B: 出荷`]);
    }
  });

  it("warns about an arrow before a lane that follows one before a word that is no lane", () => {
    assert.deepStrictEqual(found("A: (開始) --> A: 手順 -> Note: 確認 -> B: 出荷"), ["looks-like-arrow 4:13"]);
  });

  it("warns about a line without a head or of another length before a lane, with the nearest arrow (DD-083)", () => {
    const forms = [
      ["--", "write ---, or --> for an arrow"],
      ["-.-", "write ---, or --> for an arrow"],
      ["==", "write ==>, or --- for a line without a head"],
      ["===", "write ==>, or --- for a line without a head"],
      ["..", "write ..>, or --- for a line without a head"],
      ["...", "write ..>, or --- for a line without a head"],
    ];
    for (const [line, says] of forms) {
      const list = warnings(`A: (開始) --> A: 受付 ${line} B: ((出荷))`);
      assert.deepStrictEqual(list.map((f) => `${f.kind} ${f.line}:${f.column}`), ["looks-like-arrow 4:13"], line);
      assert.strictEqual(list[0].message, `'受付 ${line} B: ((出荷))' in lane A is one step: '${line}' is no arrow; ${says}`);
    }
  });

  it("warns about an arrow that points back, with the line turned round (DD-083)", () => {
    for (const [arrow, nearest] of [["<--", "-->"], ["<-", "-->"], ["<==", "==>"], ["<..", "..>"], ["←", "-->"]]) {
      const list = warnings(`A: (開始) --> A: 出荷 ${arrow} B: 検品`);
      assert.deepStrictEqual(list.map((f) => `${f.kind} ${f.line}:${f.column}`), ["looks-like-arrow 4:13"], arrow);
      assert.strictEqual(list[0].message, `'出荷 ${arrow} B: 検品' in lane A is one step: an arrow is written from the step it leaves, so '${arrow}' is none; write B: 検品 ${nearest} A: 出荷`);
    }
  });

  it("leaves alone a name with dashes or dots that stand before no lane (DD-083)", () => {
    const names = ["Pre--check", "Wait...", "x -- Note: y", "Stop -- now", "a .. b", "Plan <- later", "a ... C: b", "x...B: y", "Wait.. B: y", "x ==B: y"];
    for (const name of names) assert.deepStrictEqual(found(`A: (開始) --> A: ${name} --> B: (入荷)`), [], name);
    // Before the arrow that follows, these are the beginning of an arrow whose label reads like a step (DD-084)
    for (const name of ["tail--B: x", "x<--B: y", "x-- B: y", "x --B: y"]) assert.deepStrictEqual(warnings(`A: (開始) --> A: ${name} --> B: (入荷)`).map((f) => f.kind), ["looks-like-step"], name);
    // Valid forms of this DSL are arrows, not names
    assert.deepStrictEqual(found("A: (開始) --> A: 受付 --- B: 出荷 <--> A: 確認 <..> B: 記録 <==> A: ((終了))\nA: 受付 --x--- B: 出荷 ..y..> A: 確認"), []);
  });

  it("warns about braces and square brackets around a whole name (DD-083)", () => {
    const forms = [
      ["{在庫?}", "is a plain step: braces make no decision; for a decision write <在庫?>"],
      ["{{在庫?}}", "is a plain step: braces make no decision; for a decision write <在庫?>"],
      ["[Start]", "is a plain step named with its brackets: square brackets make no shape; write the name without them, Start"],
      ["([Start])", "is a start named with its brackets: write (Start)", "[Start]"],
      ["(([End]))", "is an end named with its brackets: write ((End))", "[End]"],
    ];
    for (const [written, says, label = written] of forms) {
      const list = warnings(`A: (開始) --> A: ${written} --> B: (入荷)`).filter((f) => f.kind === "looks-like-shape");
      assert.deepStrictEqual(list.map((f) => `${f.line}:${f.column} ${f.message}`), [`4:13 '${label}' in lane A ${says}`], written);
    }
  });

  it("warns about Mermaid's node with its id, with the step in this DSL (DD-083)", () => {
    const forms = [
      ["Check[Check the stock]", "Check", "a plain step: Check the stock"],
      ["B{In stock?}", "B", "a decision: <In stock?>"],
      ["B{{In stock?}}", "B", "a decision: <In stock?>"],
      ["A([Start])", "A", "a start: (Start)"],
      ["D((End))", "D", "an end: ((End))"],
      ["E[(Stock)]", "E", "a data store: [(Stock)]"],
      ["F[[Credit check]]", "F", "a subprocess: [[Credit check]]"],
      ["G[/Invoice/]", "G", "a document: [/Invoice/]"],
    ];
    for (const [written, id, as] of forms) {
      const list = warnings(`A: (開始) --> A: ${written} --> B: (入荷)`).filter((f) => f.kind === "looks-like-shape");
      assert.deepStrictEqual(list.map((f) => `${f.line} ${f.message}`), [`4 '${written}' in lane A is one plain step named with Mermaid's id '${id}': a step is written without an id, as ${as}`], written);
    }
    // A single round bracket, a space before the bracket, brackets of the kind inside, and shapes of this DSL are names
    const names = ["f(x)", "render(source)", "検品(全数)", "Review (optional)", "Array [0]", "a[0] and b[1]", "x{a}y", "[x] and [y]", "{a} or {b}", "A[]", "A[ ]", "{}", "{ }", "[ ]", "([ ])"];
    for (const name of names) assert.deepStrictEqual(found(`A: (開始) --> A: ${name} --> B: (入荷)`), [], name);
    assert.deepStrictEqual(found("A: (開始) --> A: [[Sub]] --> A: [(Store)] --> A: [/Doc/] --> A: [= Bar =] --> B: (入荷)"), []);
  });

  it("says why a full-width arrow right after kana was not read as one", () => {
    const [finding] = warnings("A: (開始) --> A: サーバーーー＞ B: 出荷");
    assert.strictEqual(finding.kind, "looks-like-arrow");
    assert.match(finding.message, /right after kana is read as part of the name; put a space before it/);
  });

  it("warns about a label between pipes", () => {
    const [finding, ...rest] = warnings("A: (開始) --> A: <在庫?> -->|はい| B: 出荷");
    assert.deepStrictEqual([finding.kind, finding.line, finding.column, rest.length], ["looks-like-label", 4, 25, 0]);
    assert.match(finding.message, /is a step, not a label: write the label inside the arrow, --はい-->/);
  });

  it("warns about shape brackets typed in full width, with the form to write", () => {
    const forms = [
      ["＜確認＞", "<確認>", "a decision"],
      ["（開始）", "(開始)", "a start"],
      ["（（終了））", "((終了))", "an end"],
      ["「「サブ」」", "[[サブ]]", "a subprocess"],
      ["［［サブ］］", "[[サブ]]", "a subprocess"],
      ["「（台帳）」", "[(台帳)]", "a data store"],
      ["「・伝票・」", "[/伝票/]", "a document"],
      ["［＝ 分岐 ＝］", "[= 分岐 =]", "a fork/join bar"],
      ["「＠ 翌朝 ＠」", "[@ 翌朝 @]", "a timer"],
      ["「＞ 通知 ＞」", "[> 通知 >]", "a message"],
      // One side typed in each width
      ["（開始)", "(開始)", "a start"],
    ];
    for (const [written, meant, shape] of forms) {
      const list = warnings(`A: ${written} --> B: (入荷)`).filter((f) => f.kind === "looks-like-shape");
      assert.strictEqual(list.length, 1, written);
      assert.strictEqual(list[0].message, `'${written}' in lane A is a plain step: for ${shape} write ${meant} with half-width brackets`);
    }
  });

  it("warns about a lane's alias typed in full width", () => {
    const list = warnings("B: (入荷) --> Ａ: 受付 --> B: ((完了))");
    assert.deepStrictEqual(list.map((f) => f.kind), ["empty-lane", "looks-like-lane"]);
    assert.match(list[1].message, /'Ａ: 受付' in lane B names no lane: write the alias in half width, A:/);
  });

  it("leaves names alone that only hold such characters", () => {
    const names = ["受付（至急）", "「重要」な確認", "A->B 変換", "数量 → 単価の順", "納期 => 回答", "a | b", "検査（外観）と（寸法）", "X: メモ", "Ｘ: メモ", "<<", "（）", "手順 -> Note: 確認"];
    for (const name of names) assert.deepStrictEqual(found(`A: (開始) --> A: ${name} --> B: (入荷)`), [], name);
    // Shapes written in half width are shapes, not findings
    assert.deepStrictEqual(found("A: (開始) --> A: <確認?> --はい--> A: [[サブ]] --> B: (入荷)"), []);
  });
});

describe("a decision's arrow without a label (DD-083)", () => {
  const head = "A = 受付\nB = 倉庫\n";
  const notes = (source) => checkDiagram(head + source).filter((f) => f.kind === "unlabeled-branch");

  it("notes each arrow out of a decision without a label, where it is written", () => {
    const list = notes("A: (開始) --> A: <在庫?> --> B: ((出荷))\nA: <在庫?> --no--> A: ((待つ))\nA: <在庫?> ..> B: [/記録/]");
    assert.deepStrictEqual(list.map((f) => `${f.severity} ${f.line}:${f.column}`), ["note 3:22", "note 5:10"]);
    assert.strictEqual(list[0].message, "The arrow from decision '在庫?' in lane A to '出荷' in lane B has no label; write the answer inside the arrow (--yes-->)");
    assert.deepStrictEqual(list[0].nodes, ["A:在庫?", "B:出荷"]);
  });

  it("finds the line of an arrow written after the decision's first mention, else points to the decision", () => {
    const list = notes("A: (開始) --> A: <在庫?>\nA: <在庫?> --yes--> B: ((出荷))\nA: 待つ --> A: <在庫?> --> A: 待つ");
    assert.deepStrictEqual(list.map((f) => `${f.line}:${f.column}`), ["5:20"]);
    // Out of a list, where no one line holds both steps
    assert.deepStrictEqual(notes("A: (開始) --> A: <在庫?> --> {\n  B: ((出荷))\n  B: ((返品))\n}").map((f) => `${f.line}:${f.column}`), ["3:13", "3:13"]);
  });

  it("points to the line of the arrow without a label, not to another arrow between the same steps", () => {
    const list = notes("A: (開始) --> A: <在庫?> --- B: 出荷 --> B: ((完了))\nA: <在庫?> --yes--> B: 出荷\nA: <在庫?> ..> B: 出荷");
    assert.deepStrictEqual(list.map((f) => `${f.line}:${f.column}`), ["5:10"]);
  });

  it("has only the fields that a finding declares, also where the arrow is found on its line", () => {
    const [f] = notes("A: (開始) --> A: <在庫?> --> B: ((出荷))\nA: <在庫?> --no--> A: ((待つ))");
    assert.deepStrictEqual(Object.keys(f), ["severity", "kind", "message", "line", "column", "nodes"]);
  });

  it("leaves alone labeled arrows, a line without a head, and arrows of other steps", () => {
    assert.deepStrictEqual(notes("A: (開始) --> A: <在庫?> --yes--> B: ((出荷))\nA: <在庫?> --no--> A: ((待つ))\nA: <在庫?> --- B: [(台帳)]\nA: (開始) --> A: 確認 --> B: ((出荷))"), []);
  });
});

describe("a decision with one way out, and a loop that nothing leaves (DD-085)", () => {
  const head = "A = 受付\nB = 倉庫\n";
  const found = (source, kind) => checkDiagram(head + source).filter((f) => f.kind === kind);
  const at = (list) => list.map((f) => `${f.severity} ${f.line}:${f.column}`);

  it("notes a decision with one arrow out at its first mention, and not its arrow without a label as well", () => {
    const list = checkDiagram(`${head}A: (開始) --> A: 確認 --> A: <在庫?>\nA: <在庫?> --> B: ((出荷))`);
    assert.deepStrictEqual(kinds(list), ["note single-branch 3"]);
    assert.strictEqual(list[0].column, 23);
    assert.deepStrictEqual(list[0].nodes, ["A:在庫?"]);
    assert.strictEqual(
      list[0].message,
      "Decision '在庫?' in lane A has one arrow out: a decision has an arrow for each answer (--yes--> and --no-->); a step with one way on is written as a plain step, without < >"
    );
    // With a label, and with a line without a head beside it, which counts for nothing
    assert.deepStrictEqual(at(found("A: (開始) --> A: <在庫?> --yes--> B: ((出荷))", "single-branch")), ["note 3:13"]);
    assert.deepStrictEqual(at(found("A: (開始) --> A: <在庫?> --> B: ((出荷))\nA: <在庫?> --- B: [(台帳)]", "single-branch")), ["note 3:13"]);
  });

  it("leaves alone a decision with two ways out, also beside a line without a head, and one with none", () => {
    assert.deepStrictEqual(found("A: (開始) --> A: <在庫?> --yes--> B: ((出荷))\nA: <在庫?> --no--> A: ((待つ))", "single-branch"), []);
    assert.deepStrictEqual(found("A: (開始) --> A: <在庫?> --yes--> B: ((出荷))\nA: <在庫?> --- B: [(台帳)]\nA: <在庫?> --no--> A: ((待つ))", "single-branch"), []);
    // A line without a head is no answer, nor is it a second one (DD-092: no way out)
    assert.deepStrictEqual(found("A: (開始) --> A: <在庫?> --- B: [(台帳)]", "single-branch"), []);
    // No way out stays a loose end; an arrow to itself is no way out
    for (const line of ["A: (開始) --> A: <在庫?>", "A: (開始) --> A: <在庫?> --no--> A: <在庫?>"]) {
      assert.deepStrictEqual(kinds(checkDiagram(head + line).filter((f) => f.severity === "note")), ["note no-way-out 3"], line);
    }
  });

  it("notes a loop that no arrow leaves, at its step written first, with its steps in the order written", () => {
    const list = checkDiagram(`${head}A: (開始) --> A: 計画 --> A: 実行 --> B: 確認 --> A: 計画`);
    assert.deepStrictEqual(kinds(list), ["note closed-loop 3"]);
    assert.strictEqual(list[0].column, 13);
    assert.deepStrictEqual(list[0].nodes, ["A:計画", "A:実行", "B:確認"]);
    assert.strictEqual(
      list[0].message,
      "The steps '計画' in lane A, '実行' in lane A, and '確認' in lane B lead to each other in a loop that no arrow leaves; add a decision that leaves the loop, or an end"
    );
    assert.match(found("A: (開始) --> A: x --> B: y --> A: x", "closed-loop")[0].message, /^The steps 'x' in lane A and 'y' in lane B lead/);
    assert.match(found("A: (開始) --> A: a --> A: b --> A: c --> A: d --> B: e --> A: a", "closed-loop")[0].message, /^The steps 'a' in lane A, 'b' in lane A, 'c' in lane A, and 2 more lead/);
    // A two-way arrow runs from its first step to its second
    assert.deepStrictEqual(at(found("A: (開始) --> A: x <--> B: y --> A: x", "closed-loop")), ["note 3:13"]);
  });

  it("gives the same finding for the same loop written in another order", () => {
    const one = found("A: (開始) --> A: P\nB: D\nA: C\nA: P --> B: D --> A: C --> A: P", "closed-loop");
    const other = found("A: (開始) --> A: P\nB: D\nA: C\nA: C --> A: P\nB: D --> A: C\nA: P --> B: D", "closed-loop");
    assert.deepStrictEqual(other, one);
    assert.deepStrictEqual(one[0].nodes, ["A:P", "B:D", "A:C"]);
    // Entered at a step that is not written first
    assert.deepStrictEqual(found("A: (開始) --> A: C\nA: P --> B: D --> A: C --> A: P", "closed-loop").map((f) => [f.line, f.nodes]), [[3, ["A:C", "A:P", "B:D"]]]);
  });

  it("notes two loops twice, and only the one that nothing leaves", () => {
    assert.deepStrictEqual(at(found("A: (開始) --> A: a --> A: b --> A: a\nA: (開始2) --> B: c --> B: d --> B: c", "closed-loop")), ["note 3:13", "note 4:14"]);
    assert.deepStrictEqual(found("A: (開始) --> A: a --> A: b --> A: a\nA: b --> B: c --> B: d --> B: c", "closed-loop").map((f) => f.nodes), [["B:c", "B:d"]]);
    // In the order written, also where the loop written second is reached first (both written first on one line)
    const reached = "A: (開始)\nA: x --- B: c\nB: c --> B: d --> B: c\nA: x --> A: y --> A: x\nA: 開始 --> B: c\nA: 開始 --> A: x";
    assert.deepStrictEqual(found(reached, "closed-loop").map((f) => f.nodes), [["A:x", "A:y"], ["B:c", "B:d"]]);
  });

  it("finds in random diagrams exactly the loops that the definition gives", () => {
    let loops = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { source } = richDiagram(seed, { hostile: seed % 2 === 1, phases: seed % 3 === 0 });
      const { nodes, edges } = parse(source);
      const next = new Map(nodes.map((n) => [n.id, edges.filter((e) => e.from === n.id && e.heads !== "none").map((e) => e.to)]));
      const reach = (id) => {
        const seen = new Set([id]);
        for (const at of seen) for (const to of next.get(at)) seen.add(to);
        return seen;
      };
      const reaches = new Map(nodes.map((n) => [n.id, reach(n.id)]));
      // A step is in a loop that nothing leaves when every step it reaches leads back to it, and it reaches another
      const expected = new Set();
      for (const n of nodes) {
        const all = [...reaches.get(n.id)];
        if (all.length > 1 && all.every((id) => reaches.get(id).has(n.id))) expected.add(JSON.stringify(nodes.map((m) => m.id).filter((id) => reaches.get(n.id).has(id))));
      }
      const found = checkDiagram(source).filter((f) => f.kind === "closed-loop").map((f) => JSON.stringify(f.nodes));
      assert.deepStrictEqual(found.sort(), [...expected].sort(), `richDiagram(${seed})`);
      loops += found.length;
    }
    assert.ok(loops >= 10, `${loops} loops`);
  });

  it("leaves alone a loop that a decision or an arrow to an end leaves, a two-way arrow, and lines without a head", () => {
    const sources = [
      "A: (開始) --> A: 計画 --> A: <良い?> --no--> A: 計画\nA: <良い?> --yes--> B: ((完了))",
      "A: (開始) --> A: 計画 --> B: 実行 --> A: 計画\nB: 実行 --> B: ((完了))",
      "A: (開始) --> A: 待つ <--> B: ((応答))",
      "A: (開始) --> A: x --> B: ((y)) --- A: x",
      "A: (開始) --> A: x --- B: y --- A: x\nA: x --> B: ((z))",
    ];
    for (const source of sources) assert.deepStrictEqual(checkDiagram(head + source), [], source);
  });
});

describe("one answer on two arrows of a decision (DD-109)", () => {
  const head = "A = 受付\nH = 人\nA: (Start) --> A: <Ok?>\n";
  const found = (source) => checkDiagram(head + source).filter((f) => f.kind === "repeated-answer");

  it("notes one answer to different steps, at the second arrow, with the decision and the steps reached", () => {
    const [f, ...rest] = found("A: <Ok?> --yes--> A: Do it --> A: ((End))\nA: <Ok?> --no--> H: Review --> A: <Ok?>\nA: <Ok?> --yes--> H: Notify --> A: ((End))");
    assert.deepStrictEqual(rest, []);
    assert.deepStrictEqual([f.severity, f.line, f.column, f.nodes], ["note", 6, 10, ["A:Ok?", "A:Do it", "H:Notify"]]);
    assert.strictEqual(
      f.message,
      "Decision 'Ok?' in lane A has 2 arrows with the answer 'yes', to 'Do it' in lane A and 'Notify' in lane H: an answer leads one way, so a reader cannot tell these apart; give each arrow its own answer"
    );
    // Which arrow means what is the writer's to say: no fix
    assert.deepStrictEqual(checkFixes(head + "A: <Ok?> --yes--> A: Do it --> A: ((End))\nA: <Ok?> --yes--> H: Notify --> A: ((End))", f), []);
    assert.match(found("A: <Ok?> --yes--> A: a --> A: ((End))\nA: <Ok?> --yes--> A: b --> A: ((End))\nA: <Ok?> --yes--> A: c --> A: ((End))")[0].message, /has 3 arrows with the answer 'yes', to 'a' in lane A, 'b' in lane A, and 'c' in lane A:/);
  });

  it("notes one answer written two ways, and writes it one way where the arrows lead to one step", () => {
    const source = head + "A: <Ok?> --yes--> A: ((End))\nA: <Ok?> -- Yes --> A: ((End))\nA: <Ok?> --no--> A: ((Stop))";
    const [f] = checkDiagram(source).filter((x) => x.kind === "repeated-answer");
    assert.strictEqual(f.message, "Decision 'Ok?' in lane A has 2 arrows with the answers 'yes' and 'Yes', which differ only in case, width, or spaces, all to 'End' in lane A: write the answer one way");
    const fixes = checkFixes(source, f);
    assert.deepStrictEqual(fixes.map((x) => x.title), ["Write the answer 'yes' on every arrow", "Write the answer 'Yes' on every arrow"]);
    assert.strictEqual(applyEdits(source, fixes[0].edits), source.replace("-- Yes -->", "-- yes -->"));
    assert.strictEqual(applyEdits(source, fixes[1].edits), source.replace("--yes-->", "--Yes-->"));
    for (const fix of fixes) assert.deepStrictEqual(checkDiagram(applyEdits(source, fix.edits)).filter((x) => x.kind === "repeated-answer"), []);
    // Written two ways to different steps: one way of writing would leave them one answer to two steps, so no fix
    const apart = head + "A: <Ok?> --yes--> A: ((End))\nA: <Ok?> --YES--> H: ((Other))";
    assert.deepStrictEqual(checkFixes(apart, checkDiagram(apart).find((x) => x.kind === "repeated-answer")), []);
  });

  it("gives each of two repeated answers its own fixes, also where their second arrows stand on one line", () => {
    const source = "A = L\nA: <Q?> --yes--> A: X\nA: <Q?> --no--> A: X\nA: <Q?> --Yes--> A: X --> A: <Q?> --No--> A: X";
    const repeated = checkDiagram(source).filter((f) => f.kind === "repeated-answer");
    assert.deepStrictEqual(repeated.map((f) => `${f.line}:${f.column}`), ["4:9", "4:35"]);
    const titles = repeated.map((f) => checkFixes(source, f).map((x) => x.title));
    assert.deepStrictEqual(titles, [["yes", "Yes"], ["no", "No"]].map((ways) => ways.map((way) => `Write the answer '${way}' on every arrow`)));
    // Each fix resolves its own finding and leaves the other
    repeated.forEach((f, i) => {
      for (const { edits } of checkFixes(source, f)) {
        const left = checkDiagram(applyEdits(source, edits)).filter((x) => x.kind === "repeated-answer");
        assert.deepStrictEqual(left.map((x) => x.message), [repeated[1 - i].message]);
      }
    });
  });

  it("says nothing of arrows that are one way, lines without a head, or different answers", () => {
    assert.deepStrictEqual(found("A: <Ok?> --yes--> A: ((End))\nA: <Ok?> ..yes..> A: ((End))\nA: <Ok?> --no--> A: ((Stop))"), []);
    assert.deepStrictEqual(found("A: <Ok?> --yes--> A: ((End))\nA: <Ok?> --yes--- H: [(Log)]\nA: <Ok?> --no--> A: ((Stop))"), []);
    assert.deepStrictEqual(found("A: <Ok?> --yes--> A: ((End))\nA: <Ok?> --no--> A: ((Stop))"), []);
    // A plain step's labels are no answers
    assert.deepStrictEqual(checkDiagram("A = L\nA: (S) --> A: x --go--> A: ((y))\nA: x --go--> A: ((z))").filter((f) => f.kind === "repeated-answer"), []);
  });
});

describe("a decision whose only lines out have no head (DD-092)", () => {
  const head = "A = 受付\nB = 倉庫\n";
  const notes = (source) => checkDiagram(head + source).map((f) => `${f.severity} ${f.kind} ${f.line}:${f.column}`);

  it("says it leads nowhere, at its first mention, with the reason", () => {
    const list = checkDiagram(`${head}A: (開始) --> A: <在庫?> --- B: [(台帳)]`);
    assert.deepStrictEqual(list.map((f) => `${f.severity} ${f.kind} ${f.line}:${f.column}`), ["note no-way-out 3:13"]);
    assert.deepStrictEqual(list[0].nodes, ["A:在庫?"]);
    assert.strictEqual(
      list[0].message,
      "Decision '在庫?' in lane A has no arrow out: a line without a head (---) is no answer; a decision has an arrow for each answer (--yes--> and --no-->)"
    );
    // Two lines without a head are no answer either, nor is a two-way arrow written from the other step
    assert.deepStrictEqual(notes("A: (開始) --> A: <在庫?> --- B: [(台帳)]\nA: <在庫?> --- B: [/伝票/]"), ["note no-way-out 3:13"]);
    assert.deepStrictEqual(notes("A: (開始) --> A: <在庫?> --- B: [(台帳)]\nA: (開始) --> B: 確認 <--> A: <在庫?>"), ["note no-way-out 3:13"]);
    // No fix: the answers are the author's
    assert.deepStrictEqual(checkFixes(`${head}A: (開始) --> A: <在庫?> --- B: [(台帳)]`, list[0]), []);
  });

  it("leaves a decision with one arrow beside the line to single-branch, and other steps joined by lines alone", () => {
    assert.deepStrictEqual(notes("A: (開始) --> A: <在庫?> --yes--> B: ((出荷))\nA: <在庫?> --- B: [(台帳)]"), ["note single-branch 3:13"]);
    assert.deepStrictEqual(notes("A: (開始) --> A: <在庫?> <--> B: ((出荷))\nA: <在庫?> --- B: [(台帳)]"), ["note single-branch 3:13"]);
    assert.deepStrictEqual(notes("A: (開始) --> A: <在庫?> --no--> A: <在庫?>\nA: <在庫?> --- B: [(台帳)]"), ["note single-branch 3:13"]);
    assert.deepStrictEqual(notes("A: (開始) --> A: <在庫?> --yes--> B: ((出荷))\nA: <在庫?> --no--> A: ((待つ))\nA: <在庫?> --- B: [(台帳)]"), []);
    // A plain step whose only line out goes to a record, and a record whose line goes to a step, stay silent
    assert.deepStrictEqual(notes("A: (開始) --> A: 記録 --- B: [(台帳)]"), []);
    assert.deepStrictEqual(notes("A: (開始) --> A: ((記録))\nB: [(台帳)] --- A: ((記録))"), []);
  });
});

describe("names that look the same, and one name spelled two ways (DD-068)", () => {
  const head = "A = 受付\nB = 倉庫\nB: (入荷) --> B: ((完了))\n";
  /** Findings about the two names when both are steps of lane A, each with a way in and out */
  const about = (a, b) =>
    checkDiagram(`${head}A: (開始) --> A: ${a} --> A: ${b} --> A: ((終了))`)
      .filter((f) => f.kind.endsWith("-names"))
      .map((f) => `${f.severity} ${f.kind}`);

  it("warns about names that differ only in what nobody sees", () => {
    const pairs = [
      ["co\u00ADop", "coop"], // a soft hyphen
      ["A\u200B班", "A班"], // a zero-width space
      ["承認\uFE0F", "承認"], // a variation selector
      ["en–dash", "en-dash"], // an en dash
      ["SP—1", "SP-1"], // an em dash
      ["SPー1 組立", "SP-1 組立"], // the long vowel mark typed for a hyphen
      ["CPU 交換", "СРU 交換"], // Cyrillic С and Р
      ["ΑΒ test", "AB test"], // Greek capitals
      ["入カ", "入力"], // katakana ka for the kanji
      ["顧客ヘ通知", "顧客へ通知"], // katakana he
      ["二次検査", "ニ次検査"], // katakana ni for the kanji
    ];
    for (const [a, b] of pairs) assert.deepStrictEqual(about(a, b), ["warning similar-names"], `${a} / ${b}`);
    const [finding] = checkDiagram(`${head}A: (開始) --> A: 入力 --> A: 入カ --> A: ((終了))`).filter((f) => f.kind === "similar-names");
    assert.match(finding.message, /'入力' and '入カ' in lane A differ only in characters that look the same \(an invisible character, another dash, or a letter of another script\), so they are 2 separate steps/);
    assert.deepStrictEqual([finding.line, finding.column, finding.nodes], [4, 23, ["A:入力", "A:入カ"]]);
    // Width, spaces, and case keep their own words
    assert.match(checkDiagram(`${head}A: (開始) --> A: Ｍ8 bolt --> A: m8  Bolt --> A: ((終了))`).find((f) => f.kind === "similar-names").message, /differ only in character width, spaces, or case/);
  });

  it("notes one name spelled two ways", () => {
    const pairs = [
      ["サーバー", "サーバ"],
      ["コンピューター室", "コンピュータ室"],
      ["受け付け", "受付"],
      ["受付け", "受付"],
      ["申し込み書", "申込書"],
      ["見積もり", "見積り"],
      ["取り消し処理", "取消処理"],
      ["確認する", "確認"],
      ["バックアップ", "パックアップ"],
      ["Shipping", "Shiping"],
      ["Recieve payment", "Receive payment"],
      ["出荷指示書の作成", "出荷示指書の作成"],
    ];
    for (const [a, b] of pairs) assert.deepStrictEqual(about(a, b), ["note variant-names"], `${a} / ${b}`);
    const [finding] = checkDiagram(`${head}A: (開始) --> A: サーバー --> A: サーバ --> A: ((終了))`).filter((f) => f.kind === "variant-names");
    assert.strictEqual(finding.message, "'サーバー' and 'サーバ' in lane A look like one name spelled two ways, and are 2 separate steps");
    assert.deepStrictEqual([finding.line, finding.column, finding.nodes], [4, 25, ["A:サーバー", "A:サーバ"]]);
    // Three spellings: one finding
    const three = checkDiagram(`${head}A: (開始) --> A: 受け付け --> A: 受付け --> A: 受付 --> A: ((終了))`).filter((f) => f.kind === "variant-names");
    assert.strictEqual(three.length, 1);
    assert.match(three[0].message, /'受け付け' and '受付け' and '受付' in lane A look like one name spelled several ways, and are 3 separate steps/);
  });

  it("leaves names alone that are two names", () => {
    const pairs = [
      ["部品の検査", "部品検査"], // a particle is no okurigana
      ["入庫検査", "出庫検査"],
      ["加工指示", "加工支持"], // one kanji apart: nothing tells a slip from a second step
      ["Step 1", "Step 2"],
      ["Ship A", "Ship B"],
      ["Pack items", "Pick items"],
      ["キー", "キ"],
      ["エラー", "エラ"],
      ["サーバールーム", "サーバルーム"], // the mark inside a word is no ending
      ["コーヒーメーカー", "コヒーメーカー"],
      ["パス", "バス"], // short words that differ in a voicing mark are two words
      ["ポート", "ボート"],
      ["form", "from"], // neighbors changed places, in a word too short to tell
      ["Check order", "Check older"],
      ["受付", "受注"],
    ];
    for (const [a, b] of pairs) assert.deepStrictEqual(about(a, b), [], `${a} / ${b}`);
    // The same name in two lanes is two steps on purpose
    assert.deepStrictEqual(checkDiagram(`${head}A: (開始) --> A: サーバー --> B: サーバ --> B: ((完了))`).filter((f) => f.kind.endsWith("-names")), []);
  });

  it("reports names that look the same once, as a warning and not as a note too", () => {
    assert.deepStrictEqual(about("サーバー", "サーバー "), []);
    assert.deepStrictEqual(about("ＳＰ1 サーバー", "SP1 サーバー"), ["warning similar-names"]);
    // Look-alikes of one spelling and another spelling: both findings, each naming its own
    const findings = checkDiagram(`${head}A: (開始) --> A: SP-1 サーバー --> A: SPー1 サーバー --> A: SP-1 サーバ --> A: ((終了))`).filter((f) => f.kind.endsWith("-names"));
    assert.deepStrictEqual(findings.map((f) => `${f.severity} ${f.kind} ${f.nodes.length}`), ["warning similar-names 2", "note variant-names 2"]);
  });
});

describe("phases (DD-075)", () => {
  it("warns about a phase without steps, which is not drawn", () => {
    const [finding, ...rest] = checkDiagram("A = One\nA: (S) --> A: Do --> A: ((E))\nphase Plan\nA: Do --> A: ((E))");
    assert.deepStrictEqual(finding, {
      severity: "warning",
      kind: "empty-phase",
      message: "Phase 'Plan' has no steps, and is not drawn: the steps below its line belong to the phases under which they are first written (a step written alone on a line belongs to the phase above that line)",
      line: 3,
      column: 1,
      nodes: ["A:Do", "A:E"],
    });
    assert.deepStrictEqual(rest, []);
    // Nothing below it at all
    const [bare] = checkDiagram("A = One\nA: (S) --> A: ((E))\n  phase Later\n# to come");
    assert.deepStrictEqual([bare.kind, bare.message, bare.line, bare.column, bare.nodes], ["empty-phase", "Phase 'Later' has no steps, and is not drawn", 3, 3, []]);
    // The steps below any of its lines count, and only up to the next phase line
    const [split] = checkDiagram("A = One\nphase P\nA: (S) --> A: Do\nphase Q\nphase P\nA: Do --> A: ((E))\nphase Q\nA: (S) --> A: Do");
    assert.deepStrictEqual([split.kind, split.line, split.nodes], ["empty-phase", 4, ["A:S", "A:Do"]]);
  });

  it("says nothing about phases that have steps", () => {
    assert.deepStrictEqual(checkDiagram("A = One\nphase Plan\nA: (S) --> A: Do\nphase Run\nA: Do --> A: ((E))\nphase Plan\nA: (S) --> A: Too --> A: ((E))"), []);
  });

  it("warns about phases whose names look the same and are two", () => {
    const width = checkDiagram("A = One\nphase Day 1\nA: (S) --> A: Do\nphase Day １\nA: Do --> A: ((E))");
    assert.deepStrictEqual(width, [
      { severity: "warning", kind: "similar-phases", message: "Phases 'Day 1' and 'Day １' differ only in character width, spaces, or case, so they are 2 separate phases", line: 4, column: 1, nodes: [] },
    ]);
    const [unseen] = checkDiagram("A = One\nphase 起案\nA: (S) --> A: Do\nphase 起\u200B案\nA: Do --> A: ((E))");
    assert.match(unseen.message, /^Phases '起案' and '起<U\+200B>案' differ only in characters that look the same/);
    // Names that only resemble each other are two phases on purpose
    assert.deepStrictEqual(checkDiagram("A = One\nphase Day 1\nA: (S) --> A: Do\nphase Day 2\nA: Do --> A: ((E))"), []);
  });
});

describe("fixes of the findings (DD-070)", () => {
  const head = "A = 受付\nB = 倉庫\n";
  /** The fixes of the first finding of a kind, as "title => fixed source" (a star for the preferred one) */
  const fixed = (source, kind) => {
    const finding = checkDiagram(source).find((f) => f.kind === kind);
    assert.ok(finding, `a ${kind} finding`);
    return checkFixes(source, finding).map((fix) => `${fix.preferred ? "* " : ""}${fix.title} => ${applyEdits(source, fix.edits).slice(source.startsWith(head) ? head.length : 0)}`);
  };

  it("writes one spelling everywhere, the one written most often first", () => {
    const source = `${head}A: (開始) --> A: Kit --> B: ((完了))\nA: (開始) --> A: Ｋit --> B: <Kit?>\nA: Kit --> B: ((完了))`;
    assert.deepStrictEqual(fixed(source, "similar-names"), [
      "* Write 'Kit' everywhere (as on line 3) => A: (開始) --> A: Kit --> B: ((完了))\nA: (開始) --> A: Kit --> B: <Kit?>\nA: Kit --> B: ((完了))",
      "Write 'Ｋit' everywhere (as on line 4) => A: (開始) --> A: Ｋit --> B: ((完了))\nA: (開始) --> A: Ｋit --> B: <Kit?>\nA: Ｋit --> B: ((完了))",
    ]);
    // Written as often as each other: nobody can tell which is meant
    const even = `${head}A: (開始) --> A: Kit --> B: ((完了))\nA: (開始) --> A: Ｋit --> B: ((完了))`;
    assert.deepStrictEqual(fixed(even, "similar-names").map((f) => f.startsWith("*")), [false, false]);
  });

  it("offers both spellings of a name spelled two ways, and neither as the likely one", () => {
    const source = `${head}A: (開始) --> A: サーバー --> B: ((完了))\nA: (開始) --> A: [[ サーバ ]] --> B: ((完了))`;
    assert.deepStrictEqual(fixed(source, "variant-names"), [
      "Write 'サーバー' everywhere (as on line 3) => A: (開始) --> A: サーバー --> B: ((完了))\nA: (開始) --> A: [[ サーバー ]] --> B: ((完了))",
      "Write 'サーバ' everywhere (as on line 4) => A: (開始) --> A: サーバ --> B: ((完了))\nA: (開始) --> A: [[ サーバ ]] --> B: ((完了))",
    ]);
    // Nor the one written more often: two spellings may be two steps on purpose
    assert.deepStrictEqual(fixed(`${source}\nA: サーバー --> B: ((完了))`, "variant-names").map((f) => f.startsWith("*")), [false, false]);
  });

  it("offers no spelling that would give one step two shapes or two links", () => {
    const shapes = `${head}A: (開始) --> A: <Kit> --> B: ((完了))\nA: (開始) --> A: [[Ｋit]] --> B: ((完了))`;
    assert.deepStrictEqual(fixed(shapes, "similar-names"), []);
    const links = `${head}A: (開始) --> A: Kit --> A: Ｋit --> B: ((完了))\nlink A: Kit = a.svg\nlink A: Ｋit = b.svg`;
    assert.deepStrictEqual(fixed(links, "similar-names"), []);
  });

  it("removes a lane without steps, with its line", () => {
    assert.deepStrictEqual(fixed("A = One\nB = Unused  # later\nA: (S) --> A: ((E))", "empty-lane"), ["Remove lane B (Unused) => A = One\nA: (S) --> A: ((E))"]);
    assert.deepStrictEqual(fixed("A = One\r\nA: (S) --> A: ((E))\r\nB = Unused", "empty-lane"), ["Remove lane B (Unused) => A = One\r\nA: (S) --> A: ((E))\r\n"]);
  });

  it("takes a removed lane out of the line of its group too (DD-076)", () => {
    const flow = "A: (S) --> D: ((E))";
    const lanes = "A = One\nB = Two\nC = Three\nD = Four\n";
    /** The source after the removal of each lane without steps, one at a time: what is left below the lanes */
    const removed = (source) =>
      checkDiagram(source)
        .filter((f) => f.kind === "empty-lane")
        .map((f) => {
          const after = applyEdits(source, checkFixes(source, f)[0].edits);
          assert.deepStrictEqual(parse(after).lanes.length, 3, after);
          return after.split("\n").filter((line) => !/^[A-D] = /.test(line)).join("\n");
        });
    // With the comma after it, or the one before the last; the line itself for a group of this lane alone
    assert.deepStrictEqual(removed(`${lanes}group A, B , C = G\n${flow}`), [`group A, C = G\n${flow}`, `group A, B = G\n${flow}`]);
    assert.deepStrictEqual(removed(`${lanes}  group B、C，D ＝ G  # ours\n${flow}`), [`  group C，D ＝ G  # ours\n${flow}`, `  group B、D ＝ G  # ours\n${flow}`]);
    assert.deepStrictEqual(removed(`${lanes}group B = G\ngroup C = H\n${flow}`), [`group C = H\n${flow}`, `group B = G\n${flow}`]);
    // The group as the last line of the file, and a lane of no group beside one
    assert.deepStrictEqual(removed(`${lanes}${flow}\ngroup C = H`), [`${flow}\ngroup C = H`, `${flow}\n`]);
    // The two lines one after the other, in the middle and at the end of the file
    const fix = (source) => applyEdits(source, checkFixes(source, checkDiagram(source)[0])[0].edits);
    assert.strictEqual(fix("A = One\nB = Two\ngroup B = G\nA: (S) --> A: ((E))"), "A = One\nA: (S) --> A: ((E))");
    assert.strictEqual(fix("A = One\nA: (S) --> A: ((E))\nB = Two\ngroup B = G"), "A = One\nA: (S) --> A: ((E))\n");
  });

  it("writes --> for an arrow of another notation, every one in the name", () => {
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 受付 -> B: 出荷 --> B: ((完了))`, "looks-like-arrow"), ["* Write --> for '->' => A: (開始) --> A: 受付 --> B: 出荷 --> B: ((完了))"]);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 受付→B:出荷=>A: 確認 --> B: ((完了))`, "looks-like-arrow"), ["* Write --> for '→' => A: (開始) --> A: 受付 --> B:出荷 ==> A: 確認 --> B: ((完了))"]);
    // The nearest arrow (DD-083)
    for (const [arrow, nearest] of [["=>", "==>"], ["-.->", "..>"], ["--", "---"], ["-.-", "---"], ["===", "==>"], ["...", "..>"]]) {
      assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 受付 ${arrow} B: ((完了))`, "looks-like-arrow"), [`* Write ${nearest} for '${arrow}' => A: (開始) --> A: 受付 ${nearest} B: ((完了))`], arrow);
    }
    // What stands before a word that is no lane stays as it is
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 受付 -> B: 出荷 => Note: x --> B: ((完了))`, "looks-like-arrow"), ["* Write --> for '->' => A: (開始) --> A: 受付 --> B: 出荷 => Note: x --> B: ((完了))"]);
  });

  it("turns an arrow that points back round only where that is certainly right (DD-083)", () => {
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 出荷 <-- B: 検品   # back`, "looks-like-arrow"), ["* Write the arrow from the step it leaves: B: 検品 --> A: 出荷 => A: (開始) --> A: 出荷\nB: 検品 --> A: 出荷   # back"]);
    assert.deepStrictEqual(fixed(`${head}  A: (開始) --> A: 出荷 <.. B: [/伝票/]\r\nA: 出荷 --> A: ((完了))`, "looks-like-arrow"), [
      "* Write the arrow from the step it leaves: B: [/伝票/] ..> A: 出荷 =>   A: (開始) --> A: 出荷\r\n  B: [/伝票/] ..> A: 出荷\r\nA: 出荷 --> A: ((完了))",
    ]);
    // From a step that is there already
    assert.deepStrictEqual(fixed(`${head}B: (検品) --> B: 梱包\nA: (開始) --> A: 出荷 <-- B: 梱包`, "looks-like-arrow"), [
      "* Write the arrow from the step it leaves: B: 梱包 --> A: 出荷 => B: (検品) --> B: 梱包\nA: (開始) --> A: 出荷\nB: 梱包 --> A: 出荷",
    ]);
    // The arrow turned round may be there already
    assert.deepStrictEqual(fixed(`${head}B: (検品) --> A: 出荷 <-- B: 検品`, "looks-like-arrow"), ["* Write the arrow from the step it leaves: B: 検品 --> A: 出荷 => B: (検品) --> A: 出荷\nB: 検品 --> A: 出荷"]);
    // Not last on its line, written twice, in a list, two arrows, nothing before the arrow
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 出荷 <-- B: 検品 ..> A: ((完了))`, "looks-like-arrow"), []);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 出荷 <-- B: 検品\nA: 出荷 <-- B: 検品`, "looks-like-arrow"), []);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> {\n  A: 出荷 <-- B: 検品\n}`, "looks-like-arrow"), []);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 出荷 <-- B: 検品 <-- A: 受付`, "looks-like-arrow"), []);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: 出荷 -> B: 検品 <-- A: 受付`, "looks-like-arrow"), []);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: <-- B: 検品`, "looks-like-arrow"), []);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: (出荷 <-- B: 検品)`, "looks-like-arrow"), []);
    // A fixed source that does not parse: one step with two shapes
    assert.deepStrictEqual(fixed(`${head}A: <出荷> --> B: ((完了))\nA: (出荷) <-- B: 検品`, "looks-like-arrow"), []);
  });

  it("writes the shape of this DSL for braces, square brackets, and Mermaid's node with its id (DD-083)", () => {
    const forms = [
      ["{在庫?}", "<在庫?>"],
      ["[Start]", "Start"],
      ["([Start])", "(Start)", "(Start)"],
      ["Check[Check the stock]", "Check the stock"],
      ["B{In stock?}", "<In stock?>"],
      ["A([Start])", "(Start)"],
      ["E[(Stock)]", "[(Stock)]"],
    ];
    for (const [written, meant, title = meant] of forms) {
      const source = `${head}A: (開始) --> A: ${written} --> B: ((完了))\nA: ${written} --> B: 出荷 --> B: ((完了))`;
      assert.deepStrictEqual(fixed(source, "looks-like-shape"), [`* Write ${title} => A: (開始) --> A: ${meant} --> B: ((完了))\nA: ${meant} --> B: 出荷 --> B: ((完了))`], written);
    }
    // Where the name meant would hold a shape of another notation itself, or give one step two shapes
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: X[{在庫?}] --> B: ((完了))`, "looks-like-shape"), []);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: {在庫?} --> B: ((完了))\nA: (在庫?) --> B: ((完了))`, "looks-like-shape"), []);
    // The loose end of such a step has the shape's fix only
    assert.deepStrictEqual(fixed(`${head}A: [Start] --> B: ((完了))`, "no-way-in"), []);
  });

  it("puts a space before a full-width arrow that follows kana", () => {
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: サーバーーー＞ B: 出荷 --> B: ((完了))`, "looks-like-arrow"), ["* Put a space before the arrow => A: (開始) --> A: サーバー ーー＞ B: 出荷 --> B: ((完了))"]);
    assert.deepStrictEqual(parse(`${head}A: サーバー ーー＞ B: 出荷`).nodes.map((n) => n.id), ["A:サーバー", "B:出荷"]);
    // Another dash is no arrow, with a space or without
    const [dash] = checkDiagram(`${head}A: (開始) --> A: 受付 ――＞ B: 出荷 --> B: ((完了))`);
    assert.match(dash.message, /'――＞' is no arrow; write -->/);
  });

  it("moves a label between pipes into its arrow, of any kind", () => {
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: <在庫?> -->|はい| B: 出荷 --> B: ((完了))`, "looks-like-label"), [
      "* Write the label inside the arrow: --はい--> => A: (開始) --> A: <在庫?> --はい--> B: 出荷 --> B: ((完了))",
    ]);
    const kinds = [["==>", "==主==>"], ["..>", "..主..>"], ["---", "--主---"], ["<-->", "<--主-->"], ["ーー＞", "ーー主ーー＞"]];
    for (const [arrow, labeled] of kinds) {
      const source = `${head}A: (開始) ${arrow} | 主 |  B: 出荷 --> B: ((完了))`;
      assert.deepStrictEqual(fixed(source, "looks-like-label"), [`* Write the label inside the arrow: --主--> => A: (開始) ${labeled} B: 出荷 --> B: ((完了))`], arrow);
      assert.strictEqual(parse(applyEdits(source, checkFixes(source, checkDiagram(source)[0])[0].edits)).edges[0].label, "主", arrow);
    }
    // An arrow that has its label, and a name that is all pipes, get no fix
    assert.deepStrictEqual(fixed(`${head}A: (開始) --a--> |b| B: 出荷 --> B: ((完了))`, "looks-like-label"), []);
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> |b| --> B: ((完了))`, "looks-like-label"), []);
  });

  it("writes a full-width alias and full-width shape brackets in half width", () => {
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> Ｂ： 出荷 --> B: ((完了))`, "looks-like-lane"), ["* Write the alias in half width: B: => A: (開始) --> B: 出荷 --> B: ((完了))"]);
    // After a lane of its own, the alias would stay a part of the name
    assert.deepStrictEqual(fixed(`${head}A: (開始) --> A: Ｂ： 出荷 --> B: ((完了))`, "looks-like-lane"), []);
    assert.deepStrictEqual(fixed(`${head}A: （開始） --> B: ((完了))\nA: （開始） --> B: 出荷 --> B: ((完了))`, "looks-like-shape"), [
      "* Write (開始) with half-width brackets => A: (開始) --> B: ((完了))\nA: (開始) --> B: 出荷 --> B: ((完了))",
    ]);
  });

  it("marks a loose end as a start or an end, at its first mention", () => {
    const source = `${head}A: 受付 --> B: 出荷\nA: 受付 --> B: 出荷`;
    assert.deepStrictEqual(fixed(source, "no-way-in"), ["Mark '受付' as a start: (受付) => A: (受付) --> B: 出荷\nA: 受付 --> B: 出荷"]);
    assert.deepStrictEqual(fixed(source, "no-way-out"), ["Mark '出荷' as an end: ((出荷)) => A: 受付 --> B: ((出荷))\nA: 受付 --> B: 出荷"]);
    // A step with another shape is no start, and a name that holds syntax has its own fix
    assert.deepStrictEqual(fixed(`${head}A: <確認> --> B: ((完了))`, "no-way-in"), []);
    assert.deepStrictEqual(fixed(`${head}A: （開始） --> B: ((完了))`, "no-way-in"), []);
  });

  it("returns nothing for a finding of another source", () => {
    const [finding] = checkDiagram(`${head}A: 受付 --> B: ((完了))`);
    assert.deepStrictEqual(checkFixes(`${head}A: (開始) --> B: ((完了))`, finding), []);
    assert.throws(() => checkFixes("A = One\nQ: x", finding), /Undefined lane alias/);
  });

  it("removes a phase without steps, every line of it", () => {
    const source = "A = One\nphase Plan\nA: (S) --> A: Do --> A: ((E))\nphase Later  # not yet\nA: Do --> A: ((E))\nphase Plan\nphase Later\nA: (S) --> A: Do";
    assert.deepStrictEqual(fixed(source, "empty-phase"), ["Remove phase 'Later' => A = One\nphase Plan\nA: (S) --> A: Do --> A: ((E))\nA: Do --> A: ((E))\nphase Plan\nA: (S) --> A: Do"]);
    // The last line of a text has no line end to take along
    assert.deepStrictEqual(fixed("A = One\r\nA: (S) --> A: ((E))\r\nphase Later", "empty-phase"), ["Remove phase 'Later' => A = One\r\nA: (S) --> A: ((E))\r\n"]);
  });

  it("writes one spelling for phases whose names look the same, on every line of the others", () => {
    const source = "A = One\nphase Day 1\nA: (S) --> A: Do\nphase Day １   # the same day\nA: Do --> A: ((E))\n  phase   Day １\nphase Day 2\nA: Do --> A: More --> A: ((E))";
    assert.deepStrictEqual(fixed(source, "similar-phases"), [
      "Write 'Day 1' everywhere (as on line 2) => A = One\nphase Day 1\nA: (S) --> A: Do\nphase Day 1   # the same day\nA: Do --> A: ((E))\n  phase   Day 1\nphase Day 2\nA: Do --> A: More --> A: ((E))",
      "Write 'Day １' everywhere (as on line 4) => A = One\nphase Day １\nA: (S) --> A: Do\nphase Day １   # the same day\nA: Do --> A: ((E))\n  phase   Day １\nphase Day 2\nA: Do --> A: More --> A: ((E))",
    ]);
    // One phase afterwards for the two, with all their steps; the third is as it was
    const [first] = checkFixes(source, checkDiagram(source).find((f) => f.kind === "similar-phases"));
    const after = parse(applyEdits(source, first.edits));
    assert.deepStrictEqual(after.phases, [{ name: "Day 1" }, { name: "Day 2" }]);
    assert.deepStrictEqual(after.nodes.map((n) => n.phase), ["Day 1", "Day 1", "Day 1", "Day 2"]);
  });

  it("gives sound fixes for random diagrams with hostile names", () => fixesShowTogether("fixHostile", FAST.fixHostile));

  it("gives sound fixes for random diagrams with phases", () => fixesShowTogether("fixPhases", FAST.fixPhases));

  it("gives sound fixes for random diagrams with groups of lanes", () => fixesShowTogether("fixGroups", FAST.fixGroups));

  it("gives sound fixes for random diagrams with the forms of other notations (DD-083)", () => fixesShowTogether("fixNotations", FAST.fixNotations));

  it("finds in the samples nothing but loose ends, which may be meant", () => {
    for (const folder of readdirSync(new URL("../examples/", import.meta.url), { withFileTypes: true }).filter((e) => e.isDirectory())) {
      const dir = new URL(`../examples/${folder.name}/`, import.meta.url);
      for (const file of readdirSync(dir).filter((f) => f.endsWith(".swim"))) {
        const found = checkDiagram(readFileSync(new URL(file, dir), "utf8")).filter((f) => f.kind !== "no-way-in" && f.kind !== "no-way-out");
        assert.deepStrictEqual(found, [], `${folder.name}/${file}`);
      }
    }
  });

  it("gives sound fixes for every sample", () => {
    for (const folder of ["business", "service", "stress", "manufacturing", "horizontal", "screen", "technical", "ai"]) {
      const dir = new URL(`../examples/${folder}/`, import.meta.url);
      for (const file of readdirSync(dir).filter((f) => f.endsWith(".swim"))) sound(readFileSync(new URL(file, dir), "utf8"), `${folder}/${file}`);
    }
  });
});

describe("lines of other notations read as something else (DD-084)", () => {
  const head = "C = Customer\nS = Sales\nW = Warehouse\n";
  const found = (source, kind) => checkDiagram(source).filter((f) => f.kind === kind);
  const at = (findings) => findings.map((f) => `${f.kind} ${f.line}:${f.column}`);
  /** The fixes of the first finding of a kind, as "title => fixed source" (a star for the preferred one) */
  const fixed = (source, kind) => {
    const finding = checkDiagram(source).find((f) => f.kind === kind);
    assert.ok(finding, `a ${kind} finding`);
    return checkFixes(source, finding).map((fix) => `${fix.preferred ? "* " : ""}${fix.title} => ${applyEdits(source, fix.edits).slice(source.startsWith(head) ? head.length : 0)}`);
  };

  it("warns about a lane named like the rest of an arrow, before its empty lane", () => {
    const source = "S = Sales\nW = Warehouse\nC => S: Order\nS: (Receive) --> W: ((Pick))";
    const list = checkDiagram(source);
    assert.deepStrictEqual(kinds(list), ["warning looks-like-arrow 3", "warning empty-lane 3"]);
    assert.deepStrictEqual([list[0].column, list[0].nodes], [1, []]);
    assert.strictEqual(
      list[0].message,
      "Lane C ('> S: Order') is a line with '=>' read as the definition of a lane: '=>' is no arrow. A step is written C: Name, and an arrow is --> between two steps: C: Name --> S: Order"
    );
    // No fix: two names are missing
    assert.deepStrictEqual(checkFixes(source, list[0]), []);
    assert.match(found("S = Sales\nC ==> S：Order\nS: (A) --> C: ((B))", "looks-like-arrow")[0].message, /^Lane C \('=> S：Order'\) is a line with '==>' read .* C: Name --> S: Order$/);
    assert.match(found("S = Sales\nC => S:\nS: (A) --> C: ((B))", "looks-like-arrow")[0].message, /C: Name --> S: Name$/);
  });

  it("leaves alone lanes whose names begin with '>' and no defined lane with a colon", () => {
    for (const name of ["> 1M yen", ">= 5", "> S", "> X: y", "Sales > S: Order", "S: Order"]) {
      assert.deepStrictEqual(found(`S = Sales\nB = ${name}\nS: (A) --> B: ((Z))`, "looks-like-arrow"), [], name);
    }
  });

  it("warns about a label that reads like a step, at its arrow", () => {
    const both = found(`${head}S: Ship <-- W: Pick --> C: ((Done))`, "looks-like-step");
    assert.deepStrictEqual(at(both), ["looks-like-step 4:9"]);
    assert.deepStrictEqual([both[0].severity, both[0].nodes], ["warning", ["S:Ship", "C:Done"]]);
    assert.strictEqual(
      both[0].message,
      "The arrow from 'Ship' in lane S to 'Done' in lane C is labeled 'W: Pick', which reads like a step: arrows are written from the step they leave, so write W: Pick --> S: Ship and W: Pick --> C: Done"
    );
    const forms = [
      ["S: Receive -- W: Pick --> C: ((Done))", "'--' before it is no arrow of its own; write S: Receive --> W: Pick --> C: Done, or --- for a line without a head"],
      ["S: Receive ..W: Pick..> C: ((Done))", "'..' before it is no arrow of its own; write S: Receive ..> W: Pick ..> C: Done"],
      ["S: Receive == W：Pick ==> C: ((Done))", "'==' before it is no arrow of its own; write S: Receive ==> W：Pick ==> C: Done"],
      ["S: Receive -- W: Pick --- C: ((Done))", "'--' before it is no arrow of its own; write S: Receive --> W: Pick --- C: Done"],
    ];
    for (const [line, says] of forms) {
      const list = found(head + line, "looks-like-step");
      assert.deepStrictEqual(at(list), ["looks-like-step 4:12"], line);
      assert.ok(list[0].message.includes(says), list[0].message);
    }
    // The labeled arrow, not another one between the same steps
    assert.deepStrictEqual(at(found(`${head}S: (Receive) --> C: ((Done))\nS: Receive -- W: Pick --> C: Done`, "looks-like-step")), ["looks-like-step 5:12"]);
    // Into a list no one line holds both steps: the first mention of the step the arrow leaves
    assert.deepStrictEqual(at(found(`${head}C: (Go)\nS: Receive -- W: Pick --> {\n  C: ((Done))\n}`, "looks-like-step")), ["looks-like-step 5:1"]);
  });

  it("leaves alone labels that are no step of a defined lane", () => {
    for (const label of ["Yes: go", "S", "S:", "at 10:30", "x W: Pick", "W Pick"]) {
      assert.deepStrictEqual(found(`${head}S: (A) --${label}--> C: ((B))`, "looks-like-step"), [], label);
    }
  });

  it("warns about a step named like a lane and written without one", () => {
    const list = found(`${head}C: (Order) --> S`, "looks-like-lane");
    assert.deepStrictEqual(at(list), ["looks-like-lane 4:16"]);
    assert.deepStrictEqual(list[0].nodes, ["C:S"]);
    assert.strictEqual(list[0].message, "'S' in lane C is a step of lane C named like lane S: written without a lane, a step takes the lane before it; a step of lane S is written S: Name");
    // A member of a list without its lane
    assert.deepStrictEqual(at(found(`${head}C: (Order) --> {\n  W\n  S: ((Done))\n}`, "looks-like-lane")), ["looks-like-lane 5:3"]);
    // No fix (the name is missing), and its loose end offers none of its own
    assert.deepStrictEqual(fixed(`${head}C: (Order) --> S`, "looks-like-lane"), []);
    assert.deepStrictEqual(fixed(`${head}C: (Order) --> S`, "no-way-out"), []);
  });

  it("leaves alone a step named like a lane where it is written with its lane", () => {
    assert.deepStrictEqual(found(`${head}C: (Order) --> C: S --> C: ((Done))`, "looks-like-lane"), []);
    assert.deepStrictEqual(found(`${head}C: (Order) --> S\nC: S --> C: ((Done))`, "looks-like-lane"), []);
    assert.deepStrictEqual(found(`${head}C: (Order) --> Sx --> s`, "looks-like-lane"), []);
    // Its loose end is an ordinary one then
    assert.deepStrictEqual(fixed(`${head}C: (Order) --> C: S`, "no-way-out"), ["Mark 'S' as an end: ((S)) => C: (Order) --> C: ((S))"]);
  });

  it("writes the label as a step between two arrows only where that is certainly right", () => {
    assert.deepStrictEqual(fixed(`${head}S: (Receive) -- W: Pick --> C: ((Done))`, "looks-like-step"), [
      "* Write the label as a step between two arrows: --> W: Pick --> => S: (Receive) --> W: Pick --> C: ((Done))",
    ]);
    assert.deepStrictEqual(fixed(`${head}S: (Receive) ..W: Pick..> C: ((Done))`, "looks-like-step"), ["* Write the label as a step between two arrows: ..> W: Pick ..> => S: (Receive) ..>W: Pick..> C: ((Done))"]);
    assert.deepStrictEqual(fixed(`${head}S: (Receive) ==W: Pick==> C: ((Done))`, "looks-like-step"), ["* Write the label as a step between two arrows: ==> W: Pick ==> => S: (Receive) ==>W: Pick==> C: ((Done))"]);
    // The second of two on one line
    const two = `${head}S: (Receive) -- W: Pick --> C: Done -- W: Pack --> S: ((End))`;
    assert.deepStrictEqual(
      checkDiagram(two).filter((f) => f.kind === "looks-like-step").flatMap((f) => checkFixes(two, f).map((fix) => `${f.column} ${fix.title}`)),
      ["14 Write the label as a step between two arrows: --> W: Pick -->", "37 Write the label as a step between two arrows: --> W: Pack -->"]
    );
    // On the line of the labeled arrow
    assert.deepStrictEqual(fixed(`${head}S: (Receive) --> C: ((Done))\nS: Receive -- W: Pick --> C: Done`, "looks-like-step"), [
      "* Write the label as a step between two arrows: --> W: Pick --> => S: (Receive) --> C: ((Done))\nS: Receive --> W: Pick --> C: Done",
    ]);
    // Two-way, without a head, into a list
    assert.deepStrictEqual(fixed(`${head}S: (Ship) <-- W: Pick --> C: ((Done))`, "looks-like-step"), []);
    assert.deepStrictEqual(fixed(`${head}S: (Ship) -- W: Pick --- C: ((Done))`, "looks-like-step"), []);
    assert.deepStrictEqual(fixed(`${head}S: (Go)\nS: Receive -- W: Pick --> {\n  C: ((Done))\n}`, "looks-like-step"), []);
    // Written twice: one fix would leave the finding
    assert.deepStrictEqual(fixed(`${head}S: (Receive) -- W: Pick --> C: ((Done))\nS: Receive -- W: Pick --> C: Done`, "looks-like-step"), []);
    // A step that would look like another one, and a step that would have two shapes
    assert.deepStrictEqual(fixed(`${head}S: (Receive) -- W: Pick --> C: ((Done))\nW: (pick) --> C: Done`, "looks-like-step"), []);
    assert.deepStrictEqual(fixed(`${head}S: (Receive) -- W: (Pick) --> C: ((Done))\nW: <Pick> --yes--> C: Done`, "looks-like-step"), []);
  });
});

describe("lists written as JSON and Mermaid write them (DD-116)", () => {
  const LANES = "A = Sales\nB = Warehouse\n";
  /** The warnings of a source after its first fix of the first warning is applied */
  const fixed = (source) => {
    const [finding] = checkDiagram(source).filter((f) => f.severity === "warning");
    const [fix] = checkFixes(source, finding);
    return { finding, fix, after: applyEdits(source, fix.edits) };
  };

  it("warns about a name that ends in a comma or a semicolon, and takes the mark off wherever it is written", () => {
    const source = `${LANES}A: (Start) --> {\n  B: Pick,\n  B: Pack,\n  B: Label\n} --> A: ((Ship))\nB: Pick, --> B: Weigh --> A: ((Ship))\n`;
    const found = checkDiagram(source).filter((f) => f.severity === "warning");
    assert.deepStrictEqual(found.map((f) => [f.kind, f.line, f.column, f.nodes]), [["looks-like-shape", 4, 3, ["B:Pick,"]], ["looks-like-shape", 5, 3, ["B:Pack,"]]]);
    assert.strictEqual(found[0].message, "'Pick,' in lane B ends in ',', which is part of its name: steps are not separated by commas (a list has one member per line); write Pick");
    const [fix] = checkFixes(source, found[0]);
    assert.deepStrictEqual(fix, { title: "Take the ',' off the end of the name", preferred: true, edits: [{ line: 4, column: 10, endLine: 4, endColumn: 11, text: "" }, { line: 8, column: 8, endLine: 8, endColumn: 9, text: "" }] });
    const after = applyEdits(applyEdits(source, fix.edits), checkFixes(source, found[1])[0].edits);
    assert.deepStrictEqual(parse(after).nodes.map((n) => n.id).sort(), ["A:Ship", "A:Start", "B:Label", "B:Pack", "B:Pick", "B:Weigh"]);
    assert.deepStrictEqual(checkDiagram(after), []);
  });

  it("knows the marks in full width and Mermaid's semicolon, with spaces before them, and leaves a character reference alone", () => {
    for (const [name, mark, meant] of [["ピック、", "、", "ピック"], ["Pick，", "，", "Pick"], ["Pick ;", ";", "Pick"], ["Pick；", "；", "Pick"]]) {
      const source = `${LANES}A: (Start) --> B: ${name} --> A: ((Ship))\n`;
      const { finding, fix, after } = fixed(source);
      assert.match(finding.message, new RegExp(`ends in '${mark}'.*; write ${meant}$`), name);
      assert.ok(fix.preferred, name);
      assert.deepStrictEqual(parse(after).nodes.map((n) => n.label), ["Start", meant, "Ship"], name);
    }
    for (const name of ["Tom &amp;", "A &#x3C;", "Pick, then pack", ","]) assert.deepStrictEqual(checkDiagram(`${LANES}A: (Start) --> B: ${name} --> A: ((Ship))\n`), [], name);
  });

  it("tells steps in braces between commas on one line to be a list, one member per line, and writes it so", () => {
    const source = `${LANES}A: (Start) --> { B: Pick, B: Pack } --> A: ((Ship))\n`;
    const found = checkDiagram(source).filter((f) => f.kind === "looks-like-shape");
    assert.strictEqual(found.length, 1);
    assert.match(found[0].message, /^'\{ B: Pick, B: Pack \}' in lane A is one plain step: braces on one line make no list, and commas do not separate steps; write \{ at the end of the line before the members, each of the 2 members on a line of its own, and \} at the start of the line after them$/);
    assert.doesNotMatch(found[0].message, /decision/);
    const [fix] = checkFixes(source, found[0]);
    assert.deepStrictEqual([fix.title, fix.preferred], ["Write the 2 members as a list, one per line", true]);
    const after = applyEdits(source, fix.edits);
    assert.strictEqual(after, `${LANES}A: (Start) --> {\n  B: Pick\n  B: Pack\n} --> A: ((Ship))\n`);
    assert.deepStrictEqual(checkDiagram(after), []);
    // Full-width commas, a full-width colon, and an indented line
    const plain = fixed("A = Sales\n  A: (Start) --> {A: Pick、A：Pack、A: Label} --> A: ((Ship))\n");
    assert.strictEqual(plain.after, "A = Sales\n  A: (Start) --> {\n    A: Pick\n    A：Pack\n    A: Label\n  } --> A: ((Ship))\n");
    // Braces without a comma are still a decision, and a list written twice gets no fix
    assert.match(checkDiagram(`${LANES}A: (Start) --> A: {Paid?} --> A: ((Ship))\n`).find((f) => f.kind === "looks-like-shape").message, /for a decision write <Paid\?>/);
    const twice = `${LANES}A: (Start) --> { B: Pick, B: Pack } --> A: ((Ship))\nA: { B: Pick, B: Pack } --> A: Bill --> A: ((Ship))\n`;
    assert.deepStrictEqual(checkFixes(twice, checkDiagram(twice).find((f) => f.kind === "looks-like-shape")), []);
    // Inside a list, a list would be nested, which does not parse: no fix
    const inside = `${LANES}A: (Start) --> {\n  { B: Pick, B: Pack }\n  B: Label\n} --> A: ((Ship))\n`;
    assert.deepStrictEqual(checkFixes(inside, checkDiagram(inside).find((f) => f.kind === "looks-like-shape")), []);
  });

  it("keeps braces with commas a decision unless every part between them is a step with a lane's alias, in both languages", () => {
    /** The braces hint of a step written as a decision with two answers out */
    const hint = (question, locale) => {
      const source = `${LANES}A: (Start) --> A: {${question}}\nA: {${question}} --yes--> B: ((Done))\nA: {${question}} --no--> A: ((Wait))\n`;
      const finding = checkDiagram(source, { locale }).find((f) => f.kind === "looks-like-shape");
      return { message: finding.message, fixes: checkFixes(source, finding, { locale }).map((f) => [f.title, f.preferred]) };
    };
    for (const question of ["Paid, shipped?", "1,000 yen or more?", "入金済み、出荷済み?", "B: Pick, Pack", "Q: Pick, R: Pack", "B: Pick?, Pack?"]) {
      assert.deepStrictEqual(hint(question, "en"), { message: `'{${question}}' in lane A is a plain step: braces make no decision; for a decision write <${question}>`, fixes: [[`Write <${question}>`, true]] }, question);
      assert.deepStrictEqual(hint(question, "ja"), { message: `レーン A の「{${question}}」は普通のステップです。波括弧では分岐になりません。分岐にするには「<${question}>」と書いてください`, fixes: [[`「<${question}>」と書く`, true]] }, question);
    }
    // Every part a step with a lane's alias is a list, also with a question mark and answers out:
    // the aliases decide; written three times, the list gets no fix
    for (const question of ["B: Pick?, B: Pack?", "A: Pick、B: Pack"]) {
      assert.match(hint(question, "en").message, /is one plain step: braces on one line make no list/, question);
      assert.match(hint(question, "ja").message, /1 行に書いた波括弧はリストにならず/, question);
      assert.deepStrictEqual(hint(question, "en").fixes, [], question);
    }
  });
});

describe("checkDiagram: a step across lanes is a step of each lane it covers (DD-124)", () => {
  const HEAD = "swimlane\nS = Sales\nL = Legal\nC = Cust\n";
  const kinds = (body) => checkDiagram(HEAD + body).map((f) => f.kind);

  it("finds nothing in a diagram that is right", () => {
    assert.deepStrictEqual(kinds("S: (Go) --> S+L: Review --> C: ((End))\nS+L: Review --> C: ((End))\n"), []);
  });

  it("finds a name spelled another way in a lane it covers, not only in its home lane", () => {
    const findings = checkDiagram(HEAD + "S: (Go) --> S+L: Review --> C: ((End))\nS: (Go) --> L: review --> C: ((End))\n");
    const similar = findings.filter((f) => f.kind === "similar-names");
    assert.strictEqual(similar.length, 1);
    assert.match(similar[0].message, /in lane L/);
    assert.deepStrictEqual(similar[0].nodes, ["S:Review", "L:review"]);
    const variant = checkDiagram(HEAD + "S: (Go) --> S+L: Reveiw --> C: ((End))\nS: (Go) --> L: Review --> C: ((End))\n", { locale: "ja" }).filter((f) => f.kind === "variant-names");
    assert.strictEqual(variant.length, 1);
    assert.match(variant[0].message, /レーン L の/);
  });

  it("names a step across lanes with all its lanes, in English and in Japanese", () => {
    const body = "S: (Go) --> S+L: Review\nC: ((End))\n";
    const out = (locale) => checkDiagram(HEAD + body, { locale }).find((f) => f.kind === "no-way-out").message;
    assert.strictEqual(out("en"), "'Review' in lane S+L (Sales+Legal) leads nowhere; mark an end as ((Name))");
    assert.match(out("ja"), /^レーン S\+L（「Sales\+Legal」）の「Review」から/);
  });

  it("reports two steps across the same lanes once, not once per lane", () => {
    const findings = checkDiagram(HEAD + "S: (Go) --> S+L: Review --> C: ((End))\nS: (Go) --> S+L: review --> C: ((End))\n");
    assert.strictEqual(findings.filter((f) => f.kind === "similar-names").length, 1);
  });
});

describe("an arrow behind a '#' (DD-084)", () => {
  const HEAD = "A = Team A\nB = Team B\n";
  const found = (source, options) => checkDiagram(source, options).filter((f) => f.kind === "arrow-in-comment");
  /** The lines and columns of the notes on a text below the two lanes, the first of its lines being line 1 */
  const places = (text) => found(HEAD + text).map((f) => `${f.line - 2}:${f.column}`);
  /** The text below the two lanes as the one fix of its one note leaves it, or null without a fix */
  const fixed = (text) => {
    const [finding, ...more] = found(HEAD + text);
    assert.ok(finding && more.length === 0, text);
    const [fix, ...others] = checkFixes(HEAD + text, finding);
    assert.strictEqual(others.length, 0);
    return fix ? applyEdits(HEAD + text, fix.edits).slice(HEAD.length) : null;
  };

  it("is noted with what is not read, and the fix gives the statement back", () => {
    const source = `${HEAD}A: Ticket # 42 --> B: Fix`;
    assert.deepStrictEqual(found(source), [
      {
        severity: "note",
        kind: "arrow-in-comment",
        message:
          "'# 42 --> B: Fix' is not read: '#' between spaces begins a comment, and this one holds an arrow. To keep '#' in the text, write it against the next word: '#42'; if a comment is meant, put it on a line of its own",
        line: 3,
        column: 11,
        nodes: ["A:Ticket"],
      },
    ]);
    const [ja] = found(source, { locale: "ja" });
    assert.match(ja.message, /「# 42 --> B: Fix」は読まれません.*「#42」/);
    const [fix, ...more] = checkFixes(source, found(source)[0]);
    assert.deepStrictEqual([fix, more], [{ title: "Write '#42' as a part of the text", edits: [{ line: 3, column: 12, endLine: 3, endColumn: 13, text: "" }] }, []]);
    const after = applyEdits(source, fix.edits);
    assert.strictEqual(after, `${HEAD}A: Ticket #42 --> B: Fix`);
    assert.deepStrictEqual(parse(after).edges.map((e) => [e.from, e.to]), [["A:Ticket #42", "B:Fix"]]);
    assert.deepStrictEqual(found(after), []);
  });

  it("is noted for every form of an arrow, half and full width", () => {
    for (const arrow of ["-->", "---", "<-->", "..>", "<..>", "==>", "<==>", "--yes-->", "--yes---", "..yes..>", "==yes==>", "ーー＞", "＝＝＞", "。。＞", "ーーはいーー＞"]) {
      assert.deepStrictEqual(places(`A: Ticket # 42 ${arrow} B: Fix`), ["1:11"], arrow);
      assert.strictEqual(fixed(`A: Ticket # 42 ${arrow} B: Fix`), `A: Ticket #42 ${arrow} B: Fix`);
    }
    assert.strictEqual(fixed("A: 受付　＃　42 --> B: 対応"), "A: 受付　＃42 --> B: 対応");
    assert.strictEqual(fixed("A: Ticket #   --> B: Fix"), "A: Ticket #--> B: Fix");
    // The '#' may stand inside the label of the arrow that it hides
    assert.strictEqual(fixed("A: Ticket --no # 4--> B: Fix"), "A: Ticket --no #4--> B: Fix");
  });

  it("is not noted on a line that is a comment from its start, or for a comment without an arrow", () => {
    for (const text of [
      "# A: Ticket --> B: Fix\nA: Go",
      "  # A: Ticket --> B: Fix\nA: Go",
      "＃ A: Ticket --> B: Fix\nA: Go",
      "A: Go -->\n  # A: Ticket --> B: Fix\n  B: Fix",
      "A: Go --> B: Fix  # first step",
      "A: Go #42 --> B: Fix",
      "A: C# --> B: Fix",
      "A: Go --> B: Fix #",
      "A: Go --> B: Fix # a -> b, a → b, pre--check",
      // Rules drawn with dashes: a line without a head stands between two texts
      "A: Go --> B: Fix # ------",
      "A: Go --> B: Fix # --- the end ---",
      "A: Go --> B: Fix # === the end ===",
    ])
      assert.deepStrictEqual(places(text), [], text);
  });

  it("is noted on each line of a statement and of a list, with a fix where the statement comes back", () => {
    assert.strictEqual(fixed("A: Go --> B: Fix # 4 -->\n  A: Done"), "A: Go --> B: Fix #4 -->\n  A: Done");
    assert.strictEqual(fixed("A: Go -->\n  B: Fix # 4 --> A: Done"), "A: Go -->\n  B: Fix #4 --> A: Done");
    // Below an arrow the statement goes on with the next line, whose arrow would be lost
    assert.strictEqual(fixed("A: Go --> # 4 --> A: Done\n  B: Fix"), null);
    assert.strictEqual(fixed("A: Go --> {\n  B: Ticket # 4 --> Fix\n  B: Pack\n} --> A: Done"), "A: Go --> {\n  B: Ticket #4 --> Fix\n  B: Pack\n} --> A: Done");
    assert.strictEqual(fixed("A: Go --> {\n  B: Pack\n} --> A: Ticket # 4 --> B: Fix"), "A: Go --> {\n  B: Pack\n} --> A: Ticket #4 --> B: Fix");
    assert.strictEqual(fixed("A: Go --> { # 4 --> 5\n  B: Pack\n}"), null);
    assert.strictEqual(fixed("A: Go --> {\n  B: Pack\n} # --> A: Done"), null);
    assert.deepStrictEqual(places("A: Go # 1 --> B: Fix\nA: Stop # 2 --> B: End"), ["1:7", "2:9"]);
  });

  it("has no fix where the step is written at another place too: its name would change here alone", () => {
    assert.strictEqual(fixed("A: Go --> B: Ship # was --> A: Bill\nB: Ship --> A: Done"), null);
    assert.strictEqual(fixed("ids\nA@1: Go --> B@2: Ship\n@2 # 4 --> A@3: Done"), null);
    assert.strictEqual(fixed("ids\nA@1: Ticket # 42 --> B@2: Fix"), "ids\nA@1: Ticket #42 --> B@2: Fix");
  });

  it("has no fix that brings a new warning, or that leaves the arrow in a comment", () => {
    assert.strictEqual(fixed("A: Go # 4 -> B: Fix --> A: Done"), null);
    assert.strictEqual(fixed("A: Go # 4 # 5 --> B: Fix"), null);
  });

  it("is noted on lines of text and definitions as well, without a fix: they hold no statement", () => {
    for (const text of [
      "title Ticket # 42 --> Fix\nA: Go",
      "phase Ticket # 42 --> Fix\nA: Go",
      "A: Go\nnote A: Go = Ticket # 42 --> Fix",
      "A: Go\nmark A: Go # 42 --> Fix",
      "C = Team C # C --> A",
      "group A, B = Us # A --> B",
      "legend --> = Order # A --> B",
    ]) {
      assert.strictEqual(places(text).length, 1, text);
      assert.strictEqual(fixed(text), null, text);
    }
    assert.strictEqual(found("swimlane # A --> B\nA = L\nA: Go").length, 1);
  });

  it("names a long comment and a long word shortened", () => {
    const [{ message }] = found(`${HEAD}A: Go # ${"受付".repeat(40)}-->B: Fix`);
    assert.ok(message.includes(`'# ${"受付".repeat(18)}受…'`), message);
    assert.ok(message.includes(`'#${"受付".repeat(19)}…'`), message);
    assert.match(found(`${HEAD}A: Go # 42-->B:Fix`)[0].message, /'#42';/);
  });

  it("is given to no sample and to no diagram in the documents", () => {
    const root = new URL("..", import.meta.url);
    const files = ["README.md", "README.ja.md", ...["docs", "examples"].flatMap((dir) => readdirSync(new URL(dir, root), { recursive: true }).map((f) => `${dir}/${f}`))].filter((f) => /\.(swim|md|txt)$/.test(f));
    let read = 0;
    for (const file of files) {
      const text = readFileSync(new URL(file, root), "utf8");
      const sources = file.endsWith(".swim") ? [text] : [...text.matchAll(/^```\w*\n([^]*?)^```/gm)].map((m) => m[1]);
      for (const source of sources) {
        let findings;
        try {
          findings = found(source);
        } catch {
          continue; // Not a diagram, or a part of one
        }
        read++;
        assert.deepStrictEqual(findings, [], file);
      }
    }
    assert.ok(read > 50, `${read} diagrams`);
  });
});

describe("the check takes the statements as written (DD-139)", () => {
  const branches = (source) => checkDiagram(source).filter((f) => f.kind === "unlabeled-branch").map((f) => `${f.nodes.join(" > ")} ${f.line}:${f.column}`);

  it("finds an arrow wherever a statement writes it: before, in, and behind a list, with and without spaces", () => {
    const source = [
      "A = L",
      "B = M",
      "A: <Q?> --> {",
      "              B: <M?>-->B: Y",
      "  B: <V?>",
      "} --> B: <R?> ==> B: X --> A: <T?> -->",
      "  A: Z",
      "A: Q? --> A: Z",
      "B: M? --> A: Z",
      "B: V? --> A: Z",
      "B: R? --> A: Z",
      "A: T? --> B: X",
    ].join("\n");
    // An arrow into a list is found where the first member begins further right; one behind a list from no member
    assert.deepStrictEqual(branches(source), [
      "A:Q? > B:M? 3:9",
      "A:Q? > B:V? 3:1",
      "B:M? > B:Y 4:22",
      "B:V? > B:R? 5:3",
      "B:R? > B:X 6:15",
      "A:T? > A:Z 6:36",
      "A:Q? > A:Z 8:7",
      "B:M? > A:Z 9:7",
      "B:V? > A:Z 10:7",
      "B:R? > A:Z 11:7",
      "A:T? > B:X 12:7",
    ]);
  });

  it("takes no arrow from the text of a note", () => {
    const source = ["A = L", "A: <Q?> --no--> A: X", "note A: Q? = see --> below", `${" ".repeat(40)}A: Y --> A: X`, "A: Q? --> A: Y"].join("\n");
    assert.deepStrictEqual(branches(source), ["A:Q? > A:Y 5:7"]);
  });

  it("moves a label between pipes into the last arrow of the line above, and into the one behind a list", () => {
    for (const [source, fixed] of [
      ["A = L\nA: X --> A: Y ==>\n  |yes| Z", "A = L\nA: X --> A: Y ==yes==>\n  Z"],
      ["A = L\nA: X --> {\n  Y\n} --> A: |yes| Z", "A = L\nA: X --> {\n  Y\n} --yes--> A: Z"],
    ]) {
      const [finding] = checkDiagram(source).filter((f) => f.kind === "looks-like-label");
      assert.deepStrictEqual(checkFixes(source, finding).map(({ edits }) => applyEdits(source, edits)), [fixed]);
    }
  });

  it("takes a line with only spaces and control characters before its \"#\" for a comment from its start", () => {
    assert.deepStrictEqual(checkDiagram("A = L\nA: (X) --> A: ((Y))\n \u0000# A: X --> A: Z"), []);
  });
});

describe("what is invisible in a name is shown (DD-152)", () => {
  const SOURCE = "A = Sa\u200Bles\nB = Empty\u00AD\nA: (Start) --> A: Review --> A: ((Done))\nA: (Start) --> A: Review\u200B";
  it("writes a character that shows nothing as its code wherever a message quotes a name, in both languages", () => {
    const said = (locale) => checkDiagram(SOURCE, { locale }).map((f) => f.message);
    assert.deepStrictEqual(said("en"), [
      "Lane B (Empty<U+00AD>) has no steps",
      "'Review' and 'Review<U+200B>' in lane A differ only in characters that look the same (an invisible character, another dash, or a letter of another script), so they are 2 separate steps",
      "'Review<U+200B>' in lane A (Sa<U+200B>les) leads nowhere; mark an end as ((Name))",
    ]);
    assert.deepStrictEqual(said("ja"), [
      "レーン B（「Empty<U+00AD>」）にステップがありません",
      "レーン A の「Review」と「Review<U+200B>」は、見た目が同じ文字（見えない文字、別のダッシュ、別の文字体系の文字）だけが違うため、別々の 2 個のステップになっています",
      "レーン A（「Sa<U+200B>les」）の「Review<U+200B>」から、どこへも矢印が出ていません。終了なら「((名前))」と書いてください",
    ]);
  });

  it("quotes a name as written where the character is part of what is seen", () => {
    const name = "\u26A0\uFE0F Alert";
    assert.deepStrictEqual(checkDiagram(`A = L\nA: (Start) --> A: ${name}`).map((f) => f.message), [`'${name}' in lane A (L) leads nowhere; mark an end as ((Name))`]);
  });

  it("shows it in the titles of the fixes too, whose edits write the name itself", () => {
    const finding = checkDiagram(SOURCE).find((f) => f.kind === "similar-names");
    const fixes = checkFixes(SOURCE, finding);
    assert.deepStrictEqual(fixes.map((f) => f.title), ["Write 'Review' everywhere (as on line 3)", "Write 'Review<U+200B>' everywhere (as on line 4)"]);
    assert.deepStrictEqual(fixes.map((f) => f.edits.map((e) => e.text)), [["Review"], ["Review\u200B"]]);
    assert.deepStrictEqual(checkFixes(SOURCE, finding, { locale: "ja" }).map((f) => f.title), ["すべて「Review」と書く（3 行目のとおり）", "すべて「Review<U+200B>」と書く（4 行目のとおり）"]);
  });
});

describe("a name with a blank and the same name without (DD-047)", () => {
  const between = (a, b) => `A = L\nA: (Start) --> A: ${a} --> A: ((Done))\nA: (Start) --> A: ${b} --> A: ((Done))`;
  const about = (a, b) => checkDiagram(between(a, b)).map((f) => `${f.severity} ${f.kind}`);

  it("warns about the pair as about any other difference of blanks, once, in both languages", () => {
    for (const [a, b] of [["部品 揃い", "部品揃い"], ["部品　揃い", "部品揃い"], ["Check order", "Checkorder"], ["check Order", "ＣheckOrder"], ["第 2 工程", "第2工程"]]) {
      assert.deepStrictEqual(about(a, b), ["warning similar-names"], `${a} / ${b}`);
    }
    const [en] = checkDiagram(between("Check order", "Checkorder"));
    assert.strictEqual(en.message, "'Check order' and 'Checkorder' in lane A differ only in character width, spaces, or case, so they are 2 separate steps");
    const [ja] = checkDiagram(between("部品 揃い", "部品揃い"), { locale: "ja" });
    assert.strictEqual(ja.message, "レーン A の「部品 揃い」と「部品揃い」は、文字の幅・空白・大文字小文字だけが違うため、別々の 2 個のステップになっています");
  });

  it("tells a blank and a look-alike letter together as characters that look the same", () => {
    const [finding] = checkDiagram(between("Check order", "Checkоrder")); // a Cyrillic letter
    assert.match(finding.message, /differ only in characters that look the same/);
  });

  it("lets a blank between two numbers stand: without it they are another number", () => {
    assert.deepStrictEqual(about("Lot 1 2", "Lot 12"), []);
    // The kind of blank does not matter there either
    assert.deepStrictEqual(about("Lot 1 2", "Lot 1　2"), ["warning similar-names"]);
  });

  it("offers each spelling, and the finding is gone after it", () => {
    for (const [a, b] of [["部品 揃い", "部品揃い"], ["Check order", "Checkorder"]]) {
      const source = between(a, b);
      const [finding] = checkDiagram(source);
      const fixes = checkFixes(source, finding);
      assert.deepStrictEqual(fixes.map((f) => applyEdits(source, f.edits)), [between(a, a), between(b, b)]);
      for (const fix of fixes) assert.deepStrictEqual(checkDiagram(applyEdits(source, fix.edits)), []);
    }
  });

  it("is no matter of phases and of answers, whose names keep their blanks", () => {
    assert.deepStrictEqual(checkDiagram("A = L\nphase Day one\nA: (Start) --> A: Do\nphase Dayone\nA: Do --> A: ((Done))").map((f) => f.kind), []);
  });
});
