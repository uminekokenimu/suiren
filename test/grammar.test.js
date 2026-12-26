/**
 * Tests for the VS Code highlighting (DD-053): vscode/syntaxes/*.json run in
 * vscode-textmate with the Oniguruma regex engine, as VS Code runs them. The
 * grammar is held to the parser: on every sample, the arrow labels, lane
 * references, and decisions it marks are the ones the parser reads.
 */

import { describe, it, before } from "node:test";
import assert from "node:assert";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parse, findSwimlaneBlocks } from "../dist/index.js";

const require = createRequire(import.meta.url);
const vsctm = require("vscode-textmate");
const oniguruma = require("vscode-oniguruma");
const root = fileURLToPath(new URL("..", import.meta.url));

/** Grammar files by scope; the host Markdown grammar is a stand-in with no rules */
const GRAMMARS = {
  "source.swimlane": JSON.parse(readFileSync(join(root, "vscode/syntaxes/swimlane.tmLanguage.json"), "utf8")),
  "markdown.swimlane.codeblock": JSON.parse(readFileSync(join(root, "vscode/syntaxes/swimlane-markdown.tmLanguage.json"), "utf8")),
  "text.html.markdown": { scopeName: "text.html.markdown", patterns: [] },
};

let registry;
before(async () => {
  await oniguruma.loadWASM(readFileSync(require.resolve("vscode-oniguruma/release/onig.wasm")).buffer);
  registry = new vsctm.Registry({
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new oniguruma.OnigScanner(patterns),
      createOnigString: (text) => new oniguruma.OnigString(text),
    }),
    loadGrammar: async (scope) => (GRAMMARS[scope] ? vsctm.parseRawGrammar(JSON.stringify(GRAMMARS[scope]), `${scope}.json`) : null),
    getInjections: (scope) => (scope === "text.html.markdown" ? ["markdown.swimlane.codeblock"] : undefined),
  });
});

/** Tokens of every line: [text, scopes without the root scope] */
async function tokenize(text, scope = "source.swimlane") {
  const grammar = await registry.loadGrammar(scope);
  let stack = vsctm.INITIAL;
  return text.split(/\r?\n/).map((line) => {
    const result = grammar.tokenizeLine(line, stack);
    stack = result.ruleStack;
    return result.tokens.map((t) => [line.slice(t.startIndex, t.endIndex), t.scopes.slice(1)]);
  });
}
/** The texts of the tokens that have a scope starting with the prefix */
const texts = (lines, prefix) => lines.flat().filter(([, scopes]) => scopes.some((s) => s.startsWith(prefix))).map(([text]) => text.trim());
const scopeOf = (lines, text) => lines.flat().find(([t]) => t === text)?.[1].at(-1);

