/**
 * Where things are in a layout pass: the widths and places of the lanes,
 * the room a label needs between two steps (DD-063), the tops of the rows,
 * the bands of the phases (DD-075), the position of each step, the span of
 * fork/join bars, and the tracks between steps and lanes that arrows may
 * run on.
 */

import type { ParseResult, PositionedLane, PositionedLaneGroup, PositionedNode, PositionedPhase, Node, Rect, SpanPart } from "./types.js";
import { evenCeil, getTextEm, laneRuns, spanStrip } from "./utils.js";
import { labelRoom, labelSize } from "./labels.js";
import type { Track } from "./router.js";
import { TRACK_PITCH, TRACK_MARGIN, PHASE_GAP, nodeLines, noteLines, nodeTextWidth, titleLines, nodeSize, phaseTitleExtent, spanWrapWidth } from "./metrics.js";
import type { Metrics } from "./metrics.js";
import { packGeometry, packWidth, recordGap, sideGap, sideWidths, sideTotal } from "./packing.js";
import type { PackGroup, PackSlot } from "./packing.js";

/** Margin around content that extends beyond the lanes */
export const CONTENT_MARGIN = 10;

/** How far the content of a lane reaches to the left and to the right of the lane's line. */
export interface LaneExtent {
  readonly left: number;
  readonly right: number;
}

/**
 * How far the content of each lane reaches on both sides of the lane's
 * line, the line on which its steps stand. A lane of plain steps reaches
 * half its widest step both ways, a packed group half its width; a record
 * beside its step (DD-048) reaches out on its own side only, so the line
 * of such a lane is not in the lane's middle (DD-074).
 *
 * @param nodes - All nodes
 * @param m - Layout metrics
 * @param packs - Packed groups
 * @returns The reach per lane, for the lanes that have steps
 */
export function laneExtents(
  nodes: readonly Node[],
  m: Metrics,
  packs: ReadonlyMap<string, PackSlot> = new Map(),
  order: readonly { readonly alias: string }[] = []
): Map<string, LaneExtent> {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const sides = sideWidths(nodes, packs, m);
  const extents = new Map<string, { left: number; right: number }>();
  for (const node of nodes) {
    const slot = packs.get(node.id);
    let left = nodeSize(node, m).width / 2;
    let right = left;
    if (node.lanes) {
      // A step across lanes reaches half its width left of its first lane's
      // line and half right of its last lane's line; its other lanes give it
      // no room of their own. Each solid part over lanes that are neighbours
      // does so over its own lanes (DD-124)
      for (const run of order.length > 0 ? laneRuns(node.lanes, order) : [node.lanes]) {
        const [first, last] = [run[0], run[run.length - 1]];
        const atFirst = extents.get(first) ?? { left: 0, right: 0 };
        extents.set(first, { left: Math.max(atFirst.left, left), right: atFirst.right });
        const atLast = extents.get(last) ?? { left: 0, right: 0 };
        extents.set(last, { left: atLast.left, right: Math.max(atLast.right, right) });
      }
      continue;
    }
    if (slot?.group.record) {
      // The record's room is counted with its step
      if (slot.column !== 0) continue;
      const reach = left + recordGap(m) + nodeSize(nodeById.get(slot.group.members[1])!, m).width;
      if (slot.beside === -1) left = reach;
      else right = reach;
    } else if (slot) {
      // A packed group needs room for all its columns, and groups side by
      // side (DD-038) need room for all of them
      const side = sides.get(node.lane);
      left = right = (side ? sideTotal(side, m) : packWidth(slot.group, nodeById, m)) / 2;
    }
    const known = extents.get(node.lane) ?? { left: 0, right: 0 };
    extents.set(node.lane, { left: Math.max(known.left, left), right: Math.max(known.right, right) });
  }
  return extents;
}

/**
 * Where the line of a lane is, from the lane's middle: to the left of it
 * when the lane's content reaches further right, and the other way round.
 */
