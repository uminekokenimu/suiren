/**
 * The search of one route on the router's grid (routegrid.ts): A* over
 * points and directions, with costs for bends, crossings, running close to
 * another line, and sharing a stretch with links of the same merge or
 * fan-out; and the trees that such links grow together (DD-019, DD-033).
 */

import { SwimlaneProcessingError } from "./types.js";
import { DX, DY, dirBetween, tieEdgeCost } from "./routegrid.js";
import type { Dir, Grid, Occupancy, Anchor } from "./routegrid.js";
import { queuePop, queuePush } from "./routequeue.js";
import type { Queue } from "./routequeue.js";
import type { RouteBox, RouteLink } from "./forms.js";
import type { Point } from "./types.js";

// Search costs (in pixels of route length)
const BEND_COST = 30;

const CROSSING_COST = 25;

/**
 * Crossing a link that leaves or enters one of this link's own two boxes
 * (DD-074): two branches of a diamond that cross right below it, or the
 * way into a box crossing the way out of it, can nearly always take sides
 * that do not cross, at the price of a longer way round
 */
const KIN_CROSSING_COST = 250;

/** Extra cost per pixel of running close and parallel to another link */
const PROXIMITY_COST_PER_PX = 1;

/**
 * In a second search (DD-095): crossing a link that the first search
 * crossed twice, or ran close against in the opposite direction
 */
const WRONGED_CROSSING_COST = 250;

/** In a second search (DD-095): per pixel of running close beside such a link */
const WRONGED_PROXIMITY_COST_PER_PX = 1;

/** Crossing another link where it leaves its box, or on the run where its label goes */
const ANCHOR_CROSSING_COST = 300;

/**
 * Crossing another link right before its arrowhead: nobody can tell there
 * which line the head belongs to. Worse than crossing two links of one's
 * own boxes (DD-074)
 */
const HEAD_CROSSING_COST = 600;

/**
 * A run that ends right next to another link's collinear run looks like one
 * continuous line, so it is discouraged (but not treated as a conflict).
 */
const NEAR_CONTINUATION_COST = 400;

/** Extra cost per pixel of moving upward on a normal (non-back) link; the flow runs down */
const UPWARD_COST_PER_PX = 1;

/** Following the path of a link into the same box costs this fraction of the length (merging) */
const MERGE_LENGTH_FACTOR = 0.5;

/**
 * Cost of a conflict (a shared segment or touching bends) on small diagrams.
 * On large ones it grows with the drawing (see Occupancy.conflictCost), so
 * that a long but clean route never looks like a conflict.
 */
export const CONFLICT_COST = 10000;

/** Tells whether an occupancy owner is another link that must be avoided. */
export type Foe = (owner: number) => boolean;

/** Result of searching one route. */
export interface SearchResult {
  readonly source: Anchor;
  readonly target: Anchor;
  /** Grid point indices from the source anchor to the target anchor */
  readonly points: number[];
  /** Total search cost of the route */
  readonly cost: number;
}

/**
 * Search state arrays, allocated once per routing pass and reused by every
 * search. A state is valid only when its stamp equals the current search's
 * generation, so nothing has to be cleared between searches.
 */
export interface SearchBuffers {
  readonly best: Float64Array;
  readonly parent: Int32Array;
  readonly startOf: Int32Array;
  readonly stamp: Uint32Array;
  generation: number;
  readonly queue: Queue;
  /** Steps taken by all searches that used these buffers (DD-066) */
  steps: number;
  /** Steps after which a search gives up (DD-073); Infinity for no limit */
  limit: number;
  /**
   * Steps after which a search stops without a route (a second search,
   * DD-095); Infinity for none
   */
  stopAt: number;
  /** Per grid point: the generation of the search for which it is a place to finish */
  readonly endStamp: Uint32Array;
  /** Per grid point: the generation of the search whose heuristic value it holds */
  readonly hStamp: Uint32Array;
  /** Per grid point: the heuristic value of the search {@link hStamp} names */
  readonly hValue: Float64Array;
  /** Relations of the owners on the grid to the link being searched (see relations()) */
  foe: Uint8Array;
  kin: Uint8Array;
  /**
   * Per owner plus one: 1 for an owner that a second search keeps away from
   * (DD-095), else 0; null in a first search
   */
  wronged: Uint8Array | null;
}