describe("Swimlane grammar", () => {
  it("marks the header, lanes, arrows, labels, shapes, links, legends, lists, and comments", async () => {
    const lines = await tokenize(
      [
        "swimlane horizontal screen",
        "# Order flow",
        "A = Customer  # a lane",
        "A: (Order) --> S: <In stock?> --yes--> S: Ship ==> A: ((Received))",
        "CL: Build <..sync..> DV: [(Audit log)] --- CL: [[Sub plan]]",
        "MC: Order --> {",
        "  WH: [/Bolt list/]",
        "} --> C1: [= Kit =] ..> BUS: [> Sent >] --> T: [@ Wait 4 h @]",
        "link FS: [[出張修理]] = field-repair.svg",
        "legend ==> = Material flow",
      ].join("\n")
    );
    const expect = [
      ["swimlane", "keyword.other.header.swimlane"],
      [" horizontal screen", "constant.language.option.swimlane"],
      ["#", "punctuation.definition.comment.swimlane"],
      ["Customer", "string.unquoted.lane-title.swimlane"],
      ["(", "storage.type.shape.start.begin.swimlane"],
      ["In stock?", "entity.name.decision.swimlane"],
      ["yes", "string.unquoted.label.swimlane"],
      ["==>", "keyword.control.flow.thick.swimlane"],
      ["((", "storage.type.shape.end.begin.swimlane"],
      ["sync", "string.unquoted.label.swimlane"],
      ["[(", "storage.type.shape.datastore.begin.swimlane"],
      ["---", "keyword.control.flow.swimlane"],
      ["]]", "storage.type.shape.subprocess.end.swimlane"],
      ["{", "punctuation.section.braces.begin.swimlane"],
      ["[/", "storage.type.shape.document.begin.swimlane"],
      ["}", "punctuation.section.braces.end.swimlane"],
      ["[=", "storage.type.shape.parallel.begin.swimlane"],
      ["..>", "keyword.control.flow.dotted.swimlane"],
      ["[>", "storage.type.shape.message.begin.swimlane"],
      ["@]", "storage.type.shape.timer.end.swimlane"],
      ["link", "keyword.other.link.swimlane"],
      ["field-repair.svg", "markup.underline.link.swimlane"],
      ["legend", "keyword.other.legend.swimlane"],
      ["Material flow", "string.unquoted.legend.swimlane"],
    ];
    for (const [text, scope] of expect) assert.strictEqual(scopeOf(lines, text), scope, text);
    assert.deepStrictEqual(texts(lines, "entity.name.type.lane"), ["A", "A", "S", "S", "A", "CL", "DV", "CL", "MC", "WH", "C1", "BUS", "T", "FS"]);
    assert.deepStrictEqual(texts(lines.slice(2, 3), "comment"), ["#", "a lane"]);
  });

  it("marks arrows, lanes, and comments typed in full width as the parser reads them (DD-065)", async () => {
    const lines = await tokenize(
      ["＃ 受注", "A ＝ 受付", "A：受付 ーー＞ B: <在庫?> ーーはいーー＞ B: 出荷 ＝＝＞ A: ((完了))", "B: 出荷 。。控え。。＞ B: [(台帳)] ーー＞ ｛", "  A: 連絡", "｝ ーー＞ A: 完了"].join("\n")
    );
    assert.strictEqual(scopeOf(lines, "＃"), "punctuation.definition.comment.swimlane");
    assert.strictEqual(scopeOf(lines, "ーー＞"), "keyword.control.flow.swimlane");
    assert.strictEqual(scopeOf(lines, "＝＝＞"), "keyword.control.flow.thick.swimlane");
    assert.strictEqual(scopeOf(lines, "はい"), "string.unquoted.label.swimlane");
    assert.strictEqual(scopeOf(lines, "控え"), "string.unquoted.label.swimlane");
    assert.strictEqual(scopeOf(lines, "在庫?"), "entity.name.decision.swimlane");
    assert.strictEqual(scopeOf(lines, "｛"), "punctuation.section.braces.begin.swimlane");
    assert.strictEqual(scopeOf(lines, "｝"), "punctuation.section.braces.end.swimlane");
    assert.deepStrictEqual(texts(lines, "entity.name.type.lane"), ["A", "A", "B", "B", "A", "B", "B", "A", "A"]);
    // A word's long vowel mark is no arrow, and the Japanese dash is text
    const names = await tokenize("A: サーバーーー＞ --> B: 検査 ―― 再確認 --> B: えーーと");
    assert.deepStrictEqual(texts(names, "keyword.control.flow"), ["-->", "-->"]);
  });

  it("marks a title line, and reads the word as a lane's alias before = and : (DD-081)", async () => {
    const lines = await tokenize(["title Order processing: v2  # the title", "  title 受注から出荷まで", "title = Titles", "title: Check --> title : Done", "title", "titles of it", "title ＝ 題名", "title ：手順"].join("\n"));
    assert.deepStrictEqual(texts(lines, "keyword.other.title"), ["title", "title"]);
    assert.deepStrictEqual(texts(lines, "markup.heading.title"), ["Order processing: v2", "受注から出荷まで"]);
    assert.strictEqual(texts(lines.slice(0, 1), "comment.line").join(" "), "# the title");
    assert.deepStrictEqual(texts(lines.slice(2, 4), "entity.name.type.lane"), ["title", "title", "title"]);
  });

  it("marks a phase line, and reads the word as a lane's alias before = and : (DD-075)", async () => {
    const lines = await tokenize(["phase Day 1: sub-ledgers  # the first day", "  phase 回付・審査", "phase = Phase", "phase: Check --> phase : Done", "phase"].join("\n"));
    assert.deepStrictEqual(texts(lines, "keyword.other.phase"), ["phase", "phase"]);
    assert.deepStrictEqual(texts(lines, "entity.name.section.phase"), ["Day 1: sub-ledgers", "回付・審査"]);
    assert.deepStrictEqual(texts(lines.slice(0, 1), "comment"), ["#", "the first day"]);
    assert.deepStrictEqual(texts(lines.slice(2), "entity.name.type.lane"), ["phase", "phase", "phase"]);
    assert.strictEqual(scopeOf(lines.slice(2, 3), "Phase"), "string.unquoted.lane-title.swimlane");
  });

  it("marks a group line: its lanes, its commas, and its name (DD-076)", async () => {
    const lines = await tokenize(["group S, W = Our company  # inside", "  group T，U、V ＝ 外部 = 運送", "group = Group", "group: Check --> group : Done", "group S W = no group line", "group"].join("\n"));
    assert.deepStrictEqual(texts(lines, "keyword.other.group"), ["group", "group"]);
    assert.deepStrictEqual(texts(lines.slice(0, 2), "entity.name.type.lane"), ["S", "W", "T", "U", "V"]);
    assert.deepStrictEqual(texts(lines, "punctuation.separator.group"), [",", "，", "、"]);
    assert.deepStrictEqual(texts(lines, "string.unquoted.group-title"), ["Our company", "外部 = 運送"]);
    assert.deepStrictEqual(texts(lines.slice(0, 2), "keyword.operator.assignment"), ["=", "＝"]);
    assert.deepStrictEqual(texts(lines.slice(0, 1), "comment"), ["#", "inside"]);
    // Before = and : the word is a lane's alias, as the parser reads it
    assert.deepStrictEqual(texts(lines.slice(2, 4), "entity.name.type.lane"), ["group", "group", "group"]);
    assert.strictEqual(scopeOf(lines.slice(2, 3), "Group"), "string.unquoted.lane-title.swimlane");
    // A line the parser refuses is no group line
    assert.deepStrictEqual(texts(lines.slice(4), "keyword.other.group"), []);
  });

  it("marks note and mark lines: the word, the lane, and the text of a note (DD-078, DD-080)", async () => {
    const lines = await tokenize(
      [
        "note S: Receive order = Within 3 days  # inside",
        "  note W：転入届＝本人確認書類",
        "note S: Set x=1 = see the manual",
        "mark W: Pick items",
        "note = Notes",
        "note: Check --> mark : Done",
        "swimlane numbered screen",
      ].join("\n")
    );
    assert.deepStrictEqual(texts(lines, "keyword.other.note"), ["note", "note", "note"]);
    assert.deepStrictEqual(texts(lines, "keyword.other.mark"), ["mark"]);
    assert.deepStrictEqual(texts(lines.slice(0, 4), "entity.name.type.lane"), ["S", "W", "S", "W"]);
    assert.deepStrictEqual(texts(lines, "string.unquoted.note"), ["Within 3 days", "本人確認書類", "see the manual"]);
    assert.deepStrictEqual(texts(lines.slice(0, 3), "keyword.operator.assignment"), ["=", "＝", "="]);
    assert.deepStrictEqual(texts(lines.slice(0, 1), "comment"), ["#", "inside"]);
    // Before = and : the word is a lane's alias, as the parser reads it
    assert.deepStrictEqual(texts(lines.slice(4, 6), "entity.name.type.lane"), ["note", "note", "mark"]);
    assert.strictEqual(scopeOf(lines.slice(6), " numbered screen"), "constant.language.option.swimlane");
  });

  it("leaves names that only look like syntax alone", async () => {
    const lines = await tokenize("A: Review (optional) --> A: Item #1 --> A: C# check --> A: Step 1: check --> B: Re-check: now --> B: a < b > c");
    assert.deepStrictEqual(texts(lines, "comment"), []);
    assert.deepStrictEqual(texts(lines, "storage.type.shape"), []);
    assert.deepStrictEqual(texts(lines, "entity.name.type.lane"), ["A", "A", "A", "A", "B", "B"]);
  });

  it("reads every sample as the parser does: labels, lanes, and decisions", async () => {
    const files = [];
    const walk = (dir) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (name.endsWith(".swim")) files.push(path);
      }
    };
    walk(join(root, "examples"));
    const sources = files.map((f) => [f, readFileSync(f, "utf8")]);
    for (const md of ["README.md", "examples/markdown/README.md", "CONTRIBUTING.md"]) {
      for (const block of findSwimlaneBlocks(readFileSync(join(root, md), "utf8"))) sources.push([`${md}:${block.startLine}`, block.source]);
    }
    assert.ok(sources.length > 30, `${sources.length} samples`);
    let phased = 0;
    let grouped = 0;
    let noted = 0;
    let titled = 0;
    for (const [name, source] of sources) {
      const parsed = parse(source);
      const lines = await tokenize(source);
      const sorted = (list) => [...new Set(list)].sort();
      assert.deepStrictEqual(sorted(texts(lines, "string.unquoted.label")), sorted(parsed.edges.map((e) => e.label).filter((l) => l !== null)), `${name}: labels`);
      const aliases = new Set(parsed.lanes.map((l) => l.alias));
      for (const alias of texts(lines, "entity.name.type.lane")) assert.ok(aliases.has(alias), `${name}: ${alias} is not a lane`);
      assert.deepStrictEqual(sorted(texts(lines, "entity.name.decision")), sorted(parsed.nodes.filter((n) => n.type === "decision").map((n) => n.label)), `${name}: decisions`);
      assert.deepStrictEqual(sorted(texts(lines, "entity.name.section.phase")), sorted((parsed.phases ?? []).map((p) => p.name)), `${name}: phases`);
      phased += parsed.phases ? 1 : 0;
      assert.deepStrictEqual(sorted(texts(lines, "string.unquoted.group-title")), sorted((parsed.groups ?? []).map((g) => g.name)), `${name}: groups`);
      grouped += parsed.groups ? 1 : 0;
      assert.deepStrictEqual(sorted(texts(lines, "string.unquoted.note")), sorted(parsed.nodes.flatMap((n) => n.notes ?? [])), `${name}: notes`);
      noted += parsed.nodes.some((n) => n.notes) ? 1 : 0;
      assert.strictEqual(texts(lines, "keyword.other.mark").length > 0, parsed.nodes.some((n) => n.marked), `${name}: marks`);
      assert.deepStrictEqual(texts(lines, "markup.heading.title"), parsed.title === undefined ? [] : [parsed.title], `${name}: title`);
      titled += parsed.title ? 1 : 0;
    }
    assert.ok(noted >= 2, `${noted} samples with notes`);
    assert.ok(titled >= 5, `${titled} samples with a title`);
    assert.ok(phased >= 3, `${phased} samples with phases`);
    assert.ok(grouped >= 3, `${grouped} samples with groups of lanes`);
  });

  it("highlights ```swimlane blocks in Markdown and nothing else", async () => {
    const lines = await tokenize("# Doc\n\n```swimlane order\nA = One\nA: x --> A: <y?>\n```\n\n```js\nA: x --> A: y\n```\n", "text.html.markdown");
    const embedded = (i) => lines[i].some(([, scopes]) => scopes.includes("meta.embedded.block.swimlane"));
    assert.deepStrictEqual([2, 3, 4, 5, 8].map(embedded), [false, true, true, false, false]);
    assert.strictEqual(scopeOf(lines.slice(3), "A"), "entity.name.type.lane.swimlane");
    assert.strictEqual(scopeOf(lines.slice(2, 3), "swimlane"), "fenced_code.block.language.markdown");
    assert.deepStrictEqual(texts(lines.slice(8), "keyword.control"), []);
  });

  it("is quick on the 1000-part sample", async () => {
    const source = readFileSync(join(root, "examples/large/machine.swim"), "utf8");
    const start = performance.now();
    const lines = await tokenize(source);
    const ms = performance.now() - start;
    assert.ok(lines.length > 500);
    assert.ok(ms < 2000, `${ms.toFixed(0)} ms`);
  });
});

