/**
 * The forms of a text with ids of steps (DD-130), there and back: the
 * properties that every text is held to, and the texts. The fast tier
 * (test/ids.test.js) runs a few seeds and every sample, the heavy tier
 * (test/heavy/ids.test.js) the rest (DD-110).
 */

import { readdirSync, readFileSync } from "node:fs";
import { parse, render, writeIds } from "../dist/index.js";
import { readSource } from "../dist/parser.js";
import { randomDiagram, richDiagram, rng } from "./generators.js";

const root = new URL("../", import.meta.url);

/** Every sample, the large ones too: its path below examples/, and its text */
export function samples() {
  const found = [];
  const walk = (folder) => {
    for (const entry of readdirSync(new URL(folder, root), { withFileTypes: true })) {
      if (entry.isDirectory()) walk(`${folder}${entry.name}/`);
      else if (entry.name.endsWith(".swim")) found.push([folder + entry.name, readFileSync(new URL(folder + entry.name, root), "utf8")]);
    }
  };
  walk("examples/");
  return found;
}

const LANES = "A = 営業\nB = 経理\nC = 倉庫\n";
/** Texts made to break the way back */
export const HARD = Object.entries({
  crlf: `${LANES}A: x --> B: y\nB: y --> A: x`.replaceAll("\n", "\r\n"),
  cr: `swimlane\n${LANES}A: x --> B: y\nB: y --> A: x\n`.replaceAll("\n", "\r"),
  "mixed line ends": "swimlane\r\nA = a\nA: x\r\nA: x\r",
  "byte order mark": `\uFEFF${LANES}A: x --> A: x`,
  "byte order mark and a first line": `\uFEFFswimlane\n${LANES}A: x --> A: x`,
  "no step": LANES,
  "one line": "A = x",
  "blank lines and a comment first": `\n\n# 図\n${LANES}A: x --> B: x`,
  "a comment behind the first line": `swimlane horizontal # 図\n${LANES}A: x --> A: x`,
  "full width": `${LANES}A：受注 ーー可ーー＞ B： <確認?>\nA：受注 --> C:z # メモ\nA：受注 。。＞ C:z`,
  "a name like an arrow": `${LANES}A: x-->ーーa ーー＞ y\nA: ーー補足 --> ーー補足\nA: x ーー＞ 。。z ＝＝＞ ーーa`,
  "across lanes": `# c\nswimlane screen\n${LANES}A+B: 会議 --> C: x\nB + A: 会議 --> C: y\nA+B: 会議 --> A: z\nA ＋ B：会議 --> z`,
  "names without lanes": `${LANES}A: x --> <y> --> z --> B: w\nA: <y> --no--> x\nB: w --> A: y\nA: y --> A: <y>`,
  "names like ids": `${LANES}A: @4 --> @5 --> A@1: q\nA: @4 --> B: r\nA: @1 --> A: ids 3 --> @`,
  lists: `${LANES}A: x --> {\n  ids 3\n  B: k --> ids 3\n  m\n} --> C: j\nC: j -->\n  # 注\n  A: x\n{\n  B: k\n  A: x --> m\n} -->\n  C: j`,
  "lines about steps": `${LANES}A: x=1 --> B: y\nnote A: x=1 = 見る --> B: y\nmark B: y\nlink B: y = a.svg\nlegend --> = 流れ\nphase 二\nA: x=1 --> C: q\nA: x=1`,
  "equals signs": `${LANES}A: 受付\nnote A: 受付＝3日\nnote A : 受付 = z = @3\nlink A: 受付=b.svg\nlink A: p = q = c.svg\nlink A: r = q=d.svg#@5\nA: p = q --> A: p`,
  "no spaces": `${LANES}A: x-->y-->B:z\nB:z--はい-->A:x<-->A:y---C:<x>\nA:x`,
  shapes: `${LANES}A: (a) --> ((b)) --> <c> --> [= d =] --> [[e]] --> [(f)] --> [/g/] --> [@h@] --> [>i>]\nA: a --> A: < c > --> A: <c> --> A: [@ h @]`,
  "characters read as spaces": "A = a\u000bb\nA:\u000bx\u0001y --> A: x\u0001y\nA: x\u0001y --> z\u2028 --> w\u2028v\nA: w\u2028v",
});

