/**
 * Plain helpers that every part may use (DD-138): the lines of a source
 * text and edits to it, escaping for XML, small sums of whole pixels and
 * lanes, and two rules about texts that come in from outside (which
 * characters show nothing, which link may be written into a drawing). None
 * of them measures a text (that is utils.ts), and they use nothing but forms.
 */

import { checkSource } from "./options.js";
import type { SourceEdit } from "./types.js";

/**
 * Characters that XML 1.0 does not allow at all, not even as character
 * references: the C0 controls other than tab, line feed, and carriage
 * return, and the noncharacters U+FFFE and U+FFFF. A file with one of them
 * is not well-formed, and a browser shows nothing of it (DD-059).
 */
const XML_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
/** Half of a surrogate pair without its other half (matched as a code point) */
const LONE_SURROGATE = /[\uD800-\uDFFF]/gu;

/**
 * Escapes special XML characters for safe inclusion in SVG. Characters that
 * XML does not allow are left out, and half a surrogate pair becomes U+FFFD,
 * so the result is well-formed whatever the text is (DD-059).
 *
 * @param str - String to escape
 * @returns Escaped string safe for XML/SVG
 */
export function escapeXml(str: string): string {
  return str
    .replace(XML_FORBIDDEN, "")
    .replace(LONE_SURROGATE, "\uFFFD")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Makes text safe inside an XML comment: escaped as by {@link escapeXml},
 * and without "--", which a comment must not contain (DD-059). The caller
 * keeps a space between the text and the closing "-->".
 *
 * @param str - Text for a comment
 * @returns Text that keeps the comment well-formed
 */
export function commentText(str: string): string {
  return escapeXml(str).replace(/-(?=-)/g, "- ");
}

/**
 * Rounds a measured width up to an even number of pixels, so that centers
 * and halves stay whole numbers and routes stay exactly orthogonal.
 *
 * @param width - Width in px
 * @returns Rounded width
 */
export function evenCeil(width: number): number {
  return Math.ceil(width / 2 - 1e-9) * 2;
}

/** What ends a line: a line feed, a carriage return with one, or a carriage return alone */
const LINE_END = /\r\n|\r|\n/g;

/**
 * The lines of a source text. A line ends with a line feed, with a
 * carriage return and a line feed, or with a carriage return alone (files
 * of the classic Mac OS, and what some programs put on the clipboard): the
 * line ends that editors and Markdown know (DD-073).
 *
 * @param source - The text
 * @returns Its lines, without their ends
 */
export function sourceLines(source: string): string[] {
  return source.split(LINE_END);
}

/**
 * Applies edits to a source text (DD-070). Line ends stay as they are
 * (see {@link sourceLines}); a column past the end of its line means the
 * end of the line, and an edit that ends at column 1 of the next line
 * takes the line end with it.
 *
 * @param source - The text
 * @param edits - Edits that do not overlap, in any order
 * @returns The changed text
 * @throws RangeError when two edits overlap
 */
export function applyEdits(source: string, edits: readonly SourceEdit[]): string {
  checkSource("source", source);
  // Where each line starts, and where its text ends
  const starts = [0];
  const ends: number[] = [];
  for (const end of source.matchAll(LINE_END)) {
    ends.push(end.index);
    starts.push(end.index + end[0].length);
  }
  ends.push(source.length);
  const offset = (line: number, column: number): number => {
    if (line > starts.length) return source.length;
    const k = Math.max(1, line) - 1;
    return Math.min(starts[k] + Math.max(0, column - 1), ends[k]);
  };
  const spans = edits
    .map((e) => ({ from: offset(e.line, e.column), to: offset(e.endLine, e.endColumn), text: e.text }))
    .sort((a, b) => a.from - b.from || a.to - b.to);
  let text = "";
  let at = 0;
  for (const span of spans) {
    if (span.from < at || span.to < span.from) throw new RangeError("Edits overlap");
    text += source.slice(at, span.from) + span.text;
    at = span.to;
  }
  return text + source.slice(at);
}

/** The lanes a step lies across (DD-124), or its one lane, as written */
export function coveredLanes({ lane, lanes }: { readonly lane: string; readonly lanes?: readonly string[] }): readonly string[] {
  return lanes ?? [lane];
}

/** The lanes of a step as written before its name: all of them, "S+L", for a step across lanes (DD-124) */
export function lanesOf(node: { readonly lane: string; readonly lanes?: readonly string[] }): string {
  return coveredLanes(node).join("+");
}

/**
 * The runs of neighbouring lanes among the lanes of a step across lanes
 * (DD-124): one run when they stand next to each other, else one per solid
 * part, with the lanes in between left out.
 *
 * @param covered - The step's lanes, in the order of the lanes
 * @param order - All lanes, in their order
 * @returns The runs, each in the order of the lanes
 */
export function laneRuns(covered: readonly string[], order: readonly { readonly alias: string }[]): string[][] {
  const at = new Map(order.map((l, i) => [l.alias, i]));
  const runs: string[][] = [];
  covered.forEach((alias, k) => {
    if (k > 0 && at.get(alias) === at.get(covered[k - 1])! + 1) runs[runs.length - 1].push(alias);
    else runs.push([alias]);
  });
  return runs;
}

/**
 * How thick the stretch between the boxes of a step across lanes that are not
 * neighbours is (DD-124), where the router sees the tie as a bar: 8 to 14 px,
 * three tenths of the boxes' shorter side.
 *
 * @param size - The shorter side of a box
 * @returns The thickness in px
 */
export function spanStrip(size: number): number {
  return Math.max(8, Math.min(14, Math.round(size * 0.3)));
}

/**
 * Characters that show nothing where they stand: those that Unicode has a
 * renderer ignore (a zero-width space, the joiners, a soft hyphen, the
 * variation selectors, the Hangul fillers) and the other format characters,
 * but for the few format characters that are drawn (the signs of Arabic,
 * Syriac and Kaithi that stand before a number).
 */
const UNSEEN = /(?![\u0600-\u0605\u06DD\u070F\u0890\u0891\u08E2\u{110BD}\u{110CD}])[\p{Default_Ignorable_Code_Point}\p{Cf}]/gu;

/**
 * A text without the characters that show nothing. What is left of a name
 * says whether a reader sees anything of it.
 *
 * @param text - Any text
 * @returns The text without them
 */
export function withoutUnseen(text: string): string {
  return text.replace(UNSEEN, "");
}

/** A letter or a mark of a script that joins its letters: those of Arabic, Syriac, Mongolian and N'Ko, and of India and Sri Lanka */
const JOINING = String.raw`(?![^\p{L}\p{M}])[\p{scx=Arabic}\p{scx=Syriac}\p{scx=Mongolian}\p{scx=Nko}\p{scx=Devanagari}\p{scx=Bengali}\p{scx=Gurmukhi}\p{scx=Gujarati}\p{scx=Oriya}\p{scx=Tamil}\p{scx=Telugu}\p{scx=Kannada}\p{scx=Malayalam}\p{scx=Sinhala}]`;

/**
 * A character of {@link UNSEEN} where it is part of what is seen, tried at its
 * own place: a selector that picks the form of the character before it, a
 * joiner that makes one emoji of two, and a joiner or non-joiner that shapes
 * the letters around it.
 */
const PART_OF_WHAT_IS_SEEN = new RegExp(
  [
    // After a pictograph, an ideograph or a Mongolian letter, and in a key cap
    String.raw`(?<=\p{Extended_Pictographic}|\p{sc=Han}|(?=\p{L})\p{sc=Mongolian})\p{Variation_Selector}`,
    String.raw`(?<=[0-9#*])\p{Variation_Selector}(?=\u20E3)`,
    // Between two pictographs, the first perhaps with a selector or a skin colour
    String.raw`(?<=\p{Extended_Pictographic}[\p{Variation_Selector}\p{Emoji_Modifier}]?)\u200D(?=\p{Extended_Pictographic})`,
    String.raw`(?<=(?=${JOINING})[\s\S])[\u200C\u200D](?=${JOINING})`,
  ].join("|"),
  "uy"
);

/**
 * A text with every character that shows nothing written as its code point,
 * as in `Review<U+200B>`, so that a message can show what a name holds. A
 * character that is part of what is seen stays: a variation selector behind a
 * character that has such forms, the joiners inside an emoji, and those
 * between the letters of a script that joins them.
 *
 * @param text - Any text
 * @returns The text, the same where it has no other such character
 */
export function unseenAsCodes(text: string): string {
  return text.replace(UNSEEN, (char, at: number) => {
    PART_OF_WHAT_IS_SEEN.lastIndex = at;
    if (PART_OF_WHAT_IS_SEEN.test(text)) return char;
    return `<U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`;
  });
}

/** Link targets that may be written into a drawing: no scheme at all, or http(s) or mailto */
const SAFE_LINK = /^(?:https?:|mailto:|[^:]*$)/i;

/**
 * Whether a link may be written into a drawing: a relative path or a
 * fragment, or an http(s) or mailto address. Any other scheme (such as
 * "javascript:") may not, wherever the link comes from.
 *
 * @param target - The target of a link
 */
export function isSafeLink(target: string): boolean {
  return SAFE_LINK.test(target);
}
