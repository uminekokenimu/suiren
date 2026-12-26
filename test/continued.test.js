/**
 * A line that ends with an arrow goes on with the next line (DD-128): the
 * broken text means what the whole one means, everything written in it is
 * found where it stands, and what is no continuation is refused with a
 * message that says what to write.
 */

import { describe, it, before } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyEdits, checkDiagram, checkFixes, layout, locate, parse, renderLayout, renderSwimlaneHtml, findSwimlaneBlocks, renderMarkdown } from "../dist/index.js";
import { lineAnchors } from "../dist/anchors.js";
import { breakAt, breakPlaces } from "./broken.js";
import { randomDiagram, richDiagram } from "./generators.js";
import { prepareExtension } from "../vscode/prepare.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const LANES = "S = Sales\nW = Warehouse\n";
const edges = (source) => parse(LANES + source).edges.map((e) => `${e.from}${e.label ? ` ${e.label}` : ""}>${e.to}`);

describe("a line that ends with an arrow (DD-128)", () => {
  it("goes on with the step the next line begins with, for every arrow", () => {
    assert.deepStrictEqual(edges("S: Receive order -->\n  W: Check stock --yes-->\n  W: Ship"), ["S:Receive order>W:Check stock", "W:Check stock yes>W:Ship"]);
    for (const arrow of ["-->", "..>", "==>", "---", "<-->", "<..>", "<==>", "--a b-->", "..a..>", "==a==>", "--a---", "ーー＞", "ーーはいーー＞", "＝＝＞", "。。＞"]) {
      const whole = parse(`${LANES}S: A ${arrow} W: B`);
      assert.strictEqual(whole.edges.length, 1, arrow);
      for (const end of ["", "  ", " # why", "\t"]) assert.deepStrictEqual(parse(`${LANES}S: A ${arrow}${end}\nW: B`), whole, `${arrow}${end}`);
      assert.deepStrictEqual(parse(`${LANES}S: A ${arrow}\r\n    W: B`.replaceAll("\n", "\r\n").replaceAll("\r\r", "\r")), whole);
    }
  });

  it("carries the lane over, and takes comment lines between", () => {
    assert.deepStrictEqual(edges("W: A -->\nB -->\n# S: left out -->\n  # and this\nC"), ["W:A>W:B", "W:B>W:C"]);
  });

  it("opens a list on the next line, and goes on after a list", () => {
    const whole = edges("S: A --> W: B --> {\nC\nD\n} --> S: E --> F");
    assert.deepStrictEqual(edges("S: A -->\nW: B -->\n{\nC\nD\n} -->\nS: E -->\nF"), whole);
  });

  it("leaves names that only look like it, and lines whose text ends like an arrow", () => {
    for (const name of ["A ->", "A →", "A =>", "A --", "受注 ーーー"]) assert.deepStrictEqual(parse(`${LANES}S: ${name}\nS: B`).nodes.map((n) => n.label), [name, "B"]);
    const r = parse(`title From here -->\nS = Sales -->\nphase One -->\nS: B\nnote S: B = then -->\nS: C\nlegend --> = Flow -->\nS: D`);
    assert.deepStrictEqual([r.title, r.lanes[0].displayName, r.phases[0].name, r.nodes[0].notes, r.legend[0].text, r.edges.length], ["From here -->", "Sales -->", "One -->", ["then -->"], "Flow -->", 0]);
  });

  it("refuses what is no continuation, at the arrow", () => {
    const cases = [
      ["S: A -->", /Missing node after '-->'.*the text ends here/, "3:6"],
      ["S: A -->\n\n# c\n", /the text ends here|that line is blank/, "3:6"],
      ["S: A --yes-->\n \nW: B", /after '--yes-->'.*that line is blank/, "3:6"],
      ["S: A -->\n# c\n\nW: B", /that line is blank/, "3:6"],
      ["S: A -->\n  W: B -->\n", /the text ends here/, "4:8"],
      ["S: A --> {\nW: B\n} -->\n", /the text ends here/, "5:3"],
      ["S: A --> {\nW: B\n} -->\n{", /the next line begins with no step: '\{'/, "5:3"],
      ["S: A --> {\nW: B -->\nW: C\n}", /a member of a list does not go on/, "4:6"],
      ["S: A --> {\nW: B -->\n}", /a member of a list does not go on/, "4:6"],
      ["S: A -->\n--> W: B", /Missing node before or after an arrow/, "4:1"],
      ["--> W: B", /no line begins with an arrow \(to go on with the line above, put the arrow at the end of that line\)/, "3:1"],
      ["S: A\n  --> W: B", /no line begins with an arrow/, "4:3"],
    ];
    for (const line of ["C = Customer", "受付 = Desk", "phase Two", "group S, W = Us", "note S: A = Text", "mark S: A", "link S: A = a.svg", "title T", "legend --> = Flow", "swimlane", "```", "// c", "}"]) {
      cases.push([`S: A -->\n${line}`, new RegExp(`the next line begins with no step: '${line.replace(/[}]/g, "\\}")}'`), "3:6"]);
    }
    for (const [source, message, place] of cases) {
      assert.throws(() => parse(LANES + source), (e) => message.test(e.message) && (`${e.line}:${e.column}` === place || assert.fail(`${source}: ${e.line}:${e.column}`)), source);
      assert.throws(() => parse(LANES + source, { locale: "ja" }), (e) => /ステップ/.test(e.message) && `${e.line}:${e.column}` === place, source);
    }
    // With its lane, a step may have such a name; a bar holds "=" and is a step
    assert.deepStrictEqual(edges("S: A -->\nS: phase Two -->\n[= Ready =]"), ["S:A>S:phase Two", "S:phase Two>S:Ready"]);
    // After a step without its lane a thick arrow is an arrow, not the "=" of a lane
    assert.deepStrictEqual(edges("S: A -->\nPlan ==> W: B --> C ==>\nPlan ==a==>\nS: D"), ["S:A>S:Plan", "S:Plan>W:B", "W:B>W:C", "W:C>W:Plan", "W:Plan a>S:D"]);
    assert.throws(() => parse(`${LANES}S: A -->\nC = Plan ==> B`), /begins with no step/);
  });
});

