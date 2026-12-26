/**
 * The guide for language models (docs/llms.txt, DD-082) is held to the code:
 * its diagrams are clean, they use everything the samples use, every wrong
 * form in its table of mistakes does what the guide says, and the loop of
 * checking (commands, fields, kinds, exit codes) is what the command line
 * does. The guide is the source: these tests read it and hold no copy of it.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyEdits, checkDiagram, checkFixes, findSwimlaneBlocks, layout, parse, render, SwimlaneProcessingError } from "../dist/index.js";
import { checkLayout } from "./invariants.js";
import { distStamp, packTree } from "./pack.js";
import { run } from "../dist/cli.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file) => readFileSync(join(root, file), "utf8");
const guide = read("docs/llms.txt");

/** The size the guide may have: its size rounded up to the next 1,000 characters, never above 16,000 */
const BUDGET = 16000;

/** The text under a `## ` heading of the guide, up to the next one */
function section(heading) {
  const start = guide.indexOf(`\n## ${heading}\n`);
  assert.ok(start >= 0, `the guide has a section "${heading}"`);
  return guide.slice(start + heading.length + 5).split(/\n## /)[0];
}

/** The contents of the code spans of a piece of Markdown, a table's `\|` read as `|` */
function codeSpans(text) {
  return [...text.matchAll(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g)].map((m) => m[2].trim().replace(/\\\|/g, "|"));
}

/**
 * Runs the built command line in this process, as the program does (its exit
 * code is what `run` returns; test/cli.test.js runs it as a program too);
 * `input` is standard input
 */
function suiren(args, input = "") {
  let stdout = "";
  let stderr = "";
  const status = run(args, { out: (l) => (stdout += `${l}\n`), err: (l) => (stderr += `${l}\n`), write: (t) => (stdout += t), stdin: () => input }, "0.0.0");
  return { status, stdout, stderr };
}

/** What a parse result carries, as words: what the guide must show when a sample uses it */
function features(result) {
  const found = new Set();
  for (const node of result.nodes) {
    found.add(`step ${node.type}`);
    if (node.link) found.add("link");
    if (node.notes) found.add("note");
    if (node.marked) found.add("mark");
    if (node.phase) found.add("phase");
    if (node.lanes) found.add("step across lanes");
    if (node.idNumber !== undefined) found.add("id");
  }
  for (const edge of result.edges) found.add(`arrow ${edge.line ?? "solid"} ${edge.heads ?? "end"}${edge.label === null ? "" : " labeled"}`);
  for (const entry of result.legend ?? []) found.add(`legend ${entry.line} ${entry.heads}`);
  if (result.groups?.length) found.add("group");
  if (result.title !== undefined) found.add("title");
  if (result.numbered) found.add("numbered");
  if (result.mode) found.add(`mode ${result.mode}`);
  if (result.orientation) found.add(`orientation ${result.orientation}`);
  // Whatever ParseResult carries that this function does not know yet fails here, so that it is added above
  const known = ["lanes", "nodes", "edges", "legend", "groups", "title", "numbered", "mode", "orientation", "phases"];
  for (const key of Object.keys(result)) assert.ok(known.includes(key), `ParseResult has "${key}": add it to features()`);
  const nodeKeys = ["id", "lane", "lanes", "label", "type", "link", "notes", "marked", "phase", "idNumber"];
  for (const node of result.nodes) for (const key of Object.keys(node)) assert.ok(nodeKeys.includes(key), `a node has "${key}": add it to features()`);
  const edgeKeys = ["from", "to", "label", "line", "heads"];
  for (const edge of result.edges) for (const key of Object.keys(edge)) assert.ok(edgeKeys.includes(key), `an edge has "${key}": add it to features()`);
  return found;
}

const blocks = findSwimlaneBlocks(guide).map((b) => b.source);

describe("the guide for language models: its diagrams (DD-082)", () => {
  it("are complete diagrams: they parse, the check finds nothing, the layout is clean, and they render", () => {
    assert.ok(blocks.length >= 4, `${blocks.length} swimlane blocks`);
    for (const source of blocks) {
      assert.deepStrictEqual(checkDiagram(source), [], source);
      assert.deepStrictEqual(checkLayout(layout(parse(source))), [], source);
      assert.match(render(source), /^<svg[\s\S]*<\/svg>\s*$/);
    }
  });

  it("use every feature that a sample uses", () => {
    const shown = new Set(blocks.flatMap((source) => [...features(parse(source))]));
    const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".swim") ? [join(dir, e.name)] : []));
    const samples = walk(join(root, "examples"));
    assert.ok(samples.length >= 30);
    for (const file of samples) {
      for (const feature of features(parse(readFileSync(file, "utf8")))) {
        assert.ok(shown.has(feature), `${file.slice(root.length)} uses "${feature}", which no diagram of docs/llms.txt shows`);
      }
    }
  });

  it("show the forms that leave no trace in a parse result", () => {
    const lines = blocks.flatMap((source) => source.split("\n"));
    const code = (line) => line.replace(/(^|\s)#(\s.*)?$/, "").trim();
    assert.ok(lines.some((l) => /^\s*#\s/.test(l)), "a comment line");
    assert.ok(lines.some((l) => /\S\s+#\s/.test(l) && code(l) !== ""), "a comment after a line");
    assert.ok(lines.some((l) => /\{$/.test(code(l))) && lines.some((l) => /^\}/.test(code(l))), "a list");
    // Two arrows on one line (an arrow ends in -->, ..>, ==>, or ---, its label before that)
    assert.ok(lines.some((l) => (code(l).match(/(-->|\.\.>|==>|---)(?=\s)/g) ?? []).length >= 2), "a chain");
    assert.ok(lines.some((l) => /(-->|\.\.>|==>|---)\s+(?![A-Za-z_]\w*\s*:)[^\s{=]/.test(code(l))), "a step without its lane after an arrow");
    // A step alone on a line, outside a list
    let inList = false;
    let standalone = false;
    for (const line of lines.map(code)) {
      if (/\{$/.test(line)) inList = true;
      else if (/^\}/.test(line)) inList = false;
      else if (!inList && /^[A-Za-z_]\w*\s*:/.test(line) && !/(-->|\.\.>|==>|---)/.test(line)) standalone = true;
    }
    assert.ok(standalone, "a standalone step");
  });
});

describe("the guide for language models: common mistakes (DD-082)", () => {
  const text = section("Common mistakes");
  const frame = text.match(/```text\n([\s\S]*?)\n```/)[1].split("\n");
  const rows = text.split("\n").filter((line) => /^\| `/.test(line)).map((line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim()));

  /** The diagram of a cell, the frame put around its lines, and the numbers of those lines */
  function place(cell) {
    const lines = codeSpans(cell);
    const first = lines.filter((l) => l.startsWith("swimlane"));
    const after = lines.filter((l) => !l.startsWith("swimlane"));
    const numbers = [...first.map((_, i) => i + 1), ...after.map((_, i) => first.length + frame.length + i + 1)];
    return { source: [...first, ...frame, ...after].join("\n"), numbers };
  }
  /** Findings of the check on the lines of the cell */
  const findingsOn = ({ source, numbers }) => checkDiagram(source).filter((f) => numbers.includes(f.line));
  const meaning = (source) => JSON.stringify(parse(source));

  it("are pairs with a known outcome", () => {
    assert.ok(rows.length >= 20, `${rows.length} rows`);
    const outcomes = new Set(rows.map((r) => r[2].split(/[\s:]/)[0]));
    assert.deepStrictEqual([...outcomes].sort(), ["Error", "Note", "Same", "Silent", "Warning"]);
  });

  for (const [wrong, right, outcome] of rows) {
    it(`${codeSpans(wrong).join(" / ")} → ${outcome}`, () => {
      const bad = place(wrong);
      const good = place(right);
      assert.doesNotThrow(() => parse(good.source), `the right form parses: ${good.source}`);
      assert.deepStrictEqual(findingsOn(good).filter((f) => f.severity === "warning"), [], `the right form has no warning`);
      // Nor a note about the shape of the flow (DD-085): a decision there has both answers
      assert.deepStrictEqual(findingsOn(good).filter((f) => f.kind === "single-branch" || f.kind === "closed-loop"), [], `the right form has no note about its flow`);
      const word = outcome.split(/[\s:]/)[0];
      const kind = codeSpans(outcome)[0];
      if (word === "Error") {
        assert.throws(() => parse(bad.source), SwimlaneProcessingError);
        return;
      }
      const found = findingsOn(bad);
      if (word === "Warning" || word === "Note") {
        const severity = word.toLowerCase();
        assert.ok(found.some((f) => f.severity === severity && f.kind === kind), `${severity} ${kind} on the line: ${JSON.stringify(found)}`);
        if (word === "Note") assert.ok(!found.some((f) => f.severity === "warning"), "no warning");
      } else if (word === "Silent") {
        assert.deepStrictEqual(found, [], "nothing found");
        assert.notStrictEqual(meaning(bad.source), meaning(good.source), "another meaning than the right form");
      } else {
        assert.strictEqual(meaning(bad.source), meaning(good.source), "the same meaning as the right form");
      }
    });
  }
});

describe("the guide for language models: check, fix, render (DD-082)", () => {
  const text = section("Check, fix, render");
  const frame = section("Common mistakes").match(/```text\n([\s\S]*?)\n```/)[1];

  it("names only subcommands and flags that the command line has", () => {
    const help = suiren(["--help"]).stdout;
    const flags = new Set([...help.matchAll(/(?<![\w-])-{1,2}[a-z][a-z-]*/g)].map((m) => m[0]));
    // The subcommands are the words after "suiren" in the help's usage lines (DD-087)
    const subcommands = [...help.matchAll(/^ {2}suiren ([a-z]+) /gm)].map((m) => m[1]);
    assert.deepStrictEqual([...subcommands].sort(), ["check", "diff", "guide", "ids", "markdown"]);
    const code = [...guide.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap((m) => m[1].split("\n")).concat(codeSpans(guide));
    let commands = 0;
    for (const line of code) {
      for (const m of line.matchAll(/(?:^|[\s/:])suiren((?:\s+[^\s|>#]+)+)/g)) {
        commands++;
        const [first, ...rest] = m[1].trim().split(/\s+/);
        assert.ok([...subcommands, "-"].includes(first) || flags.has(first) || /\.(swim|md)$/.test(first), `"suiren ${m[1].trim()}": unknown subcommand ${first}`);
        for (const token of rest) if (token.startsWith("-") && token !== "-") assert.ok(flags.has(token), `"suiren ${m[1].trim()}": unknown flag ${token}`);
      }
    }
    assert.ok(commands >= 6, `${commands} commands`);
  });

  it("shows a finding as the command prints it, an empty list for a clean diagram, and errors without nodes", () => {
    const shown = JSON.parse(text.match(/```json\n([\s\S]*?)```/)[1]);
    const wrong = text.match(/For `([^`]+)` under the lanes above/)[1];
    const run = suiren(["check", "--json", "-"], `${frame}\n${wrong}\n`);
    const printed = JSON.parse(run.stdout);
    assert.ok(printed.some((entry) => JSON.stringify(entry) === JSON.stringify(shown)), `printed: ${run.stdout}`);
    for (const entry of printed) assert.deepStrictEqual(Object.keys(entry), Object.keys(shown));
    assert.match(text, /an empty array `\[\]` means nothing was found/);
    assert.strictEqual(suiren(["check", "--json", "-"], blocks[0]).stdout.trim(), "[]");
    assert.match(text, /an error has no `nodes` and no `fixes`/);
    const error = JSON.parse(suiren(["check", "--json", "-"], "lane B: Billing\n").stdout);
    assert.deepStrictEqual(error.map((e) => [e.severity, e.kind, Object.keys(e).join()]), [["error", "parse-error", Object.keys(shown).filter((k) => k !== "nodes" && k !== "fixes").join()]]);
  });

  it("shows a fix that resolves its finding, and says how a fix is applied (DD-086)", () => {
    const shown = JSON.parse(text.match(/```json\n([\s\S]*?)```/)[1]);
    const wrong = text.match(/For `([^`]+)` under the lanes above/)[1];
    const source = `${frame}\n${wrong}\n`;
    assert.strictEqual(shown.fixes.length, 1);
    const [fix] = shown.fixes;
    assert.deepStrictEqual(Object.keys(fix), ["title", "preferred", "edits"]);
    const after = JSON.parse(suiren(["check", "--json", "-"], applyEdits(source, fix.edits)).stdout);
    assert.deepStrictEqual(after.filter((f) => f.severity === "error" || f.kind === shown.kind), [], JSON.stringify(after));
    const bullet = text.match(/^- `fixes`:(.*)$/m)[1];
    for (const field of ["title", "preferred", "edits", "line", "column", "endLine", "endColumn", "text"]) assert.ok(codeSpans(bullet).includes(field), `the bullet of fixes names ${field}`);
    assert.match(bullet, /often none \(`\[\]`\)/);
    assert.match(bullet, /\(not included\)/);
    const loop = text.match(/^The loop: (.*)$/m)[1];
    assert.match(loop, /all of its edits together, from the last to the first/);
    assert.match(loop, /`preferred`/);
    assert.match(loop, /check again: the other findings' positions have moved/);
  });

  it("names every severity and kind that exists, and no other", () => {
    const declared = read("dist/check.d.ts");
    const kinds = [...declared.match(/type CheckKind =([^;]*);/)[1].matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
    const severities = [...declared.match(/severity: ([^;]*);/)[1].matchAll(/"([a-z]+)"/g)].map((m) => m[1]);
    const source = read("dist/cli.js");
    kinds.push(...new Set([...source.matchAll(/kind: "([a-z-]+)"/g)].map((m) => m[1])));
    severities.push(...new Set([...source.matchAll(/severity: "([a-z]+)"/g)].map((m) => m[1])));
    const bullet = (name) => codeSpans(text.match(new RegExp(`^- \`${name}\`[^:]*:(.*)$`, "m"))[1]);
    // Found only with a flag that this page does not tell (DD-132, TODO): once it does, the kind belongs in the list
    const unasked = text.includes("--lane-swap") ? [] : ["lane-swap"];
    assert.deepStrictEqual(bullet("kind").sort(), [...new Set(kinds)].filter((kind) => !unasked.includes(kind)).sort());
    assert.deepStrictEqual(bullet("severity").sort(), [...new Set(severities)].sort());
  });

  it("gives the exit codes that the command returns", () => {
    const codes = Object.fromEntries([...text.matchAll(/^- `(\d)`: (.*)$/gm)].map((m) => [m[1], m[2]]));
    assert.deepStrictEqual(Object.keys(codes), ["0", "1", "2"]);
    assert.match(codes[0], /no error and no warning \(notes do not count\)/);
    assert.match(codes[1], /an error or a warning; with `--strict`, also a note/);
    assert.match(codes[2], /command line/);
    const notesOnly = "C = Customer\nC: Pick\n";
    assert.match(suiren(["check", "-"], notesOnly).stderr, /note/);
    assert.strictEqual(suiren(["check", "-"], blocks[0]).status, 0);
    assert.strictEqual(suiren(["check", "-"], notesOnly).status, 0);
    assert.strictEqual(suiren(["check", "--strict", "-"], notesOnly).status, 1);
    assert.strictEqual(suiren(["check", "-"], `${frame}\nC: (Order) -> S: ((Paid))\n`).status, 1);
    assert.strictEqual(suiren(["check", "-"], "lane B: Billing\n").status, 1);
    assert.strictEqual(suiren(["check", "--no-such-flag", "-"]).status, 2);
  });
});

