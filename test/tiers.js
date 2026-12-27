/**
 * Cases that the fast tier runs on a few seeds or samples and the heavy tier
 * on the rest (DD-110): rich random diagrams (DD-057, DD-058, DD-075 to
 * DD-081), line ends (DD-073), connector tags in the samples (DD-049), the size
 * of the samples in the overview mode (DD-126), and the
 * fixes of the findings of random diagrams (DD-070, DD-083), and the swaps of
 * two lanes in the samples (DD-132).
 * Each is a function that asserts, or returns the problems of, one seed or
 * sample. The fast tests (property, limits, modes) run those in `FAST`, and
 * test/heavy/property.test.js the others of `SEEDS`, so that the two tiers
 * together run every one that the fast tier once ran alone.
 */

import assert from "node:assert";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { applyEdits, checkDiagram, checkFixes, layout, locate, parse, render, renderLayout, suggestLaneSwap } from "../dist/index.js";
import { checkLayout, mutationProblems, svgProblems } from "./invariants.js";
import { mutate, richDiagram, rng } from "./generators.js";

const upTo = (n) => Array.from({ length: n }, (_, i) => i + 1);

/** The samples of examples/ (not the large ones), as paths below it */
export function samples() {
  const root = new URL("../examples/", import.meta.url);
  const found = [];
  const walk = (url, path) => {
    for (const name of readdirSync(url).sort()) {
      const child = new URL(name, url);
      if (statSync(child).isDirectory()) {
        if (name !== "large") walk(new URL(`${name}/`, url), `${path}${name}/`);
      } else if (name.endsWith(".swim")) found.push(`${path}${name}`);
    }
  };
  walk(root, "");
  return found;
}

/** Every seed of each case */
export const SEEDS = {
  rich: upTo(6),
  phases: upTo(8),
  groups: upTo(6),
  notes: upTo(8),
  title: upTo(6),
  titleShapes: upTo(40),
  mutated: upTo(25),
  mutatedPhases: upTo(20),
  mutatedGroups: upTo(12),
  mutatedNotes: upTo(12),
  mutatedTitle: upTo(8),
  hostile: upTo(12),
  lineEnds: upTo(60),
  connectorTags: samples(),
  overviewSize: samples(),
  fixHostile: upTo(40),
  fixPhases: upTo(60),
  fixGroups: upTo(60),
  fixNotations: upTo(40),
  // Steps across lanes: seeds of their own, far from the fingerprinted ones
  spans: Array.from({ length: 60 }, (_, i) => 7001 + i),
  // Steps across lanes that are not neighbours (DD-124): seeds of their own
  farSpans: Array.from({ length: 60 }, (_, i) => 7501 + i),
};

/**
 * The seeds the fast tier runs: cheap ones that still meet every option the
 * generator turns on by the seed (hostile, phases, groups, uniform rows).
 * Seed 3, one of the largest diagrams, is left to the heavy tier where it is slow.
 */
export const FAST = {
  rich: [2, 4, 6],
  phases: [1, 2, 7, 8],
  groups: [1, 2, 4, 6],
  notes: [1, 2, 6, 7, 8],
  title: [1, 2, 6],
  // Titles of two lines or more (all four), and wider than their drawing (10, 14, 17);
  // the heavy tier runs all 40 seeds, these too
  titleShapes: [8, 10, 14, 17],
  mutated: [1, 2, 4, 5, 6, 7, 8, 9, 10],
  mutatedPhases: [1, 2, 6, 7, 8, 9, 10, 11],
  mutatedGroups: [1, 2, 4, 5, 6, 7, 8],
  mutatedNotes: [1, 2, 3, 4, 8],
  mutatedTitle: [1, 2, 4, 6, 8],
  hostile: [1, 2, 4, 6, 7, 8],
  lineEnds: [1, 2, 4, 5, 6, 7, 8, 9, 10],
  // The samples with the most connectors that lay out quickly (drive-unit has
  // ten times as many and takes a second and a half)
  connectorTags: ["business/incident.swim", "business/moving-in.swim", "business/order-to-cash.swim", "business/ringi.swim", "screen/iot-firmware-rollout.swim"],
  // Larger by its own layout vertically (ci-cd-pipeline, agent-guardrails), horizontally
  // (procure-to-pay, whose two layouts are both routed), and never (incident)
  overviewSize: ["ai/agent-guardrails.swim", "business/incident.swim", "business/procure-to-pay.swim", "technical/ci-cd-pipeline.swim"],
  // Both parities (hostile names on the odd seeds) and a multiple of three (phases)
  fixHostile: [1, 2, 3, 4, 5, 6],
  fixPhases: [1, 2, 3, 4, 5, 6],
  fixGroups: [1, 2, 3, 4, 5, 6],
  fixNotations: [1, 2, 3, 4, 5, 6],
  // Two lanes and four, two steps across lanes in one, groups, records, phases, hostile names
  spans: [7003, 7004, 7006, 7009, 7011, 7012, 7015],
  farSpans: [7501, 7502, 7503, 7504, 7505, 7506],
};

