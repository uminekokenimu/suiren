/**
 * Asking: what the routing is asked for a placed diagram (DD-141). The one
 * place that knows both a swimlane and a request, which speaks of boxes,
 * links, and lines only. Nothing of the planning is read: a placed diagram
 * written by hand gets its request too.
 */

import type { ParseResult, PositionedLane } from "./types.js";
import type { Block, Placed, Request, RouteBox, RouteLine, RouteLink } from "./forms.js";
import { TRACK_MARGIN, TRACK_PITCH } from "./spacing.js";
import { loopArrows } from "./loops.js";

/** The outlines of the steps that are no plain boxes to an arrow */
const OUTLINES: { readonly [type: string]: RouteBox["outline"] } = { decision: "diamond", start: "pill", end: "pill" };

/** A free stretch across the flow, or a column: from its left to its right edge */
interface Span {
  readonly left: number;
  readonly right: number;
}

/**
 * Makes the request to the routing.
 *
 * @param placed - Where everything stands
 * @param content - The diagram: its arrows, the lane of each step, and what closes a loop follow from it
 * @returns The request, as plain data, without a limit
 */
export function ask(placed: Placed, content: ParseResult): Request {
  const laneOf = new Map(content.nodes.map((n) => [n.id, n.lane]));
  return {
    boxes: boxesOf(placed, laneOf),
    links: linksOf(content),
    lines: { down: linesDown(placed, laneOf), across: linesAcross(placed) },
    ...(placed.steps.some((s) => s.lanes) ? { bands: placed.lanes.map(({ x, width }) => ({ x, width })) } : {}),
  };
}

/** The steps as boxes. */
function boxesOf({ steps, blocks = [] }: Placed, laneOf: ReadonlyMap<string, string>): RouteBox[] {
  const combs = new Map(blocks.flatMap((block, k) => (block.comb ? block.slots.map((slot) => [slot.step, k] as const) : [])));
  return steps.map(({ id, x, y, width, height, type, lanes, parts, joins }) => ({
    id,
    x,
    y,
    width,
    height,
    ...(OUTLINES[type] ? { outline: OUTLINES[type] } : {}),
    ...(type === "parallel" ? { thin: true as const } : {}),
    ...(lanes ? { across: true as const } : {}),
    ...(parts ? { parts: parts.map((p) => ({ x: p.x, y: p.y, width: p.width, height: p.height })), ties: joins ?? [] } : {}),
    group: laneOf.get(id)!,
    ...(combs.has(id) ? { comb: combs.get(id)! } : {}),
  }));
}

/** The arrows as links. */
function linksOf(content: ParseResult): RouteLink[] {
  const loops = loopArrows(content);
  return content.edges.map(({ from, to, line, heads, label }, i) => ({
    from,
    to,
    ...(line ? { kind: line } : {}),
    ...(heads ? { heads } : {}),
    ...(loops.has(i) ? { back: true as const } : {}),
    ...(label === null ? {} : { labelled: true as const }),
  }));
}

/**
 * The lines down the flow: between the columns of each block, between the
 * blocks that stand side by side, and about every boundary of two lanes.
 * Lanes touch, from 0 on: one ends where the next one begins, and the last
 * one at the width of the ground.
 */
function linesDown({ width, lanes, steps, blocks = [] }: Placed, laneOf: ReadonlyMap<string, string>): RouteLine[] {
  const lines: RouteLine[] = [];
  // A comb measures its gaps from its columns (one width per lane), not from
  // the boxes in them, so that all blocks of a lane put their lines on the
  // same places: far fewer distinct lines in the routing (DD-044)
  for (const spans of [...blocks.map((block) => block.slots), ...placesOf(blocks)]) {
    const sorted = [...new Map(spans.map((c) => [c.left, c])).values()].sort((a, b) => a.left - b.left);
    for (let k = 1; k < sorted.length; k++) {
      if (sorted[k].left > sorted[k - 1].right) appendLines(lines, linesIn(sorted[k - 1].right, sorted[k].left));
    }
  }

  // Fork/join bars reach across the lanes of their branches, and arrows may
  // cross them (DD-036): they do not take the room beside their own lane. A
  // step across lanes is left out too: it blocks the arrows on its row by itself
  const taken = lanes.map((lane) => {
    const members = steps.filter((s) => laneOf.get(s.id) === lane.alias && s.type !== "parallel" && s.lanes === undefined);
    return members.length === 0 ? middleOf(lane) : spanOver(members, (s) => s.x - s.width / 2, (s) => s.x + s.width / 2);
  });
  lanes.forEach((lane, k) => {
    if (k === 0) appendLines(lines, linesIn(lane.x, taken[0].left));
    else appendLines(lines, linesIn(taken[k - 1].right, taken[k].left, lane.x));
    if (k === lanes.length - 1) appendLines(lines, linesIn(taken[k].right, width));
  });
  return lines;
}