function lineOffset(extent: LaneExtent | undefined): number {
  return extent ? (extent.left - extent.right) / 2 : 0;
}

/**
 * Calculates the width needed for each lane based on header and node widths.
 *
 * @param lanes - Lane definitions
 * @param nodes - All nodes
 * @param m - Layout metrics
 * @returns Map from lane alias to width
 */
export function calculateLaneWidths(
  lanes: ParseResult["lanes"],
  nodes: readonly Node[],
  m: Metrics,
  packs: ReadonlyMap<string, PackSlot> = new Map()
): Map<string, number> {
  const widths = new Map<string, number>();
  const minimum = (m.transposed ? m.nodeHeight : m.minNodeWidth) + m.lanePadding * 2;

  for (const lane of lanes) {
    if (m.transposed) {
      // Horizontal lanes: the title sits in the header column, its lines
      // stacked, so the lane must be as tall as they are
      const lines = titleLines(lane.displayName, m).length;
      widths.set(lane.alias, Math.max(minimum, (lines - 1) * m.lineHeight + m.fontSize + m.nodePadding * 4));
      continue;
    }
    const titleWidth = evenCeil(
      Math.max(
        ...titleLines(lane.displayName, m).map((line) => getTextEm(line, { ...m.text, bold: true }))
      ) * m.fontSize
    );
    const headerWidth = titleWidth + m.nodePadding * 4;
    widths.set(lane.alias, Math.max(minimum, headerWidth));
  }

  for (const [alias, { left, right }] of laneExtents(nodes, m, packs, lanes)) {
    widths.set(alias, Math.max(widths.get(alias) ?? minimum, left + right + m.lanePadding * 2));
  }

  // Room for labels on handoffs to the next lane (DD-063)
  for (const [alias, extra] of m.laneExtra) widths.set(alias, (widths.get(alias) ?? minimum) + extra);

  // The lanes of a group are together as wide as the group's name needs
  // (DD-076): its widest line above vertical lanes, its lines beside
  // horizontal ones. What is missing is shared among them
  for (const group of m.laneGroups) {
    const name = m.transposed
      ? group.lines.length * m.lineHeight
      : evenCeil(Math.max(...group.lines.map((line) => getTextEm(line, { ...m.text, bold: true }))) * m.fontSize);
    const missing = name + m.nodePadding * 4 - group.lanes.reduce((sum, alias) => sum + widths.get(alias)!, 0);
    if (missing > 0) for (const alias of group.lanes) widths.set(alias, widths.get(alias)! + evenCeil(missing / group.lanes.length));
  }

  if (m.uniformSizes) {
    // Uniform mode: every lane as wide as the widest
    const widest = Math.max(...widths.values());
    for (const alias of widths.keys()) widths.set(alias, widest);
  }
  return widths;
}

/**
 * Makes room for the labels of straight arrows between neighbors (DD-063).
 * A step below another in the same lane, or beside it on the same row, with
 * nothing between them, is joined to it by one straight line, and the label
 * has to sit on that line: between the two steps or over them. The gap is made
 * as long as the label needs with some of its line in sight, at once, instead
 * of by retries that widen the whole drawing step by step and give up after six.
 *
 * @param m - Metrics with rowTallest set
 * @param even - Rows keep the same distance (even rows, uniform mode): the row height grows instead of one gap
 * @returns Metrics with the gaps and lane widths the labels need
 */
