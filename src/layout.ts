/**
 * Stage-based layout engine for swimlane diagrams.
 * Converts parsed graph data to positioned elements.
 *
 * This module runs the stages and decides how often: one pass (ranks,
 * sizes, positions, routes, labels), again with more room while arrows
 * conflict or a label has no place (DD-029, DD-066), again with narrower
 * text to fit a width (DD-035), per mode (DD-049; overview the smaller of
 * two, DD-126), and transposed for horizontal lanes (DD-043). The stages
 * themselves are in metrics.ts (sizes), ranks.ts (rows), packing.ts (grids
 * of parts), placement.ts (lanes, rows, steps, tracks), router.ts (routes),
 * and labels.ts; routeslide.ts evens the lines of the layout that is drawn.
 */

import type { ParseResult, LayoutResult, PositionedEdge, PositionedLane, PositionedNode, Point, Mode, Rect } from "./types.js";
import { SwimlaneProcessingError } from "./types.js";
import { isWorkLimitError, routeEdges } from "./router.js";
import { workLimitError } from "./routesearch.js";
import { slide } from "./routeslide.js";
import { labelsAfterSlide, placeLabels } from "./labels.js";
import { suggestLaneOrder, withLaneOrder } from "./laneorder.js";
import { DEFAULT_FONT_SIZE, WRAP_EM, TRACK_MARGIN, resolveMetrics, uniformSizes, nodeLines, noteLines, titleLines, titleBand, phaseLines, phaseHeaderSize, headerHeightFor, withLaneGroups, nodeSize, spanWrapWidth } from "./metrics.js";
import { stepNumbers } from "./numbers.js";
import type { LayoutLimits, LayoutOptions, Metrics, PhaseRows } from "./metrics.js";
import { checkLayoutOptions, stated } from "./options.js";
import { findPackGroups, barExcluded, packGroupNumbers, withRecordSides } from "./packing.js";
import type { PackGroup, PackSlot } from "./packing.js";
import { flowNumbers } from "./flows.js";
import { buildAdjacencyList, buildPredecessorList, findBackEdges, assignRanksAroundBars, phaseStages } from "./ranks.js";
import { CONTENT_MARGIN, calculateLaneWidths, withLabelRoom, positionLanes, positionLaneGroups, rowTop, withRowTops, positionNodes, positionPhases, phasesBottom, stretchBars, gutterTracks, corridorTracks } from "./placement.js";

export type { LayoutOptions, LayoutLimits } from "./metrics.js";

/** Spacing increments applied when routing needs more room */
const LANE_PADDING_STEP = 16;

const ROW_HEIGHT_STEP = 24;

const MAX_ROUTING_ATTEMPTS = 6;

/**
 * Passes tried while arrows still run over each other: a dense single lane
 * can need a seventh (DD-113: about two thousand conflicts in the first
 * pass, a few in the sixth, none in the seventh)
 */
const MAX_CONFLICT_ATTEMPTS = 7;

/** Wrap widths tried, relative to the normal one, to fit maxWidth (DD-035) */
const FIT_WRAP_RATIOS = [1, 0.8, 0.65, 0.5] as const;

/** Narrowest wrap width tried to fit maxWidth, in em */
const FIT_MIN_WRAP_EM = 5;

/**
 * Penalties that make the layout retry with more room (DD-029): a routing
 * conflict, a label that had to cover a node, a label that had to cover
 * another edge's line
 */
const ROUTING_CONFLICT_PENALTY = 100;

/**
 * How much routing a drawing may have taken, in steps of the router's
 * search over all its passes, for another pass to be tried for the sake of
 * a label (DD-066). Counted in work, not in time, so the drawing is the
 * same on every machine. A diagram of thirty steps takes ten to a hundred
 * thousand steps a pass and never gets here; a dense one of a hundred takes
 * millions, and five more passes of those for one label are not worth a
 * minute. Arrows that share a stretch are always worth another pass.
 */
const LABEL_RETRY_WORK = 2_000_000;

