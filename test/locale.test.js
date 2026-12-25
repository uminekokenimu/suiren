/**
 * Tests for the messages in Japanese (DD-106): the findings of the check and
 * the titles of their fixes, the parse errors and their hints, the problems
 * of rules, and the command line's lines around them. English is the
 * default and stays as it was (the other tests hold its words).
 *
 * The two languages are kept together: each module has one table of words
 * per language, every entry of a table is exercised here in Japanese, and no
 * message is written outside the tables.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../dist/cli.js";
import MarkdownIt from "markdown-it";
import { checkDiagram, checkFixes, checkPolicy, diffDiagrams, findSwimlaneBlocks, locate, parse, policyText, readPolicy, render, renderDiff, renderMarkdown, renderScrollable, renderSwimlaneHtml, SwimlaneProcessingError, syncMarkdownImages, unitedDiagram } from "../dist/index.js";
import { markdownItSuiren } from "../dist/markdown-it.js";
import { remarkSuiren } from "../dist/remark.js";
import { diffText, listScenarios, scenarioText } from "../dist/index.js";
import { BANNED, japaneseProblems } from "./japanese.js";

/** Kana or kanji */
const JAPANESE = /[぀-ヿ㐀-鿿]/;
/** Words of the English messages that no Japanese one may keep (names and code of the samples avoid them) */
const ENGLISH = /\b(?:lanes?|steps?|arrows?|write|written|the|is|are|and|has|have|must|expected|invalid|undefined|missing|nothing|leads|unknown|rules?|decisions?|labels?|lists?|errors?|warnings?)\b/i;

/** A message without what it quotes: names, labels, code, kinds, and the fields of rules stay as written */
const unquoted = (text) => text.replace(/「[^」]*」|"[^"]*"|'[^']*'|\b[a-z]+-[a-z]+\b|(?<= の )[\w.[\]]+(?=：)/g, "");

/** Asserts that a text is Japanese: other than the English one, with kana or kanji, and without English words */
function assertJapanese(ja, en, what) {
  assert.notStrictEqual(ja, en, what);
  assert.match(ja, JAPANESE, what);
  assert.doesNotMatch(unquoted(ja), ENGLISH, `${what}: ${ja}`);
}

/**
 * The entries of a table of words, as written in the source: its keys, and
 * the keys of an object inside it as "outer.inner" (a record of words, such
 * as the shapes, counts as one entry)
 */
function wordingKeys(file, table, records = []) {
  const text = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
  const start = text.indexOf(`\nconst ${table}: `);
  assert.ok(start >= 0, `${file}: ${table}`);
  const lines = text.slice(start, text.indexOf("\n};\n", start)).split("\n");
  const keys = [];
  let outer = null;
  for (const line of lines) {
    const top = /^ {2}(\w+):(.*)$/.exec(line);
    if (top) {
      outer = top[2].trim() === "{" && !records.includes(top[1]) ? top[1] : null;
      if (outer === null) keys.push(top[1]);
      continue;
    }
    const inner = /^ {4}(\w+):/.exec(line);
    if (inner && outer !== null) keys.push(`${outer}.${inner[1]}`);
  }
  return keys.sort();
}

/** Asserts that cases cover every entry of a table, and name none that it does not have */
function assertCovered(cases, keys, what) {
  const covered = [...new Set(cases.flatMap((c) => c.covers))].sort();
  assert.deepStrictEqual(covered, keys, what);
}

describe("one table of words per language (DD-106)", () => {
  // A message written outside the tables would have one language only
  // The plugins have no table: every word they tell comes from markdown.ts
  for (const file of ["check.ts", "parser.ts", "policy.ts", "markdown.ts", "markdown-it.ts", "remark.ts"]) {
    it(`${file} writes no message outside its tables`, () => {
      const text = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      const tabled = !file.startsWith("markdown-") && file !== "remark.ts";
      const start = tabled ? text.search(/^const EN: \w+Wording = \{/m) : 0;
      const end = tabled ? text.search(/^function \w+Wording\(/m) : 0;
      assert.ok(!tabled || (start > 0 && end > start), file);
      const code = (text.slice(0, start) + text.slice(end))
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|\s)\/\/ .*$/gm, "$1");
      const prose = code
        .split("\n")
        // A program's mistake in using the API, not a reader's: in English, as the RangeErrors of every module
        .filter((line) => !line.includes("RangeError"))
        .flatMap((line) => [...line.matchAll(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g)].map((m) => m[0]))
        .filter((literal) => /[A-Za-z]+ [a-z]+ [a-z]+/.test(literal));
      assert.deepStrictEqual(prose, []);
    });
  }

  it("rejects a language it does not have", () => {
    assert.throws(() => parse("A = L", { locale: "fr" }), RangeError);
    assert.throws(() => checkDiagram("A = L", { locale: "fr" }), RangeError);
    assert.throws(() => readPolicy({ rules: [] }, { locale: "fr" }), RangeError);
  });
});

