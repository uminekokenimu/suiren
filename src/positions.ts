/**
 * Where things stand for given sizes and rows: the widths and places of the
 * lanes, the room a label needs between two steps (DD-063), the tops of the
 * rows, the bands of the phases (DD-075), the position of each step, and the
 * span of fork/join bars. placement.ts puts them together.
 */

import type { ParseResult, PositionedLane, PositionedLaneGroup, PositionedNode, PositionedPhase, Node, Rect, SpanPart } from "./types.js";
import { evenCeil, laneRuns, spanStrip } from "./helpers.js";
import { getTextEm } from "./utils.js";
import { labelRoom, labelSize } from "./labelsizes.js";
import { PHASE_GAP, nodeLines, noteLines, nodeTextWidth, titleLines, phaseTitleExtent, spanWrapWidth, wrapsInBox } from "./metrics.js";
import type { Metrics, PhaseRows, StepSize, StepWidths } from "./metrics.js";
import { packGeometry, packWidth, recordGap, sideGap, sideWidths, sideTotal } from "./packing.js";
import type { PackSlot } from "./packing.js";
import { branchesOf, greatest } from "./ranks.js";

/** What the planning finds out about the rows from the steps in them. */
interface RowPlan {
  /** Height of a row whose steps are no taller than a decision of one line */
  readonly rowHeight: number;
  /** Height of the tallest step in each row (rows with taller steps grow) */
  readonly tallest: readonly number[];
  /** The rows of each phase, in order (DD-075); empty without phases */
  readonly phases: readonly PhaseRows[];
}

/** A plan of the rows with room for the labels of straight arrows between neighbors (DD-063), as {@link withLabelRoom} makes it. */
export interface RoomyRowPlan extends RowPlan {
  /** Room added below a row */
  readonly rowGapAfter: readonly number[];
  /** Room added to the width of a lane, by its alias */
  readonly laneExtra: ReadonlyMap<string, number>;
}

/** The rows with their places, as {@link placeRows} gives them. */
interface PlacedRows extends RowPlan {
  /** Top of each row, and after them the bottom of the last one */
  readonly tops: readonly number[];
  /** By row: where the line to the next phase is, below a row that a phase ends with */
  readonly phaseLineAfter: readonly (number | undefined)[];
}