export function withLabelRoom(
  m: Metrics,
  parseResult: ParseResult,
  ranks: ReadonlyMap<string, number>,
  packs: ReadonlyMap<string, PackSlot>,
  even: boolean
): Metrics {
  const { lanes, nodes, edges } = parseResult;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const laneIndex = new Map(lanes.map((l, i) => [l.alias, i]));
  const widths = calculateLaneWidths(lanes, nodes, m, packs);
  const extents = laneExtents(nodes, m, packs, lanes);
  const rowGapAfter: number[] = [];
  const laneExtra = new Map<string, number>();
  /** Whether a lane has a step in a row strictly between two ranks, or a row one in a lane between two lanes */
  const between = (test: (lane: number, rank: number) => boolean): boolean =>
    nodes.some((n) => test(laneIndex.get(n.lane)!, ranks.get(n.id)!));
  edges.forEach((edge) => {
    if (!edge.label || edge.from === edge.to) return;
    if (packs.has(edge.from) || packs.has(edge.to)) return;
    const a = nodeById.get(edge.from)!;
    const b = nodeById.get(edge.to)!;
    const [ra, rb] = [ranks.get(a.id)!, ranks.get(b.id)!];
    const [la, lb] = [laneIndex.get(a.lane)!, laneIndex.get(b.lane)!];
    const [sa, sb] = [nodeSize(a, m), nodeSize(b, m)];
    const label = labelSize(edge.label, m);
    const [upper, lower] = [Math.min(ra, rb), Math.max(ra, rb)];
    const [left, right] = [Math.min(la, lb), Math.max(la, lb)];
    if (la === lb && ra !== rb && !between((lane, rank) => lane === la && rank > upper && rank < lower)) {
      // Straight down the lane, or straight back up it (a loop to the step before)
      let gap = (rowSize(ra, m) - sa.height) / 2 + (rowSize(rb, m) - sb.height) / 2;
      for (let r = upper + 1; r < lower; r++) gap += rowSize(r, m);
      // The room between two phases is there already
      gap += PHASE_GAP * m.phaseRows.slice(0, -1).filter((rows) => rows.last >= upper && rows.last < lower).length;
      const missing = labelRoom(label.height) - gap;
      if (missing > 0) rowGapAfter[upper] = Math.max(rowGapAfter[upper] ?? 0, Math.ceil(missing));
    } else if (ra === rb && la !== lb && !between((lane, rank) => rank === ra && lane > left && lane < right)) {
      // Straight across to another lane: both lanes widen, so that the
      // steps, which stay on the lines of their lanes, move apart
      const room = (lane: string, width: number, side: 1 | -1): number => widths.get(lane)! / 2 - side * lineOffset(extents.get(lane)) - width / 2;
      let gap = la < lb ? room(a.lane, sa.width, 1) + room(b.lane, sb.width, -1) : room(b.lane, sb.width, 1) + room(a.lane, sa.width, -1);
      for (let k = left + 1; k < right; k++) gap += widths.get(lanes[k].alias)!;
      const missing = Math.ceil(labelRoom(label.width) - gap);
      if (missing > 0) for (const lane of [a.lane, b.lane]) laneExtra.set(lane, Math.max(laneExtra.get(lane) ?? 0, missing));
    }
  });
  const widest = Math.max(0, ...rowGapAfter.filter((g) => g !== undefined));
  if (even) return { ...m, rowHeight: m.rowHeight + widest, laneExtra };
  return { ...m, rowGapAfter, laneExtra };
}

/**
 * Calculates positions for all lanes.
 *
 * @param lanes - Lane definitions
 * @param laneWidths - Calculated lane widths
 * @returns Array of positioned lanes
 */
export function positionLanes(
  lanes: ParseResult["lanes"],
  laneWidths: Map<string, number>,
  m: Metrics
): PositionedLane[] {
  const positioned: PositionedLane[] = [];
  let x = 0;

  for (const lane of lanes) {
    const width = laneWidths.get(lane.alias)!;
    const lines = titleLines(lane.displayName, m);
    const group = m.laneGroups.find((g) => g.lanes.includes(lane.alias));
    positioned.push({
      alias: lane.alias,
      displayName: lane.displayName,
      x,
      width,
      ...(lines.length > 1 ? { titleLines: lines } : {}),
      ...(group ? { group: group.name } : {}),
      ...(lane.change ? { change: lane.change } : {}),
    });
    x += width;
  }

  return positioned;
}