/** Sources with mistakes that still parse, and the entries of the check's table they show */
const FINDINGS = [
  { covers: ["names", "similarNames", "differ", "where", "noWayOut", "fix.spelling", "fix.mark"], source: "A = 受付\nA: (Go) --> A: Ｍ8 bolt --> A: ((Fin))\nA: (Go) --> A: m8  Bolt" },
  { covers: ["similarNames", "differ"], source: "A = 受付\nA: (Go) --> A: 受付​ --> A: ((Fin))\nA: (Go) --> A: 受付 --> A: ((Fin))" },
  { covers: ["variantNames"], source: "A = 受付\nA: (Go) --> A: サーバー --> A: ((Fin))\nA: (Go) --> A: サーバ --> A: ((Fin))" },
  { covers: ["names", "variantNames"], source: "A = 受付\nA: (Go) --> A: 受け付け --> A: ((Fin))\nA: (Go) --> A: 受付け --> A: ((Fin))\nA: (Go) --> A: 受付 --> A: ((Fin))" },
  { covers: ["arrowLane", "emptyLane", "fix.removeLane"], source: "S = 営業\nC => S: Order\nS: (Go) --> S: ((Fin))" },
  { covers: ["emptyPhase", "fix.removePhase"], source: "A = 受付\nphase P1\nphase P2\nA: (Go) --> A: ((Fin))" },
  { covers: ["emptyPhase"], source: "A = 受付\nphase P0\nA: (Go) --> A: ((Fin))\nphase P1\nA: (Go) --> A: ((Fin))" },
  { covers: ["similarPhases", "differ", "fix.spelling"], source: "A = 受付\nphase Ｐ1\nA: (Go)\nphase P1\nA: ((Fin))\nA: (Go) --> A: ((Fin))" },
  { covers: ["step", "arrowAfterKana", "fix.spaceBeforeArrow"], source: "A = 受付\nB = 倉庫\nA: (Go) --> A: チェックーー＞B: 出荷 --> A: ((Fin))" },
  { covers: ["backArrow", "fix.turnArrow"], source: "A = 受付\nB = 倉庫\nA: (Go) --> A: 受付 <-- B: 出荷" },
  { covers: ["otherArrow", "fix.nearestArrow"], source: "A = 受付\nB = 倉庫\nA: (Go) --> A: 受付 -> B: 出荷 --> A: ((Fin))" },
  { covers: ["otherArrow"], source: "A = 受付\nB = 倉庫\nA: (Go) --> A: 受付 -- B: 出荷\nA: 受付 --> A: ((Fin))" },
  { covers: ["otherArrow"], source: "A = 受付\nB = 倉庫\nA: (Go) --> A: 受付 == B: 出荷 --> A: ((Fin))" },
  { covers: ["pipeLabel", "fix.labelInArrow"], source: "A = 受付\nA: (Go) --> A: |yes| Next --> A: ((Fin))" },
  { covers: ["wideAlias", "fix.halfWidthAlias"], source: "A = 受付\nA: (Go) --> Ａ: 出荷 --> A: ((Fin))" },
  { covers: ["laneNamed"], source: "A = 受付\nB = 倉庫\nA: (Go) --> B --> A: ((Fin))" },
  { covers: ["wideShape", "shape", "fix.halfWidthBrackets"], source: "A = 受付\nA: (Go) --> A: （終わり） --> A: ((Fin))" },
  { covers: ["otherShape", "shape", "fix.writeShape"], source: "A = 受付\nA: ([Go]) --> A: ((Fin))" },
  { covers: ["otherShape", "fix.writeShape"], source: "A = 受付\nA: (Go) --> A: [Pick] --> A: ((Fin))" },
  { covers: ["otherShape", "fix.writeShape"], source: "A = 受付\nA: (Go) --> A: {Paid?} --> A: ((Fin))" },
  { covers: ["otherShape", "fix.writeShape"], source: "A = 受付\nA: (Go) --> A: Chk[Check stock] --> A: ((Fin))" },
  { covers: ["trailingMark", "fix.removeMark"], source: "A = 受付\nB = 倉庫\nA: (Go) --> {\n  B: ピック、\n  B: 梱包\n} --> A: ((Fin))" },
  { covers: ["otherShape", "fix.writeList"], source: "A = 受付\nB = 倉庫\nA: (Go) --> { B: ピック, B: 梱包 } --> A: ((Fin))" },
  { covers: ["stepLabelOne", "fix.stepBetween"], source: "A = 受付\nB = 倉庫\nA: (Go) --> A: 受付 -- B: 出荷 --> A: ((Fin))" },
  { covers: ["stepLabelBoth"], source: "A = 受付\nB = 倉庫\nC = 顧客\nA: (Go) --> A: 受付 <-- B: 出荷 --> C: ((Fin))" },
  { covers: ["singleBranch"], source: "A = 受付\nA: (Go) --> A: <Ok?> --yes--> A: ((Fin))" },
  { covers: ["unlabeledBranch"], source: "A = 受付\nA: (Go) --> A: <Ok?> --yes--> A: ((Fin))\nA: <Ok?> --> A: Redo --> A: ((Fin))" },
  { covers: ["closedLoop"], source: "A = 受付\nA: (Go) --> A: P --> A: Q --> A: P" },
  { covers: ["closedLoop"], source: "A = 受付\nA: (Go) --> A: P --> A: Q --> A: R --> A: P" },
  { covers: ["closedLoop"], source: "A = 受付\nA: (Go) --> A: P --> A: Q --> A: R --> A: T --> A: U --> A: P" },
  { covers: ["noWayIn", "fix.mark"], source: "A = 受付\nA: Lone --> A: ((Fin))" },
  { covers: ["decisionNoWayOut"], source: "A = 受付\nA: (Go) --> A: <Ok?> --- A: ((Fin))" },
  { covers: ["repeatedAnswer"], source: "A = 受付\nH = 人\nA: (Go) --> A: <Ok?> --yes--> A: Do --> A: ((Fin))\nA: <Ok?> --yes--> H: Tell --> A: ((Fin))" },
  { covers: ["repeatedAnswer", "fix.oneAnswer"], source: "A = 受付\nA: (Go) --> A: <Ok?> --yes--> A: ((Fin))\nA: <Ok?> --Yes--> A: ((Fin))\nA: <Ok?> --no--> A: ((Stop))" },
];

