/**
 * Anchors between a diagram's text and its drawing (DD-055): where each step
 * is written and where it is drawn, so an editor and a preview can stay in
 * step. A line in the editor becomes a scroll position in the preview, and
 * back, through a piecewise linear map between anchors, as in the scroll
 * sync of an earlier prototype.
 *
 * A map needs positions that grow with the lines, but a diagram is drawn in
 * two dimensions: a step written later may be drawn higher. Anchors that
 * would run backwards are left out, keeping the longest run in order rather
 * than the first one found, so one step drawn low early on does not drop
 * all the steps after it. Steps are placed by the row they are drawn in,
 * not by their own shapes, so steps side by side never run backwards.
 *
 * The module imports nothing at run time, so preview scripts can include it.
 */

import type { LayoutResult, SourceLocations } from "./types.js";

/** A line that writes a step, at the first step written on it, where it is drawn. */
export interface LineAnchor {
  /** 1-indexed source line */
  readonly line: number;
  /** Node ID, "ALIAS:Name" */
  readonly id: string;
  /** The step's box in drawing coordinates: left and top edges, width, height */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** Top of the row the step is drawn in, from {@link rowStarts}: where to scroll to */
  readonly rowTop: number;
}

/** A step's extent along a scroll axis. */
export interface Extent {
  readonly start: number;
  readonly end: number;
}

/** A point of a {@link LineMap}: a source line and a scroll position. */
export interface LinePoint {
  readonly line: number;
  readonly position: number;
}

/** A piecewise linear map between source lines and scroll positions. */
export interface LineMap {
  /** Lines and positions, both never decreasing */
  readonly points: readonly LinePoint[];
}

/** A place where a step is written, by its name or by its id alone (DD-130) */
export interface StepPlace {
  readonly id: string;
  readonly line: number;
  readonly column: number;
}

/** Every place a step is written, in source order: the names and the ids alone of `locate(source)` */
export function stepPlaces({ mentions, idMentions = [] }: SourceLocations): readonly StepPlace[] {
  if (idMentions.length === 0) return mentions;
  return [...mentions, ...idMentions].sort((a, b) => a.line - b.line || a.column - b.column);
}

/**
 * The anchors of a laid-out diagram: one per line that writes a step, at
 * the first step written on it (also when it was written before: a line
 * that only connects earlier steps is still where the reader is), in
 * source order.
 *
 * @param places - Where the diagram's lanes and steps are written (`locate(source)`)
 * @param result - The diagram's layout
 * @returns Anchors in source order
 */
export function lineAnchors(places: SourceLocations, result: LayoutResult): LineAnchor[] {
  const tops = rowStarts(result.nodes.map((n) => ({ start: n.y - n.height / 2, end: n.y + n.height / 2 })));
  const byId = new Map(result.nodes.map((n, i) => [n.id, { node: n, rowTop: tops[i] }]));
  const anchors: LineAnchor[] = [];
  const seen = new Set<number>();
  for (const place of stepPlaces(places)) {
    const drawn = byId.get(place.id);
    if (!drawn || seen.has(place.line)) continue;
    seen.add(place.line);
    const { node, rowTop } = drawn;
    anchors.push({ line: place.line, id: place.id, x: node.x - node.width / 2, y: node.y - node.height / 2, width: node.width, height: node.height, rowTop });
  }
  return anchors;
}

/**
 * Where the row of each step starts along a scroll axis: the smallest start
 * of the steps centered within one unit of it. Steps drawn side by side
 * share a row though their shapes differ (a decision is taller than the box
 * next to it, and so starts higher), so anchors placed by rows keep both in
 * order, and a line scrolled to shows its whole row.
 *
 * An extent whose center is no finite number (one without an end) is in no
 * row: it is skipped, and its start is `NaN`, which {@link lineMap} drops.
 *
 * @param extents - Where the steps start and end along the axis
 * @returns The start of each step's row, in the same order; `NaN` for an extent that is in no row
 */