/**
 * The places of the groups of lanes (DD-076): each from the first of its
 * lanes over all of them.
 *
 * @param lanes - Positioned lanes
 * @param m - Layout metrics with the groups
 * @returns The groups, in the order of the lanes
 */
export function positionLaneGroups(lanes: readonly PositionedLane[], m: Metrics): PositionedLaneGroup[] {
  return m.laneGroups
    .map((group) => {
      const members = lanes.filter((l) => group.lanes.includes(l.alias));
      const start = Math.min(...members.map((l) => l.x));
      return {
        name: group.name,
        start,
        size: members.reduce((sum, l) => sum + l.width, 0),
        ...(group.lines.length > 1 ? { titleLines: group.lines } : {}),
      };
    })
    .sort((a, b) => a.start - b.start);
}

/**
 * Returns the y coordinate of the center of a row.
 *
 * @param rank - Row index
 * @param m - Layout metrics
 */
function rowCenter(rank: number, m: Metrics): number {
  return rowTop(rank, m) + rowSize(rank, m) / 2;
}

/**
 * Height of a row: the row height, plus whatever its tallest node needs
 * beyond a one-line decision (wrapped labels, DD-034). Other rows keep
 * their height.
 */
function rowSize(rank: number, m: Metrics): number {
  return m.rowHeight + Math.max(0, (m.rowTallest[rank] ?? 0) - m.nodeHeight - m.diamondExtraHeight);
}

/** Top of a row (the header's bottom for row 0). */
export function rowTop(rank: number, m: Metrics): number {
  return m.rowTops[rank] ?? m.headerHeight + rank * m.rowHeight;
}

/**
 * Computes the top of every row for the current row height.
 *
 * @param m - Layout metrics with rowTallest set
 * @param maxRank - Highest rank
 * @returns Metrics with rowTops set
 */
export function withRowTops(m: Metrics, maxRank: number): Metrics {
  const tops: number[] = [m.headerHeight];
  const lines: (number | undefined)[] = [];
  // The band of the phase that the rows are in, and where it starts
  let band = 0;
  let start = m.headerHeight;
  for (let r = 0; r <= maxRank; r++) {
    let top = tops[r] + rowSize(r, { ...m, rowTops: [] }) + (m.rowGapAfter[r] ?? 0);
    const rows = m.phaseRows[band];
    if (rows && rows.last === r && band < m.phaseRows.length - 1) {
      // The last row of a phase that another one follows (DD-075): the line
      // between the two runs in the middle of the room below the row, and
      // below the phase's title
      const line = Math.max(top + PHASE_GAP / 2, start + phaseTitleExtent(rows.lines, m));
      lines[r] = line;
      top = line + PHASE_GAP / 2;
      start = line;
      band++;
    }
    tops.push(top);
  }
  return { ...m, rowTops: tops, phaseLineAfter: lines };
}

/**
 * The bands of the phases (DD-075): each from the line that ends the one
 * before it (the first from the header) to its own, the last to the bottom
 * of the drawing.
 *
 * @param m - Layout metrics with rowTops set
 * @param bottom - Bottom edge of the drawing along the flow
 * @returns The phases that have a name, with their places
 */
export function positionPhases(m: Metrics, bottom: number): PositionedPhase[] {
  let start = m.headerHeight;
  return m.phaseRows.flatMap((rows) => {
    const end = m.phaseLineAfter[rows.last] ?? bottom;
    const band = { start, size: end - start };
    start = end;
    return rows.name === null ? [] : [{ name: rows.name, ...band, ...(rows.lines.length > 1 ? { titleLines: rows.lines } : {}) }];
  });
}

/**
 * How far down the last phase's title reaches (DD-075): the drawing ends
 * no higher.
 *
 * @param m - Layout metrics with rowTops set
 * @returns The place along the flow, or 0 without phases
 */
