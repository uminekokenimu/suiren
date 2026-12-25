/**
 * Seeded diagram generators shared by the fast tests and the heavy tier
 * (test/heavy/), so a failing seed is reproducible in either.
 */

import { wrapText } from "../dist/wrap.js";
import { getTextEm } from "../dist/utils.js";

/** Small deterministic pseudo-random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HUBS = [
  (n) => n,
  (n) => `<${n}?>`,
  (n) => `[= ${n} =]`,
  (n) => `((${n}))`,
  (n) => `[[ ${n} ]]`,
];

/**
 * Builds a diagram where many steps flow into one hub and the hub (or a
 * plain step after it) fans out to many steps.
 */
export function hubDiagram(seed) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const laneCount = 2 + Math.floor(r() * 6);
  const lanes = Array.from({ length: laneCount }, (_, i) => `L${i}`);
  const lines = ["swimlane", ...lanes.map((l, i) => `${l} = 工程 ${i}`)];
  const hubShape = HUBS[seed % HUBS.length];
  const hub = `${pick(lanes)}: ${hubShape(`Hub ${seed}`)}`;
  const fanIn = 5 + Math.floor(r() * 36);
  lines.push(`${pick(lanes)}: (Start) --> ${pick(lanes)}: Plan`);
  for (let k = 0; k < fanIn; k++) {
    const lane = pick(lanes);
    const label = r() < 0.15 ? `--part ${k}-->` : "-->";
    lines.push(`${pick(lanes)}: Plan --> ${lane}: Part ${k} ${label} ${hub}`);
  }
  // Fan-out from the hub, or from a plain step after an end hub
  const from = hubShape === HUBS[3] ? null : hub;
  if (from) {
    const fanOut = 2 + Math.floor(r() * 20);
    for (let k = 0; k < fanOut; k++) {
      const label = hubShape === HUBS[1] ? `--case ${k}-->` : "-->";
      lines.push(`${from} ${label} ${pick(lanes)}: Next ${k} --> ${pick(lanes)}: ((Done))`);
    }
  }
  return lines.join("\n");
}

const WORDS = ["Check", "Approve", "Ship", "確認", "承認", "発送", "Review Order", "請求書発行", "OK", "A"];
const SHAPES = [(n) => n, (n) => n, (n) => n, (n) => `<${n}?>`, (n) => `[[ ${n} ]]`, (n) => `[(${n})]`, (n) => `[/${n}/]`];

/**
 * A small flow for the scenarios (DD-088): a start and three to seven steps,
 * a third of them decisions, with arrows between any two, so that loops
 * cross, lie one in another, and have several ways in; answers with and
 * without a label, lines without a head and with two.
 */
export function smallFlow(seed) {
  const r = rng(seed);
  const steps = Array.from({ length: 3 + Math.floor(r() * 5) }, (_, i) => (r() < 0.35 ? `<s${i}>` : `s${i}`));
  const pick = () => steps[Math.floor(r() * steps.length)];
  const lines = ["A = One", `A: (Go) --> A: ${steps[0]}`];
  for (let k = 2 + Math.floor(r() * steps.length * 1.6); k > 0; k--) {
    const head = r();
    const from = pick();
    lines.push(`A: ${from} ${head < 0.05 ? "---" : head < 0.1 ? "<-->" : head < 0.4 ? "--yes-->" : "-->"} A: ${pick()}`);
  }
  return lines.join("\n");
}

/** Builds a random but valid DSL source. */
export function randomDiagram(seed) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const laneCount = 1 + Math.floor(r() * 6);
  const lanes = Array.from({ length: laneCount }, (_, i) => `L${i}`);
  const nodeCount = 2 + Math.floor(r() * 14);
  const nodes = Array.from({ length: nodeCount }, (_, i) => {
    const lane = pick(lanes);
    const name = `${pick(WORDS)} ${i}`;
    const shape = i === 0 ? (n) => `(${n})` : i === nodeCount - 1 ? (n) => `((${n}))` : pick(SHAPES);
    return `${lane}: ${shape(name)}`;
  });
  const lines = ["swimlane", ...lanes.map((l, i) => `${l} = Lane ${i} 部門`)];
  // A main chain, then random extra edges (forward, backward, and self-loops)
  for (let i = 1; i < nodeCount; i++) {
    const label = r() < 0.3 ? `--${pick(["Yes", "No", "はい", "差戻し"])}-->` : "-->";
    lines.push(`${nodes[i - 1]} ${label} ${nodes[i]}`);
  }
  const extra = Math.floor(r() * nodeCount);
  for (let k = 0; k < extra; k++) {
    const a = nodes[Math.floor(r() * nodeCount)];
    const b = nodes[Math.floor(r() * nodeCount)];
    lines.push(`${a} --> ${b}`);
  }
  return lines.join("\n");
}

