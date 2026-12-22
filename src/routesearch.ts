/**
 * The search of one route on the router's grid (routegrid.ts): A* over
 * points and directions, with costs for bends, crossings, running close to
 * another line, and sharing a stretch with arrows of the same merge or
 * fan-out; and the trees that such arrows grow together (DD-019, DD-033).
 */

import { SwimlaneProcessingError } from "./types.js";
import { DX, DY, bandEdgeCost } from "./routegrid.js";
import type { Dir, Grid, Occupancy, Anchor } from "./routegrid.js";
import type { Point } from "./types.js";

// Search costs (in pixels of route length)
const BEND_COST = 30;

const CROSSING_COST = 25;

/**
 * Crossing an arrow that leaves or enters one of this arrow's own two steps
 * (DD-074): two branches of a decision that cross right below it, or the
 * way into a step crossing the way out of it, can nearly always take sides
 * that do not cross, at the price of a longer way round
 */
const KIN_CROSSING_COST = 250;

/** Extra cost per pixel of running close and parallel to another edge */
const PROXIMITY_COST_PER_PX = 1;

/**
 * In a second search (DD-095): crossing an arrow that the first search
 * crossed twice, or ran close against in the opposite direction
 */
export const WRONGED_CROSSING_COST = 250;

/** In a second search (DD-095): per pixel of running close beside such an arrow */
export const WRONGED_PROXIMITY_COST_PER_PX = 1;

/** Crossing another edge where it leaves its step, or on the run where its label goes */
const ANCHOR_CROSSING_COST = 300;

/**
 * Crossing another edge right before its arrowhead: nobody can tell there
 * which line the head belongs to. Worse than crossing two arrows of one's
 * own steps (DD-074)
 */
const HEAD_CROSSING_COST = 600;

/**
 * A run that ends right next to another edge's collinear run looks like one
 * continuous line, so it is discouraged (but not treated as a conflict).
 */
const NEAR_CONTINUATION_COST = 400;

/** Extra cost per pixel of moving upward on a normal (non-loop) edge; the flow runs down */
const UPWARD_COST_PER_PX = 1;

/** Following the path of an arrow into the same node costs this fraction of the length (merging) */
export const MERGE_LENGTH_FACTOR = 0.5;

/**
 * Cost of a conflict (a shared segment or touching bends) on small diagrams.
 * On large ones it grows with the drawing (see Occupancy.conflictCost), so
 * that a long but clean route never looks like a conflict.
 */
export const CONFLICT_COST = 10000;

/**
 * Priority queue of the A* search: a min-heap of entry numbers over typed
 * arrays, ordered by estimated total cost (f), ties broken by insertion
 * order (the entry number), so searches are deterministic. Since no two
 * entries tie in both, the order in which entries leave the queue does not
 * depend on how the heap is laid out; the heap keeps each entry's f next to
 * its number, so that sifting reads no other array (DD-091). One queue is
 * allocated per routing pass and reused by every search.
 */
interface Queue {
  /** Cost so far per entry */
  g: Float64Array;
  /** Grid state (point * 4 + direction), or -1 for a finished route */
  state: Int32Array;
  /** Target index for a finished route, otherwise -1 */
  goal: Int32Array;
  /** Last grid state of a finished route, otherwise -1 */
  from: Int32Array;
  /** Heap of entry numbers */
  heap: Int32Array;
  /** Estimated total cost (g + heuristic) of the entry at each place of the heap */
  heapF: Float64Array;
  /** Entries created in the current search */
  count: number;
  /** Entries in the heap */
  size: number;
}

export function newQueue(capacity = 1024): Queue {
  return {
    g: new Float64Array(capacity),
    state: new Int32Array(capacity),
    goal: new Int32Array(capacity),
    from: new Int32Array(capacity),
    heap: new Int32Array(capacity),
    heapF: new Float64Array(capacity),
    count: 0,
    size: 0,
  };
}

/**
 * Adds an entry to the queue.
 */
