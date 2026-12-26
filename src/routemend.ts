/**
 * The second search of a route (DD-095): an arrow whose route crosses a
 * routed arrow twice, or runs close against one in the opposite direction,
 * has the stretches of its route where it does so searched once more, at a
 * higher price for crossing exactly those arrows and for running beside
 * them, before the route is recorded. Only the arrows concerned are
 * searched again, and nothing that is recorded has to be undone.
 *
 * Used by router.ts; uses the grid (routegrid.ts) and the search
 * (routesearch.ts).
 */

import type { Point, PositionedNode } from "./types.js";
import { DX, DY } from "./routegrid.js";
import type { RouterInput, Dir, Grid, Occupancy, Anchor } from "./routegrid.js";
import { searchRoute, sharable } from "./routesearch.js";
import type { Foe, SearchResult, SearchBuffers, Window } from "./routesearch.js";

/** What the second search of a route needs of the routing (router.ts keeps it). */
export interface Mending {
  readonly input: RouterInput;
  readonly nodeMap: ReadonlyMap<string, PositionedNode>;
  /** Position of each node in `input.nodes`: its number as an owner on the grid */
  readonly nodeIndex: ReadonlyMap<string, number>;
  readonly grid: Grid;
  readonly occ: Occupancy;
  /** The line of each arrow, by its index, once it is routed */
  readonly routes: readonly (Point[] | undefined)[];
  readonly buffers: SearchBuffers;
  /** The arrows of each merge group (`group|` and its key) and fan-out bundle (`bundle|`), in order */
  readonly members: ReadonlyMap<string, readonly number[]>;
  /** Steps of the search taken by first searches and by second searches */
  readonly steps: { first: number; again: number };
}

/**
 * Removes points that lie on a straight line between their neighbours.
 *
 * @param points - A polyline
 * @returns The polyline without repeated points and points in line
 */
export function simplify(points: readonly Point[]): Point[] {
  const result: Point[] = [];
  for (const p of points) {
    const n = result.length;
    if (n > 0 && result[n - 1].x === p.x && result[n - 1].y === p.y) continue;
    if (n >= 2) {
      const a = result[n - 2];
      const b = result[n - 1];
      if ((a.x === b.x && b.x === p.x) || (a.y === b.y && b.y === p.y)) {
        result[n - 1] = p;
        continue;
      }
    }
    result.push(p);
  }
  return result;
}

/**
 * The line of a found route in pixels: from its source port over the grid
 * to its target port, without points between two in line.
 *
 * @param grid - Routing grid
 * @param result - The found route
 * @returns The polyline
 */
export function drawnRoute(grid: Grid, result: SearchResult): Point[] {
  const nx = grid.xs.length;
  return simplify([
    result.source.port.point,
    ...result.points.map((idx) => ({ x: grid.xs[idx % nx], y: grid.ys[Math.floor(idx / nx)] })),
    result.target.port.point,
  ]);
}

/** Lines closer than this run close beside each other (as tools/readability.mjs counts them) */
export const CLOSE_RUN_GAP = 16;

/** Lines that run close for this long in opposite directions run against each other */
export const CLOSE_RUN_LENGTH = 40;

/** A climb against the flow from this many pixels up (as tools/readability.mjs counts `climbs`) */
const CLIMB = 12;

/** A step aside is narrower than this (as tools/readability.mjs counts `stepsAside`) */
const ASIDE = 24;

/**
 * A second search may take this many times the steps of the first (DD-095):
 * it looks at a stretch of the route only, and gives up rather than grow
 */
const AGAIN_STEPS = 2;

/**
 * Second searches may take this share of the steps that first searches
 * have taken so far (DD-095), so that a dense drawing does not take much
 * longer for them
 */
const AGAIN_SHARE = 0.05;

/** Steps that second searches may take in any drawing, beyond their share (DD-095) */
const AGAIN_FREE = 20_000;

