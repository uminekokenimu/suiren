/**
 * The page that sets suiren beside Mermaid's swimlanes (docs/COMPARISON.md):
 * both texts hold the same flow, the numbers under the pictures are those of
 * the stored pictures, and what the page says of suiren is what the code does.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import * as suiren from "../dist/index.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (file) => readFileSync(join(root, file), "utf8");
const page = read("docs/COMPARISON.md");
const swim = read("docs/comparison/incident.swim");
const mmd = read("docs/comparison/incident.mmd");
const cli = join(root, "dist/cli.js");

/** The lanes, steps, and arrows of Mermaid's text, by name */
function readMermaid(text) {
  const lanes = [];
  const steps = new Map();
  const arrows = [];
  for (const line of text.split("\n").map((l) => l.trim())) {
    const lane = /^subgraph \w+ \[(.+)\]$/.exec(line);
    const step = /^(\w+)(?:\(\[(.+)\]\)|\[(.+)\]|\{(.+)\})$/.exec(line);
    if (lane) lanes.push(lane[1]);
    else if (step) steps.set(step[1], { name: step[2] ?? step[3] ?? step[4], lane: lanes.at(-1), decision: step[4] !== undefined });
    else if (line.includes("-->")) {
      // a -- label --> b --> c
      const parts = line.split(/\s+(?:-- (.+?) )?-->\s+/);
      for (let i = 0; i + 2 < parts.length; i += 2) arrows.push([parts[i], parts[i + 1] ?? "", parts[i + 2]]);
    } else assert.ok(["", "end", "swimlane"].includes(line) || line.startsWith("%% "), `a line the test cannot read: ${line}`);
  }
  const name = (id) => {
    assert.ok(steps.has(id), `${id} is declared in a lane`);
    return steps.get(id).name;
  };
  return { lanes, steps: [...steps.values()], arrows: arrows.map(([from, label, to]) => [name(from), label, name(to)].join(" | ")) };
}

/**
 * What can be counted in a drawing, from the paths of its arrows: straight
 * pieces joined by rounded corners (a curve, or an arc that turns), with gaps
 * or small arcs where an arrow passes over another.
 */
function count(paths) {
  const near = (a, b) => Math.abs(a - b) < 0.01;
  let corners = 0;
  let straight = 0;
  const arrows = paths.map((d) => {
    const points = [];
    const before = corners;
    for (const [, command, rest] of d.matchAll(/([MLQA])([^MLQA]*)/g)) {
      const n = rest.trim().split(/[\s,]+/).map(Number);
      const end = n.slice(-2);
      const last = points.at(-1);
      if (command === "Q") {
        points.push(n.slice(0, 2));
        corners++;
      } else if (command === "A" && !near(end[0], last[0]) && !near(end[1], last[1])) {
        // The corner that the arc rounds goes on in the direction of the piece before it
        points.push(near(points.at(-2)[1], last[1]) ? [end[0], last[1]] : [last[0], end[1]]);
        corners++;
      }
      points.push(end);
    }
    if (corners === before) straight++;
    return points;
  });
  const pieces = arrows.flatMap((points, arrow) => points.slice(1).map((to, i) => ({ arrow, from: points[i], to })));
  const crossings = new Set();
  for (const h of pieces.filter((p) => near(p.from[1], p.to[1]))) {
    for (const v of pieces.filter((p) => p.arrow !== h.arrow && near(p.from[0], p.to[0]))) {
      const [x, y] = [v.from[0], h.from[1]];
      const inside = (value, a, b) => value > Math.min(a, b) + 0.5 && value < Math.max(a, b) - 0.5;
      if (inside(x, h.from[0], h.to[0]) && inside(y, v.from[1], v.to[1])) crossings.add(`${Math.round(x)},${Math.round(y)}`);
    }
  }
  return { arrows: arrows.length, corners, straight, crossings: crossings.size };
}