export function queuePush(q: Queue, f: number, g: number, state: number, goal: number, from: number): void {
  if (q.count === q.g.length) {
    const grow = <T extends Float64Array | Int32Array>(old: T): T => {
      const bigger = new (old.constructor as { new (n: number): T })(old.length * 2);
      bigger.set(old);
      return bigger;
    };
    q.g = grow(q.g);
    q.state = grow(q.state);
    q.goal = grow(q.goal);
    q.from = grow(q.from);
    q.heap = grow(q.heap);
    q.heapF = grow(q.heapF);
  }
  const id = q.count++;
  q.g[id] = g;
  q.state[id] = state;
  q.goal[id] = goal;
  q.from[id] = from;
  const heap = q.heap;
  const heapF = q.heapF;
  let k = q.size++;
  // The new entry is the latest, so it goes above a parent only on a lower f
  while (k > 0) {
    const parent = (k - 1) >> 1;
    if (!(f < heapF[parent])) break;
    heap[k] = heap[parent];
    heapF[k] = heapF[parent];
    k = parent;
  }
  heap[k] = id;
  heapF[k] = f;
}

/**
 * Removes the smallest entry (lower f first, then the earlier entry) and
 * returns its number, or -1 when empty.
 */
export function queuePop(q: Queue): number {
  if (q.size === 0) return -1;
  const heap = q.heap;
  const heapF = q.heapF;
  const top = heap[0];
  const size = --q.size;
  const last = heap[size];
  const lastF = heapF[size];
  let k = 0;
  for (;;) {
    const l = 2 * k + 1;
    if (l >= size) break;
    const r = l + 1;
    let m = l;
    if (r < size && (heapF[r] < heapF[l] || (heapF[r] === heapF[l] && heap[r] < heap[l]))) m = r;
    if (!(heapF[m] < lastF || (heapF[m] === lastF && heap[m] < last))) break;
    heap[k] = heap[m];
    heapF[k] = heapF[m];
    k = m;
  }
  heap[k] = last;
  heapF[k] = lastF;
  return top;
}

/** Tells whether an occupancy owner is another edge that must be avoided. */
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
  readonly limit: number;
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
  /** Relations of the owners on the grid to the arrow being searched (see relations()) */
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
 * Routed arrows that later arrows may branch off (same fan-out bundle) or
 * join (same merge group), as in a tree: the search then starts or ends
 * anywhere on them instead of at the shared node, so it stays near the
 * arrow's other end (DD-039).
 */
export interface Tree {
  /** Grid points on the tree, each with the first routed arrow through it */
  readonly points: Map<number, TreePoint>;
  /** Straight runs of the tree (for the search heuristic), keyed by their ends */
  readonly runs: Map<string, Run>;
  /** How many routed arrows pass each point */
  readonly count: Map<number, number>;
}

/**
 * The part of a tree that one arrow may branch off or join: the points it
 * may use, in the order of the tree's map, and all the tree's runs. A list
 * rather than a copy of the map, since nothing looks a point up in it
 * (DD-091).
 */
export interface TreePart {
  readonly points: readonly (readonly [number, TreePoint])[];
  readonly runs: ReadonlyMap<string, Run>;
}

/**
 * Adds a routed arrow to a tree. Following the tree costs what merging
 * along it costs in the search.
 *
 * @param tree - Tree to grow
 * @param route - The routed arrow
 * @param shared - Which end is shared: "source" (bundle) or "target" (group)
 * @param grid - Routing grid
 * @param trunks - For a bundle's tree: per grid point, how many bundles
 *   have two or more arrows through it, raised where this tree's count
 *   reaches two
 */
