/**
 * Tests for cli.ts (DD-032): runs the CLI in a temporary folder.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { run, watchFiles } from "../dist/cli.js";
import { applyEdits, checkDiagram, checkFixes, findSwimlaneBlocks } from "../dist/index.js";
import { richDiagram } from "./generators.js";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
const root = fileURLToPath(new URL("..", import.meta.url));

/** Runs the CLI in-process and collects its output. */
function suiren(...args) {
  return suirenWith(undefined, ...args);
}

/** The same with text on standard input. */
function suirenWith(stdin, ...args) {
  const out = [];
  const err = [];
  const code = run(args, { out: (l) => out.push(l), err: (l) => err.push(l), stdin: () => stdin ?? assert.fail("standard input was read") }, "9.9.9");
  return { code, out: out.join("\n"), err: err.join("\n") };
}

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "suiren-cli-"));
});

const SWIM = "A = Customer\nS = Sales\nA: Order --> S: <Ok?> --yes--> S: Ship\n";

describe("cli: rendering .swim files", () => {
  it("writes an SVG next to each file, in the auto theme by default", () => {
    writeFileSync(join(dir, "flow.swim"), SWIM);
    const r = suiren(join(dir, "flow.swim"));
    assert.strictEqual(r.code, 0);
    const svg = readFileSync(join(dir, "flow.svg"), "utf8");
    assert.match(svg, /suiren-theme-auto/);
    assert.match(svg, /<title id="[^"]+">flow<\/title>/);
    assert.match(r.out, /wrote .*flow\.svg/);
    assert.match(suiren(join(dir, "flow.swim")).out, /unchanged .*flow\.svg/);
  });

  it("names the diagram by its title line, not by the file's name (DD-081)", () => {
    writeFileSync(join(dir, "flow.swim"), `title Order handling\n${SWIM}`);
    assert.strictEqual(suiren(join(dir, "flow.swim")).code, 0);
    const svg = readFileSync(join(dir, "flow.svg"), "utf8");
    assert.match(svg, /<title id="[^"]+">Order handling<\/title>/);
    assert.match(svg, /<text class="suiren-title-text"[^>]*>Order handling<\/text>/);
    assert.doesNotMatch(svg, />flow</);
  });

  it("applies the render options", () => {
    writeFileSync(join(dir, "flow.swim"), SWIM);
    const out = join(dir, "x.svg");
    assert.strictEqual(
      suiren(join(dir, "flow.swim"), "-o", out, "--theme", "dark", "--interactive", "--font-size", "16", "--lane-order", "auto", "--staircase").code,
      0
    );
    const svg = readFileSync(out, "utf8");
    assert.match(svg, /suiren-theme-dark/);
    assert.match(svg, /tabindex="0"/);
    assert.match(svg, /font-size="16"/);
    assert.strictEqual(suiren(join(dir, "flow.swim"), "-o", out, "--uniform", "--max-width", "500", "--wrap-width", "0", "--packed-groups", "side", "--horizontal", "--locale", "ja").code, 0);
  });

  it("numbers the steps with --numbered (DD-079)", () => {
    writeFileSync(join(dir, "flow.swim"), SWIM);
    const out = join(dir, "x.svg");
    assert.strictEqual(suiren(join(dir, "flow.swim"), "-o", out).code, 0);
    assert.doesNotMatch(readFileSync(out, "utf8"), /<tspan font-weight="bold">1\.<\/tspan>/);
    assert.strictEqual(suiren(join(dir, "flow.swim"), "-o", out, "--numbered").code, 0);
    assert.match(readFileSync(out, "utf8"), /<tspan font-weight="bold">1\.<\/tspan>/);
    assert.match(suiren("--help").out, /--numbered +Number the steps/);
  });

  it("takes a mode (DD-049) and rejects unknown ones", () => {
    writeFileSync(join(dir, "flow.swim"), SWIM);
    const out = join(dir, "x.svg");
    assert.strictEqual(suiren(join(dir, "flow.swim"), "-o", out, "--mode", "screen", "--even-rows").code, 0);
    assert.match(readFileSync(out, "utf8"), /data-mode="screen"/);
    assert.strictEqual(suiren(join(dir, "flow.swim"), "-o", out, "--mode", "overview").code, 0);
    const r = suiren(join(dir, "flow.swim"), "-o", out, "--mode", "poster");
    assert.strictEqual(r.code, 2);
    assert.match(r.err, /--mode must be document, screen, or overview/);
  });

  it("draws and measures text in the font it names (DD-046)", () => {
    writeFileSync(join(dir, "flow.swim"), "A = Customer\nA: illicit little filing list\n");
    const width = (...flags) => {
      const out = join(dir, "w.svg");
      // No wrapping, so wider text makes a wider box
      assert.strictEqual(suiren(join(dir, "flow.swim"), "-o", out, "--wrap-width", "0", ...flags).code, 0);
      const svg = readFileSync(out, "utf8");
      return { svg, width: Number(/<svg[^>]* width="(\d+)"/.exec(svg)[1]) };
    };
    const plain = width();
    const verdana = width("--font-family", "Verdana, sans-serif");
    assert.match(verdana.svg, /font-family="Verdana, sans-serif"/);
    assert.ok(verdana.width > plain.width, `${verdana.width} ${plain.width}`);
    assert.ok(width("--text-width-scale", "1.5").width > plain.width);
  });

  it("writes several files into an output folder", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    writeFileSync(join(dir, "b.swim"), SWIM);
    const out = join(dir, "out");
    assert.strictEqual(suiren(join(dir, "a.swim"), join(dir, "b.swim"), "--out", out).code, 0);
    assert.ok(existsSync(join(out, "a.svg")) && existsSync(join(out, "b.svg")));
    mkdirSync(join(dir, "single"));
    assert.strictEqual(suiren(join(dir, "a.swim"), "--out", join(dir, "single")).code, 0);
    assert.ok(existsSync(join(dir, "single", "a.svg")));
  });

  it("reports diagram errors as file:line:column and exits 1", () => {
    writeFileSync(join(dir, "bad.swim"), "A = L\nB: X --> A: Y\n");
    const r = suiren(join(dir, "bad.swim"));
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /bad\.swim:2:1: Undefined lane alias 'B'/);
    // A file that is not there is wrong usage (DD-123)
    const missing = suiren(join(dir, "missing.swim"));
    assert.strictEqual(missing.code, 2);
    assert.strictEqual(missing.err, `${join(dir, "missing.swim")}: no such file`);
  });

  it("prints the check's warnings where the drawing is made, and still succeeds (DD-065)", () => {
    writeFileSync(join(dir, "wide.swim"), "A = 受付\nB = 倉庫\nA: （開始） ーー＞ A: 受付 -> B: 出荷\n");
    const r = suiren(join(dir, "wide.swim"));
    assert.strictEqual(r.code, 0);
    assert.match(r.out, /wrote .*wide\.svg/);
    const lines = r.err.split("\n");
    assert.strictEqual(lines.length, 3);
    assert.match(lines[0], /wide\.swim:2:1: warning: Lane B \(倉庫\) has no steps/);
    assert.match(lines[1], /wide\.swim:3:1: warning: '（開始）' in lane A is a plain step: for a start write \(開始\)/);
    assert.match(lines[2], /wide\.swim:3:13: warning: '受付 -> B: 出荷' in lane A is one step: '->' is no arrow; write -->/);
    // Notes are for "suiren check": a diagram with loose ends draws without a word
    writeFileSync(join(dir, "flow.swim"), SWIM);
    assert.strictEqual(suiren(join(dir, "flow.swim")).err, "");
    // In Markdown the lines count from the start of the document
    writeFileSync(join(dir, "doc.md"), "# Doc\n\n```swimlane\nA = 受付\nB = 倉庫\nA: 受付 → B: 出荷\n```\n");
    const md = suiren("markdown", join(dir, "doc.md"));
    assert.strictEqual(md.code, 0);
    assert.match(md.err, /doc\.md:6:1: warning: '受付 → B: 出荷' in lane A is one step/);
    // In an indented block the columns are the file's too, for warnings and errors (DD-086)
    writeFileSync(join(dir, "list.md"), "- Item\n\n  ```swimlane\n  A = L\n  B = Unused\n  A: (S) --> A: ((E))\n  ```\n\n  ```swimlane x\n  A = L\n  Q: x\n  ```\n");
    const listed = suiren("markdown", join(dir, "list.md"));
    assert.deepStrictEqual(listed.err.split("\n"), [`${join(dir, "list.md")}:11:3: x: Undefined lane alias 'Q' in node 'Q: x'`, `${join(dir, "list.md")}:5:3: warning: Lane B (Unused) has no steps`, "Nothing was written."]);
  });

  it("checks without writing", () => {
    writeFileSync(join(dir, "flow.swim"), SWIM);
    const stale = suiren(join(dir, "flow.swim"), "--check");
    assert.strictEqual(stale.code, 1);
    assert.match(stale.err, /flow\.svg: out of date/);
    assert.ok(!existsSync(join(dir, "flow.svg")));
    suiren(join(dir, "flow.swim"));
    assert.deepStrictEqual(suiren(join(dir, "flow.swim"), "--check"), { code: 0, out: "", err: "" });
  });
});

describe("cli: Markdown", () => {
  const DOC = "# Doc\n\n```swimlane flow\n# Order flow\n" + SWIM + "```\n\n```swimlane\nA = L\nA: X\n```\n";

  it("writes SVG files and image links, and is idempotent", () => {
    const md = join(dir, "My Guide.md");
    writeFileSync(md, DOC);
    const first = suiren("markdown", md);
    assert.strictEqual(first.code, 0, first.err);
    assert.match(first.out, /2 diagrams, updated diagrams\/flow\.svg, diagrams\/my-guide-1\.svg, My Guide\.md/);
    assert.ok(existsSync(join(dir, "diagrams", "flow.svg")));
    assert.match(readFileSync(md, "utf8"), /!\[Order flow\]\(diagrams\/flow\.svg\)/);
    assert.match(suiren("markdown", md).out, /2 diagrams, unchanged/);
    assert.strictEqual(suiren("markdown", "--check", md).code, 0);
  });

  it("uses --dir for the image folder", () => {
    const md = join(dir, "doc.md");
    writeFileSync(md, DOC);
    assert.strictEqual(suiren("markdown", "--dir", "img", md).code, 0);
    assert.ok(existsSync(join(dir, "img", "flow.svg")));
  });

  it("fails the check when a diagram changed, naming what is stale", () => {
    const md = join(dir, "doc.md");
    writeFileSync(md, DOC);
    suiren("markdown", md);
    writeFileSync(md, readFileSync(md, "utf8").replace("S: Ship", "S: Ship goods"));
    const r = suiren("markdown", "--check", md);
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /doc\.md: out of date: diagrams\/flow\.svg/);
  });

  it("reports block errors with document lines", () => {
    const md = join(dir, "doc.md");
    writeFileSync(md, "```swimlane x\nA = L\nB: Y\n```\n");
    const r = suiren("markdown", md);
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /doc\.md:3:1: x: Undefined lane alias 'B'/);
    assert.strictEqual(suiren("markdown", join(dir, "none.md")).code, 2);
  });
});

describe("cli: usage", () => {
  it("prints help and version", () => {
    assert.match(suiren("--help").out, /^Usage:/);
    assert.strictEqual(suiren("-v").out, "9.9.9");
  });

  it("exits 2 on wrong usage", () => {
    assert.strictEqual(suiren().code, 2);
    assert.strictEqual(suiren("markdown").code, 2);
    assert.strictEqual(suiren("--bogus").code, 2);
    assert.strictEqual(suiren("x.swim", "--theme", "blue").code, 2);
    assert.strictEqual(suiren("x.swim", "--lane-order", "random").code, 2);
    assert.strictEqual(suiren("x.swim", "--font-size", "-1").code, 2);
    assert.strictEqual(suiren("x.swim", "--max-width", "0").code, 2);
    assert.strictEqual(suiren("x.swim", "--wrap-width", "-5").code, 2);
    assert.strictEqual(suiren("x.swim", "--packed-groups", "grid").code, 2);
    assert.strictEqual(suiren("x.swim", "--horizontal=yes").code, 2);
    assert.strictEqual(suiren("x.swim", "--locale", "fr").code, 2);
    assert.strictEqual(suiren("x.swim", "--text-width-scale", "0").code, 2);
    assert.strictEqual(suiren("x.swim", "--text-width-scale", "wide").code, 2);
    assert.strictEqual(suiren("x.swim", "--font-family", " ").code, 2);
    assert.strictEqual(suiren("markdown", "x.md", "--out", "y").code, 2);
    assert.strictEqual(suiren("x.swim", "--json").code, 2);
    assert.strictEqual(suirenWith(SWIM, "-", "-").code, 2);
    assert.strictEqual(suirenWith(SWIM, "markdown", "-").code, 2);
    assert.strictEqual(suirenWith(SWIM, "-", "--watch").code, 2);
  });

  it("runs as a program with an exit code", () => {
    writeFileSync(join(dir, "flow.swim"), SWIM);
    assert.match(execFileSync("node", [cli, "--version"], { encoding: "utf8" }), /^\d+\.\d+\.\d+/);
    assert.throws(() => execFileSync("node", [cli, "--theme", "x", "a.swim"], { stdio: "pipe" }), (e) => e.status === 2);
  });
});

