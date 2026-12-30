// The way through an AI assistant and back (DD-158): the text that the
// playground's button "Copy for AI" copies, and the diagram inside an answer
// that is pasted into the editor. No DOM here: browser-example.js does the
// copying and the pasting, test/playground-ai.test.js tests these in Node.js.

import { findSwimlaneBlocks } from "../dist/index.js";

/** A text in a code block marked swimlane, its fence longer than every run of backticks in the text */
function swimlaneBlock(text) {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}swimlane\n${text}\n${fence}`;
}

/**
 * The text to paste into a chat with an AI assistant. It ends where the
 * person goes on writing: after "What I want: ".
 *
 * @param {object} parts
 * @param {string} parts.guide - The guide to the language
 * @param {string} [parts.source] - The diagram to change; a blank one counts as none
 * @param {string} [parts.problem] - What suiren says about that diagram (an error); left out without a diagram
 * @returns {string}
 */
export function promptForAi({ guide, source, problem }) {
  const parts = [
    `You write swimlane diagrams in the suiren language. The guide below is all you need.

How to answer:
- Answer with the diagram alone, in one code block marked swimlane. No words before or after it.
- The marks around the code block only wrap your answer; they are not part of the diagram.
- Write the names of lanes and steps in the language I write in.
- If I give you a diagram, change that diagram and answer with all of it.
- What suiren cannot draw, leave out, and say so in a line that begins with # inside the diagram.`,
    `===== The suiren guide =====\n${guide}\n===== End of the guide =====`,
  ];
  if (source?.trim()) {
    parts.push(`My diagram now:\n${swimlaneBlock(source)}`);
    if (problem?.trim()) parts.push(`suiren says about it:\n${problem}`);
  }
  parts.push("What I want: ");
  return parts.join("\n\n");
}

/** The insides of the fenced blocks of a text, whatever their mark; a block without its closing fence is none */
function fencedBlocks(text) {
  const blocks = [];
  let open = null;
  for (const line of text.split(/\r\n|\r|\n/)) {
    const [, indent, fence, rest] = /^([ \t]*)(`{3,}|~{3,}|)(.*)$/.exec(line) ?? [];
    if (open === null) {
      // A line such as ```x``` is code within a line, not a fence
      if (fence && !(fence[0] === "`" && rest.includes("`"))) open = { fence, indent, lines: [] };
    } else if (fence && fence[0] === open.fence[0] && fence.length >= open.fence.length && rest.trim() === "") {
      blocks.push(open.lines.join("\n"));
      open = null;
    } else {
      // A block in a list item is indented as a whole; its own indentation (a line that goes on) stays
      open.lines.push(line.startsWith(open.indent) ? line.slice(open.indent.length) : line.trimStart());
    }
  }
  return blocks;
}

/**
 * The diagram inside a pasted text: the first fenced block marked `swimlane`,
 * else the only fenced block of the text, whatever its mark.
 *
 * @param {string} text - An answer of an assistant, or any other text
 * @returns {string | null} The source of the diagram, or null when the text holds none
 */
export function diagramFromPaste(text) {
  const marked = findSwimlaneBlocks(text).find((block) => !block.problem && block.source.trim() !== "");
  if (marked) return marked.source;
  const blocks = fencedBlocks(text);
  if (blocks.length !== 1 || blocks[0].trim() === "") return null;
  // A whole answer wrapped in one more block: the block marked swimlane is inside it
  return diagramFromPaste(blocks[0]) ?? blocks[0];
}
