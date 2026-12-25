/**
 * Properties of the parts added after the first version (the check's fixes, the
 * scenarios, the policy rules, the difference of two versions, the columns
 * of Markdown, the command line), each a function of a seed that returns the
 * problems it finds: `test/sweeps.test.js` runs a few seeds of each,
 * `test/heavy/sweeps.test.js` many. A problem names its seed, so a failure
 * is reproduced with that one.
 */

import { writeFileSync as writeFile } from "node:fs";
import { createRequire } from "node:module";
import { checkDiagram, checkFixes, checkPolicy, diffDiagrams, diffText, findSwimlaneBlocks, layout, listScenarios, locate, parse, policyText, renderMarkdown, scenarioText, syncMarkdownImages, unitedDiagram } from "../dist/index.js";
import { referenceScenarios } from "./scenarioref.js";
import { markdownItSuiren } from "../dist/markdown-it.js";
import { remarkSuiren } from "../dist/remark.js";
import { applyEdits } from "../dist/utils.js";
import { run } from "../dist/cli.js";
import { randomDiagram, richDiagram, rng } from "./generators.js";
import { checkLayout, layoutProblems } from "./invariants.js";

const MarkdownIt = createRequire(import.meta.url)("markdown-it");

/** The option sets of `richDiagram` that the sweeps take in turn */
export const RICH_OPTIONS = [{}, { hostile: true }, { phases: true, records: true }, { groups: true, phases: true }, { notes: true, marks: true, numbered: true, title: true }];

/** A seed's rich diagram */
export const richOf = (seed) => richDiagram(seed, RICH_OPTIONS[seed % RICH_OPTIONS.length]).source;

const parses = (source) => {
  try {
    parse(source);
    return true;
  } catch {
    return false;
  }
};

/** Other spellings of a name, as people mistype them (DD-068) */
const SPELLINGS = [
  (s) => s.toUpperCase(),
  (s) => s.replace(" ", "　"),
  (s) => s.replace(" ", "  "),
  (s) => s.replace(/([a-z])/, "$1$1"),
  (s) => (s.length > 6 ? s[1] + s[0] + s.slice(2) : `${s}x`),
  (s) => s.replace(/[aeopcAEOPC]/, (c) => ({ a: "а", e: "е", o: "о", p: "р", c: "с", A: "А", E: "Е", O: "О", P: "Р", C: "С" })[c]),
  (s) => s.replace(/(.)/, "$1​"),
  (s) => s.replace(/[A-Za-z0-9]/, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)),
  (s) => `${s}ー`,
  (s) => s.replace(/-/, "−"),
];
const WRONG_ARROWS = ["->", "=>", "--", "...", "<--", "<-", "-.->", "→", "==", "ーー＞", "<=="];
const WIDE = [["(", "（", ")", "）"], ["<", "＜", ">", "＞"], ["[", "［", "]", "］"]];

/**
 * Damages a source as a person does, so that it still parses most of the
 * time (unlike `mutate`, which mostly breaks it): a line taken out, a name
 * spelled another way at one place, an arrow of another notation or turned
 * round, a lane without steps, phases that look alike, brackets in full
 * width, a label between pipes or a step between two arrows, a line twice.
 *
 * @param {string} source
 * @param {() => number} r - Random generator
 * @returns {string}
 */