describe("a broken statement and the whole one (DD-128)", () => {
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".swim") ? [join(dir, e.name)] : []));
  const texts = [
    ...walk(join(root, "examples")).filter((f) => !f.includes("large")).map((f) => [f.slice(root.length), readFileSync(f, "utf8").replace(/\r\n?/g, "\n")]),
    ...[1, 2, 3].flatMap((seed) => [[`random ${seed}`, randomDiagram(seed)], [`rich ${seed}`, richDiagram(seed, { notes: true, marks: true }).source]]),
  ];
  const sorted = (findings) => [...findings].sort((a, b) => (a.kind + a.message < b.kind + b.message ? -1 : 1));

  it("are the same diagram, with every place, finding, and fix where it is written", () => {
    let count = 0;
    for (const [name, source] of texts) {
      const whole = parse(source);
      const places = breakPlaces(source).filter((p) => !p.member);
      const wanted = locate(source);
      const findings = sorted(checkDiagram(source));
      const svg = renderLayout(layout(whole));
      const sets = [places, places.filter((_, k) => k % 2 === 0), ...places.filter((_, k) => k % 7 === 3).map((p) => [p])];
      for (const [k, set] of sets.entries()) {
        const broken = breakAt(source, set, k === 1 ? () => "\n# between\n\t" : undefined);
        let parsed;
        try {
          parsed = parse(broken.source);
        } catch (e) {
          // A step without its lane, named like a lane's definition
          assert.match(e.message, /begins with no step: 'x=y/, name);
          continue;
        }
        count++;
        assert.deepStrictEqual(parsed, whole, name);
        // The same parse draws the same; the sweep of DD-128 drew every one
        if (k === 0) assert.ok(renderLayout(layout(parsed)) === svg, name);
        const found = locate(broken.source);
        for (const key of ["mentions", "nodes", "edges"]) {
          assert.deepStrictEqual(found[key].map((x) => broken.back(x.line, x.column)), wanted[key].map((x) => `${x.line}:${x.column}`), `${name} ${key}`);
        }
        if (k > 1) continue;
        const now = sorted(checkDiagram(broken.source));
        assert.deepStrictEqual(now.map((f) => [f.message, broken.back(f.line, f.column)]), findings.map((f) => [f.message, `${f.line}:${f.column}`]), name);
        if (k === 0) now.forEach((f, i) => {
          const after = (text, finding) => checkFixes(text, finding).map((fix) => parse(applyEdits(text, fix.edits)));
          assert.deepStrictEqual(after(broken.source, f), after(source, findings[i]), `${name}: ${f.message}`);
        });
      }
    }
    assert.ok(count > 80, `${count} broken texts`);
  });

  it("have the same fixes for what was meant as syntax", () => {
    const cases = [
      ["S: <Paid?> --> |yes| W: Ship\nS: <Paid?> --no--> W: Wait", "looks-like-label", 0],
      ["S: <Paid?> --> |yes| Ship --> W: Send\nS: <Paid?> --no--> W: Wait", "looks-like-label", 1],
      ["S: Receive -- W: Pick --> W: Done", "looks-like-step", 1],
      ["S: Receive --> W: Pick -> S: Ship --> W: Done", "looks-like-arrow", 1],
      ["S: Receive --> { W: Pick, W: Pack } --> W: Done", "looks-like-shape", 1],
      ["S: <Ok?> --yes--> W: Go\nS: <Ok?> --Yes--> W: Go\nS: <Ok?> --no--> W: Stop", "repeated-answer", 1],
      ["S: Receive --> W: <- S: Ship", "looks-like-arrow", 0],
    ];
    for (const [text, kind, atLeast] of cases) {
      const source = LANES + text;
      const broken = breakAt(source, breakPlaces(source)).source;
      const fixes = (s) => checkDiagram(s).filter((f) => f.kind === kind).flatMap((f) => checkFixes(s, f).map((fix) => parse(applyEdits(s, fix.edits))));
      assert.notStrictEqual(broken, source);
      assert.deepStrictEqual(fixes(broken), fixes(source), text);
      assert.ok(fixes(broken).length >= atLeast, `${text}: ${fixes(broken).length}`);
    }
    // The label goes into the arrow on the line above, and into no text that only ends like one
    const piped = `${LANES}S: <Paid?> --> # then\n  |yes| Ship`;
    const [fix] = checkFixes(piped, checkDiagram(piped).find((f) => f.kind === "looks-like-label"));
    assert.strictEqual(applyEdits(piped, fix.edits), `${LANES}S: <Paid?> --yes--> # then\n  Ship`);
    const noted = `${LANES}S: A --> S: |yes| Go\nnote S: A = see -->\nS: |yes| Go`;
    assert.deepStrictEqual(checkFixes(noted, checkDiagram(noted).find((f) => f.kind === "looks-like-label")), []);
  });

  it("warn about a line in the first column that goes on, and indent it", () => {
    const head = "S = Sales\n";
    const cut = `${head}S: (Go) --> S: <Paid?>\nS: <Paid?> --no--> S: Remind -->\nS: <Paid?> --yes--> S: ((Book))`;
    const found = (source, locale) => checkDiagram(source, { locale }).filter((f) => f.kind === "unindented-line");
    const [f, ...more] = found(cut);
    assert.deepStrictEqual([f.severity, f.line, f.column, f.nodes, more.length], ["warning", 4, 1, ["S:Remind", "S:Paid?"], 0]);
    assert.strictEqual(
      f.message,
      "The line 'S: <Paid?> --yes--> S: ((Book))' is not indented and goes on with the line above, which ends with an arrow ('S: <Paid?> --no--> S: Remind -->'): indent this line if that is meant, or finish the line above (write the step its arrow leads to, or take the arrow off)"
    );
    assert.match(found(cut, "ja")[0].message, /字下げ/);
    const fixes = checkFixes(cut, f);
    assert.deepStrictEqual(fixes.map((fix) => [fix.title, fix.preferred]), [["Indent the line, which goes on with the one above", undefined]]);
    const fixed = applyEdits(cut, fixes[0].edits);
    assert.strictEqual(fixed, cut.replace("\nS: <Paid?> --yes", "\n  S: <Paid?> --yes"));
    assert.deepStrictEqual([found(fixed), parse(fixed)], [[], parse(cut)]);
    // Finished instead, the line above leaves nothing to warn about
    assert.deepStrictEqual(found(cut.replace("Remind -->", "Remind")), []);
    const lines = (source) => found(head + source).map((x) => x.line);
    // Any indentation will do, a comment between counts for nothing, and each line gets its own
    for (const space of [" ", "  ", "\t", "　"]) assert.deepStrictEqual(lines(`S: A -->\n${space}S: B`), [], JSON.stringify(space));
    assert.deepStrictEqual(lines("S: A -->\n# c\n  S: B"), []);
    assert.deepStrictEqual(lines("S: A -->\n  # c\nS: B -->\nC"), [4, 5]);
    // "{" begins a statement of its own too, and "} -->" goes on like any line
    assert.deepStrictEqual(lines("S: A -->\n{\nS: B\nS: C\n} -->\nS: D"), [3, 7]);
    assert.deepStrictEqual(lines("S: A -->\n  {\nS: B\nS: C\n} -->\n  S: D"), []);
    const list = head + "S: A -->\n{\nS: B\n}";
    assert.deepStrictEqual(parse(applyEdits(list, checkFixes(list, found(list)[0])[0].edits)), parse(list));
    // Long lines are quoted in part: the end of one, the beginning of the other
    assert.match(found(`${head}S: ${"𠮷".repeat(60)} -->\nS: ${"あ".repeat(60)}`)[0].message, /'S: あ{36}…'.*\('…𠮷{35} -->'\)/u);
  });

  it("anchor a step to the line it is written on, and tell errors in Markdown there", () => {
    const source = `${LANES}S: A -->\n  W: B -->\n  W: C`;
    assert.deepStrictEqual(lineAnchors(locate(source), layout(parse(source))).map((a) => [a.line, a.id]), [[3, "S:A"], [4, "W:B"], [5, "W:C"]]);
    assert.match(renderSwimlaneHtml(source, { lineAnchors: true }).html, /&quot;4&quot;:\[&quot;W:B&quot;\],&quot;5&quot;:\[&quot;W:C&quot;\]/);
    const markdown = `- item\n\n  \`\`\`swimlane\n  S = Sales\n  S: A -->\n    B -->\n  \`\`\`\n`;
    assert.strictEqual(findSwimlaneBlocks(markdown).length, 1);
    assert.match(renderMarkdown(markdown), /\(line 6, column 7\): Missing node after/);
  });
});

