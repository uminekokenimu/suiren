/**
 * Tests for vscode/swim.mjs (DD-053): the parts of the VS Code extension
 * that need no VS Code.
 */

import { describe, it, before } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { prepareExtension } from "../vscode/prepare.mjs";
import { japaneseProblems } from "./japanese.js";

let swim;
before(async () => {
  prepareExtension();
  swim = await import("../vscode/swim.mjs");
});

const SWIM = "swimlane\n# Order flow\nC = Customer\nS = Sales\nC: (Order) --> S: <In stock?> --yes--> S: Ship --> C: ((Received))\n";

describe("wordsOf: the extension's own words (DD-111)", () => {
  /** The shape of a table of words: its keys, and how many arguments each text takes */
  const shape = (words) => Object.fromEntries(Object.entries(words).map(([k, v]) => [k, typeof v === "function" ? v.length : typeof v === "object" ? shape(v) : "text"]));
  /** Every text of a table, functions given sample arguments */
  const texts = (words, path = "") =>
    Object.entries(words).flatMap(([k, v]) =>
      typeof v === "object" ? texts(v, `${path}${k}.`) : [[`${path}${k}`, typeof v === "function" ? v(...Array.from({ length: v.length }, (_, i) => (i === 0 ? "x.swim" : i))) : v]]
    );

  it("has the same texts in both languages, each of them Japanese in Japanese", () => {
    const en = swim.wordsOf("en");
    const ja = swim.wordsOf("ja");
    assert.deepStrictEqual(shape(ja), shape(en));
    const english = new Map(texts(en));
    for (const [key, text] of texts(ja)) {
      assert.notStrictEqual(text, english.get(key), key);
      assert.match(text, /[぀-ヿ一-鿿]/, key);
    }
    // One voice with the package's texts (DD-120); completion's forms of a line are source to type, as written
    const broken = texts(ja).filter(([key]) => !key.startsWith("keyword.")).flatMap(([key, text]) => japaneseProblems(text).map((p) => `${key}: ${p}: ${text}`));
    assert.deepStrictEqual(broken, []);
    const nls = JSON.parse(readFileSync(new URL("../vscode/package.nls.ja.json", import.meta.url), "utf8"));
    assert.deepStrictEqual(Object.entries(nls).flatMap(([key, text]) => japaneseProblems(text).map((p) => `${key}: ${p}`)), []);
    // Any other language is English
    assert.strictEqual(swim.wordsOf(undefined), en);
    assert.strictEqual(swim.wordsOf("fr"), en);
  });

  it("is what the completion, the outline, and a rename say in each language", () => {
    const text = "C = Customer\nC: <Ok?> --yes--> C: ((End))\nC: ";
    assert.deepStrictEqual(swim.completions(text, "swimlane", 3, 4).map((i) => i.detail), ["decision", "end"]);
    assert.deepStrictEqual(swim.completions(text, "swimlane", 3, 4, "ja").map((i) => i.detail), ["分岐", "終了"]);
    assert.deepStrictEqual(swim.completions("swimlane \nC = Customer", "swimlane", 1, 10, "ja").map((i) => i.detail).slice(0, 2), ["レーンを行にして、左から右へ流します", "レーンを列にして、上から下へ流します（既定）"]);
    assert.deepStrictEqual(swim.outline(text.slice(0, -4), "ja")[0].steps.map((s) => [s.detail, s.type]), [["分岐", "decision"], ["終了", "end"]]);
    assert.deepStrictEqual(swim.renameEdits(text.slice(0, -4), "swimlane", 2, 5, "", "ja"), { error: "名前を空にはできません" });
    assert.deepStrictEqual(swim.renameEdits(text.slice(0, -4), "swimlane", 2, 5, "", "en"), { error: "A name cannot be empty" });
    assert.deepStrictEqual(swim.renameTarget("C = Customer\nC: x --> Q: y", "swimlane", 2, 5, "ja"), { error: "先に 2 行目のエラーを直してください：ステップ「Q: y」のレーンの別名「Q」は定義されていません" });
  });
});

describe("themeFor", () => {
  it("follows VS Code's color theme kind for auto, and keeps light and dark", () => {
    assert.deepStrictEqual([1, 2, 3, 4].map((k) => swim.themeFor("auto", k)), ["light", "dark", "dark", "light"]);
    assert.strictEqual(swim.themeFor("light", 2), "light");
    assert.strictEqual(swim.themeFor("dark", 1), "dark");
  });
});

describe("renderDiagram", () => {
  it("renders a scroll box with sticky lane names and takes the first comment as title", () => {
    const r = swim.renderDiagram(SWIM, { theme: "dark", interactive: true });
    assert.strictEqual(r.title, "Order flow");
    assert.match(r.html, /^<div class="suiren-scroll"/);
    assert.match(r.html, /id="suiren-preview"/);
    assert.match(r.html, /suiren-theme-dark/);
    assert.match(r.html, /tabindex="0"/);
  });

  it("takes the title line as title, over the first comment, and draws it above the sticky lane names (DD-081)", () => {
    const r = swim.renderDiagram(SWIM.replace("# Order flow\n", "# Order flow\ntitle Orders, start to end\n"));
    assert.strictEqual(r.title, "Orders, start to end");
    assert.match(r.html, /<div class="suiren-scroll-title"[\s\S]*<div class="suiren-scroll-header"/);
  });

  it("returns parse and layout errors with their place instead of throwing", () => {
    assert.deepStrictEqual(swim.renderDiagram("A = One\nA: x --> Q: y").error, { message: "Undefined lane alias 'Q' in node 'Q: y'", line: 2, column: 10 });
    assert.deepStrictEqual(swim.renderDiagram("").error, { message: "No lane definitions found", line: 1, column: 1 });
    assert.throws(() => swim.renderDiagram(SWIM, { mode: "poster" }), RangeError);
  });

  it("gives the error in the language of the generated text, and the banner's place too (DD-106)", () => {
    const { error } = swim.renderDiagram("A = One\nA: x --> Q: y", { locale: "ja" });
    assert.deepStrictEqual(error, { message: "ステップ「Q: y」のレーンの別名「Q」は定義されていません", line: 2, column: 10 });
    assert.strictEqual(swim.errorText(error, "ja"), "2 行 10 列：ステップ「Q: y」のレーンの別名「Q」は定義されていません");
    assert.strictEqual(swim.errorText({ message: "x", line: 2, column: 10 }), "Line 2, column 10: x");
  });
});

