/**
 * Fingerprints of drawings (DD-091): the SVG of seeded random diagrams under
 * several option sets, hashed, so that a change meant to make the router
 * faster can show that it draws every one of them byte for byte as before.
 * The fast tier holds a few dozen (`fingerprints.test.js`), the heavy tier
 * some hundreds, the dense ones of DD-091 among them
 * (`heavy/fingerprints.test.js`). After a change that is meant to alter
 * drawings, write them again: `SUIREN_UPDATE_FINGERPRINTS=1 node --test
 * test/fingerprints.test.js test/heavy/fingerprints.test.js`. Where the
 * environment says CI, nothing is written and the run fails.
 */

import assert from "node:assert";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { richDiagram } from "./generators.js";

/** The kinds of rich diagrams beside the plain one */
const KINDS = [{ phases: true, records: true }, { groups: true }, { notes: true, marks: true, numbered: true }, { title: true, hostile: true }];

/**
 * The cases of a tier, each a name, a source, and layout and render options.
 *
 * @param {"fast" | "heavy"} tier
 * @returns {{ name: string, source: () => string, options: object }[]}
 */
export function fingerprintCases(tier) {
  const list = [];
  const add = (name, source, options = {}) => list.push({ name, source, options });
  const sets =
    tier === "fast"
      ? [{}, { orientation: "horizontal" }, { mode: "screen" }]
      : [{}, { orientation: "horizontal" }, { mode: "screen" }, { mode: "overview" }, { packedGroups: "side", evenRows: true }, { maxWidth: 500 }];
  const seeds = tier === "fast" ? 8 : 40;
  for (let seed = 1; seed <= seeds; seed++) {
    for (const options of sets) add(`rich ${seed} ${JSON.stringify(options)}`, () => richDiagram(seed).source, options);
  }
  const kinds = tier === "fast" ? [61, 64] : [61, 120];
  for (let seed = kinds[0]; seed <= kinds[1]; seed++) {
    const kind = KINDS[seed % KINDS.length];
    add(`rich ${seed} ${JSON.stringify(kind)}`, () => richDiagram(seed, kind).source);
  }
  if (tier === "heavy") {
    // The dense diagrams of DD-091: many passes, and a hundred steps in four lanes
    add("rich 1942 screen", () => richDiagram(1942).source, { mode: "screen" });
    add("dense 45 (105 steps, 4 lanes)", () => richDiagram(45, { nodes: 105, lanes: 4 }).source);
    add("dense 11 (60 steps, 3 lanes) screen", () => richDiagram(11, { nodes: 60, lanes: 3 }).source, { mode: "screen" });
  }
  return list;
}

/**
 * The fingerprint of one drawing: the start of the SHA-256 of its SVG.
 *
 * @param {(source: string, options: object) => string} render - parse, layout, and render
 * @param {{ source: () => string, options: object }} c - The case
 * @returns {string}
 */
export function fingerprint(render, c) {
  return createHash("sha256").update(render(c.source(), c.options)).digest("hex").slice(0, 16);
}

/**
 * Compares the fingerprints of a tier with those stored beside the test, or
 * stores them when SUIREN_UPDATE_FINGERPRINTS is set.
 *
 * @param {(source: string, options: object) => string} render
 * @param {"fast" | "heavy"} tier
 * @param {URL} file - The stored fingerprints (JSON: name to hash)
 * @returns {number} How many drawings were compared
 */
export function checkFingerprints(render, tier, file) {
  const found = Object.fromEntries(fingerprintCases(tier).map((c) => [c.name, fingerprint(render, c)]));
  if (process.env.SUIREN_UPDATE_FINGERPRINTS) {
    // A run that rewrites compares nothing, so it would pass whatever is drawn
    assert.ok(!process.env.CI, "fingerprints are not written in CI (CI is set): unset SUIREN_UPDATE_FINGERPRINTS there");
    writeFileSync(file, `${JSON.stringify(found, null, 1)}\n`);
    return 0;
  }
  assert.ok(existsSync(file), `${file.pathname} is missing: run with SUIREN_UPDATE_FINGERPRINTS=1`);
  const stored = JSON.parse(readFileSync(file, "utf8"));
  assert.deepStrictEqual(Object.keys(found), Object.keys(stored), "the cases changed: run with SUIREN_UPDATE_FINGERPRINTS=1");
  const changed = Object.keys(found).filter((name) => found[name] !== stored[name]);
  assert.deepStrictEqual(changed, [], `${changed.length} of ${Object.keys(found).length} drawings changed; when that is meant, run with SUIREN_UPDATE_FINGERPRINTS=1`);
  return Object.keys(found).length;
}