export function phasesBottom(m: Metrics): number {
  const rows = m.phaseRows.at(-1);
  if (!rows) return 0;
  const before = m.phaseRows.at(-2);
  return (before ? m.phaseLineAfter[before.last]! : m.headerHeight) + phaseTitleExtent(rows.lines, m);
}

/**
 * The solid parts of a step across lanes that are not neighbours and what
 * joins them (DD-124), on the step's row: a box over each run of neighbouring
 * lanes, from half a step before its first lane's line to half a step beyond
 * its last one's, joined by a stretch at the middle of the row, where the tie
 * is drawn. Across vertical lanes the name wraps in each part at that part's
 * width.
 *
 * @param node - The step
 * @param runs - The lanes of each run, positioned
 * @param line - The line of a lane
 * @param step - The width of a step, which a box adds beside its lines
 * @param y - The row's center
 * @param height - The step's height (the tallest part's)
 * @param m - Layout metrics
 * @returns The parts and the joins, in the order of the lanes
 */
function spanParts(
  node: Node,
  runs: readonly (readonly PositionedLane[])[],
  line: (alias: string) => number,
  step: number,
  y: number,
  height: number,
  m: Metrics
): { parts: SpanPart[]; joins: Rect[] } {
  const top = y - height / 2;
  const parts = runs.map((run) => {
    const [a, b] = [run[0], run[run.length - 1]];
    const left = line(a.alias) - step / 2;
    const right = line(b.alias) + step / 2;
    const width = right - left;
    const wrapped = m.spanWrapEm?.has(node.id) ? nodeLines(node, { ...m, spanWrapEm: new Map([[node.id, spanWrapWidth(node, width, m)]]) }) : [];
    return { x: left, y: top, width, height, ...(wrapped.length > 0 ? { lines: wrapped } : {}) };
  });
  const t = spanStrip(Math.min(step, height));
  const joins = parts.slice(1).map((p, k) => ({ x: parts[k].x + parts[k].width, y: y - t / 2, width: p.x - parts[k].x - parts[k].width, height: t }));
  return { parts, joins };
}

/**
 * Calculates positions for all nodes.
 * Since lane-aware rank assignment guarantees no lane+rank collisions (DD-009),
 * each node occupies a unique cell.
 *
 * @param nodes - All nodes
 * @param ranks - Node ranks
 * @param positionedLanes - Positioned lanes
 * @param m - Layout metrics
 * @param gap - The look of a step across lanes that are not neighbours (DD-124)
 * @returns Array of positioned nodes
 */