describe("the check's findings in Japanese (DD-106)", () => {
  it("covers every entry of the check's table", () => {
    assertCovered(FINDINGS, wordingKeys("check.ts", "EN", ["shape"]), "check.ts");
  });

  for (const { covers, source } of FINDINGS) {
    it(`${covers.join(", ")}: ${JSON.stringify(source.split("\n").at(-1))}`, () => {
      const en = checkDiagram(source);
      const ja = checkDiagram(source, { locale: "ja" });
      assert.ok(en.length > 0);
      // Only the message differs: the kind, the place, and the steps are those of English
      const rest = (findings) => findings.map(({ message: _message, ...f }) => f);
      assert.deepStrictEqual(rest(ja), rest(en));
      assert.deepStrictEqual(checkDiagram(source, { locale: "en" }), en);
      en.forEach((f, i) => {
        assertJapanese(ja[i].message, f.message, f.kind);
        const fixes = checkFixes(source, f);
        const japanese = checkFixes(source, ja[i], { locale: "ja" });
        assert.deepStrictEqual(japanese.map(({ title: _title, ...fix }) => fix), fixes.map(({ title: _title, ...fix }) => fix), f.kind);
        fixes.forEach((fix, k) => assertJapanese(japanese[k].title, fix.title, `${f.kind}: fix`));
      });
    });
  }

  it("throws parse errors in Japanese", () => {
    assert.throws(() => checkDiagram("A = L\nA: x --> Q: y", { locale: "ja" }), { message: "ステップ「Q: y」のレーンの別名「Q」は定義されていません" });
    assert.throws(() => checkFixes("A = L\nA: x --> Q: y", { kind: "empty-lane", nodes: [] }, { locale: "ja" }), { message: /定義されていません$/ });
  });
});

/** Sources that do not parse, and the entries of the parser's table they show */
const ERRORS = [
  { covers: ["listBraceEnd"], source: "A = L\nA: X --> { --> A: Y" },
  { covers: ["listBraceStart"], source: "A = L\nA: X --> } --> A: Y" },
  { covers: ["missingNode"], source: "A = L\nA: X -->" },
  { covers: ["invalidReference"], source: "A = L\nQ --> A: X" },
  { covers: ["invalidReference"], source: "A = L\nＡ: X --> A: Y" },
  { covers: ["undefinedLane"], source: "A = L\nA: X --> B: Y" },
  { covers: ["twoShapes"], source: "A = L\nA: <X> --> A: (X)" },
  { covers: ["arrowAfterList"], source: "A = L\nA: X --> {\nA: Y\n} A: Z" },
  { covers: ["emptyList"], source: "A = L\nA: X --> {\n}" },
  { covers: ["headerTwice"], source: "swimlane horizontal vertical\nA = L" },
  { covers: ["headerTwice"], source: "swimlane numbered numbered\nA = L" },
  { covers: ["headerTwice"], source: "swimlane screen document\nA = L" },
  { covers: ["nestedList"], source: "A = L\nA: X --> {\nA: Y --> {\n}" },
  { covers: ["onlyStepsInList"], source: "A = L\nA: X --> {\nB = M\n}" },
  { covers: ["listLane"], source: "A = L\n{\nY\n}" },
  { covers: ["legendArrow"], source: "A = L\nlegend -x-> = Foo" },
  { covers: ["titleText"], source: "title\nA = L" },
  { covers: ["titleTwice"], source: "title T\ntitle U\nA = L" },
  { covers: ["phaseName"], source: "phase\nA = L" },
  { covers: ["groupLane"], source: "A = L\ngroup A, Z = G" },
  { covers: ["groupTwice"], source: "A = L\ngroup A, A = G" },
  { covers: ["groupOther"], source: "A = L\nB = M\ngroup A = G\ngroup A, B = H" },
  { covers: ["groupGap"], source: "A = L\nB = M\nC = N\ngroup A, C = G" },
  { covers: ["groupAliases"], source: "A = L\ngroup 1x = G" },
  { covers: ["noteEquals"], source: "A = L\nnote A: X" },
  { covers: ["noteText"], source: "A = L\nnote A: X =" },
  { covers: ["noteAlone"], source: "A = L\nnote" },
  { covers: ["markAlone"], source: "A = L\nmark" },
  { covers: ["linkTarget"], source: "A = L\nlink A: X = javascript:alert(1)" },
  { covers: ["linkTwice"], source: "A = L\nlink A: X = a.md\nlink A: X = b.md" },
  { covers: ["duplicateLane"], source: "A = L\nA = M" },
  { covers: ["duplicateLane"], source: "C = 顧客\nS = 営業\nC => S: Order" },
  { covers: ["closeWithoutList"], source: "A = L\n}" },
  { covers: ["twoPhases"], source: "A = L\nphase P\nA: X\nphase Q\nA: X" },
  { covers: ["laneAlias"], source: "営業 = Sales" },
  { covers: ["invalidSyntax"], source: "A = L\nhello" },
  { covers: ["invalidSyntax", "hint.fence"], source: "```swimlane\nA = L" },
  { covers: ["hint.headerPlace"], source: "A = L\nswimlane" },
  { covers: ["hint.headerWords"], source: "swimlane LR\nA = L" },
  { covers: ["hint.headerWords"], source: "swimlane TD\nA = L" },
  { covers: ["hint.headerWords"], source: "swimlane wide\nA = L" },
  { covers: ["hint.otherHeader"], source: "flowchart TD" },
  { covers: ["hint.otherHeader"], source: "sequenceDiagram" },
  { covers: ["hint.otherHeader"], source: "stateDiagram-v2" },
  { covers: ["hint.otherHeader"], source: "@startuml" },
  { covers: ["hint.lane"], source: "lane B: Billing" },
  { covers: ["hint.lane"], source: "participant Billing" },
  { covers: ["hint.end"], source: "A = L\nend" },
  { covers: ["hint.comment"], source: "A = L\n// x" },
  { covers: ["hint.arrow"], source: "A = L\nX -> Y" },
  { covers: ["listNotClosed"], source: "A = L\nA: X --> {\nA: Y" },
  { covers: ["noLanes"], source: "# only a comment" },
  { covers: ["barText"], source: "A = L\nA: [= Bar =]\nnote A: Bar = x" },
  { covers: ["barText"], source: "A = L\nA: [= Bar =]\nmark A: Bar" },
  { covers: ["spanTwice"], source: "A = L\nB = M\nA+B+A: X" },
  { covers: ["spanShape"], source: "A = L\nB = M\nA+B: <X>" },
  { covers: ["spanLanes"], source: "A = L\nB = M\nC = N\nA+B: X\nB+C: X" },
  { covers: ["spanLanes"], source: "A = L\nB = M\nA+B: X\nB: X" },
];

