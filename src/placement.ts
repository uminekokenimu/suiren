/**
 * Placement: where everything of a diagram stands before any arrow is drawn
 * (DD-140). The planning gives every step its size and its row (ranks.ts,
 * packing.ts) and stays in here; positions.ts gives the places.
 */

import type { ParseResult, PositionedNode } from "./types.js";
import type { Block, Hint, LayoutOptions, Placed } from "./forms.js";
import { TRACK_MARGIN } from "./spacing.js";
import { DEFAULT_FONT_SIZE, WRAP_EM, resolveMetrics, phaseHeaderSize, phaseLines, headerHeightFor, withLaneGroups, stepShapes, stepSizes, wrapsInBox } from "./metrics.js";
import type { Metrics, PhaseRows, StepSize } from "./metrics.js";
import { stepNumbers } from "./numbers.js";
import { flowNumbers } from "./flows.js";
import { findBackEdges, phaseStages } from "./loops.js";
import { barExcluded, findPackGroups, withRecordSides } from "./packing.js";
import type { PackGroup, PackSlot } from "./packing.js";
import { buildAdjacencyList, buildPredecessorList, assignRanksAroundBars, greatest } from "./ranks.js";
import { boxWidths, calculateLaneWidths, laneStretch, phasesBottom, placeRows, positionLaneGroups, positionLanes, positionNodes, positionPhases, rowCenter, rowTop, stretchBars, withLabelRoom } from "./positions.js";
import type { RoomyRowPlan } from "./positions.js";

/** What the hint `room` adds each time: free space on each side of a lane, and to the distance of two rows */
const LANE_PADDING_STEP = 16;

const ROW_HEIGHT_STEP = 24;

/** Narrowest wrap width that the hint `narrow` comes to, in em */
const NARROW_MIN_WRAP_EM = 5;

/**
 * Places a diagram.
 *
 * What it gives follows from the content, the settings, and the hints alone.
 * Whoever asks for several rounds of one drawing can hand in the same `kept`
 * each time (DD-150): the rows and the sizes of the steps are then planned
 * once for the same settings.
 *
 * @param content - Parsed lanes, steps, arrows, groups, and phases, the lanes in the order in which they are to stand
 * @param settings - Layout options, with the defaults of the mode
 * @param hints - What is asked beyond them on this call
 * @param kept - The plans of this drawing so far (see {@link keepPlans}); without it the steps are planned afresh
 * @returns Where everything stands, as plain data
 */
export function place(content: ParseResult, settings: LayoutOptions, hints: readonly Hint[] = [], kept?: KeptPlans): Placed {
  const { lanes, nodes, edges } = content;
  const oneLineLabels = hints.some((hint) => hint.ask === "oneLine");
  const { sizes, ranks, packs, metrics: m, rowPlan } = withRoom(planFor(content, narrowed(settings, hints), oneLineLabels, kept), hints);
  const maxRank = greatest(ranks.values(), -1);
  const rows = placeRows(rowPlan, maxRank, m);
  const placedLanes = positionLanes(lanes, calculateLaneWidths(lanes, nodes, sizes, m, rowPlan.laneExtra, packs), m);
  const laneOf = new Map(nodes.map((n) => [n.id, n.lane]));
  const steps = stretchBars(positionNodes(nodes, sizes, ranks, placedLanes, rows, m, packs), edges, ranks, placedLanes, laneOf, barExcluded(packs));
  // A diagram without steps keeps the room of one row
  const height = nodes.length === 0 ? m.headerHeight + rows.rowHeight : Math.max(rowTop(maxRank + 1, rows), phasesBottom(rows, m));
  const phases = positionPhases(rows, height, m);
  const blocks = blocksOf(steps, laneOf, packs);
  return {
    width: laneStretch(placedLanes).size,
    height,
    turned: m.transposed,
    headerHeight: m.headerHeight,
    fontSize: m.fontSize,
    labelFontSize: m.labelFontSize,
    ...(m.oneLineLabels ? { oneLineLabels: true as const } : {}),
    lineHeight: m.lineHeight,
    lanes: placedLanes,
    ...(m.laneGroups.length > 0 ? { laneGroups: positionLaneGroups(placedLanes, m), laneGroupHeaderSize: m.groupHeader } : {}),
    ...(phases.length > 0 ? { phases, phaseHeaderSize: phaseHeaderSize(rows.phases, m) } : {}),
    rows: Array.from({ length: maxRank + 1 }, (_, r) => ({ y: rowTop(r, rows), height: rowTop(r + 1, rows) - rowTop(r, rows), middle: rowCenter(r, rows, m) })),
    steps,
    ...(blocks.length > 0 ? { blocks } : {}),
  };
}

