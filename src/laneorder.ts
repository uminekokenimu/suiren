/**
 * Lane order suggestion: finds an order of lanes that keeps lanes with many
 * handoffs between them close together (DD-022).
 */

import type { ParseResult } from "./types.js";

/** Lanes up to this count are ordered by trying every permutation. */
const EXHAUSTIVE_LIMIT = 8;

/**
 * Builds the weight matrix: number of edges between each pair of lanes, in
 * either direction (handoffs in business flows go back and forth, so the
 * direction is not a useful signal for ordering).
 */
function laneWeights(parseResult: ParseResult): number[][] {
  const index = new Map(parseResult.lanes.map((l, i) => [l.alias, i]));
  const laneOf = new Map(parseResult.nodes.map((n) => [n.id, index.get(n.lane)!]));
  const n = parseResult.lanes.length;
  const weights = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const edge of parseResult.edges) {
    const a = laneOf.get(edge.from)!;
    const b = laneOf.get(edge.to)!;
    if (a !== b) {
      weights[a][b]++;
      weights[b][a]++;
    }
  }
  return weights;
}

/**
 * Cost of an order: total lane distance travelled by handoffs. Tiny
 * tie-breakers prefer the lane where the process starts on the left, then
 * the order closest to the written one.
 *
 * @param order - Lane indices from left to right
 * @param weights - Edge counts between lanes
 * @param startLane - Lane of the first node, preferred on the left
 * @param groupOf - The group of each lane (DD-076), or -1: an order that takes a group apart is no order at all
 * @param spans - The lanes of each step across lanes (DD-124): an order that takes them apart is no order either
 * @param apart - The steps among them whose lanes are written apart already: taking them further apart costs as an arrow over each lane in between
 */
function orderCost(
  order: readonly number[],
  weights: readonly number[][],
  startLane: number,
  groupOf: readonly number[],
  spans: readonly (readonly number[])[] = [],
  apart: ReadonlySet<readonly number[]> = new Set()
): number {
  const position = new Array<number>(order.length);
  order.forEach((lane, pos) => (position[lane] = pos));
  // The lanes of a step across lanes stand next to each other, unless the
  // diagram has written them apart (DD-124): then each lane in between costs
  let between = 0;
  for (const covered of spans) {
    const at = covered.map((lane) => position[lane]);
    const gaps = Math.max(...at) - Math.min(...at) - (covered.length - 1);
    if (gaps > 0 && !apart.has(covered)) return Infinity;
    between += gaps;
  }
  // The lanes of a group stand next to each other: a group that was left is not entered again
  const left = new Set<number>();
  for (let pos = 1; pos < order.length; pos++) {
    const [before, here] = [groupOf[order[pos - 1]], groupOf[order[pos]]];
    if (before === here) continue;
    if (before >= 0) left.add(before);
    if (left.has(here)) return Infinity;
  }
  let cost = between;
  for (let a = 0; a < order.length; a++) {
    for (let b = a + 1; b < order.length; b++) {
      cost += weights[a][b] * Math.abs(position[a] - position[b]);
    }
    cost += Math.abs(position[a] - a) * 1e-3;
  }
  // The lane where the process starts reads best on the left
  return cost + position[startLane] * 1e-2;
}

/**
 * Visits every permutation of 0..n-1 (Heap's algorithm).
 */
function forEachPermutation(n: number, visit: (order: readonly number[]) => void): void {
  const order = Array.from({ length: n }, (_, i) => i);
  const c = new Array<number>(n).fill(0);
  visit(order);
  let i = 0;
  while (i < n) {
    if (c[i] < i) {
      const j = i % 2 === 0 ? 0 : c[i];
      [order[j], order[i]] = [order[i], order[j]];
      visit(order);
      c[i]++;
      i = 0;
    } else {
      c[i] = 0;
      i++;
    }
  }
}

/**
 * An order with the neighbours at `i` and `i + 1` swapped: the two lanes
 * when they are of one group, or of none; otherwise the whole group of
 * each, so that a group passes its neighbour in one piece (DD-076).
 *
 * @param order - Lane indices from left to right, each group in one piece
 * @param i - Position of the first of the two neighbours
 * @param groupOf - The group of each lane, or -1
 * @returns The new order
 */