export function growTree(tree: Tree, route: SearchResult, edge: number, shared: "source" | "target", grid: Grid, trunks?: Int32Array): void {
  const { xs, ys } = grid;
  const nx = xs.length;
  const pts = route.points;
  const at = (idx: number): Point => ({ x: xs[idx % nx], y: ys[Math.floor(idx / nx)] });
  const between = (a: number, b: number): Dir => {
    if (b % nx !== a % nx) return b % nx > a % nx ? 0 : 2;
    return b > a ? 1 : 3;
  };
  const step = (a: number, b: number): number =>
    (Math.abs(at(a).x - at(b).x) + Math.abs(at(a).y - at(b).y)) * MERGE_LENGTH_FACTOR;
  const anchor = shared === "source" ? route.source : route.target;
  const add = (k: number, dir: Dir, cost: number): void => {
    const known = tree.points.get(pts[k]);
    if (!known || cost < known.cost) tree.points.set(pts[k], { route, edge, at: k, dir, cost });
    const count = (tree.count.get(pts[k]) ?? 0) + 1;
    tree.count.set(pts[k], count);
    if (trunks && count === 2) trunks[pts[k]]++;
  };
  if (shared === "source") {
    let cost = anchor.stubLength + anchor.cost;
    for (let k = 0; k < pts.length; k++) {
      if (k > 0) cost += step(pts[k - 1], pts[k]);
      add(k, k === 0 ? anchor.port.side : between(pts[k - 1], pts[k]), cost);
    }
  } else {
    let cost = anchor.stubLength + anchor.cost;
    for (let k = pts.length - 1; k >= 0; k--) {
      if (k < pts.length - 1) cost += step(pts[k], pts[k + 1]);
      add(k, k === pts.length - 1 ? (((anchor.port.side + 2) % 4) as Dir) : between(pts[k], pts[k + 1]), cost);
    }
  }
  // Straight runs between bends
  let first = 0;
  for (let k = 1; k <= pts.length; k++) {
    if (k < pts.length && (k < 2 || between(pts[k - 2], pts[k - 1]) === between(pts[k - 1], pts[k]))) continue;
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
  /** Index of the arrow the route belongs to */
  readonly edge: number;
  /** Index of the point in the route's points */
  readonly at: number;
  /**
   * Branching off: the direction the route arrives in and the cost from
   * the shared node to here; joining: the direction it leaves in and the
   * cost from here to the shared node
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
 * Tells whether a grid element owned by another edge may be shared: arrows
 * into the same node merge (same group), and arrows of one fan-out bundle
 * share their trunk.
 */
export function sharable(occ: Occupancy, owner: number, group: string, bundle: string | null): boolean {
  return occ.group[owner] === group || (bundle !== null && occ.bundle[owner] === bundle);
}

/**
 * Returns the owner that stands for a stretch shared by the arrows of one
 * fan-out bundle, or of one merge group (DD-061). A grid element has one
 * owner; left to the arrow that took it last, a trunk would look like that
 * one arrow, and an arrow that may merge with it (or leave its step with
 * it) would run along the whole trunk, beside arrows it has nothing in
 * common with. The trunk's owner shares only what the trunk shares: a
 * bundle's trunk belongs to no merge group, a merge's trunk to no bundle.
 */
export function trunkOwner(occ: Occupancy, sharing: "bundle" | "group", key: string): number {
  const name = `${sharing}|${key}`;
  let owner = occ.trunks.get(name);
  if (owner === undefined) {
    owner = occ.group.length;
    occ.trunks.set(name, owner);
    // A group no arrow has (edge groups start with a node id, which has a colon)
    occ.group.push(sharing === "group" ? key : `trunk of ${key}`);
    occ.bundle.push(sharing === "bundle" ? key : null);
  }
  return owner;
}

/**
 * Who another arrow is to the arrow being searched, by owner number plus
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
 * another edge's run on the way in. {@link pointCost} adds the way out; the
 * search computes this once for both turns of a step (DD-091).
 */
function turnCost(grid: Grid, occ: Occupancy, idx: number, i: number, j: number, inDir: Dir, foe: Uint8Array): number {
  const used = foe[occ.bend[idx] + 1] || foe[occ.hPass[idx] + 1] || foe[occ.vPass[idx] + 1];
  return BEND_COST + (used ? occ.conflictCost : 0) + nearContinuationCost(grid, occ, i, j, inDir, foe);
}

/**
 * Cost of moving along the grid segment (i,j)-(ni,nj) close and parallel to
 * another edge on a neighbouring grid line (any edge, own merges included),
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
 * edge running along the same line.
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
 * Fills the relations of every owner on the grid to one arrow, in buffers
 * that grow with the owners.
 */
function relations(buffers: SearchBuffers, occ: Occupancy, myGroup: string, myBundle: string | null, kin: Foe): Relations {
  const owners = occ.group.length;
  if (buffers.foe.length < owners + 1) {
    buffers.foe = new Uint8Array(2 * (owners + 1));
    buffers.kin = new Uint8Array(2 * (owners + 1));
  }
  const { foe, kin: kinOf } = buffers;
  foe[0] = 0;
  for (let o = 0; o < owners; o++) foe[o + 1] = sharable(occ, o, myGroup, myBundle) ? 0 : 1;
  kinOf.fill(0, 0, owners + 1);
  return { foe, kin: kinOf, isKin: kin, wronged: buffers.wronged };
}

/**
 * Searches the cheapest route between any free source port and any free
 * target port.
 */
export function searchRoute(
  sources: readonly Anchor[],
  targets: readonly Anchor[],
  grid: Grid,
  occ: Occupancy,
  myGroup: string,
  myBundle: string | null,
  loop: boolean,
  buffers: SearchBuffers,
  area: Window | null,
  ownBars: ReadonlySet<number>,
  startTree: TreePart | null = null,
  joinTree: TreePart | null = null,
  ends: readonly number[] = [],
  kin: Foe = () => false
): SearchResult | null {
  const { xs, ys } = grid;
  /** Bending on another packed node's reserved stub end (DD-044) */
  const reservedBend = (idx: number): number => {
    const owner = grid.reserved[idx];
    return owner >= 0 && !ends.includes(owner) ? RESERVED_BEND_COST : 0;
  };
  /** Passing over the stub end of another packed node's fixed way in (DD-095) */
  const reservedPass = (idx: number): number => {
    const owner = grid.reservedIn[idx];
    return owner >= 0 && !ends.includes(owner) ? RESERVED_PASS_COST : 0;
  };
  const rel = relations(buffers, occ, myGroup, myBundle, kin);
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

  // Joining the arrows into the same node: every point of them is a goal,
  // and following them on to the node costs what merging costs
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
  // Branching off the arrows of the same bundle: start anywhere on them,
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
        points.unshift(...route.points.slice(0, k));
        source = route.source;
      }
      if (goal >= targets.length) {
        // Joined a branch: its path from there on comes last
        const { route, at: k } = joinGoals[goal - targets.length];
        points.push(...route.points.slice(k + 1));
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
      // Off the grid, into a step, through a node, or sideways in a bar (Grid.moves)
      if (!(open & (1 << next))) continue;
      const ni = i + DX[next];
      const nj = j + DY[next];
      if (ni < i0 || nj < j0 || ni > i1 || nj > j1) continue;
      const nidx = nj * nx + ni;
      const horizontal = next === 0 || next === 2;
      const segIdx = horizontal ? j * nx + (i < ni ? i : ni) : (j < nj ? j : nj) * nx + i;
      // Not through the arrow's own bar (DD-036)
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
        (!loop && next === 3 ? length * UPWARD_COST_PER_PX : 0) +
        // Charged once per bar: when the segment that starts outside it crosses it
        (crossedBar >= 0 && barAt[idx] < 0 ? (grid.bands.has(crossedBar) ? BAND_CROSSING_COST + bandEdgeCost(grid, crossedBar, xs[i]) : BAR_CROSSING_COST) : 0);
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

/** Bending where a packed node's fixed port ends its stub (DD-044) */
const RESERVED_BEND_COST = 400;

/**
 * Passing straight over where another packed node's fixed way in ends its
 * stub (DD-095): the arrow into that node, routed later, would have to
 * cross this one to reach its stub
 */
const RESERVED_PASS_COST = 15;

/** Passing through a fork/join bar that is not the arrow's own (DD-036) */
const BAR_CROSSING_COST = 150;

/** Crossing the thin part of a step across lanes that are not neighbours (DD-124): as crossing an arrow */
const BAND_CROSSING_COST = CROSSING_COST;