const EN = ["Check", "Approve", "Ship", "Review order", "Pack items", "Notify customer", "Receive payment", "Plan", "Build image", "Flash", "Audit", "Escalate", "Observe 4 h", "OrderCreated", "Q&A", "C#", "Item #1", "x=y", "Re-check", "Done", "A", "OK?", "Tést ünïcode", "Name 'quoted'", 'Say "hi"', "Very long step name that keeps going and going for a while", "ab", "Ready", "Wait", "Start"];
const JA = ["確認", "承認", "発送", "注文受付", "請求書発行", "在庫確認", "顧客へ通知", "部品揃い", "加工指示", "検査", "出荷準備完了", "とても長い工程名がここに続きますがどこかで折り返されるはずです", "ＯＫ", "手順１", "再確認", "完了", "𠮷田", "👍 Good", "混合 mixed 名前", "全角　空白"];
const LANE_NAMES = ["Customer", "Sales", "Warehouse", "営業部", "倉庫", "品質保証", "Cloud API", "Device", "A very long lane title that wraps", "IT", "総務部門の担当者", "X"];
const RICH_SHAPES = {
  plain: (n) => n,
  decision: (n) => `<${n}>`,
  start: (n) => `(${n})`,
  end: (n) => `((${n}))`,
  bar: (n) => `[= ${n} =]`,
  sub: (n) => `[[ ${n} ]]`,
  store: (n) => `[(${n})]`,
  doc: (n) => `[/${n}/]`,
  timer: (n) => `[@ ${n} @]`,
  message: (n) => `[> ${n} >]`,
};
const KINDS = ["-->", "-->", "-->", "-->", "..>", "==>", "---", "<-->", "<..>", "<==>"];
/**
 * Text that is hard on XML and HTML but valid inside a step name (DD-059):
 * markup, entities, quotes, a CDATA end, control characters (read as
 * spaces), and invisible characters. No "--": it would start an arrow.
 */
const HOSTILE = ["<b>x</b>", "&amp;", "&lt;script&gt;", "&#x3C;", "]]>", "a < b && b > c", '"q"', "'s'", "\\", "100%", "\u000B", "\u0001", "\u200B", "\u202E", "\uFEFF", "\u00AD", "\u2028", "\uFFFE"];
/** Lane names and legend text may also hold "--" and comment marks */
const HOSTILE_ANYWHERE = [...HOSTILE, "a -- b", "<!-- c -->", "--", "x--y", "-->"];
/**
 * What is drawn of a name: the parser reads control characters and line
 * separators as spaces, and the renderer leaves out what XML forbids
 */
const asParsed = (name) => name.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029]/g, " ").replace(/[\uFFFE\uFFFF]/g, "").trim();
const GROUP_NAMES = ["Our company", "自社", "Partners", "A group with a long name that wraps over its lanes", "IT", "市役所"];
const PHASE_NAMES = ["Plan", "Day 1", "起案", "回付・審査", "A phase with a long title that wraps", "Execution"];
const TITLE_TEXTS = ["Order processing", "受注から出荷まで", "転入の手続き（市民が窓口を回る：住民登録、国民健康保険、児童手当、転校）", "A title long enough to wrap over the width of a small drawing, with many words in it", "Supercalifragilisticexpialidocious-and-a-word-longer-than-any-small-drawing-is-wide", "See https://example.com/processes/order-to-cash/a/path/that/has/no/space/anywhere/and/so/does/not/break/at/all/while/it/goes/on/and/on", "Pneumonoultramicroscopicsilicovolcanoconiosis", "Q3", "x = 1: title"];
const NOTE_TEXTS = ["Within 3 business days", "本人確認書類、マイナンバーカード", "Form A-12", "x = 1 --> see the manual", "Over ¥1,000,000: the president signs", "A long note that says what to bring to the counter and when the counter closes", "締切：毎月25日", "=", "XQV: TAMB"];
const LABELS = ["Yes", "No", "はい", "いいえ", "差戻し", "part 3", "ok", "retry", "A long label on an arrow", "sync", "承認済み"];