export function positionNodes(
  nodes: readonly Node[],
  ranks: ReadonlyMap<string, number>,
  positionedLanes: PositionedLane[],
  m: Metrics,
  packs: ReadonlyMap<string, PackSlot> = new Map()
): PositionedNode[] {
  const laneMap = new Map(positionedLanes.map((l) => [l.alias, l]));
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const sides = sideWidths(nodes, packs, m);
  const extents = laneExtents(nodes, m, packs, positionedLanes);
  /** Center of a side-by-side position relative to the lane's center */
  const sideCenter = (lane: string, side: number): number => {
    const widths = sides.get(lane)!;
    const before = widths.slice(0, side).reduce((sum, w) => sum + w + sideGap(m), 0);
    return -sideTotal(widths, m) / 2 + before + widths[side] / 2;
  };

  /** The line of a lane, on which its steps stand */
  const lineOf = (alias: string): number => {
    const lane = laneMap.get(alias)!;
    return lane.x + lane.width / 2 + lineOffset(extents.get(alias));
  };
  return nodes.map((node) => {
    const lane = laneMap.get(node.lane)!;
    const rank = ranks.get(node.id) ?? 0;
    const size = nodeSize(node, m);
    const { height } = size;
    let { width } = size;
    let x = lane.x + lane.width / 2 + lineOffset(extents.get(node.lane));
    let parts: SpanPart[] | undefined;
    let joins: Rect[] | undefined;
    const lines = nodeLines(node, m);
    const notes = noteLines(node, m);
    const number = m.numbers.get(node.id);
    const slot = packs.get(node.id);
    let offset = 0;
    if (slot?.group.record) {
      // A record stands beside its step, which stays on the lane's line (DD-074)
      const step = nodeSize(nodeById.get(slot.group.members[0])!, m).width;
      if (slot.column !== 0) offset = (slot.beside ?? 1) * (step / 2 + recordGap(m) + width / 2);
    } else if (slot) {
      // Packed siblings sit in columns centered on the lane's line
      offset =
        (slot.column - (slot.group.columns - 1) / 2) * packGeometry(slot.group, nodeById, m).pitch +
        (slot.side === undefined ? 0 : sideCenter(node.lane, slot.side));
    }
    if (node.lanes) {
      // A step across lanes runs from half a step left of its first lane's
      // line to half a step right of its last lane's line
      const [first, last] = [lineOf(node.lanes[0]), lineOf(node.lanes[node.lanes.length - 1])];
      const runs = laneRuns(node.lanes, positionedLanes);
      if (runs.length > 1) ({ parts, joins } = spanParts(node, runs.map((run) => run.map((a) => laneMap.get(a)!)), lineOf, width, rowCenter(rank, m), height, m));
      x = (first + last) / 2;
      width = last - first + width;
    }
    return {
      id: node.id,
      x: x + offset,
      y: rowCenter(rank, m),
      width,
      height,
      type: node.type,
      label: node.label,
      ...(node.lanes === undefined ? {} : { lanes: node.lanes }),
      ...(parts === undefined ? {} : { parts, joins }),
      ...(node.link === undefined ? {} : { link: node.link }),
      ...(lines.length > 1 ? { lines } : {}),
      ...(node.phase === undefined ? {} : { phase: node.phase }),
      ...(notes.length === 0 ? {} : { notes: node.notes, noteLines: notes, textWidth: evenCeil(nodeTextWidth(node, m)) }),
      ...(number === undefined ? {} : { number }),
      ...(node.marked ? { marked: true as const } : {}),
      ...(node.change ? { change: node.change } : {}),
    };
  });
}

/**
 * Stretches fork/join bars across the lanes of their branches (a fork's
 * outgoing edges, a join's incoming edges), so that each branch can drop
 * straight down from (or into) the bar. A bar never extends
 * into a lane whose cell on the bar's row is taken by another node.
 *
 * @param nodes - Positioned nodes
 * @param edges - Parsed edges
 * @param ranks - Node ranks
 * @param lanes - Positioned lanes
 * @param laneOf - Map from node ID to lane alias
 * @returns Nodes with bars widened
 */
export function stretchBars(
  nodes: PositionedNode[],
  edges: ParseResult["edges"],
  ranks: ReadonlyMap<string, number>,
  lanes: readonly PositionedLane[],
  laneOf: Map<string, string>,
  packed: ReadonlySet<string> = new Set()
): PositionedNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const laneIndex = new Map(lanes.map((l, i) => [l.alias, i]));
  const occupied = new Set(nodes.map((n) => `${laneOf.get(n.id)}:${ranks.get(n.id)}`));
  const BAR_MARGIN = 24;

  return nodes.map((node) => {
    if (node.type !== "parallel") return node;
    // A fork spans its outgoing branches, a join its incoming ones; the
    // single edge on the other side can reach the bar anywhere
    const outgoing = edges.filter((e) => e.from === node.id && e.to !== node.id).map((e) => e.to);
    const incoming = edges.filter((e) => e.to === node.id && e.from !== node.id).map((e) => e.from);
    const ids =
      outgoing.length >= 2 && incoming.length < 2
        ? outgoing
        : incoming.length >= 2 && outgoing.length < 2
          ? incoming
          : [...outgoing, ...incoming];
    // Packed siblings reach the bar through their combs (DD-033)
    const neighbors = ids.filter((id) => !packed.has(id)).map((id) => byId.get(id)!);
    if (neighbors.length === 0) return node;

    const own = laneIndex.get(laneOf.get(node.id)!)!;
    const rank = ranks.get(node.id);
    const wanted = neighbors.map((n) => laneIndex.get(laneOf.get(n.id)!)!);
    // Grow lane by lane from the bar's own lane while the cells are free
    let first = own;
    while (first > Math.min(...wanted) && !occupied.has(`${lanes[first - 1].alias}:${rank}`)) first--;
    let last = own;
    while (last < Math.max(...wanted) && !occupied.has(`${lanes[last + 1].alias}:${rank}`)) last++;
    // The cells this bar covers are taken: another bar in the same row stops at them
    for (let i = first; i <= last; i++) occupied.add(`${lanes[i].alias}:${rank}`);

    const covered = neighbors.filter((n) => {
      const i = laneIndex.get(laneOf.get(n.id)!)!;
      return i >= first && i <= last;
    });
    const xs = [node.x, ...covered.map((n) => n.x)];
    const left = Math.min(node.x - node.width / 2, Math.min(...xs) - BAR_MARGIN);
    const right = Math.max(node.x + node.width / 2, Math.max(...xs) + BAR_MARGIN);
    return { ...node, x: (left + right) / 2, width: right - left };
  });
}

