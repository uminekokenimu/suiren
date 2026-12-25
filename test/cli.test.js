/**
 * Tests for cli.ts (DD-032): runs the CLI in a temporary folder.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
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
      suiren(join(dir, "flow.swim"), "-o", out, "--theme", "dark", "--classic", "--interactive", "--font-size", "16", "--lane-order", "auto", "--staircase").code,
      0
    );
    const svg = readFileSync(out, "utf8");
    assert.match(svg, /suiren-theme-dark/);
    assert.match(svg, /fill="#2e2715"/); // classic dark decision fill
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
    assert.match(suiren("check", "--help").out, /Notes: one name spelled two ways, loose ends, a\s+decision's arrow without a label, a decision with one way out or one answer on two\s+arrows, a loop that nothing leaves\./);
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

describe("cli: scenarios (DD-088)", () => {
  const CLAIM = "C = Customer\nM = Manager\nC: (Submit) --> M: <OK?>\nM: <OK?> --no--> C: Revise --> M: <OK?>\nM: <OK?> --yes--> M: ((Paid))\n";

  it("prints the scenarios as text, and the covering set alone with --cover", () => {
    writeFileSync(join(dir, "claim.swim"), CLAIM);
    const r = suiren("scenarios", join(dir, "claim.swim"));
    assert.strictEqual(r.code, 0);
    assert.strictEqual(r.err, "");
    assert.strictEqual(
      r.out,
      [
        `${join(dir, "claim.swim")}: 2 scenarios`,
        "",
        "Scenario 1: OK?: no, OK?: yes",
        "  Customer: Submit",
        "  Manager: OK? → no",
        "  Customer: Revise",
        "  Manager: OK? (2nd time) → yes",
        "  Manager: Paid",
        "",
        "Scenario 2: OK?: yes",
        "  Customer: Submit",
        "  Manager: OK? → yes",
        "  Manager: Paid",
        "",
        "Scenario 1 takes every answer.",
      ].join("\n")
    );
    const cover = suiren("scenarios", "--cover", join(dir, "claim.swim"));
    assert.match(cover.out, /claim\.swim: One scenario takes every answer of every decision:\n\nScenario 1: OK\?: no, OK\?: yes\n/);
    assert.doesNotMatch(cover.out, /Scenario 2/);
  });

  it("writes the generated words in Japanese, and numbers the steps with --numbered", () => {
    writeFileSync(join(dir, "claim.swim"), CLAIM);
    const r = suiren("scenarios", "--locale", "ja", "--numbered", join(dir, "claim.swim"));
    assert.match(r.out, /claim\.swim: シナリオ 2 件\n\nシナリオ 1：「OK\?」→「no」、「OK\?」→「yes」\n  Customer：Submit\n  1\. Manager：OK\? → 「no」\n/);
    assert.match(r.out, /\n  1\. Manager：OK\?（2 回目） → 「yes」\n/);
  });

  it("prints JSON with the steps as IDs and the answers as decision and label; with --cover, the covering set alone", () => {
    writeFileSync(join(dir, "claim.swim"), CLAIM);
    const r = suiren("scenarios", "--json", join(dir, "claim.swim"));
    assert.strictEqual(r.code, 0);
    const [entry] = JSON.parse(r.out);
    assert.deepStrictEqual(Object.keys(entry), ["file", "scenarios", "cover", "complete", "coverComplete"]);
    assert.strictEqual(entry.file, join(dir, "claim.swim"));
    assert.deepStrictEqual(entry.scenarios[1], {
      start: "C:Submit",
      answers: [{ decision: "M:OK?", label: "yes", to: "M:Paid", step: 1 }],
      steps: [{ id: "C:Submit", branch: "" }, { id: "M:OK?", branch: "" }, { id: "M:Paid", branch: "" }],
    });
    assert.deepStrictEqual([entry.complete, entry.coverComplete], [true, true]);
    const [cover] = JSON.parse(suiren("scenarios", "--json", "--cover", "--locale", "ja", join(dir, "claim.swim")).out);
    assert.deepStrictEqual(Object.keys(cover), ["file", "cover", "coverComplete"]);
    assert.deepStrictEqual(cover.cover, entry.cover);
  });

  it("lists the scenarios of every block of a Markdown file, named by its first line, and reads standard input", () => {
    writeFileSync(join(dir, "doc.md"), "# Doc\n\n```swimlane a\nA = L\nA: (S) --> A: ((E))\n```\n\n- item\n\n  ```swimlane\n  " + CLAIM.trimEnd().split("\n").join("\n  ") + "\n  ```\n");
    const r = suiren("scenarios", join(dir, "doc.md"));
    assert.strictEqual(r.code, 0);
    assert.match(r.out, new RegExp(`^${join(dir, "doc.md").replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")}:4: 1 scenario\n\nScenario 1: no decisions\n  L: S\n  L: E\n\nScenario 1 takes every answer\.\n\n.*doc\\.md:11: 2 scenarios\n`));
    const json = JSON.parse(suiren("scenarios", "--json", join(dir, "doc.md")).out);
    assert.deepStrictEqual(json.map((e) => [e.line, e.scenarios.length]), [[4, 1], [11, 2]]);
    const piped = suirenWith(CLAIM, "scenarios", "-");
    assert.match(piped.out, /^<stdin>: 2 scenarios\n/);
    const program = execFileSync("node", [cli, "scenarios", "--json", "-"], { input: CLAIM, encoding: "utf8" });
    assert.strictEqual(JSON.parse(program)[0].scenarios.length, 2);
  });

  it("reports parse errors with their places in the file and goes on with the others; a missing file stops it first (DD-123)", () => {
    writeFileSync(join(dir, "claim.swim"), CLAIM);
    writeFileSync(join(dir, "bad.md"), "# Doc\n\n  ```swimlane\n  A = L\n  X: a\n  ```\n");
    const r = suiren("scenarios", join(dir, "bad.md"), join(dir, "claim.swim"));
    assert.strictEqual(r.code, 1);
    assert.match(r.err, /bad\.md:5:3: Undefined lane alias 'X'/);
    assert.match(r.out, /claim\.swim: 2 scenarios/);
    const json = suiren("scenarios", "--json", join(dir, "bad.md"));
    assert.strictEqual(json.code, 1);
    assert.strictEqual(json.err, "");
    const [bad] = JSON.parse(json.out);
    assert.deepStrictEqual([bad.line, bad.column], [5, 3]);
    assert.match(bad.error, /Undefined lane alias 'X'/);
    for (const flags of [[], ["--json"]]) {
      assert.deepStrictEqual(suiren("scenarios", ...flags, join(dir, "bad.md"), join(dir, "missing.swim"), join(dir, "claim.swim")), { code: 2, out: "", err: `${join(dir, "missing.swim")}: no such file` });
    }
  });

  it("separates the text of two diagrams by a blank line", () => {
    writeFileSync(join(dir, "a.swim"), "A = L\nA: (S) --> A: ((E))\n");
    const r = suiren("scenarios", join(dir, "a.swim"), join(dir, "a.swim"));
    assert.match(r.out, /takes every answer\.\n\n.*a\.swim: 1 scenario\n/);
  });

  it("takes --cover only with scenarios, and --json with check and scenarios", () => {
    for (const args of [["x.swim", "--cover"], ["check", "x.swim", "--cover"], ["markdown", "x.md", "--cover"], ["scenarios"], ["scenarios", "x.swim", "--locale", "fr"]]) {
      const r = suiren(...args);
      assert.strictEqual(r.code, 2, args.join(" "));
      assert.strictEqual(r.out, "");
      assert.match(r.err, /^[^\n]+\nRun 'suiren (\w+ )?--help' for /);
    }
    assert.strictEqual(suiren("x.swim", "--cover").err, "--cover does not apply to a render; it applies to scenarios\nRun 'suiren --help' for the commands and their options.");
    assert.strictEqual(suiren("check", "x.swim", "--cover").err, "--cover does not apply to check; it applies to scenarios\nRun 'suiren check --help' for its options and an example.");
    assert.match(suiren("x.swim", "--json").err, /^--json does not apply to a render; it applies to check, scenarios, policy, and diff\n/);
    assert.strictEqual(suirenWith(CLAIM, "scenarios", "-", "-").code, 2);
    assert.match(suiren("--help").out, /\n  suiren scenarios <file\.swim\|file\.md>\.\.\.  List the scenarios/);
    assert.match(suiren("scenarios", "--help").out, /^Usage: suiren scenarios <file\.swim\|file\.md\|->\.\.\. \[options\]\n[\s\S]*\n {6}--cover {12}Only the small set/);
  });

  it("watches a list of scenarios with its command", async () => {
    const file = join(dir, "claim.swim");
    writeFileSync(file, "A = L\nA: (S) --> A: ((E))\n");
    const out = [];
    const io = { out: (l) => out.push(l), err: () => {} };
    const watching = watchFiles(["scenarios", file, "-w"], io, "9.9.9", 20);
    try {
      writeFileSync(file, CLAIM);
      for (let i = 0; i < 200 && out.length === 0; i++) await new Promise((r) => setTimeout(r, 25));
      assert.match(out[0], /claim\.swim: 2 scenarios\n/);
    } finally {
      watching.close();
    }
  });
});

describe("cli: policy (DD-089)", () => {
  const FLOW = "D = Dev\nR = Release manager\nD: (Change) --> D: Build --> R: <Approve?>\nR: <Approve?> --yes--> D: Deploy\nR: <Approve?> --no--> D: ((Held))\n";
  const HOTFIX = `${FLOW}D: Build --hotfix--> D: Deploy\n`;
  const RULES = JSON.stringify({ rules: [{ name: "approved", kind: "must-pass", to: { steps: ["D: Deploy"] }, pass: { steps: [{ step: "R: Approve?", answer: "yes" }] } }, { kind: "branch-to", decisions: { lanes: ["R"] }, to: { lanes: ["D"] } }] });
  const write = (files) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  };

  it("prints whether each rule holds, exits 0 when all hold and 1 with the way that breaks a rule", () => {
    write({ "rules.json": RULES, "flow.swim": FLOW, "hotfix.swim": HOTFIX });
    const ok = suiren("policy", join(dir, "rules.json"), join(dir, "flow.swim"));
    assert.deepStrictEqual([ok.code, ok.err], [0, ""]);
    assert.strictEqual(ok.out, `${join(dir, "flow.swim")}: all 2 rules hold\n  holds: approved\n  holds: rule 2`);
    const bad = suiren("policy", join(dir, "rules.json"), join(dir, "flow.swim"), join(dir, "hotfix.swim"));
    assert.strictEqual(bad.code, 1);
    assert.strictEqual(
      bad.out.split("\n\n")[1],
      [`${join(dir, "hotfix.swim")}: 1 violated of 2 rules`, "  violated: approved", "    a way that does not pass:", "      Dev: Change", "      Dev: Build → hotfix", "      Dev: Deploy", "  holds: rule 2"].join("\n")
    );
  });

  it("writes the generated words in Japanese", () => {
    write({ "rules.json": RULES, "hotfix.swim": HOTFIX });
    const r = suiren("policy", "--locale", "ja", join(dir, "rules.json"), join(dir, "hotfix.swim"));
    assert.match(r.out, /hotfix\.swim: ルール 2 件のうち 1 件が成り立ちません\n  違反：ルール「approved」\n    通らない道筋：\n      Dev：Change\n/);
    assert.match(r.out, /\n  成立：ルール 2$/);
  });

  it("prints JSON: for each diagram its results, a way as step IDs with the labels of its arrows", () => {
    write({ "rules.json": RULES, "hotfix.swim": HOTFIX });
    const r = suiren("policy", "--json", join(dir, "rules.json"), join(dir, "hotfix.swim"));
    assert.strictEqual(r.code, 1);
    assert.deepStrictEqual(JSON.parse(r.out), [
      {
        file: join(dir, "hotfix.swim"),
        results: [
          { rule: 1, name: "approved", kind: "must-pass", status: "violated", way: ["D:Change", "D:Build", "D:Deploy"], labels: [null, "hotfix"] },
          { rule: 2, name: null, kind: "branch-to", status: "holds" },
        ],
      },
    ]);
  });

  it("checks every block of a Markdown file, named by its first line, and reads standard input", () => {
    write({ "rules.json": RULES, "doc.md": "# Doc\n\n- item\n\n  ```swimlane\n  " + FLOW.trimEnd().split("\n").join("\n  ") + "\n  ```\n\n```swimlane\n" + HOTFIX + "```\n" });
    const r = suiren("policy", join(dir, "rules.json"), join(dir, "doc.md"));
    assert.strictEqual(r.code, 1);
    assert.match(r.out, /doc\.md:6: all 2 rules hold\n[\s\S]*\n\n.*doc\.md:14: 1 violated of 2 rules\n/);
    assert.deepStrictEqual(JSON.parse(suiren("policy", "--json", join(dir, "rules.json"), join(dir, "doc.md")).out).map((e) => [e.line, e.results[0].status]), [[6, "holds"], [14, "violated"]]);
    const piped = suirenWith(FLOW, "policy", join(dir, "rules.json"), "-");
    assert.deepStrictEqual([piped.code, piped.out.split("\n")[0]], [0, "<stdin>: all 2 rules hold"]);
    let code = 0;
    try {
      execFileSync("node", [cli, "policy", "--json", join(dir, "rules.json"), "-"], { input: HOTFIX, encoding: "utf8" });
    } catch (e) {
      code = e.status;
      assert.strictEqual(JSON.parse(e.stdout)[0].results[0].way.length, 3);
    }
    assert.strictEqual(code, 1);
  });

  it("exits 1 for rules that are not JSON, not well formed, or name what a diagram does not have, and for a diagram that does not parse", () => {
    write({ "flow.swim": FLOW, "bad.swim": "A = L\nX: a\n", "text.json": "{ rules: [] }", "form.json": JSON.stringify({ rules: [{ kind: "must-pas" }] }), "names.json": JSON.stringify({ rules: [{ kind: "must-pass", to: { steps: ["D: Ship"] }, pass: { lanes: ["Q"] } }] }) });
    const text = suiren("policy", join(dir, "text.json"), join(dir, "flow.swim"));
    assert.deepStrictEqual([text.code, text.out], [1, ""]);
    assert.match(text.err, /text\.json: not JSON: /);
    const form = suiren("policy", join(dir, "form.json"), join(dir, "flow.swim"));
    assert.deepStrictEqual([form.code, form.out, form.err], [1, "", `${join(dir, "form.json")}: rule 1: unknown kind "must-pas" (the kinds are must-pass and branch-to)`]);
    assert.deepStrictEqual(JSON.parse(suiren("policy", "--json", join(dir, "form.json"), join(dir, "flow.swim")).out), [{ file: join(dir, "form.json"), error: 'rule 1: unknown kind "must-pas" (the kinds are must-pass and branch-to)' }]);
    const names = suiren("policy", join(dir, "names.json"), join(dir, "flow.swim"), join(dir, "bad.swim"));
    assert.strictEqual(names.code, 1);
    assert.strictEqual(
      names.err,
      [`${join(dir, "flow.swim")}: rule 1, to: no step "Ship" in lane D (Dev)`, `${join(dir, "flow.swim")}: rule 1, pass: no lane "Q"`, `${join(dir, "bad.swim")}:2:1: Undefined lane alias 'X' in node 'X: a'`].join("\n")
    );
    // A diagram or a rules file that is not there is wrong usage, before any rule is checked (DD-123)
    assert.deepStrictEqual(suiren("policy", join(dir, "names.json"), join(dir, "flow.swim"), join(dir, "missing.swim")), { code: 2, out: "", err: `${join(dir, "missing.swim")}: no such file` });
    const json = JSON.parse(suiren("policy", "--json", join(dir, "names.json"), join(dir, "flow.swim"), join(dir, "bad.swim")).out);
    assert.deepStrictEqual(json, [
      { file: join(dir, "flow.swim"), error: 'rule 1, to: no step "Ship" in lane D (Dev)\nrule 1, pass: no lane "Q"' },
      { file: join(dir, "bad.swim"), line: 2, column: 1, error: "Undefined lane alias 'X' in node 'X: a'" },
    ]);
    assert.strictEqual(suiren("policy", join(dir, "missing.json"), join(dir, "flow.swim")).code, 2);
  });

  it("is used wrongly without a rules file or without diagrams, with --cover, and with standard input twice", () => {
    for (const args of [["policy"], ["policy", "rules.json"], ["policy", "rules.json", "x.swim", "--cover"]]) {
      const r = suiren(...args);
      assert.strictEqual(r.code, 2, args.join(" "));
      assert.strictEqual(r.out, "");
      assert.match(r.err, /\nRun 'suiren policy --help' for its options and an example\.$/);
    }
    assert.match(suiren("policy").err, /^policy takes a rules file, then diagrams\n/);
    assert.match(suiren("policy", "rules.json").err, /^policy takes diagrams after the rules file\n/);
    assert.strictEqual(suirenWith(FLOW, "policy", "-", "-").code, 2);
    assert.match(suiren("--help").out, /\n  suiren policy <rules\.json> <file\.swim\|file\.md>\.\.\.  Check rules kept beside the diagrams\n/);
  });

  it("watches the diagrams of a policy check, with the same rules file in every run", async () => {
    write({ "rules.json": RULES, "flow.swim": FLOW });
    const file = join(dir, "flow.swim");
    const out = [];
    const watching = watchFiles(["policy", join(dir, "rules.json"), file, "-w"], { out: (l) => out.push(l), err: () => {} }, "9.9.9", 20);
    try {
      writeFileSync(file, HOTFIX);
      for (let i = 0; i < 200 && out.length === 0; i++) await new Promise((r) => setTimeout(r, 25));
      assert.match(out[0], /flow\.swim: 1 violated of 2 rules\n/);
    } finally {
      watching.close();
    }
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
    for (const args of [["diff"], ["diff", "a.swim"], ["diff", "a.swim", "b.swim", "c.swim"], ["diff", "a.swim", "b.swim", "--check"], ["diff", "a.swim", "b.swim", "--watch"], ["diff", "a.swim", "b.swim", "--cover"], ["diff", "a.swim", "b.swim", "--json", "--out", "x.json"], ["diff", "a.swim", "b.swim", "--dir", "d"]]) {
      const r = suiren(...args);
      assert.strictEqual(r.code, 2, args.join(" "));
      assert.strictEqual(r.out, "");
      assert.match(r.err, /\nRun 'suiren diff --help' for its options and an example\.$/);
    }
    assert.match(suiren("diff", "a.swim").err, /^diff takes two diagrams: the old version, then the new one\n/);
    assert.match(suiren("diff", "a.swim", "b.swim", "--check").err, /^--check does not apply to diff; it applies to a render and markdown\n/);
    assert.match(suiren("diff", "a.swim", "b.swim", "--json", "--out", "x").err, /^--out does not apply to diff --json\n/);
    assert.strictEqual(suirenWith(OLD, "diff", "-", "-").code, 2);
    assert.match(suiren("--help").out, /\n  suiren diff <old\.swim> <new\.swim> {8}Draw what changed/);
  });
});

describe("cli: the help of each command and usage errors (DD-102)", () => {
  /** A value for each option that takes one */
  const VALUES = { out: "x.svg", dir: "d", theme: "dark", "lane-order": "auto", "font-size": "12", "font-family": "Arial", "text-width-scale": "1", mode: "screen", "max-width": "500", "wrap-width": "100", "packed-groups": "side", locale: "ja" };
  const FLAGS = ["out", "dir", "check", "strict", "json", "cover", "watch", "theme", "classic", "lane-order", "interactive", "font-size", "font-family", "text-width-scale", "mode", "even-rows", "uniform", "max-width", "wrap-width", "staircase", "packed-groups", "horizontal", "numbered", "locale"];
  /** Each command with the arguments it needs, all of files that are not there */
  const COMMANDS = { render: ["none.swim"], markdown: ["markdown", "none.md"], check: ["check", "none.swim"], scenarios: ["scenarios", "none.swim"], policy: ["policy", "none.json", "none.swim"], diff: ["diff", "none.swim", "none2.swim"], guide: ["guide"] };
  /** The options that each command takes: what the guide says */
  const DRAWING = ["theme", "classic", "lane-order", "interactive", "font-size", "font-family", "text-width-scale", "mode", "even-rows", "uniform", "max-width", "wrap-width", "staircase", "packed-groups", "horizontal", "numbered", "locale"];
  const TAKES = {
    render: ["out", "check", "watch", ...DRAWING],
    markdown: ["dir", "check", "watch", ...DRAWING],
    check: ["strict", "json", "watch", "locale"],
    scenarios: ["cover", "json", "numbered", "locale", "watch"],
    policy: ["json", "locale", "watch"],
    diff: ["out", "json", ...DRAWING],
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
          assert.match(r.err, /^none2?\.(swim|md|json): (no such file|ファイルがありません)$/m, given.join(" "));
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
      [["scenarios", "x.swim", "--locale", "fr"], "--locale must be en or ja", "suiren scenarios --help"],
      [["markdown"], "markdown takes Markdown files", "suiren markdown --help"],
      [["check"], 'check takes diagrams: .swim or .md files, or "-" for standard input', "suiren check --help"],
      [["scenarios"], 'scenarios takes diagrams: .swim or .md files, or "-" for standard input', "suiren scenarios --help"],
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

describe("cli: policy over several diagrams (DD-103)", () => {
  const SHIP = "C = Clerk\nC: (Start) --> C: <Ok?> --yes--> C: Ship --> C: ((End))\nC: <Ok?> --no--> C: ((End))\n";
  const OTHER = "D = Dev\nD: (A) --> D: <Go?> --yes--> D: ((B))\nD: <Go?> --no--> D: ((B))\n";
  const RULES = JSON.stringify({ rules: [{ name: "ship", kind: "must-pass", to: { steps: ["C: Ship"] }, pass: { steps: [{ step: "C: <Ok?>", answer: "yes" }] } }, { kind: "branch-to", decisions: { lanes: ["D"] }, to: { lanes: ["D"] } }] });
  const write = (files) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  };

  it("applies a rule to the diagrams that have the lanes it names, in a Markdown file and over several files", () => {
    const one = JSON.stringify({ rules: [JSON.parse(RULES).rules[0]] });
    write({ "rules.json": one, "doc.md": "# Doc\n\n```swimlane\n" + SHIP + "```\n\n```swimlane other\n" + OTHER + "```\n" });
    const md = join(dir, "doc.md");
    const r = suiren("policy", join(dir, "rules.json"), md);
    assert.deepStrictEqual([r.code, r.err], [0, ""]);
    assert.strictEqual(r.out, `${md}:4: the rule holds\n  holds: ship\n\n${md}:10: no rule applies`);
    assert.deepStrictEqual(JSON.parse(suiren("policy", "--json", join(dir, "rules.json"), md).out), [
      { file: md, line: 4, results: [{ rule: 1, name: "ship", kind: "must-pass", status: "holds" }] },
      { file: md, line: 10, results: [] },
    ]);
    assert.match(suiren("policy", "--locale", "ja", join(dir, "rules.json"), md).out, /doc\.md:10: 当てはまるルールはありません$/);
    // Several files are one set of diagrams: each rule goes to its own, under its number
    write({ "rules.json": RULES, "ship.swim": SHIP, "other.swim": OTHER });
    const both = suiren("policy", join(dir, "rules.json"), join(dir, "other.swim"), join(dir, "ship.swim"));
    assert.deepStrictEqual([both.code, both.err], [0, ""]);
    assert.strictEqual(both.out, `${join(dir, "other.swim")}: the rule holds\n  holds: rule 2\n\n${join(dir, "ship.swim")}: the rule holds\n  holds: ship`);
  });

  it("makes a rule that no diagram has all the lanes of an error, told where most of them are", () => {
    const typo = JSON.stringify({ rules: [{ kind: "must-pass", to: { steps: ["X: Ship"] }, pass: { steps: [{ step: "C: <Ok?>", answer: "yes" }] } }] });
    write({ "typo.json": typo, "ship.swim": SHIP, "other.swim": OTHER, "doc.md": "# Doc\n\n```swimlane\n" + SHIP + "```\n\n```swimlane other\n" + OTHER + "```\n" });
    const r = suiren("policy", join(dir, "typo.json"), join(dir, "doc.md"));
    assert.strictEqual(r.code, 1);
    assert.strictEqual(r.err, `${join(dir, "doc.md")}:4: rule 1, to: the step "X: Ship": no lane "X"`);
    assert.strictEqual(r.out, `${join(dir, "doc.md")}:10: no rule applies`);
    // With no lane of it anywhere, every diagram tells it
    const nowhere = JSON.stringify({ rules: [{ kind: "must-pass", to: { lanes: ["Q"] }, pass: { lanes: ["Z"] } }] });
    write({ "nowhere.json": nowhere });
    const all = suiren("policy", join(dir, "nowhere.json"), join(dir, "ship.swim"), join(dir, "other.swim"));
    assert.strictEqual(all.code, 1);
    assert.deepStrictEqual(all.err.split("\n").map((l) => l.replace(dir, "")), ['/ship.swim: rule 1, to: no lane "Q"', '/ship.swim: rule 1, pass: no lane "Z"', '/other.swim: rule 1, to: no lane "Q"', '/other.swim: rule 1, pass: no lane "Z"']);
    // A step that is not there, in a diagram that has the lanes, is an error as before
    const renamed = JSON.stringify({ rules: [{ kind: "must-pass", to: { steps: ["C: Shipped"] }, pass: { lanes: ["C"] } }] });
    write({ "renamed.json": renamed });
    const step = suiren("policy", join(dir, "renamed.json"), join(dir, "ship.swim"), join(dir, "other.swim"));
    assert.deepStrictEqual([step.code, step.err, step.out], [1, `${join(dir, "ship.swim")}: rule 1, to: no step "Shipped" in lane C (Clerk)`, `${join(dir, "other.swim")}: no rule applies`]);
  });

  it("watches all the diagrams of a policy check, and runs it on all of them", async () => {
    write({ "rules.json": RULES, "ship.swim": SHIP, "other.swim": OTHER });
    const out = [];
    const watching = watchFiles(["policy", join(dir, "rules.json"), join(dir, "ship.swim"), join(dir, "other.swim"), "-w"], { out: (l) => out.push(l), err: () => {} }, "9.9.9", 20);
    try {
      writeFileSync(join(dir, "ship.swim"), SHIP + "C: Start --> C: Ship\n");
      for (let i = 0; i < 200 && out.length < 3; i++) await new Promise((r) => setTimeout(r, 25));
      assert.match(out.join("\n"), /ship\.swim: 1 violated of 1 rule\n[\s\S]*other\.swim: the rule holds/);
    } finally {
      watching.close();
    }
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
    writeFileSync(join(dir, "rules.json"), JSON.stringify({ rules: [{ kind: "branch-to", from: { lanes: ["A"] } }] }));
    const message = "not UTF-8 text (Shift_JIS or another encoding?); save the file in UTF-8";
    const before = snapshot();
    for (const args of [["sjis.swim"], ["check", "sjis.swim"], ["scenarios", "sjis.swim"], ["policy", "rules.json", "sjis.swim"], ["diff", "ok.swim", "sjis.swim"], ["markdown", "sjis.md"], ["ok.swim", "sjis.swim", "-o", "out"]]) {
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
    writeFileSync(join(dir, "rules.json"), JSON.stringify({ rules: [{ kind: "branch-to", from: { lanes: ["A"] } }] }));
    for (const args of [["x.swim"], ["markdown", "x.md"], ["check", "x.swim"], ["check", "--json", "x.swim"], ["scenarios", "x.swim"], ["policy", "rules.json", "x.swim"], ["policy", "x.json", "ok.swim"], ["diff", "ok.swim", "x.swim"], ["diff", "--json", "x.swim", "ok.swim"]]) {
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
    assert.strictEqual(typo.stderr, "rendr: no such file, and no command has this name (the commands are markdown, check, scenarios, policy, diff, guide; a render takes its .swim files without a command)\n");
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
