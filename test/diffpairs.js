/**
 * The pairs of versions that the tests of the difference (DD-090) share:
 * a hand-made pair, the sample pairs of examples/diff/, and damaged copies
 * of random diagrams, and steps renamed in random diagrams, with ids and
 * without (DD-130); test/diff.test.js and test/heavy/diff.test.js use them.
 */

import { readdirSync, readFileSync } from "node:fs";
import { diffDiagrams, locate, parse, renderDiff, writeIds } from "../dist/index.js";
import { rng } from "./generators.js";

export const OLD = `swimlane
title Purchase
R = Requester
M = Manager
P = Purchasing
R: (Need) --> R: Write --> M: <Approve?>
M: <Approve?> --no--> R: ((Closed))
M: <Approve?> --yes--> P: Check budget --> P: Order
P: Order --> R: ((Received))
`;
export const NEW = `swimlane
title Purchase
R = Requester
M = Manager
F = Finance
P = Purchasing
R: (Need) --> R: Write --> M: <Approve?>
M: <Approve?> --no--> R: ((Closed))
M: <Approve?> --yes--> F: <Second?>
F: <Second?> --no--> R: ((Closed))
F: <Second?> --yes--> P: Order
P: Order --> R: ((Received))
note R: Write = Attach a quote
`;

/** The sample pairs of examples/diff/ */
export const samples = () => {
  const dir = new URL("../examples/diff/", import.meta.url);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".new.swim"))
    .map((f) => ({ name: f, old: readFileSync(new URL(f.replace(".new.swim", ".old.swim"), dir), "utf8"), now: readFileSync(new URL(f, dir), "utf8") }));
};

/**
 * A damaged copy of a source: some lines with arrows taken out, and new
 * steps, arrows, and a lane put in.
 */
export function damaged(source, seed) {
  const r = rng(seed * 7 + 3);
  const lines = source.split("\n");
  const aliases = lines.map((l) => /^([A-Za-z_][\w]*) = /.exec(l)?.[1]).filter(Boolean);
  const kept = lines.filter((l) => !(/-->|\.\.>|==>|---/.test(l) && !/[{}]/.test(l) && r() < 0.3));
  const a = aliases[Math.floor(r() * aliases.length)];
  const b = aliases[Math.floor(r() * aliases.length)];
  kept.push(`${a}: Added one --> ${b}: Added two`);
  if (r() < 0.5) kept.push("ZZ = A new lane", `ZZ: Added three ..> ${a}: Added one`);
  return kept.join("\n");
}

/** The text with another name for one step, at every place that names it */
export function renameStep(source, id, name) {
  const lines = source.split("\n");
  for (const m of locate(source).mentions.filter((x) => x.id === id).reverse()) {
    const line = lines[m.line - 1];
    lines[m.line - 1] = line.slice(0, m.nameColumn - 1) + name + line.slice(m.nameEndColumn - 1);
  }
  return lines.join("\n");
}

/**
 * What is wrong with the difference after one step of a text without ids is
 * renamed: with ids, in the short and in the long form, it is one change
 * with the two names; without them one step removed and one added.
 *
 * @returns Problems, none when all is well
 */
export function renameProblems(source, seed) {
  const problems = [];
  const { nodes } = parse(source);
  const step = nodes[Math.floor(rng(seed)() * nodes.length)];
  const name = `Renamed ${seed}`;
  const id = `${step.lane}:${name}`;
  for (const form of ["short", "long"]) {
    const before = writeIds(source, form);
    const after = renameStep(before, step.id, name);
    const d = diffDiagrams(before, after);
    const found = [d.lanes.length, d.steps.map((s) => [s.change, s.id, s.oldName, s.name, s.aspects.join()]), d.arrows.length, d.other.length];
    if (JSON.stringify(found) !== JSON.stringify([0, [["changed", id, step.label, name, "name"]], 0, 0])) problems.push(`${form}: ${JSON.stringify(found)}`);
    const badges = renderDiff(before, after).match(/<g class="suiren-change suiren-change-\w+"/g) ?? [];
    // One on the step, one in the legend
    if (badges.length !== 2 || badges.some((b) => !b.includes("changed"))) problems.push(`${form}: ${badges.length} marks in the drawing`);
  }
  const d = diffDiagrams(source, renameStep(source, step.id, name));
  if (d.steps.map((s) => `${s.change} ${s.id}`).sort().join() !== [`added ${id}`, `removed ${step.id}`].join()) problems.push(`names: ${JSON.stringify(d.steps)}`);
  if (d.arrows.filter((a) => a.change === "added").length !== d.arrows.filter((a) => a.change === "removed").length) problems.push("names: arrows");
  return problems;
}