describe("the page beside Mermaid's swimlanes", () => {
  it("holds the same lanes, steps, arrows, and labels in both texts", () => {
    const parsed = suiren.parse(swim);
    const other = readMermaid(mmd);
    const laneName = new Map(parsed.lanes.map((lane) => [lane.alias, lane.displayName]));
    const label = new Map(parsed.nodes.map((node) => [node.id, node.label]));
    assert.deepStrictEqual(other.lanes, [...laneName.values()]);
    const steps = (list) => list.map((s) => `${s.lane}: ${s.name}${s.decision ? " (decision)" : ""}`).sort();
    assert.deepStrictEqual(steps(other.steps), steps(parsed.nodes.map((n) => ({ lane: laneName.get(n.lane), name: n.label, decision: n.type === "decision" }))));
    assert.deepStrictEqual(other.arrows, parsed.edges.map((e) => [label.get(e.from), e.label ?? "", label.get(e.to)].join(" | ")));
    assert.ok(page.includes(`six lanes, ${parsed.nodes.length} steps, ${parsed.edges.length} arrows`) && parsed.lanes.length === 6);
  });

  it("shows the two stored texts, with their numbers of lines", () => {
    assert.strictEqual(suiren.findSwimlaneBlocks(page)[0].source.trimEnd(), swim.trimEnd());
    assert.ok(page.includes(`\`\`\`text\n${mmd}\`\`\``));
    const lines = (text) => text.trimEnd().split("\n").length;
    assert.ok(page.includes(`(comparison/incident.swim)), ${lines(swim)} lines`));
    assert.ok(page.includes(`(comparison/incident.mmd)), ${lines(mmd)} lines`));
  });

  it("gives both texts, and the picture drawn from the page, the flow's name", () => {
    const name = /^# (.+)\n/.exec(swim)?.[1];
    assert.ok(name);
    assert.ok(mmd.startsWith(`%% ${name}\n`));
    assert.ok(page.includes(`![${name}](diagrams/comparison-suiren.svg)`));
  });

  it("says as of which version it is: the one in package.json", () => {
    const { version } = JSON.parse(read("package.json"));
    const named = /\bsuiren (?:after )?(\d+\.\d+\.\d+(?:-[\w.]+)?)/.exec(page.split("\n## As of\n")[1])?.[1];
    assert.strictEqual(named, version, "after a release, look through docs/COMPARISON.md and name the new version in its last section");
  });

  it("links both pictures and gives the numbers that can be counted in them", () => {
    const drawn = ["diagrams/comparison-suiren.svg", "diagrams/comparison-mermaid.svg"].map((picture) => {
      assert.ok(page.includes(`](${picture})`) && existsSync(join(root, "docs", picture)), picture);
      const svg = read(join("docs", picture));
      const paths = [...svg.matchAll(/<path class="suiren-edge[^>]* d="([^"]+)"/g), ...svg.matchAll(/<path d="(M[^"Z]+)" fill="none"\/>/g)].map((m) => m[1]);
      return { size: /viewBox="0 0 (\d+) (\d+)"/.exec(svg).slice(1).join(" × "), ...count(paths) };
    });
    const row = (name) => page.split("\n").find((line) => line.startsWith(`| ${name}`))?.split("|").slice(2, 4).map((cell) => cell.trim());
    assert.deepStrictEqual(row("Width × height"), drawn.map((d) => d.size));
    assert.deepStrictEqual(row("Places where two arrows cross"), drawn.map((d) => String(d.crossings)));
    assert.deepStrictEqual(row("Corners"), drawn.map((d) => String(d.corners)));
    assert.deepStrictEqual(row("Arrows without a corner"), drawn.map((d) => `${d.straight} of ${d.arrows}`));
  });

  it("names only commands, options, and functions of suiren that exist", () => {
    const help = execFileSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
    const flags = new Set([...page.matchAll(/(?<![\w-])--[a-z][a-z-]*/g)].map((m) => m[0]));
    assert.ok(flags.size >= 5);
    for (const flag of flags) assert.match(help, new RegExp(`^ +(?:-\\w, )?${flag}\\b`, "m"), flag);
    const commands = new Set([...page.matchAll(/(?:`suiren|dist\/cli\.js) ([a-z]+)(?=[ `])/g)].map((m) => m[1]));
    assert.deepStrictEqual([...commands].sort(), ["check", "diff", "markdown"]);
    for (const command of commands) assert.match(help, new RegExp(`^  suiren ${command} `, "m"));
    // Functions without a dot before them are suiren's; `mermaid.render` is not
    const functions = [...page.matchAll(/`(\w+)\(\)`/g)].map((m) => m[1]);
    assert.deepStrictEqual(functions.sort(), ["render", "renderScrollable"]);
    for (const name of functions) assert.strictEqual(typeof suiren[name], "function", name);
  });

  it("says of suiren's notation and drawings what they do", () => {
    const base = "S = Shop\nW = Store\n";
    const flow = `${base}S: Order --> W: Pack goods\n`;
    const shown = (text) => assert.ok(page.includes(text), `the page says ${text}`);
    shown("`group S, W = Our company`");
    assert.match(suiren.render(`${base}group S, W = Our company\nS: Order --> W: Pack\n`), /Our company/);
    shown("`S+W: Review`");
    assert.deepStrictEqual(suiren.parse(`${base}S: Order --> S+W: Review\n`).nodes.find((n) => n.label === "Review").lanes, ["S", "W"]);
    shown("`phase Repair`");
    assert.match(suiren.render(`${base}phase Repair\nS: Order --> W: Pack\n`), /Repair/);
    assert.notStrictEqual(suiren.render(flow, { numbered: true }), suiren.render(flow));
    assert.notStrictEqual(suiren.render(flow, { orientation: "horizontal" }), suiren.render(flow));
    for (const theme of ["light", "dark", "auto"]) assert.match(suiren.render(flow, { theme }), /^<svg/);
    assert.notStrictEqual(suiren.render(flow, { colors: { nodeStroke: "#ff0000" } }), suiren.render(flow));
    assert.notStrictEqual(suiren.render(`${flow}mark S: Order\n`), suiren.render(flow));
    assert.match(suiren.render(`${flow}link S: Order = https://example.com\n`), /<a /);
    assert.match(suiren.renderScrollable(flow), /sticky/);
    assert.strictEqual(suiren.render(swim), suiren.render(swim));
    // The shapes that the reference lists, and the plain box
    const shapes = read("docs/DSL.md").split("\n## Node Shapes\n")[1].split("\n###")[0].split("\n").filter((line) => /^\| .*`/.test(line));
    shown(`| ${shapes.length + 1} with the plain box |`);
    // A long Japanese name, at the width the page gives
    shown("`見積もりを` / `承諾する?` (`--wrap-width 128`)");
    const svg = suiren.render("C = 顧客\nC: 依頼 --> C: <見積もりを承諾する?>\n", { wrapWidth: 128 });
    assert.match(svg, />見積もりを<[^]*>承諾する\?</);
  });

  it("says of the check, the difference, and the packages what they give", () => {
    const [finding] = suiren.checkDiagram("S = Shop\nS: (Order) --> S: Pack goods\nS: pack goods --> S: ((Sent))\n");
    assert.match(finding.message, /'Pack goods' and 'pack goods'/);
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", cwd: root });
    const file = "docs/comparison/incident.swim";
    assert.ok(Array.isArray(JSON.parse(run("check", "--json", file).stdout)));
    const other = "examples/business/incident.swim";
    const drawing = run("diff", file, other);
    assert.match(drawing.stdout, /^<svg/);
    assert.notStrictEqual(drawing.stderr, "");
    assert.strictEqual(typeof JSON.parse(run("diff", "--json", file, other).stdout), "object");
    assert.deepStrictEqual(Object.keys(JSON.parse(read("package.json")).dependencies ?? {}), []);
  });
});