/**
 * The error of a routing that took more steps than it may (DD-073).
 *
 * @param limit - The steps allowed
 */
export function workLimitError(limit: number): SwimlaneProcessingError {
  return new SwimlaneProcessingError({
    type: "LayoutError",
    message: `The diagram takes more routing work than the limit allows (${limit} steps of the search)`,
    details: { limit: "work", max: limit },
  });
}

/** Whether an error is {@link workLimitError}. */
export function isWorkLimitError(error: unknown): boolean {
  return error instanceof SwimlaneProcessingError && error.details?.limit === "work";
}

/**
 * Routed links that later links may branch off (same fan-out bundle) or
 * join (same merge group), as in a tree: the search then starts or ends
 * anywhere on them instead of at the shared box, so it stays near the
 * link's other end (DD-039).
 */
export interface Tree {
  /** Grid points on the tree, each with the first routed link through it */
  readonly points: Map<number, TreePoint>;
  /** Straight runs of the tree (for the search heuristic), keyed by their ends */
  readonly runs: Map<string, Run>;
  /** How many routed links pass each point */
  readonly count: Map<number, number>;
}

/**
 * The part of a tree that one link may branch off or join: the points it
 * may use, in the order of the tree's map, and all the tree's runs. A list
 * rather than a copy of the map, since nothing looks a point up in it
 * (DD-091).
 */
export interface TreePart {
  readonly points: readonly (readonly [number, TreePoint])[];
  readonly runs: ReadonlyMap<string, Run>;
}

/**
 * Adds a routed link to a tree. Following the tree costs what merging
 * along it costs in the search.
 *
 * @param tree - Tree to grow
 * @param route - The routed link
 * @param shared - Which end is shared: "source" (bundle) or "target" (group)
 * @param grid - Routing grid
 * @param trunks - For a bundle's tree: per grid point, how many bundles
 *   have two or more links through it, raised where this tree's count
 *   reaches two
 */
export function growTree(tree: Tree, route: SearchResult, link: number, shared: "source" | "target", grid: Grid, trunks?: Int32Array): void {
  const { xs, ys } = grid;
  const nx = xs.length;
  const pts = route.points;
  const at = (idx: number): Point => ({ x: xs[idx % nx], y: ys[Math.floor(idx / nx)] });
  const step = (a: number, b: number): number =>
    (Math.abs(at(a).x - at(b).x) + Math.abs(at(a).y - at(b).y)) * MERGE_LENGTH_FACTOR;
  const anchor = shared === "source" ? route.source : route.target;
  const add = (k: number, dir: Dir, cost: number): void => {
    const known = tree.points.get(pts[k]);
    if (!known || cost < known.cost) tree.points.set(pts[k], { route, link, at: k, dir, cost });
    const count = (tree.count.get(pts[k]) ?? 0) + 1;
    tree.count.set(pts[k], count);
    if (trunks && count === 2) trunks[pts[k]]++;
  };
  if (shared === "source") {
    let cost = anchor.stubLength + anchor.cost;
    for (let k = 0; k < pts.length; k++) {
      if (k > 0) cost += step(pts[k - 1], pts[k]);
      add(k, k === 0 ? anchor.port.side : dirBetween(pts[k - 1], pts[k], nx), cost);
    }
  } else {
    let cost = anchor.stubLength + anchor.cost;
    for (let k = pts.length - 1; k >= 0; k--) {
      if (k < pts.length - 1) cost += step(pts[k], pts[k + 1]);
      add(k, k === pts.length - 1 ? (((anchor.port.side + 2) % 4) as Dir) : dirBetween(pts[k], pts[k + 1], nx), cost);
    }
  }
  // Straight runs between bends
  let first = 0;
  for (let k = 1; k <= pts.length; k++) {
    if (k < pts.length && (k < 2 || dirBetween(pts[k - 2], pts[k - 1], nx) === dirBetween(pts[k - 1], pts[k], nx))) continue;
    const a = at(pts[first]);
    const b = at(pts[k - 1]);
    const run = { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), y0: Math.min(a.y, b.y), y1: Math.max(a.y, b.y) };
    tree.runs.set(`${run.x0},${run.y0},${run.x1},${run.y1}`, run);
    first = k - 1;
  }
}

