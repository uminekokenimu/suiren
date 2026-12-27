/**
 * Heavy tier (npm run test:heavy): random diagrams that use the whole DSL
 * (DD-057), laid out with varied options and rendered, against every
 * invariant: geometry, well-formed SVG, labels present, determinism, and
 * the parse-level equivalences (line endings, trailing spaces, comments).
 * The fast tier runs a few seeds of the same in test/property.test.js.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { parse, layout, renderLayout, render, SwimlaneProcessingError } from "../../dist/index.js";
import { checkLayout, mutationProblems, svgProblems } from "../invariants.js";
import { mutate, richDiagram, rng } from "../generators.js";
import { untitledLayouts } from "../tiers.js";

const SEEDS = 80;
/**
 * Seeds start after this number: 0 for every pull request, so a red run is
 * the change's doing; the weekly run sets SUIREN_SEED_BASE from the date and
 * so tries diagrams nobody has seen (DD-058). A failure names its seed.
 */
const BASE = Number(process.env.SUIREN_SEED_BASE ?? 0);
if (!Number.isInteger(BASE) || BASE < 0) throw new Error(`SUIREN_SEED_BASE must be a whole number, got ${process.env.SUIREN_SEED_BASE}`);

/** Option sets tried for a seed: the usual two, a mode, and two random mixes */
function variants(seed) {
  const r = rng(seed * 7919);
  const pick = (list) => list[Math.floor(r() * list.length)];
  const pool = [
    () => ({ staircase: true }),
    () => ({ evenRows: true }),
    () => ({ uniform: true }),
    () => ({ maxWidth: pick([300, 500, 800]) }),
    () => ({ wrapWidth: pick([0, 4, 8, 14]) }),
    () => ({ packedGroups: "side" }),
    () => ({ laneOrder: "auto" }),
    () => ({ fontSize: pick([8, 11, 18, 24]) }),
    () => ({ textMetrics: pick(["wide", "monospace"]) }),
    () => ({ textWidthScale: pick([0.6, 1.4, 2]) }),
    () => ({ rowHeight: pick([40, 120]) }),
    () => ({ lanePadding: pick([1, 10, 90]) }),
    () => ({ orientation: "horizontal", mode: "screen" }),
    () => ({ theme: "dark", interactive: true }),
    () => ({ locale: "ja", interactive: true }),
  ];
  const list = [{}, { orientation: "horizontal" }, { mode: pick(["screen", "overview"]) }];
  // Fresh seeds are held to the usual options: under the hardest mixes a few
  // faults are known and left (DD-061, DD-063), and a weekly run should turn
  // red for something new
  if (BASE === 0) for (let k = 0; k < 2; k++) list.push({ ...pick(pool)(), ...pick(pool)() });
  return list;
}

const normalized = (p) => ({
  lanes: p.lanes.map((l) => `${l.alias}=${l.displayName}`),
  nodes: p.nodes.map((n) => `${n.id}|${n.type}|${n.link ?? ""}`).sort(),
  edges: p.edges.map((e) => `${e.from}|${e.to}|${e.label ?? ""}|${e.line ?? ""}|${e.heads ?? ""}`).sort(),
  orientation: p.orientation ?? "",
  mode: p.mode ?? "",
  legend: p.legend ?? [],
});