describe("a broken statement in VS Code (DD-128)", () => {
  let swim;
  before(async () => {
    prepareExtension();
    swim = await import("../vscode/swim.mjs");
  });
  const offered = (marked) => {
    const at = marked.indexOf("|");
    const lines = marked.slice(0, at).split("\n");
    return swim.completions(marked.replace("|", ""), "swimlane", lines.length, lines.at(-1).length + 1).map((c) => `${c.kind} ${c.label}`);
  };
  const FLOW = `${LANES}S: Receive --> W: Ship\n`;

  it("completes the start of a line that goes on with the lanes and the steps of the lane carried over", () => {
    const lanes = ["lane S", "lane W"];
    assert.deepStrictEqual(offered(`${FLOW}W: Pack -->\n  |`), [...lanes, "step Ship", "step Pack"]);
    assert.deepStrictEqual(offered(`${FLOW}W: Pack -->\n  # why\n  |\n`), [...lanes, "step Ship", "step Pack"]);
    assert.deepStrictEqual(offered(`${FLOW}S: Ask -->\nCheck --yes-->\n  |`), [...lanes, "step Receive", "step Ask", "step Check"]);
    assert.deepStrictEqual(offered(`${FLOW}W: Pack -->\n  phase |`), [...lanes, "step Ship", "step Pack"]);
    assert.deepStrictEqual(offered(`${FLOW}W: Pack -->\n  S: |`), ["step Receive"]);
    assert.ok(offered(`${FLOW}note S: Receive = see -->\n|`).includes("keyword phase"));
    assert.ok(offered(`${FLOW}W: Pack\n|`).includes("keyword phase"));
  });

  it("reads a thick arrow at the end of a line as one", () => {
    assert.deepStrictEqual(offered(`${FLOW}W: Pack -->\nPlan ==>\n  |`), ["lane S", "lane W", "step Ship", "step Pack", "step Plan"]);
  });

  it("keeps the outline while the next step is not written yet", () => {
    assert.deepStrictEqual(swim.outline(`${FLOW}W: Pack -->\n\nS: Bill`).map((l) => l.steps.map((s) => s.name)), [["Receive", "Bill"], ["Ship", "Pack"]]);
  });

  it("renames, finds, fixes, and tells problems on the lines where things are written", () => {
    const text = `${LANES}S: Receive -->\n  W: Ship -->\n  Pack\nW: Ship --> S: Bill`;
    assert.deepStrictEqual(swim.referencesAt(text, "swimlane", 4, 6).map((r) => [r.line, r.column]), [[4, 6], [6, 4]]);
    const { edits } = swim.renameEdits(text, "swimlane", 5, 4, "Wrap");
    assert.strictEqual(applyEdits(text, edits), text.replace("Pack", "Wrap"));
    // A name that would make the line one of its own kind is refused
    assert.ok(swim.renameEdits(text, "swimlane", 5, 4, "phase Two").error);
    assert.deepStrictEqual(swim.diagnosticsFor(`${LANES}S: A --yes-->\n`, "swimlane").map((d) => [d.line, d.column, d.severity]), [[3, 6, "error"]]);
    const back = previewLines(swim.previewSteps(text));
    assert.deepStrictEqual(back, [[2, "S:Receive"], [3, "W:Ship"], [4, "W:Pack"], [5, "W:Ship"]]);
  });
  const previewLines = (steps) => steps.anchors.map((a) => [a.line, a.id]);
});