describe("previewPage", () => {
  const page = (extra = {}) => swim.previewPage({ cspSource: "vscode-webview://x", nonce: "abc123", scriptUri: "vscode-webview://x/dist/webview.js", uri: 'file:///w/a"b.swim', ...extra });

  it("allows only the nonce's script and inline styles", () => {
    const html = page();
    assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src vscode-webview:\/\/x https: data:; style-src vscode-webview:\/\/x 'unsafe-inline'; script-src 'nonce-abc123';">/);
    assert.match(html, /<script nonce="abc123" src="vscode-webview:\/\/x\/dist\/webview\.js"><\/script>/);
    assert.strictEqual((html.match(/<script/g) ?? []).length, 1);
    assert.match(html, /<body data-uri="file:\/\/\/w\/a&quot;b\.swim">/);
  });

  it("comes without a diagram and without an error: both arrive as messages (DD-070)", () => {
    const html = page({ lang: "ja" });
    assert.match(html, /<html lang="ja">/);
    // In the page's language (DD-111)
    assert.match(html, /<div id="error" role="alert" title="エラーの場所へ移動" hidden><\/div>/);
    assert.match(page({}), /<div id="error" role="alert" title="Go to the error" hidden><\/div>/);
    assert.match(html, /<div id="diagram"><\/div>/);
    // A bar for drawings that take long, still while motion is to be reduced
    assert.match(html, /<div id="busy" aria-hidden="true"><\/div>/);
    assert.match(html, /@media \(prefers-reduced-motion: reduce\) \{ #busy::before \{ width: 100%; animation: none; \} \}/);
  });
});

describe("diagnosticsFor", () => {
  it("reports parse errors at their place, to the end of the line", () => {
    assert.deepStrictEqual(swim.diagnosticsFor("A = One\nA: x --> Q: y   \n", "swimlane"), [
      { line: 2, column: 10, endColumn: 14, severity: "error", message: "Undefined lane alias 'Q' in node 'Q: y'", code: "ParseError" },
    ]);
  });

  it("reports warnings and notes, or only warnings, or nothing", () => {
    const text = "A = One\nB = Unused\nA: Begin --> A: End\n";
    assert.deepStrictEqual(swim.diagnosticsFor(text, "swimlane").map((d) => [d.severity, d.code, d.line, d.column]), [
      ["warning", "empty-lane", 2, 1],
      ["information", "no-way-in", 3, 1],
      ["information", "no-way-out", 3, 14],
    ]);
    assert.deepStrictEqual(swim.diagnosticsFor(text, "swimlane", "warnings").map((d) => d.code), ["empty-lane"]);
    assert.deepStrictEqual(swim.diagnosticsFor(text, "swimlane", "off"), []);
  });

  it("counts lines and columns from the start of a Markdown file", () => {
    const md = "# Doc\n\n```swimlane a\nA = One\nA: (S) --> A: ((E))\n```\n\n   ~~~swimlane\n   A = One\n   A: x --> Q: y\n   ~~~\n";
    assert.deepStrictEqual(swim.diagnosticsFor(md, "markdown"), [
      { line: 10, column: 13, endColumn: 17, severity: "error", message: "Undefined lane alias 'Q' in node 'Q: y'", code: "ParseError" },
    ]);
    // In Japanese, also a block that Markdown reads as text (DD-106)
    assert.deepStrictEqual(swim.diagnosticsFor(md, "markdown", "all", "ja").map((d) => d.message), ["ステップ「Q: y」のレーンの別名「Q」は定義されていません"]);
    assert.match(swim.diagnosticsFor("Text\n2. ```swimlane\nA = L\n```\n", "markdown", "all", "ja")[0].message, /^このスイムレーンのブロックは Markdown では文として読まれるため/);
    assert.deepStrictEqual(swim.diagnosticsFor("# nothing\n", "markdown"), []);
  });
});

describe("outline and nodeLocation", () => {
  it("lists lanes with their steps, each with its statement and its name (DD-112)", () => {
    const line5 = { line: 5, column: 1, endColumn: 67 };
    const outline = [
      { name: "Customer", detail: "C", line: 3, column: 1, endColumn: 13, nameColumn: 1, nameEndColumn: 2, steps: [
        { name: "Order", detail: "start", type: "start", ...line5, nameColumn: 5, nameEndColumn: 10 },
        { name: "Received", detail: "end", type: "end", ...line5, nameColumn: 57, nameEndColumn: 65 },
      ] },
      { name: "Sales", detail: "S", line: 4, column: 1, endColumn: 10, nameColumn: 1, nameEndColumn: 2, steps: [
        { name: "In stock?", detail: "decision", type: "decision", ...line5, nameColumn: 20, nameEndColumn: 29 },
        { name: "Ship", detail: "", type: "normal", ...line5, nameColumn: 43, nameEndColumn: 47 },
      ] },
    ];
    assert.deepStrictEqual(swim.outline(SWIM), outline);
    // A step written later by its name alone, indented, with a comment: the statement without the comment
    const more = swim.outline(`${SWIM}  S: Ship --> C: Paid   # later\n`);
    assert.deepStrictEqual(more[0].steps[2], { name: "Paid", detail: "", type: "normal", line: 6, column: 3, endColumn: 22, nameColumn: 18, nameEndColumn: 22 });
    assert.deepStrictEqual(more[1].steps[2], undefined, "Ship is first written on line 5");
  });

  it("keeps what can be read while a line is unfinished (DD-112)", () => {
    const whole = swim.outline(SWIM);
    // An arrow half typed, a step of an unknown lane, an open list: the rest stays, on its lines
    assert.deepStrictEqual(swim.outline(`${SWIM}C: Received --> `), whole);
    assert.deepStrictEqual(swim.outline(`${SWIM}Q: x\nS: Ship --> `), whole);
    assert.deepStrictEqual(swim.outline(SWIM.replace("C = Customer\n", "C = Customer\nS: Ship -->\n")).map((l) => [l.name, l.line, l.steps.map((s) => [s.name, s.line])]), [
      ["Customer", 3, [["Order", 6], ["Received", 6]]],
      ["Sales", 5, [["In stock?", 6], ["Ship", 6]]],
    ]);
    assert.deepStrictEqual(swim.outline("A = One\nQ: x").map((l) => [l.name, l.steps]), [["One", []]]);
    assert.deepStrictEqual(swim.outline("Q: x"), []);
  });

  it("finds a step's name where it is first written, past its lane and shape", () => {
    assert.deepStrictEqual(swim.nodeLocation(SWIM, "S:In stock?"), { line: 5, column: 20, endColumn: 29 });
    assert.deepStrictEqual(swim.nodeLocation(SWIM, "C:Received"), { line: 5, column: 57, endColumn: 65 });
    assert.strictEqual(swim.nodeLocation(SWIM, "C:Nobody"), null);
    assert.strictEqual(swim.nodeLocation("A = One\nQ: x", "A:x"), null);
    // Spaces inside a name are kept; around it they are not part of it
    assert.deepStrictEqual(swim.nodeLocation("A = One\nA:   [[ Sub  plan ]]", "A:Sub  plan"), { line: 2, column: 9, endColumn: 18 });
    // A step named like its lane: the name, not the alias (DD-070)
    assert.deepStrictEqual(swim.nodeLocation("Ship = Shipping\nShip: Ship", "Ship:Ship"), { line: 2, column: 7, endColumn: 11 });
  });
});

describe("linkTarget", () => {
  it("opens web pages outside and files next to the diagram, preferring a .swim source", () => {
    assert.deepStrictEqual(swim.linkTarget("https://example.com/a#b"), { kind: "external", url: "https://example.com/a#b" });
    assert.deepStrictEqual(swim.linkTarget("mailto:a@example.com"), { kind: "external", url: "mailto:a@example.com" });
    assert.deepStrictEqual(swim.linkTarget("../repair/field.svg#top"), { kind: "file", path: "../repair/field.svg", fragment: "top", sources: ["../repair/field.swim", "../repair/field.svg"] });
    assert.deepStrictEqual(swim.linkTarget("notes.md"), { kind: "file", path: "notes.md", fragment: "", sources: ["notes.md"] });
  });
});

describe("buttons above the diagram (DD-056, DD-070)", () => {
  const page = (lang) => swim.previewPage({ cspSource: "x", nonce: "n", scriptUri: "s", uri: "u", lang });

  it("puts the zoom buttons above the diagram, in the editor's language", () => {
    const en = page("en");
    assert.deepStrictEqual([...en.matchAll(/data-zoom="(\w+)"/g)].map((m) => m[1]), ["out", "reset", "in", "fit", "width"]);
    assert.ok(en.indexOf('id="zoom"') < en.indexOf('id="diagram"'));
    assert.match(en, /<div id="zoom" role="toolbar" aria-label="Zoom">/);
    assert.match(page("ja"), /aria-label="拡大縮小".*title="図全体を表示"/);
  });

  it("puts the buttons that save the diagram at the left", () => {
    const en = page("en");
    assert.match(en, /<div id="bar"><div id="save" role="toolbar" aria-label="Save"><button type="button" data-save="svg" title="Save as SVG…" aria-label="Save as SVG…">SVG<\/button><button type="button" data-save="png" title="Save as PNG…" aria-label="Save as PNG…">PNG<\/button><\/div><div id="zoom"/);
    assert.match(page("ja"), /aria-label="保存"><button type="button" data-save="svg" title="SVG で保存…"/);
    assert.match(page("fr"), /aria-label="Save"/);
  });
});

describe("previewSteps (DD-055)", () => {
  it("lists the steps of every line with their columns and the first step of each line, counting from 0", () => {
    const text = "swimlane\nC = Customer\nS = Sales\nC: (Order) --> S: <Ok?> --yes--> S: Ship\nS: <Ok?> --no--> C: ((Cancel))\n";
    assert.deepStrictEqual(swim.previewSteps(text), {
      lines: {
        3: [{ id: "C:Order", column: 0 }, { id: "S:Ok?", column: 15 }, { id: "S:Ship", column: 33 }],
        4: [{ id: "S:Ok?", column: 0 }, { id: "C:Cancel", column: 17 }],
      },
      anchors: [{ line: 3, id: "C:Order" }, { line: 4, id: "S:Ok?" }],
      lineCount: 6,
    });
    assert.strictEqual(swim.previewSteps("A = One\nQ: x"), null);
  });

  it("puts the sync settings on the page, for the messages that come before the first drawing", () => {
    const html = swim.previewPage({ cspSource: "x", nonce: "n", scriptUri: "s", uri: "u", sync: { fromEditor: true, toEditor: false, mark: true } });
    assert.match(html, /<body data-uri="u" data-sync="\{&quot;fromEditor&quot;:true,&quot;toEditor&quot;:false,&quot;mark&quot;:true\}">/);
    assert.match(html, /\.suiren-cursor \.suiren-node \{ stroke: var\(--vscode-focusBorder/);
  });
});

/** A text with "|" where the cursor is: the text without it, and the cursor's line and column */
function cursor(marked) {
  const index = marked.indexOf("|");
  const before = marked.slice(0, index).split("\n");
  return { text: marked.slice(0, index) + marked.slice(index + 1), line: before.length, column: before.at(-1).length + 1 };
}

describe("completions (DD-070)", () => {
  it("offers no step across lanes after one of its lanes: it is written with all of them (DD-124)", () => {
    const text = "swimlane\nS = Sales\nL = Legal\nS: Go --> S+L: Review\nS: ";
    const steps = (t, column) => swim.completions(t, "swimlane", 5, column).filter((i) => i.kind === "step").map((i) => i.label);
    assert.deepStrictEqual(steps(text, 4), ["Go"]);
    // Nor in the lane of the step before, where a step may leave out its lane
    assert.deepStrictEqual(steps(`${text}Go --> `, 11), ["Go"]);
  });

  const FLOW = `${SWIM}S: <In stock?> --no--> C: ((Backorder))\n`;
  /** What is offered at the cursor: "kind label@column", with the inserted text where it differs */
  const offered = (marked, languageId = "swimlane") => {
    const { text, line, column } = cursor(marked);
    return swim.completions(text, languageId, line, column).map((c) => `${c.kind} ${c.label}@${c.column}${c.insertText === c.label ? "" : ` ${JSON.stringify(c.insertText)}`}`);
  };
  const lanes = (column) => [`lane C@${column} "C: "`, `lane S@${column} "S: "`];
  const line = ['keyword title@1 "title "', 'keyword link@1 "link "', 'keyword legend@1 "legend "', 'keyword phase@1 "phase "', 'keyword group@1 "group "', 'keyword note@1 "note "', 'keyword mark@1 "mark "'];

  it("offers the lanes and the line keywords at the start of a line", () => {
    assert.deepStrictEqual(offered(`${FLOW}|`), [...lanes(1), ...line]);
    assert.deepStrictEqual(offered(`${FLOW}S|`), [...lanes(1), ...line]);
    const [customer] = swim.completions(FLOW, "swimlane", 7, 1);
    // A lane is found by its name too, and its steps are offered next
    assert.deepStrictEqual({ ...customer }, { label: "C", kind: "lane", insertText: "C: ", detail: "Customer", column: 1, filterText: "C Customer", sortText: "00000", more: true });
  });

  it("offers 'title' only where the diagram has none (DD-081)", () => {
    const titled = FLOW.replace("swimlane\n", "swimlane\ntitle Orders\n");
    assert.deepStrictEqual(offered(`${titled}|`), [...lanes(1), ...line.slice(1)]);
    // The title line being typed does not count
    assert.deepStrictEqual(offered(`${FLOW}ti|`), [...lanes(1), ...line]);
    assert.deepStrictEqual(offered(`title|\n${FLOW}`), [...lanes(1), 'keyword swimlane@1 "swimlane "', ...line]);
  });

  it("offers the steps of the lane after its alias, with a space after the colon", () => {
    assert.deepStrictEqual(offered(`${FLOW}S:|`), ['step In stock?@3 " In stock?"', 'step Ship@3 " Ship"']);
    assert.deepStrictEqual(offered(`${FLOW}S: |`), ["step In stock?@4", "step Ship@4"]);
    assert.deepStrictEqual(offered(`${FLOW}S: Sh|`), ["step In stock?@4", "step Ship@4"]);
    assert.deepStrictEqual(offered(`${FLOW}S：|`), ['step In stock?@3 " In stock?"', 'step Ship@3 " Ship"']);
    // Inside a shape the name alone is replaced
    assert.deepStrictEqual(offered(`${FLOW}S: <In|`), ["step In stock?@5", "step Ship@5"]);
    assert.deepStrictEqual(offered(`${FLOW}S: [[ Sh|`), ["step In stock?@7", "step Ship@7"]);
    assert.deepStrictEqual(offered(`${FLOW}S: Ship --> C: Rec| --> S: Ship`), ["step Order@16", "step Received@16", "step Backorder@16"]);
    const [decision] = swim.completions(`${FLOW}S: `, "swimlane", 7, 4);
    assert.deepStrictEqual([decision.detail, decision.more, decision.sortText], ["decision", false, "10000"]);
  });

  it("offers the lanes and the steps of the lane carried over after an arrow", () => {
    assert.deepStrictEqual(offered(`${FLOW}S: Ship --> |`), [...lanes(13), "step In stock?@13", "step Ship@13"]);
    assert.deepStrictEqual(offered(`${FLOW}S: Ship --> C: Order --ok--> Rec|`), [...lanes(30), "step Order@30", "step Received@30", "step Backorder@30"]);
    assert.deepStrictEqual(offered(`${FLOW}S: Ship ーー＞ <|`), [...lanes(13), "step In stock?@14", "step Ship@14"]);
    assert.deepStrictEqual(offered(`${FLOW}} --> |`), lanes(7));
  });

  it("offers nothing inside labels, comments, and link targets", () => {
    for (const marked of ["S: Ship --no|", "S: Ship --|", "S: Ship  # C|", "# S|", "link S: Ship = sh|", "legend --> = Me|", "S: Ship --> {|"]) {
      assert.deepStrictEqual(offered(`${FLOW}${marked}`), [], marked);
    }
  });

  it("knows the lane carried into a list while the list is being written", () => {
    assert.deepStrictEqual(offered(`${FLOW}S: Ship --> {\n  |`), [...lanes(3), "step In stock?@3", "step Ship@3"]);
    assert.deepStrictEqual(offered(`${FLOW}S: Ship --> {\n  C: Pack --> Sign\n\n  |\n}`), [...lanes(3), "step Order@3", "step Received@3", "step Backorder@3", "step Pack@3", "step Sign@3"]);
    // A member without a lane, in a list that is not closed yet, is known as a step of the lane carried over
    assert.deepStrictEqual(offered(`${FLOW}S: Ship --> {\n  Wrap\n  |`), [...lanes(3), "step In stock?@3", "step Ship@3", "step Wrap@3"]);
    // A list that no step leads into: its first member names its lane
    assert.deepStrictEqual(offered(`${FLOW}{\n  |`), lanes(3));
    // After the list, a line starts as any other
    assert.deepStrictEqual(offered(`${FLOW}S: Ship --> {\n  C: Pack\n} --> C: Order\n|`), [...lanes(1), ...line]);
  });

  it("offers the words of the first line, each kind once", () => {
    assert.deepStrictEqual(offered("swimlane |\nA = One"), ["keyword horizontal@10", "keyword vertical@10", "keyword document@10", "keyword screen@10", "keyword overview@10", "keyword numbered@10"]);
    assert.deepStrictEqual(offered("# Title\n\nswimlane Screen ho|\nA = One"), ["keyword horizontal@17", "keyword vertical@17", "keyword numbered@17"]);
    assert.deepStrictEqual(offered("swimlane horizontal screen |\nA = One"), ["keyword numbered@28"]);
    assert.deepStrictEqual(offered("swimlane numbered horizontal screen |\nA = One"), []);
    assert.deepStrictEqual(offered("|\nA = One\nA: x"), ['lane A@1 "A: "', 'keyword swimlane@1 "swimlane "', ...line]);
    // Only the first line is a header: later the word is the start of a name
    assert.deepStrictEqual(offered("A = One\nswimlane |"), ['lane A@1 "A: "']);
  });

  it("offers lanes and steps on link lines, and the kinds of arrows on legend lines", () => {
    assert.deepStrictEqual(offered(`${FLOW}link |`), lanes(6));
    assert.deepStrictEqual(offered(`${FLOW}link S: [[|`), ["step In stock?@11", "step Ship@11"]);
    assert.deepStrictEqual(offered(`${FLOW}legend .|`), ['arrow -->@8 "--> = "', 'arrow ..>@8 "..> = "', 'arrow ==>@8 "==> = "', 'arrow ---@8 "--- = "', 'arrow <-->@8 "<--> = "', 'arrow <..>@8 "<..> = "', 'arrow <==>@8 "<==> = "']);
  });

  it("offers lanes and steps on note and mark lines, and nothing in the text of a note (DD-078, DD-080)", () => {
    for (const word of ["note", "mark"]) {
      assert.deepStrictEqual(offered(`${FLOW}${word} |`), lanes(6), word);
      assert.deepStrictEqual(offered(`${FLOW}  ${word}   S: [[|`), ["step In stock?@15", "step Ship@15"], word);
      assert.deepStrictEqual(offered(`${FLOW}${word} S:|`), ['step In stock?@8 " In stock?"', 'step Ship@8 " Ship"'], word);
      const keyword = swim.completions(FLOW, "swimlane", 7, 1).find((c) => c.label === word);
      assert.ok(keyword.more && keyword.detail.startsWith(`${word} LANE: Step`), word);
      // A lane called so is a lane, and in a list the line is a member
      assert.deepStrictEqual(offered(`${word} = W\n${word}: x\n${word} : |`), ["step x@8"], word);
      assert.deepStrictEqual(offered(`${FLOW}S: Ship --> {\n  ${word} |`), [...lanes(3), "step In stock?@3", "step Ship@3"], word);
    }
    for (const marked of ["note S: Ship = Wi|", "note S: Ship ＝ 3営業|", "note S: Ship = |", "note S: Ship =|", "note S: Ship = Within 3 d|"]) assert.deepStrictEqual(offered(`${FLOW}${marked}`), [], marked);
  });

  it("offers the phases that exist after the word, so that one is gone on with as it was written (DD-075)", () => {
    const phased = `${FLOW}phase Day 1: orders\nS: Ship --> S: Pack\nphase 出荷\nS: Pack --> C: Received\n`;
    assert.deepStrictEqual(offered(`${phased}phase |`), ["phase Day 1: orders@7", "phase 出荷@7"]);
    // The whole name typed so far is replaced, spaces and all
    assert.deepStrictEqual(offered(`${phased}  phase   Day 1: or|`), ["phase Day 1: orders@11", "phase 出荷@11"]);
    const [first] = swim.completions(`${phased}phase `, "swimlane", 11, 7);
    assert.deepStrictEqual({ ...first }, { label: "Day 1: orders", kind: "phase", insertText: "Day 1: orders", detail: "phase", column: 7, filterText: "Day 1: orders", sortText: "10000", more: false });
    // None yet: nothing to offer, and no lanes either, since a name follows
    assert.deepStrictEqual(offered(`${FLOW}phase |`), []);
    // The word alone is still the start of anything
    assert.deepStrictEqual(offered(`${FLOW}phase|`), [...lanes(1), ...line]);
    // A lane called "phase" is a lane, and in a list the line is a member
    assert.deepStrictEqual(offered(`phase = Phase\nphase: x\nphase : |`), ["step x@9"]);
    assert.deepStrictEqual(offered(`${phased}S: Ship --> {\n  phase |`), [...lanes(3), "step In stock?@3", "step Ship@3", "step Pack@3"]);
  });

  it("offers the lanes that are in no group yet after the word and after each comma (DD-076)", () => {
    const more = "C = Customer\nS = Sales\nW = Warehouse\nT = Carrier\nC: (Order) --> S: Take --> W: Pick --> T: ((Deliver))\n";
    const all = (column) => ["C", "S", "W", "T"].map((alias) => `lane ${alias}@${column}`);
    assert.deepStrictEqual(offered(`${more}group |`), all(7));
    // The alias typed so far is replaced; those on the line are not offered again
    assert.deepStrictEqual(offered(`${more}  group   Sa|`), all(11));
    assert.deepStrictEqual(offered(`${more}group S, |`), ["lane C@10", "lane W@10", "lane T@10"]);
    assert.deepStrictEqual(offered(`${more}group S，W、T|`), ["lane C@11", "lane T@11"]);
    // Nor those of the groups that exist
    assert.deepStrictEqual(offered(`${more}group S, W = Ours\ngroup |`), ["lane C@7", "lane T@7"]);
    assert.deepStrictEqual(offered(`${more}group S, W = Ours\ngroup C = Buyers\ngroup T,|`), []);
    // A lane is found by its name too; nothing follows its alias but the writer's comma
    const [customer] = swim.completions(`${more}group `, "swimlane", 6, 7);
    assert.deepStrictEqual({ ...customer }, { label: "C", kind: "lane", insertText: "C", detail: "Customer", column: 7, filterText: "C Customer", sortText: "00000", more: false });
    // The name after the "=" is the writer's
    for (const marked of ["group S, W = |", "group S, W ＝ Ou|", "group S =|"]) assert.deepStrictEqual(offered(`${more}${marked}`), [], marked);
    // The word alone is still the start of anything, and its line says how it goes on
    assert.deepStrictEqual(offered(`${more}group|`), [...all(1).map((lane) => `${lane} "${lane.slice(5, 6)}: "`), ...line]);
    const keyword = swim.completions(`${more}`, "swimlane", 6, 1).find((c) => c.label === "group");
    assert.deepStrictEqual([keyword.detail, keyword.more], ["group LANE, LANE = Name", true]);
    // A lane called "group" is a lane, and in a list the line is a member
    assert.deepStrictEqual(offered(`group = Group\ngroup: x\ngroup : |`), ["step x@9"]);
    assert.deepStrictEqual(offered(`${more}S: Take --> {\n  group |`), [...all(3).map((lane) => `${lane} "${lane.slice(5, 6)}: "`), "step Take@3"]);
  });

  it("still knows the rest of a file that has errors, or only its lanes", () => {
    // Other lines with errors are left out, as the line being typed is
    assert.deepStrictEqual(offered(`${FLOW}S: Ship --> Q: lost\nS: |\nZ: lost`), ["step In stock?@4", "step Ship@4"]);
    const broken = Array.from({ length: 14 }, (_, i) => `Q${i}: lost`).join("\n");
    assert.deepStrictEqual(offered(`C = Customer  # buys\nS ＝ Sales\n${broken}\n|`), [...lanes(1), ...line]);
    assert.deepStrictEqual(offered(`C = Customer\n${broken}\nC: |`), []);
    assert.deepStrictEqual(offered("|"), ['keyword swimlane@1 "swimlane "', ...line]);
  });

  it("works inside the swimlane blocks of a Markdown file, and nowhere else in it", () => {
    const md = (marked) => `# Doc\n\n- item\n\n  \`\`\`swimlane\n  C = Customer\n  C: (Order) --> C: Pay\n${marked}\n  \`\`\`\n\ntext\n`;
    assert.deepStrictEqual(offered(md("  C: |"), "markdown"), ["step Order@6", "step Pay@6"]);
    assert.deepStrictEqual(offered(md("  C: Pay --> |"), "markdown"), ['lane C@14 "C: "', "step Order@14", "step Pay@14"]);
    assert.deepStrictEqual(offered(`${md("  C: Pay")}C: |`, "markdown"), []);
    // The fences are no lines of the diagram
    assert.deepStrictEqual(offered(md("  C: Pay").replace("  ```\n\ntext", "  ```|\n\ntext"), "markdown"), []);
    assert.deepStrictEqual(offered(md("  C: Pay").replace("```swimlane", "```swimlane|"), "markdown"), []);
    // A block that is still open runs to the end of the file
    assert.deepStrictEqual(offered("```swimlane\nC = Customer\nC: Pay\nC: |", "markdown"), ["step Pay@4"]);
  });
});

describe("rename (DD-070)", () => {
  const FLOW = "swimlane\nC = Customer\nShip = Shipping\nC: (Order) --> Ship: <In stock?> --yes--> Ship：[[ Ship ]] --> {\n  Pack\n  C: Sign\n} --> C: ((Received))\nShip: <In stock?> --no--> C: ((Backorder))\nlink Ship: Ship = shipping.svg\n";
  let applyEdits;
  before(async () => {
    ({ applyEdits } = await import("../dist/index.js"));
  });
  /** The file after renaming what is at the cursor, or the error */
  const renamed = (marked, name, languageId = "swimlane") => {
    const { text, line, column } = cursor(marked);
    const result = swim.renameEdits(text, languageId, line, column, name);
    return "error" in result ? result.error : applyEdits(text, result.edits);
  };
  const mark = (text, find, offset = 1) => {
    const index = text.indexOf(find) + offset;
    return `${text.slice(0, index)}|${text.slice(index)}`;
  };

  it("tells what is at the cursor: a step's name or a lane's alias", () => {
    const target = (marked) => {
      const { text, line, column } = cursor(marked);
      return swim.renameTarget(text, "swimlane", line, column);
    };
    assert.deepStrictEqual(target(mark(FLOW, "In stock?")), { kind: "step", name: "In stock?", line: 4, column: 23, endColumn: 32 });
    // At either end of the name too
    assert.deepStrictEqual(target(mark(FLOW, "In stock?", 0)), { kind: "step", name: "In stock?", line: 4, column: 23, endColumn: 32 });
    assert.deepStrictEqual(target(mark(FLOW, "In stock?", 9)), { kind: "step", name: "In stock?", line: 4, column: 23, endColumn: 32 });
    assert.deepStrictEqual(target(mark(FLOW, "Pack")), { kind: "step", name: "Pack", line: 5, column: 3, endColumn: 7 });
    assert.deepStrictEqual(target(mark(FLOW, "Ship =")), { kind: "lane", name: "Ship", line: 3, column: 1, endColumn: 5 });
    assert.deepStrictEqual(target(mark(FLOW, "Ship：")), { kind: "lane", name: "Ship", line: 4, column: 43, endColumn: 47 });
    assert.deepStrictEqual(target(mark(FLOW, "[[ Ship", 4)), { kind: "step", name: "Ship", line: 4, column: 51, endColumn: 55 });
    // Not on a keyword, an arrow, a shape marker, or a lane's name
    for (const find of ["swimlane", "-->", "Shipping", "<In stock", "link"]) {
      assert.deepStrictEqual(target(mark(FLOW, find, find === "<In stock" ? 0 : 1)), { error: "Put the cursor on a step's name or on a lane's alias to rename it" }, find);
    }
    assert.deepStrictEqual(target("A = One\nQ: |x"), { error: "Fix the error on line 2 first: Undefined lane alias 'Q' in node 'Q: x'" });
  });

  it("renames a step everywhere it is written, and nothing else", () => {
    assert.strictEqual(renamed(mark(FLOW, "In stock?"), " Stock? "), FLOW.replaceAll("In stock?", "Stock?"));
    // The step Ship of the lane Ship: three places, not the alias
    assert.strictEqual(renamed(mark(FLOW, "[[ Ship", 4), "Send"), FLOW.replace("[[ Ship ]]", "[[ Send ]]").replace("link Ship: Ship", "link Ship: Send"));
    assert.strictEqual(renamed(mark(FLOW, "Pack"), "梱包 (全数)"), FLOW.replace("Pack", "梱包 (全数)"));
    assert.strictEqual(renamed(mark(FLOW, "Pack"), "Pack"), FLOW);
  });

  it("renames a lane's alias at its definition and at every step that names it", () => {
    const expected = FLOW.replace("Ship = ", "SH = ").replaceAll("Ship: ", "SH: ").replace("Ship：", "SH：");
    assert.strictEqual(renamed(mark(FLOW, "Ship ="), "SH"), expected);
    assert.strictEqual(renamed(mark(FLOW, "Ship：", 4), "SH"), expected);
    assert.strictEqual(renamed(mark(FLOW, "C ="), "Cu"), FLOW.replace("C = ", "Cu = ").replaceAll("C: ", "Cu: "));
  });

  it("renames a step and a lane's alias on note and mark lines too (DD-078, DD-080)", () => {
    const noted = `${FLOW}note Ship: [[ Ship ]] = Ship by noon  # Ship\nmark Ship：Ship\n`;
    assert.strictEqual(
      renamed(mark(noted, "[[ Ship", 4), "Send"),
      noted.replace("[[ Ship ]] -->", "[[ Send ]] -->").replace("link Ship: Ship", "link Ship: Send").replace("note Ship: [[ Ship ]]", "note Ship: [[ Send ]]").replace("mark Ship：Ship", "mark Ship：Send")
    );
    // From the note line, and the alias there
    assert.strictEqual(renamed(mark(noted, "mark Ship：Ship", 11), "Send"), renamed(mark(noted, "[[ Ship", 4), "Send"));
    assert.strictEqual(renamed(mark(noted, "note Ship", 6), "SH"), noted.replace("Ship = ", "SH = ").replaceAll("Ship: ", "SH: ").replaceAll("Ship：", "SH："));
  });

  it("renames a lane's alias on the line of its group too (DD-076)", () => {
    const grouped = `${FLOW}group Ship ,C = Our Ship  # both\n`;
    const expected = grouped.replace("Ship = ", "SH = ").replaceAll("Ship: ", "SH: ").replace("Ship：", "SH：").replace("group Ship ,", "group SH ,");
    assert.strictEqual(renamed(mark(grouped, "Ship ="), "SH"), expected);
    // From the group's line as well, at either end of the alias
    const target = (marked) => {
      const { text, line, column } = cursor(marked);
      return swim.renameTarget(text, "swimlane", line, column);
    };
    for (const offset of [0, 2, 4]) {
      assert.deepStrictEqual(target(mark(grouped, "Ship ,", offset)), { kind: "lane", name: "Ship", line: 10, column: 7, endColumn: 11 }, `${offset}`);
      assert.strictEqual(renamed(mark(grouped, "Ship ,", offset), "SH"), expected, `${offset}`);
    }
    assert.strictEqual(renamed(mark(grouped, ",C =", 1), "Cu"), grouped.replace("C = Customer", "Cu = Customer").replaceAll("C: ", "Cu: ").replace(",C = Our", ",Cu = Our"));
    // Not on the word, nor on the group's name, where "Ship" is a word like any other
    for (const find of ["group", "Our Ship"]) assert.deepStrictEqual(target(mark(grouped, find, find === "group" ? 1 : 5)), { error: "Put the cursor on a step's name or on a lane's alias to rename it" }, find);
    // Nor at the columns of an alias on another line
    assert.deepStrictEqual(target(mark(`${grouped}# the comment\n`, "comment")), { error: "Put the cursor on a step's name or on a lane's alias to rename it" });
    // An alias that another lane has stays refused, with the group or without
    assert.strictEqual(renamed(mark(grouped, "Ship ,"), "C"), "Lane alias 'C' is already used");
  });

  it("refuses a name that would change the diagram, and says why", () => {
    const at = mark(FLOW, "In stock?");
    assert.strictEqual(renamed(at, "Ship"), "Lane Ship already has a step named 'Ship'");
    for (const name of ["a --> b", "x  # y", "C: x --> y", "a\nb"]) assert.match(renamed(at, name), /would not be read as one name: it holds an arrow, a comment, a shape, or a lane's alias/, name);
    assert.strictEqual(renamed(at, "  "), "A name cannot be empty");
    // A shape inside a shape is a part of the name; where the step has no markers it would be a shape
    assert.match(renamed(at, "(x)"), /<\(x\)>/);
    assert.match(renamed(mark(FLOW, "Pack"), "(x)"), /would not be read as one name/);
    assert.match(renamed(mark(FLOW, "Pack"), "C: x"), /would not be read as one name/);
    const lane = mark(FLOW, "Ship =");
    assert.strictEqual(renamed(lane, "C"), "Lane alias 'C' is already used");
    assert.strictEqual(renamed(lane, "売場"), "A lane's alias takes half-width letters, digits, and '_' and starts with no digit");
    assert.strictEqual(renamed(mark(FLOW, "swimlane"), "x"), "Put the cursor on a step's name or on a lane's alias to rename it");
    assert.strictEqual(renamed("A = One\nQ: |x", "y"), "Fix the error on line 2 first: Undefined lane alias 'Q' in node 'Q: x'");
  });

  it("renames inside one swimlane block of a Markdown file", () => {
    const md = "# Doc\n\n  ```swimlane\n  A = One\n  A: (S) --> A: Pay\n    A: Pay --> A: ((E))\n  ```\n\n```swimlane\nA = One\nA: Pay\n```\n";
    assert.strictEqual(renamed(mark(md, "Pay"), "Pay now", "markdown"), md.replace("A: (S) --> A: Pay\n    A: Pay", "A: (S) --> A: Pay now\n    A: Pay now"));
    assert.strictEqual(renamed(mark(md, "A ="), "B", "markdown"), md.replace("A = One\n  A: (S) --> A: Pay\n    A: Pay --> A: ((E))", "B = One\n  B: (S) --> B: Pay\n    B: Pay --> B: ((E))"));
    // Outside the blocks there is nothing of this extension's to rename: null, not an error
    assert.strictEqual(swim.renameTarget(md, "markdown", 1, 3), null);
    assert.match(swim.renameTarget(md, "markdown", 4, 8).error, /Put the cursor on/);
    assert.match(renamed(mark(md, "Doc"), "x", "markdown"), /Put the cursor on/);
  });
});

describe("definition and references (DD-112)", () => {
  const TEXT = "C = Customer\nS = Sales\ngroup C, S = Front\nC: (Order) --> S: Ship\nS: Ship --> C: ((Done))\nmark S: Ship\n";
  const span = (line, column, endColumn) => ({ line, column, endLine: line, endColumn });

  it("finds what a rename changes, and where it is defined", () => {
    // A step: its name where first written, then each later mention
    assert.deepStrictEqual(swim.definitionAt(TEXT, "swimlane", 6, 9), span(4, 19, 23));
    assert.deepStrictEqual(swim.referencesAt(TEXT, "swimlane", 6, 9), [span(4, 19, 23), span(5, 4, 8), span(6, 9, 13)]);
    assert.deepStrictEqual(swim.referencesAt(TEXT, "swimlane", 4, 20, false), [span(5, 4, 8), span(6, 9, 13)]);
    // A lane: its definition, its group, the steps that name it, in the order of the text
    assert.deepStrictEqual(swim.definitionAt(TEXT, "swimlane", 3, 10), span(2, 1, 2));
    assert.deepStrictEqual(swim.referencesAt(TEXT, "swimlane", 5, 1), [span(2, 1, 2), span(3, 10, 11), span(4, 16, 17), span(5, 1, 2), span(6, 6, 7)]);
    assert.strictEqual(swim.definitionAt(TEXT, "swimlane", 4, 12), null);
    assert.strictEqual(swim.referencesAt(TEXT, "swimlane", 4, 12), null);
  });

  it("reads around an unfinished line, and finds nothing on it or outside the blocks", () => {
    const typing = TEXT.replace("mark S: Ship\n", "S: Ship --> \nmark S: Ship\n");
    assert.deepStrictEqual(swim.definitionAt(typing, "swimlane", 7, 9), span(4, 19, 23));
    // An arrow whose step is not written yet is cut off, and the line is read up to it (DD-128)
    assert.deepStrictEqual(swim.definitionAt(typing, "swimlane", 6, 4), span(4, 19, 23));
    assert.strictEqual(swim.definitionAt(typing.replace("S: Ship --> \n", "S: Ship --> Q: x\n"), "swimlane", 6, 4), null);
    assert.strictEqual(swim.definitionAt("Q: x", "swimlane", 1, 4), null);
    const md = "Text\n\n```swimlane\nC = Customer\nC: Pay --> C: Done\n```\n";
    assert.deepStrictEqual(swim.definitionAt(md, "markdown", 5, 12), span(4, 1, 2));
    assert.strictEqual(swim.referencesAt(md, "markdown", 1, 2), null);
  });
});

describe("a step across lanes in the editor's helpers (DD-124)", () => {
  const JOINT = [
    "S = Sales", "L = Legal", "F = Finance", "group S, L = Front",
    "S: (Ask) --> S ＋ F: [[Joint review]] --> L: Draft", "L: Draft --> {", "  F+S: Joint review", "  F: Book", "}",
    "note S+F: Joint review = F: both sign", "mark S＋F: Joint review", "link F + S: Joint review = https://example.com/F", "",
  ].join("\n");
  const inMarkdown = (text) => `# Doc\n\n  \`\`\`swimlane\n${text.replace(/^(?=.)/gm, "  ")}  \`\`\`\n`;
  /** The same diagram in a .swim file and in an indented block of a Markdown file */
  const FILES = [["swimlane", (text) => text], ["markdown", inMarkdown]];
  let applyEdits;
  before(async () => {
    ({ applyEdits } = await import("../dist/index.js"));
  });
  const placeOf = (text, find, offset = 0) => {
    const before = text.slice(0, text.indexOf(find) + offset).split("\n");
    return [before.length, before.at(-1).length + 1];
  };
  const renamed = (text, languageId, find, offset, name) => {
    const result = swim.renameEdits(text, languageId, ...placeOf(text, find, offset), name);
    return "error" in result ? result.error : applyEdits(text, result.edits);
  };

  it("renames a lane's alias in every list of lanes, from its definition or from inside the form", () => {
    const expected = JOINT.replace("F = Finance", "Fin = Finance").replace("S ＋ F:", "S ＋ Fin:").replace("F+S:", "Fin+S:").replace("F: Book", "Fin: Book")
      .replace("S+F:", "S+Fin:").replace("S＋F:", "S＋Fin:").replace("F + S:", "Fin + S:");
    for (const [languageId, file] of FILES) {
      for (const [find, offset] of [["F = ", 0], ["S ＋ F", 4], ["F+S", 1], ["S＋F", 2]]) assert.strictEqual(renamed(file(JOINT), languageId, find, offset, "Fin"), file(expected), `${languageId} ${find}`);
      // The home lane, which is in the step's identity
      const home = renamed(file(JOINT), languageId, "S＋F", 0, "Sa");
      assert.strictEqual(home, file(JOINT.replace("S = ", "Sa = ").replace("group S", "group Sa").replace("S: (Ask) --> S ＋", "Sa: (Ask) --> Sa ＋").replace("F+S:", "F+Sa:").replace("S+F:", "Sa+F:").replace("S＋F:", "Sa＋F:").replace("F + S:", "F + Sa:")), languageId);
    }
  });

  it("says what is at the cursor inside the form, where it is defined, and where it is written", () => {
    for (const [languageId, file] of FILES) {
      const text = file(JOINT);
      const [line, column] = placeOf(text, "S ＋ F", 4);
      assert.deepStrictEqual(swim.renameTarget(text, languageId, line, column), { kind: "lane", name: "F", line, column, endColumn: column + 1 });
      assert.match(swim.renameTarget(text, languageId, line, column - 2).error, /Put the cursor on/, "on the plus");
      const [definedAt, from] = placeOf(text, "F = ");
      assert.deepStrictEqual(swim.definitionAt(text, languageId, line, column), { line: definedAt, column: from, endLine: definedAt, endColumn: from + 1 });
      const wanted = [["F = ", 0], ["S ＋ F", 4], ["F+S", 0], ["F: Book", 0], ["S+F", 2], ["S＋F", 2], ["F + S", 0]].map(([find, offset]) => placeOf(text, find, offset));
      assert.deepStrictEqual(swim.referencesAt(text, languageId, line, column).map((r) => [r.line, r.column]), wanted);
    }
  });

  it("renames the step everywhere, and refuses with a reason that is true", () => {
    for (const [languageId, file] of FILES) {
      const text = file(JOINT);
      assert.strictEqual(renamed(text, languageId, "Joint review", 2, "Joint check"), text.replaceAll("Joint review", "Joint check"));
      assert.strictEqual(renamed(text, languageId, "S ＋ F", 4, "S"), "Lane alias 'S' is already used");
      // A name is one step's in each of the lanes, whichever of the two is renamed
      assert.strictEqual(renamed(text, languageId, "Joint review", 2, "Book"), "Lane F already has a step named 'Book'");
      assert.strictEqual(renamed(text, languageId, "Book", 1, "Joint review"), "Lane F already has a step named 'Joint review'");
      assert.strictEqual(renamed(text, languageId, "Draft", 1, "Joint review"), text.replaceAll("Draft", "Joint review"), "lane L is not one of its lanes");
    }
  });

  it("completes the lanes not yet in the list, then the steps with exactly these lanes", () => {
    const text = `${JOINT}L+S: Other\nS: Alone\n`;
    for (const [languageId, file] of FILES) {
      const offered = (typed) => {
        const whole = file(`${text}${typed}@@`);
        const [line, column] = placeOf(whole, "@@");
        return swim.completions(whole.replace("@@", languageId === "markdown" ? "\n" : ""), languageId, line, column).filter((c) => c.kind !== "keyword").map((c) => `${c.kind} ${JSON.stringify(c.insertText)} ${column - c.column}`);
      };
      assert.deepStrictEqual(offered("S+"), ['lane "L" 0', 'lane "F" 0'], languageId);
      assert.deepStrictEqual(offered("S ＋ F"), ['lane "L" 1', 'lane "F" 1']);
      assert.deepStrictEqual(offered("L: Draft --> S+F+"), ['lane "L" 0']);
      assert.deepStrictEqual(offered("note F+"), ['lane "S" 0', 'lane "L" 0']);
      assert.deepStrictEqual(offered("S+L+F+"), []);
      assert.deepStrictEqual(offered("S+F: "), ['step "Joint review" 0']);
      assert.deepStrictEqual(offered("F＋S:"), ['step " Joint review" 0']);
      assert.deepStrictEqual(offered("mark L+S: Ot"), ['step "Other" 2']);
      assert.deepStrictEqual(offered("L+F: "), []);
      // The lane written first is the one carried over, as the parser reads it
      assert.deepStrictEqual(offered("S+F: Joint review --> ").filter((c) => c.startsWith("step")), ['step "Ask" 0', 'step "Alone" 0']);
    }
  });

  it("lists the step in the outline of each of its lanes, and finds it by the id of the drawing", () => {
    assert.deepStrictEqual(swim.outline(JOINT).map((l) => [l.detail, l.steps.map((s) => s.name)]), [["S", ["Ask", "Joint review"]], ["L", ["Draft"]], ["F", ["Joint review", "Book"]]]);
    const [line, column] = placeOf(JOINT, "Joint review");
    assert.deepStrictEqual(swim.nodeLocation(JOINT, "S:Joint review"), { line, column, endColumn: column + 12 });
  });

  it("fixes a name written two ways, at the name in a block too", () => {
    for (const [languageId, file] of FILES) {
      const text = file("S = Sales\nF = Finance\nS: (Ask) --> S+F: Joint review --> F: ((Book))\nS: Ask --> F+S: Joint Review --> F: Book\n");
      const fixes = swim.quickFixes(text, languageId, swim.diagnosticsFor(text, languageId)).filter((f) => f.code === "similar-names");
      assert.deepStrictEqual(fixes.map((f) => applyEdits(text, f.edits)), [text.replace("Joint Review", "Joint review"), text.replace("Joint review", "Joint Review")], languageId);
    }
  });
});

describe("quickFixes (DD-070)", () => {
  let applyEdits;
  before(async () => {
    ({ applyEdits } = await import("../dist/index.js"));
  });

  it("gives the check's fixes for the problems asked about, as edits of the document", () => {
    const text = "A = One\nB = Unused\nA: (Start) --> A: Kit --> A: ((Done))\nA: (Start) --> A: Ｋit --> A: Kit\n";
    const problems = swim.diagnosticsFor(text, "swimlane");
    const fixes = swim.quickFixes(text, "swimlane", problems);
    assert.deepStrictEqual(
      fixes.map((f) => [f.code, f.line, f.column, f.preferred, f.title]),
      [
        ["empty-lane", 2, 1, false, "Remove lane B (Unused)"],
        ["similar-names", 4, 16, true, "Write 'Kit' everywhere (as on line 3)"],
        ["similar-names", 4, 16, false, "Write 'Ｋit' everywhere (as on line 4)"],
      ]
    );
    assert.strictEqual(applyEdits(text, fixes[1].edits), text.replace("Ｋit", "Kit"));
    // In Japanese, the problems and the titles of their fixes (DD-106)
    const japanese = swim.diagnosticsFor(text, "swimlane", "all", "ja");
    assert.deepStrictEqual(japanese.map(({ message: _m, ...d }) => d), problems.map(({ message: _m, ...d }) => d));
    assert.strictEqual(japanese[0].message, "レーン B（「Unused」）にステップがありません");
    assert.deepStrictEqual(
      swim.quickFixes(text, "swimlane", japanese, "ja").map((f) => f.title),
      ["レーン B（「Unused」）を削除する", "すべて「Kit」と書く（3 行目のとおり）", "すべて「Ｋit」と書く（4 行目のとおり）"]
    );
    // Only for the problems named
    assert.deepStrictEqual(swim.quickFixes(text, "swimlane", [problems[0]]).map((f) => f.code), ["empty-lane"]);
    assert.deepStrictEqual(swim.quickFixes(text, "swimlane", [{ ...problems[0], line: 3 }]), []);
    assert.deepStrictEqual(swim.quickFixes("A = One\nQ: x", "swimlane", swim.diagnosticsFor("A = One\nQ: x", "swimlane")), []);
  });

  it("places the edits in an indented block of a Markdown file", () => {
    const md = "# Doc\n\n- item\n\n  ```swimlane\n  A = 受付\n  B = 倉庫\n  X = 空\n  A: (開始) --> A: <在庫?> -->|はい| B: 出荷 --> B: ((完了))\n  ```\n\n```swimlane\nA = One\nA: Begin --> A: ((End))\n```\n";
    const problems = swim.diagnosticsFor(md, "markdown");
    const fixes = swim.quickFixes(md, "markdown", problems);
    assert.deepStrictEqual(fixes.map((f) => [f.code, f.line, f.column]), [["empty-lane", 8, 3], ["looks-like-label", 9, 27], ["no-way-in", 14, 1]]);
    assert.strictEqual(applyEdits(md, fixes[0].edits), md.replace("  X = 空\n", ""));
    assert.strictEqual(applyEdits(md, fixes[1].edits), md.replace("-->|はい| B", "--はい--> B"));
    assert.strictEqual(applyEdits(md, fixes[2].edits), md.replace("A: Begin", "A: (Begin)"));
  });
});

describe("files to save (DD-070)", () => {
  it("names the file after the document", () => {
    assert.strictEqual(swim.exportName("/w/flows/order.swim", "svg"), "order.svg");
    assert.strictEqual(swim.exportName("C:\\w\\order.v2.swim", "png"), "order.v2.png");
    assert.strictEqual(swim.exportName("Untitled-1", "svg"), "Untitled-1.svg");
    assert.strictEqual(swim.exportName("", "svg"), "diagram.svg");
  });

  it("makes the SVG that the command line writes", async () => {
    const { render } = await import("../dist/index.js");
    const file = swim.exportFile(SWIM, "svg", { title: "order", theme: "auto", interactive: true, lineAnchors: true, defaultMode: "screen", locale: "ja" });
    assert.strictEqual(file.svg, render(SWIM, { title: "order", theme: "auto", defaultMode: "screen", locale: "ja" }));
    assert.match(file.svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(file.svg, /suiren-theme-auto/);
    assert.doesNotMatch(file.svg, /tabindex|suiren-line-anchor/);
    assert.deepStrictEqual(swim.exportFile("A = One\nQ: x", "svg"), { error: { message: "Undefined lane alias 'Q' in node 'Q: x'", line: 2, column: 1 } });
    assert.match(swim.exportFile("A = One\nQ: x", "svg", { locale: "ja" }).error.message, /^ステップ「Q: x」のレーンの別名「Q」は定義されていません$/);
    assert.throws(() => swim.exportFile(SWIM, "svg", { mode: "poster" }), RangeError);
  });

  it("gives a PNG one look and a size that a canvas takes", () => {
    const light = swim.exportFile(SWIM, "png", { theme: "auto" });
    assert.match(light.svg, /suiren-theme-light/);
    assert.deepStrictEqual([light.scale, light.background], [2, "#ffffff"]);
    assert.ok(light.width > 100 && light.height > 100);
    // The size of the whole file: with a title's band above the lanes (DD-081), phases left of them, and a legend below
    const size = (svg) => /width="([\d.]+)" height="([\d.]+)"/.exec(svg).slice(1).map(Number);
    assert.deepStrictEqual([light.width, light.height], size(light.svg));
    const titled = swim.exportFile(`title Orders\nphase One\n${SWIM}legend --> = Flow\n`.replace("title Orders\nphase One\nswimlane\n", "swimlane\ntitle Orders\nphase One\n"), "png");
    assert.deepStrictEqual([titled.width, titled.height], size(titled.svg));
    assert.ok(titled.height > light.height + 49 && titled.width > light.width, `${titled.width} x ${titled.height}`);
    const dark = swim.exportFile(SWIM, "png", { theme: "dark", pngScale: 3 });
    assert.match(dark.svg, /suiren-theme-dark/);
    assert.deepStrictEqual([dark.scale, dark.background], [3, "#0d1117"]);
    // A large diagram is drawn at less than the density asked for
    const big = `A = One\n${Array.from({ length: 400 }, (_, i) => `A: Step ${i} --> A: Step ${i + 1}`).join("\n")}`;
    const tall = swim.exportFile(big, "png", { pngScale: 4 });
    assert.ok(tall.height * 4 > 16384 && tall.scale < 4, `${tall.height} px at ${tall.scale}`);
    assert.ok(tall.height * tall.scale <= 16384 && tall.width * tall.scale * tall.height * tall.scale <= 8192 * 8192);
  });

  it("reads the bytes of a PNG from a canvas, and nothing else", () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    const bytes = swim.pngBytes(png);
    assert.ok(bytes instanceof Uint8Array);
    assert.deepStrictEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.strictEqual(bytes.length, 70);
    for (const other of ["data:,", "data:image/png;base64,AAAA", "data:image/jpeg;base64,iVBORw0KGgo=", "", null, 5]) assert.strictEqual(swim.pngBytes(other), null, String(other));
  });
});

describe("draw and the render queue (DD-070)", () => {
  it("draws a preview with its steps, or a file, and reports what goes wrong as an error", () => {
    const preview = swim.draw({ text: SWIM, options: { theme: "dark" } });
    assert.match(preview.rendered.html, /^<div class="suiren-scroll"/);
    assert.strictEqual(preview.steps.anchors.length, 1);
    assert.deepStrictEqual(swim.draw({ text: "A = One\nQ: x", options: {} }), { rendered: { error: { message: "Undefined lane alias 'Q' in node 'Q: x'", line: 2, column: 1 } }, steps: null });
    assert.match(swim.draw({ kind: "svg", text: SWIM, options: {} }).svg, /^<svg /);
    assert.strictEqual(swim.draw({ kind: "png", text: SWIM, options: {} }).scale, 2);
    // An option nobody can set from the settings: the preview says so instead of staying as it is
    assert.deepStrictEqual(swim.draw({ text: SWIM, options: { mode: "poster" } }).rendered.error.line, 1);
    assert.match(swim.draw({ text: SWIM, options: { mode: "poster" } }).rendered.error.message, /^Suiren could not draw this: /);
    assert.match(swim.draw({ kind: "svg", text: SWIM, options: { mode: "poster" } }).error.message, /^Suiren could not draw this: /);
  });

  /** A worker that answers when the test says so */
  function fakeWorkers() {
    const workers = [];
    const start = () => {
      const listeners = {};
      const worker = {
        posted: [],
        terminated: false,
        postMessage: (message) => void worker.posted.push(message),
        terminate: () => void (worker.terminated = true),
        on: (event, listener) => void (listeners[event] = listener),
        /** Answers the job posted at `index` */
        answer: (index, result) => listeners.message({ id: worker.posted[index].id, result }),
        fail: () => listeners.error(new Error("lost")),
        exit: () => listeners.exit(1),
      };
      workers.push(worker);
      return worker;
    };
    return { workers, start };
  }
  const tick = () => new Promise((resolve) => setImmediate(resolve));

  it("draws one job at a time on a worker and hands each result to its request", () => {
    const { workers, start } = fakeWorkers();
    const queue = swim.createRenderQueue({ start, draw: () => assert.fail("drawn here") });
    const done = [];
    queue.request("a", "A1", (r) => done.push(["a", r]));
    queue.request("b", "B1", (r) => done.push(["b", r]));
    assert.strictEqual(workers.length, 1);
    assert.deepStrictEqual(workers[0].posted.map((m) => m.job), ["A1"]);
    workers[0].answer(0, "drawn A1");
    assert.deepStrictEqual(done, [["a", "drawn A1"]]);
    assert.deepStrictEqual(workers[0].posted.map((m) => m.job), ["A1", "B1"]);
    workers[0].answer(1, "drawn B1");
    assert.deepStrictEqual(done, [["a", "drawn A1"], ["b", "drawn B1"]]);
    // An answer that nobody waits for changes nothing
    workers[0].answer(1, "again");
    assert.strictEqual(done.length, 2);
    assert.ok(queue.threaded);
  });

  it("lets the latest request of a key win: a waiting one is replaced, a running one is stopped", () => {
    const { workers, start } = fakeWorkers();
    const queue = swim.createRenderQueue({ start, draw: () => assert.fail("drawn here") });
    const done = [];
    queue.request("a", "A1", (r) => done.push(r));
    queue.request("b", "B1", (r) => done.push(r));
    queue.request("b", "B2", (r) => done.push(r));
    // The text that is being drawn is out of date: its worker is stopped, and a new one draws
    queue.request("a", "A2", (r) => done.push(r));
    assert.ok(workers[0].terminated);
    assert.strictEqual(workers.length, 2);
    // B waited first, and keeps its turn
    assert.deepStrictEqual(workers[1].posted.map((m) => m.job), ["B2"]);
    workers[0].answer(0, "late A1");
    workers[0].exit();
    assert.deepStrictEqual(done, []);
    workers[1].answer(0, "drawn B2");
    workers[1].answer(1, "drawn A2");
    assert.deepStrictEqual(done, ["drawn B2", "drawn A2"]);
    assert.ok(!workers[1].terminated && queue.threaded);
  });

  it("forgets a cancelled request, and everything when disposed", () => {
    const { workers, start } = fakeWorkers();
    const queue = swim.createRenderQueue({ start, draw: () => assert.fail("drawn here") });
    const done = [];
    queue.request("a", "A1", (r) => done.push(r));
    queue.request("b", "B1", (r) => done.push(r));
    queue.cancel("b");
    // Nobody waits for what is being drawn: it is stopped with its worker (DD-164)
    queue.cancel("a");
    assert.ok(workers[0].terminated);
    workers[0].answer(0, "drawn A1");
    assert.deepStrictEqual(done, []);
    assert.strictEqual(workers[0].posted.length, 1);
    queue.request("c", "C1", (r) => done.push(r));
    assert.deepStrictEqual(workers[1].posted.map((m) => m.job), ["C1"]);
    queue.dispose();
    assert.ok(workers[1].terminated);
    workers[1].answer(0, "drawn C1");
    queue.request("d", "D1", (r) => done.push(r));
    assert.deepStrictEqual(done, []);
    assert.strictEqual(workers.length, 2);
  });

  it("draws here when the worker fails, what it was drawing first", async () => {
    for (const how of ["fail", "exit"]) {
      const { workers, start } = fakeWorkers();
      const reasons = [];
      const queue = swim.createRenderQueue({ start, draw: (job) => `here ${job}`, failed: (reason) => reasons.push(reason) });
      const done = [];
      queue.request("a", "A1", (r) => done.push(r));
      queue.request("b", "B1", (r) => done.push(r));
      workers[0][how]();
      assert.deepStrictEqual(done, [], "never inside the call");
      await tick();
      assert.deepStrictEqual(done, ["here A1", "here B1"], how);
      assert.ok(workers[0].terminated && !queue.threaded);
      queue.request("a", "A2", (r) => done.push(r));
      queue.request("a", "A3", (r) => done.push(r));
      await tick();
      assert.deepStrictEqual(done, ["here A1", "here B1", "here A3"], "the latest wins here too");
      assert.strictEqual(workers.length, 1, "no second try");
      // Told once, with the reason
      assert.deepStrictEqual(reasons, [how === "fail" ? "it failed: lost" : "it ended (code 1)"]);
    }
  });

  it("draws here when no worker can start", async () => {
    const reasons = [];
    const queue = swim.createRenderQueue({
      start: () => {
        throw new Error("no threads");
      },
      draw: (job) => `here ${job}`,
      failed: (reason) => reasons.push(reason),
    });
    const done = [];
    queue.request("a", "A1", (r) => done.push(r));
    assert.deepStrictEqual(done, []);
    await tick();
    assert.deepStrictEqual(done, ["here A1"]);
    assert.ok(!queue.threaded);
    assert.deepStrictEqual(reasons, ["it did not start: no threads"]);
  });
});

describe("the changes since the last commit (DD-100)", () => {
  const OLD = "swimlane\nA = Clerk\nB = Boss\nA: (Ask) --> B: <OK?> --yes--> A: ((Done))\nB: <OK?> --no--> A: ((Stopped))\n";
  const NEW = OLD.replace("Ask", "Ask again");

  it("gives the drawing and the words of `suiren diff`, or the error with its version", () => {
    const changes = swim.changesOf(OLD, NEW, { oldName: "HEAD", newName: "x.swim", theme: "dark", interactive: true, lineAnchors: true });
    assert.match(changes.text, /^4 changes: 1 step added, 1 step removed, 1 arrow added, 1 arrow removed\.\nHEAD:4:1: removed step A: Ask\nx\.swim:4:1: added step A: Ask again\n/);
    assert.match(changes.svg, /^<svg [^>]*suiren-theme-dark/);
    assert.deepStrictEqual([changes.background, swim.changesOf(OLD, NEW).background], ["#0d1117", "#ffffff"]);
    assert.ok(!/<script|data-line/.test(changes.svg), "no script and no line anchors");
    assert.deepStrictEqual(swim.changesOf("A = One\nQ: x", NEW), { error: { message: "Undefined lane alias 'Q' in node 'Q: x'", line: 2, column: 1, version: "old" } });
    // In the language of the editor (DD-106)
    assert.deepStrictEqual(swim.changesOf("A = One\nQ: x", NEW, { locale: "ja" }).error.message, "ステップ「Q: x」のレーンの別名「Q」は定義されていません");
    assert.strictEqual(swim.changesOf(OLD, "A = One\nQ: x").error.version, "new");
    assert.deepStrictEqual(swim.draw({ kind: "diff", old: OLD, text: NEW, options: {} }), swim.changesOf(OLD, NEW));
    assert.match(swim.draw({ kind: "diff", old: OLD, text: NEW, options: { mode: "poster" } }).error.message, /^Suiren could not draw this: /);
  });

  it("makes a page without scripts, the words escaped above the drawing", () => {
    const html = swim.changesPage({ svg: "<svg></svg>", text: "new:1:1: added step A: <x> & y", background: "#0d1117", lang: "ja" });
    assert.match(html, /#diagram \{ overflow: auto; padding: 8px; background: #0d1117; \}/);
    assert.match(html, /<html lang="ja">/);
    assert.match(html, /content="default-src 'none'; style-src 'unsafe-inline';"/);
    assert.match(html, /<pre id="changes">new:1:1: added step A: &lt;x&gt; &amp; y<\/pre>\n<div id="diagram"><svg><\/svg><\/div>/);
    assert.ok(!/<script/.test(html));
  });
});

describe("diagnosticsFor: blocks in quotes and list items (DD-107)", () => {
  it("places the problems of a block in a quote at the document's columns, and tells a line that only looks like a block", () => {
    const text = "> Note:\n>\n> ```swimlane\n> A = L\n> A: X -> A: Y\n> ```\n\nText\n    ```swimlane\n";
    assert.deepStrictEqual(swim.diagnosticsFor(text, "markdown", "warnings").map((d) => [d.severity, d.code, d.line, d.column]), [
      ["warning", "looks-like-arrow", 5, 3],
      ["error", "ParseError", 9, 5],
    ]);
    const [fix] = swim.quickFixes(text, "markdown", [{ line: 5, column: 3, code: "looks-like-arrow" }]);
    assert.deepStrictEqual(fix.edits, [{ line: 5, column: 8, endLine: 5, endColumn: 10, text: "-->" }]);
  });
});

describe("a text with ids in the editor's helpers (DD-130)", () => {
  const IDS = "ids 5\nC = Customer\nS = Sales\nL = Legal\nC@1: (Order) --> S@2: <Ok?>\n@2 --yes--> S@3: Ship --> @1\nS+L@5: [[Meet]] --> @3 # @2\nnote @3 = Fast\n";
  const at = (fn, marked, ...rest) => {
    const { text, line, column } = cursor(marked);
    return fn(text, "swimlane", line, column, ...rest);
  };
  /** The text with a cursor before the nth place of something written in it */
  const put = (needle, nth = 0, shift = 0) => {
    let i = -1;
    for (let k = 0; k <= nth; k++) i = IDS.indexOf(needle, i + 1);
    assert.ok(i >= 0, needle);
    return `${IDS.slice(0, i + shift)}|${IDS.slice(i + shift)}`;
  };
  const span = (s) => s && [s.line, s.column, s.endColumn];

  it("keeps the preview in step on lines that have only ids, and leads a click to the name", () => {
    const steps = swim.previewSteps(IDS);
    assert.deepStrictEqual(steps.lines[5], [{ id: "S:Ok?", column: 0 }, { id: "S:Ship", column: 12 }, { id: "C:Order", column: 26 }]);
    assert.deepStrictEqual(steps.lines[7], [{ id: "S:Ship", column: 5 }]);
    assert.deepStrictEqual(steps.anchors.map((a) => [a.line, a.id]), [[4, "C:Order"], [5, "S:Ok?"], [6, "S:Meet"], [7, "S:Ship"]]);
    // The id stands before the place that has the name
    const early = "ids\nA = One\nA@1: a --> @2\n@2 --> A@2: b\n";
    assert.deepStrictEqual(swim.previewSteps(early).lines[2], [{ id: "A:a", column: 0 }, { id: "A:b", column: 11 }]);
    assert.deepStrictEqual(span({ ...swim.nodeLocation(early, "A:b") }), [4, 13, 14]);
  });

  it("tells what an id stands for: name, lanes, and the shape of a step that is not plain", () => {
    const hover = (marked, locale) => at(swim.hoverAt, marked, locale);
    assert.deepStrictEqual(hover(put("@2", 1, 1)), { name: "Ok?", detail: "lane S (Sales), decision", line: 6, column: 1, endLine: 6, endColumn: 3 });
    assert.strictEqual(hover(put("@3", 1)).detail, "lane S (Sales)");
    assert.strictEqual(hover(put("@3", 2, 2)).name, "Ship", "on a note's line, right behind the id");
    assert.deepStrictEqual([hover(put("@5", 0, 1)).name, hover(put("@5", 0, 1)).detail], ["Meet", "lane S (Sales) + L (Legal), subprocess"]);
    assert.deepStrictEqual(span(hover(put("@5", 0, 1))), [7, 4, 6], "the id before a name too");
    assert.strictEqual(hover(put("@2", 1, 1), "ja").detail, "レーン S (Sales)、分岐");
    assert.strictEqual(hover(put("@2", 2, 1)), null, "a comment");
    assert.strictEqual(hover(put("Ship")), null, "a name says itself what it is");
    assert.strictEqual(at(swim.hoverAt, "A = One\nA: a --> S@|5: b"), null, "a name in a text without ids");
    // While another line is unfinished, and in a block of a Markdown file
    assert.strictEqual(hover(`${put("@2", 1, 1)}S: `).name, "Ok?");
    const md = `> \`\`\`swimlane\n${IDS.trimEnd().split("\n").map((l) => `> ${l}`).join("\n")}\n> \`\`\`\n`;
    assert.deepStrictEqual(span(swim.hoverAt(md, "markdown", 7, 4)), [7, 3, 5]);
    assert.strictEqual(swim.hoverAt("# @5\n", "markdown", 1, 4), null);
  });

  it("goes from an id to the name, and finds the ids from the name", () => {
    assert.deepStrictEqual(span(at(swim.definitionAt, put("@2", 1, 1))), [5, 24, 27]);
    assert.deepStrictEqual(span(at(swim.definitionAt, put("@3", 0, 1))), [6, 18, 22], "from the id beside the name");
    const ship = [[6, 18, 22], [7, 21, 23], [8, 6, 8]];
    assert.deepStrictEqual(at(swim.referencesAt, put("Ship")).map(span), ship);
    assert.deepStrictEqual(at(swim.referencesAt, put("@3", 1)).map(span), ship);
    assert.deepStrictEqual(at(swim.referencesAt, put("@3", 1), false).map(span), ship.slice(1));
    // The name may come after the id
    assert.deepStrictEqual(span(at(swim.definitionAt, "ids\nA = One\nA@1: a --> @|2\n@2 --> A@2: b\n")), [4, 13, 14]);
    assert.deepStrictEqual(span(at(swim.definitionAt, put("S@2"))), [3, 1, 2], "the lane before an id");
  });

  it("renames by the name alone: the ids stay, and nothing is renamed from one", () => {
    const { text, line, column } = cursor(put("Ship"));
    const { edits } = swim.renameEdits(text, "swimlane", line, column, "Send");
    assert.deepStrictEqual(edits.map(span), [[6, 18, 22]]);
    const lane = cursor(put("S@2"));
    assert.strictEqual(swim.renameEdits(lane.text, "swimlane", lane.line, lane.column, "Sa").edits.length, 4);
    assert.ok("error" in at(swim.renameTarget, put("@3", 1, 1)));
  });

  const offered = (marked) => at(swim.completions, marked).map((i) => [i.label, i.insertText]);
  const ALL = [["@1 Order", "@1"], ["@2 Ok?", "@2"], ["@3 Ship", "@3"], ["@5 Meet", "@5"]];

  it("offers the ids with their names after '@'", () => {
    const [first, second] = at(swim.completions, `${IDS}@1 --> @|`);
    assert.deepStrictEqual([first.kind, first.column, first.detail, first.filterText, first.more], ["step", 8, "lane C (Customer), start", "@1 Order", false]);
    assert.ok(first.sortText < second.sortText);
    for (const start of ["@|", "@1 --> @|", "@1 --> @2|", "@1 --> @or|", "S: x --> @|", "note @|", "mark @|", "link @|", "@1 -->\n  @|", "@1 --> {\n  @|"]) assert.deepStrictEqual(offered(IDS + start), ALL, start);
    assert.deepStrictEqual(at(swim.completions, `${IDS}@1 --> ＠|`)[0].filterText, "＠1 Order", "typed in full width, it is still found");
    assert.deepStrictEqual(offered(`${IDS}S@|`), [], "after a lane an id needs a name");
    assert.deepStrictEqual(offered(`${IDS}# @|`), []);
    assert.deepStrictEqual(offered("A = One\nA: a --> @|").filter(([label]) => label.startsWith("@")), [], "a text without ids");
  });

  it("knows the ids whose names are on the line being typed, whatever leans on them", () => {
    assert.deepStrictEqual(offered("ids\nS = Sales\nS@1: One --yes--> S@2: Two --> @|"), [["@1 One", "@1"], ["@2 Two", "@2"]]);
    // More lines use the step than the lines that are given up one by one
    const uses = Array.from({ length: 20 }, (_, i) => `@1 --> S@${i + 2}: Step ${i + 2}`).join("\n");
    assert.strictEqual(offered(`ids\nS = Sales\nS@1: One --> @|\n${uses}\n`).length, 21);
    assert.strictEqual(swim.outline(`ids\nS = Sales\nS@1: One --> Q: x\n${uses}\n`)[0].steps.length, 21);
    // A chain, where each line has the name of the step that the next one begins with
    const chain = Array.from({ length: 20 }, (_, i) => `@${i + 1} --> S@${i + 2}: Step ${i + 2}`).join("\n");
    const [lane] = swim.outline(`ids\nS = Sales\n  S@1: One ->\n${chain}\n`);
    assert.deepStrictEqual([lane.steps.length, lane.steps[0].name, lane.steps[0].line], [21, "One ->", 3]);
    const broken = swim.outline(`ids\nS = Sales\n  S@1: One --> Q: x --> S@2: Two\n@1 --> @2\n`)[0].steps;
    assert.deepStrictEqual(broken.map((s) => [s.name, s.line, s.nameColumn]), [["One", 3, 8], ["Two", 3, 30]]);
  });

  it("carries the lane of an id over, and offers behind an id what may have it", () => {
    const names = (marked) => offered(marked).map(([, insert]) => insert);
    assert.deepStrictEqual(names(`${IDS}@1 --> |`), ["C: ", "S: ", "L: ", "Order"]);
    assert.deepStrictEqual(names(`${IDS}S@3: Ship --> |`), ["C: ", "S: ", "L: ", "Ok?", "Ship"]);
    assert.deepStrictEqual(names(`${IDS}C: x --> @3 -->\n  |`), ["C: ", "S: ", "L: ", "Ok?", "Ship"]);
    // The step with this id, or one that has none yet
    const more = `${IDS}S: Bill --> S: Pack\n`;
    assert.deepStrictEqual(names(`${more}S@3:|`), [" Ship", " Bill", " Pack"]);
    assert.deepStrictEqual(names(`${more}S@8: B|`), ["Bill", "Pack"]);
    assert.deepStrictEqual(names(`${more}S: Bill --> @8: |`), ["Bill", "Pack"]);
    assert.deepStrictEqual(names("ids\nS = Sales\nS@1: On|\n@1 --> S@2: Two"), [], "the name being typed is not offered");
    assert.deepStrictEqual(offered("ids |\nS = Sales"), []);
  });
});