/** Writes an arrow of a kind with a label */
function arrow(kind, label) {
  if (!label) return kind;
  const two = kind.startsWith("<");
  const body = two ? kind.slice(1) : kind;
  const c = body[0]; // '-', '.', '='
  const head = body.endsWith(">") ? ">" : "-";
  const core = `${c}${c}${label}${c}${c}${head}`;
  return two ? `<${core}` : core;
}

/**
 * Builds a random but valid DSL source that uses the whole DSL (DD-057):
 * every shape and kind of line, labels, chains, the same-lane shorthand,
 * lists, parallel work, links, legends, comments, blank lines, header words
 * (orientation and mode), and CRLF line endings; Japanese and unusual names.
 *
 * With `hostile`, names, labels, and legends also carry text that is hard on
 * XML (DD-059); it is drawn from a second generator, so a seed gives the same
 * structure with and without it.
 *
 * With `phases`, `phase` lines stand between the other lines (DD-075), some
 * of them with a name used before; they too are drawn from a generator of
 * their own, so a seed gives the same steps and arrows with and without.
 *
 * With `records`, a few steps (the first one among them) get a data store
 * or a document that only they touch, in their lane or in another one: the
 * record that stands beside its step (DD-048). The chain alone never makes
 * one, and a first step with a record broke the layout unnoticed.
 *
 * With `groups`, some lanes that stand next to each other are a group
 * (DD-076), from a generator of its own as well.
 *
 * With `notes`, `marks`, and `numbered`, some steps get notes (also two
 * paragraphs, and one written twice; DD-078), some are marked (DD-080),
 * and the first line numbers the steps (DD-079); each from a generator of
 * its own. Steps whose names hold an equals sign beside a space take no
 * note: the text would begin there.
 *
 * With `title`, a `title` line (DD-081) stands at the top, below the lanes,
 * or at the end: short, Japanese, long enough to wrap, or one word wider
 * than a small drawing; hostile with `hostile`. From a generator of its own.
 *
 * With `spans`, one or two steps (a plain step, a subprocess, a data store
 * or a document) lie across two to four lanes that stand next to each other
 * ("S+L: Name"), written so at every reference;
 * from a generator of its own, and only under seeds whose fingerprints are
 * not recorded. With `far` too, its lanes need not stand next to each other
 * (DD-124): the home lane and one or two others among three or more lanes,
 * with at least one lane in between.
 *
 * @param {number} seed
 * @param {{ lanes?: number, nodes?: number, noHeader?: boolean, hostile?: boolean, phases?: boolean, records?: boolean, groups?: boolean, notes?: boolean, marks?: boolean, numbered?: boolean, title?: boolean, spans?: boolean, far?: boolean }} [opts] - Fixed counts, no header line, hostile text, phases, records, groups of lanes, notes, marks, numbers, a title, steps across lanes
 * @returns {{ source: string, labels: string[], title?: string }} The source, every step's name, and the title as it is drawn
 */