/** The seeds of a case that the heavy tier runs */
export const heavySeeds = (name) => SEEDS[name].filter((seed) => !FAST[name].includes(seed));

/** Lays out and renders a parsed diagram under each option set, against every invariant */
function drawsCleanly(parsed, source, labels, optionSets) {
  for (const options of optionSets) {
    const result = layout(parsed, options);
    assert.deepStrictEqual(checkLayout(result, {}, parsed), [], `${JSON.stringify(options)}:\n${source}`);
    assert.deepStrictEqual(svgProblems(renderLayout(result, options), { expectLabels: labels, expectInteractive: options.interactive }), []);
  }
}

/** Every shape, kind of line, lists, links, legends: also horizontal and at another font size */
export function richCase(seed) {
  const { source, labels } = richDiagram(seed);
  drawsCleanly(parse(source), source, labels, [{}, { orientation: "horizontal" }, { fontSize: 18, interactive: true }]);
}

/** Phases and records (DD-075): also horizontal and for a screen */
export function phasesCase(seed) {
  const { source, labels } = richDiagram(seed, { phases: true, records: true });
  drawsCleanly(parse(source), source, labels, [{}, { orientation: "horizontal", interactive: true, theme: "auto" }, { mode: "screen" }]);
}

/** Groups of lanes (DD-076): also horizontal and in the suggested lane order */
export function groupsCase(seed) {
  const { source, labels } = richDiagram(seed, { groups: true, hostile: seed % 3 === 0 });
  drawsCleanly(parse(source), source, labels, [{}, { orientation: "horizontal", interactive: true, theme: "auto" }, { laneOrder: "auto", mode: "screen" }]);
}

/**
 * Steps across lanes: also horizontal and for a screen, with phases,
 * groups, records, notes and hostile names by the seed; the texts for
 * screen readers and the checks of the source take them too.
 *
 * @param {number} seed
 * @returns {boolean} Whether the diagram has a step across lanes
 */
export function spansCase(seed) {
  const { source, labels } = richDiagram(seed, { spans: true, phases: seed % 2 === 0, groups: seed % 3 === 0, records: seed % 4 === 0, notes: seed % 5 === 0, hostile: seed % 3 === 1 });
  const parsed = parse(source);
  drawsCleanly(parsed, source, labels, [{}, { orientation: "horizontal", interactive: true, theme: "auto" }, { mode: "screen", locale: "ja" }]);
  checkDiagram(source);
  return parsed.nodes.some((n) => n.lanes);
}

/**
 * Steps across lanes that are not neighbours (DD-124): the same as
 * {@link spansCase}, with lanes in between, in both looks.
 *
 * @param {number} seed
 * @returns {boolean} Whether the diagram has such a step
 */
export function farSpansCase(seed) {
  const { source, labels } = richDiagram(seed, { spans: true, far: true, lanes: 3 + (seed % 3), phases: seed % 2 === 0, groups: seed % 3 === 0, records: seed % 4 === 0, notes: seed % 5 === 0, hostile: seed % 3 === 1 });
  const parsed = parse(source);
  drawsCleanly(parsed, source, labels, [{}, { orientation: "horizontal", interactive: true, theme: "auto" }, { mode: "screen", locale: "ja" }, { orientation: seed % 2 ? "horizontal" : "vertical", theme: "auto" }]);
  checkDiagram(source);
  return parsed.nodes.some((n) => n.lanes && layout(parsed).nodes.some((m) => m.id === n.id && m.parts));
}