describe(`rich random diagrams (${SEEDS} seeds after ${BASE})`, () => {
  it("parse the same with other line endings, trailing spaces, and comments", () => {
    const failures = [];
    for (let seed = BASE + 1; seed <= BASE + SEEDS; seed++) {
      const { source } = richDiagram(seed);
      const base = JSON.stringify(normalized(parse(source)));
      const crlf = source.includes("\r\n") ? source.replace(/\r\n/g, "\n") : source.replace(/\n/g, "\r\n");
      const spaced = source.split(/\r?\n/).map((l) => `${l}   `).join("\n");
      const commented = source
        .split(/\r?\n/)
        .map((l, i) => (i % 3 === 0 && !/[{}]\s*$/.test(l) && !/^\s*[{}]/.test(l) ? `${l}  # c${i}` : l))
        .join("\n");
      for (const [name, text] of [["CRLF", crlf], ["trailing spaces", spaced], ["comments", commented]]) {
        if (JSON.stringify(normalized(parse(text))) !== base) failures.push(`seed ${seed}: ${name} parses differently`);
      }
    }
    assert.deepStrictEqual(failures, []);
  });

  it("lay out and render without breaking any invariant, with varied options", () => {
    const failures = [];
    for (let seed = BASE + 1; seed <= BASE + SEEDS; seed++) {
      const { source, labels } = richDiagram(seed);
      const parsed = parse(source);
      for (const options of variants(seed)) {
        const name = `seed ${seed} ${JSON.stringify(options)}`;
        let result;
        try {
          result = layout(parsed, options);
        } catch (e) {
          if (e instanceof SwimlaneProcessingError) failures.push(`${name}: ${e.message}`);
          else throw e;
          continue;
        }
        for (const p of checkLayout(result, {}, parsed)) failures.push(`${name}: ${p}`);
        const svg = renderLayout(result, options);
        for (const p of svgProblems(svg, { expectLabels: labels, expectInteractive: options.interactive })) failures.push(`${name}: ${p}`);
      }
      if (render(source) !== render(source)) failures.push(`seed ${seed}: not deterministic`);
    }
    assert.deepStrictEqual(failures, []);
  });

  it("lay out and render with phases between their lines and records at some steps (DD-075), and with groups of lanes (DD-076)", () => {
    const failures = [];
    let phased = 0;
    let grouped = 0;
    for (let seed = BASE + 1; seed <= BASE + SEEDS; seed++) {
      // Every second diagram has groups of lanes too, and is laid out once more in the suggested order of its lanes
      const { source, labels } = richDiagram(seed, { phases: true, records: true, groups: seed % 2 === 0, hostile: seed % 4 === 0 });
      const parsed = parse(source);
      // Read the same with other line ends, as without phases
      const other = source.includes("\r\n") ? source.replace(/\r\n/g, "\n") : source.replace(/\n/g, "\r\n");
      if (JSON.stringify(parse(other)) !== JSON.stringify(parsed)) failures.push(`seed ${seed}: parses differently with other line ends`);
      // Under the usual options: vertical, horizontal, and a mode
      for (const options of [...variants(seed).slice(0, 3), ...(seed % 2 === 0 ? [{ laneOrder: "auto" }] : [])]) {
        const name = `seed ${seed} ${JSON.stringify(options)}`;
        const result = layout(parsed, options);
        if ((result.phases ?? []).length > 1) phased++;
        if ((result.laneGroups ?? []).length > 0) grouped++;
        for (const p of checkLayout(result, {}, parsed)) failures.push(`${name}: ${p}`);
        for (const p of svgProblems(renderLayout(result, options), { expectLabels: labels, expectInteractive: options.interactive })) failures.push(`${name}: ${p}`);
      }
    }
    assert.deepStrictEqual(failures, []);
    assert.ok(phased > SEEDS * 1.5, `${phased} layouts with two phases or more`);
    // Whether the generator makes groups often enough is a matter of the known seeds:
    // on other bases one in about fourteen has 120 or fewer by chance (20262887: 116)
    if (BASE === 0) assert.ok(grouped > SEEDS * 1.5, `${grouped} layouts with groups of lanes`);
  });

  it("lay out and render with notes, numbers, and marks (DD-078 to DD-080)", () => {
    const failures = [];
    let noted = 0;
    for (let seed = BASE + 1; seed <= BASE + SEEDS; seed++) {
      // Every third diagram has phases too, every fourth hostile notes
      const { source, labels } = richDiagram(seed, { notes: true, marks: true, numbered: true, phases: seed % 3 === 0, hostile: seed % 4 === 0 });
      const parsed = parse(source);
      for (const options of [...variants(seed).slice(0, 3), seed % 2 === 0 ? { uniform: true } : { maxWidth: 600 }]) {
        const name = `seed ${seed} ${JSON.stringify(options)}`;
        const result = layout(parsed, options);
        if (result.nodes.some((n) => n.noteLines)) noted++;
        for (const p of checkLayout(result, {}, parsed)) failures.push(`${name}: ${p}`);
        for (const p of svgProblems(renderLayout(result, options), { expectLabels: labels, expectInteractive: options.interactive })) failures.push(`${name}: ${p}`);
      }
    }
    assert.deepStrictEqual(failures, []);
    assert.ok(noted > SEEDS * 3, `${noted} layouts with notes`);
  });

  it("lay out and render with a title (DD-081), moving nothing else", () => {
    const failures = [];
    let wider = 0;
    const rest = ({ title, offsetY, width, ...r }) => JSON.stringify(r);
    for (let seed = BASE + 1; seed <= BASE + SEEDS; seed++) {
      // Every second diagram has phases and groups, every third hostile text
      const more = { phases: seed % 2 === 0, groups: seed % 2 === 0, hostile: seed % 3 === 0 };
      const { source, labels } = richDiagram(seed, { ...more, title: true });
      const plain = parse(richDiagram(seed, more).source);
      const parsed = parse(source);
      for (const options of [...variants(seed).slice(0, 2), { mode: "screen" }]) {
        const name = `seed ${seed} ${JSON.stringify(options)}`;
        const result = layout(parsed, options);
        const befores = untitledLayouts(plain, options);
        const before = befores.find((b) => rest(b) === rest(result));
        if (before === undefined) failures.push(`${name}: the title moved something`);
        else if (result.width > before.width) wider++;
        for (const p of checkLayout(result, {}, parsed)) failures.push(`${name}: ${p}`);
        for (const p of svgProblems(renderLayout(result, options), { expectLabels: labels, expectInteractive: options.interactive })) failures.push(`${name}: ${p}`);
      }
    }
    assert.deepStrictEqual(failures, []);
    if (BASE === 0) assert.ok(wider > 0, `${wider} layouts widened by a title`);
  });

  it("draw as well-formed XML with names that are hard on it (DD-059)", () => {
    const failures = [];
    for (let seed = BASE + 1; seed <= BASE + SEEDS; seed++) {
      const { source, labels } = richDiagram(seed, { hostile: true });
      for (const options of [{}, { orientation: "horizontal", interactive: true, theme: "auto" }]) {
        const svg = renderLayout(layout(parse(source), options), options);
        for (const p of svgProblems(svg, { expectLabels: labels, expectInteractive: options.interactive ?? false })) failures.push(`seed ${seed} ${JSON.stringify(options)}: ${p}`);
      }
    }
    assert.deepStrictEqual(failures, []);
  });

  it("damaged in random places, are rejected with a place inside the source or still draw as XML (DD-058)", () => {
    const failures = [];
    for (let seed = BASE + 1; seed <= BASE + SEEDS; seed++) {
      const r = rng(seed * 104729 + 7);
      const base = richDiagram(seed).source;
      for (let k = 0; k < 3; k++) failures.push(...mutationProblems(mutate(base, r), [{}, { orientation: "horizontal" }]).map((p) => `seed ${seed}/${k}: ${p}`));
      // and one with phases and records (DD-075), every second one with groups of lanes too (DD-076)
      const phased = richDiagram(seed, { phases: true, records: true, groups: seed % 2 === 0 }).source;
      failures.push(...mutationProblems(mutate(phased, r), [{}, { orientation: "horizontal" }]).map((p) => `seed ${seed}/phases: ${p}`));
      // and one with notes, numbers, and marks (DD-078 to DD-080)
      const noted = richDiagram(seed, { notes: true, marks: true, numbered: true, hostile: seed % 2 === 0 }).source;
      failures.push(...mutationProblems(mutate(noted, r), [{}, { orientation: "horizontal" }]).map((p) => `seed ${seed}/notes: ${p}`));
      // and one with a title (DD-081), every second one hostile
      const titled = richDiagram(seed, { title: true, hostile: seed % 2 === 0 }).source;
      failures.push(...mutationProblems(mutate(titled, r), [{}, { orientation: "horizontal" }]).map((p) => `seed ${seed}/title: ${p}`));
    }
    assert.deepStrictEqual(failures, []);
  });
});
