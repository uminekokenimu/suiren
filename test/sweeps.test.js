/**
 * Properties of the parts added after the first version over a few seeds each (the wide
 * sweeps are in test/heavy/sweeps.test.js), and the faults they found.
 */

import { describe, it, before, after } from "node:test";
import assert from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkDiagram, checkFixes, listScenarios, parse, renderMarkdown, scenarioText } from "../dist/index.js";
import { checkProblems, cliProblems, crossingLoopProblems, diffProblems, markdownBlockProblems, markdownProblems, markdownRegionProblems, policyProblems, richOf, scenarioProblems } from "./sweeps.js";

const seeds = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const sweep = (property, list) => list.flatMap((seed) => property(seed));

describe("properties over random diagrams (fast tier)", () => {
  it("the check: fixes parse, resolve their finding, add no warning; fixing the first finding comes to an end", () => {
    assert.deepStrictEqual(sweep(checkProblems, [1, 2, 4, 5, 7, 8, 10]), []);
  });
  it("the scenarios: walks along arrows, no two alike, the covering set, the limits", () => {
    assert.deepStrictEqual(sweep(scenarioProblems, [1, 2, ...seeds(4, 12)]), []);
  });
  it("the scenarios of loops that cross: no course runs into itself, in the list and in the covering set", () => {
    // Seeds where one did, by an answer or by an arrow of parallel work; the heavy tier runs 900
    assert.deepStrictEqual(sweep(crossingLoopProblems, [73, 80, 95, 110, 114, 142, 203, 289, 330, 351, 380]), []);
  });
  it("the policy: must-pass against a brute-force search, with from, answers, and lanes; no matter the order of the rules", () => {
    assert.deepStrictEqual(sweep(policyProblems, seeds(1, 200)), []);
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
  it("writes the text of a list of a thousand long scenarios (it overflowed the stack)", () => {
    // Ten decisions in a row give 1,024 scenarios; a long line of steps makes each one long
    const lines = ["A = One", "A: (Go) --> A: <Q0?>"];
    for (let i = 0; i < 10; i++) lines.push(`A: <Q${i}?> --yes--> A: Y${i} --> A: <Q${i + 1}?>`, `A: <Q${i}?> --no--> A: N${i} --> A: <Q${i + 1}?>`);
    lines.push(`A: <Q10?> --yes--> A: T0`, `A: <Q10?> --no--> A: T0`, ...seeds(0, 149).map((i) => `A: T${i} --> A: T${i + 1}`), "A: T150 --> A: ((End))");
    const diagram = parse(lines.join("\n"));
    const listing = listScenarios(diagram);
    assert.strictEqual(listing.scenarios.length, 1000);
    const text = scenarioText(diagram, listing);
    // A heading and a blank line before each scenario, a line for each of its steps
    const written = text.split("\n");
    assert.ok(written.length > 2 * 1000 + listing.scenarios.reduce((n, s) => n + s.steps.length, 0), `${written.length} lines`);
    assert.strictEqual(written.filter((l) => /^Scenario \d+: /.test(l)).length, 1000);
    assert.match(text, /^1000 scenarios\nThe first 1000; the limit stopped the list, and there are more\.\n\nScenario 1: /);
  });

  it("renders a Markdown document of hundreds of thousands of lines (it overflowed the stack)", () => {
    const filler = "x\n".repeat(200_000);
    const html = renderMarkdown(`${filler}\`\`\`swimlane\nA = a\nA: (S) --> A: ((E))\n\`\`\`\n${filler}`);
    assert.match(html, /<div class="suiren-diagram-block">/);
    assert.strictEqual(html.split("\n").filter((l) => l === "x").length, 400_000);
  });

  it("lists arrows of one answer in other lines as one answer, not as two scenarios alike", () => {
    const diagram = parse("A = a\nA: (S) --> A: <Q?>\nA: <Q?> --yes--> A: ((E))\nA: <Q?> ..yes..> A: ((E))\nA: <Q?> <==yes==> A: ((E))\nA: <Q?> --no--> A: ((F))");
    const { scenarios, cover } = listScenarios(diagram);
    assert.deepStrictEqual(scenarios.map((s) => s.answers.map((a) => a.label)), [["yes"], ["no"]]);
    assert.strictEqual(cover.length, 2);
    // A rich diagram where it happened
    const random = listScenarios(parse(richOf(165)));
    assert.strictEqual(new Set(random.scenarios.map((s) => JSON.stringify(s))).size, random.scenarios.length);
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
