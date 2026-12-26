/**
 * The Japanese edition for readers follows the English documents and the tool:
 * README.ja.md has the headings, commands, and links of README.md, and the
 * examples, commands, and claims of docs/ja/GETTING-STARTED.md hold in the code.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkDiagram, findSwimlaneBlocks, parse, render } from "../dist/index.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file) => readFileSync(join(root, file), "utf8");
const english = read("README.md");
const japanese = read("README.ja.md");
const start = "docs/ja/GETTING-STARTED.md";
const startPage = read(start);

/** The fenced blocks of a document: the words after the fence, and the text */
const fences = (markdown) => [...markdown.matchAll(/^(`{3,})(.*)\n([^]*?)^\1$/gm)].map(([, , info, text]) => ({ info, text }));
/** A document without its fenced blocks */
const prose = (markdown) => markdown.replace(/^(`{3,}).*\n[^]*?^\1$/gm, "");
/** The commands and code in a line of text that are the same in every language */
const commands = (markdown) => [...prose(markdown).matchAll(/`((?:npx|npm|suiren) [^`]+)`/g)].map((m) => m[1]);
/** What a document links to: Markdown links, addresses in angle brackets, HTML links and pictures */
const targets = (markdown) => [
  ...[...prose(markdown).matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]),
  ...[...prose(markdown).matchAll(/<(https?:[^>\s]+)>/g)].map((m) => m[1]),
  ...[...prose(markdown).matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]),
];
/** The pictures drawn from the blocks of a document stand in it and exist */
function picturesExist(file, markdown, count) {
  const blocks = findSwimlaneBlocks(markdown);
  assert.strictEqual(blocks.length, count);
  for (const { name } of blocks) {
    const picture = targets(markdown).find((target) => target.endsWith(`/${name}.svg`));
    assert.ok(picture && existsSync(join(root, dirname(file), picture)), `the picture of ${name}`);
  }
}
/** Links to an English document say so; a link to the Japanese edition or the English README itself does not */
function englishIsMarked(markdown) {
  const links = [...prose(markdown).matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]+\.(?:md|txt)(?:#[^)\s]*)?)\)( \(英語\))?/g)];
  assert.ok(links.length >= 3);
  for (const [text, target, mark] of links) {
    const own = /(^|\/)(README\.ja\.md|ja\/[\w-]+\.md)$/.test(target) || target === "README.md";
    assert.strictEqual(mark !== undefined, !own, text);
  }
}

describe("README.ja.md follows README.md", () => {
  it("has the same headings, by level and order", () => {
    const levels = (markdown) => [...prose(markdown).matchAll(/^(#{1,6}) /gm)].map((m) => m[1].length);
    assert.ok(levels(english).length >= 5);
    assert.deepStrictEqual(levels(japanese), levels(english));
  });

  it("has every block of commands or code as it is, in the same order, and one diagram of its own", () => {
    const code = (markdown) => fences(markdown).filter((f) => !f.info.startsWith("swimlane"));
    assert.ok(code(english).length >= 4);
    assert.deepStrictEqual(code(japanese), code(english));
    assert.strictEqual(findSwimlaneBlocks(english).length, 1);
    picturesExist("README.ja.md", japanese, 1);
  });

  it("names every command of the English text", () => {
    assert.ok(commands(english).length >= 4);
    for (const command of commands(english)) assert.ok(commands(japanese).includes(command), command);
  });

  it("links to everything the English one links to, and marks what is in English", () => {
    const own = /^README\.ja\.md$|^docs\/diagrams\/readme-/;
    const wanted = targets(english).filter((target) => !own.test(target));
    assert.ok(wanted.length >= 15);
    for (const target of wanted) assert.ok(targets(japanese).includes(target), `README.ja.md lacks a link to ${target}`);
    englishIsMarked(japanese);
  });

  it("has a table of the notation with as many rows, and only notation that parses", () => {
    const rows = (markdown, heading) => markdown.split(`\n## ${heading}\n`)[1].split("\n## ")[0].split("\n").filter((line) => line.startsWith("| ")).length;
    assert.strictEqual(rows(japanese, "書き方の早見表"), rows(english, "The language at a glance"));
    formsParse(japanese, "C = お客様\nR = 受付\nM = 整備士\n");
  });

  it("lists below the table, in both, the notation that the table leaves out", () => {
    const heads = [...read("docs/DSL.md").matchAll(/^## (.*)$/gm)].map((m) => m[1]);
    // The section of the specification, if it has one of its own, and the words in both texts
    const others = [
      ["Phases", "phases", "フェーズ"], ["Groups of Lanes", "groups of lanes", "レーンのグループ"],
      ["Steps Across Lanes", "steps across lanes", "複数のレーンにまたがるステップ"], ["Ids of Steps", "ids of steps", "ステップの ID"],
      ["Lists", "lists", "一覧"], ["Long Statements", "statements over several lines", "複数行にわたる文"],
      ["Links Between Diagrams", "links between diagrams", "図どうしのリンク"], [undefined, "timers", "タイマー"],
      [undefined, "messages", "メッセージ"], [undefined, "legends", "凡例"], [undefined, "horizontal lanes", "横向きのレーン"],
    ];
    /** The sentence between the table and the link to the specification */
    const sentence = (markdown, heading) => markdown.split(`\n## ${heading}\n`)[1].split(/^\| .*\n(?!\|)/m)[1].split("[docs/DSL.md]")[0].replace(/\s+/g, " ");
    const texts = [sentence(english, "The language at a glance"), sentence(japanese, "書き方の早見表")];
    for (const [section, ...words] of others) {
      if (section) assert.ok(heads.includes(section), section);
      words.forEach((word, k) => assert.ok(texts[k].includes(word), `${word}: ${texts[k]}`));
    }
    for (const word of ["note", "step numbers", "emphasis", "title"]) assert.ok(!texts[0].includes(word), word);
    for (const word of ["注記", "強調", "タイトル"]) assert.ok(!texts[1].includes(word), word);
  });

  it("says in both how a handoff shows, which may be an arrow that bends", () => {
    assert.match(english.replace(/\s+/g, " "), /a handoff is an arrow that crosses the line between two lanes/);
    assert.match(japanese, /受け渡しは、レーンをまたぐ矢印/);
  });

  it("says in both which pictures follow the reader's theme", () => {
    assert.match(english.replace(/\s+/g, " "), /made by the command follows the reader's; `render\(\)` draws light unless asked/);
    assert.match(japanese, /コマンドで作った図は、読む人のテーマに合わせて切り替わります。`render\(\)` は、指定しなければライトテーマ/);
    const source = "A = Shop\nA: Pack\n";
    const command = execFileSync(process.execPath, [join(root, "dist/cli.js"), "-", "-o", "-"], { encoding: "utf8", input: source });
    assert.match(command, /prefers-color-scheme: dark/);
    assert.doesNotMatch(render(source), /prefers-color-scheme: dark/);
    assert.strictEqual(render(source), render(source, { theme: "light" }));
  });

  it("is found from the English one, and leads back in its first lines", () => {
    const top = (markdown) => markdown.split("\n").slice(0, 8).join("\n");
    assert.ok(top(english).includes("](README.ja.md)"));
    assert.ok(top(japanese).includes("](README.md)"));
  });
});

/** Every form of the notation in the table of a document is read as such: alone, or as an arrow between two steps */
function formsParse(markdown, lanes) {
  const [first, second] = lanes.split("\n").map((line) => line.split(" ")[0]);
  const table = markdown.split("\n## 書き方の早見表\n")[1].split("\n## ")[0];
  const forms = table.split("\n").filter((line) => /^\| .*`/.test(line)).flatMap((line) => [...line.split("|")[2].matchAll(/`([^`]+)`/g)].map((m) => m[1]));
  assert.ok(forms.length >= 20, `${forms.length} forms`);
  for (const form of forms) {
    const arrow = /^[-.=<]\S*$/.test(form);
    // An id needs the line `ids`, and a place that gives it its name
    if (/^(\w+)?@/.test(form)) {
      const { nodes, edges } = parse(`${lanes}ids\n${first}@5: 検品する --> ${second}: 二\n${form} --> ${second}: 三`);
      assert.deepStrictEqual([nodes.length, edges.length], [3, 2], form);
      continue;
    }
    // The end of a chain, whose beginning stands in the form before it
    const source = form.startsWith("swimlane") ? `${form}\n${lanes}${first}: 一` : arrow ? `${lanes}${first}: 一 ${form} ${second}: 二` : form.startsWith("--> ") ? `${lanes}${first}: 一 ${form}` : /^\w+ = /.test(form) ? form : `${lanes}${form}`;
    const { nodes, edges, lanes: parsed } = parse(source);
    if (arrow) assert.strictEqual(edges.length, 1, form);
    // A marker that is not read as one stays in the name
    for (const { label } of nodes) assert.doesNotMatch(label, /^[<([=@>/]|[>)\]=@/]$/, form);
    assert.ok(parsed.length > 0, form);
  }
}

describe(start, () => {
  /** The diagrams of the page: those with a picture, those that are text only, and the one shown in Markdown */
  const diagrams = [
    ...findSwimlaneBlocks(startPage).map((block) => block.source),
    ...fences(startPage).filter((f) => f.info === "text").map((f) => f.text),
    ...fences(startPage).filter((f) => f.info === "md").flatMap((f) => findSwimlaneBlocks(f.text).map((block) => block.source)),
  ];

  it("has examples that draw and in which the check finds nothing", () => {
    assert.ok(diagrams.length >= 7, `${diagrams.length} diagrams`);
    for (const source of diagrams) {
      assert.match(render(source), /^<svg/);
      assert.deepStrictEqual(checkDiagram(source), [], source);
    }
    // No block of a kind that this test does not read
    assert.deepStrictEqual([...new Set(fences(startPage).map((f) => f.info.split(" ")[0]))].sort(), ["md", "sh", "swimlane", "text"]);
    picturesExist(start, startPage, 2);
  });

  it("shows each part of the notation in an example", () => {
    const parsed = diagrams.map((source) => parse(source));
    const types = new Set(parsed.flatMap((d) => d.nodes.map((n) => n.type)));
    for (const type of ["start", "end", "decision"]) assert.ok(types.has(type), type);
    assert.ok(parsed.some((d) => d.nodes.some((n) => n.lanes?.length === 2)), "a step across lanes");
    for (const word of ["group", "phase", "title", "#"]) assert.ok(diagrams.some((source) => new RegExp(`^${word} `, "m").test(source)), word);
    formsParse(startPage, "A = 店舗\nB = 倉庫\n");
  });

  it("shows a statement over several lines, and ids that change nothing in the drawing", () => {
    const long = diagrams.find((source) => /-->\n/.test(source));
    assert.strictEqual(long.match(/-->\n/g).length, 2);
    assert.strictEqual(render(long), render(long.replace(/-->\n\s+/g, "--> ")));
    const ids = diagrams.find((source) => /^ids$/m.test(source));
    const suiren = (input, ...args) => execFileSync(process.execPath, [join(root, "dist/cli.js"), "ids", ...args, "-"], { encoding: "utf8", input, stdio: "pipe" });
    const names = suiren(ids, "--remove");
    assert.doesNotMatch(names, /@|^ids/m);
    assert.strictEqual(render(names), render(ids));
    // The commands lead from names to ids alone after the first place, and back
    assert.match(suiren(names, "--short"), /^ids \d+$[^]*^@\d+ --/m);
    assert.strictEqual(suiren(suiren(names, "--short"), "--remove"), names);
    // A name changes in one place
    const renamed = ids.replace("出荷する", "発送する");
    assert.ok(!renamed.includes("出荷する"));
    assert.strictEqual(render(renamed), render(names.replaceAll("出荷する", "発送する")));
  });

  it("names only commands and options that the tool has", () => {
    const help = execFileSync(process.execPath, [join(root, "dist/cli.js"), "--help"], { encoding: "utf8" });
    const code = [...commands(startPage), ...fences(startPage).filter((f) => f.info === "sh").flatMap((f) => f.text.trimEnd().split("\n"))].filter((line) => line.startsWith("suiren"));
    assert.ok(code.length >= 5);
    for (const line of code) {
      const [, word] = line.split(" ");
      if (!word.includes(".")) assert.match(help, new RegExp(`^  suiren ${word} `, "m"), line);
    }
    const flags = new Set([...code.join("\n").matchAll(/(?<![\w-])--[a-z][a-z-]*/g)].map((m) => m[0]));
    assert.deepStrictEqual([...flags].sort(), ["--check", "--locale", "--remove", "--short", "--watch", "--write"]);
    for (const flag of flags) assert.match(help, new RegExp(`^ +(?:-\\w, )?${flag}\\b`, "m"), flag);
  });

  it("says of names, brackets, and the check what the tool does", () => {
    const says = (text) => assert.ok(startPage.includes(text), `the page says ${text}`);
    /** The lines in which a name is drawn */
    const lines = (name) => [...render(`A = 店\nA: ${name}\n`).split('class="suiren-node-label"')[1].split("</text>")[0].matchAll(/<tspan[^>]*>([^<]*)</g)].map((m) => m[1]);
    says("`受注データを基幹システムに登録して確認する` は 3 行");
    assert.strictEqual(lines("受注データを基幹システムに登録して確認する").length, 3);
    says("`受注データを基幹システム　に登録して確認する` と書くと、空白の所で切れて 2 行");
    assert.deepStrictEqual(lines("受注データを基幹システム　に登録して確認する"), ["受注データを基幹システム", "に登録して確認する"]);
    says("`ーー＞`");
    assert.strictEqual(parse("A = 店\nA: 受付 ーー＞ A: 梱包\n").edges.length, 1);
    says("`（開始）` や `＜確認＞`");
    assert.deepStrictEqual(parse("A = 店\nA: （開始） --> A: ＜確認＞\n").nodes.map((n) => n.label), ["（開始）", "＜確認＞"]);
    says("`サーバー確認` と `サーバ確認`");
    assert.match(checkDiagram("A = 店\nA: (サーバー確認) --> A: ((サーバ確認))\n", { locale: "ja" }).map((f) => f.message).join("\n"), /表記ゆれ/);
  });

  it("marks what is in English", () => englishIsMarked(startPage));
});