describe("cli: check (DD-047)", () => {
  it("prints warnings and notes with their lines and columns and exits 1 on warnings", () => {
    writeFileSync(join(dir, "typo.swim"), "A = L\nB = Unused\nA: (Start) --> A: Kit --> A: ((Done))\nA: (Start) --> A: Ｋit\n");
    const r = suiren("check", join(dir, "typo.swim"));
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /typo\.swim:2:1: warning: Lane B \(Unused\) has no steps/);
    assert.match(r.err, /typo\.swim:4:16: warning: 'Kit' and 'Ｋit' in lane A differ only/);
    assert.match(r.err, /typo\.swim:4:16: note: 'Ｋit' in lane A \(L\) leads nowhere/);
    assert.match(r.out, /2 warnings, 1 note/);
  });

  it("passes notes unless --strict, and checks every block of a Markdown file", () => {
    writeFileSync(join(dir, "loose.swim"), "A = L\nA: Begin --> A: End\n");
    assert.strictEqual(suiren("check", join(dir, "loose.swim")).code, 0);
    assert.strictEqual(suiren("check", "--strict", join(dir, "loose.swim")).code, 1);
    writeFileSync(join(dir, "doc.md"), "# Doc\n\n```swimlane a\nA = L\nA: (S) --> A: ((E))\n```\n\n```swimlane b\nA = L\nB = Unused\nA: (S) --> A: ((E))\n```\n");
    const r = suiren("check", join(dir, "doc.md"));
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /doc\.md:10:1: warning: Lane B/);
    assert.match(r.out, /doc\.md: 1 warning, 0 notes/);
  });

  it("reports parse errors, and stops at a missing file before it checks any (DD-123)", () => {
    writeFileSync(join(dir, "bad.md"), "```swimlane\nA = L\nX: a\n```\n");
    const r = suiren("check", join(dir, "bad.md"));
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /bad\.md:3:1: Undefined lane alias 'X'/);
    assert.deepStrictEqual(suiren("check", join(dir, "bad.md"), join(dir, "missing.swim")), { code: 2, out: "", err: `${join(dir, "missing.swim")}: no such file` });
    assert.strictEqual(suiren("check").code, 2);
  });

  it("tells the blocks of Markdown that suiren markdown refuses: one image for two blocks, and no closing fence", () => {
    const write = (name, text) => {
      const file = join(dir, name);
      writeFileSync(file, text);
      return file;
    };
    const block = (words) => `\`\`\`${words}\nA = One\nA: (x) --> A: ((y))\n\`\`\`\n`;
    const files = [
      write("twins.md", `${block("swimlane a")}\n${block("swimlane a")}`),
      write("cased.md", `${block("swimlane A")}\n${block("swimlane a")}`),
      write("open.md", "```swimlane a\nA = One\nA: x --> A: y\n"),
    ];
    for (const locale of [[], ["--locale", "ja"]]) {
      for (const file of files) {
        // suiren markdown writes the block's name before the same message
        const refused = suiren("markdown", "--check", ...locale, file).err.split("\n").filter((line) => /:\d+:\d+: /.test(line)).map((line) => line.replace(/(:\d+:\d+: )[\w-]+: /, "$1"));
        assert.ok(refused.length > 0, file);
        const r = suiren("check", ...locale, file);
        assert.strictEqual(r.code, 1, file);
        assert.deepStrictEqual(r.err.split("\n").filter((line) => !/: (warning: |note: |警告：|備考：)/.test(line)), refused);
        assert.match(r.out, locale.length === 0 ? new RegExp(`: ${refused.length} errors?, `) : new RegExp(`: エラー ${refused.length} 件、`));
        const report = JSON.parse(suiren("check", "--json", ...locale, file).out);
        assert.deepStrictEqual(report.filter((e) => e.severity === "error").map((e) => [e.kind, `${file}:${e.line}:${e.column}: ${e.message}`]), refused.map((line) => ["parse-error", line]));
      }
    }
    // An unnamed block has the name that suiren markdown gives it, and each of its faults is told before its findings
    const both = write("Open Doc.md", `${block("swimlane open-doc-1")}\n> \`\`\`swimlane\n> A = One\n> B = Unused\n> A: x --> A: y\n`);
    assert.match(suiren("check", both).err, /Open Doc\.md:6:3: The swimlane block on line 1 has the name 'open-doc-1' too.*\n.*Open Doc\.md:6:3: This swimlane block has no closing fence.*\n.*Open Doc\.md:8:3: warning: Lane B/);
    assert.match(suiren("check", "--locale", "ja", files[2]).err, /open\.md:1:1: このスイムレーンのブロックには閉じるフェンスがないため/);
    const fine = write("fine.md", `${block("swimlane a")}\n${block("swimlane b")}\n${block("swimlane")}`);
    assert.deepStrictEqual(suiren("check", fine), { code: 0, out: `${fine}: 0 warnings, 0 notes`, err: "" });
  });
});

describe("cli: pipes, JSON, and watching (DD-069)", () => {
  it("renders standard input to standard output, and nothing else", () => {
    const r = suirenWith(SWIM, "-");
    assert.strictEqual(r.code, 0);
    assert.match(r.out, /^<svg [^]*<\/svg>$/);
    assert.strictEqual(r.err, "");
    // The default title: there is no file to name the diagram after
    assert.match(r.out, /<title[^>]*>Swimlane diagram<\/title>/);
    // Options apply, and warnings go to standard error
    const dark = suirenWith("A = L\nB = Unused\nA: x --> A: y\n", "-", "--theme", "dark");
    assert.match(dark.out, /suiren-theme-dark/);
    assert.match(dark.err, /^<stdin>:2:1: warning: Lane B \(Unused\) has no steps$/);
  });

  it("reads a real pipe when run as a program", () => {
    const svg = execFileSync("node", [cli, "-", "--theme", "light"], { input: SWIM, encoding: "utf8" });
    assert.match(svg, /^<svg [^]*<\/svg>\n$/);
    assert.match(svg, /suiren-theme-light/);
    const report = execFileSync("node", [cli, "check", "--json", "-"], { input: "A = L\nA: (S) --> A: ((E))\n", encoding: "utf8" });
    assert.deepStrictEqual(JSON.parse(report), []);
  });

  it("writes standard input to --out, and reports its errors as <stdin>", () => {
    const target = join(dir, "piped.svg");
    const r = suirenWith(SWIM, "-", "--out", target);
    assert.deepStrictEqual([r.code, r.out], [0, `wrote ${target}`]);
    assert.match(readFileSync(target, "utf8"), /^<svg /);
    assert.deepStrictEqual(suirenWith(SWIM, "-", "--out", target, "--check"), { code: 0, out: "", err: "" });
    const bad = suirenWith("A = L\nQ: x\n", "-");
    assert.deepStrictEqual([bad.code, bad.out], [1, ""]);
    assert.match(bad.err, /^<stdin>:2:1: Undefined lane alias 'Q'/);
  });

  it("checks standard input", () => {
    const r = suirenWith("A = L\nB = Unused\nA: (S) --> A: ((E))\n", "check", "-");
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /^<stdin>:2:1: warning: Lane B/);
    assert.strictEqual(r.out, "<stdin>: 1 warning, 0 notes");
  });

  it("warns about lines of other notations read as something else, as its help says (DD-084)", () => {
    assert.match(suiren("check", "--help").out, /lines of other\s+notations read as something else \("C => S: Order" a lane, "--W: Pick-->" a label,\s+"--> S" a step named S\)/);
    const r = suirenWith("C = Customer\nS = Sales\nW = Warehouse\nC: (Order) -- W: Pick --> S\n", "check", "--json", "-");
    assert.strictEqual(r.code, 1);
    assert.deepStrictEqual(JSON.parse(r.out).map((f) => `${f.kind} ${f.line}:${f.column}`), ["empty-lane 2:1", "empty-lane 3:1", "looks-like-lane 4:27", "looks-like-step 4:12", "no-way-out 4:27"]);
  });

  it("notes a decision with one way out and a loop that nothing leaves, as its help says, and fails only when strict (DD-085)", () => {
    assert.match(suiren("check", "--help").out, /Notes: one name spelled two ways, loose ends, a\s+decision's arrow without a label, a decision with one way out or one answer on two\s+arrows, a loop that nothing leaves, an arrow behind a "#" \("A: Ticket # 42 --> B: Fix"\)\./);
    const source = "C = Customer\nS = Sales\nC: (Order) --> S: <Paid?> --yes--> S: Pack --> C: Check --> S: Pack\n";
    const r = suirenWith(source, "check", "--json", "-");
    assert.strictEqual(r.code, 0);
    assert.deepStrictEqual(JSON.parse(r.out).map((f) => `${f.severity} ${f.kind} ${f.line}:${f.column}`), ["note single-branch 3:16", "note closed-loop 3:36"]);
    assert.strictEqual(suirenWith(source, "check", "--strict", "-").code, 1);
  });

  it("prints the findings of a check as JSON, with parse errors and files that cannot be read", () => {
    writeFileSync(join(dir, "typo.swim"), "A = L\nB = Unused\nA: (Start) --> A: サーバー --> A: ((Done))\nA: (Start) --> A: サーバ\n");
    writeFileSync(join(dir, "bad.swim"), "A = L\nQ: x\n");
    writeFileSync(join(dir, "doc.md"), "# Doc\n\n```swimlane\nA = L\nB = Unused\nA: (S) --> A: ((E))\n```\n");
    const r = suiren("check", "--json", join(dir, "typo.swim"), join(dir, "bad.swim"), join(dir, "doc.md"));
    assert.strictEqual(r.code, 1);
    assert.strictEqual(r.err, "");
    const report = JSON.parse(r.out);
    assert.deepStrictEqual(
      report.map((f) => [f.file.slice(dir.length + 1), f.line, f.column, f.severity, f.kind]),
      [
        ["typo.swim", 2, 1, "warning", "empty-lane"],
        ["typo.swim", 4, 16, "note", "variant-names"],
        ["typo.swim", 4, 16, "note", "no-way-out"],
        ["bad.swim", 2, 1, "error", "parse-error"],
        ["doc.md", 5, 1, "warning", "empty-lane"],
      ]
    );
    assert.deepStrictEqual(report[1].nodes, ["A:サーバー", "A:サーバ"]);
    assert.match(report[3].message, /Undefined lane alias 'Q'/);
    // Clean input: an empty list and success
    writeFileSync(join(dir, "clean.swim"), "A = L\nA: (S) --> A: ((E))\n");
    assert.deepStrictEqual(suiren("check", "--json", join(dir, "clean.swim")), { code: 0, out: "[]", err: "" });
    assert.strictEqual(JSON.parse(suirenWith("A = L\nA: x --> A: y\n", "check", "--json", "--strict", "-").out).length, 2);
  });

  it("runs again when a watched file changes, for that file only", async () => {
    const [a, b] = [join(dir, "a.swim"), join(dir, "b.swim")];
    writeFileSync(a, SWIM);
    writeFileSync(b, SWIM);
    const out = [];
    const err = [];
    const io = { out: (l) => out.push(l), err: (l) => err.push(l) };
    const watching = watchFiles([a, b, "--theme", "dark", "--watch"], io, "9.9.9", 20);
    try {
      assert.deepStrictEqual(err, ["watching 2 files (Ctrl+C to stop)"]);
      const until = async (done) => {
        for (let i = 0; i < 200 && !done(); i++) await new Promise((r) => setTimeout(r, 25));
        assert.ok(done(), `out: ${out.join(" | ")}; err: ${err.join(" | ")}`);
      };
      writeFileSync(a, SWIM.replace("Ship", "Send"));
      await until(() => out.length > 0);
      assert.deepStrictEqual(out, [`wrote ${join(dir, "a.svg")}`]);
      assert.match(readFileSync(join(dir, "a.svg"), "utf8"), /Send/);
      assert.match(readFileSync(join(dir, "a.svg"), "utf8"), /suiren-theme-dark/);
      assert.ok(!existsSync(join(dir, "b.svg")));
      // An error is reported and the watching goes on
      writeFileSync(b, "A = L\nQ: x\n");
      await until(() => err.length > 1);
      assert.match(err[1], /b\.swim:2:1: Undefined lane alias 'Q'/);
      writeFileSync(b, SWIM);
      await until(() => out.length > 1);
      assert.strictEqual(out[1], `wrote ${join(dir, "b.svg")}`);
    } finally {
      watching.close();
    }
    // Nothing to watch: no handle
    assert.strictEqual(watchFiles(["--watch"], io, "9.9.9"), null);
  });

  it("watches a check and a Markdown file with their commands", async () => {
    const md = join(dir, "doc.md");
    writeFileSync(md, "# Doc\n\n```swimlane\nA = L\nA: (S) --> A: ((E))\n```\n");
    const out = [];
    const io = { out: (l) => out.push(l), err: () => {} };
    const watching = watchFiles(["check", md, "-w"], io, "9.9.9", 20);
    try {
      writeFileSync(md, "# Doc\n\n```swimlane\nA = L\nB = Unused\nA: (S) --> A: ((E))\n```\n");
      for (let i = 0; i < 200 && out.length === 0; i++) await new Promise((r) => setTimeout(r, 25));
      assert.deepStrictEqual(out, [`${md}: 1 warning, 0 notes`]);
    } finally {
      watching.close();
    }
  });
});