/** At most this many stretches of one route are searched again (DD-095) */
const AGAIN_TRIES = 3;

/** Grid points of the route on either side of the stretch to mend that a second search may change (DD-095) */
const AGAIN_STRETCH = 8;

/** Extra grid lines around that stretch that a second search may use (DD-095) */
const AGAIN_MARGIN = 8;

/**
 * How often a line steps aside: leaves its track by less than ASIDE, runs
 * along, and comes back onto the track, which goes on the same way.
 *
 * @param line - The polyline
 * @returns The count
 */
function stepsAside(line: readonly Point[]): number {
  let count = 0;
  const way = (p: Point, q: Point, along: "x" | "y"): number => Math.sign(q[along] - p[along]);
  for (let k = 2; k + 3 < line.length; k++) {
    // The pieces line[k-1]..line[k] (out), line[k]..line[k+1] (along), line[k+1]..line[k+2] (back)
    const [a, b, c, d] = [line[k - 1], line[k], line[k + 1], line[k + 2]];
    const across = a.x === b.x ? "y" : "x";
    const along = across === "y" ? "x" : "y";
    const out = b[across] - a[across];
    const back = d[across] - c[across];
    const onward = way(line[k - 2], line[k - 1], along) === way(b, c, along) && way(line[k + 2], line[k + 3], along) === way(b, c, along);
    if (onward && Math.abs(out) < ASIDE && Math.abs(back) < ASIDE && Math.sign(out) === -Math.sign(back)) count++;
  }
  return count;
}

/**
 * Where a found route may wrong routed arrows, as the grid tells quickly
 * (DD-095): the owners whose lines it passes over twice, or beside whose
 * lines it runs close for CLOSE_RUN_LENGTH or more, each with the stretch
 * of the route (first and last grid point) where it does so. Most routes
 * have none, and nothing more is looked at for them.
 *
 * @param r - The routing
 * @param points - The route's grid points
 * @returns The stretch per owner
 */
function suspects(r: Mending, points: readonly number[]): Map<number, [number, number]> {
  const { grid, occ } = r;
  const nx = grid.xs.length;
  const crossed = new Map<number, [number, number]>();
  const beside = new Map<number, [number, number, number]>();
  const found = new Map<number, [number, number]>();
  const run = (owner: number, k: number, length: number): void => {
    if (owner < 0) return;
    const known = beside.get(owner);
    const stretch: [number, number, number] = known ? [known[0], k + 1, known[2] + length] : [k, k + 1, length];
    beside.set(owner, stretch);
    if (stretch[2] >= CLOSE_RUN_LENGTH) found.set(owner, [Math.min(stretch[0], found.get(owner)?.[0] ?? Infinity), Math.max(stretch[1], found.get(owner)?.[1] ?? -1)]);
  };
  for (let k = 0; k < points.length; k++) {
    const idx = points[k];
    const i = idx % nx;
    const j = (idx - i) / nx;
    if (k > 0 && k + 1 < points.length) {
      // Straight through, over a line across
      const horizontal = Math.floor(points[k - 1] / nx) === j && Math.floor(points[k + 1] / nx) === j;
      const vertical = points[k - 1] % nx === i && points[k + 1] % nx === i;
      const owner = horizontal ? occ.vPass[idx] : vertical ? occ.hPass[idx] : -1;
      if (owner >= 0) {
        const known = crossed.get(owner);
        if (known) {
          known[1] = k;
          found.set(owner, [Math.min(known[0], found.get(owner)?.[0] ?? Infinity), Math.max(k, found.get(owner)?.[1] ?? -1)]);
        } else crossed.set(owner, [k, k]);
      }
    }
    if (k + 1 < points.length) {
      const next = points[k + 1];
      if (Math.floor(next / nx) === j) {
        const seg = j * nx + Math.min(i, next % nx);
        const close = grid.closeY[j];
        const length = Math.abs(grid.xs[next % nx] - grid.xs[i]);
        if (close & 1) run(occ.hSeg[seg - nx], k, length);
        if (close & 2) run(occ.hSeg[seg + nx], k, length);
      } else {
        const seg = Math.min(j, Math.floor(next / nx)) * nx + i;
        const close = grid.closeX[i];
        const length = Math.abs(grid.ys[Math.floor(next / nx)] - grid.ys[j]);
        if (close & 1) run(occ.vSeg[seg - 1], k, length);
        if (close & 2) run(occ.vSeg[seg + 1], k, length);
      }
    }
  }
  return found;
}

