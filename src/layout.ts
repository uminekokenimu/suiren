/**
 * The entrance of the layout: checks the options and the limits (DD-108,
 * DD-073), fills in the defaults of the mode (DD-049), puts the lanes in
 * their order (DD-022), and hands over to the integrating part, which draws
 * (integrating.ts, DD-143). The content is taken as it is: what a caller of
 * the package hands in has been checked in index.ts (DD-152).
 */

import type { ParseResult, LayoutResult, Mode } from "./types.js";
import { SwimlaneProcessingError } from "./types.js";
import { integrate } from "./integrating.js";
import type { LayoutLimits, LayoutOptions } from "./forms.js";
import type { LayoutEffort } from "./integrating.js";
import { suggestLaneOrder, withLaneOrder } from "./laneorder.js";
import { checkLayoutOptions, stated } from "./options.js";

export type { LayoutLimits, LayoutOptions } from "./forms.js";
export type { LayoutEffort } from "./integrating.js";

/** Screen mode (DD-049): row height (raised to what routing needs), and width fitted to */
const SCREEN_ROW_HEIGHT = 70;

const SCREEN_WIDTH = 1240;

/** Overview mode (DD-049; never larger than document mode, DD-126): node text wraps at this width */
const OVERVIEW_WRAP_WIDTH = 120;

/**
 * Lays out like {@link layout} and also tells how much routing it took.
 * For tests and tools that watch the cost of a drawing; the numbers are the
 * same on every machine.
 *
 * @param input - Output from parser
 * @param given - Options as for {@link layout}
 * @param labelRetryWork - Work up to which a pass is retried for a label (tests set it; default as {@link layout})
 * @returns The layout and its effort
 */
export function layoutWithEffort(
  input: ParseResult,
  given: LayoutOptions = {},
  labelRetryWork?: number
): { result: LayoutResult; effort: LayoutEffort } {
  // null means "not given", for the options object and each option (DD-108)
  given = stated(given);
  checkLayoutOptions(given);
  const maxWork = checkLimits(input, given.limits);
  const mode = given.mode ?? input.mode ?? given.defaultMode ?? "document";
  const horizontal = (given.orientation ?? input.orientation) === "horizontal";
  // The mode sets defaults; options given explicitly win (DD-049)
  const settings: LayoutOptions = { ...modeDefaults(mode, horizontal), ...given };
  // The order of the lanes depends on the content alone: suggested once, for every pass.
  // The copy is this drawing's own: placement keeps its planning for as long as the copy lives
  const content = given.laneOrder === "auto" ? withLaneOrder(input, suggestLaneOrder(input)) : { ...input };
  // Overview mode is never larger than document mode (DD-126), which sets no defaults: its options are those given
  return integrate({ content, mode, settings, ...(mode === "overview" && { rival: given }), maxWork, labelRetryWork });
}

/**
 * Calculates layout positions for all diagram elements.
 *
 * Nodes are placed in a grid of lanes (columns) and ranks (rows). Edges are
 * routed orthogonally through the free space between lanes and rows. If the
 * router cannot avoid shared segments, the spacing is increased and the
 * layout is recomputed (a few times at most).
 *
 * The mode (DD-049) sets the defaults of the other options; options given
 * explicitly win.
 *
 * @param input - Output from parser
 * @param given - Optional mode, font size, spacing, staircase, lane order, and more
 * @returns Positioned lanes, nodes, edges, and dimensions
 * @throws RangeError for invalid option values
 */
export function layout(input: ParseResult, given: LayoutOptions = {}): LayoutResult {
  return layoutWithEffort(input, given).result;
}

/**
 * Refuses a diagram that is larger than the limits allow (DD-073), and
 * gives the routing work that it may take. The limits are checked already
 * (DD-108).
 *
 * @throws SwimlaneProcessingError (LayoutError) for a diagram over a limit
 */
function checkLimits(input: ParseResult, limits: LayoutLimits | undefined): number {
  if (limits === undefined) return Infinity;
  const sizes = { lanes: input.lanes.length, nodes: input.nodes.length, edges: input.edges.length };
  const words = { lanes: "lanes", nodes: "steps", edges: "arrows" };
  for (const key of ["lanes", "nodes", "edges"] as const) {
    const max = limits[key];
    if (max !== undefined && sizes[key] > max) {
      throw new SwimlaneProcessingError({
        type: "LayoutError",
        message: `The diagram has ${sizes[key]} ${words[key]}; the limit is ${max}`,
        details: { limit: key, value: sizes[key], max },
      });
    }
  }
  return limits.work ?? Infinity;
}

/**
 * Layout options a mode sets (DD-049).
 *
 * @param mode - Where the diagram is read
 * @param horizontal - Lanes are rows (the screen fits its width only for vertical lanes)
 */
function modeDefaults(mode: Mode, horizontal: boolean): LayoutOptions {
  if (mode === "screen") {
    return { staircase: true, evenRows: true, rowHeight: SCREEN_ROW_HEIGHT, ...(horizontal ? {} : { maxWidth: SCREEN_WIDTH }) };
  }
  if (mode === "overview") return { packedGroups: "side", wrapWidth: OVERVIEW_WRAP_WIDTH };
  return {};
}
