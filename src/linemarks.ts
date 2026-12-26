/**
 * Marks that tell joins from crossings (DD-048): junction dots where one
 * arrow's line joins or leaves another one's, and gaps where lines cross.
 * At a crossing the less important line gets the gap (a loop-back before
 * the main flow); between equals, the line across the flow does. A dashed
 * line that keeps its line through a crossing gets a short solid patch, so
 * the crossing does not fall into a gap of its dash pattern.
 *
 * Pure geometry on positioned edges; the renderer draws the result.
 */

import type { Point, PositionedEdge, Rect } from "./types.js";

/** Half width of the gap a line leaves where another line crosses it */
export const CROSSING_GAP = 5;

/** No junction dot this close to an arrow's tip (its arrowhead is 10 px long) */
const JUNCTION_TIP_CLEARANCE = 16;

/** Gaps and patches of one diagram. */
export interface LineMarks {
  /** Per edge, per segment (between consecutive points): gap centers along the segment */
  readonly gaps: readonly (readonly number[])[][];
  /** Short solid pieces drawn over dashed lines where they cross (start and end) */
  readonly patches: readonly (readonly [Point, Point])[];
  /** Points where an arrow's line joins or leaves another arrow's line */
  readonly junctions: readonly Point[];
}

/** A straight piece of an edge. */
interface Segment {
  readonly edge: number;
  readonly index: number;
  readonly a: Point;
  readonly b: Point;
  /** Coordinate that stays the same (y of a horizontal segment, x of a vertical one) */
  readonly at: number;
  readonly lo: number;
  readonly hi: number;
}

/**
 * Importance of an edge at crossings: dotted lines and dashed loop-backs
 * rank below solid lines, thick lines above them
 */
function rank(edge: PositionedEdge): number {
  if (edge.line === "thick") return 2;
  return broken(edge) ? 0 : 1;
}

/** Lines drawn with gaps of their own: dotted ones, and plain arrows that loop back (dashed) */
function broken(edge: PositionedEdge): boolean {
  return edge.line === "dotted" || (edge.loop && (edge.line ?? "solid") === "solid" && (edge.heads ?? "end") === "end");
}

function pointsOf(edge: PositionedEdge): Point[] {
  return [edge.from, ...edge.waypoints, edge.to];
}

/**
 * Computes crossing gaps, patches, and junction dots.
 *
 * @param edges - Positioned edges
 * @param horizontalFlow - The flow runs left to right (horizontal lanes, DD-043)
 * @returns Marks per edge and for the diagram
 */
