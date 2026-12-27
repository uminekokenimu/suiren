/**
 * Labelling (DD-142): the texts of the arrows on their lines, and the lines
 * evened together with their labels. Both take plain data: the request, the
 * lines, and the texts of the arrows; of the placed diagram only three
 * fields, and of the settings how text is measured. So lines written by hand
 * get their labels too.
 */

import type { ParseResult } from "./types.js";
import type { Drawn, Labels, LayoutOptions, Lines, Placed, Request } from "./forms.js";
import { labelHeight } from "./labelsizes.js";
import { isLongLabel, labelsAfterSlide, placeLabels } from "./labels.js";
import type { LabeledArrow, LabelMetrics } from "./labels.js";
import { textMeasure } from "./metrics.js";
import { slide } from "./routeslide.js";

/** What labelling reads of a placed diagram. */
type LabelGround = Pick<Placed, "labelFontSize" | "headerHeight" | "turned" | "oneLineLabels">;

/**
 * Puts the labels of the arrows on their lines.
 *
 * @param request - What the routing was asked: the boxes, and which of them each arrow joins
 * @param lines - What the routing gave for it
 * @param content - The arrows with their texts, in the order of the links
 * @param placed - Size of the labels, the header they keep out of, and whether the lanes are turned
 * @param settings - Layout options, for how text is measured
 * @returns One box per arrow, and what the labelling says of its own work
 */
export function label(request: Request, lines: Lines, content: Pick<ParseResult, "edges">, placed: LabelGround, settings: LayoutOptions): Labels {
  return placeLabels(arrowsOf(request, content), lines.lines, request.boxes, sizesFor(placed, settings));
}

/**
 * What the labels of a round would report if every long label had one line
 * (DD-156), but on the room that placement made for its two. A round with
 * more room is tried and chosen by this, so that two lines buy no room that
 * one line would not be given (DD-066).
 *
 * @param request - As for {@link label}, and so are the next four
 * @param lines - What the routing gave for it
 * @param content - The arrows with their texts
 * @param placed - Size of the labels, the header they keep out of, and whether the lanes are turned
 * @param settings - Layout options, for how text is measured
 * @param labels - What {@link label} gave for the same lines
 * @returns `labels` itself where no label is long, else the labels with one line each: their penalty is what is read
 */
export function labelOnOneLine(request: Request, lines: Lines, content: Pick<ParseResult, "edges">, placed: LabelGround, settings: LayoutOptions, labels: Labels): Labels {
  const [arrows, sizes] = [arrowsOf(request, content), sizesFor(placed, settings)];
  if (!arrows.some((arrow) => arrow.label && isLongLabel(arrow.label, sizes))) return labels;
  return placeLabels(arrows, lines.lines, request.boxes, sizes, true);
}

/**
 * Evens the lines about the boundaries that the request names (DD-136),
 * each with the labels on it.
 *
 * @param request - What the routing was asked: the boxes, the links, and where lines may run
 * @param lines - What the routing gave for it
 * @param labels - What {@link label} gave for them
 * @param content - As for {@link label}, and so are the last two
 * @param placed - Size of the labels, the header they keep out of, and whether the lanes are turned
 * @param settings - Layout options, for how text is measured
 * @returns The lines and the boxes of the labels
 */
export function even(request: Request, lines: Lines, labels: Labels, content: Pick<ParseResult, "edges">, placed: LabelGround, settings: LayoutOptions): Drawn {
  const { boxes, links } = request;
  const [arrows, sizes] = [arrowsOf(request, content), sizesFor(placed, settings)];
  return slide({ lines: lines.lines, boxes: labels.boxes }, links, boxes, request.lines.down, (move) => labelsAfterSlide(arrows, move, boxes, sizes));
}

/** The text of each arrow, with the box that it leaves. */
function arrowsOf({ links }: Request, { edges }: Pick<ParseResult, "edges">): LabeledArrow[] {
  return links.map(({ from }, k) => ({ from, label: edges[k].label }));
}

/** The sizes of the labels, as placement made room for them: with one line each where it made the room so. */
function sizesFor({ labelFontSize, headerHeight, turned, oneLineLabels }: LabelGround, settings: LayoutOptions): LabelMetrics {
  return { labelFontSize, labelHeight: labelHeight(labelFontSize), text: textMeasure(settings), transposed: turned, headerHeight, ...(oneLineLabels && { oneLineLabels }) };
}