export function misspell(source, r) {
  const pick = (list) => list[Math.floor(r() * list.length)];
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const aliases = lines.map((l) => /^\s*([A-Za-z_]\w*)\s*=/.exec(l)?.[1]).filter(Boolean);
  const arrowLines = () => lines.map((l, i) => [l, i]).filter(([l]) => /-->|\.\.>|==>|---/.test(l) && !/^\s*(link|legend|note|mark|title|phase|group)\b/.test(l));
  const edits = 1 + Math.floor(r() * 3);
  for (let e = 0; e < edits; e++) {
    const kind = Math.floor(r() * 9);
    const al = arrowLines();
    if (kind === 0 && lines.length > 1) lines.splice(Math.floor(r() * lines.length), 1);
    else if (kind === 1 && al.length) {
      const [l, i] = pick(al);
      const names = [...l.matchAll(/(?<=:\s*)([^\s<>()[\]=:{}][^<>()[\]=:{}]*?)(?=\s*(?:-->|\.\.>|==>|---|<--|$))/g)];
      if (names.length) {
        const hit = pick(names);
        lines[i] = l.slice(0, hit.index) + pick(SPELLINGS)(hit[1]) + l.slice(hit.index + hit[1].length);
      }
    } else if (kind === 2 && al.length) {
      const [l, i] = pick(al);
      lines[i] = l.replace(/-->|\.\.>|==>/, pick(WRONG_ARROWS));
    } else if (kind === 3 && al.length) {
      const [l, i] = pick(al);
      const parts = l.split(/\s*-->\s*/);
      if (parts.length === 2 && !/[{}#]/.test(l)) lines[i] = `${parts[1]} <-- ${parts[0]}`;
    } else if (kind === 4 && aliases.length) lines.push(`${pick(aliases)}q = Nobody ${e}`);
    else if (kind === 5) lines.push(pick(["phase Day 1", "phase Day １", "phase DAY 1", "phase Plan", "phase Plan​"]));
    else if (kind === 6 && al.length) {
      const [l, i] = pick(al);
      const w = pick(WIDE);
      lines[i] = l.replace(w[0], w[1]).replace(w[2], w[3]);
    } else if (kind === 7 && al.length && aliases.length) {
      const [l, i] = pick(al);
      lines[i] = l.replace(/-->/, pick(["--> |yes| ", "--yes--> ", `-- ${pick(aliases)}: Mid -->`, `--> ${pick(aliases)}`, "--> Ｌ0: Wide", "--> {Ask?}", "--> Id[Box]"]));
    } else if (kind === 8 && al.length) lines.push(pick(al)[0]);
  }
  return lines.join(eol);
}

/** The sources of a seed for the check: the rich diagram and copies of it damaged by a person */
function checkSources(seed) {
  const source = richOf(seed);
  const r = rng(seed * 17 + 9);
  return [source, ...Array.from({ length: 4 }, () => misspell(source, r))].filter(parses);
}

/**
 * The check (DD-047, DD-070, DD-086): nothing throws but a parse error; every
 * finding has its place in the source; the edits of a fix do not overlap,
 * and the fix gives a source that parses, without its finding and without
 * more warnings; fixing the first finding again and again comes to an end.
 */
export function checkProblems(seed) {
  const problems = [];
  for (const [k, source] of checkSources(seed).entries()) {
    const name = `seed ${seed}, source ${k}`;
    const findings = checkDiagram(source);
    const lines = source.split(/\r\n|\r|\n/);
    const warnings = findings.filter((f) => f.severity === "warning").length;
    for (const f of findings) {
      if (f.line === undefined || f.line < 1 || f.line > lines.length || f.column < 1 || f.column > lines[f.line - 1].length + 1) problems.push(`${name}: ${f.kind} at ${f.line}:${f.column}`);
      for (const fix of checkFixes(source, f)) {
        let text;
        try {
          text = applyEdits(source, fix.edits);
        } catch {
          problems.push(`${name}: the edits of "${fix.title}" overlap`);
          continue;
        }
        if (!parses(text)) {
          problems.push(`${name}: "${fix.title}" does not parse`);
          continue;
        }
        const after = checkDiagram(text);
        if (after.some((g) => g.kind === f.kind && g.message === f.message)) problems.push(`${name}: "${fix.title}" leaves its finding`);
        if (after.filter((g) => g.severity === "warning").length > warnings) problems.push(`${name}: "${fix.title}" adds a warning`);
      }
    }
    // The loop of the guide (docs/llms.txt): fix the first finding that has a fix, check again
    for (const choose of [(fixes) => fixes.find((f) => f.preferred), (fixes) => fixes[0], (fixes) => fixes[fixes.length - 1]]) {
      let text = source;
      const seen = new Set([text]);
      for (let round = 0; ; round++) {
        let fix;
        for (const f of checkDiagram(text)) if ((fix = choose(checkFixes(text, f)))) break;
        if (!fix) break;
        text = applyEdits(text, fix.edits);
        if (seen.has(text) || round > 100) {
          problems.push(`${name}: fixing the first finding again and again comes back to a source ("${fix.title}")`);
          break;
        }
        seen.add(text);
      }
    }
  }
  return problems;
}

/** The identity of a scenario */
const scenarioKey = (s) => JSON.stringify([s.start, s.answers, s.steps]);
const answerKey = (a) => `${a.decision}\u0000${a.label}\u0000${a.to}`;

/**
 * Where a scenario runs into its own course (DD-088, loops that cross): an
 * answer whose step does not stand after its decision, or another step with
 * an arrow whose step does not stand after it, though the step was not here
 * before, so that the arrow is no way back already taken.
 */
export function circleProblems(diagram, scenario) {
  const problems = [];
  const after = (at, id) => scenario.steps.some((s, i) => i > at && s.id === id);
  for (const a of scenario.answers) if (!after(a.step, a.to)) problems.push(`the answer ${a.label} of ${a.decision} at ${a.step} is followed by no ${a.to}`);
  const type = new Map(diagram.nodes.map((n) => [n.id, n.type]));
  const out = Map.groupBy(diagram.edges.filter((e) => e.heads !== "none"), (e) => e.from);
  const met = new Set();
  scenario.steps.forEach((s, i) => {
    if (type.get(s.id) !== "decision" && !met.has(s.id)) {
      for (const e of out.get(s.id) ?? []) if (!after(i, e.to)) problems.push(`${s.id} at ${i} is followed by no ${e.to}`);
    }
    met.add(s.id);
  });
  return problems;
}

/**
 * The scenarios of diagrams with many ways back, most of them of loops that
 * cross: no course runs into itself, in the list and in the covering set,
 * and the covering set takes exactly the answers of the list, with scenarios
 * of the list.
 */
export function crossingLoopProblems(seed) {
  const diagram = parse(randomDiagram(seed));
  const { scenarios, cover, complete, coverComplete } = listScenarios(diagram);
  const problems = [...scenarios, ...cover].flatMap((s) => circleProblems(diagram, s));
  if (!coverComplete) problems.push("no whole covering set");
  if (complete) {
    const answers = (list) => [...new Set(list.flatMap((s) => s.answers.map(answerKey)))].sort().join("\n");
    if (answers(scenarios) !== answers(cover)) problems.push("the covering set takes other answers than the list");
    const keys = new Set(scenarios.map(scenarioKey));
    if (cover.some((s) => !keys.has(scenarioKey(s)))) problems.push("a scenario of the covering set is not listed");
  }
  return problems.map((p) => `seed ${seed}: ${p}`);
}

/** A scenario without the order of its steps, which the definition leaves open between parallel parts */
function unordered(scenario) {
  const at = (i) => `${scenario.steps[i].id} [${scenario.steps[i].branch}]`;
  const answers = scenario.answers.map((a) => [a.decision, a.label, a.to, at(a.step)]);
  return JSON.stringify([scenario.start, answers.map((a) => JSON.stringify(a)).sort(), scenario.steps.map((_, i) => at(i)).sort()]);
}

/**
 * The scenarios of a diagram against the plain reference (scenarioref.js):
 * the same ones, each with the same steps in the same parts and the same
 * answers; in the same order where no work is parallel (else the definition
 * leaves the order open); and a covering set of scenarios of the reference
 * that takes every answer of it.
 *
 * `split` counts the scenarios in which a join stands before the end of a
 * part that leads to it (a step of part "a.b" next to one outside "a").
 *
 * @returns {{ problems: string[], listed: number, split: number } | null} null where the limit cuts the list
 */
export function againstReference(diagram, maxScenarios = 1000) {
  const { scenarios, cover, complete } = listScenarios(diagram, { maxScenarios });
  if (!complete) return null;
  const reference = [];
  for (const s of referenceScenarios(diagram)) {
    reference.push(s);
    if (reference.length > scenarios.length) break; // one more than listed is a difference; the rest may be many
  }
  const parallel = reference.some((s) => s.steps.some((x) => x.branch !== ""));
  const texts = (list) => (parallel ? list.map(unordered).sort() : list.map(scenarioKey));
  const [listed, expected] = [texts(scenarios), texts(reference)];
  const problems = [];
  if (JSON.stringify(listed) !== JSON.stringify(expected)) {
    problems.push(`${listed.length} listed, ${expected.length} expected; first not expected: ${listed.find((t) => !expected.includes(t))}; first missing: ${expected.find((t) => !listed.includes(t))}`);
  }
  const answers = (list) => [...new Set(list.flatMap((s) => s.answers.map(answerKey)))].sort().join("\n");
  if (answers(cover) !== answers(reference)) problems.push("the covering set takes other answers than the reference");
  const known = new Set(reference.map(unordered));
  if (cover.some((s) => !known.has(unordered(s)))) problems.push("a scenario of the covering set is not in the reference");
  const outer = (branch) => branch.split(".").slice(0, -1).join(".");
  const within = (branch, part) => part === "" || branch === part || branch.startsWith(`${part}.`);
  const split = scenarios.filter((s) => s.steps.some((x, i) => i > 0 && !within(s.steps[i - 1].branch, outer(x.branch)))).length;
  return { problems, listed: listed.length, split };
}

/** {@link againstReference} over many sources: every problem with its source, and how many diagrams were compared, cut, and hold a split part */
export function referenceSweep(sources, maxScenarios) {
  const sum = { problems: [], compared: 0, cut: 0, split: 0 };
  for (const [name, source] of sources) {
    const result = againstReference(parse(source), maxScenarios);
    if (result === null) {
      sum.cut++;
      continue;
    }
    sum.compared++;
    if (result.split > 0) sum.split++;
    sum.problems.push(...result.problems.map((p) => `${name}: ${p}\n${source}`));
  }
  return sum;
}

/**
 * The scenarios (DD-088): each a walk along arrows from its start, each
 * answer an arrow of its decision, no two alike; the covering set takes
 * exactly the answers of the list, with scenarios of the list; `complete`
 * and `coverComplete` say the truth under every limit, and a list cut by a
 * limit is the start of the whole one; the text in both languages.
 */
export function scenarioProblems(seed) {
  const problems = [];
  const source = richOf(seed);
  const r = rng(seed * 17 + 9);
  for (const [k, text] of [source, misspell(source, r)].entries()) {
    if (!parses(text)) continue;
    const name = `seed ${seed}, source ${k}`;
    const diagram = parse(text);
    const full = listScenarios(diagram);
    const arrows = diagram.edges.filter((e) => e.heads !== "none");
    const steps = new Set(arrows.map((e) => `${e.from}\u0000${e.to}`));
    const answers = new Set(arrows.map((e) => answerKey({ decision: e.from, label: e.label, to: e.to })));
    for (const s of [...full.scenarios, ...full.cover]) {
      if (s.steps[0]?.id !== s.start) problems.push(`${name}: a scenario begins elsewhere than at its start`);
      s.steps.forEach((step, i) => {
        if (i > 0 && !s.steps.some((p, j) => j !== i && steps.has(`${p.id}\u0000${step.id}`))) problems.push(`${name}: ${step.id} is reached along no arrow`);
      });
      problems.push(...circleProblems(diagram, s).map((p) => `${name}: ${p}`));
      for (const a of s.answers) if (!answers.has(answerKey(a)) || s.steps[a.step]?.id !== a.decision) problems.push(`${name}: an answer that is no arrow of its decision`);
    }
    if (new Set(full.scenarios.map(scenarioKey)).size !== full.scenarios.length) problems.push(`${name}: two scenarios alike`);
    if (full.complete && full.coverComplete) {
      const listed = new Set(full.scenarios.flatMap((s) => s.answers.map(answerKey)));
      const covered = new Set(full.cover.flatMap((s) => s.answers.map(answerKey)));
      if ([...listed].some((a) => !covered.has(a)) || [...covered].some((a) => !listed.has(a))) problems.push(`${name}: the covering set takes other answers than the list`);
      const keys = new Set(full.scenarios.map(scenarioKey));
      if (full.cover.some((s) => !keys.has(scenarioKey(s)))) problems.push(`${name}: a scenario of the covering set is not listed`);
    }
    const prefix = (cut, n) => JSON.stringify(cut.scenarios.map(scenarioKey)) === JSON.stringify(full.scenarios.slice(0, n).map(scenarioKey));
    if (full.complete) {
      const n = full.scenarios.length;
      for (const max of new Set([1, 2, Math.max(1, n - 1), n, n + 1])) {
        const cut = listScenarios(diagram, { maxScenarios: max });
        if (cut.complete !== n <= max) problems.push(`${name}: complete is ${cut.complete} with ${n} scenarios and maxScenarios ${max}`);
        if (!prefix(cut, max)) problems.push(`${name}: the list cut at ${max} is not the start of the whole`);
      }
    }
    for (const maxWork of [1, 10, 50, 200, 1000, 5000]) {
      const cut = listScenarios(diagram, { maxWork });
      if (cut.complete && !prefix(cut, Infinity)) problems.push(`${name}: complete under maxWork ${maxWork}, and not the whole list`);
      if (!cut.complete && full.complete && prefix(cut, Infinity)) problems.push(`${name}: not complete under maxWork ${maxWork}, and the whole list`);
      // Where the visits of loops that cross are too many for the limit, the set is found without them: other scenarios, the same answers
      const taken = (list) => JSON.stringify([...new Set(list.flatMap((s) => s.answers.map(answerKey)))].sort());
      if (cut.coverComplete && full.coverComplete && taken(cut.cover) !== taken(full.cover)) problems.push(`${name}: coverComplete under maxWork ${maxWork}, and other answers`);
    }
    for (const options of [{}, { cover: true, locale: "ja" }]) {
      try {
        scenarioText(diagram, full, options);
      } catch (e) {
        problems.push(`${name}: the text throws ${e.message}`);
      }
    }
  }
  return problems;
}

/** A small random diagram for the policy: three lanes, decisions, arrows of every kind */
export function policyDiagram(seed) {
  const r = rng(seed);
  const n = 3 + Math.floor(r() * 6);
  const steps = Array.from({ length: n }, (_, i) => {
    const lane = r() < 0.5 ? "A" : r() < 0.6 ? "B" : "C";
    const kind = r();
    return { lane, written: kind < 0.35 ? `<s${i}>` : kind < 0.45 ? `(s${i})` : kind < 0.5 ? `[= s${i} =]` : `s${i}` };
  });
  const lines = ["A = One", "B = Two", "C = Three"];
  const label = () => ["yes", "no", "x"][Math.floor(r() * 3)];
  const arrows = 2 + Math.floor(r() * n * 1.8);
  for (let k = 0; k < arrows; k++) {
    const a = steps[Math.floor(r() * n)];
    const b = steps[Math.floor(r() * n)];
    const head = r();
    const arrow = head < 0.08 ? "---" : head < 0.16 ? (r() < 0.5 ? "<-->" : `<--${label()}-->`) : head < 0.22 ? `..${label()}..>` : a.written.startsWith("<") ? `--${label()}-->` : r() < 0.15 ? "--x-->" : "-->";
    lines.push(`${a.lane}: ${a.written} ${arrow} ${b.lane}: ${b.written}`);
  }
  for (const s of steps) lines.push(`${s.lane}: ${s.written}`);
  return lines.join("\n");
}

/**
 * The policy (DD-089): on a small diagram, three `must-pass` rules of
 * random sets (steps, answers, lanes; with `from` or without) each agree
 * with a brute-force search of the simple ways, the witness one of the
 * shortest ways that do not pass; the results do not depend on the order of
 * the rules; the text in both languages.
 */
export function policyProblems(seed) {
  const problems = [];
  const source = policyDiagram(seed);
  const name = `policyDiagram(${seed})`;
  const diagram = parse(source);
  const r = rng(seed * 11 + 3);
  const ids = diagram.nodes.map((n) => n.id);
  const node = new Map(diagram.nodes.map((n) => [n.id, n]));
  const arrows = diagram.edges.filter((e) => e.heads !== "none");
  const pick = (list) => list[Math.floor(r() * list.length)];
  const ref = (id) => id.replace(":", ": ");
  const lanes = [...new Set(diagram.nodes.map((n) => n.lane))];
  const set = (withAnswers) => {
    if (r() < 0.2) return { lanes: [pick(lanes)] };
    return {
      steps: Array.from({ length: 1 + Math.floor(r() * 2) }, () => {
        const id = pick(ids);
        const labels = [...new Set(arrows.filter((e) => e.from === id && e.label !== null).map((e) => e.label))];
        return withAnswers && node.get(id).type === "decision" && labels.length > 0 && r() < 0.6 ? { step: ref(id), answer: pick(labels) } : ref(id);
      }),
    };
  };
  const rules = Array.from({ length: 3 }, () => ({ kind: "must-pass", to: set(false), pass: set(true), ...(r() < 0.4 ? { from: set(true) } : {}) }));
  const results = checkPolicy(diagram, { rules });
  // Each result carries the number of its rule in the file (DD-103), which is its place by definition: all else must be the same
  const unnumbered = (list) => JSON.stringify(list.map(({ rule, ...rest }) => rest));
  if (unnumbered(checkPolicy(diagram, { rules: [...rules].reverse() }).reverse()) !== unnumbered(results)) problems.push(`${name}: the results depend on the order of the rules`);
  policyText(diagram, results);
  policyText(diagram, results, { locale: "ja" });
  // The starts by their definition: type start, or nothing leads there (an arrow to itself aside); else the first step
  const ledTo = new Set(arrows.filter((e) => e.from !== e.to).map((e) => e.to));
  const starts = diagram.nodes.filter((n) => n.type === "start" || !ledTo.has(n.id)).map((n) => n.id);
  rules.forEach((rule, i) => {
    const flat = (s) => {
      const plain = new Set();
      const answers = new Map();
      for (const l of s?.lanes ?? []) for (const n of diagram.nodes) if (n.lane === l) plain.add(n.id);
      for (const e of s?.steps ?? []) {
        if (typeof e === "string") plain.add(e.replace(": ", ":"));
        else answers.set(e.step.replace(": ", ":"), new Set([...(answers.get(e.step.replace(": ", ":")) ?? []), e.answer]));
      }
      return { plain, answers };
    };
    const to = flat(rule.to).plain;
    const pass = flat(rule.pass);
    const from = rule.from ? flat(rule.from) : { plain: new Set(starts.length > 0 ? starts : [ids[0]]), answers: new Map() };
    // Simple ways from where ways begin (along its answer, for a step of `from` with one) that pass nothing of
    // `pass`; a way that comes back to a step of `from` ends there
    const skipping = [];
    const walk = (way, labels) => {
      if (way.some((s) => pass.plain.has(s)) || labels.some((l, j) => l !== null && pass.answers.get(way[j])?.has(l))) return;
      const last = way[way.length - 1];
      if ((from.plain.has(way[0]) || way.length > 1) && to.has(last)) skipping.push(JSON.stringify([way, labels]));
      if (way.length > 1 && (from.plain.has(last) || from.answers.has(last))) return;
      for (const e of arrows) {
        if (e.from !== last || (way.includes(e.to) && e.to !== way[0])) continue;
        if (way.length === 1 && !from.plain.has(way[0]) && !(e.label !== null && from.answers.get(way[0])?.has(e.label))) continue;
        walk([...way, e.to], [...labels, e.label]);
      }
    };
    for (const b of new Set([...from.plain, ...from.answers.keys()])) walk([b], []);
    const result = results[i];
    if (skipping.length === 0) {
      if (result.status !== "holds") problems.push(`${name}, rule ${i + 1}: violated, and every way passes`);
      return;
    }
    if (result.status !== "violated") {
      problems.push(`${name}, rule ${i + 1}: holds, and ${skipping[0]} does not pass`);
      return;
    }
    const shortest = Math.min(...skipping.map((w) => JSON.parse(w)[0].length));
    if (result.way.length !== shortest || !skipping.includes(JSON.stringify([result.way, result.labels]))) problems.push(`${name}, rule ${i + 1}: the witness is not one of the shortest ways that do not pass`);
  });
  return problems;
}

/** A diagram as data, written out the same way every time, for changes whose difference is known */
const SHAPES = [(n) => n, (n) => `<${n}>`, (n) => `[[${n}]]`, (n) => `[(${n})]`, (n) => `[/${n}/]`];
function writeModel(m) {
  const lines = m.lanes.map((l) => `${l.alias} = ${l.name}`);
  for (const n of m.nodes) if (n) lines.push(`${n.lane}: ${SHAPES[n.shape](n.name)}`);
  for (const e of m.edges) {
    const [a, b] = [m.nodes[e.from], m.nodes[e.to]];
    if (a && b) lines.push(`${a.lane}: ${a.name} ${e.label ? `${e.kind.slice(0, 2)}${e.label}${e.kind}` : e.kind} ${b.lane}: ${b.name}`);
  }
  for (const n of m.nodes) if (n?.note) lines.push(`note ${n.lane}: ${n.name} = ${n.note}`);
  return lines.join("\n");
}

/**
 * Two versions of a diagram, the second made from the first by one known
 * operation (a step added, removed, renamed; an arrow relabeled; a lane
 * added; a shape or a note changed; a lane's alias alone renamed, DD-104),
 * and the difference that it makes.
 */
export function changedPair(seed) {
  const r = rng(seed * 23 + 1);
  const lanes = Array.from({ length: 1 + Math.floor(r() * 4) }, (_, i) => ({ alias: `L${i}`, name: `Lane ${i}` }));
  const nodes = Array.from({ length: 2 + Math.floor(r() * 8) }, (_, i) => ({ lane: lanes[Math.floor(r() * lanes.length)].alias, name: `Step ${i}`, shape: Math.floor(r() * SHAPES.length), note: null }));
  const edges = [];
  for (let i = 1; i < nodes.length; i++) edges.push({ from: i - 1, to: i, label: r() < 0.3 ? "yes" : null, kind: "-->" });
  for (let k = Math.floor(r() * 4); k > 0; k--) edges.push({ from: Math.floor(r() * nodes.length), to: Math.floor(r() * nodes.length), label: r() < 0.5 ? "no" : null, kind: r() < 0.5 ? "-->" : "..>" });
  const old = { lanes, nodes, edges };
  const now = structuredClone(old);
  const id = (n) => `${n.lane}:${n.name}`;
  const expected = { lanes: [], steps: [] };
  const k = Math.floor(r() * now.nodes.length);
  const operation = ["add a step", "remove a step", "rename a step", "relabel an arrow", "add a lane", "change a shape", "add a note", "rename an alias"][Math.floor(r() * 8)];
  if (operation === "add a step") {
    now.nodes.push({ lane: "L0", name: "Fresh", shape: 0, note: null });
    now.edges.push({ from: k, to: now.nodes.length - 1, label: null, kind: "-->" });
    expected.steps.push("added L0:Fresh");
  } else if (operation === "remove a step") {
    expected.steps.push(`removed ${id(now.nodes[k])}`);
    now.nodes[k] = null;
  } else if (operation === "rename a step") {
    expected.steps.push(`removed ${id(now.nodes[k])}`);
    now.nodes[k].name += " renamed";
    expected.steps.push(`added ${id(now.nodes[k])}`);
  } else if (operation === "relabel an arrow") {
    const e = now.edges[Math.floor(r() * now.edges.length)];
    e.label = e.label === "relabeled" ? "other" : "relabeled";
  } else if (operation === "add a lane") {
    now.lanes.push({ alias: "LN", name: "New lane" });
    now.nodes.push({ lane: "LN", name: "There", shape: 0, note: null });
    now.edges.push({ from: k, to: now.nodes.length - 1, label: null, kind: "-->" });
    expected.lanes.push("added LN");
    expected.steps.push("added LN:There");
  } else if (operation === "change a shape") {
    now.nodes[k].shape = (now.nodes[k].shape + 1) % SHAPES.length;
    expected.steps.push(`changed ${id(now.nodes[k])} shape`);
  } else if (operation === "add a note") {
    now.nodes[k].note = "A note";
    expected.steps.push(`changed ${id(now.nodes[k])} note`);
  } else {
    // The alias alone: the same lane, its steps and arrows the same (DD-104)
    const lane = now.lanes[k % now.lanes.length];
    for (const n of now.nodes) if (n.lane === lane.alias) n.lane = `K${lane.alias}`;
    expected.other = [`alias ${lane.name} ${lane.alias} K${lane.alias}`];
    lane.alias = `K${lane.alias}`;
  }
  const renamed = (alias) => (operation === "rename an alias" && now.lanes.some((l) => l.alias === `K${alias}`) ? `K${alias}` : alias);
  const arrowsOf = (m, alias = (a) => a) => new Set(m.edges.filter((e) => m.nodes[e.from] && m.nodes[e.to]).map((e) => `${alias(m.nodes[e.from].lane)}:${m.nodes[e.from].name}>${alias(m.nodes[e.to].lane)}:${m.nodes[e.to].name} ${e.label} ${e.kind === "..>" ? "dotted" : "solid"} end`));
  const [before, after] = [arrowsOf(old, renamed), arrowsOf(now)];
  const arrows = [...[...before].filter((a) => !after.has(a)).map((a) => `removed ${a}`), ...[...after].filter((a) => !before.has(a)).map((a) => `added ${a}`)];
  return { old: writeModel(old), now: writeModel(now), operation, expected: { lanes: expected.lanes.sort(), steps: expected.steps.sort(), arrows: arrows.sort() }, other: expected.other ?? [] };
}

/** A difference in brief, sorted */
export const briefDiff = (d) => ({
  lanes: d.lanes.map((l) => `${l.change} ${l.alias}`).sort(),
  steps: d.steps.map((s) => `${s.change} ${s.id}${s.aspects ? ` ${s.aspects.join(",")}` : ""}`).sort(),
  arrows: d.arrows.map((a) => `${a.change} ${a.from}>${a.to} ${a.label} ${a.line} ${a.heads}`).sort(),
});
const FLIP = { added: "removed", removed: "added", changed: "changed" };
const flipped = (brief) => Object.fromEntries(Object.entries(brief).map(([k, list]) => [k, list.map((s) => s.replace(/^\w+/, (c) => FLIP[c])).sort()]));

/**
 * The difference (DD-090): a version against itself has none; old against
 * new mirrors new against old; a known operation is reported as itself;
 * the places of both versions are those of `locate`; the text in both
 * languages; with `drawn`, the united diagram lays out with every
 * invariant in both orientations.
 */
export function diffProblems(seed, { drawn = false } = {}) {
  const problems = [];
  const source = richOf(seed);
  const self = diffDiagrams(source, source);
  if (!self.same || self.other.length > 0) problems.push(`seed ${seed}: a version against itself has changes`);
  const pair = changedPair(seed);
  const reported = briefDiff(diffDiagrams(pair.old, pair.now));
  if (JSON.stringify(reported) !== JSON.stringify(pair.expected)) problems.push(`changedPair(${seed}), ${pair.operation}: ${JSON.stringify(reported)}, not ${JSON.stringify(pair.expected)}`);
  const other = diffDiagrams(pair.old, pair.now).other.map((d) => `${d.topic} ${d.name} ${d.old} ${d.new}`);
  if (JSON.stringify(other) !== JSON.stringify(pair.other)) problems.push(`changedPair(${seed}), ${pair.operation}: told ${JSON.stringify(other)}, not ${JSON.stringify(pair.other)}`);
  const r = rng(seed * 19 + 7);
  for (const [name, a, b] of [[`seed ${seed}, damaged`, source, misspell(source, r)], [`changedPair(${seed})`, pair.old, pair.now]]) {
    if (!parses(b)) continue;
    const there = diffDiagrams(a, b);
    if (JSON.stringify(flipped(briefDiff(there))) !== JSON.stringify(briefDiff(diffDiagrams(b, a)))) problems.push(`${name}: old against new does not mirror new against old`);
    for (const s of [a, b]) {
      const [p, l] = [parse(s), locate(s)];
      if (p.nodes.length !== l.nodes.length || p.edges.length !== l.edges.length || p.lanes.length !== l.lanes.length) problems.push(`${name}: the places are not those of the parts`);
    }
    diffText(there);
    diffText(there, { locale: "ja" });
    if (!drawn) continue;
    const united = unitedDiagram(a, b);
    for (const options of [{}, { orientation: "horizontal" }]) {
      const found = [...checkLayout(layout(united, options)), ...layoutProblems(layout(united, options))];
      if (found.length > 0) problems.push(`${name} ${JSON.stringify(options)}: ${found[0]}`);
    }
  }
  return problems;
}

/** Sources with one error, and the text at which it points; `ind` goes before the line of the error */
const WRONG_SOURCES = [
  (ind) => `A = One\n${ind}A: x --> Q: y`,
  (ind) => `A = One\nA: x\n${ind}A: x --> 受付 --> Q: 注文`,
  (ind) => `# c\nA = 顧客\n\n${ind}Q: start`,
  (ind) => `A = One\n${ind}A: x --> {\n  Q: y\n}`,
  (ind) => `A = One\n${ind}A: a\tb --> Q: z`,
];
/** What stands before a block's lines: indentation, list items, quotes, and both */
const CONTAINERS = [
  { open: "", cont: "" },
  { open: " ", cont: " " },
  { open: "   ", cont: "   " },
  { open: "- ", cont: "  " },
  { open: "1. ", cont: "   " },
  { open: "10) ", cont: "    " },
  { open: "> ", cont: "> " },
  { open: ">", cont: ">" },
  { open: "> - ", cont: ">   " },
  { open: "- > ", cont: "  > " },
  { open: "* ", cont: "  " },
  { open: "-  ", cont: "   " },
];

/**
 * The columns of Markdown (DD-086, DD-093): an error in a block at a random
 * indentation, in a list item or a quote, has the line and the column of
 * the character in the document, in the markdown-it plugin (real
 * markdown-it) and in the remark plugin (its tree from markdown-it's
 * token), and in `renderMarkdown` and `syncMarkdownImages`, which find
 * blocks in quotes and list items too (DD-107).
 */
export function markdownProblems(seed) {
  const problems = [];
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const before = Array.from({ length: Math.floor(r() * 4) }, () => pick(["Text", "", "# Head", "- item", "> quote", "    code"]));
  const container = pick(CONTAINERS);
  const plain = container.open.trim() === "";
  const extra = " ".repeat(Math.min(Math.floor(r() * 3), plain ? 3 - container.open.length : 2));
  const source = pick(WRONG_SOURCES)(" ".repeat(Math.floor(r() * 4)));
  let truth;
  try {
    parse(source);
  } catch (e) {
    truth = e;
  }
  const fence = pick(["```", "~~~", "````"]);
  const doc = [...before, "", "Para", "", `${container.open}${extra}${fence}swimlane`, ...source.split("\n").map((l) => `${container.cont}${extra}${l}`), `${container.cont}${extra}${fence}`, "", "After"].join(pick(["\n", "\n", "\r\n"]));
  const name = `seed ${seed}: ${JSON.stringify(doc)}`;
  const lines = doc.split(/\r\n|\r|\n/);
  const written = source.split("\n")[truth.line - 1].slice(truth.column - 1);
  const errors = [];
  const md = new MarkdownIt({ html: true }).use(markdownItSuiren, { onError: (e) => errors.push(e) });
  md.render(doc);
  if (errors.length !== 1) return [`${name}: ${errors.length} errors in markdown-it`];
  const [error] = errors;
  if (lines[error.line - 1]?.slice(error.column - 1) !== written) problems.push(`${name}: markdown-it's error at ${error.line}:${error.column} points elsewhere`);
  const token = md.parse(doc, {}).find((t) => t.type === "fence");
  const tree = { type: "root", children: [{ type: "code", lang: "swimlane", value: token.content.replace(/\n$/, ""), position: { start: { line: token.map[0] + 1, column: 1 } } }] };
  const remark = [];
  remarkSuiren({ onError: (e) => remark.push(e) })(tree, { value: doc });
  if (remark.length !== 1 || remark[0].line !== error.line || remark[0].column !== error.column) problems.push(`${name}: remark's error is not markdown-it's`);
  const [synced] = syncMarkdownImages(doc).errors;
  if (synced?.line !== error.line || synced?.column !== error.column) problems.push(`${name}: syncMarkdownImages's error is not markdown-it's`);
  if (!renderMarkdown(doc).includes(`(line ${error.line}, column ${error.column})`)) problems.push(`${name}: renderMarkdown's error is not markdown-it's`);
  return problems;
}

/** Marks of containers that a document's lines begin with, and lines between blocks */
const OPENINGS = ["", "> ", ">", "- ", "* ", "1. ", "10) ", "  - ", "> - ", "- > ", "1. > ", ">  ", "-  ", "   > ", "    "];
const PIECES = ["Text", "", "more text", "# H", "---", "    code", "- x", "> q", "1. one", "2. two", "* * *"];
/** HTML that a document may hold around and between blocks (DD-107): comments, block-level elements, and the sync's own markers */
const HTML_PIECES = ["<!--", "-->", "<!-- a comment -->", "<details>", "</details>", "<div>", "</div>", "<span>", "<pre>", "</pre>", "<script>", "</script>", "<!-- suiren:begin d-1 -->", "<!-- suiren:end -->", "<?x ?>", "<!DOCTYPE html>"];
/** Link reference definitions in the forms that a reader takes, over one line or more, and near misses, which are text */
const DEFINITIONS = ["[a]: /u", "[a]: /u", "[a]: <u v>", '[a]: /u "t"', "[a]: /u 't'", "[a]: /u (t)", "[a]:\n/u", '[a]:\n/u\n"t"', "[a]: /u\n't'", '[a]: /u\n"t\nt"', "[a]: /u\n(t)", "[a\nb]: /u", "[a\\]b]: /u(x)", "[a]: /u\n[b]: /v", "[a]: /u\n[b]: /v 't'\n[c]: <>"];
const NO_DEFINITIONS = ["[a]:", '[a]: /u "t" x', "[a]: /u x", "[a[b]: /u", "[]: /u", "[a] : /u", "[a]: <u", "[a]: /u(", '[a]: /u "t', "[a]: javascript:x", '[a]: /u\n"t" x', "[a]: /u\ntext", "text\n[a]: /u"];
const DIAGRAM_LINES = ["A = L", "A: X --> A: Y", "", "A: Y --> A: Z"];

/**
 * The blocks of Markdown (DD-107): in a random document of quotes, list
 * items, their mixes, lazy lines, indented code, and blocks that stand in
 * them or are cut short by them, `findSwimlaneBlocks` finds the swimlane
 * fences that markdown-it finds, with their sources (blank lines at the end
 * of a document aside), and what stands before each line in `offsets`; a
 * block it does not find is one with a problem. `renderMarkdown` puts each
 * drawing where its block stood, in its container; `syncMarkdownImages` puts
 * each image in the container of its block (or leaves it where the document
 * has its region), as markdown-it reads the result, keeps every block, and changes nothing when run again; so does a
 * byte order mark before the document.
 */
export function markdownBlockProblems(seed) {
  const problems = [];
  const r = rng(seed);
  const pick = (list) => list[Math.floor(r() * list.length)];
  // Tabs after the marks, names given twice, and regions named after another block, from a generator of their own
  const t = rng(seed * 97 + 5);
  // A tab after a quote's mark or a list marker (nested, mixed), on the fence's own line and on the lines of text around it;
  // also in the marks of the lines that go on
  // (a tab before a ">" is read differently by the two readers: such a block is told, see test/markdown-blocks.test.js)
  const tabbed = (marks) => (t() < 0.3 ? marks.replace(/(>|[-*]|\d+[.)]) /, "$1\t") : marks);
  // After a line of text, at times: a setext underline (in the marks the text goes on with, in none, or in those of
  // another line), or after a quote's text a mark with a tab before it; then often a line that no paragraph lets in
  // as HTML. From a generator of their own too, so that the other documents stay
  const u = rng(seed * 89 + 7);
  const goOn = (marks) => marks.replace(/[-*]|\d+[.)]/g, (m) => " ".repeat(m.length));
  const below = (marks) => {
    if (u() >= 0.12) return;
    const from = (list) => list[Math.floor(u() * list.length)];
    const place = () => (u() < 0.6 ? goOn(marks) : u() < 0.7 ? "" : from(OPENINGS));
    if (marks.includes(">") && u() < 0.4) out.push(`${from(["", "", " ", ">"])}\t${from([">", "> ", "*", "-", "* x", "1. x", "text"])}`);
    else out.push(place() + from(["", "", "", " ", "   ", "    "]) + from(["=", "==", "===", "-", "--", "----", "== ", "- -", "=-"]));
    if (u() < 0.5) out.push(place() + from(["</pre>", "</pre>", "<span>", "</div>"]));
  };
  // Before a fence, at times: link reference definitions (their further lines in the marks they go on with, or in none),
  // which some readers take out of their paragraph at once; then often a line that is one HTML tag alone. From a
  // generator of their own too
  const v = rng(seed * 83 + 11);
  const define = () => {
    if (v() >= 0.08) return;
    const from = (list) => list[Math.floor(v() * list.length)];
    const marks = from(["", "", "", "> ", "- ", "1. ", "> - ", "  "]);
    const place = () => (v() < 0.75 ? goOn(marks) : v() < 0.7 ? "" : from(OPENINGS));
    from(v() < 0.7 ? DEFINITIONS : NO_DEFINITIONS).split("\n").forEach((line, k) => out.push((k === 0 ? marks : place()) + line));
    if (v() < 0.2) out.push(place() + from(["    code", "===", "text", "2. two", "-"]));
    if (v() < 0.7) out.push(place() + from(["</span>", "<span>", '<a href="x">', "</div>", "</pre>"]));
  };
  // Before a fence, at times: a table, a line that ends it or is a row of it, and often a line that is one HTML tag alone.
  // (Its head not on a list item's own line, and both lines in the same marks: markdown-it reads others as a table around
  // the marks.) From a generator of
  // their own too
  const w = rng(seed * 61 + 29);
  const table = () => {
    if (w() >= 0.06) return;
    const from = (list) => list[Math.floor(w() * list.length)];
    const marks = from(["", "", "> "]);
    const place = () => (w() < 0.8 ? goOn(marks) : "");
    out.push(marks + "a | b", goOn(marks) + "--|--");
    if (w() < 0.3) out.push(place() + "| c |");
    if (w() < 0.8) out.push(place() + from(["  -", "-", "2. two", "    code", "text", "| d |", "==="]));
    if (w() < 0.7) out.push(place() + from(["</pre>", "</span>", "<span>", "</div>"]));
  };
  const out = [];
  for (let part = 1 + Math.floor(r() * 4); part > 0; part--) {
    for (let k = Math.floor(r() * 3); k > 0; k--) {
      const marks = tabbed(pick(OPENINGS));
      const piece = pick(r() < 0.5 ? HTML_PIECES : PIECES);
      out.push(marks + piece);
      if (/^[A-Za-z]|[a-z]$/.test(piece)) below(marks);
    }
    if (r() < 0.5) out.push("");
    define();
    table();
    // A tab after the marks of the fence's own line; the lines that go on are written with spaces
    const base = pick(OPENINGS);
    const open = tabbed(base);
    const cont = r() < 0.8 ? base.replace(/[-*]|\d+[.)]/g, (m) => " ".repeat(m.length)) : pick(OPENINGS);
    const indent = " ".repeat(Math.floor(r() * 3));
    const fence = pick(["```", "~~~", "````"]);
    out.push(`${open}${indent}${fence}swimlane${r() < 0.3 ? ` n${seed}x${t() < 0.3 ? 1 : part}` : ""}`);
    for (let k = 1 + Math.floor(r() * 3); k > 0; k--) out.push((r() < 0.9 ? cont : pick(OPENINGS)) + " ".repeat(Math.floor(r() * 3)) + pick(DIAGRAM_LINES));
    if (r() < 0.85) out.push(`${cont}${indent}${fence}`);
    if (t() < 0.2) out.push(...[`<!-- suiren:begin n${seed}x1 -->`, `![n](diagrams/n${seed}x1.svg)`, "<!-- suiren:end -->"].map((line) => cont + line));
  }
  wideSpaces(out, rng(seed * 73 + 17));
  const doc = out.join("\n");
  const name = `seed ${seed}: ${JSON.stringify(doc)}`;
  const md = new MarkdownIt({ html: true });
  const fences = (text) => md.parse(text, {}).filter((t) => t.type === "fence" && t.info.trim().split(/\s+/)[0] === "swimlane");
  // What a reader keeps of a line's indentation inside a block is whitespace either way: a tab taken in part stays a tab here
  const trimmed = (source) => source.replace(/\s+$/, "").replace(/^[ \t]+/gm, "");
  const blocks = findSwimlaneBlocks(doc);
  const theirs = fences(doc).map((t) => `${t.map[0] + 1}: ${trimmed(t.content)}`);
  const mine = blocks.filter((b) => !b.problem).map((b) => `${b.startLine}: ${trimmed(b.source)}`);
  const told = new Set(blocks.filter((b) => b.problem).map((b) => b.startLine));
  if (mine.some((b) => !theirs.includes(b)) || theirs.some((b) => !mine.includes(b) && !told.has(Number(b.split(":")[0])))) problems.push(`${name}: found ${JSON.stringify(mine)}, markdown-it ${JSON.stringify(theirs)}`);
  // A line that looks like a block is found or told where a reader sees it, and neither where a reader sees nothing
  // (in a comment or a script) or code (inside another code block)
  const owners = md.parse(doc, {}).filter((t) => t.map && ["fence", "code_block", "html_block"].includes(t.type));
  doc.split("\n").forEach((line, k) => {
    if (!/(?:`{3,}|~{3,})[ \t]*swimlane/.test(line)) return;
    const owner = owners.find((t) => k >= t.map[0] && k < t.map[1]);
    const unseen = owner && (owner.type !== "html_block" || /^\s*<(?:!--|\?|![A-Za-z]|!\[CDATA\[|script|style)/i.test(owner.content));
    const known = blocks.some((b) => b.startLine === k + 1);
    // (a ">" behind a tab or four spaces ends a script or a comment in a quote for one reader and not for another: a block after it is told)
    if (unseen && owner.type === "html_block" && known && !/^(?=.*(?:\t| {4})[ \t]*>)/m.test(doc)) problems.push(`${name}: line ${k + 1} is hidden from a reader, yet found or told`);
    if (!unseen && !known) problems.push(`${name}: line ${k + 1} looks like a block that a reader sees, and is neither found nor told`);
  });
  const lines = doc.split("\n");
  for (const b of blocks) {
    if (b.problem || b.source === "") continue;
    b.source.split("\n").forEach((line, k) => {
      if (lines[b.startLine + k].slice(b.offsets[k]) !== line) problems.push(`${name}: the offset of line ${k + 1} of the block at ${b.startLine}`);
    });
  }
  // Each drawing (or error) of renderMarkdown in the container of its block
  // (a line that only looks like a block gets its error where it stands, in no container of a block)
  const drawn = md.parse(renderMarkdown(doc), {}).filter((t) => t.type === "html_block" && /^ {0,3}<(?:div class="suiren-diagram-block"|p class="suiren-error")/.test(t.content) && !/is text to Markdown|A tab in the indentation/.test(t.content));
  const levels = fences(doc).filter((t) => !told.has(t.map[0] + 1)).map((t) => t.level);
  if (JSON.stringify(drawn.map((t) => t.level)) !== JSON.stringify(levels)) problems.push(`${name}: renderMarkdown puts drawings at levels ${JSON.stringify(drawn.map((t) => t.level))}, the blocks stand at ${JSON.stringify(levels)}`);
  // The image of each block in the block's container, as markdown-it reads the synced document
  for (const text of [doc, `\uFEFF${doc}`]) {
    const synced = syncMarkdownImages(text, { namePrefix: "d" });
    if (syncMarkdownImages(synced.markdown, { namePrefix: "d" }).markdown !== synced.markdown) problems.push(`${name}: a second sync changes the document`);
    if (text.startsWith("\uFEFF") !== synced.markdown.startsWith("\uFEFF")) problems.push(`${name}: the byte order mark is not kept`);
    const tokens = md.parse(synced.markdown.replace(/^\uFEFF/, ""), {});
    if (fences(synced.markdown.replace(/^\uFEFF/, "")).length !== fences(doc).length) problems.push(`${name}: the sync loses or adds a block`);
    // The blocks in order: the n-th found is the n-th fence of the synced document
    const found = findSwimlaneBlocks(text).filter((b) => !b.problem);
    const after = tokens.filter((t) => t.type === "fence" && t.info.trim().split(/\s+/)[0] === "swimlane");
    for (const image of synced.images) {
      // A region the sync writes right after its block stands in the block's container; one the document has stays where it is,
      // also one of another name right after the block, where the lines after it need it there
      const block = after[found.findIndex((b) => b.startLine === image.block.startLine)];
      if (!block || !tokens.some((t) => t.type === "inline" && t.content.includes(`](${image.path})`))) {
        problems.push(`${name}: no image or no block for ${image.path}`);
        continue;
      }
      const next = tokens.find((t) => t.map && t.map[0] >= block.map[1] && t.type !== "list_item_close" && !t.type.endsWith("_close"));
      const at = tokens.findIndex((t) => t.type === "inline" && t.content.includes(`](${image.path})`) && t.map[0] === next?.map[0] + 1);
      const kept = text.includes(`suiren:begin ${image.path.replace(/^.*\//, "").replace(/\.svg$/, "")} `);
      const before = md.parse(doc, {}).filter((t) => t.map);
      const region = before.find((t) => t.map[0] >= before.find((f) => f.type === "fence" && f.map[0] === image.block.startLine - 1)?.map[1] && t.type === "html_block");
      const stayed = region?.content.trim().startsWith("<!-- suiren:begin ") && region.level === tokens[at]?.level - 1;
      if (at >= 0 && !kept && !stayed && tokens[at].level - 1 !== block.level) problems.push(`${name}: the image of ${image.path} stands in another container than its block`);
    }
  }
  return problems;
}

/**
 * Puts a space that is no blank to Markdown (U+3000, U+00A0) into some
 * documents: alone on a line, behind the marks of a container at times, or
 * after a closing fence. From a generator of its own
 *
 * @param lines - The document's lines, changed in place
 */
function wideSpaces(lines, random) {
  if (random() >= 0.12) return;
  for (let k = 1 + Math.floor(random() * 2); k > 0; k--) {
    const wide = random() < 0.6 ? "\u3000" : "\u00A0";
    const at = Math.floor(random() * (lines.length + 1));
    const ends = lines.flatMap((line, i) => (/(?:`{3,}|~{3,})$/.test(line) ? [i] : []));
    if (random() < 0.2 && ends.length > 0) lines[ends[Math.floor(random() * ends.length)]] += wide;
    else lines.splice(at, 0, (random() < 0.6 ? "" : OPENINGS[Math.floor(random() * OPENINGS.length)]) + wide);
  }
}

/** Lines after a region: what may go on with a list item that is left open before them */
const AFTER_REGION = ["Text", "  text", "   text", "", "# H", "  # H", "  - x", "- x", "   1. one", "> q", "      code", "    code", "  <div>", "</div>", "---", "  ---", "| a |\n|---|", "  | a |\n  |---|", "   | a |\n   |---|\n  | b |", "  [a]: /u", "  [a]: /u\n  text"];

/**
 * The lines after an image region that does not stand in the list item or
 * the quote of the block before it (DD-107): as markdown-it reads a random
 * document of such blocks and regions, `syncMarkdownImages` leaves every
 * text, heading, code, HTML, table, and rule outside the regions as deep in
 * lists and quotes as it was, and what it was; it keeps every block, a region
 * stands in one list item, and a second run changes nothing.
 *
 * @param apart - Whether some regions are taken apart by hand (item 23): their lines in different lists and quotes,
 *   lines of a person's between them, one of them gone, or behind a paragraph
 */
export function markdownRegionProblems(seed, apart = false) {
  const r = rng(seed * 101 + 3);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const goOn = (marks) => marks.replace(/[-*]|\d+[.)]/g, (m) => " ".repeat(m.length));
  // Whose name a region has (its block's, or another), and whether its lines repeat the mark of its item, from a
  // generator of their own
  const q = rng(seed * 79 + 13);
  let named = true;
  // A space that is no blank to Markdown alone on a line, at times, before or after a region
  const wide = rng(seed * 71 + 19);
  const p = rng(seed * 67 + 23);
  const from = (list) => list[Math.floor(p() * list.length)];
  const wideLine = (marks) => {
    if (wide() < 0.08) out.push((wide() < 0.6 ? "" : marks) + (wide() < 0.6 ? "\u3000" : "\u00A0"));
  };
  const out = [];
  for (let part = 1 + Math.floor(r() * 2); part > 0; part--) {
    if (r() < 0.4) out.push(pick(OPENINGS.slice(0, -1)) + pick(["Text", "# H", "- x"]), "");
    const marks = pick(["- ", "- ", "1. ", "10) ", "  - ", "> - ", "- > ", "> ", ""]);
    out.push(`${marks}~~~swimlane n${part}`, `${goOn(marks)}A = L`, `${goOn(marks)}~~~`);
    if (r() < 0.3) out.push("");
    const own = pick(["", "", "", "- ", "-   ", "> ", "- - ", "  "]);
    wideLine(goOn(marks));
    const name = q() < 0.4 ? `n${part}` : `old${part}`;
    const next = name.startsWith("n") && q() < 0.2 ? own : goOn(own);
    named &&= name.startsWith("n") && (next === goOn(own));
    const region = [`${own}<!-- suiren:begin ${name} -->`, `${next}![old](diagrams/${name}.svg)`, `${next}<!-- suiren:end -->`];
    if (apart && p() < 0.8) {
      for (let k = 0; k < 3; k++) if (p() < 0.6) region[k] = from(["", "- ", "-   ", "  ", "    ", "> ", "> - ", "- > ", "- - ", "1. ", "   "]) + region[k].slice(k === 0 ? own.length : next.length);
      if (p() < 0.15) region.splice(1 + Math.floor(p() * 2), 0, from(["", "A note", "- a note", "![photo](photo.png)", "# H"]));
      if (p() < 0.05) region.splice(Math.floor(p() * region.length), 1);
      if (p() < 0.15) region.unshift(from(["", "- ", "> "]) + "Before");
    }
    out.push(...region);
    wideLine(goOn(own));
    if (r() < 0.5) out.push("");
    for (let k = Math.floor(r() * 4); k > 0; k--) out.push(...pick(AFTER_REGION).split("\n"));
    out.push("");
  }
  const doc = out.join("\n");
  const md = new MarkdownIt({ html: true });
  /** The pieces of a document outside the regions: what each is, how deep it stands, and the words of code and HTML */
  const pieces = (text) => {
    const written = text.split("\n");
    const region = written.map(() => false);
    written.forEach((line, k) => {
      if (!line.includes("<!-- suiren:begin ")) return;
      // (a begin marker with another one, or a block, before the next end is no region)
      const end = written.findIndex((l, j) => j > k && /<!-- suiren:(?:begin|end) |~~~/.test(l));
      if (written[end]?.includes("<!-- suiren:end -->")) region.fill(true, k, end + 1);
    });
    return md
      .parse(text, {})
      .filter((t) => t.map && !region[t.map[0]] && ["paragraph_open", "heading_open", "fence", "code_block", "html_block", "hr", "table_open"].includes(t.type))
      .map((t) => `${t.type} at depth ${t.level}${t.content ? `: ${t.content.trimEnd()}` : ""}`);
  };
  const { markdown, errors } = syncMarkdownImages(doc);
  const problems = [];
  if (apart) {
    // What a person wrote, line by line: all but the markers, the sync's links, and blank lines
    const words = (text) => text.split("\n").map((line) => line.replace(/<!-- suiren:(?:begin \S+|end) -->|!\[[^\]]*\]\(diagrams\/[^)]*\)/, "")).filter((line) => !/^(?:[ \t>]|[-*](?=\s|$)|\d+\.(?=\s|$))*$/.test(line)).join("\n");
    if (words(markdown) !== words(doc)) problems.push(`seed ${seed}: ${JSON.stringify(doc)}: a line is lost, added, or moved`);
    if (markdown === doc && errors.length === 0 && /suiren:begin old/.test(doc) && !doc.includes("suiren:begin n")) problems.push(`seed ${seed}: ${JSON.stringify(doc)}: nothing is written and nothing told`);
  }
  const name = `seed ${seed}: ${JSON.stringify(doc)}`;
  if (JSON.stringify(pieces(markdown)) !== JSON.stringify(pieces(doc))) problems.push(`${name}: the sync changes what stands outside the regions: ${JSON.stringify(pieces(doc))}, then ${JSON.stringify(pieces(markdown))}`);
  if (syncMarkdownImages(markdown).markdown !== markdown) problems.push(`${name}: a second sync changes the document`);
  /** The lines on which the list items of a document begin */
  const items = (text) => md.parse(text, {}).filter((t) => t.type === "list_item_open").map((t) => t.map[0]);
  const written = markdown.split("\n");
  const inside = items(markdown).filter((k) => written.slice(k - 1, k).some((line) => /suiren:begin|!\[/.test(line)));
  if (!apart && inside.length > 0) problems.push(`${name}: a list item begins inside a region, on lines ${inside.map((k) => k + 1).join(", ")}`);
  if (!apart && named && items(markdown).length !== items(doc).length) problems.push(`${name}: ${items(doc).length} list items, then ${items(markdown).length}`);
  return problems;
}

/** Runs the command line in this process */
function cli(args, stdin) {
  const out = [];
  const code = run(args, { out: (l) => out.push(l), err: () => {}, write: (t) => out.push(t), stdin: () => stdin }, "0.0.0");
  return { code, out: out.join("\n") };
}

/**
 * The command line (DD-086 to DD-090), on standard input: the output of
 * `--json` parses, and the exit codes are those of `docs/GUIDE.md` (check:
 * 1 on an error or a warning, with `--strict` also a note; scenarios and
 * diff: 1 when an input does not parse; policy: 1 when a rule does not
 * hold); every fix of `check --json` of a Markdown file with an indented
 * block, applied to the file, parses and resolves its finding.
 *
 * @param dir - A folder for the files of the run
 */
export function cliProblems(seed, dir) {
  const problems = [];
  const source = richOf(seed);
  const r = rng(seed * 29 + 3);
  const json = (result, what) => {
    try {
      return JSON.parse(result.out);
    } catch {
      problems.push(`seed ${seed}: the output of ${what} is no JSON`);
      return undefined;
    }
  };
  const file = `${dir}/old.swim`;
  const rules = `${dir}/rules.json`;
  const markdown = `${dir}/doc.md`;
  writeFile(file, source);
  for (const [k, text] of [source, misspell(source, r)].entries()) {
    const name = `seed ${seed}, source ${k}`;
    const ok = parses(text);
    const findings = ok ? checkDiagram(text) : [];
    const check = cli(["check", "--json", "-"], text);
    if (json(check, "check") && check.code !== (!ok || findings.some((f) => f.severity === "warning") ? 1 : 0)) problems.push(`${name}: check exits with ${check.code}`);
    const strict = cli(["check", "--strict", "-"], text);
    if (strict.code !== (!ok || findings.length > 0 ? 1 : 0)) problems.push(`${name}: check --strict exits with ${strict.code}`);
    for (const args of [["scenarios", "--json", "-"], ["scenarios", "--cover", "--json", "-"], ["diff", "--json", file, "-"]]) {
      const result = cli(args, text);
      if (json(result, args[0]) && result.code !== (ok ? 0 : 1)) problems.push(`${name}: ${args.join(" ")} exits with ${result.code}`);
    }
    if (ok) {
      const { nodes } = parse(text);
      const [first, last] = [nodes[0], nodes[nodes.length - 1]];
      writeFile(rules, JSON.stringify({ rules: [{ kind: "must-pass", to: { steps: [`${last.lane}: ${last.label}`] }, pass: { steps: [`${first.lane}: ${first.label}`] } }] }));
      const policy = cli(["policy", "--json", rules, "-"], text);
      const report = json(policy, "policy");
      if (report && policy.code !== (report.every((d) => d.results?.every((x) => x.status === "holds")) ? 0 : 1)) problems.push(`${name}: policy exits with ${policy.code}`);
      // An indented block of Markdown: its fixes are edits of the document
      const ind = " ".repeat(seed % 4);
      const doc = ["# Doc", "", `${ind}\`\`\`swimlane`, ...text.split(/\r?\n/).map((l) => (l === "" ? "" : ind + l)), `${ind}\`\`\``, "", "End"].join("\n");
      writeFile(markdown, doc);
      for (const f of json(cli(["check", "--json", markdown]), "check of Markdown") ?? []) {
        for (const fix of f.fixes ?? []) {
          const [block] = findSwimlaneBlocks(applyEdits(doc, fix.edits));
          if (!block || !parses(block.source)) problems.push(`${name}: "${fix.title}" in Markdown does not parse`);
          else if (checkDiagram(block.source).some((g) => g.kind === f.kind && g.message === f.message)) problems.push(`${name}: "${fix.title}" in Markdown leaves its finding`);
        }
      }
    }
  }
  return problems;
}
