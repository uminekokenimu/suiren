/**
 * Breaks the statements of a diagram's source after their arrows (DD-128),
 * for the tests that hold the broken text to the whole one.
 */

import { arrowsIn } from "../dist/statements.js";

/** A line whose arrows, if any, are text: a lane, or a line that begins with a word of its own */
const NO_FLOW = /^\s*(?:[A-Za-z_][A-Za-z0-9_]*\s*[=＝]|(?:title|phase|group|note|mark|link|legend)\s+(?![\s=＝:：]))/;
const withoutComment = (line) => (/^\s*[#＃]/.test(line) ? "" : line.replace(/\s[#＃](\s.*)?$/, "")).trim();

/**
 * The places where a source may be broken: after every arrow of a flow
 * line that something follows. Members of lists are told apart: they are
 * one line each.
 *
 * @param {string} source - A source with line feeds
 * @returns {{ line: number, end: number, member: boolean }[]} 0-indexed line, and the column (0-indexed) behind the arrow
 */
export function breakPlaces(source) {
  const places = [];
  let inList = false;
  source.split("\n").forEach((text, line) => {
    const written = withoutComment(text);
    const closes = /^[}｝]/.test(written);
    if (closes) inList = false;
    if (inList || !NO_FLOW.test(text)) {
      for (const arrow of arrowsIn(text)) if (withoutComment(` ${text.slice(arrow.end)}`) !== "") places.push({ line, end: arrow.end, member: inList });
    }
    if (/[{｛]$/.test(written)) inList = true;
  });
  return places;
}

/**
 * Breaks a source at some of its places: each becomes the end of its line,
 * and the rest stands on the next, two blanks in.
 *
 * @param {string} source
 * @param {{ line: number, end: number }[]} places - Of {@link breakPlaces}
 * @param {(k: number) => string} [between] - What stands between the two lines (the comment lines), and the indentation
 * @returns {{ source: string, back: (line: number, column: number) => string }} The broken source, and the place in the old
 *   one (`line:column`, 1-indexed) of a place in it
 */
export function breakAt(source, places, between = () => "\n  ") {
  /** For each new line: the old line, how many characters lead it, and where in the old line it begins */
  const from = [];
  const lines = source.split("\n").map((text, line) => {
    let out = "";
    let at = 0;
    let lead = 0;
    const here = places.filter((p) => p.line === line).sort((a, b) => a.end - b.end);
    here.forEach((p, k) => {
      out += text.slice(at, p.end);
      from.push({ line, at, lead });
      const gap = between(k);
      for (let i = 0; i < gap.split("\n").length - 2; i++) from.push({ line, at: 0, lead: 0 });
      out += gap;
      at = p.end + /^\s*/.exec(text.slice(p.end))[0].length;
      lead = gap.length - gap.lastIndexOf("\n") - 1;
    });
    from.push({ line, at, lead });
    return out + text.slice(at);
  });
  const back = (line, column) => {
    const f = from[line - 1];
    return `${f.line + 1}:${column - f.lead + f.at}`;
  };
  return { source: lines.join("\n"), back };
}
