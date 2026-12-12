/**
 * The pairs of versions that the tests of the difference (DD-090) share:
 * a hand-made pair, the sample pairs of examples/diff/, and damaged copies
 * of random diagrams; test/diff.test.js and test/heavy/diff.test.js use them.
 */

import { readdirSync, readFileSync } from "node:fs";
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