describe("the guide for language models: ids of steps (DD-130)", () => {
  const text = section("Ids");

  it("shows the three forms as they are read", () => {
    const [shown] = findSwimlaneBlocks(text).map((b) => b.source);
    assert.ok(text.split("\n").length <= 25);
    const forms = codeSpans(text).filter((span) => /^(S@2: Name|@2: Name|@2)$/.test(span));
    assert.deepStrictEqual(forms, ["S@2: Name", "@2: Name", "@2"]);
    const { nodes, edges } = parse(`S = Sales\nids 3\n${forms[0]} --> S@3: Next\nS@3: Next --> ${forms[1]}\n${forms[2]} --> @3`);
    assert.deepStrictEqual(nodes.map((n) => [n.id, n.idNumber]), [["S:Name", 2], ["S:Next", 3]]);
    assert.strictEqual(edges.length, 2);
    // The next number and the highest on the line are what the check holds a text to
    const next = `${shown.trimEnd()}\n@3 --> S: ((Filed))\n`;
    const [found] = checkDiagram(next);
    assert.strictEqual(found.kind, "missing-id");
    assert.strictEqual(applyEdits(next, checkFixes(next, found)[0].edits), next.replace("ids 3", "ids 4").replace("S: ((Filed))", "S@4: ((Filed))"));
  });

  it("gives the commands that write ids", () => {
    const command = codeSpans(text).find((span) => span.startsWith("suiren ids"));
    assert.strictEqual(command, "suiren ids --add --write flow.swim");
    const names = "S = Sales\nS: (A) --> S: ((B))\nS: (A) --> S: ((B))\n";
    // Printed instead of written
    const printed = (form) => suiren(["ids", form, "-"], names).stdout;
    assert.strictEqual(printed("--add"), "ids 2\nS = Sales\nS@1: (A) --> S@2: ((B))\nS@1: (A) --> S@2: ((B))\n");
    assert.strictEqual(printed("--short"), "ids 2\nS = Sales\nS@1: (A) --> S@2: ((B))\n@1 --> @2\n");
  });
});