describe("Swimlane grammar: a line that ends with an arrow (DD-128)", () => {
  it("marks the arrow at the end, and the lanes, shapes, and labels of the line that goes on", async () => {
    const lines = await tokenize("S: Receive -->\n  <Paid?> --yes-->  # then\n  W: Pack -->\n  {\n  W: Label\n} -->\n  C: ((Done))");
    assert.deepStrictEqual(texts(lines, "entity.name.type.lane"), ["S", "W", "W", "C"]);
    assert.deepStrictEqual(texts(lines, "entity.name.decision"), ["Paid?"]);
    assert.deepStrictEqual(texts(lines, "string.unquoted.label"), ["yes"]);
    assert.deepStrictEqual(texts(lines, "comment"), ["#", "then"]);
    assert.strictEqual(texts(lines, "punctuation.section.braces").length, 2);
  });
});

describe("Swimlane grammar: a step across lanes (DD-124)", () => {
  it("marks every lane of 'S+L+C:' and the '+' between them, also full width and after an arrow", async () => {
    const lines = await tokenize("A: Draft --> A+B + C: Joint review\nB＋C：合同確認 --> C: Done");
    assert.deepStrictEqual(texts(lines, "entity.name.type.lane"), ["A", "A", "B", "C", "B", "C", "C"]);
    assert.deepStrictEqual(texts(lines, "keyword.operator.span"), ["+", "+", "＋"]);
    assert.deepStrictEqual(texts(lines, "punctuation.separator.lane").length, 4);
    // The name stays a name
    assert.ok(lines[0].some(([text, scopes]) => text.includes("Joint review") && !scopes.some((s) => s.startsWith("entity.name.type.lane"))));
  });
});