/** The error that parsing a source throws */
function errorOf(source, options) {
  try {
    parse(source, options);
  } catch (e) {
    assert.ok(e instanceof SwimlaneProcessingError, String(e));
    return e;
  }
  return assert.fail(`parses: ${source}`);
}

describe("parse errors and their hints in Japanese (DD-106)", () => {
  it("covers every entry of the parser's table", () => {
    assertCovered(ERRORS, wordingKeys("parser.ts", "EN"), "parser.ts");
  });

  for (const { covers, source } of ERRORS) {
    it(`${covers.join(", ")}: ${JSON.stringify(source)}`, () => {
      const en = errorOf(source);
      const ja = errorOf(source, { locale: "ja" });
      assert.deepStrictEqual([ja.type, ja.line, ja.column, ja.details], [en.type, en.line, en.column, en.details]);
      assert.strictEqual(errorOf(source, { locale: "en" }).message, en.message);
      assertJapanese(ja.message, en.message, source);
      // A hint stays in its parentheses
      if (/ \(.*\)$/.test(en.message) && covers.some((c) => c.startsWith("hint."))) assert.match(ja.message, /（.*）$/);
    });
  }

  it("gives the same errors from locate and from a render with the locale", () => {
    const source = "A = L\nA: X --> B: Y";
    const ja = errorOf(source, { locale: "ja" }).message;
    assert.throws(() => locate(source, { locale: "ja" }), { message: ja });
    assert.throws(() => render(source, { locale: "ja" }), { message: ja });
    assert.throws(() => render(source), { message: errorOf(source).message });
  });

  it("gives them from a difference and from a scroll box with the locale (DD-106)", () => {
    const broken = "A = L\nA: X --> B: Y";
    const ja = errorOf(broken, { locale: "ja" }).message;
    assert.throws(() => diffDiagrams(broken, "A = L"), { message: errorOf(broken).message });
    assert.throws(() => diffDiagrams("A = L", broken, { locale: "ja" }), (e) => e.message === ja && e.details.version === "new");
    assert.throws(() => unitedDiagram(broken, "A = L", { locale: "ja" }), { message: ja });
    assert.throws(() => renderDiff(broken, "A = L", { locale: "ja" }), { message: ja });
    assert.throws(() => renderScrollable(broken, { locale: "ja" }), { message: ja });
    assert.throws(() => renderScrollable(broken), { message: errorOf(broken).message });
  });
});