describe("cli: watching is asked for as every option is read (DD-069)", () => {
  /** Whether the program, run with these arguments, stays to watch (it is then stopped) or ends */
  const watches = (args) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [cli, ...args], { cwd: dir, stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      const limit = setTimeout(() => child.kill(), 10000);
      child.stderr.on("data", (text) => {
        err += text;
        if (err.includes("watching 1 file")) child.kill();
      });
      child.on("close", () => {
        clearTimeout(limit);
        resolve(err.includes("watching 1 file"));
      });
    });

  it("watches when -w is written together with another short option, and not for a file named -w", async () => {
    for (const name of ["a.swim", "-w"]) writeFileSync(join(dir, name), SWIM);
    assert.strictEqual(await watches(["a.swim", "-wo", "x.svg"]), true);
    assert.strictEqual(await watches(["a.swim", "-w"]), true);
    assert.strictEqual(await watches(["-o", "y.svg", "--", "-w"]), false);
  });
});

describe("cli: a Markdown file given to the drawing command", () => {
  const HINT = "; diagrams in a Markdown file are drawn by suiren markdown";

  it("says beside the error that suiren markdown draws them, in both languages, and draws a .md that is a diagram", () => {
    const texts = { "a.md": "# Doc\n\nText.\n", "b.markdown": "# Only a heading\n" };
    for (const [name, text] of Object.entries(texts)) {
      writeFileSync(join(dir, name), text);
      const r = suiren(join(dir, name));
      assert.strictEqual(r.code, 1);
      assert.ok(r.err.endsWith(HINT), r.err);
      assert.ok(suiren(join(dir, name), "--locale", "ja").err.endsWith("。Markdown ファイルの中の図は suiren markdown で描きます"));
    }
    writeFileSync(join(dir, "diagram.md"), SWIM);
    assert.strictEqual(suiren(join(dir, "diagram.md")).code, 0);
    // Another name gets the error alone, and so does a diagram that is read and cannot be drawn
    writeFileSync(join(dir, "c.swim"), texts["a.md"]);
    assert.ok(!suiren(join(dir, "c.swim")).err.includes("suiren markdown"));
  });
});

describe("cli: the fixes in the JSON of check (DD-086)", () => {
  const FRAME = "C = Customer\nS = Sales\nW = Warehouse\n";

  /** The fixes of `checkFixes` for one finding, as the JSON prints them: placed in the file, `preferred` always there */
  const expected = (source, finding, offset = 0, shift = () => 0) =>
    checkFixes(source, finding).map((fix) => ({
      title: fix.title,
      preferred: fix.preferred === true,
      edits: fix.edits.map((e) => ({ line: e.line + offset, column: e.column + shift(e.line + offset), endLine: e.endLine + offset, endColumn: e.endColumn + shift(e.endLine + offset), text: e.text })),
    }));

  /** The JSON of `suiren check --json` for a text, as a file of this name (or "-" for standard input) */
  const report = (text, name = "-") => {
    if (name === "-") return JSON.parse(suirenWith(text, "check", "--json", "-").out);
    writeFileSync(join(dir, name), text);
    return JSON.parse(suiren("check", "--json", join(dir, name)).out);
  };

  /**
   * Applies each fix of the JSON to the file's text, as the guide says (DD-086), and checks the result:
   * it parses, its finding is gone, and it warns about no more than before.
   *
   * @returns The number of fixes applied
   */
  const applied = (text, name = "-") => {
    const before = report(text, name);
    const warnings = before.filter((f) => f.severity === "warning").length;
    let count = 0;
    for (const finding of before) {
      for (const fix of finding.fixes ?? []) {
        const after = report(applyEdits(text, fix.edits), name);
        const where = `"${fix.title}" for ${finding.kind} in ${JSON.stringify(text)}`;
        assert.deepStrictEqual(after.filter((f) => f.severity === "error"), [], `${where}: parses`);
        assert.deepStrictEqual(after.filter((f) => f.kind === finding.kind && f.message === finding.message && JSON.stringify(f.nodes) === JSON.stringify(finding.nodes)), [], `${where}: resolves its finding`);
        assert.ok(after.filter((f) => f.severity === "warning").length <= warnings, `${where}: adds no warning`);
        count++;
      }
    }
    return count;
  };

  it("gives every finding the fixes of checkFixes, for a .swim file and for standard input", () => {
    const source = `${FRAME}C: (Order) -> S: Pack\nS: Packk --> S: <Paid?> --> W: ((Ship))\nS: <Paid?> --no--> C: ((Wait))\nS: Pack --> W: Loose\n`;
    for (const name of ["flow.swim", "-"]) {
      const printed = report(source, name);
      const findings = checkDiagram(source);
      assert.deepStrictEqual(printed.map((f) => f.kind), findings.map((f) => f.kind));
      printed.forEach((entry, i) => {
        assert.deepStrictEqual(Object.keys(entry), ["file", "line", "column", "severity", "kind", "message", "nodes", "fixes"]);
        assert.deepStrictEqual(entry.fixes, expected(source, findings[i]), `${name}: ${entry.kind}`);
      });
      // Several fixes in their order, a preferred one, one that is not, and findings without a fix
      assert.ok(printed.some((f) => f.fixes.length >= 2), JSON.stringify(printed));
      assert.ok(printed.some((f) => f.fixes.some((fix) => fix.preferred === true)));
      assert.ok(printed.some((f) => f.fixes.some((fix) => fix.preferred === false)));
      assert.deepStrictEqual(printed.find((f) => f.kind === "unlabeled-branch").fixes, []);
    }
  });

  it("places the fixes of the blocks of a Markdown file in the document, and they resolve their findings there", () => {
    // The second block is indented: its lines lost up to two spaces, which the columns get back
    const blocks = [`${FRAME}C: (Order) -> S: Pack\n`, "A = Office\nB = Unused\nA: (Start) --> A: Work\n"];
    const text = `# Doc\n\nText.\n\n\`\`\`swimlane\n${blocks[0]}\`\`\`\n\nItem\n\n  \`\`\`swimlane\n  A = Office\n  B = Unused\nA: (Start) --> A: Work\n  \`\`\`\n`;
    assert.deepStrictEqual(findSwimlaneBlocks(text).map((b) => `${b.source}\n`), blocks);
    const printed = report(text, "doc.md");
    const lines = text.split("\n");
    const places = [{ offset: 5, shift: () => 0 }, { offset: 14, shift: (line) => Math.min(2, /^ */.exec(lines[line - 1])[0].length) }];
    const wanted = findSwimlaneBlocks(text).map((b) => b.source).flatMap((source, k) => checkDiagram(source).map((f) => ({ line: f.line + places[k].offset, kind: f.kind, fixes: expected(source, f, places[k].offset, places[k].shift) })));
    assert.deepStrictEqual(printed.map((f) => ({ line: f.line, kind: f.kind, fixes: f.fixes })), wanted);
    // Positions of the document: the edit of '->' in the first block, the removal of lane B and the end of Work in the second
    assert.deepStrictEqual(printed.find((f) => f.kind === "looks-like-arrow").fixes[0].edits, [{ line: 9, column: 12, endLine: 9, endColumn: 14, text: "-->" }]);
    assert.deepStrictEqual(printed.findLast((f) => f.kind === "empty-lane").fixes[0].edits, [{ line: 16, column: 3, endLine: 17, endColumn: 1, text: "" }]);
    assert.deepStrictEqual(printed.findLast((f) => f.kind === "no-way-out").fixes[0].edits, [{ line: 17, column: 19, endLine: 17, endColumn: 23, text: "((Work))" }]);
    assert.strictEqual(applied(text, "doc.md"), printed.reduce((n, f) => n + f.fixes.length, 0));
  });

  it("resolves the wrong forms of DD-083 to DD-085 with the fixes it prints", () => {
    const forms = [
      "C: (Order) -> S: ((Paid))",
      "C: (Order) => S: ((Paid))",
      "C: (Order) → S: ((Paid))",
      "C: (Order) --> S: {Paid?} --yes--> W: ((Ship))\nS: {Paid?} --no--> C: ((Wait))",
      "C: [Start] --> S: ((Done))",
      "C: (Order) --> S: Check[x] --> W: ((Ship))",
      "C: (Order) --> S: （Paid） --> W: ((Ship))",
      "C: (Order) --> |paid| S: ((Done))",
      "C: (Order) --> S: ((Paid))\nS: ((Paid)) <-- W: Pick",
      "C: (Order) -- S: ((Paid))",
      "C: (Order) ... S: ((Paid))",
      "C: (Order) === S: ((Paid))",
      "D => S: Order\nC: (Start) --> S: ((Order))",
      "C: (Order) -- W: Pick --> S: ((Done))",
      "C: (Order) --> S",
      "C: (Order) --> Ｓ: Pack --> W: ((Ship))",
      "C: (Order) --> S: Pack --> W: ((Ship))\nC: (Order) --> S: Packk --> W: ((Ship))",
      "C: (Order) --> S: Pack-up --> W: ((Ship))\nC: (Order) --> S: Pack\u2010up --> W: ((Ship))",
      "C: (Order) --> S: Pack",
      "C: (注文) --> S: サーバー --> W: ((出荷))\nS: サーバ --> W: ((出荷))",
      "phase Day 1\nphase Day 2\nC: (Order) --> S: ((Paid))",
      "C: (Order) --> S: <Paid?> --yes--> W: ((Ship))",
      "C: (Order) --> S: Plan --> W: Do --> S: Plan",
    ];
    let fixes = 0;
    const kinds = new Set();
    for (const form of forms) {
      const source = `${FRAME}${form}\n`;
      fixes += applied(source);
      for (const f of report(source)) if (f.fixes.length > 0) kinds.add(f.kind);
    }
    assert.deepStrictEqual([...kinds].sort(), ["empty-lane", "empty-phase", "looks-like-arrow", "looks-like-label", "looks-like-lane", "looks-like-shape", "looks-like-step", "no-way-in", "no-way-out", "similar-names", "variant-names"]);
    assert.ok(fixes >= 40, `${fixes} fixes`);
    // The notes of DD-085 have no fix
    const notes = report(`${FRAME}C: (Order) --> S: <Paid?> --yes--> W: ((Ship))\nC: (Order) --> S: Plan --> W: Do --> S: Plan\n`);
    assert.deepStrictEqual(notes.filter((f) => f.kind === "single-branch" || f.kind === "closed-loop").map((f) => [f.kind, f.fixes]), [["single-branch", []], ["closed-loop", []]]);
  });

  it("resolves the findings of samples made wrong with the fixes it prints", () => {
    let fixes = 0;
    for (const sample of ["business/hiring.swim", "ai/agent-guardrails.swim", "business/loan.swim"]) {
      const source = readFileSync(new URL(`../examples/${sample}`, import.meta.url), "utf8");
      const lane = /^([A-Za-z_]\w*)\s*=/m.exec(source)[1];
      // An arrow of another notation, a lane without steps, a loose step, and a name written a second way
      const wrong = source.replace(" --> ", " -> ").replace(/^([A-Za-z_]\w* = .*)$/m, "$1\nZz = Nobody") + `\n${lane}: Forgotten step\n${lane}: (Forgotten step) --> ${lane}: Forgoten step\n`;
      const found = applied(wrong, "sample.swim");
      assert.ok(found >= 4, `${sample}: ${found} fixes`);
      fixes += found;
    }
    assert.ok(fixes >= 12, `${fixes} fixes`);
  });

  it("gives the fixes of checkFixes on random diagrams, from one parse of each", () => {
    let fixes = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { source } = richDiagram(seed, { hostile: seed % 2 === 1, phases: seed % 3 === 0, groups: seed % 4 === 0 });
      const findings = checkDiagram(source);
      const printed = report(source);
      assert.deepStrictEqual(printed.map((f) => f.fixes), findings.map((f) => expected(source, f)), `richDiagram(${seed})`);
      fixes += printed.reduce((n, f) => n + f.fixes.length, 0);
    }
    assert.ok(fixes > 50, `${fixes} fixes`);
  });

  it("gives findings and errors of an indented block the columns of the file, as their fixes have, and leaves other blocks as they were", () => {
    // A block under a list item lost two spaces of each line; one that is not indented lost nothing
    const text = "# Doc\n\n- Item\n\n  ```swimlane\n  A = L\n  B = Unused\n  A: (S) --> A: ((E))\n  ```\n\n```swimlane\nA = L\nB = Idle\nA: (S) --> A: ((E))\n```\n";
    const printed = report(text, "doc.md");
    assert.deepStrictEqual(printed.map((f) => [f.kind, f.line, f.column, f.fixes[0].edits[0].line, f.fixes[0].edits[0].column]), [["empty-lane", 7, 3, 7, 3], ["empty-lane", 13, 1, 13, 1]]);
    assert.strictEqual(applied(text, "doc.md"), 2);
    writeFileSync(join(dir, "doc.md"), text);
    const lines = suiren("check", join(dir, "doc.md")).err.split("\n").map((l) => l.slice(dir.length + 1));
    assert.deepStrictEqual(lines, ["doc.md:7:3: warning: Lane B (Unused) has no steps", "doc.md:13:1: warning: Lane B (Idle) has no steps"]);
    // A parse error of an indented block: 'Q' stands at column 3 of the file
    writeFileSync(join(dir, "bad.md"), "- Item\n\n  ```swimlane\n  A = L\n  Q: x\n  ```\n");
    assert.deepStrictEqual(JSON.parse(suiren("check", "--json", join(dir, "bad.md")).out).map((e) => [e.kind, e.line, e.column]), [["parse-error", 5, 3]]);
    assert.match(suiren("check", join(dir, "bad.md")).err, /bad\.md:5:3: Undefined lane alias 'Q'/);
  });

  it("gives errors no fixes, leaves the text output as it was, and says so in its help", () => {
    assert.match(suiren("--help").out, /--json +check: print the findings and their fixes as JSON/);
    assert.match(suiren("check", "--help").out, /\n {6}--json {13}Print the findings and their fixes as JSON on standard output\n/);
    writeFileSync(join(dir, "bad.swim"), "A = L\nQ: x\n");
    const errors = JSON.parse(suiren("check", "--json", join(dir, "bad.swim")).out);
    assert.deepStrictEqual(errors.map((e) => [e.kind, "fixes" in e]), [["parse-error", false]]);
    const text = suirenWith("A = L\nB = Unused\nA: x\n", "check", "-");
    assert.deepStrictEqual(text, {
      code: 1,
      out: "<stdin>: 1 warning, 2 notes",
      err: "<stdin>:2:1: warning: Lane B (Unused) has no steps\n<stdin>:3:1: note: Nothing leads to 'x' in lane A (L); mark a start as (Name)\n<stdin>:3:1: note: 'x' in lane A (L) leads nowhere; mark an end as ((Name))",
    });
  });
});

