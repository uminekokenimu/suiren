/**
 * Lane swap suggestion (DD-132): the one swap of two neighbouring lanes
 * whose drawing has the fewest crossings of arrows, found by trial drawings.
 * It only suggests: the order written in the text carries meaning, and its
 * author decides. Above the layout; nothing of the layout uses it.
 */

import { withLaneOrder } from "./laneorder.js";
import { layout } from "./layout.js";
import type { LayoutOptions } from "./forms.js";
import { coveredLanes } from "./helpers.js";
import { crossingCount } from "./linemarks.js";
import { checkLayoutOptions, stated } from "./options.js";
import type { ParseResult } from "./types.js";

/** A number of the diagram as written, and after a swap. */
interface BeforeAfter {
  readonly before: number;
  readonly after: number;
}

/** A swap of two neighbouring lanes, from {@link suggestLaneSwap}. */
export interface LaneSwap {
  /** Aliases of the two lanes, in the written order */
  readonly lanes: readonly [string, string];
  /** Aliases of all lanes in the order after the swap */
  readonly order: readonly string[];
  /** Points at which the lines of arrows cross in the drawing */
  readonly crossings: BeforeAfter;
  /** Boundaries of lanes between the two ends of every arrow, summed */
  readonly lanesPassed: BeforeAfter;
}

/** Boundaries of lanes between the ends of every arrow, summed; a step across lanes counts from its nearest lane. */
function lanesPassed({ lanes, nodes, edges }: ParseResult): number {
  const position = new Map(lanes.map((lane, i) => [lane.alias, i]));
  const covered = new Map(nodes.map((n) => [n.id, coveredLanes(n).map((alias) => position.get(alias)!)]));
  return edges.reduce((sum, { from, to }) => sum + Math.min(...covered.get(from)!.flatMap((a) => covered.get(to)!.map((b) => Math.abs(a - b)))), 0);
}

/**
 * The diagram with two neighbouring lanes in each other's place, exactly as
 * the parser reads it when their definitions change places.
 *
 * @internal
 * @param parseResult - Output from the parser
 * @param at - Position of the first of the two lanes
 */
export function swappedLanes(parseResult: ParseResult, at: number): ParseResult {
  const order = parseResult.lanes.map((lane) => lane.alias);
  [order[at], order[at + 1]] = [order[at + 1], order[at]];
  const swapped = withLaneOrder(parseResult, order);
  if (!swapped.groups) return swapped;
  return { ...swapped, groups: swapped.groups.map((g) => ({ ...g, lanes: order.filter((alias) => g.lanes.includes(alias)) })) };
}

/** Whether the given lanes stand next to each other in the diagram */
function together({ lanes }: ParseResult, aliases: readonly string[]): boolean {
  const at = lanes.flatMap((lane, i) => (aliases.includes(lane.alias) ? [i] : []));
  return at.length < 2 || at[at.length - 1] - at[0] === at.length - 1;
}

/**
 * Whether a swap keeps together what is together: the lanes of every group
 * (DD-076), and the lanes of every step across lanes that is one box now
 * (DD-124), as `suggestLaneOrder` keeps them.
 */
function keepsTogether(before: ParseResult, after: ParseResult): boolean {
  const groups = (after.groups ?? []).every((group) => together(after, group.lanes));
  return groups && before.nodes.every((node) => !node.lanes || !together(before, node.lanes) || together(after, node.lanes));
}

/**
 * Suggests the one swap of two neighbouring lanes that leaves the fewest
 * crossings of arrows, when that is fewer than now (DD-132). On a tie the
 * swap whose arrows pass fewer lanes is taken, then the earlier pair. The
 * first lane stays first, a group of lanes stays together, and a step across
 * lanes that is one box stays one box. Arrows may get longer: the result
 * tells both numbers, and nothing is applied.
 *
 * It draws the diagram once, and once for every pair that may be swapped:
 * at most one drawing less than there are lanes, and one alone when nothing
 * crosses.
 *
 * @param parseResult - Output from the parser
 * @param layoutOptions - The options the diagram is drawn with, as for `layout`; with `laneOrder: "auto"` there is nothing to suggest
 * @returns The swap, or `null` when none leaves fewer crossings
 * @throws SwimlaneProcessingError for a diagram over the `limits`, which hold for each drawing
 * @throws RangeError for invalid option values
 */
export function suggestLaneSwap(parseResult: ParseResult, layoutOptions: LayoutOptions = {}): LaneSwap | null {
  const options = stated(layoutOptions);
  checkLayoutOptions(options);
  const { lanes } = parseResult;
  if (options.laneOrder === "auto" || lanes.length < 3) return null;
  const crossings = (diagram: ParseResult): number => crossingCount(layout(diagram, options).edges);
  const before = { crossings: crossings(parseResult), passed: lanesPassed(parseResult) };
  let best = { crossings: before.crossings, passed: Infinity, at: -1, order: [] as string[] };
  for (let at = 1; before.crossings > 0 && at + 1 < lanes.length; at++) {
    const diagram = swappedLanes(parseResult, at);
    if (!keepsTogether(parseResult, diagram)) continue;
    const trial = { crossings: crossings(diagram), passed: lanesPassed(diagram), at, order: diagram.lanes.map((lane) => lane.alias) };
    if (trial.crossings < best.crossings || (best.at > 0 && trial.crossings === best.crossings && trial.passed < best.passed)) best = trial;
  }
  if (best.at < 0) return null;
  return {
    lanes: [lanes[best.at].alias, lanes[best.at + 1].alias],
    order: best.order,
    crossings: { before: before.crossings, after: best.crossings },
    lanesPassed: { before: before.passed, after: best.passed },
  };
}