/** A point of a tree. */
export interface TreePoint {
  readonly route: SearchResult;
  /** Index of the link the route belongs to */
  readonly link: number;
  /** Index of the point in the route's points */
  readonly at: number;
  /**
   * Branching off: the direction the route arrives in and the cost from
   * the shared box to here; joining: the direction it leaves in and the
   * cost from here to the shared box
   */
  readonly dir: Dir;
  readonly cost: number;
}

/** A straight run in pixels. */
interface Run {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

/** Grid index range a search may use (inclusive). */
export interface Window {
  readonly i0: number;
  readonly i1: number;
  readonly j0: number;
  readonly j1: number;
}

/**
 * The window around some grid points, widened by a margin as far as the
 * grid goes.
 *
 * @param points - Grid points, at least one
 * @param grid - Routing grid
 * @param margin - Extra grid lines on every side
 * @returns The window
 */
export function windowAround(points: readonly number[], grid: Grid, margin: number): Window {
  const nx = grid.xs.length;
  const ny = grid.ys.length;
  let i0 = nx;
  let i1 = 0;
  let j0 = ny;
  let j1 = 0;
  for (const point of points) {
    const i = point % nx;
    const j = Math.floor(point / nx);
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  return {
    i0: Math.max(0, i0 - margin),
    i1: Math.min(nx - 1, i1 + margin),
    j0: Math.max(0, j0 - margin),
    j1: Math.min(ny - 1, j1 + margin),
  };
}

/**
 * Tells whether a grid element owned by another link may be shared: links
 * into the same box merge (same group), and links of one fan-out bundle
 * share their trunk.
 */
export function sharable(occ: Occupancy, owner: number, group: string, bundle: string | null): boolean {
  return occ.group[owner] === group || (bundle !== null && occ.bundle[owner] === bundle);
}

/**
 * Returns the owner that stands for a stretch shared by the links of one
 * fan-out bundle, or of one merge group (DD-061). A grid element has one
 * owner; left to the link that took it last, a trunk would look like that
 * one link, and a link that may merge with it (or leave its box with
 * it) would run along the whole trunk, beside links it has nothing in
 * common with. The trunk's owner shares only what the trunk shares: a
 * bundle's trunk belongs to no merge group, a merge's trunk to no bundle.
 */
export function trunkOwner(occ: Occupancy, sharing: "bundle" | "group", key: string): number {
  const name = `${sharing}|${key}`;
  let owner = occ.trunks.get(name);
  if (owner === undefined) {
    owner = occ.group.length;
    occ.trunks.set(name, owner);
    // A group no link has (the groups of links start with the number of a box)
    occ.group.push(sharing === "group" ? key : `trunk of ${key}`);
    occ.bundle.push(sharing === "bundle" ? key : null);
  }
  return owner;
}

/**
 * Who another link is to the link being searched, by owner number plus
 * one (index 0 stands for a free element, -1): 1 for a foe, which must be
 * avoided, else 0; and whether a foe is kin (DD-074). Filled once per
 * search instead of comparing merge groups and bundles at every step.
 */
interface Relations {
  readonly foe: Uint8Array;
  /** Kin among foes: 0 not asked yet, 1 no, 2 yes (asked of `isKin` on the first crossing) */
  readonly kin: Uint8Array;
  readonly isKin: Foe;
  /** Owners a second search keeps away from (DD-095), or null */
  readonly wronged: Uint8Array | null;
}

/**
 * Cost of passing through or bending at a point, given the occupancy.
 * `inDir` is the direction of travel into the point, `outDir` out of it;
 * (i, j) is the point's place on the grid.
 */
function pointCost(
  grid: Grid,
  occ: Occupancy,
  idx: number,
  i: number,
  j: number,
  inDir: Dir,
  outDir: Dir,
  rel: Relations
): number {
  const foe = rel.foe;
  if (inDir === outDir) {
    if (foe[occ.bend[idx] + 1]) return occ.conflictCost;
    const horizontal = inDir === 0 || inDir === 2;
    const sameAxis = horizontal ? occ.hPass[idx] : occ.vPass[idx];
    const crossAxis = horizontal ? occ.vPass[idx] : occ.hPass[idx];
    if (foe[sameAxis + 1]) return occ.conflictCost;
    if (!foe[crossAxis + 1]) return 0;
    const extra = rel.wronged !== null && rel.wronged[crossAxis + 1] ? WRONGED_CROSSING_COST : 0;
    if (foe[occ.head[idx] + 1]) return HEAD_CROSSING_COST + extra;
    if (foe[occ.anchor[idx] + 1]) return ANCHOR_CROSSING_COST + extra;
    let kin = rel.kin[crossAxis + 1];
    if (kin === 0) {
      kin = rel.isKin(crossAxis) ? 2 : 1;
      rel.kin[crossAxis + 1] = kin;
    }
    return (kin === 2 ? KIN_CROSSING_COST : CROSSING_COST) + extra;
  }
  return turnCost(grid, occ, idx, i, j, inDir, foe) + nearContinuationCost(grid, occ, i, j, ((outDir + 2) % 4) as Dir, foe);
}

/**
 * The part of the cost of bending at a point that does not depend on the
 * way out: the bend, a conflict there, and a run that ends right before
 * another link's run on the way in. {@link pointCost} adds the way out; the
 * search computes this once for both turns of a step (DD-091).
 */
function turnCost(grid: Grid, occ: Occupancy, idx: number, i: number, j: number, inDir: Dir, foe: Uint8Array): number {
  const used = foe[occ.bend[idx] + 1] || foe[occ.hPass[idx] + 1] || foe[occ.vPass[idx] + 1];
  return BEND_COST + (used ? occ.conflictCost : 0) + nearContinuationCost(grid, occ, i, j, inDir, foe);
}

/**
 * Cost of moving along the grid segment (i,j)-(ni,nj) close and parallel to
 * another link on a neighbouring grid line (any link, own merges included),
 * where that line is close ({@link Grid.closeX}, {@link Grid.closeY}).
 */
function proximityCost(grid: Grid, occ: Occupancy, i: number, j: number, ni: number, nj: number, wronged: Uint8Array | null): number {
  const { xs, ys } = grid;
  const nx = xs.length;
  let cost = 0;
  if (j === nj) {
    // Horizontal move: the horizontal lines just above and below, where close
    const length = Math.abs(xs[ni] - xs[i]);
    const seg = i < ni ? i : ni;
    const close = grid.closeY[j];
    if (close & 1) {
      const owner = occ.hSeg[(j - 1) * nx + seg];
      if (owner >= 0) cost += length * besidePerPx(owner, wronged);
    }
    if (close & 2) {
      const owner = occ.hSeg[(j + 1) * nx + seg];
      if (owner >= 0) cost += length * besidePerPx(owner, wronged);
    }
  } else {
    // Vertical move: the vertical lines just left and right, where close
    const length = Math.abs(ys[nj] - ys[j]);
    const seg = j < nj ? j : nj;
    const close = grid.closeX[i];
    if (close & 1) {
      const owner = occ.vSeg[seg * nx + i - 1];
      if (owner >= 0) cost += length * besidePerPx(owner, wronged);
    }
    if (close & 2) {
      const owner = occ.vSeg[seg * nx + i + 1];
      if (owner >= 0) cost += length * besidePerPx(owner, wronged);
    }
  }
  return cost;
}

/** Per pixel of running beside an owner: more beside one a second search keeps away from (DD-095) */
function besidePerPx(owner: number, wronged: Uint8Array | null): number {
  return wronged !== null && wronged[owner + 1] ? PROXIMITY_COST_PER_PX + WRONGED_PROXIMITY_COST_PER_PX : PROXIMITY_COST_PER_PX;
}

/**
 * Cost of a run that ends at point (i, j) while travelling in direction
 * `dir`: penalized when the next point in that direction belongs to another
 * link running along the same line.
 */
function nearContinuationCost(grid: Grid, occ: Occupancy, i0: number, j0: number, dir: Dir, foe: Uint8Array): number {
  const nx = grid.xs.length;
  const i = i0 + DX[dir];
  const j = j0 + DY[dir];
  if (i < 0 || j < 0 || i >= nx || j >= grid.ys.length) return 0;
  const next = j * nx + i;
  const horizontal = dir === 0 || dir === 2;
  const sameAxis = horizontal ? occ.hPass[next] : occ.vPass[next];
  return foe[sameAxis + 1] || foe[occ.bend[next] + 1] ? NEAR_CONTINUATION_COST : 0;
}

/**
 * Fills the relations of every owner on the grid to one link, in buffers
 * that grow with the owners.
 */
function relations(buffers: SearchBuffers, occ: Occupancy, index: number): Relations {
  const myGroup = occ.group[index];
  const myBundle = occ.bundle[index];
  const ends = occ.ends[index];
  // Links and trunks that have a box in common with this link (DD-074)
  const isKin: Foe = (owner) => (occ.ends[owner] ?? []).some((k) => ends.includes(k));
  const owners = occ.group.length;
  if (buffers.foe.length < owners + 1) {
    buffers.foe = new Uint8Array(2 * (owners + 1));
    buffers.kin = new Uint8Array(2 * (owners + 1));
  }
  const { foe, kin: kinOf } = buffers;
  foe[0] = 0;
  for (let o = 0; o < owners; o++) foe[o + 1] = sharable(occ, o, myGroup, myBundle) ? 0 : 1;
  kinOf.fill(0, 0, owners + 1);
  return { foe, kin: kinOf, isKin, wronged: buffers.wronged };
}

/** What the search of one link's route needs besides the places to start and to end. */
export interface SearchTask {
  readonly grid: Grid;
  readonly occ: Occupancy;
  readonly buffers: SearchBuffers;
  /** The link: its number as an owner on the grid */
  readonly index: number;
  /** Whether the link leads back, against the flow: climbing then costs nothing extra */
  readonly back: boolean;
  /** The link's own bars, by their numbers: the route may not run through them (DD-036; see {@link barsOf}) */
  readonly ownBars: ReadonlySet<number>;
  /** The part of the grid to search, or null for all of it */
  readonly area: Window | null;
  /** Routed links that the route may branch off, or null */
  readonly startTree: TreePart | null;
  /** Routed links that the route may join, or null */
  readonly joinTree: TreePart | null;
}

/**
 * The boxes of a link that other links may run through (bars, and boxes
 * across bands with thin parts), but it may not itself: for
 * {@link SearchTask.ownBars}.
 *
 * @param link - The link
 * @param boxOf - Boxes by ID
 * @param numberOf - Their numbers
 * @returns The numbers of those boxes
 */
export function barsOf(link: RouteLink, boxOf: ReadonlyMap<string, RouteBox>, numberOf: ReadonlyMap<string, number>): Set<number> {
  return new Set([boxOf.get(link.from)!, boxOf.get(link.to)!].filter((n) => n.thin || n.parts).map((n) => numberOf.get(n.id)!));
}

/**
 * Searches the cheapest route between any free source port and any free
 * target port.
 *
 * @param sources - Where the route may start
 * @param targets - Where the route may end
 * @param task - The link, the grid, and what the route may use of it
 * @returns The route, or null when there is none (or the search stopped, see {@link SearchBuffers.stopAt})
 */
export function searchRoute(sources: readonly Anchor[], targets: readonly Anchor[], task: SearchTask): SearchResult | null {
  // Read once into locals: the loop below is hot
  const { grid, occ, buffers, index, back, ownBars, area, startTree, joinTree } = task;
  const { xs, ys } = grid;
  const ends = occ.ends[index];
  /** Bending on another comb box's reserved stub end (DD-044) */
  const reservedBend = (idx: number): number => {
    const owner = grid.reserved[idx];
    return owner >= 0 && !ends.includes(owner) ? RESERVED_BEND_COST : 0;
  };
  /** Passing over the stub end of another comb box's fixed way in (DD-095) */
  const reservedPass = (idx: number): number => {
    const owner = grid.reservedIn[idx];
    return owner >= 0 && !ends.includes(owner) ? RESERVED_PASS_COST : 0;
  };
  const rel = relations(buffers, occ, index);
  const foe = rel.foe;
  const nx = xs.length;
  const ny = ys.length;
  const gen = ++buffers.generation;
  const { stamp, parent, startOf, best } = buffers;
  const bestOf = (state: number): number => (stamp[state] === gen ? best[state] : Infinity);
  const setBest = (state: number, g: number, from: number, start: number): void => {
    stamp[state] = gen;
    best[state] = g;
    parent[state] = from;
    startOf[state] = start;
  };
  const i0 = area ? area.i0 : 0;
  const i1 = area ? area.i1 : nx - 1;
  const j0 = area ? area.j0 : 0;
  const j1 = area ? area.j1 : ny - 1;

  // Points where the search may finish (a target's stub, a point of the
  // tree to join) carry this search's generation, so that most steps ask
  // no map
  const { endStamp, hStamp, hValue } = buffers;
  const goalsAt = new Map<number, number[]>();
  targets.forEach((t, k) => {
    const list = goalsAt.get(t.point) ?? [];
    list.push(k);
    goalsAt.set(t.point, list);
    endStamp[t.point] = gen;
  });

  const targetXs = targets.map((t) => xs[t.point % nx]);
  const targetYs = targets.map((t) => ys[Math.floor(t.point / nx)]);
  const targetStubs = targets.map((t) => t.stubLength);
  const inArea = (idx: number): boolean => {
    const i = idx % nx;
    const j = Math.floor(idx / nx);
    return i >= i0 && i <= i1 && j >= j0 && j <= j1;
  };

  // Joining the links into the same box: every point of them is a goal,
  // and following them on to the box costs what merging costs
  const joinGoals: TreePoint[] = [];
  const joinsAt = new Map<number, number>();
  const runs: Run[] = [];
  if (joinTree) {
    for (const [point, tp] of joinTree.points) {
      if (!inArea(point)) continue;
      joinsAt.set(point, joinGoals.length);
      joinGoals.push(tp);
      endStamp[point] = gen;
    }
    const left = xs[i0];
    const right = xs[i1];
    const top = ys[j0];
    const bottom = ys[j1];
    for (const r of joinTree.runs.values()) {
      if (r.x1 >= left && r.x0 <= right && r.y1 >= top && r.y0 <= bottom) runs.push(r);
    }
  }
  const joinCost: number[] = joinGoals.map(() => Infinity);

  // The estimate depends on the point only: computed once per point and search
  const heuristic = (idx: number): number => {
    if (hStamp[idx] === gen) return hValue[idx];
    const x = xs[idx % nx];
    const y = ys[Math.floor(idx / nx)];
    let h = Infinity;
    for (let k = 0; k < targetXs.length; k++) {
      const d = Math.abs(targetXs[k] - x) + Math.abs(targetYs[k] - y) + targetStubs[k];
      if (d < h) h = d;
    }
    for (const r of runs) {
      const d = Math.max(0, r.x0 - x, x - r.x1) + Math.max(0, r.y0 - y, y - r.y1);
      if (d < h) h = d;
    }
    hStamp[idx] = gen;
    hValue[idx] = h;
    return h;
  };

  const queue = buffers.queue;
  queue.count = 0;
  queue.size = 0;
  const goalCost: number[] = targets.map(() => Infinity);

  sources.forEach((s, k) => {
    const dir = s.port.side;
    const state = s.point * 4 + dir;
    const g = s.stubLength + s.cost + (foe[occ.bend[s.point] + 1] ? occ.conflictCost : 0);
    if (g < bestOf(state)) {
      setBest(state, g, -1, k);
      queuePush(queue, g + heuristic(s.point), g, state, -1, -1);
    }
  });
  // Branching off the links of the same bundle: start anywhere on them,
  // at the cost of following them there
  const branchStarts: TreePoint[] = [];
  if (startTree) {
    for (const [point, tp] of startTree.points) {
      if (!inArea(point)) continue;
      const state = point * 4 + tp.dir;
      if (tp.cost < bestOf(state)) {
        setBest(state, tp.cost, -1, sources.length + branchStarts.length);
        branchStarts.push(tp);
        queuePush(queue, tp.cost + heuristic(point), tp.cost, state, -1, -1);
      }
    }
  }

  const { moves, barAt, vBar, xCost, yCost, reservedIn } = grid;
  const { hSeg, vSeg } = occ;
  const conflictCost = occ.conflictCost;
  for (let entry = queuePop(queue); entry >= 0; entry = queuePop(queue)) {
    if (++buffers.steps > buffers.limit) throw workLimitError(buffers.limit);
    if (buffers.steps > buffers.stopAt) return null;
    const state = queue.state[entry];
    const goal = queue.goal[entry];
    const from = queue.from[entry];
    const g = queue.g[entry];

    if (goal >= 0) {
      // Reconstruct the route
      const points: number[] = [];
      let s = from;
      while (s >= 0) {
        points.push(Math.floor(s / 4));
        s = parent[s];
      }
      points.reverse();
      const start = startOf[from];
      let source = sources[start];
      if (start >= sources.length) {
        // Started on a branch: its path up to there comes first
        const { route, at: k } = branchStarts[start - sources.length];
        // Put before the others, from the back: a spread into a call has a limit of its arguments
        points.reverse();
        for (let i = k - 1; i >= 0; i--) points.push(route.points[i]);
        points.reverse();
        source = route.source;
      }
      if (goal >= targets.length) {
        // Joined a branch: its path from there on comes last
        const { route, at: k } = joinGoals[goal - targets.length];
        for (let i = k + 1; i < route.points.length; i++) points.push(route.points[i]);
        return { source, target: route.target, points, cost: g };
      }
      return { source, target: targets[goal], points, cost: g };
    }

    if (g > bestOf(state)) continue; // stale entry
    const idx = state >> 2;
    const dir = (state & 3) as Dir;
    const i = idx % nx;
    const j = (idx - i) / nx;

    if (endStamp[idx] === gen) {
      // Finish at a target anchor reached here
      const goals = goalsAt.get(idx);
      if (goals) {
        for (const k of goals) {
          const t = targets[k];
          const inward = ((t.port.side + 2) % 4) as Dir;
          if (inward === (dir + 2) % 4) continue; // no U-turns
          const total = g + pointCost(grid, occ, idx, i, j, dir, inward, rel) + t.stubLength + t.cost;
          if (total < goalCost[k]) {
            goalCost[k] = total;
            queuePush(queue, total, total, -1, k, state);
          }
        }
      }
      const k = joinsAt.get(idx);
      if (k !== undefined && joinGoals[k].dir !== (dir + 2) % 4) {
        // No U-turns onto the tree
        const total =
          g +
          pointCost(grid, occ, idx, i, j, dir, joinGoals[k].dir, rel) +
          (joinGoals[k].dir === dir ? 0 : reservedBend(idx)) +
          joinGoals[k].cost;
        if (total < joinCost[k]) {
          joinCost[k] = total;
          queuePush(queue, total, total, -1, targets.length + k, state);
        }
      }
    }

    // Straight on, then right, then left (no array per step: this loop is hot)
    let turnBase = -1;
    const open = moves[idx];
    for (let turn = 0; turn < 3; turn++) {
      const next = (turn === 0 ? dir : turn === 1 ? (dir + 1) % 4 : (dir + 3) % 4) as Dir;
      // Off the grid, into a box, or sideways in a bar (Grid.moves)
      if (!(open & (1 << next))) continue;
      const ni = i + DX[next];
      const nj = j + DY[next];
      if (ni < i0 || nj < j0 || ni > i1 || nj > j1) continue;
      const nidx = nj * nx + ni;
      const horizontal = next === 0 || next === 2;
      const segIdx = horizontal ? j * nx + (i < ni ? i : ni) : (j < nj ? j : nj) * nx + i;
      // Not through the link's own bar (DD-036)
      const crossedBar = horizontal ? -1 : vBar[segIdx];
      if (crossedBar >= 0 && ownBars.has(crossedBar)) continue;
      const length = horizontal
        ? Math.abs(xs[ni] - xs[i]) + yCost[j]
        : Math.abs(ys[nj] - ys[j]) + xCost[i];
      const segOwner = horizontal ? hSeg[segIdx] : vSeg[segIdx];
      const segUsed = foe[segOwner + 1] === 1;
      const merging = segOwner >= 0 && !segUsed;
      const cost =
        (merging ? length * MERGE_LENGTH_FACTOR : length) +
        (next === dir
          ? pointCost(grid, occ, idx, i, j, dir, next, rel)
          : (turnBase < 0 ? (turnBase = turnCost(grid, occ, idx, i, j, dir, foe)) : turnBase) +
            nearContinuationCost(grid, occ, i, j, ((next + 2) % 4) as Dir, foe)) +
        (segUsed ? conflictCost : 0) +
        proximityCost(grid, occ, i, j, ni, nj, rel.wronged) +
        (next === dir ? (reservedIn[idx] >= 0 && next !== 3 ? reservedPass(idx) : 0) : reservedBend(idx)) +
        (!back && next === 3 ? length * UPWARD_COST_PER_PX : 0) +
        // Charged once per bar: when the segment that starts outside it crosses it
        (crossedBar >= 0 && barAt[idx] < 0 ? (grid.ties.has(crossedBar) ? TIE_CROSSING_COST + tieEdgeCost(grid, crossedBar, xs[i]) : BAR_CROSSING_COST) : 0);
      const nstate = nidx * 4 + next;
      const ng = g + cost;
      if (ng < bestOf(nstate)) {
        setBest(nstate, ng, state, startOf[state]);
        queuePush(queue, ng + heuristic(nidx), ng, nstate, -1, -1);
      }
    }
  }
  return null;
}

/** Bending where a comb box's fixed port ends its stub (DD-044) */
const RESERVED_BEND_COST = 400;

/**
 * Passing straight over where another comb box's fixed way in ends its
 * stub (DD-095): the link into that box, routed later, would have to
 * cross this one to reach its stub
 */
const RESERVED_PASS_COST = 15;

/** Passing through a fork/join bar that is not the link's own (DD-036) */
const BAR_CROSSING_COST = 150;

/** Crossing the thin part of a box across bands that are not neighbours (DD-124): as crossing a link */
const TIE_CROSSING_COST = CROSSING_COST;
