/**
 * Ids of steps (DD-130): what the parser reads below an `ids` line, and
 * what it refuses. Never drawn: the drawing with ids is the drawing without.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { applyEdits, checkDiagram, checkFixes, diffDiagrams, diffText, findSwimlaneBlocks, layout, locate, parse, render, renderDiff, renderMarkdown, renderScrollable, renderSwimlaneHtml, syncMarkdownImages, unitedDiagram, writeIds } from "../dist/index.js";
import { lineAnchors } from "../dist/anchors.js";
import { FAST_SEEDS, HARD, formProblems, generated, samples } from "./idforms.js";
import { japaneseProblems } from "./japanese.js";

const LANES = "SM = 営業\nPW = 倉庫\nB = 経理\n";
/** The steps of a text below the lanes: "ID", with "#5" for its id */
const steps = (text) => parse(LANES + text).nodes.map((n) => n.id + (n.idNumber === undefined ? "" : `#${n.idNumber}`));
/** The error of a text below the three lanes */
const errorOf = (text, options) => {
  try {
    parse(LANES + text, options);
  } catch (e) {
    return e;
  }
  return assert.fail(`no error: ${text}`);
};
/** Asserts an error in both languages: its place, and what the messages hold */
const refuses = (text, line, column, en, ja) => {
  const error = errorOf(text);
  assert.strictEqual(error.type, "ParseError");
  assert.match(error.message, en);
  assert.deepStrictEqual([error.line - 3, error.column], [line, column], error.message);
  const other = errorOf(text, { locale: "ja" });
  assert.match(other.message, ja);
  assert.deepStrictEqual([other.line, other.column], [error.line, error.column]);
  assert.deepStrictEqual(japaneseProblems(other.message), []);
};
/** Asserts that a text with ids is the diagram, and the drawing, of the text without */
const sameAs = (withIds, without) => {
  const { nodes, ...rest } = parse(LANES + withIds);
  const plain = parse(LANES + without);
  assert.deepStrictEqual({ ...rest, nodes: nodes.map(({ idNumber, ...n }) => n) }, plain);
  for (const options of [{}, { orientation: "horizontal", numbered: true, interactive: true }]) assert.strictEqual(render(LANES + withIds, options), render(LANES + without, options));
};