describe("cli: ids of steps (DD-130)", () => {
  const PLAIN = "swimlane\nA = L # 受付\nB = M\n\nA: x --> B: y\nB: y --> A: x\n";
  const SHORT = "swimlane\nids 2\nA = L # 受付\nB = M\n\nA@1: x --> B@2: y\n@2 --> @1\n";
  const LONG = "swimlane\nids 2\nA = L # 受付\nB = M\n\nA@1: x --> B@2: y\nB@2: y --> A@1: x\n";
  /** Runs `suiren ids`: its text on standard output as it is, its lines, its errors without the folder */
  const ids = (stdin, ...args) => {
    const written = [];
    const lines = [];
    const err = [];
    const code = run(["ids", ...args], { out: (l) => lines.push(l), err: (l) => err.push(l.replaceAll(`${dir}/`, "")), write: (t) => written.push(t), stdin: () => stdin ?? assert.fail("standard input was read") }, "9.9.9");
    return { code, text: written.join(""), lines: lines.map((l) => l.replaceAll(`${dir}/`, "")), err };
  };
  const file = (name, text) => {
    writeFileSync(join(dir, name), text);
    return join(dir, name);
  };

  it("prints the text of one file in the form asked for, byte for byte, and leaves the file", () => {
    const a = file("a.swim", PLAIN);
    assert.deepStrictEqual(ids(undefined, a), { code: 0, text: LONG, lines: [], err: [] });
    assert.deepStrictEqual(ids(undefined, a, "--add").text, LONG);
    assert.deepStrictEqual(ids(undefined, a, "--short").text, SHORT);
    assert.deepStrictEqual(ids(undefined, "--long", a).text, LONG);
    assert.strictEqual(readFileSync(a, "utf8"), PLAIN);
    assert.deepStrictEqual(ids(SHORT, "-", "--remove"), { code: 0, text: PLAIN, lines: [], err: ["<stdin>: 2 ids dropped"] });
    assert.deepStrictEqual(ids(PLAIN.replaceAll("\n", "\r\n"), "-", "--short").text, SHORT.replaceAll("\n", "\r\n"));
  });

  it("writes a file of more steps than one call takes arguments", () => {
    const steps = 150_000;
    const a = file("a.swim", `A = L\n${Array.from({ length: steps }, (_, i) => `A: s${i}\n`).join("")}`);
    const { code, text } = ids(undefined, a);
    assert.strictEqual(code, 0);
    assert.ok(text.endsWith(`A@${steps}: s${steps - 1}\n`));
  });

  it("writes files back with --write, and says what became of each", () => {
    const [a, b] = [file("a.swim", PLAIN), file("b.swim", SHORT)];
    assert.deepStrictEqual(ids(undefined, a, b, "--short", "--write"), { code: 0, text: "", lines: ["a.swim: updated", "b.swim: unchanged"], err: [] });
    assert.deepStrictEqual([readFileSync(a, "utf8"), readFileSync(b, "utf8")], [SHORT, SHORT]);
    assert.deepStrictEqual(ids(undefined, a, "--remove", "--write"), { code: 0, text: "", lines: ["a.swim: 2 ids dropped"], err: [] });
    assert.strictEqual(readFileSync(a, "utf8"), PLAIN);
  });

  it("tells with --check which files are in another form, and writes nothing", () => {
    const [a, b] = [file("a.swim", PLAIN), file("b.swim", SHORT)];
    assert.deepStrictEqual(ids(undefined, a, b, "--short", "--check"), { code: 1, text: "", lines: [], err: ["a.swim: not in the form of --short (run with --write to update)"] });
    assert.deepStrictEqual(ids(undefined, a, "--remove", "--check"), { code: 0, text: "", lines: [], err: [] });
    assert.strictEqual(ids(undefined, b, "--add", "--check").code, 0);
    assert.strictEqual(ids(PLAIN, "-", "--check").code, 1);
    assert.strictEqual(readFileSync(a, "utf8"), PLAIN);
  });

  it("turns every block of a Markdown file in its place, in lists and quotes too, and changes nothing else", () => {
    const inside = (text, before) => text.trimEnd().split("\n").map((l) => (l === "" ? before.trimEnd() : before + l)).join("\n");
    // The second block has no first line, the third begins with the ids and a blank line
    const headless = (text) => text.replace(/^swimlane\n/, "");
    const doc = (plain) =>
      [
        "# Doc: A: x --> B: y", "", "```swimlane one", ...(plain ? PLAIN : SHORT).trimEnd().split("\n"), "```", "",
        "1. item", "", "   ```swimlane", inside(headless(plain ? PLAIN : SHORT), "   "), "   ```", "",
        "> - quoted", ">", ">   ```swimlane", inside(headless(plain ? PLAIN : SHORT), ">   "), ">   ```", "",
        "```", "A: x --> B: y", "```", "", "```swimlane\nA = a\n```", "",
      ].join("\n");
    const expected = doc(false).replace("```swimlane\nA = a", "```swimlane\nids\nA = a");
    for (const end of ["\n", "\r\n"]) {
      const md = file("doc.md", doc(true).replaceAll("\n", end));
      assert.strictEqual(ids(undefined, md, "--short").text, expected.replaceAll("\n", end));
      assert.strictEqual(ids(undefined, md, "--short", "--write").code, 0);
      assert.deepStrictEqual(ids(undefined, md, "--remove", "--write").lines, ["doc.md: 6 ids dropped"]);
      assert.strictEqual(readFileSync(md, "utf8"), doc(true).replaceAll("\n", end));
    }
    // The line of the ids goes with the marks before it, also above a blank line without them
    const list = file("list.md", "- a\n\n  ```swimlane\n  ids 1\n\n  A = a\n  A@1: x\n  ```\n");
    assert.strictEqual(ids(undefined, list, "--remove").text, "- a\n\n  ```swimlane\n\n  A = a\n  A: x\n  ```\n");
  });

  it("gives the Markdown documents of the repository back", () => {
    for (const name of ["README.md", "docs/COOKBOOK.md", "docs/GUIDE.md", "examples/markdown/README.md"]) {
      const text = readFileSync(join(root, name), "utf8");
      const md = file("doc.md", text);
      for (const form of ["--short", "--long", "--short"]) assert.strictEqual(ids(undefined, md, form, "--write").code, 0);
      if (findSwimlaneBlocks(text).length > 0) assert.notStrictEqual(readFileSync(md, "utf8"), text);
      ids(undefined, md, "--remove", "--write");
      assert.strictEqual(readFileSync(md, "utf8"), text, name);
    }
  });

  it("reports errors at their places in the file, and writes no file of the run (DD-123)", () => {
    const text = "text\n\n- a\n\n  ```swimlane\n  A = a\n  ids\n  A: x --> @9\n  ```\n\n```swimlane\nA = a\nA: x\n```\n";
    const [md, b] = [file("doc.md", text), file("b.swim", PLAIN)];
    const r = ids(undefined, md, b, "--short", "--write");
    assert.strictEqual(r.code, 1);
    assert.match(r.err[0], /^doc\.md:8:12: No step has the id @9/);
    assert.deepStrictEqual([r.err.slice(1), r.lines], [["Nothing was written."], []]);
    assert.deepStrictEqual([readFileSync(md, "utf8"), readFileSync(b, "utf8")], [text, PLAIN]);
    assert.match(ids(undefined, md, "--locale", "ja").err[0], /^doc\.md:8:12: id が @9 のステップはありません/);
  });

  /** Every file under the folder, by its name, with its bytes */
  const snapshot = () => Object.fromEntries(readdirSync(dir).sort().map((f) => [f, statSync(join(dir, f)).isDirectory() ? "/" : readFileSync(join(dir, f)).toString("base64")]));

  it("reads every input before it writes or prints any: exit 2 for one that is not there, is a folder, or is not UTF-8 text (DD-123)", () => {
    const a = file("a.swim", PLAIN);
    file("sjis.swim", Buffer.concat([Buffer.from("A = "), Buffer.from([0x8e, 0xf3]), Buffer.from("\nA: x\n")]));
    mkdirSync(join(dir, "folder.swim"));
    const before = snapshot();
    for (const [name, en, ja] of [
      ["none.swim", "none.swim: no such file", "none.swim: ファイルがありません"],
      ["folder.swim", "folder.swim: a folder, not a file", "folder.swim: ファイルではなくフォルダーです"],
      ["sjis.swim", "sjis.swim:1: not UTF-8 text (Shift_JIS or another encoding?); save the file in UTF-8", "sjis.swim:1: UTF-8 のテキストではありません（Shift_JIS などの別の文字コードでは？）。UTF-8 で保存してください"],
    ]) {
      const other = join(dir, name);
      for (const args of [[a, other, "--write"], [other, a, "--write"], [a, other, "--check"], [other]]) {
        assert.deepStrictEqual(ids(undefined, ...args), { code: 2, text: "", lines: [], err: [en] }, args.join(" "));
        assert.deepStrictEqual(ids(undefined, ...args, "--locale", "ja").err, [ja], args.join(" "));
        assert.deepStrictEqual(snapshot(), before, args.join(" "));
      }
    }
  });

  it("writes no file when one has an error, whatever the order, and still compares the others with --check (DD-123)", () => {
    const [a, bad, c] = [file("a.swim", PLAIN), file("bad.swim", "A = L\nQ: x\n"), file("c.swim", SHORT)];
    // One block of the document can be turned, the other has an error
    const md = file("doc.md", "```swimlane\nA = L\nA: x\n```\n\n```swimlane\nA = L\nQ: x\n```\n");
    const before = snapshot();
    const [atBad, atMd] = ["bad.swim:2:1: Undefined lane alias 'Q' in node 'Q: x'", "doc.md:8:1: Undefined lane alias 'Q' in node 'Q: x'"];
    for (const [args, err] of [
      [[a, bad], [atBad, "Nothing was written."]],
      [[bad, a], [atBad, "Nothing was written."]],
      [[a, md, bad], [atMd, atBad, "Nothing was written."]],
      // Nothing was there to write
      [[c, bad], [atBad]],
    ]) {
      assert.deepStrictEqual(ids(undefined, ...args, "--short", "--write"), { code: 1, text: "", lines: [], err });
      assert.deepStrictEqual(snapshot(), before);
    }
    assert.strictEqual(ids(undefined, a, bad, "--short", "--write", "--locale", "ja").err.at(-1), "どのファイルも書いていません。");
    assert.deepStrictEqual(ids(undefined, bad, a, c, "--short", "--check"), { code: 1, text: "", lines: [], err: [atBad, "a.swim: not in the form of --short (run with --write to update)"] });
    assert.deepStrictEqual(ids(undefined, bad), { code: 1, text: "", lines: [], err: [atBad] });
    assert.deepStrictEqual(snapshot(), before);
  });

  it("puts the files in place whole and together: a failure while writing leaves every one as it was (DD-123)", () => {
    const [a, b] = [file("a.swim", PLAIN), file("b.swim", PLAIN)];
    chmodSync(a, 0o640);
    symlinkSync("b.swim", join(dir, "link.swim"));
    // Every temporary name tried for the second file is taken: its writing fails after the first one's
    const taken = Array.from({ length: 1000 }, (_, i) => file(`.suiren-${process.pid}-${i + 1}.tmp`, "left"));
    const r = ids(undefined, a, join(dir, "link.swim"), "--short", "--write");
    assert.deepStrictEqual([r.code, r.lines, r.err], [2, [], ["link.swim: cannot be written: EEXIST", "Nothing was written."]]);
    assert.deepStrictEqual([readFileSync(a, "utf8"), readFileSync(b, "utf8")], [PLAIN, PLAIN]);
    assert.ok(taken.every((path) => existsSync(path) && readFileSync(path, "utf8") === "left"), "what was there is left alone");
    assert.strictEqual(readdirSync(dir).length, 3 + taken.length);
    for (const path of taken) rmSync(path);
    assert.deepStrictEqual(ids(undefined, a, join(dir, "link.swim"), "--short", "--write"), { code: 0, text: "", lines: ["a.swim: updated", "link.swim: updated"], err: [] });
    assert.deepStrictEqual([readFileSync(a, "utf8"), readFileSync(b, "utf8")], [SHORT, SHORT]);
    assert.strictEqual(statSync(a).mode & 0o777, 0o640);
    assert.ok(lstatSync(join(dir, "link.swim")).isSymbolicLink());
    assert.deepStrictEqual(readdirSync(dir).sort(), ["a.swim", "b.swim", "link.swim"]);
  });

  it("tells of a file given twice once, and reads .markdown files as Markdown (DD-123)", () => {
    const a = file("a.swim", PLAIN);
    assert.deepStrictEqual(ids(undefined, a, `${dir}/./a.swim`, "--short", "--write"), { code: 0, text: "", lines: ["a.swim: updated"], err: [] });
    assert.strictEqual(readFileSync(a, "utf8"), SHORT);
    const md = file("doc.markdown", "# Doc\n\n```swimlane\nA = L\nA: x\n```\n");
    assert.deepStrictEqual(ids(undefined, md), { code: 0, text: "# Doc\n\n```swimlane\nids 1\nA = L\nA@1: x\n```\n", lines: [], err: [] });
  });

  it("is used wrongly with two forms, several files to print, no file, --write and --check, or options of others", () => {
    const [a, b] = [file("a.swim", PLAIN), file("b.swim", PLAIN)];
    for (const [args, message] of [
      [[a, "--short", "--long"], /^ids writes one form: --short or --long\nRun 'suiren ids --help'/],
      [[a, b], /^ids prints the text of one file, and 2 are given; use --write or --check\n/],
      [[], /^ids takes diagrams/],
      [[a, "--write", "--check"], /^--check writes nothing/],
      [["-", "--write"], /^--write writes back to a file/],
      [["-", "-", "--check"], /is read once/],
      [[a, "--strict"], /^--strict does not apply to ids; it applies to check\n/],
    ]) {
      const r = ids(undefined, ...args);
      assert.strictEqual(r.code, 2, args.join(" "));
      assert.match(r.err[0], message);
    }
    assert.match(suiren(a, "--short").err, /^--short does not apply to a render; it applies to ids\n/);
    assert.match(suiren("ids", "--help").out, /^Usage: suiren ids [\s\S]*--short +ids: the name at a step's first place/);
  });
});

describe("cli: the guide (DD-087)", () => {
  const guide = readFileSync(join(root, "docs/llms.txt"), "utf8");

  /** Runs the CLI in-process, with what it writes as it is */
  const run1 = (...args) => {
    const written = [];
    const err = [];
    const code = run(args, { out: (l) => written.push(`${l}\n`), err: (l) => err.push(l), write: (t) => written.push(t) }, "9.9.9");
    return { code, out: written.join(""), err: err.join("\n") };
  };

  it("prints the guide byte for byte and exits 0, also as a program from another folder", () => {
    assert.deepStrictEqual(run1("guide"), { code: 0, out: guide, err: "" });
    const printed = execFileSync(process.execPath, [cli, "guide"], { cwd: dir });
    assert.ok(printed.equals(readFileSync(join(root, "docs/llms.txt"))), "the program's output is the file");
  });

  it("is named first in the help, with what an agent gets from it", () => {
    const help = suiren("--help").out;
    assert.match(help, /^Usage:\n  suiren guide +Print the guide to writing diagrams, for language models\s+and people \(start here\)\n/);
    assert.match(suiren("guide", "--help").out, /^Usage: suiren guide\n\nPrint the guide to writing diagrams, for language models and people: the grammar,\s+the rules, the common mistakes, and how to check and fix a diagram\./);
  });

  it("takes no files and no options, and a file of that name is rendered as ./guide", () => {
    for (const args of [["guide", "flow.swim"], ["guide", "-"], ["guide", "--json"], ["guide", "--strict"], ["guide", "-o", "x.svg"], ["guide", "--watch"], ["guide", "--theme", "dark"], ["guide", "--check"]]) {
      const r = run1(...args);
      assert.deepStrictEqual([r.code, r.out], [2, ""], args.join(" "));
      assert.strictEqual(r.err, "guide takes no files and no options\nRun 'suiren guide --help' for its options and an example.", args.join(" "));
    }
    // --help and --version answer as for any command
    assert.match(run1("guide", "--help").out, /^Usage: suiren guide\n/);
    assert.strictEqual(run1("guide", "-v").out, "9.9.9\n");
    // As a program with --watch: a usage error that watches nothing and ends
    assert.throws(() => execFileSync(process.execPath, [cli, "guide", "--watch"], { cwd: dir, stdio: "pipe", timeout: 10000 }), (e) => e.status === 2);
    writeFileSync(join(dir, "guide"), SWIM);
    execFileSync(process.execPath, [cli, "./guide"], { cwd: dir, stdio: "pipe" });
    assert.match(readFileSync(join(dir, "guide.svg"), "utf8"), /^<svg /);
    assert.strictEqual(execFileSync(process.execPath, [cli, "guide"], { cwd: dir, encoding: "utf8" }), guide);
  });

  it("reads the guide beside its own code, and names the path and the address on GitHub when it is missing", () => {
    // A copy of the built command line without the document, as a broken installation has it
    const copy = join(dir, "package");
    cpSync(join(root, "dist"), join(copy, "dist"), { recursive: true });
    cpSync(join(root, "package.json"), join(copy, "package.json"));
    // The copy is not the code under test: its coverage would count as files of their own.
    // Node puts a missing NODE_V8_COVERAGE back into a child's environment; an empty one turns it off
    const env = { ...process.env, NODE_V8_COVERAGE: "" };
    let failure;
    try {
      execFileSync(process.execPath, [join(copy, "dist/cli.js"), "guide"], { cwd: root, env, stdio: "pipe" });
    } catch (e) {
      failure = e;
    }
    assert.ok(failure, "exits with an error");
    assert.strictEqual(failure.status, 1);
    assert.strictEqual(failure.stdout.toString(), "");
    const url = "https://github.com/uminekokenimu/suiren/blob/main/docs/llms.txt";
    assert.strictEqual(failure.stderr.toString(), `${join(copy, "docs", "llms.txt")}: the guide is missing from this installation; read it at ${url}\n`);
    assert.ok(existsSync(join(root, url.slice(url.indexOf("/main/") + 6))), "the address names the guide of the repository");
    // With a document beside it, that document is printed, not the repository's
    mkdirSync(join(copy, "docs"));
    writeFileSync(join(copy, "docs", "llms.txt"), "# Another guide\r\nwithout a line end at the end");
    assert.strictEqual(execFileSync(process.execPath, [join(copy, "dist/cli.js"), "guide"], { cwd: root, env, encoding: "utf8" }), "# Another guide\r\nwithout a line end at the end");
  });
});

describe("cli: diff (DD-090)", () => {
  const OLD = "title Flow\nA = One\nB = Two\nA: (S) --> A: Draft --> B: Check --> A: ((E))\n";
  const NEW = "title Flow\nA = One\nB = Two\nA: (S) --> A: Draft --> B: Review --> A: ((E))\nnote A: Draft = Short\n";
  const write = () => {
    writeFileSync(join(dir, "old.swim"), OLD);
    writeFileSync(join(dir, "new.swim"), NEW);
  };

  it("draws the SVG on standard output and the changes on standard error, and exits 0", async () => {
    write();
    const r = suiren("diff", join(dir, "old.swim"), join(dir, "new.swim"));
    assert.strictEqual(r.code, 0);
    const { renderDiff } = await import("../dist/index.js");
    assert.strictEqual(r.out, renderDiff(OLD, NEW, { theme: "auto", title: "new" }).trimEnd());
    assert.match(r.out, /suiren-theme-auto/);
    const lines = r.err.split("\n");
    assert.strictEqual(lines[0], "7 changes: 1 step added, 1 step removed, 1 step changed, 2 arrows added, 2 arrows removed.");
    assert.ok(lines.includes(`${join(dir, "new.swim")}:4:12: changed step A: Draft (note)`), r.err);
    assert.ok(lines.includes(`${join(dir, "old.swim")}:4:25: removed step B: Check`), r.err);
    // The options of a render apply, the summary in Japanese with --locale ja
    const ja = suiren("diff", "--theme", "dark", "--horizontal", "--locale", "ja", join(dir, "old.swim"), join(dir, "new.swim"));
    assert.strictEqual(ja.out, renderDiff(OLD, NEW, { theme: "dark", orientation: "horizontal", locale: "ja", title: "new" }).trimEnd());
    assert.match(ja.err, /^変更 7 件：/);
    // No difference: the new version's drawing, and the summary says so; still exit 0
    const same = suiren("diff", join(dir, "new.swim"), join(dir, "new.swim"));
    assert.strictEqual(same.code, 0);
    assert.strictEqual(same.err, "No changes.");
    const { render } = await import("../dist/index.js");
    assert.strictEqual(same.out, render(NEW, { theme: "auto", title: "new" }).trimEnd());
  });

  it("writes the SVG with --out, and the changes as JSON with --json", () => {
    write();
    const out = join(dir, "sub", "changes.svg");
    const r = suiren("diff", join(dir, "old.swim"), join(dir, "new.swim"), "--out", out);
    assert.strictEqual(r.code, 0);
    assert.strictEqual(r.out, `wrote ${out}`);
    assert.match(readFileSync(out, "utf8"), /^<svg[\s\S]*suiren-change-added/);
    const json = suiren("diff", "--json", join(dir, "old.swim"), join(dir, "new.swim"));
    assert.strictEqual(json.code, 0);
    assert.strictEqual(json.err, "");
    const data = JSON.parse(json.out);
    assert.deepStrictEqual(Object.keys(data), ["old", "new", "same", "lanes", "steps", "arrows", "other"]);
    assert.strictEqual(data.new, join(dir, "new.swim"));
    assert.deepStrictEqual(data.steps.map((s) => `${s.change} ${s.id}`), ["changed A:Draft", "removed B:Check", "added B:Review"]);
    assert.deepStrictEqual(data.steps[1].place, { version: "old", line: 4, column: 25 });
  });

  it("reads one of the two from standard input", () => {
    write();
    const piped = suirenWith(OLD, "diff", "-", join(dir, "new.swim"));
    assert.strictEqual(piped.code, 0);
    assert.match(piped.err, /^<stdin>:4:25: removed step B: Check$/m);
    assert.match(piped.out, /<title id="[^"]+">Changes to Flow<\/title>/);
    // Named after the new version's file, else the old one's, where the source has no title line
    const untitled = suirenWith("A = L\nA: X", "diff", "-", join(dir, "new.swim"));
    writeFileSync(join(dir, "plain.swim"), "A = L\nA: Y");
    assert.match(suirenWith("A = L\nA: X", "diff", "-", join(dir, "plain.swim")).out, /<title id="[^"]+">Changes to plain<\/title>/);
    assert.match(suirenWith("A = L\nA: X", "diff", join(dir, "plain.swim"), "-").out, /<title id="[^"]+">Changes to plain<\/title>/);
    assert.match(untitled.out, /Changes to Flow/);
    const other = suirenWith(NEW, "diff", join(dir, "old.swim"), "-", "--json");
    assert.strictEqual(JSON.parse(other.out).new, "<stdin>");
    // As a program, through a pipe
    const text = execFileSync("node", [cli, "diff", "-", join(dir, "new.swim"), "--json"], { input: OLD, encoding: "utf8" });
    assert.strictEqual(JSON.parse(text).old, "<stdin>");
  });

  it("reports an input that cannot be read or does not parse as a render does, in the file it is in", () => {
    write();
    writeFileSync(join(dir, "bad.swim"), "A = One\nA: X -->\n");
    const missing = suiren("diff", join(dir, "missing.swim"), join(dir, "new.swim"));
    assert.strictEqual(missing.code, 2);
    assert.strictEqual(missing.err, `${join(dir, "missing.swim")}: no such file`);
    assert.strictEqual(missing.out, "");
    const bad = suiren("diff", join(dir, "old.swim"), join(dir, "bad.swim"));
    assert.strictEqual(bad.code, 1);
    assert.match(bad.err, new RegExp(`^${join(dir, "bad.swim").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:2:\\d+: `));
    const badOld = suiren("diff", "--json", join(dir, "bad.swim"), join(dir, "new.swim"));
    assert.strictEqual(badOld.code, 1);
    const error = JSON.parse(badOld.out);
    assert.strictEqual(error.file, join(dir, "bad.swim"));
    assert.strictEqual(error.line, 2);
    assert.ok(error.error.length > 0);
    assert.deepStrictEqual(suiren("diff", "--json", join(dir, "nope.swim"), join(dir, "new.swim")), { code: 2, out: "", err: `${join(dir, "nope.swim")}: no such file` });
  });

  it("is used wrongly without two diagrams, with flags of other commands, and with standard input twice", () => {
    for (const args of [["diff"], ["diff", "a.swim"], ["diff", "a.swim", "b.swim", "c.swim"], ["diff", "a.swim", "b.swim", "--check"], ["diff", "a.swim", "b.swim", "--watch"], ["diff", "a.swim", "b.swim", "--json", "--out", "x.json"], ["diff", "a.swim", "b.swim", "--dir", "d"]]) {
      const r = suiren(...args);
      assert.strictEqual(r.code, 2, args.join(" "));
      assert.strictEqual(r.out, "");
      assert.match(r.err, /\nRun 'suiren diff --help' for its options and an example\.$/);
    }
    assert.match(suiren("diff", "a.swim").err, /^diff takes two diagrams: the old version, then the new one\n/);
    assert.match(suiren("diff", "a.swim", "b.swim", "--check").err, /^--check does not apply to diff; it applies to a render, markdown, and ids\n/);
    assert.match(suiren("diff", "a.swim", "b.swim", "--json", "--out", "x").err, /^--out does not apply to diff --json\n/);
    assert.strictEqual(suirenWith(OLD, "diff", "-", "-").code, 2);
    assert.match(suiren("--help").out, /\n  suiren diff <old\.swim> <new\.swim> {8}Draw what changed/);
  });
});

describe("cli: check --lane-swap (DD-132)", () => {
  const FLOW = "C = Customer\nW = Warehouse\nS = Sales\nC: (Order) --> S: Confirm --> W: Pick --> W: Pack --> W: Ship --> C: ((Receive))\nS: Confirm --> C: Pay --> S: ((Close))\n";

  it("notes the swap of two lanes only with the flag, with its fix in the file's places", () => {
    const file = join(dir, "swap.md");
    writeFileSync(file, `# Doc\n\n\`\`\`swimlane\n${FLOW}\`\`\`\n`);
    assert.deepStrictEqual([suiren("check", file).out, suiren("check", file).err], [`${file}: 0 warnings, 0 notes`, ""]);
    const r = suiren("check", "--lane-swap", file);
    assert.strictEqual(r.code, 0);
    assert.match(r.err, /swap\.md:5:1: note: Swapping the lanes 'Warehouse' and 'Sales' leaves 0 crossings/);
    assert.strictEqual(suiren("check", "--lane-swap", "--strict", file).code, 1);
    const [finding] = JSON.parse(suiren("check", "--lane-swap", "--json", file).out);
    assert.strictEqual(finding.kind, "lane-swap");
    const after = applyEdits(readFileSync(file, "utf8"), finding.fixes[0].edits);
    assert.match(after, /C = Customer\nS = Sales\nW = Warehouse\nC: /);
  });

  it("looks for no swap when an input cannot be read: exit 2 and no result of the others, also as JSON (DD-123)", () => {
    const [file, none] = [join(dir, "swap.swim"), join(dir, "none.swim")];
    writeFileSync(file, FLOW);
    for (const json of [[], ["--json"]]) assert.deepStrictEqual(suiren("check", "--lane-swap", ...json, file, none), { code: 2, out: "", err: `${none}: no such file` });
  });
});

describe("cli: the help of each command and usage errors (DD-102)", () => {
  /** A value for each option that takes one */
  const VALUES = { out: "x.svg", dir: "d", theme: "dark", "lane-order": "auto", "font-size": "12", "font-family": "Arial", "text-width-scale": "1", mode: "screen", "max-width": "500", "wrap-width": "100", "packed-groups": "side", locale: "ja" };
  const FLAGS = ["out", "dir", "check", "strict", "json", "lane-swap", "add", "short", "long", "remove", "write", "watch", "theme", "lane-order", "interactive", "font-size", "font-family", "text-width-scale", "mode", "even-rows", "uniform", "max-width", "wrap-width", "staircase", "packed-groups", "horizontal", "numbered", "locale"];
  /** Each command with the arguments it needs, all of files that are not there */
  const COMMANDS = { render: ["none.swim"], markdown: ["markdown", "none.md"], check: ["check", "none.swim"], diff: ["diff", "none.swim", "none2.swim"], ids: ["ids", "none.swim"], guide: ["guide"] };
  /** The options that each command takes: what the guide says */
  const DRAWING = ["theme", "lane-order", "interactive", "font-size", "font-family", "text-width-scale", "mode", "even-rows", "uniform", "max-width", "wrap-width", "staircase", "packed-groups", "horizontal", "numbered", "locale"];
  const TAKES = {
    render: ["out", "check", "watch", ...DRAWING],
    markdown: ["dir", "check", "watch", ...DRAWING],
    check: ["strict", "json", "lane-swap", "watch", "locale"],
    diff: ["out", "json", ...DRAWING],
    ids: ["add", "short", "long", "remove", "write", "check", "locale"],
    guide: [],
  };

  it("refuses every option that does not apply to a command, in a line that says where it applies, and takes the others", () => {
    for (const [command, args] of Object.entries(COMMANDS)) {
      for (const flag of FLAGS) {
        const given = [...args, `--${flag}`, ...(flag in VALUES ? [VALUES[flag]] : [])];
        const r = suiren(...given);
        const where = command === "render" ? "a render" : command;
        if (TAKES[command].includes(flag)) {
          // Taken: the run gets as far as its inputs, which are not there (DD-123)
          assert.doesNotMatch(r.err, /does not apply|no files and no options/, given.join(" "));
          assert.match(r.err, /^none2?\.(swim|md): (no such file|ファイルがありません)$/m, given.join(" "));
        } else {
          assert.strictEqual(r.code, 2, given.join(" "));
          assert.strictEqual(r.out, "");
          const takers = Object.keys(TAKES).filter((c) => TAKES[c].includes(flag)).map((c) => (c === "render" ? "a render" : c));
          const list = takers.length === 1 ? takers[0] : `${takers.slice(0, -1).join(", ")}${takers.length > 2 ? "," : ""} and ${takers.at(-1)}`;
          const reason = command === "guide" ? "guide takes no files and no options" : command === "markdown" && flag === "out" ? "--out does not apply to markdown; use --dir for the image folder" : `--${flag} does not apply to ${where}; it applies to ${list}`;
          const help = command === "render" ? "Run 'suiren --help' for the commands and their options." : `Run 'suiren ${command} --help' for its options and an example.`;
          assert.strictEqual(r.err, `${reason}\n${help}`, given.join(" "));
        }
      }
    }
  });

  it("gives each command a short help of its own: its usage, the options it takes, an example", () => {
    for (const command of Object.keys(COMMANDS).filter((c) => c !== "render")) {
      const r = suiren(command, "--help");
      assert.deepStrictEqual([r.code, r.err], [0, ""], command);
      assert.match(r.out, new RegExp(`^Usage: suiren ${command}( |\\n)`));
      assert.ok(r.out.split("\n").length <= 25, `${command}: ${r.out.split("\n").length} lines`);
      const options = r.out.slice(r.out.indexOf("\nOptions:\n"), r.out.indexOf("\nExample:\n"));
      const shown = [...new Set([...options.matchAll(/(?<![\w-])--([a-z][a-z-]*)/g)].map((m) => m[1]))].filter((f) => f !== "help").sort();
      // Every option a command takes is in its help, --locale of check too: its findings follow the locale (DD-106)
      assert.deepStrictEqual(shown, [...TAKES[command]].sort(), command);
      assert.match(r.out, new RegExp(`\\nExample:\\n  .*suiren ${command}\\b.*$`));
    }
    // A render's options and every command are in the help of suiren itself
    for (const args of [["--help"], ["x.swim", "--help"], ["-h"]]) assert.match(suiren(...args).out, /^Usage:\n[\s\S]*Run 'suiren <command> --help' for the options of one command and an example\.\n\nOptions:\n/);
  });

  it("says what is wrong in a line, and where the help is, without the help itself", () => {
    const cases = [
      [[], 'no diagram to render: name .swim files, or "-" for standard input', "suiren --help"],
      [["--bogus"], "unknown option --bogus", "suiren --help"],
      [["check", "x.swim", "--bogus"], "unknown option --bogus", "suiren check --help"],
      [["check", "x.swim", "-o"], "Option '-o, --out <value>' argument missing", "suiren check --help"],
      [["check", "x.swim", "--locale", "fr"], "--locale must be en or ja", "suiren check --help"],
      [["x.swim", "--json"], "--json does not apply to a render; it applies to check and diff", "suiren --help"],
      [["markdown"], "markdown takes Markdown files", "suiren markdown --help"],
      [["check"], 'check takes diagrams: .swim or .md files, or "-" for standard input', "suiren check --help"],
    ];
    for (const [args, reason, help] of cases) {
      const r = suiren(...args);
      assert.deepStrictEqual([r.code, r.out], [2, ""], args.join(" "));
      assert.match(r.err, new RegExp(`^${reason.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\nRun '${help.replace(/ /g, " ")}' for [^\\n]+\\.$`), args.join(" "));
    }
  });
});

describe("cli: the summary of a check counts what stopped it (DD-102)", () => {
  it("counts a parse error, in a .swim file and in Markdown", () => {
    writeFileSync(join(dir, "bad.swim"), "A = L\nfoo bar\n");
    writeFileSync(join(dir, "doc.md"), "# Doc\n\n```swimlane\nA = L\nfoo bar\n```\n\n```swimlane\nA = L\nB = Unused\nX: y\n```\n\n```swimlane\nA = L\nB = Unused\nA: (S) --> A: ((E))\n```\n");
    const r = suiren("check", join(dir, "bad.swim"), join(dir, "doc.md"));
    assert.strictEqual(r.code, 1);
    assert.deepStrictEqual(r.out.split("\n"), [`${join(dir, "bad.swim")}: 1 error, 0 warnings, 0 notes`, `${join(dir, "doc.md")}: 2 errors, 1 warning, 0 notes`]);
    assert.match(r.err, /bad\.swim:2:1: Invalid syntax: 'foo bar'/);
    // Without an error the summary is as it was
    assert.strictEqual(suirenWith("A = L\nA: (S) --> A: ((E))\n", "check", "-").out, "<stdin>: 0 warnings, 0 notes");
  });
});

describe("cli: standard output as --out -, and drawings that would land in one file (DD-115)", () => {
  const USAGE_LINE = (command) => (command === undefined ? "Run 'suiren --help' for the commands and their options." : `Run 'suiren ${command} --help' for its options and an example.`);

  it("writes the drawing of one file to standard output with --out -, and no file named -", () => {
    writeFileSync(join(dir, "flow.swim"), SWIM);
    const r = suiren(join(dir, "flow.swim"), "-o", "-");
    assert.deepStrictEqual([r.code, r.err], [0, ""]);
    assert.match(r.out, /^<svg [\s\S]*<\/svg>$/);
    assert.match(r.out, /<title id="[^"]+">flow<\/title>/);
    assert.ok(!existsSync("-") && !existsSync(join(dir, "-")));
    // Standard input too, as without --out; and as a program
    assert.strictEqual(suirenWith(SWIM, "-", "--out", "-").out, suirenWith(SWIM, "-").out);
    assert.match(execFileSync(process.execPath, [cli, "flow.swim", "-o", "-"], { cwd: dir, encoding: "utf8" }), /^<svg /);
    assert.ok(!existsSync(join(dir, "-")));
  });

  it("refuses --out - with several inputs, with --check, and --dir - for Markdown, before anything is written", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    writeFileSync(join(dir, "b.swim"), SWIM);
    const cases = [
      [[join(dir, "a.swim"), join(dir, "b.swim"), "-o", "-"], "--out - (standard output) holds one drawing, and 2 inputs are given; name a folder", undefined],
      [[join(dir, "a.swim"), "-o", "-", "--check"], "--check compares files, and standard output is none; name the file with --out", undefined],
      [["-", "--check"], "--check compares files, and standard output is none; name the file with --out", undefined],
      [["markdown", join(dir, "doc.md"), "--dir", "-"], "--dir - would put the drawings of every block on standard output; name a folder", "markdown"],
    ];
    for (const [args, reason, command] of cases) {
      const r = suirenWith(SWIM, ...args);
      assert.deepStrictEqual(r, { code: 2, out: "", err: `${reason}\n${USAGE_LINE(command)}` }, args.join(" "));
    }
    assert.deepStrictEqual(readdirSync(dir).sort(), ["a.swim", "b.swim"]);
  });

  it("draws a diff on standard output with --out -, also with --json", () => {
    writeFileSync(join(dir, "old.swim"), SWIM);
    writeFileSync(join(dir, "new.swim"), `${SWIM}S: Ship --> A: Paid\n`);
    const plain = suiren("diff", join(dir, "old.swim"), join(dir, "new.swim"));
    const dashed = suiren("diff", join(dir, "old.swim"), join(dir, "new.swim"), "-o", "-");
    assert.deepStrictEqual(dashed, plain);
    assert.match(dashed.out, /^<svg /);
    const json = suiren("diff", "--json", join(dir, "old.swim"), join(dir, "new.swim"), "-o", "-");
    assert.deepStrictEqual(json, suiren("diff", "--json", join(dir, "old.swim"), join(dir, "new.swim")));
    assert.ok(!existsSync(join(dir, "-")) && !existsSync("-"));
  });

  it("refuses two inputs whose drawings would land in one file, naming both, before anything is written", () => {
    mkdirSync(join(dir, "a"));
    mkdirSync(join(dir, "b"));
    for (const file of ["a/x.swim", "b/x.swim", "a/x.txt", "stdin.swim"]) writeFileSync(join(dir, file), SWIM);
    const out = join(dir, "out");
    const cases = [
      [[join(dir, "a/x.swim"), join(dir, "b/x.swim"), "-o", out], `${join(dir, "a/x.swim")} and ${join(dir, "b/x.swim")} would both be written to ${join(out, "x.svg")}`],
      [[join(dir, "a/x.swim"), join(dir, "a/x.txt")], `${join(dir, "a/x.swim")} and ${join(dir, "a/x.txt")} would both be written to ${join(dir, "a/x.svg")}`],
      [["-", join(dir, "stdin.swim"), "-o", out], `<stdin> and ${join(dir, "stdin.swim")} would both be written to ${join(out, "stdin.svg")}`],
    ];
    for (const [args, reason] of cases) {
      const r = suirenWith(SWIM, ...args);
      assert.deepStrictEqual(r, { code: 2, out: "", err: `${reason}; render them into different folders, or one at a time\n${USAGE_LINE()}` }, args.join(" "));
    }
    assert.ok(!existsSync(out) && !existsSync(join(dir, "a/x.svg")));
    // The same file twice is no clash, and other names go into one folder
    assert.strictEqual(suiren(join(dir, "a/x.swim"), join(dir, "a/x.swim"), "-o", out).code, 0);
    assert.strictEqual(suiren(join(dir, "a/x.swim"), join(dir, "stdin.swim"), "-o", out).code, 0);
    assert.deepStrictEqual(readdirSync(out).sort(), ["stdin.svg", "x.svg"]);
  });
});