describe("the guide for language models: form and place (DD-082)", () => {
  it("begins as an llms.txt does and stays within its budget", () => {
    assert.match(guide, /^# suiren\n\n> \S/);
    assert.ok(BUDGET <= 16000);
    assert.ok(guide.length <= BUDGET, `${guide.length} characters, the budget is ${BUDGET}`);
    assert.ok(guide.length > BUDGET - 1000, `${guide.length} characters: lower the budget to the next 1,000 above it`);
  });

  it("names no decision and links only by full URL to files that exist", () => {
    assert.doesNotMatch(guide, /DD-\d/);
    const prose = guide.replace(/^(`{3,})[\s\S]*?^\1/gm, "");
    assert.doesNotMatch(prose, /\]\((?!https:\/\/)/);
    const urls = [...prose.matchAll(/https?:\/\/[^\s)>`]+/g)].map((m) => m[0]);
    assert.ok(urls.length >= 3);
    const base = "https://github.com/uminekokenimu/suiren/blob/main/";
    for (const url of urls) {
      assert.ok(url.startsWith(base), url);
      assert.ok(existsSync(join(root, url.slice(base.length))), url);
    }
  });

  it("is pointed to from the README, the documents' index, and the guide", () => {
    assert.match(read("README.md"), /\]\(docs\/llms\.txt\)/);
    assert.match(read("docs/README.md"), /^\| \[llms\.txt\]\(llms\.txt\) \|/m);
    const checking = read("docs/GUIDE.md").split("### Checking diagrams")[1].split("\n### ")[0];
    assert.match(checking, /\]\(llms\.txt\)/);
  });

  it("is in the package, and no other document is", () => {
    // What npm would pack, without writing it, from a copy of the tree (test/pack.js). npm adds
    // the README of every folder it packs, so docs/.npmignore keeps the index of the documents out
    const stamp = distStamp();
    const packed = packTree().files;
    assert.deepStrictEqual(packed.filter((path) => path.startsWith("docs/")), ["docs/llms.txt"]);
    assert.ok(packed.includes("dist/index.js") && packed.includes("README.md"), "the dry run lists the package");
    assert.strictEqual(distStamp(), stamp, "packing wrote into dist/ of the tree, which other test files read meanwhile");
  });
});
