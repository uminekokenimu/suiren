/**
 * Golden tests: the committed example SVGs must match what the current code
 * renders. Regenerate them with `npm run examples` after intended changes.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { parse, render, renderDiff } from "../dist/index.js";

// The large samples are checked by the heavy tier (test/heavy/scale.test.js)
const folders = ["business", "service", "stress", "manufacturing", "horizontal", "screen", "technical", "ai"];
// The least number of samples in each: the tests below are made from the
// files found, and would pass with none
const LEAST = { business: 14, service: 5, stress: 7, manufacturing: 2, horizontal: 2, screen: 1, technical: 6, ai: 3 };

describe("the example folders hold their samples", () => {
  for (const folder of folders) {
    it(`${folder}: at least ${LEAST[folder]}`, () => {
      const found = readdirSync(new URL(`../examples/${folder}/`, import.meta.url)).filter((f) => f.endsWith(".swim")).length;
      assert.ok(found >= LEAST[folder], `${found} found`);
    });
  }
});

describe("example SVGs are up to date", () => {
  for (const folder of folders) {
    const dir = new URL(`../examples/${folder}/`, import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".swim")).sort()) {
      it(`${folder}/${file}`, () => {
        const source = readFileSync(new URL(file, dir), "utf8");
        const expected = readFileSync(new URL(file.replace(".swim", ".svg"), dir), "utf8");
        const actual = render(source, { title: file.replace(".swim", ""), interactive: folder === "service" });
        assert.ok(actual === expected, `${file} is stale: run "npm run examples" and review the diff`);
      });
    }
  }
});

describe("example SVGs of differences are up to date (DD-090)", () => {
  const dir = new URL("../examples/diff/", import.meta.url);
  const pairs = readdirSync(dir).filter((f) => f.endsWith(".new.swim")).sort();
  it("has a pair of versions, each with its drawing", () => assert.ok(pairs.length >= 1));
  for (const file of pairs) {
    it(`diff/${file}`, () => {
      const name = file.replace(".new.swim", "");
      const expected = readFileSync(new URL(`${name}.svg`, dir), "utf8");
      const actual = renderDiff(readFileSync(new URL(`${name}.old.swim`, dir), "utf8"), readFileSync(new URL(file, dir), "utf8"), { title: name });
      assert.ok(actual === expected, `${name}.svg is stale: run "npm run examples" and review the diff`);
    });
  }
});

describe("links between example diagrams", () => {
  for (const folder of folders) {
    const dir = new URL(`../examples/${folder}/`, import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".swim")).sort()) {
      it(`${folder}/${file} links only to existing diagrams`, () => {
        const { nodes } = parse(readFileSync(new URL(file, dir), "utf8"));
        for (const node of nodes.filter((n) => n.link !== undefined)) {
          assert.ok(existsSync(new URL(node.link, dir)), `${node.id} links to missing ${node.link}`);
        }
      });
    }
  }
});

describe("generated samples", () => {
  it("manufacturing/drive-unit.swim matches its generator", async () => {
    const { machineSource } = await import("../examples/manufacturing/machine.mjs");
    const committed = readFileSync(new URL("../examples/manufacturing/drive-unit.swim", import.meta.url), "utf8");
    assert.strictEqual(committed, machineSource(120, "DR"));
  });
});