/** The swimlane blocks of the documents that hold diagrams, and the diagrams in the text of DSL.md */
function blocks() {
  const found = [];
  for (const file of ["README.md", "CONTRIBUTING.md", "docs/COOKBOOK.md", "docs/GUIDE.md", "docs/llms.txt", "examples/markdown/README.md"]) {
    for (const block of findSwimlaneBlocks(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"))) if (!block.problem) found.push([`${file}:${block.startLine}`, block.source]);
  }
  for (const [, source] of readFileSync(new URL("../docs/DSL.md", import.meta.url), "utf8").matchAll(/^```\n(.*?)^```/gms)) {
    try {
      if (!parse(source).nodes.some((n) => n.idNumber)) found.push(["docs/DSL.md", source]);
    } catch {
      // A part of a diagram
    }
  }
  return found;
}

/** The diagram of a text, without the numbers of its steps */
const meant = (source) => JSON.stringify(parse(source), (key, value) => (key === "idNumber" ? undefined : value));

describe("ids of steps (DD-130)", () => {
  it("are read below a line 'ids', with the name and alone", () => {
    assert.deepStrictEqual(steps("ids 21\nSM@5: 日程調整 --> PW: 手配\n@5 --> 検査"), ["SM:日程調整#5", "PW:手配", "SM:検査"]);
    sameAs("ids 21\nSM@5: 日程調整 --> PW: 手配\n@5 --> 検査", "SM: 日程調整 --> PW: 手配\nSM: 日程調整 --> 検査");
  });

  it("stand wherever a step stands: statements, lists, note, mark, link, below phases, over lines", () => {
    sameAs(
      "group SM, PW = 現場\nids\nphase 一日目\nSM@1: (受付) --> @2: <確認?> --可--> {\n  PW@3: 梱包\n  @4: 出荷\n  B@5: 請求 --> @3\n} --> B@6: ((終わり))\nphase 二日目\n@2 --否-->\n  # 続き\n  @6\nnote @2 = 三日以内\nmark @2\nlink @3 = pack.svg\nnote B@5: 請求 = 月末\n@3",
      "group SM, PW = 現場\nphase 一日目\nSM: (受付) --> <確認?> --可--> {\n  PW: 梱包\n  出荷\n  B: 請求 --> PW: 梱包\n} --> B: ((終わり))\nphase 二日目\nSM: <確認?> --否-->\n  # 続き\n  B: ((終わり))\nnote SM: 確認? = 三日以内\nmark SM: 確認?\nlink PW: 梱包 = pack.svg\nnote B: 請求 = 月末\nPW: 梱包"
    );
    sameAs("ids\n{\n  @2\n  PW@1: a\n} --> SM@2: b\nSM@2: b", "{\n  SM: b\n  PW: a\n} --> SM: b\nSM: b");
  });

  it("belong to steps across lanes and to every shape", () => {
    assert.deepStrictEqual(parse(`${LANES}ids\nSM+B@4: 会議 --> 次\nPW: x --> @4\nB ＋ SM@4：会議`).nodes.map((n) => [n.id, n.idNumber, n.lanes]), [
      ["SM:会議", 4, ["SM", "B"]],
      ["SM:次", undefined, undefined],
      ["PW:x", undefined, undefined],
    ]);
    sameAs("ids\nSM+B@4: 会議 --> 次\nPW: x --> @4", "SM+B: 会議 --> 次\nPW: x --> SM+B: 会議");
    const shapes = [["(a)", "start"], ["((a))", "end"], ["<a>", "decision"], ["[[a]]", "subprocess"], ["[(a)]", "datastore"], ["[/a/]", "document"], ["[= a =]", "parallel"], ["[@a@]", "timer"], ["[>a>]", "message"], ["a", "normal"]];
    for (const [written, type] of shapes) {
      const [{ label, type: read, idNumber }] = parse(`${LANES}ids\n@3 --> PW: b\nSM@3: ${written}`).nodes;
      assert.deepStrictEqual([label, read, idNumber], ["a", type, 3]);
    }
  });

  it("stand for the first place with the name, also one further down, and take their lane from it", () => {
    sameAs("ids\n@2 --> @1: a --> c\nSM: x --> @2: b", "SM: b --> a --> c\nSM: x --> b");
    // The lane of 1 is that of 2, which is that of 3
    assert.deepStrictEqual(steps("ids\nB: x --> @2 --> @1: a\nB: x --> @3 --> @2: b\nPW@3: c\n@1"), ["B:x", "PW:b#2", "PW:a#1", "PW:c#3"]);
  });

  it("are read in full width, after CRLF and CR, and under every first line", () => {
    for (const end of ["\r\n", "\r"]) sameAs(`ids 5${end}SM＠5：受注 ーー＞ PW@1: x${end}＠5 --> ＠1`, "SM: 受注 --> PW: x\nSM: 受注 --> PW: x");
    const { orientation, numbered, mode, nodes } = parse(`# c\nswimlane horizontal numbered screen\nids 7 # the highest\n${LANES}SM@5: a --> @5`);
    assert.deepStrictEqual({ orientation, numbered, mode, ids: nodes.map((n) => n.idNumber) }, { orientation: "horizontal", numbered: true, mode: "screen", ids: [5] });
  });

  it("may be left out, in a step or at a place of a step that has one", () => {
    assert.deepStrictEqual(steps("ids\nSM: a --> SM: b\nSM@5: a --> c\nB@999999: d"), ["SM:a#5", "SM:b", "SM:c", "B:d#999999"]);
  });

  it("let a name begin with '@' only behind an id, and leave other names with '@' alone", () => {
    assert.deepStrictEqual(steps("ids\nSM@7: @5 --> @7 --> info@example.com --> SM: a@5 --> x @5 y"), ["SM:@5#7", "SM:info@example.com", "SM:a@5", "SM:x @5 y"]);
  });
});

describe("a text without an 'ids' line (DD-130)", () => {
  it("means what it meant before: '@4' and 'SM@4: x' in the middle are names, 'ids 3' in a list is a step", () => {
    assert.deepStrictEqual(steps("SM: a --> @4 --> SM@4: x\nSM: a --> {\n  ids 3\n  ids\n}\nSM: b -->\n  ids 3"), ["SM:a", "SM:@4", "SM:SM@4: x", "SM:ids 3", "SM:ids", "SM:b"]);
    assert.deepStrictEqual(parse("ids = 台帳\nids: 記入 --> 確認").nodes.map((n) => n.id), ["ids:記入", "ids:確認"]);
    const places = locate(`${LANES}SM: a --> @4`);
    assert.ok(!("ids" in places) && !("idMentions" in places));
  });

  it("gets the missing line named where an id begins a statement", () => {
    for (const [text, column] of [["@5", 1], ["＠5 --> PW: b", 1], ["@5: a", 1], ["SM@5: a", 1], ["SM@5: a --> PW: b", 1], ["SM+B@5: a", 1], ["note @5 = t", 6], ["mark SM@5: a", 6], ["link @5 = a.svg", 1], ["link SM@5: a = a.svg", 1]]) {
      refuses(text, 1, column, /ids are read below a line 'ids'/, /「ids」だけの行/);
    }
  });

  it("still gets the hints of other notations", () => {
    assert.strictEqual(errorOf("A@{ shape: circle }").message, "Invalid syntax: 'A@{ shape: circle }'");
    assert.match(errorOf("flowchart TD").message, /a Mermaid flowchart/);
    assert.match(errorOf("@startuml").message, /PlantUML/);
    // ... and with the line too
    assert.strictEqual(errorOf("ids\nSM@{ shape: circle }").message, "Invalid syntax: 'SM@{ shape: circle }'");
  });
});

describe("what a text with ids is refused for (DD-130)", () => {
  it("an id without a name anywhere, with the ids there are", () => {
    refuses("ids\nSM@21: a --> PW@1: b\nB: c --> @99", 3, 10, /^No step has the id @99\. Ids in use: @1 to @21\. Write its name here: 'LANE@99: Node Name'$/, /使われている id は @1〜@21 です。/);
    refuses("ids\n@99", 2, 1, /^No step has the id @99\. Write/, /@99 のステップはありません。ここに/);
    refuses("ids\nSM@4: a --> @99", 2, 13, /Ids in use: @4\. /, /使われている id は @4 です。/);
  });

  it("one of several ids without a name: the first in the text, and the names count by their places in lists too", () => {
    refuses("ids\nSM: a --> {\n  @8\n  @9\n} --> @7", 3, 3, /id @8/, /id が @8/);
    refuses("ids\nSM: a --> {\n  @8: b\n} --> PW@8: d", 4, 7, /'SM: b' on line 6 and 'PW: d'/, /6 行目では「SM: b」/);
  });

  it("one id with two names or in two lanes, with both lines", () => {
    refuses("ids\nSM@5: 日程調整\nSM@5: 訪問調整", 3, 1, /@5 is 'SM: 日程調整' on line 5 and 'SM: 訪問調整' on line 6/, /5 行目では「SM: 日程調整」、6 行目では「SM: 訪問調整」/);
    refuses("ids\nSM@5: 日程調整\nPW@5: 日程調整", 3, 1, /'SM: 日程調整' on line 5 and 'PW: 日程調整' on line 6/, /「PW: 日程調整」/);
    refuses("ids\nSM+B@5: a\nSM+PW@5: a", 3, 1, /'SM\+B: a' on line 5 and 'SM\+PW: a' on line 6/, /「SM\+PW: a」/);
  });

  it("one step with two ids, with both lines", () => {
    refuses("ids\nSM@5: 確認\nPW: x --> SM@9: <確認>", 3, 11, /^Step 'SM: 確認' has the id @5 on line 5 and the id @9 on line 6; a step has one id$/, /5 行目では @5、6 行目では @9/);
  });

  it("a name that begins with '@'", () => {
    refuses("ids\nSM: @5", 2, 1, /write '@5' alone .* 'SM@7: @5'$/, /「@5」だけ.*「SM@7: @5」/);
    refuses("ids\nSM: x --> SM+B: ＠pay", 2, 11, /an id is a number\. .* 'SM\+B@7: ＠pay'$/, /id は数字です。/);
  });

  it("what is no number of an id: words, zeros, more digits, spaces", () => {
    for (const written of ["SM@pay: a", "SM@5a: a", "SM@05: a", "SM@0: a", "SM@1234567: a", "SM @5: a", "SM@ 5: a", "SM@5 a", "SM@5:", "SM@５: a", "@pay", "@"]) {
      refuses(`ids\nPW: x --> ${written}`, 2, 11, /Invalid id in '.*': an id is a number .*; words are not allowed$/, /id は半角数字 1〜6 桁/);
    }
    refuses("ids\nSM@pay: a", 2, 1, /words are not allowed/, /言葉は使えません/);
    refuses("ids\nnote @pay = t", 2, 6, /words are not allowed/, /言葉は使えません/);
  });

  it("an id with lanes and no name, and a name without a lane", () => {
    refuses("ids\nPW: x --> SM@5", 2, 11, /^'SM@5' has a lane and an id but no name: write '@5' alone, or 'SM@5: Node Name'$/, /「@5」だけを書くか、「SM@5: ステップ名」/);
    refuses("ids\n@5: x", 2, 1, /^'@5: x' has no lane.*'LANE@5: x'/, /「別名@5: x」/);
    refuses("ids\n{\n@5: x\n}", 3, 1, /'@5: x' has no lane/, /「別名@5: x」/);
    // Two names that wait for each other's lane
    refuses("ids\nSM: x --> @1 --> @2: b\nSM: x --> @2 --> @1: a", 2, 18, /'@2: b' has no lane/, /「@2: b」のレーンがわかりません/);
    refuses("ids\nXX@5: x", 2, 1, /Undefined lane alias 'XX' in node 'XX@5: x'/, /「XX」は定義されていません/);
  });

  it("an 'ids' line that is written twice, below a step, or with something else than an id", () => {
    refuses("ids 3\nids 3", 2, 1, /written on line 4 already/, /4 行目/);
    refuses("SM: a\nids", 2, 1, /must stand before the first step/, /最初のステップより前/);
    for (const [text, column] of [["ids 03", 5], ["ids x", 5], ["  ids  1234567", 8]]) refuses(text, 1, column, /^Invalid line 'ids /, /「ids」だけを書くか/);
  });

  it("what a text without ids is refused for", () => {
    refuses("ids\nSM@5: (a)\n@5\nSM: <a>", 4, 1, /used as both start and decision/, /両方の形/);
    refuses("ids\nmark @5\nSM@5: [= a =]", 2, 1, /fork\/join bar/, /強調できません/);
    refuses("ids\nphase 1\nSM@5: a\nphase 2\n@5", 5, 1, /two phases/, /2 つのフェーズ/);
    refuses("ids\nlink @5 = a.svg\nlink SM@5: a = b.svg", 3, 16, /already links to 'a\.svg'/, /すでに「a\.svg」/);
    refuses("ids\nSM+B@5: <a>\nPW: x --> @5", 2, 1, /cannot lie across lanes/, /またがれません/);
    refuses("ids\nSM: a -->\nlink @5 = a.svg\nSM@5: b", 2, 7, /Missing node after '-->'/, /ステップがありません/);
  });
});

describe("where ids are written (DD-130)", () => {
  it("locate() gives the line, the number with a name, and the places of ids alone, which no list of names has", () => {
    const text = "SM = 営業\nids 21\nSM@5: <可否?> --> SM: b\n  SM: b --> @5\nmark @5";
    const { ids, idMentions, mentions, nodes, edges } = locate(text);
    assert.deepStrictEqual(ids, { line: 2, column: 1, endColumn: 7, highest: 21 });
    assert.deepStrictEqual(idMentions, [
      { id: "SM:可否?", idNumber: 5, line: 4, column: 13, endColumn: 15 },
      { id: "SM:可否?", idNumber: 5, line: 5, column: 6, endColumn: 8 },
    ]);
    assert.deepStrictEqual(mentions[0], { id: "SM:可否?", line: 3, column: 1, nameColumn: 8, nameEndColumn: 11, laneWritten: true, idNumber: 5 });
    assert.deepStrictEqual(mentions.map((m) => [m.id, m.line, "idNumber" in m]), [["SM:可否?", 3, true], ["SM:b", 3, false], ["SM:b", 4, false]]);
    assert.deepStrictEqual(nodes.map(({ line, column }) => [line, column]), [[3, 1], [3, 17]]);
    assert.deepStrictEqual(edges, [{ line: 3, column: 1 }, { line: 4, column: 3 }]);
    assert.deepStrictEqual(locate("SM = 営業\nids\nSM: a").ids, { line: 2, column: 1, endColumn: 4 });
  });
});

describe("names into ids and back (DD-130)", () => {
  const TEXT = `# 受注の図
swimlane
${LANES}
SM: (受付)  -->  SM: <在庫?> # 確認
SM: <在庫?> --ある--> PW: 梱包 --> 出荷 -->
    B: 請求
SM: 在庫? --ない--> SM: 辞退
note PW: 梱包 = 当日
`;

  it("writes the four forms, and changes only the references", () => {
    assert.strictEqual(
      writeIds(TEXT, "add"),
      `# 受注の図
swimlane
ids 6
${LANES}
SM@1: (受付)  -->  SM@2: <在庫?> # 確認
SM@2: <在庫?> --ある--> PW@3: 梱包 --> @4: 出荷 -->
    B@5: 請求
SM@2: 在庫? --ない--> SM@6: 辞退
note PW@3: 梱包 = 当日
`
    );
    const short = `# 受注の図
swimlane
ids 6
${LANES}
SM@1: (受付)  -->  SM@2: <在庫?> # 確認
@2 --ある--> PW@3: 梱包 --> @4: 出荷 -->
    B@5: 請求
SM@2: 在庫? --ない--> SM@6: 辞退
note @3 = 当日
`;
    assert.strictEqual(writeIds(TEXT, "short"), short);
    assert.strictEqual(writeIds(short, "long"), writeIds(TEXT, "add"));
    assert.strictEqual(writeIds(short, "remove"), TEXT);
  });

  it("goes on from the highest number given, keeps every number, and moves the name to the first place", () => {
    const text = "ids 21\nA = a\n@7 --> A: new --> @3\nA@3: x\nA@7: y";
    assert.strictEqual(writeIds(text, "add"), "ids 22\nA = a\n@7 --> A@22: new --> @3\nA@3: x\nA@7: y");
    assert.strictEqual(writeIds(text, "short"), "ids 22\nA = a\nA@7: y --> A@22: new --> A@3: x\n@3\n@7");
    assert.strictEqual(writeIds(text, "remove"), "A = a\nA: y --> A: new --> A: x\nA: x\nA: y");
    // A number above the line's, and a line without one
    assert.strictEqual(writeIds("ids 2\nA = a\nA@9: x", "add"), "ids 9\nA = a\nA@9: x");
    assert.strictEqual(writeIds("ids # c\nA = a\nA@9: x --> ＠9", "short"), "ids 9 # c\nA = a\nA@9: x --> @9");
    assert.strictEqual(writeIds("ids 5\nA = a", "long"), "ids 5\nA = a");
    // The number of a step counts at its places without one
    assert.strictEqual(writeIds("ids\nA = a\nA: x --> A@4: y\nA@8: x", "add"), "ids 8\nA = a\nA@8: x --> A@4: y\nA@8: x");
  });

  it("keeps a comment on the line of the ids, and writes the line where a comment stays the first", () => {
    assert.strictEqual(writeIds("swimlane\n  ids 3   # the numbers\nA = a\nA@3: x", "remove"), "swimlane\n  # the numbers\nA = a\nA: x");
    assert.strictEqual(writeIds("# Title\nA = a\nA: x", "add"), "# Title\nids 1\nA = a\nA@1: x");
  });

  it("gives every sample and every diagram of the documents back, and the same diagram in every form", () => {
    const texts = [...samples(), ...blocks()];
    assert.ok(texts.length >= 55, `${texts.length} texts`);
    // A diagram of the documents that shows ids is taken without them
    for (const [name, text] of texts) assert.deepStrictEqual(formProblems(writeIds(text, "remove")), [], name);
  });

  it("gives the texts made to break it back, and the same drawings", () => {
    for (const [name, text] of HARD) for (const seed of [1, 2, 3]) assert.deepStrictEqual(formProblems(text, { seed, draw: seed === 1 ? {} : undefined }), [], name);
  });

  it("gives random texts back, some of them drawn", () => {
    for (let seed = 1; seed <= FAST_SEEDS; seed++) for (const [name, text] of generated(seed)) assert.deepStrictEqual(formProblems(text, { seed, draw: seed % 4 === 0 ? {} : undefined }), [], name);
  });

  it("refuses a place where the name would mean something else, and never writes another diagram", () => {
    const refused = (text, form, line, column, message) => {
      assert.throws(() => writeIds(text, form), (e) => e.type === "ParseError" && e.line === line && e.column === column && message.test(e.message));
      assert.throws(() => writeIds(text, form, { locale: "ja" }), (e) => japaneseProblems(e.message).length === 0 && /ここでは/.test(e.message));
    };
    // "note A: x = y = Text" is a note on "x"
    const note = "ids 1\nA = a\nA@1: x = y\nnote @1 = Text";
    assert.strictEqual(parse(note).nodes[0].notes[0], "Text");
    for (const form of ["long", "remove"]) refused(note, form, 4, 6, /^The step '@1' cannot be written as 'A(@1)?: x = y' here/);
    assert.strictEqual(writeIds(note, "add"), note);
    // A name that is a lane's line when it stands alone in a list
    refused("ids\nA = a\nA: s --> {\n  @5: B = c\n}", "remove", 4, 3, /'@5: B = c' cannot be written/);
    refused("ids\nA = a\nA: s --> @5: A: t", "remove", 3, 10, /'@5: A: t' cannot be written/);
  });

  it("refuses a number beyond the last, another form, and what the parser refuses", () => {
    assert.throws(() => writeIds("ids 999999\nA = a\nA: x", "add"), /No id is left: the highest one is 999999/);
    assert.throws(() => writeIds("ids 999999\nA = a\nA: x", "add", { locale: "ja" }), /最大の id は 999999 です/);
    assert.throws(() => writeIds("A = a", "tiny"), (e) => e instanceof RangeError && /'form' must be "add", "short", "long", or "remove"/.test(e.message));
    assert.throws(() => writeIds("A = a"), RangeError);
    assert.throws(() => writeIds("A = a\nB: x", "add", { locale: "ja" }), /定義されていません/);
  });
});

describe("the rest of the tool on a text with ids (DD-130)", () => {
  /** An answer without a label, one answer twice, a wrong arrow, a cut line, a loop, an empty phase, and names that look the same */
  const TEXT = `swimlane
# 受注の図
${LANES}K = 空き
SM: (受付) --> SM: <在庫?> --ある--> PW: 梱包 --> PW: <破損?> --はい--> PW: 梱包
SM: <在庫?> --ある--> SM: 辞退
SM: <在庫?> --> B: 請求 -->
B: 入金 --> B: ((終わり))
phase 後
B: 請求 --> SM: 確認 -> PW: 出荷
phase 前
SM: 確認 -> PW: 出荷 --> PW: 梱 包
mark SM: 在庫?
note PW: 梱包 = 当日
`;
  const FORMS = ["long", "short"].map((form) => [form, writeIds(TEXT, form)]);
  /** A line of a text with ids as the line of the text without */
  const lineOf = (line) => (line > 2 ? line - 1 : line);

  for (const [form, text] of FORMS) {
    it(`checks the ${form} form as the text without: the same findings on the same lines, and fixes that mean the same`, () => {
      const plain = checkDiagram(TEXT);
      const found = checkDiagram(text);
      assert.ok(new Set(plain.map((f) => f.kind)).size >= 7, plain.map((f) => f.kind).join(", "));
      // A line that is quoted is quoted as written
      const told = (findings, at) => findings.map((f) => [f.severity, f.kind, f.kind === "unindented-line" ? "" : f.message, at(f.line), f.nodes]);
      assert.deepStrictEqual(told(found, lineOf), told(plain, (line) => line));
      assert.doesNotMatch(found.filter((f) => f.kind !== "unindented-line").map((f) => f.message).join(), /@/);
      let compared = 0;
      plain.forEach((finding, i) => {
        const titles = (fixes) => new Map(fixes.map((fix) => [fix.title.replace(/line \d+/, "line"), fix.edits]));
        const [a, b] = [titles(checkFixes(TEXT, finding)), titles(checkFixes(text, found[i]))];
        for (const [title, edits] of b) {
          assert.ok(a.has(title), title);
          compared++;
          assert.strictEqual(meant(applyEdits(text, edits)), meant(applyEdits(TEXT, a.get(title))), title);
        }
      });
      assert.ok(compared >= 4, `${compared} fixes`);
    });

    it(`compares and lists the ${form} form by names`, () => {
      const other = TEXT.replace("SM: 辞退", "SM: お断り").replace("note PW: 梱包 = 当日", "");
      const without = ({ line, column, ...rest }) => rest;
      const places = (value) => JSON.parse(JSON.stringify(value), (key, v) => (v && typeof v === "object" && "column" in v ? without(v) : v));
      assert.deepStrictEqual(Object.values(diffDiagrams(TEXT, text)).flat().filter((v) => typeof v === "object"), []);
      for (const [now, before] of [[writeIds(other, form), TEXT], [other, text]]) {
        assert.deepStrictEqual(places(diffDiagrams(before, now)), places(diffDiagrams(TEXT, other)));
        assert.strictEqual(renderDiff(before, now), renderDiff(TEXT, other));
      }
      // Where both have ids, the renamed step is the same step
      const words = diffText(diffDiagrams(text, writeIds(other, form)));
      assert.match(words, /^2 changes: 2 steps changed\.\nnew:\d+:\d+: changed step PW: 梱包 \(note\)\nnew:\d+:\d+: changed step SM: お断り \(name: 辞退 → お断り\)$/);
    });

    it(`draws the ${form} form in a page and in Markdown as the text without, with the lines of ids alone`, () => {
      for (const options of [{ interactive: true, locale: "ja" }, { mode: "screen" }]) assert.strictEqual(renderScrollable(text, options), renderScrollable(TEXT, options));
      const [doc, plain] = [text, TEXT].map((t) => `# Doc\n\n\`\`\`swimlane\n${t}\`\`\`\n`);
      // The first comment stays the title below the line of the ids
      assert.match(syncMarkdownImages(doc).markdown, /!\[受注の図\]/);
      const drawings = (md) => syncMarkdownImages(md).images.map((image) => image.svg);
      assert.deepStrictEqual(drawings(doc), drawings(plain));
      assert.deepStrictEqual(renderMarkdown(doc), renderMarkdown(plain));
      assert.deepStrictEqual(renderSwimlaneHtml(text), renderSwimlaneHtml(TEXT));
      const anchors = (t) => lineAnchors(locate(t), layout(parse(t)));
      assert.deepStrictEqual(anchors(text).map(({ line, ...rest }) => ({ ...rest, line: lineOf(line) })), anchors(TEXT));
      const lines = (md, shift) => [...renderMarkdown(md, { lineAnchors: true }).matchAll(/data-line="(\d+)"/g)].map((m) => Number(m[1]) - shift);
      assert.deepStrictEqual(lines(doc, 1), lines(plain, 0));
    });
  }

  it("takes no fix that would miss the places of an id alone, and none that joins two ids", () => {
    // Without ids the arrow is mended at both places; "@1" would still lead from the first half
    const plain = "A = a\nB = b\nA: x -> B: y\nA: x -> B: y --> A: z";
    const fixes = (t, kind) => checkDiagram(t).filter((f) => f.kind === kind).flatMap((f) => checkFixes(t, f));
    assert.strictEqual(fixes(plain, "looks-like-arrow").length, 1);
    assert.strictEqual(fixes(writeIds(plain, "long"), "looks-like-arrow").length, 1);
    assert.strictEqual(fixes(writeIds(plain, "short"), "looks-like-arrow").length, 0);
    const twice = "A = a\nA: サーバ --> A: b\nA: サーバー --> A: b";
    assert.strictEqual(fixes(twice, "variant-names").length, 2);
    assert.strictEqual(fixes(writeIds(twice, "short"), "variant-names").length, 0);
  });

  it("leaves the layout without the numbers, so that no drawing can have them", () => {
    assert.ok(parse(FORMS[0][1]).nodes.every((n) => n.idNumber > 0));
    assert.deepStrictEqual(layout(parse(FORMS[0][1])), layout(parse(TEXT)));
    assert.deepStrictEqual(unitedDiagram(TEXT, TEXT).nodes.map((n) => n.id), unitedDiagram(FORMS[1][1], TEXT).nodes.map((n) => n.id));
  });
});

describe("what the check says about ids (DD-130)", () => {
  const HEAD = "S = Sales\nW = Warehouse\n";
  const about = (source, options) => checkDiagram(source, options).filter((f) => f.kind === "missing-id" || f.kind === "low-ids-line");
  const fixed = (source, k = 0) => applyEdits(source, checkFixes(source, about(source)[k])[0].edits);

  it("notes the steps without an id, all in one finding, with a fix that numbers them and nothing else", () => {
    const source = `${HEAD}ids 7\nS@1: (Receive) --> S: Check --> W: ((Ship))\nS: Check --> S: Receive\nS: Check --> W: ((Ship)) # again\n`;
    const [finding, ...more] = about(source);
    assert.deepStrictEqual(more, []);
    assert.deepStrictEqual([finding.severity, finding.kind, finding.line, finding.column, finding.nodes], ["note", "missing-id", 4, 20, ["S:Check", "W:Ship"]]);
    assert.strictEqual(finding.message, "'Check' in lane S and 'Ship' in lane W have no id: once renamed, each is another step");
    assert.strictEqual(checkFixes(source, finding)[0].title, "Give the 2 steps the next free ids");
    // "S: Receive" has an id at its other place, and stays as it is
    assert.strictEqual(fixed(source), `${HEAD}ids 9\nS@1: (Receive) --> S@8: Check --> W@9: ((Ship))\nS@8: Check --> S: Receive\nS@8: Check --> W@9: ((Ship)) # again\n`);
    assert.strictEqual(about(`${HEAD}ids\nS+W: Meet`)[0].message, "'Meet' in lane S+W has no id: once renamed, it is another step");
    assert.match(about(`${HEAD}ids\nS: a --> S: b --> S: c --> S: d --> S: e`)[0].message, /^'a' in lane S, 'b' in lane S, 'c' in lane S, and 2 more have no id/);
  });

  it("notes a number on the line below the highest id, with a fix that raises it", () => {
    const source = `${HEAD}ids 2 # ours\nS@1: (Receive) --> W@12: ((Ship))\n`;
    assert.deepStrictEqual(about(source), [
      { severity: "note", kind: "low-ids-line", message: "The highest id given so far is 2 on the 'ids' line, and the text has @12: once that step is deleted, its number would be given again; write ids 12", line: 3, column: 1, nodes: [] },
    ]);
    assert.strictEqual(fixed(source), source.replace("ids 2", "ids 12"));
    // The number may be left out, and it may be higher
    for (const line of ["ids", "ids 12", "ids 40"]) assert.deepStrictEqual(about(source.replace("ids 2", line)), [], line);
  });

  it("offers no fix where no number is left", () => {
    const source = `${HEAD}ids 999999\nS: (Receive) --> W@5: ((Ship))\n`;
    assert.deepStrictEqual(checkFixes(source, about(source)[0]), []);
  });

  it("finds two steps with two ids whose names look the same as without ids, and offers no fix that joins them", () => {
    const source = `${HEAD}ids 3\nS@1: (Receive) --> S@2: DR1 Check --> W@3: ((Ship))\nS@1: (Receive) --> S@4: ＤＲ1 Check --> W@3: ((Ship))\n`.replace("ids 3", "ids 4");
    const found = checkDiagram(source);
    assert.deepStrictEqual(found.map((f) => [f.kind, f.severity, checkFixes(source, f)]), [["similar-names", "warning", []]]);
  });

  it("says nothing in a text without the line, nor in any form that `suiren ids` writes", () => {
    for (const [name, text] of samples()) {
      if (name.includes("/large/")) continue;
      for (const t of [text, writeIds(text, "add"), writeIds(text, "short")]) assert.deepStrictEqual(about(t), [], name);
    }
  });

  it("offers fixes that leave none of these notes and the same diagram, on random texts with some ids taken away (seeds 1 to 10)", () => {
    let numbered = 0;
    for (let seed = 1; seed <= 10; seed++) {
      for (const [name, text] of generated(seed)) {
        // The ids of every third step gone, and the number on the line too low
        const source = writeIds(text, "add").replace(/(?<=\w)@(\d+)(?=:)|(?<!\w)@(\d+): /g, (id, a, b) => ((a ?? b) % 3 === 0 ? "" : id)).replace(/^ids \d+$/m, "ids 1");
        const kinds = about(source).map((f) => f.kind).sort();
        assert.deepStrictEqual(kinds, parse(source).nodes.length > 2 ? ["low-ids-line", "missing-id"] : kinds, name);
        for (let k = 0; k < kinds.length; k++) {
          const after = fixed(source, k);
          // The numbers of missing ids go up from the highest in the text, so that fix raises the line as well
          assert.deepStrictEqual(about(after).map((f) => f.kind), about(source)[k].kind === "missing-id" ? [] : kinds.filter((x) => x !== "low-ids-line"), name);
          assert.strictEqual(meant(after), meant(text), name);
          numbered++;
        }
      }
    }
    assert.ok(numbered >= 30, `${numbered} fixes`);
  });
});
