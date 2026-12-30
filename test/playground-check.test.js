/**
 * What the playground shows of the check and of the difference (DD-159) is
 * what the commands print: the lines of `suiren check`, and the drawing and
 * the words of `suiren diff`. The sample pair of the page is the one of
 * examples/diff/. tools/visual-pages.mjs uses both in Chromium.
 */

import { after, before, describe, it } from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { countOf, differenceOf, findingsOf, placeInText, problemText } from "../examples/browser-check.js";
import { PAIR } from "../examples/browser-pair.js";
import { SAMPLES } from "../examples/browser-samples.js";

const path = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const node = (script, args, cwd) => spawnSync(process.execPath, [path(script), ...args], { encoding: "utf8", cwd });

const FAULTY = `A = One
B = Two
C = Three
A: (Begin) --> A: Check order --> B: <OK?>
B: <OK?> --yes--> A: Chek order
B: <OK?> --> A: ((End))
`;

let dir;
before(() => {
  dir = mkdtempSync(join(tmpdir(), "suiren-playground-check-"));
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** What `suiren check` prints for a text: its findings without the file's name, and its last line */
function checked(source) {
  writeFileSync(join(dir, "flow.swim"), source);
  const r = node("dist/cli.js", ["check", "flow.swim"], dir);
  const lines = r.stderr.split("\n").filter((l) => l !== "");
  return { findings: lines.map((l) => l.replace(/^flow\.swim:(?=\d)|^flow\.swim: /, "")), summary: r.stdout.trim() };
}

describe("the check in the playground (DD-159)", () => {
  const sources = [
    ...SAMPLES.map((s) => [`the sample ${s.id}`, s.source]),
    ["the older version of the pair", PAIR.before],
    ["the newer version of the pair", PAIR.after],
    ["a text with findings", FAULTY],
    ["a text in Japanese with findings", "A = 受付\nB = 倉庫\nA: (開始) --> A: 部品 揃い --> A: 部品揃い\nA: 部品揃い --> A: 受付 -> B: 出荷\n"],
    ["a name of characters outside the first plane", "A = One\nA: (Begin) --> A: 😀 step --> A: 😀 x-> y\n"],
  ];
  for (const [name, source] of sources) {
    it(`lists for ${name} what suiren check prints`, () => {
      const { findings, summary } = checked(source);
      const listed = findingsOf(source);
      assert.deepStrictEqual(listed.map((f) => f.text), findings);
      for (const f of listed) assert.strictEqual(`${f.place}${f.severity}: ${f.message}`, f.text, "the parts of a row make its line");
      if (findings.length === 0) assert.strictEqual(countOf(listed), "nothing found");
      else assert.strictEqual(countOf(listed), summary.replace("flow.swim: ", "").split(", ").filter((n) => !n.startsWith("0 ")).join(", "));
    });
  }

  it("has findings to compare, warnings and notes, each with its place", () => {
    assert.deepStrictEqual(findingsOf(FAULTY).map((f) => [f.severity, f.line, f.column]), [["warning", 3, 1], ["note", 5, 19], ["note", 6, 10]]);
    assert.strictEqual(countOf(findingsOf(FAULTY)), "1 warning, 2 notes");
  });

  it("throws for a text that cannot be read, with the words of the command", () => {
    const source = "A = One\nX: Step";
    assert.throws(() => findingsOf(source), (e) => {
      assert.deepStrictEqual(checked(source).findings, [`${e.line}:${e.column}: ${e.message}`]);
      assert.strictEqual(problemText(e), `${e.message} (line 2, column 1)`);
      return true;
    });
    assert.strictEqual(problemText(new Error("No place")), "No place");
  });

  it("finds a line and a column in the text", () => {
    const text = "one\n\nthree";
    assert.deepStrictEqual(placeInText(text, 1, 2), { start: 0, at: 1, end: 3 });
    assert.deepStrictEqual(placeInText(text, 2, 1), { start: 4, at: 4, end: 4 });
    assert.deepStrictEqual(placeInText(text, 3), { start: 5, at: 5, end: 10 });
    assert.deepStrictEqual(placeInText(text, 3, 99), { start: 5, at: 10, end: 10 }, "a line that became shorter");
    assert.deepStrictEqual(placeInText(text, 9, 1), { start: 5, at: 5, end: 10 }, "a line that is gone");
    const source = "A = One\nA: (Begin) --> A: 😀 step --> A: 😀 x-> y\n";
    const [f] = findingsOf(source);
    assert.ok(source.slice(placeInText(source, f.line, f.column).at).startsWith("A: 😀 x-> y"));
  });
});

describe("the difference in the playground (DD-159)", () => {
  const [old, now] = ["purchase-approval.old.swim", "purchase-approval.new.swim"];

  it("has the pair of examples/diff/ as its sample", () => {
    const r = node("tools/sample-pair.mjs", ["--check"]);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(node("tools/sample-pair.mjs", ["--chek"]).status, 2, "an unknown flag writes nothing");
    const file = (name) => readFileSync(path(`examples/diff/${name}`), "utf8").replace(/\r\n/g, "\n");
    assert.deepStrictEqual(PAIR, { before: file(old), after: file(now) });
  });

  for (const [name, flags, options] of [
    ["as the command draws it", [], { theme: "auto" }],
    ["with the options of the page", ["--theme", "dark", "--horizontal"], { theme: "dark", orientation: "horizontal" }],
  ]) {
    it(`gives the drawing and the words of suiren diff, ${name}`, () => {
      const r = node("dist/cli.js", ["diff", old, now, ...flags], path("examples/diff"));
      assert.strictEqual(r.status, 0, r.stderr);
      // The command names a drawing after its file, draws in the theme "auto" (the page's first choice too), and ends what it prints with a line end
      const shown = differenceOf(PAIR.before, PAIR.after, { beforeName: old, afterName: now, options: { title: "purchase-approval.new", ...options } });
      assert.deepStrictEqual(shown.problems, []);
      assert.strictEqual(`${shown.svg.trimEnd()}\n`, r.stdout);
      assert.strictEqual(`${shown.words}\n`, r.stderr);
    });
  }

  it("names the boxes in the words where no other names are given", () => {
    const { words } = differenceOf(PAIR.before, PAIR.after);
    assert.match(words, /^After:6:1: added lane F \(Finance\)$/m);
    assert.match(words, /^Before:10:24: removed step P: Check the budget$/m);
    assert.strictEqual(differenceOf(PAIR.after, PAIR.after).words, "No changes.");
  });

  it("says which text cannot be read, and where", () => {
    const broken = "A = One\nX: Step";
    const places = (d) => d.problems.map((p) => [p.box, p.line, p.column]);
    const first = differenceOf(broken, PAIR.after);
    assert.deepStrictEqual(places(first), [["before", 2, 1]]);
    assert.strictEqual(first.svg, undefined);
    assert.deepStrictEqual(places(differenceOf(PAIR.before, broken)), [["after", 2, 1]]);
    assert.deepStrictEqual(places(differenceOf(broken, `\n${broken}`)), [["before", 2, 1], ["after", 3, 1]]);

    writeFileSync(join(dir, "old.swim"), broken);
    writeFileSync(join(dir, "new.swim"), PAIR.after);
    const r = node("dist/cli.js", ["diff", "old.swim", "new.swim"], dir);
    const [problem] = first.problems;
    assert.strictEqual(r.stderr, `old.swim:${problem.line}:${problem.column}: ${problem.message}\n`);
    assert.strictEqual(problem.text, `${problem.message} (line 2, column 1)`);
  });

  it("blames no text for a difference that cannot be drawn", () => {
    const { problems } = differenceOf(PAIR.before, PAIR.after, { options: { theme: "none" } });
    assert.deepStrictEqual(problems.map((p) => p.box), [null]);
  });
});
