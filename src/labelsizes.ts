/**
 * The sizes of the labels of arrows: how much smaller they are written than
 * names, where a long one breaks into two lines (DD-156), how large the tag
 * around the text is, and how much straight line a label needs (DD-063,
 * DD-146). Placement makes room by them, labelling places the labels by
 * them, and the renderer writes the lines that the tag was made for (DD-138).
 */

import { evenCeil } from "./helpers.js";
import { getTextEm } from "./utils.js";
import type { TextMeasureOptions } from "./utils.js";
import { wrapText } from "./wrap.js";

/** Edge labels are drawn this much smaller than node text */
export const LABEL_FONT_SIZE_DELTA = 2;
/** Space left and right of a label's text inside its tag */
const LABEL_PADDING_X = 4;
/** Space above and below a label's text inside its tag */
const LABEL_PADDING_Y = 2;

/** A label whose text is wider than this many em of its font is written on two lines (DD-156): 120 px at the default size */
const LABEL_BREAK_EM = 10;
/** The widest line for which a text has to break, as a share of its whole width: any break at all, which the wrapping then makes even */
const ANY_BREAK = 0.999;

/** Gap between a label and its own line when beside it, and to the ends of the stretch it sits on */
export const OWN_LINE_GAP = 4;
/** Bare line before a label and after it, where placement makes the room: together 20 px, the least at which the line counts as seen (DD-146) */
const BARE_LINE = 10;
/** Length of an arrowhead, which hides the line under it; the renderer draws the heads of all lines but thick ones this long */
export const HEAD_LENGTH = 10;

/** What the size of a label follows from, beside its text. */
export interface LabelMeasures {
  readonly labelFontSize: number;
  /** Height of the tag, as {@link labelHeight} gives it */
  readonly labelHeight: number;
  /** How text is measured */
  readonly text: TextMeasureOptions;
  /** Horizontal lanes: the layout works in flow space (DD-043) */
  readonly transposed: boolean;
  /** Every label has one line, also a long one (DD-156): where the second lines would cost a drawing a label's place */
  readonly oneLineLabels?: boolean;
}

/**
 * Height of the tag around a label: its lines with the space above, below
 * and between them.
 *
 * @param labelFontSize - Font size of the labels
 * @param lines - How many lines the label has: one, or the two of a long label (DD-156)
 * @returns Height in px
 */
export function labelHeight(labelFontSize: number, lines = 1): number {
  return lines * labelFontSize + (lines + 1) * LABEL_PADDING_Y;
}

/**
 * The two lines of a long label (DD-156), as even as its words allow. It
 * breaks where a name breaks (wrap.ts): Latin text between words, Japanese
 * between phrases and words. A word stays whole, so a label of one word has
 * one line. The place of the break follows from the text alone and not from
 * how text is measured: the renderer, which is told the tag and not the
 * measure, finds the same two lines.
 *
 * @param label - Label text
 * @returns Its two lines, or the label alone where it has no place to break
 */
function twoLines(label: string): readonly string[] {
  const lines = wrapText(label, getTextEm(label) * ANY_BREAK, {}, Infinity);
  return lines.length === 2 ? lines : [label];
}

/**
 * The lines of a label where its line runs as its text does (DD-156): two
 * when the text is wider than about 120 px, else one.
 *
 * @param label - Label text
 * @param m - What its size follows from
 * @returns One line or two
 */
function sizedLines(label: string, m: LabelMeasures): readonly string[] {
  return getTextEm(label, m.text) > LABEL_BREAK_EM ? twoLines(label) : [label];
}

/**
 * The lines of a label as they are written into its tag (DD-156): two in a
 * tag that is as high as two lines, else one. So a label is written as its
 * tag was made, and a drawing from outside with a tag of one line keeps its
 * label on one line.
 *
 * @param label - Label text
 * @param tagHeight - Height of the tag as it is drawn
 * @param labelFontSize - Font size of the labels
 * @returns One line or two
 */
export function labelLines(label: string, tagHeight: number, labelFontSize: number): readonly string[] {
  return tagHeight >= labelHeight(labelFontSize, 2) ? twoLines(label) : [label];
}

/**
 * Distance between the two lines of a label.
 *
 * @param labelFontSize - Font size of the labels
 * @returns Distance in px, from line to line
 */
export function labelLineDistance(labelFontSize: number): number {
  return labelHeight(labelFontSize, 2) - labelHeight(labelFontSize);
}

/**
 * Size of a label's box in flow space, where the flow runs down: with
 * horizontal lanes the label lies on its side there (DD-043). A long label
 * has the size of its two lines on a stretch of its line that runs as its
 * text does, and of one line on a stretch across its text (DD-156): either
 * way it takes the less of its line. Where the measures say so, every label
 * has one line on every stretch.
 *
 * @param label - Label text
 * @param m - What its size follows from
 * @param alongFlow - The stretch of the line that the label stands on or beside runs along the flow; else across it
 * @returns Width (across the flow) and height (along it)
 */
export function labelSize(label: string, m: LabelMeasures, alongFlow: boolean): { width: number; height: number } {
  // The text runs along the flow with horizontal lanes, and across it with vertical ones
  const lines = !m.oneLineLabels && alongFlow === m.transposed ? sizedLines(label, m) : [label];
  const widest = lines.length === 1 ? getTextEm(label, m.text) : Math.max(...lines.map((line) => getTextEm(line, m.text)));
  const textWidth = evenCeil(widest * m.labelFontSize) + LABEL_PADDING_X * 2;
  const tagHeight = lines.length === 1 ? m.labelHeight : labelHeight(m.labelFontSize, lines.length);
  return m.transposed ? { width: tagHeight, height: textWidth } : { width: textWidth, height: tagHeight };
}

/**
 * Length of straight line a label needs to sit on it (DD-063): its own
 * extent along the line and the gaps to both ends.
 *
 * @param extent - The label's size along the line
 * @returns Length in px
 */
export function labelRun(extent: number): number {
  return extent + 2 * OWN_LINE_GAP + 8;
}

/**
 * Straight line that placement leaves for a label between two steps
 * (DD-146): its own extent, bare line before it and after it, and the
 * arrowhead, or both of them: each head hides the line under it. A line
 * without a head gets the room of one, so that a label takes as much on it
 * as on an arrow. That is more than {@link labelRun}, the least on which a
 * label is put at all: there it may hide the line it stands on.
 *
 * @param extent - The label's size along the line
 * @param bothEnds - The arrow has a head at both ends
 * @returns Length in px
 */
export function labelRoom(extent: number, bothEnds = false): number {
  return extent + 2 * BARE_LINE + (bothEnds ? 2 : 1) * HEAD_LENGTH;
}