/**
 * Appends tracks one by one: a corridor can hold more of them than a call
 * takes arguments (a tall note in even rows; DD-108), so they are not spread.
 */
function appendTracks(tracks: Track[], more: readonly Track[]): void {
  for (const t of more) tracks.push(t);
}

/**
 * Places parallel tracks inside a free interval.
 * When `around` is given, tracks are placed symmetrically around it, at least
 * one pitch away (used to keep edges off lane separator lines); otherwise the
 * first track sits at the middle of the interval.
 *
 * @param lo - Lower end of the free interval
 * @param hi - Upper end of the free interval
 * @param around - Optional coordinate the tracks must straddle
 * @returns Tracks ordered from most to least preferred
 */
function placeTracks(lo: number, hi: number, around?: number): Track[] {
  const min = lo + TRACK_MARGIN;
  const max = hi - TRACK_MARGIN;
  const tracks: number[] = [];
  if (max < min) return [];
  if (around !== undefined && around - TRACK_PITCH >= min && around + TRACK_PITCH <= max) {
    for (let offset = TRACK_PITCH; ; offset += TRACK_PITCH) {
      const left = around - offset;
      const right = around + offset;
      const leftOk = left >= min;
      const rightOk = right <= max;
      if (!leftOk && !rightOk) break;
      if (leftOk) tracks.push(left);
      if (rightOk) tracks.push(right);
    }
    return tracks.map((position) => ({
      position,
      preference: Math.round(Math.abs(position - around) / TRACK_PITCH) - 1,
      boundary: around,
    }));
  }
  const center = (min + max) / 2;
  tracks.push(center);
  for (let offset = TRACK_PITCH; center + offset <= max; offset += TRACK_PITCH) {
    tracks.push(center - offset, center + offset);
  }
  return tracks.map((position) => ({
    position,
    preference: Math.round(Math.abs(position - center) / TRACK_PITCH),
  }));
}

/**
 * Computes the vertical routing tracks in the gutters at every lane boundary.
 *
 * @param lanes - Positioned lanes
 * @param nodes - Positioned nodes
 * @param laneOf - Map from node ID to lane alias
 * @returns Vertical tracks
 */