/** At most this many arrows of one trunk are looked at for faults (DD-095) */
const TRUNK_ARROWS = 16;

/**
 * The routed arrows that an owner on the grid stands for: the arrow
 * itself, or (at most TRUNK_ARROWS of) the arrows of the merge group or
 * fan-out bundle whose trunk it is (DD-061).
 *
 * @param r - The routing
 * @param owner - The owner
 * @returns Arrow indices
 */
function arrowsOf(r: Mending, owner: number): number[] {
  const { occ, routes } = r;
  if (owner < r.input.edges.length) return routes[owner] === undefined ? [] : [owner];
  const bundle = occ.bundle[owner];
  const members = (bundle !== null ? r.members.get(`bundle|${bundle}`) : r.members.get(`group|${occ.group[owner]}`)) ?? [];
  const arrows: number[] = [];
  for (const k of members) {
    if (routes[k] === undefined) continue;
    arrows.push(k);
    if (arrows.length === TRUNK_ARROWS) break;
  }
  return arrows;
}

/** What a line does to some routed arrows and how it is drawn itself (DD-095). */
interface LineFaults {
  /** Arrows it crosses twice or more, plus pieces of arrows it runs close against the other way */
  readonly pairs: number;
  /** The arrows of `pairs` */
  readonly wronged: readonly number[];
  /** Its crossings of arrows that have a step in common with it */
  readonly kin: number;
  /** Whether it climbs against the flow, and how often it steps aside */
  readonly climbs: boolean;
  readonly asides: number;
}

/**
 * What a line does to some routed arrows (DD-095): which of them it crosses
 * twice or more, and against which it runs close in the opposite direction
 * (closer than CLOSE_RUN_GAP for CLOSE_RUN_LENGTH or more), as
 * tools/readability.mjs counts `doubleCrossings` and `opposite`; its
 * crossings of those of them that have a step in common with it; its
 * climbs, and its steps aside.
 *
 * @param r - The routing
 * @param index - The arrow the line belongs to
 * @param line - Its polyline
 * @param arrows - The routed arrows to look at
 * @returns Its faults
 */
