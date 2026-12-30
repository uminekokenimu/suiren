/**
 * The playground's way through an AI assistant (DD-158): the guide for a chat
 * is made from docs/llms.txt and current, the copied text holds it unchanged
 * and ends where the person goes on, and the diagram comes back out of a
 * pasted answer. tools/visual-pages.mjs uses the button and the paste in
 * Chromium.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkDiagram, findSwimlaneBlocks, layout, parse, render } from "../dist/index.js";
import { diagramFromPaste, promptForAi } from "../examples/browser-ai.js";
import { GUIDE } from "../examples/browser-guide.js";
import { SAMPLES } from "../examples/browser-samples.js";
import { chatGuide, SECTIONS } from "../tools/ai-guide.mjs";
import { checkLayout } from "./invariants.js";

const tool = fileURLToPath(new URL("../tools/ai-guide.mjs", import.meta.url));
const whole = readFileSync(new URL("../docs/llms.txt", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const headings = (text) => [...text.matchAll(/^## (.+)$/gm)].map((m) => m[1]);

describe("the guide for a chat (DD-158)", () => {
  it("is what the tool makes from docs/llms.txt", () => {
    const r = spawnSync(process.execPath, [tool, "--check"], { encoding: "utf8" });
    assert.strictEqual(r.status, 0, r.stderr);
    assert.strictEqual(spawnSync(process.execPath, [tool, "--chek"], { encoding: "utf8" }).status, 2, "an unknown flag writes nothing");
  });

  it("is the guide from its first line through the examples, without what a chat cannot use", () => {
    assert.deepStrictEqual(headings(GUIDE), ["A complete diagram", "Grammar", "Rules", "Common mistakes", "Examples"]);
    assert.ok(whole.startsWith(`${GUIDE}\n`), "one piece of the guide, unchanged");
    assert.ok(headings(whole).length > SECTIONS.length, "the guide has sections that stay out");
  });

  it("is not made when a section is missing", () => {
    assert.throws(() => chatGuide(whole.replace("\n## Rules\n", "\n## Rule\n")), /has no section "Rules"/);
  });

  it("holds diagrams that are clean and drawn", () => {
    const blocks = findSwimlaneBlocks(GUIDE);
    assert.ok(blocks.length >= 4, `${blocks.length} swimlane blocks`);
    for (const { source } of blocks) {
      assert.deepStrictEqual(checkDiagram(source), [], source);
      assert.deepStrictEqual(checkLayout(layout(parse(source))), [], source);
      assert.match(render(source), /^<svg[\s\S]*<\/svg>\s*$/);
    }
  });
});

describe("the text for an AI assistant (DD-158)", () => {
  const source = "A = One\nA: (Begin) --> A: ((End))\n";

  it("holds the guide unchanged, and ends where the person goes on", () => {
    const text = promptForAi({ guide: GUIDE });
    assert.ok(text.startsWith("You write swimlane diagrams in the suiren language."));
    assert.ok(text.includes(`\n===== The suiren guide =====\n${GUIDE}\n===== End of the guide =====\n`));
    assert.strictEqual(text.split("\n").at(-1), "What I want: ");
    assert.doesNotMatch(text, /My diagram now:|suiren says about it:|undefined|null/);
  });

  it("holds the diagram, and what suiren says about it", () => {
    const text = promptForAi({ guide: "GUIDE", source });
    assert.ok(text.endsWith(`\n\nMy diagram now:\n\`\`\`swimlane\n${source}\n\`\`\`\n\nWhat I want: `), text);
    const told = promptForAi({ guide: "GUIDE", source, problem: "Undefined lane (line 2)" });
    assert.ok(told.endsWith("\n```\n\nsuiren says about it:\nUndefined lane (line 2)\n\nWhat I want: "), told);
  });

  it("leaves out a blank diagram, and a problem without a diagram", () => {
    const alone = promptForAi({ guide: GUIDE });
    assert.strictEqual(promptForAi({ guide: GUIDE, source: " \n" }), alone);
    assert.strictEqual(promptForAi({ guide: GUIDE, source: "", problem: "An error" }), alone);
    assert.strictEqual(promptForAi({ guide: GUIDE, source, problem: "" }), promptForAi({ guide: GUIDE, source }));
  });

  it("gives the diagram back as it was, also one that holds a fence", () => {
    for (const given of [source, ...SAMPLES.map((s) => s.source), "```swimlane\nA = One\n```", "A = One\n# ~~~\n# ````"]) {
      const text = promptForAi({ guide: GUIDE, source: given, problem: "An error" });
      assert.strictEqual(diagramFromPaste(text.split("===== End of the guide =====")[1]), given);
    }
  });
});

describe("the diagram in a pasted answer (DD-158)", () => {
  const diagram = "A = 申請者\nB = 承認者\n\nA: (申請) -->\n  B: <承認する？> --はい--> A: ((完了))";
  const other = "print('x')";
  const cases = [
    ["words around a swimlane block", `Here it is:\n\n\`\`\`swimlane\n${diagram}\n\`\`\`\n\nTell me more.`, diagram],
    ["Japanese words around it", `図を作りました。\n\`\`\`swimlane\n${diagram}\n\`\`\`\n変更があれば教えてください。`, diagram],
    ["a swimlane block with a name", `\`\`\`swimlane order-flow\n${diagram}\n\`\`\``, diagram],
    ["the block alone, with another mark", `\`\`\`text\n${diagram}\n\`\`\``, diagram],
    ["the block alone, without a mark", `Answer:\n\`\`\`\n${diagram}\n\`\`\`\n`, diagram],
    ["two blocks, the second marked swimlane", `\`\`\`python\n${other}\n\`\`\`\n\n\`\`\`swimlane\n${diagram}\n\`\`\``, diagram],
    ["two swimlane blocks: the first", `\`\`\`swimlane\n${diagram}\n\`\`\`\n\n\`\`\`swimlane\nA = One\n\`\`\``, diagram],
    ["two blocks without the mark", `\`\`\`\n${diagram}\n\`\`\`\n\n\`\`\`\n${other}\n\`\`\``, null],
    ["tildes", `~~~swimlane\n${diagram}\n~~~`, diagram],
    ["tildes without a mark, around backticks", `~~~\n${diagram}\n# \`\`\`\n~~~`, `${diagram}\n# \`\`\``],
    ["a block in a list item", `1. The diagram:\n   \`\`\`\n${diagram.replace(/^(?=.)/gm, "   ")}\n   \`\`\``, diagram],
    ["a whole answer in one more block", `\`\`\`\`markdown\nHere:\n\`\`\`swimlane\n${diagram}\n\`\`\`\n\`\`\`\``, diagram],
    ["a swimlane block whose end was not copied", `\`\`\`swimlane\n${diagram}`, diagram],
    ["a last fence whose block was not copied", `${diagram}\n\`\`\`\nTell me more.`, null],
    ["an empty block", "```swimlane\n```", null],
    ["a diagram without a block", diagram, null],
    ["words", "No diagram here, only `code` and ```code```.", null],
    ["nothing", "", null],
  ];
  for (const [name, text, expected] of cases) {
    it(`${name}: ${expected === null ? "none" : "found"}, with every kind of line end`, () => {
      assert.strictEqual(diagramFromPaste(text), expected);
      assert.strictEqual(diagramFromPaste(text.replaceAll("\n", "\r\n")), expected);
      assert.strictEqual(diagramFromPaste(text.replaceAll("\n", "\r")), expected);
    });
  }
});