export function gutterTracks(
  lanes: readonly PositionedLane[],
  nodes: readonly PositionedNode[],
  laneOf: Map<string, string>,
  packed: ReadonlyMap<string, PackSlot> = new Map()
): Track[] {
  const tracks: Track[] = [];
  // Fork/join bars reach across the lanes of their branches, and arrows may
  // cross them (DD-036): they do not take the gutters next to their own lane
  const extent = (lane: PositionedLane, side: "left" | "right"): number => {
    // A step across lanes is left out too: it blocks the arrows on its row by itself
    const members = nodes.filter((n) => laneOf.get(n.id) === lane.alias && n.type !== "parallel" && n.lanes === undefined);
    if (members.length === 0) return lane.x + lane.width / 2;
    return side === "right"
      ? Math.max(...members.map((n) => n.x + n.width / 2))
      : Math.min(...members.map((n) => n.x - n.width / 2));
  };

  // Between the columns of each packed group. Comb groups (DD-040) measure
  // the gaps from their column slots (one width per lane), not from their
  // members' boxes, so that all groups of a lane put their tracks on the
  // same lines: far fewer distinct lines in the routing grid (DD-044)
  const columns = new Map<PackGroup, { left: number; right: number }[]>();
  // and between the positions of groups side by side (DD-038), whose
  // narrower groups may not line up with the ones above and below
  const positions = new Map<string, { left: number; right: number }[]>();
  for (const n of nodes) {
    const slot = packed.get(n.id);
    if (!slot) continue;
    const half = (slot.group.columnWidth || n.width) / 2;
    const span = { left: n.x - half, right: n.x + half };
    if (!columns.has(slot.group)) columns.set(slot.group, []);
    columns.get(slot.group)!.push(span);
    if (slot.side === undefined) continue;
    const lane = laneOf.get(n.id)!;
    if (!positions.has(lane)) positions.set(lane, []);
    const list = positions.get(lane)!;
    const known = list[slot.side];
    list[slot.side] = known
      ? { left: Math.min(known.left, span.left), right: Math.max(known.right, span.right) }
      : span;
  }
  for (const spans of [...columns.values(), ...positions.values()]) {
    const sorted = [...new Map(spans.filter(Boolean).map((c) => [c.left, c])).values()].sort((a, b) => a.left - b.left);
    for (let k = 1; k < sorted.length; k++) {
      if (sorted[k].left > sorted[k - 1].right) appendTracks(tracks, placeTracks(sorted[k - 1].right, sorted[k].left));
    }
  }

  for (let b = 0; b <= lanes.length; b++) {
    const leftLane = lanes[b - 1];
    const rightLane = lanes[b];
    if (!leftLane && !rightLane) continue;
    const boundary = rightLane ? rightLane.x : leftLane.x + leftLane.width;
    const lo = leftLane ? extent(leftLane, "right") : boundary;
    const hi = rightLane ? extent(rightLane, "left") : boundary;
    const interior = leftLane !== undefined && rightLane !== undefined;
    appendTracks(tracks, placeTracks(lo, hi, interior ? boundary : undefined));
  }
  return tracks;
}

/**
 * Computes the horizontal routing tracks in the corridors above, between,
 * and below the rows.
 *
 * @param nodes - Positioned nodes
 * @param ranks - Node ranks
 * @param maxRank - Highest rank
 * @param m - Layout metrics
 * @returns Horizontal tracks
 */
export function corridorTracks(
  nodes: readonly PositionedNode[],
  ranks: ReadonlyMap<string, number>,
  maxRank: number,
  m: Metrics
): Track[] {
  const rowExtent = (rank: number, side: "top" | "bottom"): number => {
    const members = nodes.filter((n) => ranks.get(n.id) === rank);
    if (members.length === 0) return rowCenter(rank, m);
    return side === "bottom"
      ? Math.max(...members.map((n) => n.y + n.height / 2))
      : Math.min(...members.map((n) => n.y - n.height / 2));
  };

  const tracks: Track[] = [];
  for (let r = 0; r <= maxRank + 1; r++) {
    const lo = r === 0 ? m.headerHeight : rowExtent(r - 1, "bottom");
    const hi = r > maxRank ? rowTop(maxRank + 1, m) : rowExtent(r, "top");
    // Between two phases the tracks keep off the line between them (DD-075)
    appendTracks(tracks, placeTracks(lo, hi, m.phaseLineAfter[r - 1]));
  }
  return tracks;
}