/** How far the content of a lane reaches to the left and to the right of the lane's line. */
interface LaneExtent {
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
 * @param steps - The widths of the steps
 * @param m - Layout metrics
 * @param packs - Packed groups
 * @param order - All lanes, in their order
 * @returns The reach per lane, for the lanes that have steps
 */
function laneExtents(
  nodes: readonly Node[],
  steps: StepWidths,
  m: Metrics,
  packs: ReadonlyMap<string, PackSlot>,
  order: readonly { readonly alias: string }[]
): Map<string, LaneExtent> {
  const sides = sideWidths(nodes, steps, packs, m);
  const extents = new Map<string, { left: number; right: number }>();
  for (const node of nodes) {
    const slot = packs.get(node.id);
    let left = steps.get(node.id)!.width / 2;
    let right = left;
    if (node.lanes) {
      // A step across lanes reaches half its width left of its first lane's
      // line and half right of its last lane's line; its other lanes give it
      // no room of their own. Each solid part over lanes that are neighbours
      // does so over its own lanes (DD-124)
      for (const run of laneRuns(node.lanes, order)) {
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
      const reach = left + recordGap(m) + steps.get(slot.group.members[1])!.width;
      if (slot.beside === -1) left = reach;
      else right = reach;
    } else if (slot) {
      // A packed group needs room for all its columns, and groups side by
      // side (DD-038) need room for all of them
      const side = sides.get(node.lane);
      left = right = (side ? sideTotal(side, m) : packWidth(slot.group, steps, m)) / 2;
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
 * @param steps - The widths of the steps
 * @param m - Layout metrics
 * @param extra - Room to add to a lane for labels on handoffs to the next one (DD-063); empty before it is known
 * @param packs - Packed groups
 * @returns Map from lane alias to width
 */
export function calculateLaneWidths(
  lanes: ParseResult["lanes"],
  nodes: readonly Node[],
  steps: StepWidths,
  m: Metrics,
  extra: ReadonlyMap<string, number>,
  packs: ReadonlyMap<string, PackSlot>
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

  for (const [alias, { left, right }] of laneExtents(nodes, steps, m, packs, lanes)) {
    widths.set(alias, Math.max(widths.get(alias) ?? minimum, left + right + m.lanePadding * 2));
  }

  for (const [alias, room] of extra) widths.set(alias, (widths.get(alias) ?? minimum) + room);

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

  if (m.uniform) {
    // Uniform mode: every lane as wide as the widest
    const widest = greatest(widths.values(), -Infinity);
    for (const alias of widths.keys()) widths.set(alias, widest);
  }
  return widths;
}

/**
 * Makes room for the labels of straight arrows between neighbors (DD-063).
 * A step below another in the same lane, or beside it on the same row, with
 * nothing between them, is joined to it by one straight line, and the label
 * has to sit on that line: between the two steps or over them. The gap is made
 * as long as the label needs with some of its line in sight (DD-146), at once, instead of by retries that widen the
 * whole drawing step by step and give up after six.
 *
 * @param rows - The rows by the steps in them
 * @param sizes - The sizes of the steps
 * @param m - Layout metrics
 * @param parseResult - Parsed lanes, steps, and arrows
 * @param ranks - Node ranks
 * @param packs - Packed groups
 * @param even - Rows keep the same distance (even rows, uniform mode): the row height grows instead of one gap
 * @returns The rows with the gaps that the labels need, and the room for them in the lanes
 */
export function withLabelRoom(
  rows: RowPlan,
  sizes: ReadonlyMap<string, StepSize>,
  m: Metrics,
  parseResult: ParseResult,
  ranks: ReadonlyMap<string, number>,
  packs: ReadonlyMap<string, PackSlot>,
  even: boolean
): RoomyRowPlan {
  const { lanes, nodes, edges } = parseResult;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const laneIndex = new Map(lanes.map((l, i) => [l.alias, i]));
  const widths = calculateLaneWidths(lanes, nodes, sizes, m, new Map(), packs);
  const extents = laneExtents(nodes, sizes, m, packs, lanes);
  const rowGapAfter: number[] = [];
  const laneExtra = new Map<string, number>();
  /** Whether a lane has a step in a row strictly between two ranks, or a row one in a lane between two lanes */
  const between = (test: (lane: number, rank: number) => boolean): boolean =>
    nodes.some((n) => test(laneIndex.get(n.lane)!, ranks.get(n.id)!));
  /**
   * Whether a step stands on the line of its lane by itself, where a straight
   * arrow can reach it: any step outside a block, and one with a record
   * beside it (DD-074). The record itself stands off the line
   */
  const onLaneLine = (id: string): boolean => {
    const slot = packs.get(id);
    return !slot || (slot.group.record === true && slot.column === 0);
  };
  /** Whether the record of a step stands on the side that an arrow to another lane leaves it on: such an arrow goes around the record, and its label is not on a straight line */
  const recordToward = (id: string, lanesOn: number): boolean => packs.get(id)?.beside === Math.sign(lanesOn);
  edges.forEach((edge) => {
    if (!edge.label || edge.from === edge.to) return;
    if (!onLaneLine(edge.from) || !onLaneLine(edge.to)) return;
    const a = nodeById.get(edge.from)!;
    const b = nodeById.get(edge.to)!;
    const [ra, rb] = [ranks.get(a.id)!, ranks.get(b.id)!];
    const [la, lb] = [laneIndex.get(a.lane)!, laneIndex.get(b.lane)!];
    const [sa, sb] = [sizes.get(a.id)!, sizes.get(b.id)!];
    const [upper, lower] = [Math.min(ra, rb), Math.max(ra, rb)];
    const [left, right] = [Math.min(la, lb), Math.max(la, lb)];
    if (la === lb && ra !== rb && !between((lane, rank) => lane === la && rank > upper && rank < lower)) {
      // Straight down the lane, or straight back up it (a loop to the step before)
      let gap = (rowSize(ra, rows, m) - sa.height) / 2 + (rowSize(rb, rows, m) - sb.height) / 2;
      for (let r = upper + 1; r < lower; r++) gap += rowSize(r, rows, m);
      // The room between two phases is there already
      gap += PHASE_GAP * rows.phases.slice(0, -1).filter((phase) => phase.last >= upper && phase.last < lower).length;
      const missing = labelRoom(labelSize(edge.label, m, true).height, edge.heads === "both") - gap;
      if (missing > 0) rowGapAfter[upper] = Math.max(rowGapAfter[upper] ?? 0, Math.ceil(missing));
    } else if (ra === rb && la !== lb && !between((lane, rank) => rank === ra && lane > left && lane < right) && !recordToward(a.id, lb - la) && !recordToward(b.id, la - lb)) {
      // Straight across to another lane: both lanes widen, so that the
      // steps, which stay on the lines of their lanes, move apart
      const room = (lane: string, width: number, side: 1 | -1): number => widths.get(lane)! / 2 - side * lineOffset(extents.get(lane)) - width / 2;
      let gap = la < lb ? room(a.lane, sa.width, 1) + room(b.lane, sb.width, -1) : room(b.lane, sb.width, 1) + room(a.lane, sa.width, -1);
      for (let k = left + 1; k < right; k++) gap += widths.get(lanes[k].alias)!;
      const missing = Math.ceil(labelRoom(labelSize(edge.label, m, false).width, edge.heads === "both") - gap);
      if (missing > 0) for (const lane of [a.lane, b.lane]) laneExtra.set(lane, Math.max(laneExtra.get(lane) ?? 0, missing));
    }
  });
  const widest = greatest(rowGapAfter.filter((g) => g !== undefined), 0);
  if (even) return { ...rows, rowHeight: rows.rowHeight + widest, rowGapAfter: [], laneExtra };
  return { ...rows, rowGapAfter, laneExtra };
}

/**
 * Calculates positions for all lanes: side by side from 0 on, each
 * beginning where the one before it ends.
 *
 * @param lanes - Lane definitions
 * @param laneWidths - Calculated lane widths
 * @param m - Layout metrics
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
 * Where lanes that stand side by side begin and end, across the flow. Lanes
 * touch: each begins where the one before it ends ({@link positionLanes}),
 * so there is nothing between them to count.
 *
 * @param lanes - Positioned lanes that are neighbours, from left to right
 * @returns Where the first one begins, and the width of all of them together; both 0 without lanes
 */
export function laneStretch(lanes: readonly PositionedLane[]): { start: number; size: number } {
  return { start: lanes.length === 0 ? 0 : lanes[0].x, size: lanes.reduce((sum, l) => sum + l.width, 0) };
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
    .map((group) => ({
      name: group.name,
      ...laneStretch(lanes.filter((l) => group.lanes.includes(l.alias))),
      ...(group.lines.length > 1 ? { titleLines: group.lines } : {}),
    }))
    .sort((a, b) => a.start - b.start);
}

/**
 * Returns the y coordinate of the center of a row.
 *
 * @param rank - Row index
 * @param rows - The rows with their places
 * @param m - Layout metrics
 */
export function rowCenter(rank: number, rows: PlacedRows, m: Metrics): number {
  return rowTop(rank, rows) + rowSize(rank, rows, m) / 2;
}

/**
 * Height of a row: the row height, plus whatever its tallest node needs
 * beyond a one-line decision (wrapped labels, DD-034). Other rows keep
 * their height.
 */
function rowSize(rank: number, rows: RowPlan, m: Metrics): number {
  return rows.rowHeight + Math.max(0, (rows.tallest[rank] ?? 0) - m.nodeHeight - m.diamondExtraHeight);
}

/** Top of a row: the header's bottom for row 0, and the bottom of the last row for the number after its own. */
export function rowTop(rank: number, rows: PlacedRows): number {
  return rows.tops[rank];
}

/**
 * Places the rows below the header, one below the other.
 *
 * @param plan - The rows, with room for labels
 * @param maxRank - Highest rank; -1 without steps
 * @param m - Layout metrics
 * @returns The rows with their places
 */
export function placeRows(plan: RoomyRowPlan, maxRank: number, m: Metrics): PlacedRows {
  const { rowHeight, tallest, phases, rowGapAfter } = plan;
  const tops: number[] = [m.headerHeight];
  const lines: (number | undefined)[] = [];
  // The band of the phase that the rows are in, and where it starts
  let band = 0;
  let start = m.headerHeight;
  for (let r = 0; r <= maxRank; r++) {
    let top = tops[r] + rowSize(r, plan, m) + (rowGapAfter[r] ?? 0);
    const phase = phases[band];
    if (phase && phase.last === r && band < phases.length - 1) {
      // The last row of a phase that another one follows (DD-075): the line
      // between the two runs in the middle of the room below the row, and
      // below the phase's title
      const line = Math.max(top + PHASE_GAP / 2, start + phaseTitleExtent(phase.lines, m));
      lines[r] = line;
      top = line + PHASE_GAP / 2;
      start = line;
      band++;
    }
    tops.push(top);
  }
  return { rowHeight, tallest, phases, tops, phaseLineAfter: lines };
}

/**
 * The bands of the phases (DD-075): each from the line that ends the one
 * before it (the first from the header) to its own, the last to the bottom
 * of the drawing.
 *
 * @param rows - The rows with their places
 * @param bottom - Bottom edge of the drawing along the flow
 * @param m - Layout metrics
 * @returns The phases that have a name, with their places
 */
export function positionPhases(rows: PlacedRows, bottom: number, m: Metrics): PositionedPhase[] {
  let start = m.headerHeight;
  return rows.phases.flatMap(({ name, last, lines }) => {
    const end = rows.phaseLineAfter[last] ?? bottom;
    const band = { start, size: end - start };
    start = end;
    return name === null ? [] : [{ name, ...band, ...(lines.length > 1 ? { titleLines: lines } : {}) }];
  });
}

/**
 * How far down the last phase's title reaches (DD-075): the drawing ends
 * no higher.
 *
 * @param rows - The rows with their places
 * @param m - Layout metrics
 * @returns The place along the flow, or 0 without phases
 */
export function phasesBottom(rows: PlacedRows, m: Metrics): number {
  const last = rows.phases.at(-1);
  if (!last) return 0;
  const before = rows.phases.at(-2);
  return (before ? rows.phaseLineAfter[before.last]! : m.headerHeight) + phaseTitleExtent(last.lines, m);
}

/**
 * Where the line of each lane is, on which its steps stand.
 *
 * @param nodes - All nodes
 * @param steps - The widths of the steps
 * @param lanes - Positioned lanes
 * @param m - Layout metrics
 * @param packs - Packed groups
 * @returns The line of a lane, by its alias
 */
function laneLines(nodes: readonly Node[], steps: StepWidths, lanes: readonly PositionedLane[], m: Metrics, packs: ReadonlyMap<string, PackSlot>): (alias: string) => number {
  const extents = laneExtents(nodes, steps, m, packs, lanes);
  const lines = new Map(lanes.map((l) => [l.alias, l.x + l.width / 2 + lineOffset(extents.get(l.alias))]));
  return (alias) => lines.get(alias)!;
}

/**
 * The box over a run of neighbouring lanes, across the flow: from half a
 * step before the line of its first lane to half a step beyond that of its last.
 */
function boxOver(run: readonly string[], line: (alias: string) => number, step: number): { left: number; width: number } {
  const left = line(run[0]) - step / 2;
  const right = line(run[run.length - 1]) + step / 2;
  return { left, width: right - left };
}

/**
 * How wide the box of each step is that wraps its name in it, across the
 * flow: the narrowest of its solid parts, where it has several. It takes no
 * rows and no heights, which follow from it (DD-124).
 *
 * @param nodes - All nodes
 * @param steps - The widths of the steps
 * @param lanes - Positioned lanes
 * @param m - Layout metrics
 * @param packs - Packed groups
 * @returns The width in px, by the step's id
 */
export function boxWidths(nodes: readonly Node[], steps: StepWidths, lanes: readonly PositionedLane[], m: Metrics, packs: ReadonlyMap<string, PackSlot>): Map<string, number> {
  const lineOf = laneLines(nodes, steps, lanes, m, packs);
  const widths = new Map<string, number>();
  for (const node of nodes) {
    if (!node.lanes || !wrapsInBox(node, m)) continue;
    const { width } = steps.get(node.id)!;
    widths.set(node.id, Math.min(...laneRuns(node.lanes, lanes).map((run) => boxOver(run, lineOf, width).width)));
  }
  return widths;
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
 * @param runs - The aliases of the lanes of each run
 * @param line - The line of a lane
 * @param step - The width of a step, which a box adds beside its lines
 * @param y - The row's center
 * @param height - The step's height (the tallest part's)
 * @param m - Layout metrics
 * @returns The parts and the joins, in the order of the lanes
 */
function spanParts(
  node: Node,
  runs: readonly (readonly string[])[],
  line: (alias: string) => number,
  step: number,
  y: number,
  height: number,
  m: Metrics
): { parts: SpanPart[]; joins: Rect[] } {
  const top = y - height / 2;
  const parts = runs.map((run) => {
    const { left, width } = boxOver(run, line, step);
    const wrapped = wrapsInBox(node, m) ? nodeLines(node, spanWrapWidth(node, width, m), m) : [];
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
 * @param sizes - The sizes of the steps
 * @param ranks - Node ranks
 * @param positionedLanes - Positioned lanes
 * @param rows - The rows with their places
 * @param m - Layout metrics
 * @param packs - Packed groups
 * @returns Array of positioned nodes
 */
export function positionNodes(
  nodes: readonly Node[],
  sizes: ReadonlyMap<string, StepSize>,
  ranks: ReadonlyMap<string, number>,
  positionedLanes: PositionedLane[],
  rows: PlacedRows,
  m: Metrics,
  packs: ReadonlyMap<string, PackSlot>
): PositionedNode[] {
  const sides = sideWidths(nodes, sizes, packs, m);
  const lineOf = laneLines(nodes, sizes, positionedLanes, m, packs);
  /** Center of a side-by-side position relative to the lane's center */
  const sideCenter = (lane: string, side: number): number => {
    const widths = sides.get(lane)!;
    const before = widths.slice(0, side).reduce((sum, w) => sum + w + sideGap(m), 0);
    return -sideTotal(widths, m) / 2 + before + widths[side] / 2;
  };

  return nodes.map((node) => {
    const y = rowCenter(ranks.get(node.id)!, rows, m);
    const { width: stepWidth, height, wrapEm } = sizes.get(node.id)!;
    let width = stepWidth;
    let x = lineOf(node.lane);
    let parts: SpanPart[] | undefined;
    let joins: Rect[] | undefined;
    const lines = nodeLines(node, wrapEm, m);
    const notes = noteLines(node, m);
    const number = m.numbers.get(node.id);
    const slot = packs.get(node.id);
    let offset = 0;
    if (slot?.group.record) {
      // A record stands beside its step, which stays on the lane's line (DD-074)
      const step = sizes.get(slot.group.members[0])!.width;
      if (slot.column !== 0) offset = (slot.beside ?? 1) * (step / 2 + recordGap(m) + width / 2);
    } else if (slot) {
      // Packed siblings sit in columns centered on the lane's line
      offset =
        (slot.column - (slot.group.columns - 1) / 2) * packGeometry(slot.group, sizes, m).pitch +
        (slot.side === undefined ? 0 : sideCenter(node.lane, slot.side));
    }
    if (node.lanes) {
      // A step across lanes runs from half a step left of its first lane's
      // line to half a step right of its last lane's line
      const [first, last] = [lineOf(node.lanes[0]), lineOf(node.lanes[node.lanes.length - 1])];
      const runs = laneRuns(node.lanes, positionedLanes);
      if (runs.length > 1) ({ parts, joins } = spanParts(node, runs, lineOf, width, y, height, m));
      x = (first + last) / 2;
      width = last - first + width;
    }
    return {
      id: node.id,
      x: x + offset,
      y,
      width,
      height,
      type: node.type,
      label: node.label,
      ...(node.lanes === undefined ? {} : { lanes: node.lanes }),
      ...(parts === undefined ? {} : { parts, joins }),
      ...(node.link === undefined ? {} : { link: node.link }),
      ...(lines.length > 1 ? { lines } : {}),
      ...(node.phase === undefined ? {} : { phase: node.phase }),
      ...(notes.length === 0 ? {} : { notes: node.notes, noteLines: notes, textWidth: evenCeil(nodeTextWidth(node, wrapEm, m)) }),
      ...(number === undefined ? {} : { number }),
      ...(node.marked ? { marked: true as const } : {}),
      ...(node.change ? { change: node.change } : {}),
    };
  });
}

/** How far a bar runs on beyond the middle of the outermost step that it reaches */
const BAR_MARGIN = 24;
/** The room left to each edge of its lane by a bar that is widened over the lane */
const BAR_LANE_MARGIN = 8;

/**
 * Stretches fork/join bars across the lanes of their branches (a fork's
 * outgoing edges, a join's incoming edges), so that each branch can drop
 * straight down from (or into) the bar. A bar never extends
 * into a lane whose cell on the bar's row is taken by another node.
 *
 * It reaches a step across lanes at its middle, which can lie over a lane
 * beyond those that the bar grew over. Where the bar would run over another
 * node on the way there, it reaches a lane of the step that it covers instead.
 * Such a bar can end up too short for a branch to leave or enter it with the
 * flow, so it is then widened over its own lane, unless it would run over
 * another node of its row.
 *
 * @param nodes - Positioned nodes
 * @param edges - Parsed edges
 * @param ranks - Node ranks
 * @param lanes - Positioned lanes
 * @param laneOf - Map from node ID to lane alias
 * @param packed - Packed steps that the bars do not stretch over
 * @returns Nodes with bars widened
 */
export function stretchBars(
  nodes: PositionedNode[],
  edges: ParseResult["edges"],
  ranks: ReadonlyMap<string, number>,
  lanes: readonly PositionedLane[],
  laneOf: Map<string, string>,
  packed: ReadonlySet<string>
): PositionedNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const laneIndex = new Map(lanes.map((l, i) => [l.alias, i]));
  const homeOf = (n: PositionedNode): number => laneIndex.get(laneOf.get(n.id)!)!;
  const occupied = new Set(nodes.map((n) => `${laneOf.get(n.id)}:${ranks.get(n.id)}`));
  /** The cells beyond those that a step across lanes, or a bar on its way to the middle of one, lies over */
  const crossed = new Set(nodes.flatMap((n) => {
    if (!n.lanes) return [];
    const covered = n.lanes.map((alias) => laneIndex.get(alias)!);
    return lanes.slice(Math.min(...covered), Math.max(...covered) + 1).map((l) => `${l.alias}:${ranks.get(n.id)}`);
  }));
  /** What stands on each row, the bars as far as they are stretched */
  const onRow = new Map<number, Map<string, PositionedNode>>();
  for (const n of nodes) {
    const rank = ranks.get(n.id)!;
    onRow.set(rank, (onRow.get(rank) ?? new Map<string, PositionedNode>()).set(n.id, n));
  }
  const runsOver = (bar: PositionedNode): boolean =>
    [...onRow.get(ranks.get(bar.id)!)!.values()].some((n) => n.id !== bar.id && Math.abs(n.x - bar.x) < (n.width + bar.width) / 2);
  /** The bars that had to reach less far than the middle of a step across lanes */
  const heldBack = new Set<string>();

  const stretched = nodes.map((node) => {
    if (node.type !== "parallel") return node;
    const outgoing = edges.filter((e) => e.from === node.id).map((e) => e.to);
    const incoming = edges.filter((e) => e.to === node.id).map((e) => e.from);
    const ids = branchesOf(node.id, outgoing, incoming);
    // Packed siblings reach the bar through their combs (DD-033)
    const neighbors = ids.filter((id) => !packed.has(id)).map((id) => byId.get(id)!);
    if (neighbors.length === 0) return node;

    const own = homeOf(node);
    const rank = ranks.get(node.id)!;
    const row = onRow.get(rank)!;
    const cell = (i: number): string => `${lanes[i].alias}:${rank}`;
    /** The lanes that a bar over some points lies over, its ends beyond them included */
    const lanesUnder = (from: number, to: number): number[] =>
      lanes.flatMap((l, i) => (l.x < to + BAR_MARGIN && l.x + l.width > from - BAR_MARGIN ? [i] : []));

    /** The bar over the lanes that it can grow over, and the first and last of these */
    const grow = (isTaken: (lane: number) => boolean, middleOf: (step: PositionedNode, first: number, last: number) => number) => {
      const wanted = neighbors.map(homeOf);
      // Grow lane by lane from the bar's own lane while the cells are free
      let first = own;
      while (first > Math.min(...wanted) && !isTaken(first - 1)) first--;
      let last = own;
      while (last < Math.max(...wanted) && !isTaken(last + 1)) last++;
      const covered = neighbors.filter((n) => homeOf(n) >= first && homeOf(n) <= last);
      const xs = [node.x, ...covered.map((n) => middleOf(n, first, last))];
      const left = Math.min(node.x - node.width / 2, Math.min(...xs) - BAR_MARGIN);
      const right = Math.max(node.x + node.width / 2, Math.max(...xs) + BAR_MARGIN);
      return { first, last, xs, bar: { ...node, x: (left + right) / 2, width: right - left } };
    };

    let grown = grow((i) => occupied.has(cell(i)), (n) => n.x);
    if (runsOver(grown.bar)) {
      heldBack.add(node.id);
      const isTaken = (i: number): boolean => i !== own && (occupied.has(cell(i)) || crossed.has(cell(i)));
      grown = grow(isTaken, (n, first, last) => {
        if (!n.lanes || !lanesUnder(Math.min(n.x, node.x), Math.max(n.x, node.x)).some(isTaken)) return n.x;
        // The middle of the lane nearest to the step's, of its lanes that the bar covers: its home is one
        const within = n.lanes.map((alias) => laneIndex.get(alias)!).filter((i) => i >= first && i <= last);
        const middles = within.map((i) => (i === own ? node.x : lanes[i].x + lanes[i].width / 2));
        return middles.reduce((best, x) => (Math.abs(x - n.x) < Math.abs(best - n.x) ? x : best));
      });
    }
    // The cells this bar covers are taken: another bar in the same row stops at them
    for (let i = grown.first; i <= grown.last; i++) occupied.add(cell(i));
    for (const i of lanesUnder(Math.min(...grown.xs), Math.max(...grown.xs))) crossed.add(cell(i));
    row.set(node.id, grown.bar);
    return grown.bar;
  });

  // Only now, so that no bar is held back by the widening of another
  return stretched.map((bar) => {
    if (!heldBack.has(bar.id)) return bar;
    const lane = lanes[homeOf(bar)];
    const left = Math.min(bar.x - bar.width / 2, lane.x + BAR_LANE_MARGIN);
    const right = Math.max(bar.x + bar.width / 2, lane.x + lane.width - BAR_LANE_MARGIN);
    const wide = { ...bar, x: (left + right) / 2, width: right - left };
    if (runsOver(wide)) return bar;
    onRow.get(ranks.get(bar.id)!)!.set(bar.id, wide);
    return wide;
  });
}