function lineFaults(r: Mending, index: number, line: readonly Point[], arrows: readonly number[]): LineFaults {
  const edge = r.input.edges[index];
  let pairs = 0;
  let kin = 0;
  const wronged: number[] = [];
  for (const k of arrows) {
    // The arrows looked at are routed ones (see arrowsOf)
    const other = r.routes[k]!;
    let crossings = 0;
    let against = 0;
    for (let s = 0; s + 1 < line.length; s++) {
      const a = line[s];
      const c = line[s + 1];
      const horizontal = a.y === c.y;
      const lo = horizontal ? Math.min(a.x, c.x) : Math.min(a.y, c.y);
      const hi = horizontal ? Math.max(a.x, c.x) : Math.max(a.y, c.y);
      const across = horizontal ? a.y : a.x;
      const way = horizontal ? Math.sign(c.x - a.x) : Math.sign(c.y - a.y);
      for (let t = 0; t + 1 < other.length; t++) {
        const p = other[t];
        const q = other[t + 1];
        if (horizontal !== (p.y === q.y)) {
          // A crossing inside both pieces, not at their ends
          const at = horizontal ? p.x : p.y;
          const plo = horizontal ? Math.min(p.y, q.y) : Math.min(p.x, q.x);
          const phi = horizontal ? Math.max(p.y, q.y) : Math.max(p.x, q.x);
          if (at > lo + 0.5 && at < hi - 0.5 && across > plo + 0.5 && across < phi - 0.5) crossings++;
          continue;
        }
        const gap = Math.abs(across - (horizontal ? p.y : p.x));
        if (gap === 0 || gap >= CLOSE_RUN_GAP) continue;
        const w1 = horizontal ? p.x : p.y;
        const w2 = horizontal ? q.x : q.y;
        if (way === Math.sign(w2 - w1)) continue;
        if (Math.min(hi, Math.max(w1, w2)) - Math.max(lo, Math.min(w1, w2)) >= CLOSE_RUN_LENGTH) against++;
      }
    }
    const o = r.input.edges[k];
    if (o.from === edge.from || o.from === edge.to || o.to === edge.from || o.to === edge.to) kin += crossings;
    pairs += (crossings >= 2 ? 1 : 0) + against;
    if (crossings >= 2 || against > 0) wronged.push(k);
  }
  const loop = edge.loop === true || edge.from === edge.to;
  const climbs = !loop && line.some((p, k) => k > 0 && line[k - 1].y - p.y >= CLIMB);
  return { pairs, wronged, kin, climbs, asides: stepsAside(line) };
}

/** A crossing this close to an arrowhead is at the head (as tools/readability.mjs counts `headCrossings`) */
const HEAD = 16;

/**
 * Crossings at arrowheads that a line has with all routed arrows (DD-095):
 * of its last piece near its own head, and of the last pieces of the others
 * near theirs. Asked only of a mended route that is better in everything
 * else, and of the route it would replace.
 *
 * @param r - The routing
 * @param index - The arrow the line belongs to
 * @param line - Its polyline
 * @returns The count
 */
function headCrossings(r: Mending, index: number, line: readonly Point[]): number {
  const headed = (k: number): boolean => (r.input.edges[k].kind?.split("|")[1] ?? "end") !== "none";
  /** Where a piece crosses another inside both, or null */
  const crossing = (a: Point, b: Point, c: Point, d: Point): Point | null => {
    if ((a.y === b.y) === (c.y === d.y)) return null;
    const [h1, h2, v1, v2] = a.y === b.y ? [a, b, c, d] : [c, d, a, b];
    const inside = v1.x > Math.min(h1.x, h2.x) + 0.5 && v1.x < Math.max(h1.x, h2.x) - 0.5 && h1.y > Math.min(v1.y, v2.y) + 0.5 && h1.y < Math.max(v1.y, v2.y) - 0.5;
    return inside ? { x: v1.x, y: h1.y } : null;
  };
  /** Crossings of the last piece of `e` near its head by the pieces of `f` */
  const atHead = (e: readonly Point[], f: readonly Point[]): number => {
    const head = e[e.length - 1];
    const before = e[e.length - 2];
    let count = 0;
    for (let t = 0; t + 1 < f.length; t++) {
      const at = crossing(before, head, f[t], f[t + 1]);
      if (at && Math.abs(at.x - head.x) + Math.abs(at.y - head.y) < HEAD) count++;
    }
    return count;
  };
  let count = 0;
  r.routes.forEach((other, k) => {
    if (other === undefined || k === index) return;
    if (headed(index)) count += atHead(line, other);
    if (headed(k)) count += atHead(other, line);
  });
  return count;
}

/**
 * Searches stretches of an arrow's route once more when the route wrongs
 * routed arrows (DD-095): crosses one of them twice, or runs close against
 * one in the opposite direction. The grid tells first where the route may
 * do so ({@link suspects}); the lines tell whether it does
 * ({@link lineFaults}). The stretches over which it wrongs an owner on the
 * grid that stands for those arrows are mended shortest first, at most
 * AGAIN_TRIES of them, until one is ({@link mendStretch}).
 *
 * @param r - The routing
 * @param index - The arrow
 * @param first - The route of the first search
 * @param firstSteps - The steps the first search took
 * @returns The route to commit
 */
