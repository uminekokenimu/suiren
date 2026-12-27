/**
 * The sizes of the labels of arrows: how much smaller they are written than
 * names, how large the tag around the text is, and how much straight line a
 * label needs (DD-063, DD-146). Placement makes room by them and labelling places
 * the labels by them (DD-138).
 */

import { evenCeil } from "./helpers.js";
import { getTextEm } from "./utils.js";
import type { TextMeasureOptions } from "./utils.js";

/** Edge labels are drawn this much smaller than node text */
export const LABEL_FONT_SIZE_DELTA = 2;
/** Space left and right of a label's text inside its tag */
const LABEL_PADDING_X = 4;
/** Space above and below a label's text inside its tag */
const LABEL_PADDING_Y = 2;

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
}

/**
 * Height of the tag around a label, which has one line.
 *
 * @param labelFontSize - Font size of the labels
 * @returns Height in px
 */
export function labelHeight(labelFontSize: number): number {
  return labelFontSize + 2 * LABEL_PADDING_Y;
}

/**
 * Size of a label's box in flow space, where the flow runs down: with
 * horizontal lanes the label lies on its side there (DD-043).
 *
 * @param label - Label text
 * @param m - What its size follows from
 * @returns Width (across the flow) and height (along it)
 */
export function labelSize(label: string, m: LabelMeasures): { width: number; height: number } {
  const textWidth = evenCeil(getTextEm(label, m.text) * m.labelFontSize) + LABEL_PADDING_X * 2;
  return m.transposed ? { width: m.labelHeight, height: textWidth } : { width: textWidth, height: m.labelHeight };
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
 * arrowhead. That is more than {@link labelRun}, the least on which a label
 * is put at all: there it may hide the line it stands on.
 *
 * @param extent - The label's size along the line
 * @returns Length in px
 */
export function labelRoom(extent: number): number {
  return extent + 2 * BARE_LINE + HEAD_LENGTH;
}
