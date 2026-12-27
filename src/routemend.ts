/**
 * The second search of a route (DD-095): a link whose route crosses a
 * routed link twice, or runs close against one in the opposite direction,
 * has the stretches of its route where it does so searched once more, at a
 * higher price for crossing exactly those links and for running beside
 * them, before the route is recorded. Only the links concerned are
 * searched again, and nothing that is recorded has to be undone.
 *
 * Used by router.ts; uses the grid (routegrid.ts) and the search
 * (routesearch.ts).
 */

import type { Request, RouteBox } from "./forms.js";
import type { Point } from "./types.js";
import { CLOSE_RUN_GAP, CLOSE_RUN_LENGTH } from "./spacing.js";
import { DX, DY, dirBetween } from "./routegrid.js";
import type { Dir, Grid, Occupancy, Anchor } from "./routegrid.js";
import { barsOf, searchRoute, sharable, windowAround } from "./routesearch.js";
import type { SearchResult, SearchBuffers } from "./routesearch.js";

/** What the second search of a route needs of the routing (router.ts keeps it). */
interface Mending {
  readonly request: Request;
  readonly boxOf: ReadonlyMap<string, RouteBox>;
  /** Place of each box in `request.boxes`: its number as an owner on the grid */
  readonly numberOf: ReadonlyMap<string, number>;
  readonly grid: Grid;
  readonly occ: Occupancy;
  /** The line of each link, by its index, once it is routed */
  readonly routes: readonly (Point[] | undefined)[];
  readonly buffers: SearchBuffers;
  /** The links of each merge group (`group|` and its key) and fan-out bundle (`bundle|`), in order */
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
function simplify(points: readonly Point[]): Point[] {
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
 * Where a found route may wrong routed links, as the grid tells quickly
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

/** At most this many links of one trunk are looked at for faults (DD-095) */
const TRUNK_LINKS = 16;

/**
 * The routed links that an owner on the grid stands for: the link
 * itself, or (at most TRUNK_LINKS of) the links of the merge group or
 * fan-out bundle whose trunk it is (DD-061).
 *
 * @param r - The routing
 * @param owner - The owner
 * @returns Link indices
 */
function linksOf(r: Mending, owner: number): number[] {
  const { occ, routes } = r;
  if (owner < r.request.links.length) return routes[owner] === undefined ? [] : [owner];
  const bundle = occ.bundle[owner];
  const members = (bundle !== null ? r.members.get(`bundle|${bundle}`) : r.members.get(`group|${occ.group[owner]}`)) ?? [];
  const others: number[] = [];
  for (const k of members) {
    if (routes[k] === undefined) continue;
    others.push(k);
    if (others.length === TRUNK_LINKS) break;
  }
  return others;
}

/** What a line does to some routed links and how it is drawn itself (DD-095). */
interface LineFaults {
  /** Links it crosses twice or more, plus pieces of links it runs close against the other way */
  readonly pairs: number;
  /** The links of `pairs` */
  readonly wronged: readonly number[];
  /** Its crossings of links that have a box in common with it */
  readonly kin: number;
  /** Whether it climbs against the flow, and how often it steps aside */
  readonly climbs: boolean;
  readonly asides: number;
}

/**
 * What a line does to some routed links (DD-095): which of them it crosses
 * twice or more, and against which it runs close in the opposite direction
 * (closer than CLOSE_RUN_GAP for CLOSE_RUN_LENGTH or more), as
 * tools/readability.mjs counts `doubleCrossings` and `opposite`; its
 * crossings of those of them that have a box in common with it; its
 * climbs, and its steps aside.
 *
 * @param r - The routing
 * @param index - The link the line belongs to
 * @param line - Its polyline
 * @param links - The routed links to look at
 * @returns Its faults
 */
function lineFaults(r: Mending, index: number, line: readonly Point[], others: readonly number[]): LineFaults {
  const link = r.request.links[index];
  let pairs = 0;
  let kin = 0;
  const wronged: number[] = [];
  for (const k of others) {
    // The links looked at are routed ones (see linksOf)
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
    const o = r.request.links[k];
    if (o.from === link.from || o.from === link.to || o.to === link.from || o.to === link.to) kin += crossings;
    pairs += (crossings >= 2 ? 1 : 0) + against;
    if (crossings >= 2 || against > 0) wronged.push(k);
  }
  const back = link.back === true || link.from === link.to;
  const climbs = !back && line.some((p, k) => k > 0 && line[k - 1].y - p.y >= CLIMB);
  return { pairs, wronged, kin, climbs, asides: stepsAside(line) };
}

/** A crossing this close to an arrowhead is at the head (as tools/readability.mjs counts `headCrossings`) */
const HEAD = 16;

/**
 * Crossings at arrowheads that a line has with all routed links (DD-095):
 * of its last piece near its own head, and of the last pieces of the others
 * near theirs. Asked only of a mended route that is better in everything
 * else, and of the route it would replace.
 *
 * @param r - The routing
 * @param index - The link the line belongs to
 * @param line - Its polyline
 * @returns The count
 */
function headCrossings(r: Mending, index: number, line: readonly Point[]): number {
  const headed = (k: number): boolean => r.request.links[k].heads !== "none";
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
 * Searches stretches of a link's route once more when the route wrongs
 * routed links (DD-095): crosses one of them twice, or runs close against
 * one in the opposite direction. The grid tells first where the route may
 * do so ({@link suspects}); the lines tell whether it does
 * ({@link lineFaults}). The stretches over which it wrongs an owner on the
 * grid that stands for those links are mended shortest first, at most
 * AGAIN_TRIES of them, until one is ({@link mendStretch}).
 *
 * @param r - The routing
 * @param index - The link
 * @param first - The route of the first search
 * @param firstSteps - The steps the first search took
 * @returns The route to commit
 */
export function searchAgain(r: Mending, index: number, first: SearchResult, firstSteps: number): SearchResult {
  const { occ, grid } = r;
  const stretches = suspects(r, first.points);
  if (stretches.size === 0) return first;
  const linkSet = new Set<number>();
  for (const owner of stretches.keys()) for (const k of linksOf(r, owner)) if (k !== index) linkSet.add(k);
  const line = drawnRoute(grid, first);
  const before = lineFaults(r, index, line, [...linkSet].sort((x, y) => x - y));
  if (before.wronged.length === 0) return first;
  // The owners that stand for the wronged links: the links and their trunks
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
  const faulty: FaultyRoute = { first, firstSteps, line, linkSet, wronged };
  for (const stretch of order.slice(0, AGAIN_TRIES)) {
    const mended = mendStretch(r, index, faulty, stretch);
    if (mended !== null) return mended;
  }
  return first;
}

/** The route of a first search that wrongs routed links, with what mending it needs to know (DD-095). */
interface FaultyRoute {
  readonly first: SearchResult;
  /** The steps the first search took */
  readonly firstSteps: number;
  /** The route's line */
  readonly line: readonly Point[];
  /** The links the route may wrong */
  readonly linkSet: ReadonlySet<number>;
  /** Per owner plus one: 1 for the owners to keep away from */
  readonly wronged: Uint8Array;
}

/**
 * Searches one stretch of a route again (DD-095): the stretch, with
 * AGAIN_STRETCH grid points on either side, within AGAIN_MARGIN grid lines
 * of it, at a higher price for crossing the wronged links and for running
 * beside them (and beside the trunks they share), in at most AGAIN_STEPS
 * times the steps of the first search and within the share of all steps
 * that second searches have. The mended route is kept when it wrongs fewer
 * links and is no worse in anything else that is counted: no conflict,
 * no more crossings of links of its own boxes, no climb where the first
 * had none, no more steps aside, no more crossings at arrowheads (against
 * all routed links). Both routes are otherwise judged against the same
 * links: those the first may wrong, and those the second may wrong.
 *
 * @param r - The routing
 * @param index - The link
 * @param faulty - The route of the first search, and what it wrongs
 * @param stretch - The first and the last grid point of the stretch, by their place in the route
 * @returns The mended route when it is better, or null
 */
function mendStretch(r: Mending, index: number, faulty: FaultyRoute, stretch: readonly [number, number]): SearchResult | null {
  const { occ, grid, buffers } = r;
  const { first, firstSteps, line, linkSet, wronged } = faulty;
  const pts = first.points;
  const from = Math.max(0, stretch[0] - AGAIN_STRETCH);
  const to = Math.min(pts.length - 1, stretch[1] + AGAIN_STRETCH);
  const nx = grid.xs.length;
  // The stretch starts going the way the route goes there, and ends going on as the route does
  const arriving: Dir = from === 0 ? first.source.port.side : dirBetween(pts[from - 1], pts[from], nx);
  const leaving: Dir = to === pts.length - 1 ? (((first.target.port.side + 2) % 4) as Dir) : dirBetween(pts[to], pts[to + 1], nx);
  const start: Anchor = { port: { ...first.source.port, side: arriving }, point: pts[from], stubLength: 0, cost: 0 };
  const end: Anchor = { port: { ...first.target.port, side: ((leaving + 2) % 4) as Dir }, point: pts[to], stubLength: 0, cost: 0 };
  const allowed = Math.min(AGAIN_STEPS * firstSteps, Math.floor(AGAIN_SHARE * r.steps.first) + AGAIN_FREE - r.steps.again);
  if (allowed <= 0) return null;
  const link = r.request.links[index];
  buffers.wronged = wronged;
  const s0 = buffers.steps;
  buffers.stopAt = buffers.steps + allowed;
  let local: SearchResult | null;
  try {
    local = searchRoute([start], [end], {
      grid, occ, buffers, index, back: link.back ?? false, ownBars: barsOf(link, r.boxOf, r.numberOf),
      area: windowAround(pts.slice(from, to + 1), grid, AGAIN_MARGIN), startTree: null, joinTree: null,
    });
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
  // Both routes judged against the same links: those the first wronged, and those the second may wrong
  const all = new Set(linkSet);
  for (const owner of suspects(r, points).keys()) for (const k of linksOf(r, owner)) if (k !== index) all.add(k);
  const others = [...all].sort((x, y) => x - y);
  const was = lineFaults(r, index, line, others);
  const after = lineFaults(r, index, drawnRoute(grid, second), others);
  const better = after.pairs < was.pairs && after.kin <= was.kin && (was.climbs || !after.climbs) && after.asides <= was.asides;
  return better && headCrossings(r, index, drawnRoute(grid, second)) <= headCrossings(r, index, line) ? second : null;
}


/**
 * Takes the steps aside out of a route where the track it leaves is free
 * (DD-097): a piece across, a piece along, and a piece back onto the same
 * line, which goes on the same way, become one piece along that line when
 * no other link runs there. The route then crosses there what it stepped
 * aside from (most often a line right where it leaves its box, which the
 * search prices high). Kept when it has fewer steps aside (less than ASIDE
 * across, as tools/readability.mjs counts them), wrongs no more links, and
 * crosses no more links of its own boxes and no more at arrowheads.
 *
 * @param r - The routing
 * @param index - The link
 * @param route - Its route
 * @returns The route without the steps aside that could go
 */
export function straightenAsides(r: Mending, index: number, route: SearchResult): SearchResult {
  const { grid, occ } = r;
  const nx = grid.xs.length;
  const group = occ.group[index];
  const bundle = occ.bundle[index];
  const foe = (owner: number): boolean => owner >= 0 && owner !== index && !sharable(occ, owner, group, bundle);
  let current = route;
  for (let round = 0; round < 4; round++) {
    const pts = current.points;
    // The straight runs: first point, last point, direction
    const runs: [number, number, Dir][] = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const d = dirBetween(pts[k], pts[k + 1], nx);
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
    const linkSet = new Set<number>();
    for (const list of [current.points, changed.points]) for (const owner of suspects(r, list).keys()) for (const k of linksOf(r, owner)) if (k !== index) linkSet.add(k);
    const others = [...linkSet].sort((x, y) => x - y);
    const before = lineFaults(r, index, was, others);
    const after = lineFaults(r, index, now, others);
    const kin = (line: readonly Point[]): number => lineFaults(r, index, line, kinOf(r, index)).kin;
    if (after.asides >= before.asides || after.pairs > before.pairs || kin(now) > kin(was) || headCrossings(r, index, now) > headCrossings(r, index, was)) break;
    current = changed;
  }
  return current;
}

/**
 * The routed links that have a box in common with a link.
 *
 * @param r - The routing
 * @param index - The link
 * @returns Link indices
 */
function kinOf(r: Mending, index: number): number[] {
  const link = r.request.links[index];
  const kin: number[] = [];
  r.request.links.forEach((o, k) => {
    if (k !== index && r.routes[k] !== undefined && (o.from === link.from || o.from === link.to || o.to === link.from || o.to === link.to)) kin.push(k);
  });
  return kin;
}
