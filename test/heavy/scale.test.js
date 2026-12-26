/**
 * Scale (DD-033, DD-038, DD-039, DD-042), heavy tier: the production of a
 * machine with 1000 BOM lines, every line its own step,
 * must lay out cleanly, not much wider than tall, and match the committed
 * large sample.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { parse, layout, renderLayout } from "../../dist/index.js";
import { layoutWithEffort } from "../../dist/layout.js";
import { checkLayout } from "../invariants.js";
import { machineSource } from "../../examples/manufacturing/machine.mjs";
import { richDiagram } from "../generators.js";

const large = new URL("../../examples/large/", import.meta.url);

describe("scale", () => {
  it("lays out the 1000-part machine cleanly and matches the committed sample", () => {
    const source = machineSource(1000);
    assert.strictEqual(readFileSync(new URL("machine.swim", large), "utf8"), source, "regenerate examples/large/machine.swim");
    const parsed = parse(source);
    assert.ok(parsed.nodes.filter((n) => /^[A-Z]{2}\d{0,2}-\d{3} /.test(n.label)).length === 1000);
    const started = performance.now();
    const { result, effort } = layoutWithEffort(parsed);
    const elapsed = performance.now() - started;
    // About 3.5 s on a developer machine (DD-091); generous for slow runners
    assert.ok(elapsed < 120000, `layout took ${elapsed.toFixed(0)} ms`);
    // The same on every machine (DD-066): one pass of 5,045,117 steps before DD-095. A wider
    // search for arrows that climb to join others, also among packed parts or
    // where many arrows gather, took 7.2 million (DD-074). Second searches of
    // the stretches that wrong another arrow (DD-095): 5,301,195; with the words
    // of the generic machine 5,316,931
    assert.deepStrictEqual([effort.passes, effort.work < 5_600_000], [1, true], JSON.stringify(effort));
    assert.deepStrictEqual(checkLayout(result), []);
    // Stacked kits of parts in wide rows: about as wide as tall
    const aspect = result.width / result.height;
    assert.ok(aspect > 0.5 && aspect < 2, `${result.width} x ${result.height}`);
    const svg = renderLayout(result, { title: "machine" });
    assert.ok(svg === readFileSync(new URL("machine.svg", large), "utf8"), 'examples/large/machine.svg is stale: run "npm run examples:large"');
  });

  it("routes the overview mode of the machine once (DD-126)", () => {
    const parsed = parse(machineSource(1000));
    const overview = layoutWithEffort(parsed, { mode: "overview" });
    const own = layoutWithEffort(parsed, { packedGroups: "side", wrapWidth: 120 });
    assert.deepStrictEqual([overview.effort, overview.result.width, overview.result.height], [own.effort, own.result.width, own.result.height]);
    assert.ok(overview.result.width * overview.result.height < 120_000_000);
  });

  it("does not route a dense diagram with conflicts twice for them (DD-095)", () => {
    // A hundred steps in four lanes: two passes, each with conflicts of its density;
    // 6,316,891 steps before DD-095, 6,760,411 with its second searches, and 9.6
    // million when each pass was routed again without them
    const { effort } = layoutWithEffort(parse(richDiagram(45, { nodes: 105, lanes: 4 }).source));
    assert.deepStrictEqual([effort.passes, effort.work < 7_000_000], [2, true], JSON.stringify(effort));
  });

  it("packs groups side by side on request (DD-038)", () => {
    const parsed = parse(machineSource(400));
    const side = layout(parsed, { packedGroups: "side" });
    assert.deepStrictEqual(checkLayout(side), []);
  });
});