export function rowStarts(extents: readonly Extent[]): number[] {
  const center = (e: Extent): number => (e.start + e.end) / 2;
  const order = extents.map((_, i) => i).filter((i) => Number.isFinite(center(extents[i]))).sort((a, b) => center(extents[a]) - center(extents[b]));
  const starts: number[] = new Array<number>(extents.length).fill(NaN);
  for (let i = 0; i < order.length; ) {
    // A row: the steps centered within one unit of its first one
    let j = i;
    let start = Infinity;
    while (j < order.length && center(extents[order[j]]) - center(extents[order[i]]) < 1) start = Math.min(start, extents[order[j++]].start);
    for (let k = i; k < j; k++) starts[order[k]] = start;
    i = j;
  }
  return starts;
}

/**
 * The longest run of anchors, in their given order, whose positions never
 * decrease (equal positions are kept). Of runs as long, the one whose
 * positions stay lowest. An anchor whose position is no finite number (as
 * {@link rowStarts} gives for a step in no row) is left out.
 *
 * @param anchors - Anchors in source order
 * @param position - The position of an anchor along the scroll axis
 * @returns The run, in the same order
 */
export function increasingAnchors<T>(anchors: readonly T[], position: (anchor: T) => number): T[] {
  // Patience sorting: tails[k] is the smallest end of a run of length k + 1
  const tails: number[] = [];
  const tailIndex: number[] = [];
  const previous: number[] = [];
  anchors.forEach((anchor, i) => {
    const p = position(anchor);
    if (!Number.isFinite(p)) return;
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] <= p) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = p;
    tailIndex[lo] = i;
    previous[i] = lo > 0 ? tailIndex[lo - 1] : -1;
  });
  const run: T[] = [];
  for (let i = tails.length > 0 ? tailIndex[tails.length - 1] : -1; i >= 0; i = previous[i]) run.unshift(anchors[i]);
  return run;
}

/**
 * Builds a map from points, starting at line 0, position 0, and ending at
 * the last line and the largest position. Points out of order are dropped;
 * positions are kept between 0 and the largest one.
 *
 * @param points - Lines and positions, best already in order ({@link increasingAnchors})
 * @param last - The last line and the largest scroll position
 * @returns The map
 */
export function lineMap(points: readonly LinePoint[], last: LinePoint): LineMap {
  const max = Math.max(0, last.position);
  const kept: LinePoint[] = [{ line: 0, position: 0 }];
  for (const p of [...points].sort((a, b) => a.line - b.line)) {
    const position = Math.max(0, Math.min(max, p.position));
    const top = kept[kept.length - 1];
    if (p.line > top.line && position >= top.position) kept.push({ line: p.line, position });
  }
  const top = kept[kept.length - 1];
  if (last.line > top.line) kept.push({ line: last.line, position: max });
  return { points: kept };
}

/**
 * The scroll position for a source line (fractions allowed).
 *
 * @param map - A {@link lineMap}
 * @param line - Source line
 * @returns Scroll position
 */
export function positionOfLine(map: LineMap, line: number): number {
  const p = map.points;
  if (line <= p[0].line) return p[0].position;
  if (line >= p[p.length - 1].line) return p[p.length - 1].position;
  let i = 0;
  while (p[i + 1].line <= line) i++;
  const t = (line - p[i].line) / (p[i + 1].line - p[i].line);
  return p[i].position + t * (p[i + 1].position - p[i].position);
}

/**
 * The source line for a scroll position: where several lines share the
 * position, the first of them.
 *
 * @param map - A {@link lineMap}
 * @param position - Scroll position
 * @returns Source line, with a fraction between points
 */
export function lineOfPosition(map: LineMap, position: number): number {
  const p = map.points;
  if (position <= p[0].position) return p[0].line;
  if (position >= p[p.length - 1].position) {
    let i = p.length - 1;
    while (i > 0 && p[i - 1].position === p[i].position) i--;
    return p[i].line;
  }
  let i = 0;
  while (p[i + 1].position <= position) i++;
  while (i > 0 && p[i - 1].position === p[i].position && p[i].position === position) i--;
  const span = p[i + 1].position - p[i].position;
  return span > 0 ? p[i].line + ((position - p[i].position) / span) * (p[i + 1].line - p[i].line) : p[i].line;
}