const withoutIds = (source) => JSON.stringify(parse(source), (key, value) => (key === "idNumber" ? undefined : value));

/** The long form with ids alone at random places, also above the only place that still has the name */
function mixed(long, random) {
  const lines = long.split(/(?<=\r\n|\r(?!\n)|\n)/);
  const refs = readSource(long).refs.map((ref) => ({ ...ref, text: lines[ref.line - 1].slice(ref.column - 1, ref.endColumn - 1) }));
  // An id means the first place that has the name: one that is written as the first of all, before any that is written otherwise
  const first = new Map();
  const kept = new Map();
  const closed = new Set();
  for (const ref of refs) {
    if (!first.has(ref.id)) first.set(ref.id, ref.text);
    if (ref.text !== first.get(ref.id)) closed.add(ref.id);
    else if (!closed.has(ref.id) && (!kept.has(ref.id) || random() < 0.5)) kept.set(ref.id, ref);
  }
  for (const ref of refs.reverse()) {
    if (kept.get(ref.id) === ref || ref.text !== first.get(ref.id) || !/^[^:：\s][^:：]*[^:：\s]: \S/.test(ref.text) || ref.text.startsWith("@") || random() < 0.2) continue;
    const line = lines[ref.line - 1];
    lines[ref.line - 1] = `${line.slice(0, ref.column - 1)}@${ref.idNumber}${line.slice(ref.endColumn - 1)}`;
  }
  return lines.join("");
}

/**
 * What is wrong with the forms of one text without ids: nothing, or the
 * names of the properties that it breaks.
 *
 * @param text - A text without an `ids` line
 * @param options - `draw`: the options to draw every form with; `seed`: for the ids alone at random places
 */
export function formProblems(text, { draw, seed = 1 } = {}) {
  const problems = [];
  const equal = (name, a, b) => {
    if (a !== b) problems.push(name);
  };
  const added = writeIds(text, "add");
  const short = writeIds(text, "short");
  const long = writeIds(text, "long");
  equal("remove(add(t)) = t", writeIds(added, "remove"), text);
  equal("remove(short(add(t))) = t", writeIds(writeIds(added, "short"), "remove"), text);
  equal("remove(long(t)) = t", writeIds(long, "remove"), text);
  equal("remove(t) = t", writeIds(text, "remove"), text);
  equal("short(add(t)) = short(t)", writeIds(added, "short"), short);
  equal("long(short(l)) = l", writeIds(writeIds(long, "short"), "long"), long);
  equal("short(long(s)) = s", writeIds(writeIds(short, "long"), "short"), short);
  equal("add(s) = s", writeIds(short, "add"), short);
  if (![[added, "add"], [short, "short"], [long, "long"], [text, "remove"]].every(([t, form]) => writeIds(t, form) === t)) problems.push("each is in its own form");
  if ([added, short, long].some((t) => writeIds(t, "remove") === t)) problems.push("none is in the form without ids");
  const alone = mixed(long, rng(seed));
  equal("long(ids alone anywhere) = l", writeIds(alone, "long"), long);
  equal("remove(ids alone anywhere) = t", writeIds(alone, "remove"), text);
  const meant = withoutIds(text);
  for (const [name, t] of Object.entries({ added, short, long, alone })) equal(`the diagram of ${name}`, withoutIds(t), meant);
  const { nodes } = parse(short);
  equal("numbers from 1, in the order of the text", new Set(nodes.map((n) => n.idNumber)).size, nodes.length);
  equal("no number above the count", Math.max(0, ...nodes.map((n) => n.idNumber)), nodes.length);
  if (draw) {
    const drawing = render(text, draw);
    for (const [name, t] of Object.entries({ added, short, long, alone })) equal(`the drawing of ${name}`, render(t, draw), drawing);
  }
  return problems;
}

/** Seeds of the generated texts, and how many of them the fast tier runs */
export const SEEDS = 300;
export const FAST_SEEDS = 12;
export const generated = (seed) => [
  [`randomDiagram(${seed})`, randomDiagram(seed)],
  [`richDiagram(${seed})`, richDiagram(seed).source],
];
