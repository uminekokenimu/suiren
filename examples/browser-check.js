// What the playground shows of `suiren check` and `suiren diff` (DD-159): the
// findings of a text and the difference of two, computed by the library and
// worded as the commands print them. No DOM here: browser-example.js shows
// them, test/playground-check.test.js holds them to the commands in Node.js.

import { checkDiagram, diffDiagrams, diffText, parse, renderDiff } from "../dist/index.js";

/**
 * @typedef {object} Finding
 * @property {"warning" | "note"} severity
 * @property {string} message
 * @property {number} [line] - From 1; missing where the finding has no place
 * @property {number} [column] - From 1
 * @property {string} place - The place as the command prints it, "3:1: ", or ""
 * @property {string} text - The line that `suiren check` prints, without the file's name in front
 */

/**
 * The findings of a text, in the order of `suiren check`.
 *
 * @param {string} source
 * @returns {Finding[]}
 * @throws SwimlaneProcessingError for a text that cannot be read
 */
export function findingsOf(source) {
  return checkDiagram(source).map(({ severity, message, line, column }) => {
    const place = line ? `${line}:${column ? `${column}:` : ""} ` : "";
    return { severity, message, line, column, place, text: `${place}${severity}: ${message}` };
  });
}

/**
 * How many findings there are: "nothing found", "1 note", "2 warnings, 1 note".
 *
 * @param {readonly Finding[]} findings
 * @returns {string}
 */
export function countOf(findings) {
  const counts = ["warning", "note"].map((severity) => [findings.filter((f) => f.severity === severity).length, severity]);
  return counts.filter(([n]) => n > 0).map(([n, word]) => `${n} ${word}${n === 1 ? "" : "s"}`).join(", ") || "nothing found";
}

/**
 * Where a line and a column stand in a text, as offsets: `at` the place
 * itself, `start` and `end` its line without the line end. A place outside
 * the text (it was changed since) gives the nearest one inside.
 *
 * @param {string} text - With line feeds, as a text field holds it
 * @param {number} line - From 1
 * @param {number} [column] - From 1
 * @returns {{ start: number, at: number, end: number }}
 */
export function placeInText(text, line, column = 1) {
  const lines = text.split("\n");
  const index = Math.min(line, lines.length) - 1;
  const start = lines.slice(0, index).reduce((sum, l) => sum + l.length + 1, 0);
  const end = start + lines[index].length;
  return { start, at: Math.min(start + column - 1, end), end };
}

/**
 * An error in words, with its place: "Undefined lane alias 'X' (line 2, column 1)".
 *
 * @param {Error & { line?: number, column?: number }} error
 * @returns {string}
 */
export function problemText(error) {
  return error.message + (error.line ? ` (line ${error.line}${error.column ? `, column ${error.column}` : ""})` : "");
}

/**
 * @typedef {object} Problem
 * @property {"before" | "after" | null} box - The text that cannot be read; null when both can, and their difference cannot be drawn
 * @property {string} message
 * @property {number} [line]
 * @property {number} [column]
 * @property {string} text - The message with its place
 */

/** @returns {Problem} */
function problemOf(error, box) {
  return { box, message: error.message, line: error.line, column: error.column, text: problemText(error) };
}

/**
 * The difference of two texts as `suiren diff` gives it: the drawing and the
 * changes in words, or what keeps it from being drawn, for each text that
 * cannot be read.
 *
 * @param {string} before - The older version
 * @param {string} after - The newer version
 * @param {object} [settings]
 * @param {string} [settings.beforeName] - The older version's name in the words
 * @param {string} [settings.afterName] - The newer version's name in the words
 * @param {import("../dist/index.js").DiffRenderOptions} [settings.options] - The options of the drawing
 * @returns {{ svg: string, words: string, problems: [] } | { problems: Problem[] }}
 */
export function differenceOf(before, after, { beforeName = "Before", afterName = "After", options = {} } = {}) {
  try {
    const words = diffText(diffDiagrams(before, after), { oldName: beforeName, newName: afterName });
    return { svg: renderDiff(before, after, options), words, problems: [] };
  } catch (e) {
    const version = e.details?.version;
    if (version !== "old") return { problems: [problemOf(e, version === "new" ? "after" : null)] };
    // The library stops at the older version; the newer one may be broken as well
    const problems = [problemOf(e, "before")];
    try {
      parse(after);
    } catch (other) {
      problems.push(problemOf(other, "after"));
    }
    return { problems };
  }
}