describe("cli: every input read and judged before anything is written (DD-123)", () => {
  /** "A = 受付" and a step, in Shift_JIS: the bytes of a file saved in another encoding */
  const SJIS = Buffer.concat([Buffer.from("A = "), Buffer.from([0x8e, 0xf3, 0x95, 0x74]), Buffer.from("\nA: x\n")]);
  /** Every file under the folder, by its path from it, with its bytes */
  const snapshot = (folder = dir) => Object.fromEntries(readdirSync(folder, { recursive: true }).sort().map((f) => [f, statSync(join(folder, f)).isDirectory() ? "/" : readFileSync(join(folder, f)).toString("base64")]));
  /** Runs the built program as a person does, in the folder */
  const program = (...args) => spawnSync("node", [cli, ...args], { cwd: dir, encoding: "utf8", timeout: 10000 });

  it("refuses an output that is an input, by any spelling or through a link, and leaves the input as it was (fault 1)", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    writeFileSync(join(dir, "b.swim"), SWIM);
    symlinkSync("a.swim", join(dir, "link.swim"));
    const before = snapshot();
    for (const [args, input] of [
      [["a.swim", "-o", "a.swim"], "a.swim"],
      [["a.swim", "-o", "./nowhere/../a.swim"], "a.swim"],
      [["a.swim", "-o", "link.swim"], "a.swim"],
      [["link.swim", "-o", "a.swim"], "link.swim"],
      [["diff", "a.swim", "b.swim", "-o", "b.swim"], "b.swim"],
    ]) {
      const r = program(...args);
      assert.strictEqual(r.status, 2, args.join(" "));
      assert.strictEqual(r.stderr, `${args.at(-1)}: the same file as the input ${input}, which writing it would destroy; name another output\nNothing was written.\n`, args.join(" "));
      assert.deepStrictEqual(snapshot(), before, args.join(" "));
    }
    // The drawing of one input over another input of the run, through a link in the folder
    mkdirSync(join(dir, "out"));
    symlinkSync("../b.swim", join(dir, "out", "a.svg"));
    const r = program("a.swim", "b.swim", "-o", "out");
    assert.strictEqual(r.status, 2);
    assert.match(r.stderr, /^out\/a\.svg: the same file as the input b\.swim/);
    assert.strictEqual(readFileSync(join(dir, "b.swim"), "utf8"), SWIM);
    assert.ok(!existsSync(join(dir, "out", "b.svg")));
  });

  it("refuses an input that is not UTF-8 text, naming the file and the line, in every command that reads one (fault 2)", () => {
    writeFileSync(join(dir, "sjis.swim"), SJIS);
    writeFileSync(join(dir, "late.swim"), Buffer.concat([Buffer.from("A = L\n"), SJIS]));
    writeFileSync(join(dir, "ok.swim"), SWIM);
    writeFileSync(join(dir, "sjis.md"), Buffer.concat([Buffer.from("```swimlane\n"), SJIS, Buffer.from("```\n")]));
    const message = "not UTF-8 text (Shift_JIS or another encoding?); save the file in UTF-8";
    const before = snapshot();
    for (const args of [["sjis.swim"], ["check", "sjis.swim"], ["diff", "ok.swim", "sjis.swim"], ["markdown", "sjis.md"], ["ok.swim", "sjis.swim", "-o", "out"]]) {
      const r = program(...args);
      assert.strictEqual(r.status, 2, args.join(" "));
      assert.strictEqual(r.stderr, `${args.find((a) => a.startsWith("sjis"))}:${args.includes("sjis.md") ? 2 : 1}: ${message}\n`, args.join(" "));
      assert.strictEqual(r.stdout, "");
    }
    assert.strictEqual(program("check", "late.swim").stderr, `late.swim:2: ${message}\n`);
    assert.deepStrictEqual(snapshot(), before);
    // Standard input, as a pipe gives it
    const piped = spawnSync("node", [cli, "-"], { input: SJIS, encoding: "utf8" });
    assert.deepStrictEqual([piped.status, piped.stdout, piped.stderr], [2, "", `<stdin>:1: ${message}\n`]);
  });

  it("reads a byte order mark and CRLF line ends as before", () => {
    mkdirSync(join(dir, "plain"));
    mkdirSync(join(dir, "marked"));
    writeFileSync(join(dir, "plain", "flow.swim"), SWIM);
    writeFileSync(join(dir, "marked", "flow.swim"), "\uFEFF" + SWIM.replace(/\n/g, "\r\n"));
    assert.strictEqual(suiren(join(dir, "plain", "flow.swim")).code, 0);
    assert.strictEqual(suiren(join(dir, "marked", "flow.swim")).code, 0);
    assert.strictEqual(readFileSync(join(dir, "marked", "flow.svg"), "utf8"), readFileSync(join(dir, "plain", "flow.svg"), "utf8"));
    assert.strictEqual(suiren("check", join(dir, "marked", "flow.swim")).code, 0);
    // A Markdown document keeps its mark and its line ends
    writeFileSync(join(dir, "doc.md"), "\uFEFF# Doc\r\n\r\n```swimlane\r\nA = L\r\nA: x\r\n```\r\n");
    assert.strictEqual(suiren("markdown", join(dir, "doc.md")).code, 0);
    assert.match(readFileSync(join(dir, "doc.md"), "utf8"), /^\uFEFF# Doc\r\n\r\n```swimlane\r\n[^]*\r\n<!-- suiren:begin doc-1 -->\r\n/);
  });

  it("exits 2 for an input that is not there, in every command, in the language of --locale, and names the commands after a word (fault 3)", () => {
    writeFileSync(join(dir, "ok.swim"), SWIM);
    for (const args of [["x.swim"], ["markdown", "x.md"], ["check", "x.swim"], ["check", "--json", "x.swim"], ["diff", "ok.swim", "x.swim"], ["diff", "--json", "x.swim", "ok.swim"]]) {
      const r = program(...args);
      assert.deepStrictEqual([r.status, r.stdout, r.stderr], [2, "", `${args.find((a) => a.startsWith("x."))}: no such file\n`], args.join(" "));
      assert.strictEqual(program(...args, "--locale", "ja").stderr, `${args.find((a) => a.startsWith("x."))}: ファイルがありません\n`, args.join(" "));
    }
    // A folder is no input either
    mkdirSync(join(dir, "folder.swim"));
    assert.deepStrictEqual([program("check", "folder.swim").status, program("check", "folder.swim").stderr], [2, "folder.swim: a folder, not a file\n"]);
    // A misspelt command is a file that is not there: the commands are named
    const typo = program("rendr", "ok.swim");
    assert.strictEqual(typo.status, 2);
    assert.strictEqual(typo.stderr, "rendr: no such file, and no command has this name (the commands are markdown, check, diff, ids, guide; a render takes its .swim files without a command)\n");
  });

  it("writes nothing when the run fails: an input missing, a word that is no command, a diagram with an error (fault 4)", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    writeFileSync(join(dir, "bad.swim"), "A = L\nQ: x\n");
    const before = snapshot();
    assert.strictEqual(program("a.swim", "missing.swim").status, 2);
    assert.strictEqual(program("rendr", "a.swim").status, 2);
    const bad = program("a.swim", "bad.swim");
    assert.strictEqual(bad.status, 1);
    assert.strictEqual(bad.stderr, "bad.swim:2:1: Undefined lane alias 'Q' in node 'Q: x'\nNothing was written.\n");
    assert.strictEqual(bad.stdout, "");
    assert.deepStrictEqual(snapshot(), before);
    // --check still compares the others and tells what is out of date
    const checked = program("a.swim", "bad.swim", "--check");
    assert.strictEqual(checked.status, 1);
    assert.match(checked.stderr, /^a\.svg: out of date \(run without --check to update\)$/m);
    assert.match(checked.stderr, /^bad\.swim:2:1: /m);
    assert.deepStrictEqual(snapshot(), before);
  });

  it("leaves every document and image as it was when one block of a run is broken (fault 5)", () => {
    writeFileSync(join(dir, "m1.md"), "# One\n\n```swimlane\nA = L\nA: x\n```\n");
    writeFileSync(join(dir, "m2.md"), "# Two\n\n```swimlane\nA = L\nQ: x\n```\n");
    writeFileSync(join(dir, "m3.md"), "# Three\n\n```swimlane\nA = L\nA: x\n```\n\n```swimlane\nA = L\nQ: x\n```\n");
    const before = snapshot();
    for (const args of [["markdown", "m1.md", "m2.md"], ["markdown", "m3.md"]]) {
      const r = program(...args);
      assert.strictEqual(r.status, 1, args.join(" "));
      assert.match(r.stderr, /Undefined lane alias 'Q'[^]*\nNothing was written\.\n$/, args.join(" "));
      assert.strictEqual(r.stdout, "");
      assert.deepStrictEqual(snapshot(), before, args.join(" "));
    }
  });

  it("tells what is wrong with an output in a line, with no stack trace, and leaves no folder or file behind (fault 6)", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    writeFileSync(join(dir, "b.swim"), SWIM);
    writeFileSync(join(dir, "doc.md"), "```swimlane\nA = L\nA: x\n```\n");
    writeFileSync(join(dir, "img"), "");
    const long = "x".repeat(300);
    const before = snapshot();
    for (const [args, err] of [
      [["a.swim", "b.swim", "-o", "doc.md"], "doc.md: a file, not a folder; --out names the folder of the drawings\n"],
      [["markdown", "doc.md", "--dir", "img"], "img: a file, not a folder; --dir names the folder of the drawings\n"],
      [["a.swim", "-o", `${long}.svg`], `${long}.svg: cannot be written: the name is too long for the file system\nNothing was written.\n`],
      [["a.swim", "-o", `new/deeper/${long}.svg`], `new/deeper/${long}.svg: cannot be written: the name is too long for the file system\nNothing was written.\n`],
      [["a.swim", "-o", "a.swim/x.svg"], "a.swim/x.svg: cannot be written: a part of the path is a file, not a folder\nNothing was written.\n"],
      [["diff", "a.swim", "b.swim", "-o", "."], ".: cannot be written: a folder, not a file\nNothing was written.\n"],
    ]) {
      const r = program(...args);
      assert.deepStrictEqual([r.status, r.stdout, r.stderr], [2, "", err], args.join(" ").slice(0, 80));
      assert.deepStrictEqual(snapshot(), before, args.join(" ").slice(0, 80));
    }
  });

  it("says that a file given to markdown is not Markdown (fault 7)", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    const before = snapshot();
    const r = program("markdown", "a.swim");
    assert.deepStrictEqual([r.status, r.stdout, r.stderr], [2, "", "a.swim: not a Markdown file (.md, .markdown); a .swim file is drawn without a command, as in suiren flow.swim\n"]);
    assert.deepStrictEqual(snapshot(), before);
    // .markdown is Markdown, for markdown and for check alike
    writeFileSync(join(dir, "doc.markdown"), "```swimlane\nA = L\nA: (S) --> A: ((E))\n```\n");
    assert.strictEqual(program("markdown", "doc.markdown").status, 0);
    assert.ok(existsSync(join(dir, "diagrams", "doc-1.svg")));
    assert.strictEqual(program("check", "doc.markdown").stdout, "doc.markdown: 0 warnings, 0 notes\n");
  });

  it("names the images of a document named in Japanese without a dash first; refuses a second --out and --check with --watch (fault 8)", () => {
    writeFileSync(join(dir, "手順.md"), "```swimlane\nA = L\nA: x\n```\n");
    assert.strictEqual(program("markdown", "手順.md").status, 0);
    assert.deepStrictEqual(readdirSync(join(dir, "diagrams")), ["diagram-1.svg"]);
    writeFileSync(join(dir, "a.swim"), SWIM);
    const twice = program("a.swim", "-o", "x.svg", "-o", "y.svg");
    assert.deepStrictEqual([twice.status, twice.stderr], [2, "--out is given more than once; a run has one output\nRun 'suiren --help' for the commands and their options.\n"]);
    assert.strictEqual(program("markdown", "手順.md", "--dir", "a", "--dir", "b").status, 2);
    // A check in CI ends: it is not left watching
    const watched = program("a.swim", "-w", "--check");
    assert.deepStrictEqual([watched.status, watched.signal], [2, null]);
    assert.match(watched.stderr, /^--check runs once and exits with its result, and --watch runs until it is stopped; give one of them\n/);
    assert.ok(!existsSync(join(dir, "x.svg")) && !existsSync(join(dir, "y.svg")) && !existsSync(join(dir, "a.svg")));
  });

  it("keeps what held: -o makes its folders, a rerun changes no byte, a link is written through, a file keeps its mode, no temporary file is left", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    assert.strictEqual(program("a.swim", "-o", "deep/er/a.svg").status, 0);
    const first = readFileSync(join(dir, "deep/er/a.svg"));
    const again = program("a.swim", "-o", "deep/er/a.svg");
    assert.deepStrictEqual([again.status, again.stdout], [0, "unchanged deep/er/a.svg\n"]);
    assert.ok(readFileSync(join(dir, "deep/er/a.svg")).equals(first));
    // A link to the output: the file it leads to gets the drawing, the link stays
    writeFileSync(join(dir, "target.svg"), "old");
    chmodSync(join(dir, "target.svg"), 0o640);
    symlinkSync("target.svg", join(dir, "shown.svg"));
    assert.strictEqual(program("a.swim", "-o", "shown.svg").status, 0);
    assert.ok(readFileSync(join(dir, "target.svg")).equals(first));
    assert.ok(statSync(join(dir, "shown.svg"), { throwIfNoEntry: true }) && readdirSync(dir).includes("shown.svg"));
    assert.strictEqual(statSync(join(dir, "target.svg")).mode & 0o777, 0o640);
    // A document and its images, twice: no byte changes, and nothing temporary is left anywhere
    writeFileSync(join(dir, "doc.md"), "```swimlane\nA = L\nA: x\n```\n");
    assert.strictEqual(program("markdown", "doc.md").status, 0);
    const written = snapshot();
    assert.strictEqual(program("markdown", "doc.md").stdout, "doc.md: 1 diagram, unchanged\n");
    assert.deepStrictEqual(snapshot(), written);
    assert.deepStrictEqual(Object.keys(written).filter((f) => /\.tmp$/.test(f)), []);
  });

  it("tries another temporary name where one is taken, in every command that writes, and leaves alone what was there", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    writeFileSync(join(dir, "b.swim"), SWIM.replace("Ship", "Send"));
    writeFileSync(join(dir, "doc.md"), "```swimlane\nA = L\nA: x\n```\n");
    mkdirSync(join(dir, "diagrams"));
    // Left by a killed run whose process had the number of this one: files, and what else can have the name
    const name = (n) => `.suiren-${process.pid}-${n}.tmp`;
    for (const folder of [dir, join(dir, "diagrams")]) {
      writeFileSync(join(folder, name(0)), "left 0");
      writeFileSync(join(folder, name(1)), "left 1");
      symlinkSync("nowhere", join(folder, name(2)));
      mkdirSync(join(folder, name(3)));
    }
    for (const [args, written] of [
      [["a.swim", "b.swim"], ["a.svg", "b.svg"]],
      [["markdown", "doc.md"], ["diagrams/doc-1.svg", "doc.md"]],
      [["diff", "a.swim", "b.swim", "-o", "diff.svg"], ["diff.svg"]],
      [["ids", "a.swim", "b.swim", "--write"], ["a.swim", "b.swim"]],
    ]) {
      const names = readdirSync(dir, { recursive: true });
      const old = written.map((f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : null));
      const r = suiren(...args.map((a) => (/\./.test(a) ? join(dir, a) : a)));
      assert.strictEqual(r.code, 0, `${args.join(" ")}: ${r.err}`);
      written.forEach((f, i) => assert.notStrictEqual(readFileSync(join(dir, f), "utf8"), old[i], f));
      assert.deepStrictEqual(readdirSync(dir, { recursive: true }).sort(), [...new Set([...names, ...written.map((f) => join(f))])].sort(), args.join(" "));
      for (const folder of [dir, join(dir, "diagrams")]) {
        assert.deepStrictEqual([0, 1].map((n) => readFileSync(join(folder, name(n)), "utf8")), ["left 0", "left 1"]);
        assert.ok(lstatSync(join(folder, name(2))).isSymbolicLink() && statSync(join(folder, name(3))).isDirectory());
      }
    }
  });

  it("removes only the temporary files of the run when it fails", () => {
    // The second document's image has a name too long, which is known once its folder is made: after the first image is written
    for (const [folder, md] of [["one", "a.md"], ["two", `${"x".repeat(250)}.md`]]) {
      mkdirSync(join(dir, folder));
      writeFileSync(join(dir, folder, md), "```swimlane\nA = L\nA: x\n```\n");
    }
    mkdirSync(join(dir, "one", "diagrams"));
    for (const folder of ["one", "one/diagrams", "two"]) for (const n of [0, 1, 2]) writeFileSync(join(dir, folder, `.suiren-${process.pid}-${n}.tmp`), "left");
    const before = snapshot();
    const r = suiren("markdown", join(dir, "one", "a.md"), join(dir, "two", `${"x".repeat(250)}.md`));
    assert.strictEqual(r.code, 2);
    assert.match(r.err, /-1\.svg: cannot be written: .*\nNothing was written\.$/);
    assert.deepStrictEqual(snapshot(), before);
  });

  it("refuses an output that is an input in --check too, and passes a check that is current", () => {
    writeFileSync(join(dir, "a.swim"), SWIM);
    assert.strictEqual(program("a.swim", "-o", "a.swim", "--check").status, 2);
    assert.strictEqual(program("a.swim").status, 0);
    assert.deepStrictEqual([program("a.swim", "--check").status, program("a.swim", "--check").stderr], [0, ""]);
  });
});