export function searchAgain(r: Mending, index: number, first: SearchResult, firstSteps: number): SearchResult {
  const { occ, grid } = r;
  const stretches = suspects(r, first.points);
  if (stretches.size === 0) return first;
  const arrowSet = new Set<number>();
  for (const owner of stretches.keys()) for (const k of arrowsOf(r, owner)) if (k !== index) arrowSet.add(k);
  const line = drawnRoute(grid, first);
  const before = lineFaults(r, index, line, [...arrowSet].sort((x, y) => x - y));
  if (before.wronged.length === 0) return first;
  // The owners that stand for the wronged arrows: the arrows and their trunks
  const wronged = new Uint8Array(occ.group.length + 1);
  for (const k of before.wronged) {
    wronged[k + 1] = 1;
    for (const key of [`group|${occ.group[k]}`, `bundle|${occ.bundle[k]}`]) {
      const trunk = occ.trunks.get(key);
      if (trunk !== undefined) wronged[trunk + 1] = 1;
    }
  }
  const order = [...stretches]
    .filter(([owner]) => wronged[owner + 1])
    .map(([, stretch]) => stretch)
    .sort((x, y) => x[1] - x[0] - (y[1] - y[0]) || x[0] - y[0]);
  for (const stretch of order.slice(0, AGAIN_TRIES)) {
    const mended = mendStretch(r, index, first, firstSteps, stretch, wronged, arrowSet, line);
    if (mended !== null) return mended;
  }
  return first;
}

/**
 * Searches one stretch of a route again (DD-095): the stretch, with
 * AGAIN_STRETCH grid points on either side, within AGAIN_MARGIN grid lines
 * of it, at a higher price for crossing the wronged arrows and for running
 * beside them (and beside the trunks they share), in at most AGAIN_STEPS
 * times the steps of the first search and within the share of all steps
 * that second searches have. The mended route is kept when it wrongs fewer
 * arrows and is no worse in anything else that is counted: no conflict,
 * no more crossings of arrows of its own steps, no climb where the first
 * had none, no more steps aside, no more crossings at arrowheads (against
 * all routed arrows). Both routes are otherwise judged against the same
 * arrows: those the first may wrong, and those the second may wrong.
 *
 * @param r - The routing
 * @param index - The arrow
 * @param first - The route of the first search
 * @param firstSteps - The steps the first search took
 * @param stretch - The first and the last grid point of the stretch, by their place in the route
 * @param wronged - Per owner plus one: 1 for the owners to keep away from
 * @param arrowSet - The arrows the first route may wrong
 * @param line - The first route's line
 * @returns The mended route when it is better, or null
 */