/** Screen mode (DD-049): row height (raised to what routing needs), width fitted to, and the distances beyond which an arrow becomes a connector */
const SCREEN_ROW_HEIGHT = 70;

const SCREEN_WIDTH = 1240;

const SCREEN_SPAN_X = 1180;

const SCREEN_SPAN_Y = 640;

/** Overview mode (DD-049; never larger than document mode, DD-126): node text wraps at this width */
const OVERVIEW_WRAP_WIDTH = 120;

/**
 * A layout, and the same with its lines evened about the lanes' boundaries
 * (DD-129), made when asked for: it has the same size and boxes, so only
 * the layout that is drawn in the end needs it.
 */
interface Draft {
  readonly result: LayoutResult;
  readonly evened: () => LayoutResult;
}

/** One pass of the layout: a draft, and what it is judged by. */
interface Pass extends Draft {
  /** Penalties of conflicts and labels: more than 0 is a reason for more room (DD-029) */
  readonly score: number;
  readonly conflicts: number;
  /** Steps of the router's search */
  readonly work: number;
}

/** Computes the full layout for the given metrics. */
function layoutWithMetrics(
  parseResult: ParseResult,
  ranks: ReadonlyMap<string, number>,
  backEdges: ReadonlySet<number>,
  m: Metrics,
  packs: ReadonlyMap<string, PackSlot>,
  maxWork: number
): Pass {
  const { lanes, nodes, edges } = parseResult;
  m = withRowTops(m, Math.max(...ranks.values()));
  const laneWidths = calculateLaneWidths(lanes, nodes, m, packs);
  const positionedLanes = positionLanes(lanes, laneWidths, m);
  const positionedNodes = stretchBars(
    positionNodes(nodes, ranks, positionedLanes, m, packs),
    edges,
    ranks,
    positionedLanes,
    new Map(nodes.map((n) => [n.id, n.lane])),
    barExcluded(packs)
  );
  const laneOf = new Map(nodes.map((n) => [n.id, n.lane]));
  const maxRank = Math.max(...ranks.values());

  const requests = edges.map((e, i) => ({
    from: e.from,
    to: e.to,
    loop: backEdges.has(i),
    labeled: e.label !== null,
    // Only arrows of one kind share lines (DD-048)
    kind: `${e.line ?? "solid"}|${e.heads ?? "end"}`,
  }));
  const trackXs = gutterTracks(positionedLanes, positionedNodes, laneOf, packs);
  const { routes, conflicts, work } = routeEdges({
    nodes: positionedNodes,
    edges: requests,
    trackXs,
    packed: packGroupNumbers(packs),
    ...(nodes.some((n) => n.lanes) ? { lanes: positionedLanes } : {}),
    trackYs: corridorTracks(positionedNodes, ranks, maxRank, m),
    ...(maxWork === Infinity ? {} : { maxWork }),
  });
  /** The drawing around the lines and their labels */
  const draw = (routes: readonly (readonly Point[])[], labelBoxes: readonly (Rect | null)[]): LayoutResult => {
    const positionedEdges: PositionedEdge[] = edges.map((edge, i) => {
      const route = routes[i];
      return {
        source: edge.from,
        target: edge.to,
        from: route[0],
        to: route[route.length - 1],
        waypoints: route.slice(1, -1),
        label: edge.label,
        labelBox: labelBoxes[i],
        loop: backEdges.has(i),
        ...(edge.line ? { line: edge.line } : {}),
        ...(edge.heads ? { heads: edge.heads } : {}),
        ...(edge.change ? { change: edge.change } : {}),
      };
    });

    // Drawing area: lanes plus any routes or labels that extend beyond them
    const laneTotal = positionedLanes.reduce((sum, l) => sum + l.width, 0);
    let minX = 0;
    let maxX = laneTotal;
    let maxY = Math.max(rowTop(maxRank + 1, m), phasesBottom(m));
    const include = (left: number, right: number, bottom: number): void => {
      if (left < 0) minX = Math.min(minX, left - CONTENT_MARGIN);
      if (right > laneTotal) maxX = Math.max(maxX, right + CONTENT_MARGIN);
      maxY = Math.max(maxY, bottom + CONTENT_MARGIN);
    };
    for (const route of routes) {
      for (const p of route) include(p.x, p.x, p.y);
    }
    for (const box of labelBoxes) {
      if (box) include(box.x, box.x + box.width, box.y + box.height);
    }

    // The phases' titles stand beside everything else (DD-075)
    const phases = positionPhases(m, maxY);
    const phaseHeader = phaseHeaderSize(m);

    return {
      lanes: positionedLanes,
      nodes: positionedNodes,
      edges: positionedEdges,
      width: maxX,
      height: maxY,
      offsetX: minX - phaseHeader,
      headerHeight: m.headerHeight,
      fontSize: m.fontSize,
      labelFontSize: m.labelFontSize,
      lineHeight: m.lineHeight,
      ...(phases.length > 0 ? { phases, phaseHeaderSize: phaseHeader } : {}),
      ...(m.laneGroups.length > 0 ? { laneGroups: positionLaneGroups(positionedLanes, m), laneGroupHeaderSize: m.groupHeader } : {}),
    };
  };
  const { boxes, penalty } = placeLabels(edges, routes, positionedNodes, m);
  const result = draw(routes, boxes);
  return {
    result,
    evened: () => {
      // Lines that share a stretch against the rules stay as they are
      if (conflicts > 0) return result;
      const slid = slide({ lines: routes, boxes }, requests, positionedNodes, trackXs, (move) => labelsAfterSlide(edges, move, positionedNodes, m));
      const evened = draw(slid.lines, slid.boxes);
      // A label at the very edge that would need a larger drawing is not worth one
      return evened.width === result.width && evened.height === result.height && evened.offsetX === result.offsetX ? evened : result;
    },
    score: conflicts * ROUTING_CONFLICT_PENALTY + penalty,
    conflicts,
    work,
  };
}

