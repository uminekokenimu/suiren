/**
 * Groups of lanes (DD-076) in the united diagram of two versions (DD-090), over
 * seeded pairs: lanes removed and added, groups, and steps across lanes.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { layout, parse, unitedDiagram } from "../dist/index.js";
import { rng } from "./generators.js";

/**
 * A pair of versions of one process. The new version has groups over runs of
 * its lanes and some steps across lanes; the old one has the same lanes, but
 * for some added since, and some that were removed after it, at any place.
 */
function pairOf(seed) {
  const r = rng(seed);
  const below = (n) => Math.floor(r() * n);
  const lanes = Array.from({ length: 3 + below(4) }, (_, i) => `L${i}`);

  const groups = [];
  for (let at = 0; at < lanes.length; ) {
    const size = 1 + below(3);
    if (r() < 0.7) groups.push(lanes.slice(at, at + size));
    at += size;
  }

  const old = lanes.filter(() => r() < 0.85);
  for (let k = below(3); k >= 0; k--) old.splice(below(old.length + 1), 0, `X${k}`);

  const source = (aliases, grouped) => {
    const across = () => {
      const covered = aliases.filter(() => r() < 0.45);
      return covered.length > 1 ? covered.join("+") : aliases[below(aliases.length)];
    };
    const steps = aliases.map((alias) => `${alias}: Step of ${alias}`);
    for (let k = below(3); k >= 0; k--) steps.splice(below(steps.length + 1), 0, `${across()}: Joint ${k}`);
    return [...aliases.map((alias) => `${alias} = Lane ${alias}`), ...grouped.map((members, k) => `group ${members.join(", ")} = Group ${k}`), steps.join(" --> ")].join("\n");
  };
  return { old: source(old, []), now: source(lanes, groups) };
}

/** The groups that do not stand together, or whose band does not lie over their lanes and no other */
function apart(old, now) {
  const united = unitedDiagram(old, now);
  const placed = layout(united);
  return (parse(now).groups ?? []).filter((group) => {
    const band = placed.laneGroups.find((g) => g.name === group.name);
    const under = placed.lanes.filter((l) => l.x >= band.start && l.x < band.start + band.size);
    return under.map((l) => l.alias).join() !== group.lanes.join() || under.reduce((sum, l) => sum + l.width, 0) !== band.size;
  });
}

describe("the groups of lanes in a united diagram", () => {
  it("stand together, each band over the lanes of its group and no other", () => {
    let grouped = 0;
    const failed = [];
    for (let seed = 1; seed <= 200; seed++) {
      const { old, now } = pairOf(seed);
      if (!parse(now).groups) continue;
      grouped++;
      if (apart(old, now).length > 0) failed.push(seed);
    }
    assert.ok(grouped >= 150, `${grouped} pairs with groups`);
    assert.deepStrictEqual(failed, [], `${failed.length} of ${grouped} pairs, seeds ${failed.join(", ")}`);
  });
});