export function lineMarks(edges: readonly PositionedEdge[], horizontalFlow: boolean): LineMarks {
  const horizontals: Segment[] = [];
  const verticals: Segment[] = [];
  const gaps: number[][][] = edges.map((e) => pointsOf(e).slice(1).map(() => []));
  edges.forEach((edge, i) => {
    const pts = pointsOf(edge);
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1];
      const b = pts[k];
      if (a.y === b.y && a.x !== b.x) {
        horizontals.push({ edge: i, index: k - 1, a, b, at: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
      } else if (a.x === b.x && a.y !== b.y) {
        verticals.push({ edge: i, index: k - 1, a, b, at: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) });
      }
    }
  });

  // Crossings: verticals sorted by x, so each horizontal finds its range fast
  const patches: [Point, Point][] = [];
  const byX = [...verticals].sort((p, q) => p.at - q.at);
  const firstAtLeast = (x: number): number => {
    let lo = 0;
    let hi = byX.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (byX[mid].at < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const seen = new Set<string>();
  for (const h of horizontals) {
    for (let k = firstAtLeast(h.lo + 1); k < byX.length && byX[k].at < h.hi - 1; k++) {
      const v = byX[k];
      if (v.edge === h.edge || h.at <= v.lo + 1 || h.at >= v.hi - 1) continue;
      // Several edges may share one line: mark each line pair once per point
      const key = `${h.edge}|${v.edge}|${v.at}|${h.at}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const hRank = rank(edges[h.edge]);
      const vRank = rank(edges[v.edge]);
      const horizontalYields = hRank !== vRank ? hRank < vRank : !horizontalFlow;
      const loser = horizontalYields ? h : v;
      const winner = horizontalYields ? v : h;
      gaps[loser.edge][loser.index].push(horizontalYields ? v.at : h.at);
      if (broken(edges[winner.edge])) {
        const d = CROSSING_GAP + 2;
        patches.push(
          horizontalYields
            ? [{ x: v.at, y: h.at - d }, { x: v.at, y: h.at + d }]
            : [{ x: v.at - d, y: h.at }, { x: v.at + d, y: h.at }]
        );
      }
    }
  }
  return { gaps, patches, junctions: junctions(edges, horizontals, verticals) };
}

/**
 * The number of crossings that a reader counts in the drawing (DD-132): the
 * points where the marks above leave a gap. Arrows that share a line are
 * one line there, so a trunk that is crossed once counts once; an arrow
 * drawn as two stubs (the screen mode, DD-049) crosses nothing.
 *
 * @param edges - Positioned edges of a layout
 * @returns The number of points at which lines cross
 */
export function crossingCount(edges: readonly PositionedEdge[]): number {
  const drawn = edges.filter((edge) => !edge.connector);
  const at = new Set<string>();
  // Which of two lines yields depends on the direction of the flow, where they cross does not
  lineMarks(drawn, false).gaps.forEach((segments, i) => {
    const points = pointsOf(drawn[i]);
    segments.forEach((gaps, k) => {
      const a = points[k];
      for (const c of gaps) at.add(a.y === points[k + 1].y ? `${c},${a.y}` : `${a.x},${c}`);
    });
  });
  return at.size;
}

/**
 * Finds where an arrow's line joins or leaves another arrow's line. At each
 * bend or end point P, every path through P runs off in one or two
 * directions. Two paths that share a direction at P but not all of them part
 * or meet there: a junction. Paths with the same directions run together
 * (or merge into one entry point at a node); paths with no direction in
 * common only cross or touch.
 */
function junctions(edges: readonly PositionedEdge[], horizontals: readonly Segment[], verticals: readonly Segment[]): Point[] {
  const index = (list: readonly Segment[]): Map<number, Segment[]> => {
    const map = new Map<number, Segment[]>();
    for (const s of list) {
      const group = map.get(s.at);
      if (group) group.push(s);
      else map.set(s.at, [s]);
    }
    return map;
  };
  const byY = index(horizontals);
  const byX = index(verticals);
  const result: Point[] = [];
  const done = new Set<string>();
  edges.forEach((edge) => {
    for (const p of pointsOf(edge)) {
      const key = `${p.x},${p.y}`;
      if (done.has(key)) continue;
      done.add(key);
      // Directions in which each path runs off from p: right, down, left, up
      const directions = new Map<number, Set<string>>();
      const add = (e: number, d: string): void => {
        const set = directions.get(e);
        if (set) set.add(d);
        else directions.set(e, new Set([d]));
      };
      for (const s of byY.get(p.y) ?? []) {
        if (p.x < s.lo || p.x > s.hi) continue;
        if (p.x < s.hi) add(s.edge, "r");
        if (p.x > s.lo) add(s.edge, "l");
      }
      for (const s of byX.get(p.x) ?? []) {
        if (p.y < s.lo || p.y > s.hi) continue;
        if (p.y < s.hi) add(s.edge, "d");
        if (p.y > s.lo) add(s.edge, "u");
      }
      const sets = [...directions.values()];
      let junction = false;
      for (let i = 0; i < sets.length && !junction; i++) {
        for (let j = i + 1; j < sets.length && !junction; j++) {
          const shared = [...sets[i]].some((d) => sets[j].has(d));
          const same = sets[i].size === sets[j].size && shared && [...sets[i]].every((d) => sets[j].has(d));
          junction = shared && !same;
        }
      }
      // Right before an arrowhead the lines visibly meet in it; a dot would crowd it
      const nearTip = [...directions.keys()].some((e) => Math.abs(edges[e].to.x - p.x) + Math.abs(edges[e].to.y - p.y) < JUNCTION_TIP_CLEARANCE);
      if (junction && !nearTip) result.push(p);
    }
  });
  return result;
}

/** Half width of the gap a tie leaves where an arrow crosses it: one more than between arrows, as two thin lines beside an arrow 1.5 wide look cramped at {@link CROSSING_GAP} */
const TIE_GAP = CROSSING_GAP + 1;

/**
 * The pieces of the tie between two boxes of a step across lanes that are
 * not neighbours (DD-124): two thin lines 5 apart along the middle of the
 * stretch that joins them, each on the middle of a row (or column) of
 * pixels. The tie ranks below every arrow, so both its lines leave a gap
 * where an arrow's line crosses them; an arrow never yields to a tie.
 *
 * @param join - The stretch between the two boxes
 * @param across - The boxes stand side by side (vertical lanes)
 * @param edges - Positioned edges
 * @returns The straight pieces of both lines, start and end
 */
export function tiePieces(join: Rect, across: boolean, edges: readonly PositionedEdge[]): [Point, Point][] {
  const [lo, hi, mid] = across ? [join.x, join.x + join.width, join.y + join.height / 2] : [join.y, join.y + join.height, join.x + join.width / 2];
  const first = Math.floor(mid - 2.5) + 0.5;
  const cuts: [number, number][] = [];
  for (const edge of edges) {
    const points = pointsOf(edge);
    for (let k = 1; k < points.length; k++) {
      const [a, b] = [points[k - 1], points[k]];
      const [along, at0, at1] = across ? [a.x, a.y, b.y] : [a.y, a.x, b.x];
      if ((across ? a.x !== b.x : a.y !== b.y) || along <= lo || along >= hi) continue;
      if (Math.min(at0, at1) < first + 5 && Math.max(at0, at1) > first) cuts.push([along - TIE_GAP, along + TIE_GAP]);
    }
  }
  cuts.sort((p, q) => p[0] - q[0]);
  const pieces: [Point, Point][] = [];
  for (const at of [first, first + 5]) {
    const point = (u: number): Point => (across ? { x: u, y: at } : { x: at, y: u });
    let from = lo;
    for (const [c0, c1] of cuts) {
      if (c0 > from) pieces.push([point(from), point(c0)]);
      from = Math.max(from, c1);
    }
    if (from < hi) pieces.push([point(from), point(hi)]);
  }
  return pieces;
}