describe("the Markdown paths in Japanese (DD-106)", () => {
  /** Lines that look like swimlane blocks and that Markdown reads otherwise */
  const PROBLEMS = [
    { covers: ["text"], markdown: "> Text\n    ```swimlane\nA = L" },
    { covers: ["text"], markdown: "Text\n2. ```swimlane\nA = L\n```" },
    { covers: ["text"], markdown: "```swimlane a`b\nA = L\n```" },
    { covers: ["tab"], markdown: "- >\t```swimlane\n  >\tA = L\n  >\t```" },
  ];
  const BROKEN = "# Doc\n\n- item\n\n  ```swimlane\n  A = L\n  A: x --> Q: y\n  ```\n";
  const PARSE_JA = "ステップ「Q: y」のレーンの別名「Q」は定義されていません";

  it("covers every entry of the Markdown table", () => {
    assertCovered([...PROBLEMS, { covers: ["unclosed", "twice", "region", "beside", "heading", "where", "then"] }], wordingKeys("markdown.ts", "EN"), "markdown.ts");
  });

  it("tells the problems of blocks in Japanese, at the same places", () => {
    for (const { markdown } of PROBLEMS) {
      const [en] = findSwimlaneBlocks(markdown);
      const [ja] = findSwimlaneBlocks(markdown, { locale: "ja" });
      assert.deepStrictEqual({ ...ja, problem: { ...ja.problem, message: "" } }, { ...en, problem: { ...en.problem, message: "" } });
      assertJapanese(ja.problem.message, en.problem.message, markdown);
    }
    const unclosed = "```swimlane\nA = L\nA: x";
    const [en] = syncMarkdownImages(unclosed).errors;
    const [ja] = syncMarkdownImages(unclosed, { locale: "ja" }).errors;
    assert.deepStrictEqual({ ...ja, message: "" }, { ...en, message: "" });
    assertJapanese(ja.message, en.message, "unclosed");
    const twice = "```swimlane a\nA = L\n```\n\n```swimlane a\nA = L\n```";
    const [enTwice] = syncMarkdownImages(twice).errors;
    const [jaTwice] = syncMarkdownImages(twice, { locale: "ja" }).errors;
    assert.deepStrictEqual({ ...jaTwice, message: "" }, { ...enTwice, message: "" });
    assertJapanese(jaTwice.message, enTwice.message, "twice");
    // (`beside` is for a new link that changes what follows; no document is known that needs it)
    for (const region of ["![a](diagrams/a.svg)\n- <!-- suiren:end -->\n\n  text", "Note\n<!-- suiren:end -->", "![a](diagrams/a.svg)\n    <!-- suiren:end -->\ntext"]) {
      const apart = `\`\`\`swimlane a\nA = L\n\`\`\`\n\n<!-- suiren:begin a -->\n${region}`;
      const [enApart] = syncMarkdownImages(apart).errors;
      const [jaApart] = syncMarkdownImages(apart, { locale: "ja" }).errors;
      assert.deepStrictEqual({ ...jaApart, message: "" }, { ...enApart, message: "" });
      assertJapanese(jaApart.message, enApart.message, region);
    }
  });

  it("gives parse errors in Japanese through every Markdown path, and English by default", () => {
    assert.strictEqual(syncMarkdownImages(BROKEN, { locale: "ja" }).errors[0].message, PARSE_JA);
    assert.match(syncMarkdownImages(BROKEN).errors[0].message, /^Undefined lane alias 'Q'/);
    assert.ok(renderMarkdown(BROKEN, { locale: "ja" }).includes(`<p class="suiren-error"><strong>スイムレーン図のエラー</strong>（7 行 12 列）：${PARSE_JA.replaceAll("'", "&#39;")}</p>`));
    assert.match(renderMarkdown(BROKEN), /<p class="suiren-error"><strong>Swimlane diagram error<\/strong> \(line 7, column 12\): Undefined lane alias &#39;Q&#39;/);
    assert.match(renderSwimlaneHtml("A = L\nA: x --> Q: y", { locale: "ja" }).html, /<strong>スイムレーン図のエラー<\/strong>（3 行 10 列）：/);
    const errors = [];
    new MarkdownIt().use(markdownItSuiren, { locale: "ja", onError: (e) => errors.push(e) }).render(BROKEN);
    assert.deepStrictEqual(errors.map((e) => [e.message, e.line, e.column]), [[PARSE_JA, 7, 12]]);
    const told = [];
    const code = () => ({ type: "root", children: [{ type: "code", lang: "swimlane", value: "A = L\nA: x --> Q: y", position: { start: { line: 1, column: 1 }, end: { line: 4, column: 4 } } }] });
    remarkSuiren({ locale: "ja" })(code(), { value: "```swimlane\nA = L\nA: x --> Q: y\n```", message: (reason) => told.push(reason) });
    assert.deepStrictEqual(told, [`スイムレーン図のエラー：${PARSE_JA}`]);
    const english = [];
    remarkSuiren()(code(), { message: (reason) => english.push(reason) });
    assert.match(english[0], /^Swimlane diagram error: Undefined lane alias 'Q'/);
  });

  it("the command line on Markdown files: problems and parse errors in Japanese", () => {
    const dir = mkdtempSync(join(tmpdir(), "suiren-locale-md-"));
    writeFileSync(join(dir, "doc.md"), BROKEN);
    writeFileSync(join(dir, "text.md"), "Text\n2. ```swimlane\nA = L\n```\n");
    const suiren = (...args) => {
      const err = [];
      run(args, { out: () => {}, err: (l) => err.push(l), stdin: () => assert.fail("standard input was read") }, "9.9.9");
      return err.join("\n");
    };
    // suiren markdown names the block, as it does in English
    assert.ok(suiren("markdown", "--check", "--locale", "ja", join(dir, "doc.md")).includes(`doc.md:7:12: doc-1: ${PARSE_JA}`));
    for (const command of ["check", "scenarios"]) assert.ok(suiren(command, "--locale", "ja", join(dir, "doc.md")).includes(`doc.md:7:12: ${PARSE_JA}`), command);
    assert.match(suiren("check", "--locale", "ja", join(dir, "text.md")), /text\.md:2:4: このスイムレーンのブロックは Markdown では文として読まれるため/);
    writeFileSync(join(dir, "rules.json"), JSON.stringify({ rules: [{ kind: "branch-to", decisions: { lanes: ["A"] }, to: { lanes: ["A"] } }] }));
    assert.ok(suiren("policy", "--locale", "ja", join(dir, "rules.json"), join(dir, "doc.md")).includes(`doc.md:7:12: ${PARSE_JA}`));
  });
});

describe("the problems of rules in Japanese (DD-106)", () => {
  const diagram = parse("R = 審査\nS = 営業\nE = 空\nR: (Go) --> R: <Ok?> --yes--> S: Ship --> S: ((Fin))\nR: <Ok?> --no--> R: ((Stop))\nS: <Again?> --- S: Ship");
  const FORMS = [
    { covers: ["problem.rulesObject"], value: 1 },
    { covers: ["problem.rulesField", "problem.noRules"], value: { foo: 1 } },
    { covers: ["problem.emptyRules"], value: { rules: [] } },
    {
      covers: ["problem.rule", "problem.at", "problem.field", "problem.ruleObject", "problem.name", "problem.noKind", "problem.unknownKind", "problem.ruleField", "problem.missing", "problem.set", "problem.setField", "problem.list"],
      value: { rules: [1, { name: "", kind: "branch-to", decisions: { lanes: ["S"] }, to: { lanes: ["S"] } }, {}, { kind: "x" }, { kind: "branch-to", x: 1 }, { kind: "must-pass", to: 1, pass: { foo: 1, steps: 1, lanes: 2 } }] },
    },
    {
      covers: ["problem.alias", "problem.stepForm", "problem.stepField", "problem.answerLabel", "problem.answerPlace", "problem.emptySet"],
      value: { rules: [{ kind: "must-pass", to: { lanes: [3], steps: [1, { step: "S: X", q: 1, answer: 2 }, { step: "S: X", answer: "y" }] }, pass: {} }] },
    },
  ];
  const NAMES = [
    {
      covers: ["problem.rule", "problem.stepNoLane", "problem.stepLane", "problem.unknownLane", "problem.noStep", "problem.laneNoSteps", "problem.notDecisionAnswer", "problem.noAnswer"],
      rules: [
        {
          kind: "must-pass",
          name: "x",
          to: { steps: ["Ship", "Z: Q", "営業: Ship", "S: ship", "S: Nope"], lanes: ["Z", "営業", "E"] },
          pass: { steps: [{ step: "S: Ship", answer: "a" }, { step: "R: Ok?", answer: "Yes" }, { step: "S: Again?", answer: "Yes" }] },
        },
      ],
    },
    { covers: ["problem.spanLanes"], source: "swimlane\nS = Sales\nL = Legal\nS: (Go) --> S+L: Review --> S: ((End))\n", rules: [{ kind: "must-pass", to: { steps: ["S: End"] }, pass: { steps: ["L: Review"] } }] },
    { covers: ["problem.notDecision", "problem.noDecision"], rules: [{ kind: "branch-to", decisions: { steps: ["S: Ship"] }, to: { lanes: ["S"] } }, { kind: "branch-to", decisions: { lanes: ["E"] }, to: { lanes: ["S"] } }, { kind: "branch-to", decisions: { lanes: ["S"] }, to: { lanes: ["R"] } }] },
  ];
  const TEXT = [{ covers: ["summary", "rule", "line", "way", "decisions", "name", "step", "plus", "answer"] }];

  it("covers every entry of the policy's table", () => {
    assertCovered([...FORMS, ...NAMES, ...TEXT], wordingKeys("policy.ts", "EN"), "policy.ts");
  });

  /** The problems a call throws */
  const problems = (call) => {
    try {
      call();
    } catch (e) {
      return e.problems;
    }
    return assert.fail("no problem");
  };

  it("lists the problems of the form of rules in Japanese, one for each in English", () => {
    for (const { value } of FORMS) {
      const en = problems(() => readPolicy(value));
      const ja = problems(() => readPolicy(value, { locale: "ja" }));
      assert.deepStrictEqual(problems(() => readPolicy(value, { locale: "en" })), en);
      assert.strictEqual(ja.length, en.length);
      en.forEach((p, i) => assertJapanese(ja[i], p, p));
    }
  });

  it("lists the names a diagram does not have in Japanese, as checkPolicy finds them", () => {
    for (const { rules, source } of NAMES) {
      const d = source === undefined ? diagram : parse(source);
      const en = problems(() => checkPolicy(d, { rules }));
      const ja = problems(() => checkPolicy(d, { rules }, { locale: "ja" }));
      assert.strictEqual(ja.length, en.length);
      en.forEach((p, i) => assertJapanese(ja[i], p, p));
    }
    assert.deepStrictEqual(problems(() => checkPolicy(diagram, { rules: NAMES[0].rules }, { locale: "ja" })).slice(-2), [
      'ルール「x」の pass：分岐「R: Ok?」に答え「Yes」はありません（答え：「yes」、「no」）',
      'ルール「x」の pass：分岐「S: Again?」に答え「Yes」はありません（答え：なし）',
    ]);
  });

  it("writes the results in Japanese, as before (DD-089)", () => {
    const rules = [
      { kind: "must-pass", to: { steps: ["S: Fin"] }, pass: { steps: [{ step: "R: Ok?", answer: "no" }] } },
      { kind: "branch-to", decisions: { lanes: ["R"] }, to: { lanes: ["E"] } },
    ];
    const results = checkPolicy(parse("R = 審査\nS = 営業\nE = 空\nE: x\nR: (Go) --> R: <Ok?> --yes--> S: Ship --> S: ((Fin))\nR: <Ok?> --no--> R: ((Stop))"), { rules });
    const ja = policyText(diagram, results, { locale: "ja" });
    assertJapanese(ja, policyText(diagram, results), "policyText");
    assert.match(ja, /通らない道筋：/);
    assert.match(ja, /その矢印がない分岐：/);
  });
});

describe("the command line in Japanese (DD-106)", () => {
  /** Runs the CLI in-process and collects its output */
  const suiren = (...args) => {
    const out = [];
    const err = [];
    const code = run(args, { out: (l) => out.push(l), err: (l) => err.push(l), stdin: () => assert.fail("standard input was read") }, "9.9.9");
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  const files = (entries) => {
    const dir = mkdtempSync(join(tmpdir(), "suiren-locale-"));
    for (const [name, text] of Object.entries(entries)) writeFileSync(join(dir, name), text);
    return dir;
  };
  const SWIM = "A = 受付\nB = 空\nA: (Go) --> A: Lone\n";

  it("check: the findings, their severity, and the summary in Japanese; English by default", () => {
    const dir = files({ "a.swim": SWIM, "bad.swim": "A = 受付\nA: x --> Q: y\n" });
    const ja = suiren("check", "--locale", "ja", join(dir, "a.swim"), join(dir, "bad.swim"));
    assert.strictEqual(ja.code, 1);
    assert.deepStrictEqual(ja.err.split("\n"), [
      `${join(dir, "a.swim")}:2:1: 警告：レーン B（「空」）にステップがありません`,
      `${join(dir, "a.swim")}:3:13: 備考：レーン A（「受付」）の「Lone」から、どこへも矢印が出ていません。終了なら「((名前))」と書いてください`,
      `${join(dir, "bad.swim")}:2:10: ステップ「Q: y」のレーンの別名「Q」は定義されていません`,
    ]);
    assert.deepStrictEqual(ja.out.split("\n"), [`${join(dir, "a.swim")}: 警告 1 件、備考 1 件`, `${join(dir, "bad.swim")}: エラー 1 件、警告 0 件、備考 0 件`]);
    const en = suiren("check", join(dir, "a.swim"));
    assert.match(en.err, /:2:1: warning: Lane B \(空\) has no steps\n.*:3:13: note: 'Lone' in lane A \(受付\) leads nowhere/);
    assert.strictEqual(en.out, `${join(dir, "a.swim")}: 1 warning, 1 note`);
  });

  it("check --json: message and the titles of fixes follow the locale, the kinds and keys do not", () => {
    const dir = files({ "a.swim": SWIM, "bad.swim": "A = 受付\nA: x --> Q: y\n" });
    const en = JSON.parse(suiren("check", "--json", join(dir, "a.swim"), join(dir, "bad.swim")).out);
    const ja = JSON.parse(suiren("check", "--json", "--locale", "ja", join(dir, "a.swim"), join(dir, "bad.swim")).out);
    const shape = (report) => report.map(({ message: _m, fixes, ...f }) => ({ ...f, fixes: fixes?.map(({ title: _t, ...fix }) => fix) }));
    assert.deepStrictEqual(shape(ja), shape(en));
    assert.deepStrictEqual(ja.map((f) => f.kind), ["empty-lane", "no-way-out", "parse-error"]);
    ja.forEach((f, i) => assertJapanese(f.message, en[i].message, f.kind));
    assert.strictEqual(ja[0].fixes[0].title, "レーン B（「空」）を削除する");
  });

  it("a render and markdown: the warnings and the parse errors in Japanese", () => {
    const dir = files({ "a.swim": SWIM, "bad.swim": "A = 受付\nA: x --> Q: y\n", "doc.md": "```swimlane\nA = 受付\nB = 空\nA: (Go) --> A: ((Fin))\n```\n" });
    const r = suiren(join(dir, "a.swim"), join(dir, "bad.swim"), "--locale", "ja", "-o", join(dir, "out"));
    assert.strictEqual(r.code, 1);
    assert.deepStrictEqual(r.err.split("\n"), [
      `${join(dir, "a.swim")}:2:1: 警告：レーン B（「空」）にステップがありません`,
      `${join(dir, "bad.swim")}:2:10: ステップ「Q: y」のレーンの別名「Q」は定義されていません`,
      "どのファイルも書いていません。",
    ]);
    assert.strictEqual(r.out, "");
    // What a render says of its files stays English
    assert.match(suiren(join(dir, "a.swim"), "--locale", "ja", "-o", join(dir, "out")).out, /^wrote /);
    assert.match(suiren("markdown", "--locale", "ja", join(dir, "doc.md")).err, /doc\.md:3:1: 警告：レーン B（「空」）にステップがありません$/);
  });

  it("scenarios and policy: parse errors, the problems of rules, and a rules file that is not JSON in Japanese", () => {
    const dir = files({
      "bad.swim": "A = 受付\nA: x --> Q: y\n",
      "ok.swim": "R = 審査\nR: (Go) --> R: <Ok?> --yes--> R: ((Fin))\nR: <Ok?> --no--> R: ((Stop))\n",
      "rules.json": JSON.stringify({ rules: [{ kind: "must-pass", name: "x", to: { steps: ["R: Fin"] }, pass: { steps: [{ step: "R: Ok?", answer: "Yes" }] } }] }),
      "form.json": JSON.stringify({ rules: [] }),
      "broken.json": "{",
    });
    assert.strictEqual(suiren("scenarios", "--locale", "ja", join(dir, "bad.swim")).err, `${join(dir, "bad.swim")}:2:10: ステップ「Q: y」のレーンの別名「Q」は定義されていません`);
    assert.strictEqual(suiren("policy", "--locale", "ja", join(dir, "rules.json"), join(dir, "ok.swim")).err, `${join(dir, "ok.swim")}: ルール「x」の pass：分岐「R: Ok?」に答え「Yes」はありません（答え：「yes」、「no」）`);
    assert.strictEqual(suiren("policy", "--locale", "ja", join(dir, "rules.json"), join(dir, "bad.swim")).err, `${join(dir, "bad.swim")}:2:10: ステップ「Q: y」のレーンの別名「Q」は定義されていません`);
    assert.strictEqual(suiren("policy", "--locale", "ja", join(dir, "form.json"), join(dir, "ok.swim")).err, `${join(dir, "form.json")}: "rules" が空です。ルールファイルには 1 つ以上のルールを書きます`);
    assert.match(suiren("policy", "--locale", "ja", join(dir, "broken.json"), join(dir, "ok.swim")).err, /broken\.json: JSON ではありません：/);
    assert.match(suiren("policy", join(dir, "broken.json"), join(dir, "ok.swim")).err, /broken\.json: not JSON: /);
  });

  it("diff: a parse error of either version in Japanese, also in JSON (DD-106)", () => {
    const dir = files({ "bad.swim": "A = 受付\nA: x --> Q: y\n", "ok.swim": "A = 受付\nA: x\n" });
    const message = "ステップ「Q: y」のレーンの別名「Q」は定義されていません";
    assert.strictEqual(suiren("diff", "--locale", "ja", join(dir, "ok.swim"), join(dir, "bad.swim")).err, `${join(dir, "bad.swim")}:2:10: ${message}`);
    assert.strictEqual(JSON.parse(suiren("diff", "--json", "--locale", "ja", join(dir, "bad.swim"), join(dir, "ok.swim")).out).error, message);
    assert.match(suiren("diff", join(dir, "ok.swim"), join(dir, "bad.swim")).err, /:2:10: Undefined lane alias 'Q'/);
  });

  it("the files of a run: an input that is not there or not UTF-8, an output that cannot be written, in Japanese (DD-123)", () => {
    const dir = files({ "a.swim": "A = 受付\nA: 受付\n", "doc.md": "```swimlane\nA = L\nA: x\n```\n", img: "" });
    writeFileSync(join(dir, "sjis.swim"), Buffer.from([0x41, 0x20, 0x3d, 0x20, 0x8e, 0xf3, 0x0a]));
    const ja = (...args) => suiren(...args, "--locale", "ja");
    const texts = [];
    const expect = (r, code, err) => {
      assert.deepStrictEqual([r.code, r.err], [code, err]);
      texts.push(...r.err.split("\n").map((line) => line.replace(/^[^:]*(:\d+)?: /, "")));
    };
    expect(ja(join(dir, "none.swim")), 2, `${join(dir, "none.swim")}: ファイルがありません`);
    expect(ja("rendr"), 2, "rendr: ファイルがありません。この名前のコマンドもありません（コマンドは markdown、check、scenarios、policy、diff、guide。描画にはコマンドを付けず .swim ファイルだけを渡します）");
    expect(ja("check", join(dir, "sjis.swim")), 2, `${join(dir, "sjis.swim")}:1: UTF-8 のテキストではありません（Shift_JIS などの別の文字コードでは？）。UTF-8 で保存してください`);
    expect(ja("markdown", join(dir, "a.swim")), 2, `${join(dir, "a.swim")}: Markdown ファイル（.md、.markdown）ではありません。.swim ファイルはコマンドを付けずに描きます（例：suiren flow.swim）`);
    expect(ja(join(dir, "a.swim"), "-o", join(dir, "a.swim")), 2, `${join(dir, "a.swim")}: 入力 ${join(dir, "a.swim")} と同じファイルです。書くと入力が失われます。別の出力を指定してください\nどのファイルも書いていません。`);
    expect(ja("markdown", join(dir, "doc.md"), "--dir", "img"), 2, `${join(dir, "img")}: フォルダーではなくファイルです。--dir には図を書くフォルダーを指定します`);
    expect(ja(join(dir, "a.swim"), "-o", join(dir, `${"x".repeat(300)}.svg`)), 2, `${join(dir, `${"x".repeat(300)}.svg`)}: 書き込めません：名前がファイルシステムには長すぎます\nどのファイルも書いていません。`);
    // The same in English, word for word where the language has no say
    assert.strictEqual(suiren(join(dir, "a.swim"), "-o", join(dir, "a.swim")).err, `${join(dir, "a.swim")}: the same file as the input ${join(dir, "a.swim")}, which writing it would destroy; name another output\nNothing was written.`);
    for (const text of texts) assert.deepStrictEqual(japaneseProblems(text), [], text);
  });

  it("covers every entry of the command line's table", () => {
    // clash and nothingWritten: in test/markdown-blocks.test.js, in both languages; the files of a run (DD-123) above
    assertCovered(
      [
        { covers: ["severity", "summary", "notJson", "clash", "nothingWritten"] },
        { covers: ["noFileWritten", "reason", "notUtf8", "notCommand", "notMarkdown", "outputIsInput", "notFolder", "cannotWrite"] },
      ],
      wordingKeys("cli.ts", "CLI_EN"),
      "cli.ts"
    );
  });
});

describe("one voice in Japanese: terms, quotes, colons, and spaces (DD-120)", () => {
  const assertVoice = (texts, options) => {
    const broken = texts.flatMap((text) => japaneseProblems(text, options).map((p) => `${p}: ${text}`));
    assert.deepStrictEqual(broken, []);
  };

  it("names no thing by a term the glossary replaced, in any table of the package", () => {
    for (const file of ["accessibility.ts", "check.ts", "parser.ts", "policy.ts", "scenarios.ts", "diff.ts", "markdown.ts", "cli.ts"]) {
      const text = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
      assert.doesNotMatch(text, BANNED, file);
    }
  });

  it("keeps the rules in the findings, the titles of their fixes, and the parse errors", () => {
    const texts = FINDINGS.flatMap(({ source }) => checkDiagram(source, { locale: "ja" }).flatMap((f) => [f.message, ...checkFixes(source, f, { locale: "ja" }).map((x) => x.title)]));
    assertVoice(texts);
    assertVoice(ERRORS.map(({ source }) => errorOf(source, { locale: "ja" }).message));
  });

  it("keeps them in the problems of rules, where JSON's own quotes name what a rules file holds", () => {
    const problems = (call) => {
      try {
        call();
      } catch (e) {
        return e.problems;
      }
      return [];
    };
    const diagram = parse("R = 審査\nS = 営業\nE = 空\nR: (始め) --> R: <可否?> --はい--> S: 出荷 --> S: ((終わり))\nR: <可否?> --いいえ--> R: ((中止))");
    assertVoice(
      [
        ...problems(() => readPolicy({ rules: [1, {}, { kind: "x" }, { kind: "branch-to", x: 1 }, { kind: "must-pass", to: { lanes: [3], steps: [1, { step: "S: X", q: 1, answer: 2 }] }, pass: {} }] }, { locale: "ja" })),
        ...problems(() => checkPolicy(diagram, { rules: [{ kind: "must-pass", name: "承認", to: { steps: ["出荷", "Z: Q", "営業: 出荷", "S: 出荷済み"], lanes: ["E"] }, pass: { steps: [{ step: "S: 出荷", answer: "a" }, { step: "R: 可否?", answer: "Yes" }] } }] }, { locale: "ja" })),
      ],
      { json: true }
    );
  });

  it("keeps them in the text for screen readers, the scenarios, the results of rules, the difference, and the Markdown problems", () => {
    const source = "swimlane numbered\nC = 顧客\nS = 営業\ngroup S = 社内\nphase 受付\nC: (注文) --> S: <在庫あり?>\nS: <在庫あり?> --はい（引当済み）--> S: 出荷手配、配送 --> C: ((受領))\nS: <在庫あり?> --いいえ--> C: ((待つ))\nmark S: 出荷手配、配送";
    const diagram = parse(source);
    const svg = render(source, { interactive: true, locale: "ja" });
    const descs = [...svg.matchAll(/<desc id="[^"]+">([^<]*)<\/desc>/g)].map((m) => m[1]);
    assert.ok(descs.length > 4);
    assertVoice(descs);
    // Each neighbor is quoted, an answer says when it is taken, no count is zero, no brackets stand in brackets
    assert.ok(descs.some((d) => d.includes("次のステップ：「はい（引当済み）」の場合は手順 2「出荷手配、配送」、")), descs.join("\n"));
    assert.ok(descs.every((d) => !/0 ステップ|（[^）]*（/.test(d)), descs.join("\n"));
    // On the way in, an answer says from which step and by which answer, not when (DD-120)
    assert.ok(descs.some((d) => d.includes("前のステップ：手順 1「在庫あり?」から「はい（引当済み）」で。")), descs.join("\n"));
    assert.ok(descs.every((d) => !/前のステップ：[^。]*の場合は/.test(d)), descs.join("\n"));
    assertVoice(scenarioText(diagram, listScenarios(diagram), { locale: "ja" }).split("\n"));
    const results = checkPolicy(diagram, { rules: [{ kind: "must-pass", name: "出荷前の確認", to: { steps: ["S: 出荷手配、配送"] }, pass: { steps: ["C: 受領"] } }] });
    assertVoice(policyText(diagram, results, { locale: "ja" }).split("\n"));
    const changed = source.replace("--いいえ-->", "--在庫なし-->").replace("phase 受付\n", "");
    assertVoice(diffText(diffDiagrams(source, changed), { locale: "ja" }).split("\n").map((line) => line.replace(/^(old|new):\d+:\d+: /, "")));
    assertVoice([...renderDiff(source, changed, { interactive: true, locale: "ja" }).matchAll(/<desc id="[^"]+">([^<]*)<\/desc>/g)].map((m) => m[1]));
    assertVoice(["> 文\n    ```swimlane", "Text\n2. ```swimlane\nA = L", "- >\t```swimlane\n  >\tA = L\n  >\t```"].map((md) => findSwimlaneBlocks(md, { locale: "ja" })[0].problem.message).concat(syncMarkdownImages("```swimlane a\nA = L\n```\n\n```swimlane a\nA = L\n```", { locale: "ja" }).errors[0].message));
  });
});