function mendStretch(
  r: Mending, index: number, first: SearchResult, firstSteps: number, stretch: readonly [number, number],
  wronged: Uint8Array, arrowSet: Set<number>, line: readonly Point[]
): SearchResult | null {
  const { occ, grid, buffers } = r;
  const pts = first.points;
  const from = Math.max(0, stretch[0] - AGAIN_STRETCH);
  const to = Math.min(pts.length - 1, stretch[1] + AGAIN_STRETCH);
  const nx = grid.xs.length;
  const between = (a: number, b: number): Dir => {
    if (b % nx !== a % nx) return b % nx > a % nx ? 0 : 2;
    return b > a ? 1 : 3;
  };
  // The stretch starts going the way the route goes there, and ends going on as the route does
  const arriving: Dir = from === 0 ? first.source.port.side : between(pts[from - 1], pts[from]);
  const leaving: Dir = to === pts.length - 1 ? (((first.target.port.side + 2) % 4) as Dir) : between(pts[to], pts[to + 1]);
  const start: Anchor = { port: { ...first.source.port, side: arriving }, point: pts[from], stubLength: 0, cost: 0 };
  const end: Anchor = { port: { ...first.target.port, side: ((leaving + 2) % 4) as Dir }, point: pts[to], stubLength: 0, cost: 0 };
  let i0 = nx;
  let i1 = 0;
  let j0 = grid.ys.length;
  let j1 = 0;
  for (let k = from; k <= to; k++) {
    const i = pts[k] % nx;
    const j = Math.floor(pts[k] / nx);
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  const area: Window = {
    i0: Math.max(0, i0 - AGAIN_MARGIN),
    i1: Math.min(nx - 1, i1 + AGAIN_MARGIN),
    j0: Math.max(0, j0 - AGAIN_MARGIN),
    j1: Math.min(grid.ys.length - 1, j1 + AGAIN_MARGIN),
  };
  const edge = r.input.edges[index];
  const fromNode = r.nodeMap.get(edge.from)!;
  const toNode = r.nodeMap.get(edge.to)!;
  const ownBars = new Set([fromNode, toNode].filter((n) => n.type === "parallel" || n.parts).map((n) => r.nodeIndex.get(n.id)!));
  const kin: Foe = (owner) => (occ.steps[owner] ?? []).some((id) => id === edge.from || id === edge.to);
  const allowed = Math.min(AGAIN_STEPS * firstSteps, Math.floor(AGAIN_SHARE * r.steps.first) + AGAIN_FREE - r.steps.again);
  if (allowed <= 0) return null;
  buffers.wronged = wronged;
  const s0 = buffers.steps;
  buffers.stopAt = buffers.steps + allowed;
  let local: SearchResult | null;
  try {
    local = searchRoute(
      [start], [end], grid, occ, occ.group[index], occ.bundle[index], edge.loop ?? false, buffers, area, ownBars, null, null,
      [r.nodeIndex.get(fromNode.id)!, r.nodeIndex.get(toNode.id)!], kin
    );
  } finally {
    buffers.wronged = null;
    buffers.stopAt = Infinity;
    r.steps.again += buffers.steps - s0;
  }
  if (local === null || local.cost >= occ.conflictCost) return null;
  // The same stretch again: nothing to compare
  if (local.points.length === to - from + 1 && local.points.every((point, k) => point === pts[from + k])) return null;
  const points = [...pts.slice(0, from), ...local.points, ...pts.slice(to + 1)];
  // A route that runs over itself is no route
  if (new Set(points).size !== points.length) return null;
  const second: SearchResult = { source: first.source, target: first.target, points, cost: first.cost };
  // Both routes judged against the same arrows: those the first wronged, and those the second may wrong
  const all = new Set(arrowSet);
  for (const owner of suspects(r, points).keys()) for (const k of arrowsOf(r, owner)) if (k !== index) all.add(k);
  const arrows = [...all].sort((x, y) => x - y);
  const was = lineFaults(r, index, line, arrows);
  const after = lineFaults(r, index, drawnRoute(grid, second), arrows);
  const better = after.pairs < was.pairs && after.kin <= was.kin && (was.climbs || !after.climbs) && after.asides <= was.asides;
  return better && headCrossings(r, index, drawnRoute(grid, second)) <= headCrossings(r, index, line) ? second : null;
}


/**
 * Takes the steps aside out of a route where the track it leaves is free
 * (DD-097): a piece across, a piece along, and a piece back onto the same
 * line, which goes on the same way, become one piece along that line when
 * no other arrow runs there. The route then crosses there what it stepped
 * aside from (most often a line right where it leaves its step, which the
 * search prices high). Kept when it has fewer steps aside (less than ASIDE
 * across, as tools/readability.mjs counts them), wrongs no more arrows, and
 * crosses no more arrows of its own steps and no more at arrowheads.
 *
 * @param r - The routing
 * @param index - The arrow
 * @param route - Its route
 * @returns The route without the steps aside that could go
 */
export function straightenAsides(r: Mending, index: number, route: SearchResult): SearchResult {
  const { grid, occ } = r;
  const nx = grid.xs.length;
  const group = occ.group[index];
  const bundle = occ.bundle[index];
  const foe = (owner: number): boolean => owner >= 0 && owner !== index && !sharable(occ, owner, group, bundle);
  const dirOf = (a: number, b: number): Dir => (b % nx !== a % nx ? (b % nx > a % nx ? 0 : 2) : b > a ? 1 : 3);
  let current = route;
  for (let round = 0; round < 4; round++) {
    const pts = current.points;
    // The straight runs: first point, last point, direction
    const runs: [number, number, Dir][] = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const d = dirOf(pts[k], pts[k + 1]);
      const last = runs[runs.length - 1];
      if (last && last[2] === d) last[1] = k + 1;
      else runs.push([k, k + 1, d]);
    }
    let changed: SearchResult | null = null;
    for (let i = 1; i + 3 < runs.length && changed === null; i++) {
      const [a, b, c, d, e] = [runs[i - 1], runs[i], runs[i + 1], runs[i + 2], runs[i + 3]];
      if (a[2] !== c[2] || e[2] !== c[2] || d[2] !== (b[2] + 2) % 4 || b[2] % 2 === c[2] % 2) continue;
      // Back onto the same line (kept below only where that takes out a step aside)
      if (pts[d[1]] % nx !== pts[b[0]] % nx && Math.floor(pts[d[1]] / nx) !== Math.floor(pts[b[0]] / nx)) continue;
      // Along the track from where it leaves to where it comes back
      const dir = c[2];
      const straight: number[] = [pts[b[0]]];
      let free = true;
      for (let p = pts[b[0]]; p !== pts[d[1]] && free; ) {
        if (!(grid.moves[p] & (1 << dir))) {
          free = false;
          break;
        }
        const i0 = p % nx;
        const j0 = Math.floor(p / nx);
        const next = (j0 + DY[dir]) * nx + i0 + DX[dir];
        const seg = dir === 0 || dir === 2 ? j0 * nx + Math.min(i0, next % nx) : Math.min(j0, Math.floor(next / nx)) * nx + i0;
        const owner = dir === 0 || dir === 2 ? occ.hSeg[seg] : occ.vSeg[seg];
        if (foe(owner) || grid.vBar[seg] >= 0 && dir % 2 === 1) free = false;
        straight.push(next);
        p = next;
      }
      if (!free) continue;
      changed = { ...current, points: [...pts.slice(0, b[0]), ...straight, ...pts.slice(d[1] + 1)] };
    }
    if (changed === null) break;
    // No worse in anything else that is counted
    const was = drawnRoute(grid, current);
    const now = drawnRoute(grid, changed);
    const arrowSet = new Set<number>();
    for (const list of [current.points, changed.points]) for (const owner of suspects(r, list).keys()) for (const k of arrowsOf(r, owner)) if (k !== index) arrowSet.add(k);
    const arrows = [...arrowSet].sort((x, y) => x - y);
    const before = lineFaults(r, index, was, arrows);
    const after = lineFaults(r, index, now, arrows);
    const kin = (line: readonly Point[]): number => lineFaults(r, index, line, kinOf(r, index)).kin;
    if (after.asides >= before.asides || after.pairs > before.pairs || kin(now) > kin(was) || headCrossings(r, index, now) > headCrossings(r, index, was)) break;
    current = changed;
  }
  return current;
}

/**
 * The routed arrows that have a step in common with an arrow.
 *
 * @param r - The routing
 * @param index - The arrow
 * @returns Arrow indices
 */
function kinOf(r: Mending, index: number): number[] {
  const edge = r.input.edges[index];
  const kin: number[] = [];
  r.input.edges.forEach((o, k) => {
    if (k !== index && r.routes[k] !== undefined && (o.from === edge.from || o.from === edge.to || o.to === edge.from || o.to === edge.to)) kin.push(k);
  });
  return kin;
}