/** A draft with something done to what is drawn. */
function redrawn(draft: Draft, change: (r: LayoutResult) => LayoutResult): Draft {
  return { result: change(draft.result), evened: () => change(draft.evened()) };
}

/** The routing one drawing took, over all its passes (DD-066). */
export interface LayoutEffort {
  /** Passes of the router: the first, the retries with more room, the width fits */
  passes: number;
  /** Steps of the router's search in all of them */
  work: number;
}

/** An effort being counted, with the work up to which labels are retried, and the most it may come to (DD-073). */
interface Effort extends LayoutEffort {
  readonly labelRetryWork: number;
  maxWork: number;
  /** The routing conflicts of the drawing that the last pass of the layout chose */
  conflicts?: number;
}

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
  labelRetryWork = LABEL_RETRY_WORK
): { result: LayoutResult; effort: LayoutEffort } {
  const effort: Effort = { passes: 0, work: 0, labelRetryWork, maxWork: Infinity };
  const result = layoutCounted(input, given, effort);
  return { result, effort: { passes: effort.passes, work: effort.work } };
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
  return layoutCounted(input, given, { passes: 0, work: 0, labelRetryWork: LABEL_RETRY_WORK, maxWork: Infinity });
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

/** {@link layout}, adding its routing to an effort. */
function layoutCounted(input: ParseResult, given: LayoutOptions, effort: Effort): LayoutResult {
  // null means "not given", for the options object and each option (DD-108)
  given = stated(given);
  checkLayoutOptions(given);
  effort.maxWork = checkLimits(input, given.limits);
  const mode = given.mode ?? input.mode ?? given.defaultMode ?? "document";
  const horizontal = (given.orientation ?? input.orientation) === "horizontal";
  // The mode sets defaults; options given explicitly win (DD-049)
  const options: LayoutOptions = { ...modeDefaults(mode, horizontal), ...given };
  let result: LayoutResult;
  try {
    const draft = mode === "overview" ? layoutOverview(input, options, given, effort) : layoutTitled(input, options, effort);
    result = draft.evened();
  } catch (e) {
    // A search knows only what the ones before it left of the work; the error names the limit as given (DD-073)
    if (isWorkLimitError(e)) throw workLimitError(effort.maxWork);
    throw e;
  }
  const marked = withOldNames(input, mode === "screen" ? withConnectors(result) : result);
  return mode === "document" ? marked : { ...marked, mode };
}

/** The nodes with the names they had before (DD-130), which move nothing: the accessible text says them. */
function withOldNames(input: ParseResult, result: LayoutResult): LayoutResult {
  const names = new Map(input.nodes.flatMap((n) => (n.oldName === undefined ? [] : [[n.id, n.oldName] as const])));
  return names.size === 0 ? result : { ...result, nodes: result.nodes.map((n) => (names.has(n.id) ? { ...n, oldName: names.get(n.id)! } : n)) };
}

/** The layout with resolved options, its visible title above it. */
function layoutTitled(input: ParseResult, options: LayoutOptions, effort: Effort, planned?: Plan): Draft {
  const fitted = layoutFitted(input, options, effort, planned);
  const { title } = input;
  return title === undefined ? fitted : redrawn(fitted, (r) => withTitle(r, title, resolveMetrics(options)));
}

/**
 * The layout of overview mode, never larger in area than document mode's
 * (DD-126): where its own comes out larger, document mode's is drawn.
 *
 * Both are placed, and the smaller one is routed. Arrows, labels, and
 * passes with more room only add to the size a layout has when its steps
 * are placed, so the other one is routed too only where that size lies
 * below what was drawn first.
 *
 * @param input - Output from parser
 * @param own - The options with the defaults of overview mode
 * @param asked - The options as given: document mode sets no defaults
 * @param effort - The routing done, of both where both are routed
 */
function layoutOverview(input: ParseResult, own: LayoutOptions, asked: LayoutOptions, effort: Effort): Draft {
  if (own.laneOrder === "auto") {
    // The order of the lanes does not depend on the mode: suggest it once
    input = withLaneOrder(input, suggestLaneOrder(input));
    [own, asked] = [own, asked].map((o) => ({ ...o, laneOrder: "source" as const }));
  }
  const area = (r: LayoutResult): number => (r.width - r.offsetX) * (r.height - (r.offsetY ?? 0));
  const [mine, other] = [own, asked].map((options) => {
    const plan = planLayout(input, options);
    // A width to fit wraps the text narrower than planned: such a layout is known when it is made
    return { options, plan, least: options.maxWidth === undefined ? leastArea(input, options, plan) : 0 };
  });
  // Nothing to pack or to wrap otherwise: the two are one drawing
  if (own.maxWidth === undefined && samePlan(input, mine.plan, other.plan)) return layoutTitled(input, own, effort, mine.plan);
  const [first, second] = mine.least <= other.least ? [mine, other] : [other, mine];
  const drawn = layoutTitled(input, first.options, effort, first.plan);
  // Of two as large as each other, overview mode's own is drawn
  if (first === mine ? area(drawn.result) <= second.least : area(drawn.result) < second.least) return drawn;
  // Counted by itself, so that it is tried again for its labels (DD-066) as if it were made alone
  const more: Effort = { ...effort, passes: 0, work: 0, maxWork: effort.maxWork - effort.work };
  let rival: Draft;
  try {
    rival = layoutTitled(input, second.options, more, second.plan);
  } catch (e) {
    // The work allowed is used up (DD-073): the drawing that is there is the one
    if (isWorkLimitError(e)) return drawn;
    throw e;
  } finally {
    effort.passes += more.passes;
    effort.work += more.work;
  }
  const [ours, documents] = first === mine ? [drawn, rival] : [rival, drawn];
  // A drawing that fits the width asked for is not given up for one that does not
  const fits = (d: Draft): boolean => own.maxWidth === undefined || drawingWidth(d.result) <= own.maxWidth;
  return fits(ours) !== fits(documents) ? (fits(ours) ? ours : documents) : area(ours.result) <= area(documents.result) ? ours : documents;
}

/** The area below which no layout of a plan can come out: its lanes and rows, and the least band of the title. */
function leastArea(input: ParseResult, options: LayoutOptions, plan: Plan): number {
  const horizontal = (options.orientation ?? input.orientation) === "horizontal";
  const { width, height } = plannedSize(plan);
  const [across, down] = horizontal ? [height, width] : [width, height];
  return across * (down + (input.title === undefined ? 0 : titleBand(input.title, Infinity, plan.metrics).title.size));
}

/** Whether two plans of one source size and place everything alike, and so make one drawing. */
function samePlan(input: ParseResult, a: Plan, b: Plan): boolean {
  const shown = (plan: Plan): string => {
    const { m, lanes, nodes } = placeSteps(plan);
    return JSON.stringify([m.rowTops, phaseHeaderSize(m), lanes, nodes]);
  };
  return input.nodes.length > 0 && shown(a) === shown(b);
}

/**
 * Adds the visible title (DD-081) in a band of its own above everything
 * that is drawn: the drawing area reaches further up by the band's height,
 * so nothing else moves, and further right only where one word of the
 * title is wider than the drawing.
 *
 * @param r - The finished layout, in its orientation
 * @param text - The title
 * @param m - Metrics of the options (font size and how text is measured)
 */
function withTitle(r: LayoutResult, text: string, m: Metrics): LayoutResult {
  const { title, width } = titleBand(text, r.width - r.offsetX, m);
  return { ...r, width: r.offsetX + width, offsetY: (r.offsetY ?? 0) - title.size, title };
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

/**
 * Marks arrows whose ends are more than a screen apart (DD-049): they are
 * drawn as connectors, two stubs with tags naming the other end.
 */
function withConnectors(result: LayoutResult): LayoutResult {
  const far = (e: PositionedEdge): boolean =>
    Math.abs(e.to.x - e.from.x) > SCREEN_SPAN_X || Math.abs(e.to.y - e.from.y) > SCREEN_SPAN_Y;
  return { ...result, edges: result.edges.map((e) => (far(e) ? { ...e, connector: true } : e)) };
}

/**
 * Lays out with resolved options, wrapping narrower until the drawing fits
 * `maxWidth` (see {@link layout}).
 */
function layoutFitted(input: ParseResult, options: LayoutOptions, effort: Effort, planned?: Plan): Draft {
  const maxWidth = options.maxWidth;
  const first = layoutOnce(input, options, effort, planned);
  if (maxWidth === undefined || drawingWidth(first.result) <= maxWidth) return first;
  const firstConflicts = effort.conflicts ?? 0;
  // Too wide: wrap text narrower and tighten the lanes, step by step
  const fontSize = options.fontSize ?? DEFAULT_FONT_SIZE;
  const wrap = options.wrapWidth || WRAP_EM * fontSize;
  let best = first;
  // A step that breaks no line differently would draw what is drawn already
  const drawn = new Set([wrappedText(input, options)]);
  for (const ratio of FIT_WRAP_RATIOS) {
    const fitted = { ...options, wrapWidth: Math.max(FIT_MIN_WRAP_EM * fontSize, wrap * ratio), lanePadding: 2 * TRACK_MARGIN };
    const text = wrappedText(input, fitted);
    if (drawn.has(text)) continue;
    drawn.add(text);
    let tighter: Draft;
    try {
      tighter = layoutOnce(input, fitted, effort);
    } catch (e) {
      // The work allowed is used up (DD-073): the narrowest drawing so far that is as free of conflicts as the first is the one
      if (isWorkLimitError(e)) break;
      throw e;
    }
    if (drawingWidth(tighter.result) < drawingWidth(best.result) && (effort.conflicts ?? 0) <= firstConflicts) best = tighter;
    // A drawing that fits but has arrows over each other where the first had
    // fewer is not the one: narrower ones may still come out clean (DD-113)
    if (drawingWidth(tighter.result) <= maxWidth && (effort.conflicts ?? 0) <= firstConflicts) return tighter;
  }
  return best;
}

/**
 * What the wrap width and the lane padding of some options come to: the
 * lines of every step and lane title. Two sets of options that differ only
 * in those and give the same text give the same drawing.
 */
function wrappedText(input: ParseResult, options: LayoutOptions): string {
  const m = withNumbers(resolveMetrics(options), input, options);
  const titles = [...input.lanes.map((l) => l.displayName), ...(input.groups ?? []).map((g) => g.name)];
  return JSON.stringify([m.lanePadding, input.nodes.map((n) => [nodeLines(n, m), noteLines(n, m)]), titles.map((title) => titleLines(title, m)), (input.phases ?? []).map((p) => phaseLines(p.name, m))]);
}

/**
 * Adds the numbers of the steps to the metrics when the diagram is
 * numbered (DD-079): by the option, else by the first line of the source.
 */
function withNumbers(m: Metrics, input: ParseResult, options: LayoutOptions): Metrics {
  return (options.numbered ?? input.numbered) ? { ...m, numbers: stepNumbers(input.nodes) } : m;
}

/** Width of the whole drawing, including anything left of the first lane. */
function drawingWidth(result: LayoutResult): number {
  return result.width - result.offsetX;
}

/**
 * One layout pass with fixed options (see {@link layout}).
 */
function layoutOnce(input: ParseResult, options: LayoutOptions, effort: Effort, plan = planLayout(input, options)): Draft {
  const horizontal = (options.orientation ?? input.orientation) === "horizontal";
  const flow = layoutInFlow(plan, effort);
  return redrawn(flow, (made) => {
    const result = input.legend && input.legend.length > 0 ? { ...made, legend: input.legend } : made;
    return horizontal ? transpose(result) : result;
  });
}

/**
 * Turns a layout made in flow space into horizontal lanes (DD-043): x and y
 * swap, so the flow runs from left to right, lanes become rows, and the
 * header band becomes a column at the left.
 */
function transpose(r: LayoutResult): LayoutResult {
  const point = (p: Point): Point => ({ x: p.y, y: p.x });
  const turn = <T extends Rect>(p: T): T => ({ ...p, x: p.y, y: p.x, width: p.height, height: p.width });
  return {
    ...r,
    lanes: r.lanes.map((l) => ({ ...l, x: 0, width: r.height, y: l.x, height: l.width })),
    nodes: r.nodes.map((n) => ({
      ...n,
      x: n.y,
      y: n.x,
      width: n.height,
      height: n.width,
      ...(n.parts ? { parts: n.parts.map(turn), joins: n.joins!.map(turn) } : {}),
    })),
    edges: r.edges.map((e) => ({
      ...e,
      from: point(e.from),
      to: point(e.to),
      waypoints: e.waypoints.map(point),
      labelBox: e.labelBox && { x: e.labelBox.y, y: e.labelBox.x, width: e.labelBox.height, height: e.labelBox.width },
    })),
    width: r.height,
    height: r.width,
    offsetX: 0,
    offsetY: r.offsetX,
    orientation: "horizontal",
  };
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

/** What is known of a layout before its arrows are routed: the row and the size of every step. */
interface Plan {
  /** The diagram, its lanes in the order in which they are drawn */
  readonly input: ParseResult;
  readonly metrics: Metrics;
  readonly ranks: ReadonlyMap<string, number>;
  readonly backEdges: ReadonlySet<number>;
  readonly packs: ReadonlyMap<string, PackSlot>;
}

/** The lanes and the steps of a plan where its first pass puts them, bars not yet stretched. */
function placeSteps({ input, metrics, ranks, packs }: Plan): { m: Metrics; lanes: PositionedLane[]; nodes: PositionedNode[] } {
  const m = withRowTops(metrics, Math.max(...ranks.values()));
  const lanes = positionLanes(input.lanes, calculateLaneWidths(input.lanes, input.nodes, m, packs), m);
  return { m, lanes, nodes: positionNodes(input.nodes, ranks, lanes, m, packs) };
}

/**
 * The size of a plan's lanes and rows in flow space. The drawing is at
 * least as large: arrows and labels beyond the lanes, and passes with more
 * room, only add to it.
 */
function plannedSize({ input, metrics, ranks, packs }: Plan): { width: number; height: number } {
  const laneWidths = calculateLaneWidths(input.lanes, input.nodes, metrics, packs);
  const width = positionLanes(input.lanes, laneWidths, metrics).reduce((sum, l) => sum + l.width, 0);
  if (input.nodes.length === 0) return { width, height: metrics.headerHeight + metrics.rowHeight };
  const maxRank = Math.max(...ranks.values());
  const m = withRowTops(metrics, maxRank);
  return { width: width + phaseHeaderSize(m), height: Math.max(rowTop(maxRank + 1, m), phasesBottom(m)) };
}

/** Sizes the steps and gives each its row (see {@link layout}), in flow space, where the flow always runs down. */
function planLayout(input: ParseResult, options: LayoutOptions): Plan {
  const horizontal = (options.orientation ?? input.orientation) === "horizontal";
  const parseResult =
    options.laneOrder === "auto" ? withLaneOrder(input, suggestLaneOrder(input)) : input;
  const { lanes, nodes, edges } = parseResult;
  let metrics = withNumbers({ ...resolveMetrics(options), transposed: horizontal }, parseResult, options);
  // Wrapped lane titles make the header taller, and so do the names of groups of lanes (DD-076)
  metrics = withLaneGroups(parseResult.groups, { ...metrics, headerHeight: headerHeightFor(lanes, metrics) });
  if (options.uniform) metrics = { ...metrics, uniformSizes: uniformSizes(nodes, metrics) };

  if (nodes.length === 0) return { input: parseResult, metrics, ranks: new Map(), backEdges: new Set(), packs: new Map() };

  // Assign ranks on the graph without loop-closing edges (DD-014); an arrow
  // back to an earlier phase closes a loop by definition (DD-075)
  const stages = phaseStages(parseResult);
  const backEdges = findBackEdges(nodes, edges, stages);
  const forwardEdges = edges.filter((_, i) => !backEdges.has(i));
  const adjacency = buildAdjacencyList(forwardEdges);
  const predecessors = buildPredecessorList(forwardEdges);
  const side = options.packedGroups === "side" ? new Map<PackGroup, number>() : null;
  const found = findPackGroups(nodes, edges, backEdges, metrics, side !== null);
  const ranks = assignRanksAroundBars(
    nodes,
    adjacency,
    predecessors,
    options.staircase ?? false,
    new Map(lanes.map((l, i) => [l.alias, i])),
    found,
    side,
    stages,
    flowNumbers(nodes, edges)
  );
  // Record each group's side-by-side position (DD-038), and on which side of
  // its step each record stands (DD-074)
  const laneIndex = new Map(lanes.map((l, i) => [l.alias, i]));
  const packs = withRecordSides(
    side ? new Map([...found].map(([id, slot]) => [id, { ...slot, side: side.get(slot.group) ?? 0 }])) : found,
    edges,
    ranks,
    laneIndex,
    new Map(nodes.map((n) => [n.id, n.lane]))
  );
  // The name of a step across vertical lanes wraps at the width of its box
  // as the lanes stand before any retry gives them more room (DD-124)
  if (!horizontal && metrics.wrapEm !== Infinity && !metrics.uniformSizes && nodes.some((n) => n.lanes)) {
    const placed = positionNodes(nodes, ranks, positionLanes(lanes, calculateLaneWidths(lanes, nodes, metrics, packs), metrics), metrics, packs);
    const spanWrapEm = new Map(nodes.flatMap((n, k) => (n.lanes ? [[n.id, spanWrapWidth(n, Math.min(...(placed[k].parts ?? [placed[k]]).map((p) => p.width)), metrics)] as const] : [])));
    metrics = { ...metrics, spanWrapEm };
  }
  // Rows with wrapped (taller) nodes grow; the others keep the row height
  const rowTallest: number[] = [];
  for (const node of nodes) {
    const rank = ranks.get(node.id)!;
    rowTallest[rank] = Math.max(rowTallest[rank] ?? 0, nodeSize(node, metrics).height);
  }
  if (metrics.uniformSizes || options.evenRows) {
    // Uniform mode and even rows (DD-049): every row as tall as the tallest
    const tallest = Math.max(0, ...rowTallest.filter((h) => h !== undefined));
    rowTallest.fill(tallest, 0, Math.max(...ranks.values()) + 1);
  }
  metrics = { ...metrics, rowTallest, phaseRows: phaseRowsOf(parseResult, stages, ranks, metrics) };
  metrics = withLabelRoom(metrics, parseResult, ranks, packs, metrics.uniformSizes !== null || (options.evenRows ?? false));
  return { input: parseResult, metrics, ranks, backEdges, packs };
}

/**
 * Routes a plan in flow space, again with more room while arrows conflict
 * or a label has no place (see {@link layoutOnce}).
 */
function layoutInFlow(plan: Plan, effort: Effort): Draft {
  const { input: parseResult, ranks, backEdges, packs } = plan;
  const { lanes, nodes } = parseResult;
  let { metrics } = plan;

  // Handle empty diagram
  if (nodes.length === 0) {
    const laneWidths = calculateLaneWidths(lanes, nodes, metrics);
    const positionedLanes = positionLanes(lanes, laneWidths, metrics);
    const totalWidth = positionedLanes.reduce((sum, l) => sum + l.width, 0);
    const result: LayoutResult = {
      lanes: positionedLanes,
      nodes: [],
      edges: [],
      width: totalWidth,
      height: metrics.headerHeight + metrics.rowHeight,
      offsetX: 0,
      headerHeight: metrics.headerHeight,
      fontSize: metrics.fontSize,
      labelFontSize: metrics.labelFontSize,
      lineHeight: metrics.lineHeight,
      ...(metrics.laneGroups.length > 0 ? { laneGroups: positionLaneGroups(positionedLanes, metrics), laneGroupHeaderSize: metrics.groupHeader } : {}),
    };
    return { result, evened: () => result };
  }

  /** A pass, within the work that is left; a pass that is cut short took all of it */
  const pass = (m: Metrics): Pass => {
    const allowed = effort.maxWork - effort.work;
    try {
      const made = layoutWithMetrics(parseResult, ranks, backEdges, m, packs, allowed);
      effort.passes++;
      effort.work += made.work;
      return made;
    } catch (e) {
      if (isWorkLimitError(e)) effort.work += allowed;
      throw e;
    }
  };
  let attempt = pass(metrics);
  for (let i = 1; i < (attempt.conflicts > 0 ? MAX_CONFLICT_ATTEMPTS : MAX_ROUTING_ATTEMPTS) && attempt.score > 0; i++) {
    // For a label, more room is tried only while the drawing has cost little (DD-066)
    if (attempt.conflicts === 0 && effort.work >= effort.labelRetryWork) break;
    metrics = {
      ...metrics,
      lanePadding: metrics.lanePadding + LANE_PADDING_STEP,
      rowHeight: metrics.rowHeight + ROW_HEIGHT_STEP,
    };
    let wider: Pass;
    try {
      wider = pass(metrics);
    } catch (e) {
      // The work allowed is used up (DD-073): the best drawing so far is the one
      if (isWorkLimitError(e)) break;
      throw e;
    }
    // Keep the best attempt; more room may only help after a few steps
    if (wider.score < attempt.score) attempt = wider;
  }
  effort.conflicts = attempt.conflicts;
  return attempt;
}