describe("Swimlane grammar: ids of steps (DD-130)", () => {
  it("marks the ids line, an id alone, and an id between the lane and the colon", async () => {
    const lines = await tokenize(
      [
        "ids 21 # the highest",
        "ids",
        "ids = Identities",
        "S@5: <Ok?> --yes--> @7",
        "S+L＠12：合同確認 --> @8: Bill ==> @5",
        "@5 ーー＞ @7 {",
        "note @5 = Read = me",
        "note S@5: Ok? = Text",
        "link @7 = x.swim",
        "link S+L@12: 合同確認 = y.swim",
        "mark @7 # now",
        "mark S@5: Ok?",
        "title @5",
        "S: Mail @5 --> S: a@5b",
      ].join("\n")
    );
    const of = (index, prefix) => texts([lines[index]], prefix);
    const ids = lines.map((_, i) => of(i, "constant.numeric.step-id"));
    assert.deepStrictEqual(ids, [["21"], [], [], ["@5", "@7"], ["＠12", "@8", "@5"], ["@5", "@7"], ["@5"], ["@5"], ["@7"], ["@12"], ["@7"], ["@5"], [], []]);
    assert.deepStrictEqual([0, 1, 2].map((i) => of(i, "keyword.other.ids")), [["ids"], ["ids"], []]);
    assert.deepStrictEqual([3, 4, 7, 9, 11].map((i) => of(i, "entity.name.type.lane")), [["S"], ["S", "L"], ["S"], ["S", "L"], ["S"]]);
    assert.deepStrictEqual(of(3, "entity.name.decision"), ["Ok?"], "a shape after an id");
    assert.deepStrictEqual([6, 7].map((i) => of(i, "string.unquoted.note")), [["Read = me"], ["Text"]]);
    assert.deepStrictEqual([8, 9].map((i) => of(i, "markup.underline.link")), [["x.swim"], ["y.swim"]]);
    assert.deepStrictEqual([0, 10].map((i) => of(i, "comment").length > 0), [true, true]);
  });
});