/** The packed groups as they stand: each member with its column. */
function blocksOf(steps: readonly PositionedNode[], laneOf: ReadonlyMap<string, string>, packs: ReadonlyMap<string, PackSlot>): Block[] {
  const at = new Map(steps.map((s) => [s.id, s]));
  // Only where blocks do stand side by side is their place among them something to see
  const sided = new Set([...packs].filter(([, slot]) => (slot.side ?? 0) > 0).map(([id]) => laneOf.get(id)));
  const blocks = new Map<PackGroup, Block & { readonly slots: { step: string; left: number; right: number }[] }>();
  for (const [id, { group, side }] of packs) {
    const lane = laneOf.get(id)!;
    const block = blocks.get(group) ?? { comb: group.comb, lane, ...(sided.has(lane) ? { side } : {}), slots: [] };
    blocks.set(group, block);
    const { x, width } = at.get(id)!;
    const half = (group.columnWidth || width) / 2;
    block.slots.push({ step: id, left: x - half, right: x + half });
  }
  return [...blocks.values()];
}

/** What the planning finds out: the row and the size of every step. */
interface Plan {
  readonly metrics: Metrics;
  readonly sizes: ReadonlyMap<string, StepSize>;
  readonly ranks: ReadonlyMap<string, number>;
  readonly packs: ReadonlyMap<string, PackSlot>;
  readonly rowPlan: RoomyRowPlan;
}

/**
 * The plans made for one drawing so far. Whoever draws it makes this once
 * ({@link keepPlans}), hands it to every call of {@link place} for the
 * drawing, and need not know what is in it.
 */
export interface KeptPlans {
  /** What the plans are for: another content is planned afresh */
  readonly content: ParseResult;
  /** The plans by their settings: the rounds with more room ask for the same one */
  readonly bySettings: Map<string, Plan>;
}

/**
 * A place to keep the plans of one drawing, empty at first.
 *
 * @param content - What is drawn. It must not be changed while the plans are kept
 * @returns What {@link place} takes as `kept`
 */
export function keepPlans(content: ParseResult): KeptPlans {
  return { content, bySettings: new Map() };
}

/**
 * The plan of a content under some options: the one that is kept, or a new
 * one, which is kept from then on. The plan with one line for every label
 * (the hint `oneLine`) is another one under the same options.
 */
function planFor(content: ParseResult, options: LayoutOptions, oneLineLabels: boolean, kept: KeptPlans | undefined): Plan {
  if (kept?.content !== content) return planLayout(content, options, oneLineLabels);
  const key = JSON.stringify({ options, oneLineLabels });
  const plan = kept.bySettings.get(key) ?? planLayout(content, options, oneLineLabels);
  kept.bySettings.set(key, plan);
  return plan;
}

/** The settings with the hint `narrow` followed: names wrap earlier, and the lanes keep only the room that lines need. */
function narrowed(settings: LayoutOptions, hints: readonly Hint[]): LayoutOptions {
  const fontSize = settings.fontSize ?? DEFAULT_FONT_SIZE;
  const usual = settings.wrapWidth || WRAP_EM * fontSize;
  return hints.reduce<LayoutOptions>(
    (options, hint) => (hint.ask === "narrow" ? { ...options, wrapWidth: Math.max(NARROW_MIN_WRAP_EM * fontSize, usual * hint.share), lanePadding: 2 * TRACK_MARGIN } : options),
    settings
  );
}

/** A plan with the hint `room` followed: every step keeps its row and its size, and lanes and rows move apart. */
function withRoom(plan: Plan, hints: readonly Hint[]): Plan {
  let { lanePadding } = plan.metrics;
  let { rowHeight } = plan.rowPlan;
  for (const hint of hints) {
    // Added one by one, so that sizes with fractions come out the same however the room was asked for
    for (let i = 0; hint.ask === "room" && i < hint.times; i++) {
      lanePadding += LANE_PADDING_STEP;
      rowHeight += ROW_HEIGHT_STEP;
    }
  }
  return { ...plan, metrics: { ...plan.metrics, lanePadding }, rowPlan: { ...plan.rowPlan, rowHeight } };
}

/**
 * Settings under which a diagram is placed with more room in one direction,
 * or a different amount in each: the hint `room` gives as much in both.
 *
 * @param settings - The settings that the diagram is placed with
 * @param between - How many times the room of one hint is added between the lanes and between the rows
 * @returns The settings with that room
 */
export function roomier(settings: LayoutOptions, between: { readonly lanes: number; readonly rows: number }): LayoutOptions {
  const { lanePadding, rowHeight } = resolveMetrics(settings);
  return { ...settings, lanePadding: lanePadding + between.lanes * LANE_PADDING_STEP, rowHeight: rowHeight + between.rows * ROW_HEIGHT_STEP };
}