/** Notes, numbers, and marks (DD-078 to DD-080): also horizontal, uniform, and for a screen */
export function notesCase(seed) {
  const { source, labels } = richDiagram(seed, { notes: true, marks: true, numbered: true, phases: seed % 3 === 0, hostile: seed % 2 === 0 });
  drawsCleanly(parse(source), source, labels, [{}, { orientation: "horizontal", interactive: true, theme: "auto" }, { mode: "screen", uniform: seed % 2 === 1 }]);
}

/** A layout without what the title adds */
const rest = ({ title, offsetY, width, ...r }) => r;

/**
 * What a diagram may look like with a title (DD-081): as it does without one.
 * In the overview mode the title counts in the choice between two layouts
 * (DD-126), so either of them.
 */
export function untitledLayouts(plain, options) {
  const before = layout(plain, options);
  if (before.mode !== "overview") return [before];
  const two = [{ packedGroups: "side", wrapWidth: 120, ...options, mode: "document" }, { ...options, mode: "document" }];
  return [before, ...two.map((o) => ({ ...layout(plain, o), mode: "overview" }))];
}

/** A title (DD-081): its band above everything, nothing else moved, the SVG named by it */
export function titleCase(seed) {
  const more = { phases: seed % 2 === 0, groups: seed % 3 === 0, hostile: seed % 2 === 1 };
  const plain = richDiagram(seed, more);
  const { source, labels, title } = richDiagram(seed, { ...more, title: true });
  const parsed = parse(source);
  for (const options of [{}, { orientation: "horizontal", interactive: true, theme: "auto" }, { mode: "screen" }, { maxWidth: 400, laneOrder: "auto" }]) {
    const result = layout(parsed, options);
    const befores = untitledLayouts(parse(plain.source), options);
    const before = befores.find((b) => JSON.stringify(rest(b)) === JSON.stringify(rest(result))) ?? befores[0];
    assert.deepStrictEqual(checkLayout(result, {}, parsed), [], `${JSON.stringify(options)}:\n${source}`);
    assert.deepStrictEqual(rest(result), rest(before), `${JSON.stringify(options)}`);
    assert.ok(result.width >= before.width && result.offsetY === (before.offsetY ?? 0) - result.title.size);
    const svg = renderLayout(result, { ...options, title: "option" });
    assert.deepStrictEqual(svgProblems(svg, { expectLabels: labels, expectInteractive: options.interactive }), []);
    const named = /<title id="[^"]+">([^<]*)<\/title>/.exec(svg)[1];
    assert.ok(named !== "option" && title.replace(/[\u0000-\u001F￾￿]/g, "").startsWith(named.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").slice(0, 5)), named);
  }
}

/**
 * How many of the seeds have a title that wraps, and one wider than the
 * drawing without it.
 *
 * @param {number[]} seeds
 * @returns {{ wrapped: number[], wider: number[] }} The seeds of each kind
 */
export function titleShapes(seeds) {
  const wrapped = [];
  const wider = [];
  for (const seed of seeds) {
    const result = layout(parse(richDiagram(seed, { title: true }).source));
    if (result.title.lines.length > 1) wrapped.push(seed);
    if (result.width > layout(parse(richDiagram(seed).source)).width) wider.push(seed);
  }
  return { wrapped, wider };
}

/** The damaged copies of each kind: the diagram of a seed and the salt of its random places */
const DAMAGED = {
  mutated: [(seed) => richDiagram(seed), 7],
  mutatedPhases: [(seed) => richDiagram(seed, { phases: true, records: true, hostile: seed % 2 === 0 }), 11],
  mutatedGroups: [(seed) => richDiagram(seed, { groups: true, phases: seed % 3 === 0, hostile: seed % 2 === 0 }), 13],
  mutatedNotes: [(seed) => richDiagram(seed, { notes: true, marks: true, numbered: true, hostile: seed % 2 === 0 }), 17],
  mutatedTitle: [(seed) => richDiagram(seed, { title: true, hostile: seed % 2 === 0 }), 23],
};

/**
 * Three damaged copies of a seed's diagram (DD-058): each rejected with a
 * typed error and a place inside the source, or still drawn as XML.
 *
 * @param {keyof typeof DAMAGED} kind
 * @param {number} seed
 * @returns {string[]} Problems
 */
export function mutationFailures(kind, seed) {
  const [diagram, salt] = DAMAGED[kind];
  const r = rng(seed * 104729 + salt);
  const base = diagram(seed).source;
  const failures = [];
  for (let k = 0; k < 3; k++) failures.push(...mutationProblems(mutate(base, r)).map((p) => `seed ${seed}/${k}: ${p}`));
  return failures;
}

/** Hostile names (DD-059) draw as well-formed XML, also horizontal and interactive */
export function hostileCase(seed) {
  const { source, labels } = richDiagram(seed, { hostile: true });
  for (const options of [{}, { orientation: "horizontal", interactive: true }]) {
    const result = layout(parse(source), options);
    assert.deepStrictEqual(svgProblems(renderLayout(result, options), { expectLabels: labels, expectInteractive: options.interactive ?? false }), [], `seed ${seed}`);
  }
}

/**
 * A carriage return alone ends a line (DD-073): a diagram is read the same
 * with the line ends of Unix, of Windows, and of the classic Mac OS, in what
 * it holds and where everything is written, and drawn the same.
 */
export function lineEndCase(seed) {
  const lines = richDiagram(seed).source.split(/\r?\n/);
  const [lf, crlf, cr] = [lines.join("\n"), lines.join("\r\n"), lines.join("\r")];
  const read = (source) => JSON.stringify([parse(source), locate(source)]);
  assert.strictEqual(read(cr), read(lf), `seed ${seed}`);
  assert.strictEqual(read(crlf), read(lf), `seed ${seed}`);
  assert.strictEqual(render(cr), render(lf), `seed ${seed}`);
}

/**
 * The tags of a drawing with their stubs and links (DD-049): a tag away from
 * the end of its stub has a thin link that begins there, ends on the tag's
 * outline, and crosses no step and no tag placed before it, or, where there is
 * no way for one, none.
 *
 * @param {object} result - The layout that was drawn
 * @param {string} svg - Its drawing
 * @param {string} name - For the messages
 * @returns {{ text: string, gap: number, link: number[][] | undefined }[]} Tags, gaps to their stubs, and links
 */
export function tagLinks(result, svg, name) {
  const numbers = (d) => [...d.matchAll(/[ML] ([\d.-]+) ([\d.-]+)/g)].map((m) => [+m[1], +m[2]]);
  const stubs = [...svg.matchAll(/suiren-connector-stub" d="([^"]+)"/g)].map((m) => numbers(m[1]));
  const boxes = result.nodes.map((n) => ({ x: n.x - n.width / 2, y: n.y - n.height / 2, w: n.width, h: n.height, diamond: n.type === "decision" }));
  /** Whether a point lies in a box, of a decision in its diamond */
  const within = (px, py, s) => {
    const [dx, dy] = [Math.abs(px - s.x - s.w / 2) / (s.w / 2), Math.abs(py - s.y - s.h / 2) / (s.h / 2)];
    return s.diamond ? dx + dy < 1 : dx < 1 && dy < 1;
  };
  return [...svg.matchAll(/<g class="suiren-connector"[\s\S]*?<\/g>/g)].map(([group], i) => {
    const [x, y, w, h] = /<rect class="suiren-connector-tag" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/.exec(group).slice(1).map(Number);
    const text = />([^<]*)<\/text>/.exec(group)[1];
    const at = `${name}: the link of "${text}"`;
    const end = i % 2 === 0 ? stubs[i][1] : stubs[i][0];
    /** Distance of a point from the tag's outline, whose ends are round */
    const from = ([px, py]) => Math.hypot(px - Math.max(x + h / 2, Math.min(px, x + w - h / 2)), py - y - h / 2) - h / 2;
    const path = /<path class="suiren-edge[^"]* suiren-connector-link" d="([^"]+)"/.exec(group);
    const link = path ? numbers(path[1]) : undefined;
    if (link) {
      assert.ok(Math.hypot(link[0][0] - end[0], link[0][1] - end[1]) < 0.02, `${at} begins at its stub's end`);
      assert.ok(Math.abs(from(link.at(-1))) < 0.02, `${at} ends on its tag`);
      link.slice(1).forEach((b, k) => {
        for (let t = 0; t <= 200; t++) {
          const [px, py] = [0, 1].map((c) => link[k][c] + ((b[c] - link[k][c]) * t) / 200);
          assert.ok(!boxes.some((s) => within(px, py, s)), `${at} crosses a step or a tag at ${px},${py}`);
        }
      });
    }
    boxes.push({ x, y, w, h });
    return { text, gap: Math.max(0, from(end)), link };
  });
}

/**
 * Connector tags stay inside the drawing (DD-049): a sample drawn in the
 * screen mode, in both orientations.
 *
 * @param {string} sample - A path below examples/
 * @returns {number} How many tags it has
 */
export function connectorTagCase(sample) {
  const source = readFileSync(new URL(`../examples/${sample}`, import.meta.url), "utf8");
  let tags = 0;
  for (const orientation of ["vertical", "horizontal"]) {
    const result = layout(parse(source), { mode: "screen", orientation });
    const svg = renderLayout(result);
    const [, vx, vy, vw, vh] = /viewBox="([\d.-]+) ([\d.-]+) ([\d.]+) ([\d.]+)"/.exec(svg).map(Number);
    for (const m of svg.matchAll(/<rect class="suiren-connector-tag" x="([\d.-]+)" y="([\d.-]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
      const [x, y, w, h] = m.slice(1).map(Number);
      tags++;
      assert.ok(x >= vx - 0.01 && y >= vy - 0.01 && x + w <= vx + vw + 0.01 && y + h <= vy + vh + 0.01, `${sample} ${orientation}: tag at ${x},${y} outside ${vx},${vy} ${vw}x${vh}`);
      const under = result.nodes.find((n) => x < n.x + n.width / 2 - 0.01 && n.x - n.width / 2 + 0.01 < x + w && y < n.y + n.height / 2 - 0.01 && n.y - n.height / 2 + 0.01 < y + h);
      assert.strictEqual(under?.id, undefined, `${sample} ${orientation}: tag at ${x},${y} lies on a step`);
    }
    tagLinks(result, svg, `${sample} ${orientation}`);
  }
  return tags;
}

/** The area of a layout: everything drawn but the legend below it */
const area = (r) => (r.width - r.offsetX) * (r.height - (r.offsetY ?? 0));

/**
 * The overview mode draws the smaller of two layouts (DD-126): its own, as
 * its options make it when they are given one by one, and document mode's.
 * Of two that fit a width asked for differently, the one that fits.
 *
 * @param {string} source - Diagram source
 * @param {object} [options] - Layout options for both
 * @returns {boolean} Whether document mode's was drawn
 */
export function drawsTheSmaller(source, options = {}, name = source) {
  const parsed = parse(source);
  const own = layout(parsed, { packedGroups: "side", wrapWidth: 120, ...options, mode: "document" });
  const asked = layout(parsed, { ...options, mode: "document" });
  const { mode, ...drawn } = layout(parsed, { ...options, mode: "overview" });
  assert.strictEqual(mode, "overview");
  const fits = (r) => options.maxWidth === undefined || r.width - r.offsetX <= options.maxWidth;
  const ownDrawn = fits(own) === fits(asked) ? area(own) <= area(asked) : fits(own);
  assert.deepStrictEqual(drawn, ownDrawn ? own : asked, `${name} ${JSON.stringify(options)}`);
  return !ownDrawn;
}

/** A sample in the overview mode, in both orientations (DD-126), as a picture too, with its legend */
export function overviewSizeCase(sample) {
  const source = readFileSync(new URL(`../examples/${sample}`, import.meta.url), "utf8");
  for (const orientation of ["vertical", "horizontal"]) {
    drawsTheSmaller(source, { orientation }, sample);
    const picture = (mode) => {
      const [, w, h] = /width="([\d.]+)" height="([\d.]+)"/.exec(renderLayout(layout(parse(source), { mode, orientation }))).map(Number);
      return w * h;
    };
    assert.ok(picture("overview") <= picture("document"), `${sample} ${orientation}`);
  }
}

/** Every fix of every finding parses, resolves its finding, and adds no warning (DD-070) */
export function soundFixes(source, name) {
  const findings = checkDiagram(source);
  const warnings = findings.filter((f) => f.severity === "warning").length;
  let fixes = 0;
  for (const finding of findings) {
    for (const fix of checkFixes(source, finding)) {
      const after = checkDiagram(applyEdits(source, fix.edits));
      const same = after.filter((f) => f.kind === finding.kind && JSON.stringify(f.nodes) === JSON.stringify(finding.nodes) && f.message === finding.message);
      assert.deepStrictEqual(same, [], `${name}: "${fix.title}" leaves its finding`);
      assert.ok(after.filter((f) => f.severity === "warning").length <= warnings, `${name}: "${fix.title}" adds a warning`);
      fixes++;
    }
  }
  return fixes;
}

/** Fixes sound with hostile names on the odd seeds: how many fixes there were */
export function fixHostileCase(seed) {
  return soundFixes(richDiagram(seed, { hostile: seed % 2 === 1 }).source, `richDiagram(${seed})`);
}

/** Fixes sound with phases: the kinds of the findings that have a fix */
export function fixPhasesCase(seed) {
  const { source } = richDiagram(seed, { phases: true, hostile: seed % 2 === 1 });
  soundFixes(source, `richDiagram(${seed}) with phases`);
  return checkDiagram(source).filter((f) => checkFixes(source, f).length > 0).map((f) => f.kind);
}

/** Fixes sound with groups of lanes, also with an empty lane added to each group: the empty lanes of groups found */
export function fixGroupsCase(seed) {
  const { source } = richDiagram(seed, { groups: true, phases: seed % 3 === 0, hostile: seed % 2 === 1 });
  let removals = 0;
  // Each group gets one more lane, beside its first one and without steps: its removal meets the group's line
  let emptied = source;
  for (const [, alias] of source.matchAll(/^group ([A-Za-z0-9_]+)/gm)) {
    emptied = emptied.replace(new RegExp(`^(${alias} = .*)$`, "m"), `$1\n${alias}q = Nobody`).replace(new RegExp(`^group ${alias}\\b`, "m"), `group ${alias},${alias}q`);
  }
  for (const text of [source, emptied]) {
    soundFixes(text, `richDiagram(${seed}) with groups`);
    const groups = parse(text).groups ?? [];
    removals += checkDiagram(text).filter((f) => f.kind === "empty-lane" && groups.some((g) => g.lanes.some((alias) => f.message.startsWith(`Lane ${alias} `)))).length;
  }
  return removals;
}

/**
 * Fixes sound after the forms of other notations (DD-083, DD-084) are written
 * on lines of their own.
 *
 * @returns {{ titles: string[], misread: Record<string, number> }} The kinds of fix offered (digits as N), and how many lines read as something else were found
 */
export function fixNotationsCase(seed) {
  const { source } = richDiagram(seed, { hostile: seed % 2 === 1, phases: seed % 3 === 0 });
  const lanes = parse(source).lanes.map((l) => l.alias);
  const [a, b] = [lanes[0], lanes[seed % lanes.length]];
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  // Wrong forms on lines of their own, written with existing lanes, some of them again
  const wrong = [
    `${a}: (Go ${seed}) --> ${a}: {Ok ${seed}?} --> ${b}: Check${seed}[Check ${seed}]`,
    `${a}: [Start ${seed}] --> ${b}: B${seed}{In stock ${seed}?} --> ${a}: N${seed}((End ${seed}))`,
    `${b}: ([Begin ${seed}]) --> ${a}: E${seed}[(Stock ${seed})]`,
    `${b}: (From ${seed}) --> ${b}: Pick ${seed} <-- ${a}: Pack ${seed}`,
    `${a}: Wait ${seed} -- ${b}: ((Done ${seed}))`,
    `${a}: Send ${seed} ... ${b}: Read ${seed} => ${a}: ((Got ${seed}))`,
    seed % 2 === 0 ? `${a}: {Ok ${seed}?} --> ${b}: Check${seed}[Check ${seed}]` : `${b}: Back ${seed} <== ${a}: Front ${seed} --> ${b}: ((X ${seed}))`,
    // Lines read as something else (DD-084)
    `Q${seed} => ${b}: Order ${seed}`,
    `${a}: (Ship ${seed}) <-- ${b}: Pick ${seed} --> ${a}: ((Done ${seed}))`,
    `${a}: (Take ${seed}) ${["--", "..", "=="][seed % 3]} ${b}: Hand ${seed} ${["-->", "..>", "==>"][seed % 3]} ${b}: ((Kept ${seed}))`,
    `${a}: (Order ${seed}) --> ${b}`,
  ];
  const text = `${source.replace(/\r?\n$/, "")}${eol}${wrong.join(eol)}${eol}`;
  soundFixes(text, `richDiagram(${seed}) with forms of other notations`);
  const misread = {};
  const titles = [];
  for (const f of checkDiagram(text)) {
    if (f.message.startsWith(`Lane Q${seed} ('`) || f.kind === "looks-like-step" || f.message.includes("named like lane")) misread[f.kind] = (misread[f.kind] ?? 0) + 1;
    if (f.kind.startsWith("looks-like")) for (const fix of checkFixes(text, f)) titles.push(fix.title.replace(/\d+/g, "N").split(":")[0]);
  }
  return { titles, misread };
}

/**
 * What the seeds of the cases of fixes show together. A seed alone meets only
 * part of it, so the fast tier and the heavy tier each run their seeds and
 * this checks the counts, scaled to the share of the seeds of the case.
 *
 * @param {number[]} seeds - Seeds of one of the four cases, in a tier
 * @param {"fixHostile" | "fixPhases" | "fixGroups" | "fixNotations"} name
 */
export function fixesShowTogether(name, seeds) {
  const share = seeds.length / SEEDS[name].length;
  if (name === "fixHostile") {
    const fixes = seeds.reduce((n, seed) => n + fixHostileCase(seed), 0);
    assert.ok(fixes > 100 * share, `${fixes} fixes`);
  } else if (name === "fixPhases") {
    const kinds = new Set(seeds.flatMap(fixPhasesCase));
    assert.ok(kinds.has("empty-phase"), [...kinds].join(", "));
  } else if (name === "fixGroups") {
    const removals = seeds.reduce((n, seed) => n + fixGroupsCase(seed), 0);
    assert.ok(removals >= 60 * share, `${removals} lanes removed from groups`);
  } else {
    const titles = new Set();
    const misread = { "looks-like-arrow": 0, "looks-like-step": 0, "looks-like-lane": 0 };
    for (const seed of seeds) {
      const found = fixNotationsCase(seed);
      found.titles.forEach((t) => titles.add(t));
      for (const [kind, n] of Object.entries(found.misread)) misread[kind] = (misread[kind] ?? 0) + n;
    }
    for (const title of ["Write <Ok N?>", "Write Check N", "Write Start N", "Write <In stock N?>", "Write ((End N))", "Write (Begin N)", "Write [(Stock N)]", "Write the arrow from the step it leaves", "Write --- for '--'", "Write ..> for '...'", "Write the label as a step between two arrows"]) {
      assert.ok(titles.has(title), `${title} in ${[...titles].join(", ")}`);
    }
    // Each line read as something else is found every time (DD-084): the lane, two labels, the step named like a lane
    assert.deepStrictEqual(misread, { "looks-like-arrow": seeds.length, "looks-like-step": 2 * seeds.length, "looks-like-lane": seeds.length });
  }
}

/** The points where the lines of two arrows cross in a drawing, found pair by pair */
function crossingPoints({ edges }) {
  const pieces = edges.filter((e) => !e.connector).map((e) => [e.from, ...e.waypoints, e.to]).map((points) => points.slice(1).map((b, i) => [points[i], b]));
  const inside = (v, a, b) => v > Math.min(a, b) + 1 && v < Math.max(a, b) - 1;
  const at = new Set();
  pieces.forEach((one, i) => pieces.forEach((other, k) => {
    if (i === k) return;
    for (const [a, b] of one) {
      for (const [c, d] of other) if (a.y === b.y && c.x === d.x && inside(c.x, a.x, b.x) && inside(a.y, c.y, d.y)) at.add(`${c.x},${a.y}`);
    }
  }));
  return at.size;
}

/**
 * Applies the fix of the check's note `lane-swap` until none is left
 * (DD-132): every text parses to the order told, and its drawing has the
 * crossings told, fewer each time.
 *
 * @returns How many swaps were made
 */
export function keepsSwapPromises(source, name) {
  let crossings = crossingPoints(layout(parse(source)));
  for (let swaps = 0; ; swaps++) {
    const swap = suggestLaneSwap(parse(source));
    const [finding] = checkDiagram(source, { laneSwap: true }).filter((f) => f.kind === "lane-swap");
    assert.strictEqual(finding === undefined, swap === null, name);
    if (!swap) return swaps;
    assert.strictEqual(swap.crossings.before, crossings, name);
    assert.ok(swap.crossings.after < crossings, name);
    const [fix] = checkFixes(source, finding);
    assert.ok(fix, `${name}: a fix`);
    source = applyEdits(source, fix.edits);
    const after = parse(source);
    assert.deepStrictEqual(after.lanes.map((l) => l.alias), swap.order, name);
    crossings = crossingPoints(layout(after));
    assert.strictEqual(crossings, swap.crossings.after, name);
  }
}