function withNeighboursSwapped(order: readonly number[], i: number, groupOf: readonly number[]): number[] {
  const [first, second] = [groupOf[order[i]], groupOf[order[i + 1]]];
  let from = i;
  let to = i + 1;
  if (first !== second) {
    while (first >= 0 && from > 0 && groupOf[order[from - 1]] === first) from--;
    while (second >= 0 && to + 1 < order.length && groupOf[order[to + 1]] === second) to++;
  }
  return [...order.slice(0, from), ...order.slice(i + 1, to + 1), ...order.slice(from, i + 1), ...order.slice(to + 1)];
}

/**
 * Suggests an order of lanes that keeps lanes with many handoffs close
 * together, so arrows between them stay short.
 *
 * Up to eight lanes every order is tried; beyond that, neighbours are
 * swapped while that lowers the cost. Among equally good orders, the
 * one with the starting lane furthest left, then the one closest to the
 * written order, is returned; a diagram that is already well ordered keeps
 * its order. The lanes of a group (DD-076) stay next to each other: a
 * group passes its neighbour in one piece. So do the lanes of a step
 * across lanes (DD-124); beyond eight lanes they keep their places.
 *
 * @param parseResult - Output from the parser
 * @returns Lane aliases from left to right
 */
export function suggestLaneOrder(parseResult: ParseResult): string[] {
  const lanes = parseResult.lanes;
  const n = lanes.length;
  if (n <= 2) return lanes.map((l) => l.alias);
  const weights = laneWeights(parseResult);
  const firstNode = parseResult.nodes[0];
  const startLane = Math.max(0, lanes.findIndex((l) => l.alias === firstNode?.lane));
  const groupOf = lanes.map((l) => (parseResult.groups ?? []).findIndex((g) => g.lanes.includes(l.alias)));
  const index = new Map(lanes.map((l, i) => [l.alias, i]));
  const spans = parseResult.nodes.flatMap((node) => (node.lanes ? [node.lanes.map((alias) => index.get(alias)!)] : []));
  // Lanes written apart may stay apart (DD-124)
  const apart = new Set(spans.filter((covered) => covered[covered.length - 1] - covered[0] !== covered.length - 1));
  const cost = (order: readonly number[]): number => orderCost(order, weights, startLane, groupOf, spans, apart);

  let best = Array.from({ length: n }, (_, i) => i);
  let bestCost = cost(best);

  if (n <= EXHAUSTIVE_LIMIT) {
    forEachPermutation(n, (order) => {
      const c = cost(order);
      if (c < bestCost - 1e-9) {
        bestCost = c;
        best = [...order];
      }
    });
  } else {
    let improved = true;
    while (improved) {
      improved = false;
      for (let i = 0; i + 1 < n; i++) {
        const candidate = withNeighboursSwapped(best, i, groupOf);
        const c = cost(candidate);
        if (c < bestCost - 1e-9) {
          best = candidate;
          bestCost = c;
          improved = true;
        }
      }
    }
  }
  return best.map((i) => lanes[i].alias);
}

/**
 * Returns a copy of a parse result with its lanes in the given order; the
 * lanes of each step across lanes (DD-124) follow that order too.
 *
 * @param parseResult - Output from the parser
 * @param order - Lane aliases from left to right (must contain every lane)
 * @returns Reordered parse result
 */
export function withLaneOrder(parseResult: ParseResult, order: readonly string[]): ParseResult {
  const byAlias = new Map(parseResult.lanes.map((l) => [l.alias, l]));
  const position = new Map(order.map((alias, i) => [alias, i]));
  const nodes = parseResult.nodes.some((n) => n.lanes)
    ? parseResult.nodes.map((n) => (n.lanes ? { ...n, lanes: [...n.lanes].sort((a, b) => position.get(a)! - position.get(b)!) } : n))
    : parseResult.nodes;
  return { ...parseResult, lanes: order.map((alias) => byAlias.get(alias)!), nodes };
}