/**
 * From the least beginning to the greatest end of some things, at least one.
 * Taken one by one: there can be more steps than a call takes arguments (DD-108).
 */
function spanOver<T>(things: readonly T[], beginOf: (thing: T) => number, endOf: (thing: T) => number): Span {
  return things.reduce<Span>((span, thing) => ({ left: Math.min(span.left, beginOf(thing)), right: Math.max(span.right, endOf(thing)) }), { left: Infinity, right: -Infinity });
}

/** A lane without steps of its own is free up to its middle from both sides. */
function middleOf(lane: PositionedLane): Span {
  const middle = lane.x + lane.width / 2;
  return { left: middle, right: middle };
}

/**
 * The stretches that the blocks side by side take in each lane (DD-038), one
 * for each place: a narrower block may not line up with those above and below.
 */
function placesOf(blocks: readonly Block[]): Span[][] {
  const byLane = new Map<string, Map<number, Span>>();
  for (const { lane, side, slots } of blocks) {
    if (side === undefined) continue;
    const places = byLane.get(lane) ?? new Map<number, Span>();
    byLane.set(lane, places);
    const all = [...slots, ...(places.has(side) ? [places.get(side)!] : [])];
    places.set(side, spanOver(all, (s) => s.left, (s) => s.right));
  }
  return [...byLane.values()].map((places) => [...places.values()]);
}

/** The lines across the flow: above, between, and below the rows, about the line between two phases (DD-075). */
function linesAcross({ headerHeight, rows, steps, phases = [] }: Placed): RouteLine[] {
  const lines: RouteLine[] = [];
  if (rows.length === 0) return lines;
  // How far the steps of each row reach; a row without a step has its middle
  const taken = rows.map(({ y, height, middle }) => {
    const members = steps.filter((s) => s.y >= y && s.y < y + height);
    if (members.length === 0) return { top: middle, bottom: middle };
    const { left: top, right: bottom } = spanOver(members, (s) => s.y - s.height / 2, (s) => s.y + s.height / 2);
    return { top, bottom };
  });
  rows.forEach((row, r) => {
    if (r === 0) return appendLines(lines, linesIn(headerHeight, taken[0].top));
    const between = phases.find(({ start }) => start > rows[r - 1].y && start < row.y)?.start;
    appendLines(lines, linesIn(taken[r - 1].bottom, taken[r].top, between));
  });
  const last = rows[rows.length - 1];
  appendLines(lines, linesIn(taken[taken.length - 1].bottom, last.y + last.height));
  return lines;
}

/**
 * Appends lines one by one: a stretch can hold more of them than a call
 * takes arguments (a tall note in even rows; DD-108), so they are not spread.
 */
function appendLines(lines: RouteLine[], more: readonly RouteLine[]): void {
  for (const line of more) lines.push(line);
}

/**
 * Parallel lines inside a free stretch. About a boundary they stand evenly on
 * both sides, at least one pitch away from it, so that no arrow runs on it;
 * otherwise the first one is in the middle of the stretch.
 *
 * @param lo - Lower end of the free stretch
 * @param hi - Upper end of the free stretch
 * @param about - The boundary in it, if there is one
 * @returns The lines, the best first
 */
function linesIn(lo: number, hi: number, about?: number): RouteLine[] {
  const min = lo + TRACK_MARGIN;
  const max = hi - TRACK_MARGIN;
  if (max < min) return [];
  const at: number[] = [];
  if (about !== undefined && about - TRACK_PITCH >= min && about + TRACK_PITCH <= max) {
    for (let offset = TRACK_PITCH; about - offset >= min || about + offset <= max; offset += TRACK_PITCH) {
      if (about - offset >= min) at.push(about - offset);
      if (about + offset <= max) at.push(about + offset);
    }
    return at.map((p) => ({ at: p, choice: Math.round(Math.abs(p - about) / TRACK_PITCH) - 1, about }));
  }
  const center = (min + max) / 2;
  at.push(center);
  for (let offset = TRACK_PITCH; center + offset <= max; offset += TRACK_PITCH) at.push(center - offset, center + offset);
  return at.map((p) => ({ at: p, choice: Math.round(Math.abs(p - center) / TRACK_PITCH) }));
}