export function richDiagram(seed, opts = {}) {
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const chance = (p) => r() < p;
  // Hostile text never draws from r, so it does not change what a seed builds
  const h = opts.hostile ? rng(seed * 31 + 17) : null;
  const hostile = (text, list = HOSTILE, p = 0.35) => (h && h() < p ? `${text} ${list[Math.floor(h() * list.length)]}` : text);
  const laneCount = opts.lanes ?? 1 + Math.floor(r() * 8);
  const lanes = Array.from({ length: laneCount }, (_, i) => (chance(0.2) ? `lane_${i}` : chance(0.2) ? `L${i}x` : `L${i}`));
  const laneName = (i) => (chance(0.1) ? `${pick(LANE_NAMES)} ${i}` : chance(0.5) ? pick(LANE_NAMES) : `Lane ${i}`);
  const header = [];
  if (!opts.noHeader && chance(0.8)) {
    const words = ["swimlane"];
    if (chance(0.3)) words.push(pick(["horizontal", "vertical", "Horizontal"]));
    if (chance(0.4)) words.push(pick(["document", "screen", "overview", "Screen"]));
    if (chance(0.3) && words.length === 3) [words[1], words[2]] = [words[2], words[1]];
    header.push(words.join(" "));
  }
  if (chance(0.3)) header.push(`# ${pick(["Title of the diagram", "図のタイトル", "A comment"])}`);
  const laneLines = lanes.map((l, i) => `${l} = ${hostile(laneName(i), HOSTILE_ANYWHERE, 0.5)}${chance(0.1) ? "  # lane comment" : ""}`);

  if (opts.groups) {
    // Runs of one to three lanes, with lanes that are in no group between some of them
    const g = rng(seed * 53 + 29);
    for (let at = 0; at < lanes.length; ) {
      const size = 1 + Math.floor(g() * 3);
      if (g() < 0.6) {
        const members = lanes.slice(at, at + size);
        if (g() < 0.3) members.reverse();
        const name = GROUP_NAMES[Math.floor(g() * GROUP_NAMES.length)];
        const hard = g();
        laneLines.push(`group ${members.join(g() < 0.5 ? ", " : ",")} = ${h && hard < 0.4 ? `${name} ${HOSTILE_ANYWHERE[Math.floor(g() * HOSTILE_ANYWHERE.length)]}` : name}`);
      }
      at += size;
    }
  }

  const nodeCount = opts.nodes ?? 2 + Math.floor(r() * 24);
  const nodes = {};
  const list = [];
  const shapeWeights = ["plain", "plain", "plain", "plain", "plain", "decision", "decision", "sub", "store", "doc", "timer", "message", "bar", "start", "end"];
  for (let i = 0; i < nodeCount; i++) {
    const lane = pick(lanes);
    const base = chance(0.4) ? pick(JA) : pick(EN);
    let name = chance(0.5) ? `${base} ${i}` : base;
    // Unique per lane
    while (Object.values(nodes).some((n) => n.lane === lane && n.name === name)) name = `${name} ${i}`;
    const shape = i === 0 ? (chance(0.7) ? "start" : "plain") : i === nodeCount - 1 ? (chance(0.7) ? "end" : "plain") : pick(shapeWeights);
    name = hostile(name);
    // Still unique as the parser reads it: hostile text that it trims (a byte order
    // mark, a line separator) makes no other name (seed 20261238, hostile)
    while (Object.values(nodes).some((n) => n.lane === lane && asParsed(n.name) === asParsed(name))) name = `${name} ${i}`;
    const id = `${lane}:${name}`;
    nodes[id] = { lane, name, shape };
    list.push(id);
  }
  // Steps across lanes, from a generator of their own: a step of a shape that
  // may lie across lanes covers its lane and one to three lanes beside it
  const spans = new Map();
  if (opts.spans && laneCount >= 2) {
    const sp = rng(seed * 73 + 47);
    const count = 1 + Math.floor(sp() * 2);
    // A few tries, as some steps may not lie across lanes
    for (let k = 0; k < 8 && spans.size < count; k++) {
      const id = list[Math.floor(sp() * list.length)];
      const n = nodes[id];
      const home = lanes.indexOf(n.lane);
      const width = Math.min(laneCount, 2 + Math.floor(sp() * 3));
      const first = Math.max(0, home - width + 1) + Math.floor(sp() * (Math.min(home, laneCount - width) - Math.max(0, home - width + 1) + 1));
      let covered = lanes.slice(first, first + width);
      if (opts.far && laneCount >= 3) {
        // Lanes with one in between: the home lane and one or two others, not all neighbours
        const far = lanes.filter((l, k) => Math.abs(k - home) >= 2);
        if (far.length === 0) continue;
        const picked = [n.lane, far[Math.floor(sp() * far.length)]];
        const more = lanes.filter((l) => !picked.includes(l));
        if (sp() < 0.4) picked.push(more[Math.floor(sp() * more.length)]);
        const at = picked.map((l) => lanes.indexOf(l)).sort((a, b) => a - b);
        covered = at.map((k) => lanes[k]);
      }
      // Only these shapes may; no other step in a covered lane may have its name (it would be this step)
      const clash = Object.entries(nodes).some(([other, o]) => other !== id && covered.includes(o.lane) && asParsed(o.name) === asParsed(n.name));
      if (!["plain", "sub", "store", "doc"].includes(n.shape) || spans.has(id) || clash) continue;
      // The home lane is written first, the others in any order
      const others = covered.filter((l) => l !== n.lane);
      if (sp() < 0.5) others.reverse();
      spans.set(id, [n.lane, ...others].join(sp() < 0.2 ? " + " : "+"));
    }
  }
  const spanWritten = new Set();
  const ref = (id, { shapeless = false, sameLane = false } = {}) => {
    const n = nodes[id];
    const text = shapeless && chance(0.5) ? n.name : RICH_SHAPES[n.shape](n.name);
    // A step across lanes is named with all its lanes every time, also where
    // another step would take the lane of the step before it
    if (spans.has(id)) {
      if (!sameLane) spanWritten.add(id);
      return `${spans.get(id)}: ${text}`;
    }
    if (sameLane) return text;
    return `${n.lane}: ${text}`;
  };
  const lines = [];
  // Main chain in a few lines, with same-lane shorthand sometimes
  let i = 1;
  while (i < nodeCount) {
    const len = 1 + Math.floor(r() * 4);
    let line = ref(list[i - 1]);
    for (let k = 0; k < len && i < nodeCount; k++, i++) {
      const kind = pick(KINDS);
      const label = chance(0.3) ? pick(LABELS) : "";
      const prev = list[i - 1];
      const cur = list[i];
      const same = nodes[prev].lane === nodes[cur].lane && chance(0.5);
      line += ` ${arrow(kind, label)} ${ref(cur, { shapeless: true, sameLane: same })}`;
    }
    if (chance(0.1)) line += "   # inline comment";
    lines.push(line);
  }
  // A step across lanes that the chain only reached where a step may leave out its lane gets a line of its own, as before
  for (const id of spans.keys()) if (!spanWritten.has(id)) lines.push(ref(id));
  // Extra edges: loops, merges, self loops
  const extra = Math.floor(r() * nodeCount);
  for (let k = 0; k < extra; k++) {
    const a = pick(list);
    const b = pick(list);
    const kind = pick(KINDS);
    const label = chance(0.3) ? pick(LABELS) : "";
    lines.push(`${ref(a, { shapeless: true })} ${arrow(kind, label)} ${ref(b, { shapeless: true })}`);
  }
  // Parallel work: a fork bar, branches, a join
  if (laneCount >= 2 && chance(0.4)) {
    const fl = pick(lanes);
    const fork = `${fl}: [= Fork ${seed} =]`;
    const join = `${fl}: [= Join ${seed} =]`;
    const branches = 2 + Math.floor(r() * 4);
    const before = pick(list);
    lines.push(`${ref(before, { shapeless: true })} --> ${fork}`);
    for (let b = 0; b < branches; b++) {
      const bl = pick(lanes);
      lines.push(`${fork} --> ${bl}: Branch ${seed}-${b} --> ${join}`);
    }
    lines.push(`${join} --> ${ref(pick(list), { shapeless: true })}`);
  }
  // Lists: fan-out, fan-in, both, with chain members and a label
  if (chance(0.5)) {
    const from = pick(list);
    const to = pick(list);
    const members = 2 + Math.floor(r() * 8);
    const form = pick(["out", "in", "both"]);
    const label = chance(0.3) ? arrow("-->", pick(LABELS)) : "-->";
    const open = form === "in" ? "{" : `${ref(from, { shapeless: true })} ${label} {`;
    lines.push(open);
    for (let m = 0; m < members; m++) {
      // The first member of a fan-in list names its lane (nothing before it to take one from)
      const lane = chance(0.5) || (form === "in" && m === 0) ? pick(lanes) : null;
      const name = `${pick(["Part", "部品", "Bolt M4×12"])} ${seed}-${m}`;
      const member = lane ? `${lane}: ${name}` : name;
      const chain = chance(0.2) ? ` --> ${pick(["Wash", "洗浄", "Dry"])} ${m}` : "";
      lines.push(`  ${member}${chain}${chance(0.2) ? "   # member" : ""}`);
    }
    lines.push(form === "out" ? "}" : `} --> ${ref(to, { shapeless: true })}`);
  }
  // Links and legends
  if (chance(0.4)) {
    const target = pick(["other.svg", "../x/y.svg#top", "https://example.com/a?b=1", "mailto:a@example.com", "notes.md"]);
    lines.push(`link ${ref(pick(list), { shapeless: true })} = ${target}`);
  }
  if (chance(0.3)) {
    for (const k of new Set([pick(KINDS), pick(KINDS)])) lines.push(`legend ${k} = ${hostile(pick(["Material", "Messages", "制御", "Record"]), HOSTILE_ANYWHERE, 0.6)}`);
  }
  if (h) {
    // Steps whose names hold "--": on a line of their own, or last on a line
    lines.push(`${lanes[0]}: Pre--check ${seed}`, `${ref(list[0], { shapeless: true })} --> ${lanes[0]}: tail-- ${seed}`, `${lanes[0]}: <a--b ${seed}>`);
  }
  // Records, from a generator of their own
  const recordNames = [];
  if (opts.records) {
    const rec = rng(seed * 47 + 13);
    const count = 1 + Math.floor(rec() * 3);
    for (let k = 0; k < count; k++) {
      // The first record belongs to the first step, which nothing leads to in most diagrams
      const id = k === 0 ? list[0] : list[Math.floor(rec() * list.length)];
      const step = nodes[id];
      const lane = rec() < 0.75 ? step.lane : lanes[Math.floor(rec() * lanes.length)];
      const name = `${rec() < 0.5 ? "Ledger" : "台帳"} ${seed}-${k}`;
      const shape = rec() < 0.5 ? `[(${name})]` : `[/${name}/]`;
      lines.push(`${spans.get(id) ?? step.lane}: ${RICH_SHAPES[step.shape](step.name)} ${rec() < 0.5 ? "---" : "..>"} ${lane}: ${shape}`);
      recordNames.push(name);
    }
  }
  // Notes and marks, from generators of their own; never on a bar (DD-078, DD-080)
  const takes = (id) => nodes[id].shape !== "bar";
  if (opts.notes) {
    const nt = rng(seed * 59 + 31);
    for (const id of list) {
      if (!takes(id) || /(^|\s)[=＝]|[=＝](\s|$)/.test(nodes[id].name) || nt() > 0.35) continue;
      const paragraphs = nt() < 0.25 ? 2 : 1;
      for (let k = 0; k < paragraphs; k++) {
        const text = NOTE_TEXTS[Math.floor(nt() * NOTE_TEXTS.length)];
        const hard = nt();
        const which = HOSTILE_ANYWHERE[Math.floor(nt() * HOSTILE_ANYWHERE.length)];
        const line = `note ${ref(id, { shapeless: nt() < 0.5 })} ${nt() < 0.2 ? "＝" : "="} ${h && hard < 0.4 ? `${text} ${which}` : text}`;
        lines.push(line);
        if (nt() < 0.1) lines.push(line);
      }
    }
  }
  if (opts.marks) {
    const mk = rng(seed * 61 + 37);
    for (const id of list) if (takes(id) && mk() < 0.2) lines.push(`mark ${ref(id, { shapeless: mk() < 0.5 })}`);
  }
  if (opts.numbered) {
    // The word joins the first line, or makes one
    if (header.length > 0 && /^swimlane/.test(header[0])) header[0] += rng(seed * 67 + 41)() < 0.5 ? " numbered" : " Numbered";
    else header.unshift("swimlane numbered");
  }
  // Blank lines and comments between
  const body = [];
  // Phases never draw from r either
  const ph = opts.phases ? rng(seed * 43 + 11) : null;
  const phaseCount = ph ? 2 + Math.floor(ph() * 4) : 0;
  const phaseEvery = ph ? 0.15 + ph() * 0.35 : 0;
  let inList = false;
  for (const l of lines) {
    if (chance(0.1)) body.push("");
    if (chance(0.05)) body.push("# a comment line");
    // A line inside a list is a member, also one that begins with "phase"
    if (ph && !inList && ph() < phaseEvery) {
      const name = PHASE_NAMES[Math.floor(ph() * phaseCount)];
      // Drawn with and without hostile text, so that the phases stand at the same lines
      const [hard, which, comment] = [ph(), ph(), ph()];
      body.push(`phase ${h && hard < 0.3 ? `${name} ${HOSTILE_ANYWHERE[Math.floor(which * HOSTILE_ANYWHERE.length)]}` : name}${comment < 0.1 ? "   # a phase" : ""}`);
    }
    body.push(l);
    if (/\{\s*(#.*)?$/.test(l)) inList = true;
    else if (/^\s*\}/.test(l)) inList = false;
  }
  // The title, from a generator of its own (DD-081)
  let title;
  const parts = [header, laneLines, body];
  if (opts.title) {
    const t = rng(seed * 71 + 43);
    const text = TITLE_TEXTS[Math.floor(t() * TITLE_TEXTS.length)];
    const [hard, which, where, comment] = [t(), t(), t(), t()];
    const written = h && hard < 0.5 ? `${text} ${HOSTILE_ANYWHERE[Math.floor(which * HOSTILE_ANYWHERE.length)]}` : text;
    parts[where < 0.6 ? 0 : where < 0.8 ? 1 : 2] = [...parts[where < 0.6 ? 0 : where < 0.8 ? 1 : 2], `title ${written}${comment < 0.2 ? "   # the title" : ""}`];
    title = asParsed(written);
  }
  let source = parts.flat().join(chance(0.2) ? "\r\n" : "\n");
  if (chance(0.3)) source += "\n";
  return { source, labels: [...Object.values(nodes).map((n) => asParsed(n.name)), ...recordNames], ...(title === undefined ? {} : { title }) };
}

/** Pieces of syntax and of hostile text that a mutation inserts (DD-058) */
const MUTATION_TOKENS = ["-->", "--", "---", "..>", "..", "==>", "==", "<-->", "<", ">", "(", ")", "((", "))", "[=", "=]", "[[", "]]", "[(", ")]", "[/", "/]", "[@", "@]", "[>", ">]", "{", "}", "} -->", "--> {", ":", "=", "#", " # ", "link ", "legend ", "swimlane", "horizontal", "screen", "\n", "\r\n", "\n\n", " ", "\t", "\u3000", "L0:", "L1: ", "x", "注文", "--Yes-->", "..no..>", "==x==>", "<--both-->", "-", ".", "\\", '"', "'", "&", "<!--", "]]>", "\u0000", "\u000B", "\uFEFF", "\u2028", "\u200B", "A = B", "L0 = ", "= x", ": :", "-->-->", "{{", "}}", "{ }", "link L0: x = javascript:alert(1)", "legend --> = ", "legend x = y", "phase ", "phase Plan\n", "\nphase", "group ", "group L0, L1 = G\n", "\ngroup L0 = ", "title ", "\ntitle Again\n", "title\n"];

/**
 * Damages a source in a few random places (DD-058): characters deleted,
 * tokens inserted or put in place of a character, lines duplicated, swapped,
 * or dropped, the end cut off. The result may or may not parse.
 *
 * @param {string} source - A valid source
 * @param {() => number} r - Random generator
 * @returns {string} The damaged source
 */
export function mutate(source, r) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  let s = source;
  const edits = 1 + Math.floor(r() * 4);
  for (let e = 0; e < edits; e++) {
    const at = Math.floor(r() * (s.length + 1));
    const kind = r();
    const lines = s.split("\n");
    const line = () => Math.floor(r() * lines.length);
    if (kind < 0.25) s = s.slice(0, at) + s.slice(at + 1 + Math.floor(r() * 6));
    else if (kind < 0.6) s = s.slice(0, at) + pick(MUTATION_TOKENS) + s.slice(at);
    else if (kind < 0.7) {
      lines.splice(line(), 0, lines[line()]);
      s = lines.join("\n");
    } else if (kind < 0.8) {
      const i = line();
      const j = line();
      [lines[i], lines[j]] = [lines[j], lines[i]];
      s = lines.join("\n");
    } else if (kind < 0.88) s = s.slice(0, at);
    else if (kind < 0.94) {
      lines.splice(line(), 1);
      s = lines.join("\n");
    } else s = s.slice(0, at) + pick(MUTATION_TOKENS) + s.slice(at + 1);
  }
  return s;
}

/*
 * Random names over the characters that the rules of line breaking treat
 * apart (DD-034, DD-064, DD-119), and the property every wrapped name must keep.
 */

const PARTS = [
  ..."“”‘’〝〟「」『』（）()[]｢｣'\"",
  ..."ｼｽﾃﾑｰｧｯﾞﾟ｡､･",
  ..."ーー〜…・、。！？!?.,:;",
  ..."0123456789１２",
  ..."abcXYZ",
  ..."受注確認在庫のをにはでき",
  ..."カタナシステム",
  " ", " ", " ", "　",
  "customer’s", "don’t", "’80s", "‘90s", "Wait", "No.", "Ｎｏ．", "1,234", "ーーーー", "……", "((((",
];

/**
 * The names of a seed: `count` strings of 1 to 40 parts.
 *
 * @param {number} seed
 * @param {number} count
 * @returns {string[]}
 */
export function wrapNames(seed, count) {
  const r = rng(seed);
  return Array.from({ length: count }, () => {
    const n = 1 + Math.floor(r() * 40);
    let s = "";
    for (let k = 0; k < n; k++) s += PARTS[Math.floor(r() * PARTS.length)];
    return s;
  });
}

/** Widths the names are wrapped at, in em */
export const WRAP_WIDTHS = [0.5, 1, 2, 3, 4.5, 6.6, 8.4, 12];

/**
 * What is wrong with the lines of a name, if anything: the lines joined
 * must give the name back but for spaces dropped where a line breaks; no
 * line is empty; none is wider than twice the width unless it is a single
 * character (from one em on: below it, no line holds a Japanese character).
 *
 * @param {string} text
 * @param {number} em
 * @returns {string | null}
 */
export function wrapProblem(text, em) {
  let lines;
  try {
    lines = wrapText(text, em);
  } catch (e) {
    return `${JSON.stringify(text)} at ${em}: ${e.message}`;
  }
  const where = `${JSON.stringify(text)} at ${em}: ${JSON.stringify(lines)}`;
  if (lines.length === 1 && lines[0] === text) return null;
  let rest = text.replace(/^[ 　]+/, "");
  for (const line of lines) {
    if (line.trim() === "") return `empty line in ${where}`;
    if (/^[ 　]/.test(line)) return `line starts with a space in ${where}`;
    if (!rest.startsWith(line)) return `lines do not give the name back in ${where}`;
    rest = rest.slice(line.length).replace(/^[ 　]+/, "");
    // Below one em no line holds a Japanese character, so only the rest of the property holds there
    if (em >= 1 && getTextEm(line) > 2 * em + 1e-9 && Array.from(line).length > 1) return `line wider than twice the width in ${where}`;
  }
  return rest === "" ? null : `lines do not give the name back in ${where}`;
}

/**
 * The problems of the names of a range of seeds at every width.
 *
 * @param {number} from - First seed
 * @param {number} seeds - How many seeds
 * @param {number} perSeed - Names per seed
 * @returns {string[]}
 */
export function wrapProblems(from, seeds, perSeed) {
  const problems = [];
  for (let seed = from; seed < from + seeds; seed++) {
    for (const text of wrapNames(seed, perSeed)) {
      for (const em of WRAP_WIDTHS) {
        const problem = wrapProblem(text, em);
        if (problem) problems.push(problem);
      }
    }
  }
  return problems;
}
