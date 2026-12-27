/**
 * The measures that the tool chooses its drawings by (DD-137): the plain sums
 * of a drawing, and which of two drawings of one diagram is better in an order
 * of sums. It moves nothing and chooses nothing. The measures that need a look
 * at the lines stand beside the tool, in test/evaluation.js (DD-147).
 */

import type { DrawingSize, Measured, Verdict, Whole } from "./forms.js";

/** What a conflict that the routing reports counts, against the penalties that the labelling reports: 10 for a label without a place, 1 for one on a line (DD-029) */
const CONFLICT_WEIGHT = 100;

/** The sums that need no look at the lines: the size, and what the makers reported. {@link plainSums} gives them */
export const PLAIN_SUMS = ["width", "height", "area", "conflicts", "labelPenalty", "reportedFaults"] as const satisfies readonly (keyof Whole)[];

/**
 * The sums of a drawing that need no look at its lines (`PLAIN_SUMS`): they
 * cost next to nothing, however large the drawing is.
 *
 * @param drawing - A finished diagram, or its size alone
 * @param said - What the makers of the drawing reported of their own work,
 *   which the drawing does not show; passed on among the sums
 * @returns Those of the sums that the drawing and the reports give
 */
export function plainSums(drawing: DrawingSize, said: Pick<Whole, "conflicts" | "labelPenalty"> = {}): Pick<Whole, (typeof PLAIN_SUMS)[number]> {
  const { offsetX = 0, offsetY = 0 } = drawing;
  const width = drawing.width === undefined ? undefined : drawing.width - offsetX;
  const height = drawing.height === undefined ? undefined : drawing.height - offsetY;
  const { conflicts, labelPenalty } = said;
  return {
    ...(width !== undefined && { width }),
    ...(height !== undefined && { height }),
    ...(width !== undefined && height !== undefined && { area: width * height }),
    ...(conflicts !== undefined && { conflicts }),
    ...(labelPenalty !== undefined && { labelPenalty }),
    ...(conflicts !== undefined && labelPenalty !== undefined && { reportedFaults: conflicts * CONFLICT_WEIGHT + labelPenalty }),
  };
}

/**
 * Which of two drawings of one diagram is better (DD-137): the first sum of
 * the order in which they differ decides, and the lower one is better. A sum
 * that one of the two does not have decides nothing.
 *
 * @param a - Measures of the first drawing
 * @param b - Measures of the second drawing
 * @param order - The sums that count, the most important one first
 * @returns Whether the first drawing is better, worse, or the same, and by which sum
 */
export function better(a: Measured, b: Measured, order: readonly (keyof Whole)[]): Verdict {
  for (const criterion of order) {
    const [x, y] = [a.whole[criterion], b.whole[criterion]];
    if (x !== undefined && y !== undefined && x !== y) return { verdict: x < y ? "better" : "worse", in: criterion };
  }
  return { verdict: "same" };
}
