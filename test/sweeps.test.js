/**
 * Properties of the parts added after the first version over a few seeds each (the wide
 * sweeps are in test/heavy/sweeps.test.js), and the faults they found.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkDiagram, checkFixes, parse, renderMarkdown } from "../dist/index.js";
import { checkProblems, cliProblems, diffProblems, markdownBlockProblems, markdownProblems, markdownRegionProblems } from "./sweeps.js";

const seeds = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const sweep = (property, list) => list.flatMap((seed) => property(seed));

describe("properties over random diagrams (fast tier)", () => {
  it("the check: fixes parse, resolve their finding, add no warning; fixing the first finding comes to an end", () => {
    assert.deepStrictEqual(sweep(checkProblems, [1, 2, 4, 5, 7, 8, 10]), []);
  });
  it("the difference: none against itself, mirrored, known operations as themselves", () => {
    assert.deepStrictEqual(sweep(diffProblems, seeds(1, 30)), []);
  });
  it("the difference: the united diagram keeps every invariant", () => {
    assert.deepStrictEqual(sweep((seed) => diffProblems(seed, { drawn: true }), seeds(1, 3)), []);
  });
  it("Markdown: an error in a block in a list item or a quote, at any indentation, has the document's line and column", () => {
    assert.deepStrictEqual(sweep(markdownProblems, seeds(1, 150)), []);
  });
  it("Markdown: the blocks that markdown-it finds in quotes, list items, and their mixes, and the drawings and links written in their containers (DD-107)", () => {
    assert.deepStrictEqual(sweep(markdownBlockProblems, seeds(1, 60)), []);
  });
  it("Markdown: what follows a region outside its block's list item or quote stays as deep in lists and quotes as it was (DD-107)", () => {
    assert.deepStrictEqual(sweep(markdownRegionProblems, seeds(1, 60)), []);
  });
  it("Markdown: of a region taken apart by hand nothing outside it is lost, added, or moved: it is put together or left as it is and told (DD-107)", () => {
    assert.deepStrictEqual(sweep((seed) => markdownRegionProblems(seed, true), seeds(1, 60)), []);
  });
  describe("the command line", () => {
    let dir;
    before(() => (dir = mkdtempSync(join(tmpdir(), "suiren-sweep-"))));
    after(() => rmSync(dir, { recursive: true, force: true }));
    it("JSON that parses, the exit codes of the guide, fixes of Markdown files", () => {
      assert.deepStrictEqual(sweep((seed) => cliProblems(seed, dir), [2, 4, 5, 7, 10]), []);
    });
  });
});

describe("faults the sweeps found", () => {
  it("renders a Markdown document of hundreds of thousands of lines (it overflowed the stack)", () => {
    const filler = "x\n".repeat(200_000);
    const html = renderMarkdown(`${filler}\`\`\`swimlane\nA = a\nA: (S) --> A: ((E))\n\`\`\`\n${filler}`);
    assert.match(html, /<div class="suiren-diagram-block">/);
    assert.strictEqual(html.split("\n").filter((l) => l === "x").length, 400_000);
  });

  it("offers no spelling for names written two ways when one step would leave its phase empty (DD-101; seed 28 of the heavy sweep)", () => {
    const source = "A = a\nphase One\nA: (Start) --> A: Recieve order --> A: ((End))\nphase Two\nA: Receive order --> A: ((End))";
    const finding = checkDiagram(source).find((f) => f.kind === "variant-names");
    assert.ok(finding);
    assert.deepStrictEqual(checkFixes(source, finding), []);
    // Where a phase keeps a step, both spellings are offered
    const kept = `${source}\nA: Receive order --> A: Wait`;
    assert.deepStrictEqual(checkFixes(kept, checkDiagram(kept).find((f) => f.kind === "variant-names")).map((f) => f.title), ["Write 'Recieve order' everywhere (as on line 3)", "Write 'Receive order' everywhere (as on line 5)"]);
  });
});