/** Sizes the steps and gives each its row in flow space, where the flow always runs down; the room for labels is that of one line each where `oneLineLabels` says so. */
function planLayout(input: ParseResult, options: LayoutOptions, oneLineLabels: boolean): Plan {
  const horizontal = (options.orientation ?? input.orientation) === "horizontal";
  const { lanes, nodes, edges } = input;
  const plain = { ...resolveMetrics(options), transposed: horizontal, uniform: options.uniform ?? false, ...(oneLineLabels && { oneLineLabels }) };
  // The numbers of the steps (DD-079): by the option, else by the first line of the source
  const numbered: Metrics = (options.numbered ?? input.numbered) ? { ...plain, numbers: stepNumbers(nodes) } : plain;
  // Wrapped lane titles make the header taller, and so do the names of groups of lanes (DD-076)
  const metrics = withLaneGroups(input.groups, { ...numbered, headerHeight: headerHeightFor(lanes, numbered) });

  if (nodes.length === 0) {
    return { metrics, sizes: new Map(), ranks: new Map(), packs: new Map(), rowPlan: { rowHeight: metrics.rowHeight, tallest: [], phases: [], rowGapAfter: [], laneExtra: new Map() } };
  }

  const shapes = stepShapes(nodes, metrics);
  // Assign ranks on the graph without loop-closing edges (DD-014); an arrow
  // back to an earlier phase closes a loop by definition (DD-075)
  const stages = phaseStages(input);
  const backEdges = findBackEdges(nodes, edges, stages);
  const forwardEdges = edges.filter((_, i) => !backEdges.has(i));
  const sideBySide = options.packedGroups === "side";
  const found = findPackGroups(nodes, edges, backEdges, shapes, metrics, sideBySide);
  const laneIndex = new Map(lanes.map((l, i) => [l.alias, i]));
  const { ranks, sides } = assignRanksAroundBars({
    nodes,
    adjacency: buildAdjacencyList(forwardEdges),
    predecessors: buildPredecessorList(forwardEdges),
    staircase: options.staircase ?? false,
    laneIndex,
    packs: found,
    stages,
    flows: flowNumbers(nodes, edges),
  });
  // Record each group's side-by-side position (DD-038), and on which side of
  // its step each record stands (DD-074)
  const packs = withRecordSides(
    sideBySide ? new Map([...found].map(([id, slot]) => [id, { ...slot, side: sides.get(slot.group)! }])) : found,
    edges,
    ranks,
    laneIndex,
    new Map(nodes.map((n) => [n.id, n.lane]))
  );
  // The name of a step across vertical lanes wraps at the width of its box
  // as the lanes stand before any retry gives them more room (DD-124)
  const boxes = nodes.some((n) => wrapsInBox(n, metrics))
    ? boxWidths(nodes, shapes, positionLanes(lanes, calculateLaneWidths(lanes, nodes, shapes, metrics, new Map(), packs), metrics), metrics, packs)
    : new Map<string, number>();
  const sizes = stepSizes(nodes, shapes, boxes, metrics);
  // Rows with wrapped (taller) nodes grow; the others keep the row height
  const rowTallest: number[] = [];
  for (const node of nodes) {
    const rank = ranks.get(node.id)!;
    rowTallest[rank] = Math.max(rowTallest[rank] ?? 0, sizes.get(node.id)!.height);
  }
  if (metrics.uniform || options.evenRows) {
    // Uniform mode and even rows (DD-049): every row as tall as the tallest
    const tallest = greatest(rowTallest.filter((h) => h !== undefined), 0);
    rowTallest.fill(tallest, 0, greatest(ranks.values(), -1) + 1);
  }
  const bySteps = { rowHeight: metrics.rowHeight, tallest: rowTallest, phases: phaseRowsOf(input, stages, ranks, metrics) };
  const rowPlan = withLabelRoom(bySteps, sizes, metrics, input, ranks, packs, metrics.uniform || (options.evenRows ?? false));
  return { metrics, sizes, ranks, packs, rowPlan };
}

/**
 * The rows of each phase that has steps (DD-075), in order; first those of
 * the steps that belong to no phase, if there are any.
 *
 * @param stages - The stage of each step, or null without phases
 * @param ranks - The row of each step
 * @param m - Layout metrics (for the titles' lines)
 */
function phaseRowsOf(parseResult: ParseResult, stages: ReadonlyMap<string, number> | null, ranks: ReadonlyMap<string, number>, m: Metrics): PhaseRows[] {
  if (!stages) return [];
  const last = new Map<number, number>();
  for (const [id, stage] of stages) last.set(stage, Math.max(last.get(stage) ?? 0, ranks.get(id)!));
  return [...last.keys()]
    .sort((a, b) => a - b)
    .map((stage) => {
      const name = stage === 0 ? null : parseResult.phases![stage - 1].name;
      return { name, last: last.get(stage)!, lines: name === null ? [] : phaseLines(name, m) };
    });
}
