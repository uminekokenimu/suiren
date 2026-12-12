/**
 * The grid of the edge router (router.ts): what it is asked for and gives
 * back, the ports of each step, the sparse grid of lines that arrows may
 * run on (tracks, and the lines of the ports), who occupies its points and
 * segments, and what it costs to leave or enter a step at each port.
 */

import type { Point, PositionedNode } from "./types.js";

/** A single edge to route. */
export interface RouteRequest {
  /** Source node ID */
  readonly from: string;
  /** Target node ID */
  readonly to: string;
  /** True for an edge that loops back up; it may leave upward and enter from below freely */
  readonly loop?: boolean;
  /** True when the edge has a label; other edges avoid crossing its first run, where the label goes */
  readonly labeled?: boolean;
  /** Kind of line (style and heads, DD-048); only arrows of the same kind merge or share a trunk */
  readonly kind?: string;
}

/** A routing track: a line that routes may follow. */
export interface Track {
  /** X coordinate (vertical track) or Y coordinate (horizontal track) */
  readonly position: number;
  /** 0 for the most preferred track of its gutter or corridor, growing outward */
  readonly preference: number;
}

/** Input of the router. */
export interface RouterInput {
  readonly nodes: readonly PositionedNode[];
  readonly edges: readonly RouteRequest[];
  /** Vertical routing tracks (in the gutters between lanes) */
  readonly trackXs: readonly Track[];
  /** Horizontal routing tracks (in the corridors between rows) */
  readonly trackYs: readonly Track[];
  /**
   * Nodes packed side by side with their siblings (DD-033), mapped to their
   * group number: arrows enter them from the left and leave them to the
   * right, so every gap between columns carries a tidy comb, and the
   * arrows of one group into the same node merge into one trunk
   */
  readonly packed?: ReadonlyMap<string, number>;
  /**
   * Steps of the search after which the routing gives up with a
   * LayoutError (DD-073); default: no limit
   */
  readonly maxWork?: number;
}

/** Output of the router. */
export interface RouterOutput {
  /** Full polyline of every edge (port to port), in input order */
  readonly routes: readonly (readonly Point[])[];
  /**
   * Number of unavoidable conflicts (shared segments, touching bends, or
   * edges that could not be routed). Zero means a clean result.
   */
  readonly conflicts: number;
  /**
   * How much searching the routes took: steps of the search over all edges.
   * The same on every machine, unlike time (DD-066).
   */
  readonly work: number;
}

/** Direction index: 0 = right (+x), 1 = down (+y), 2 = left, 3 = up. */
export type Dir = 0 | 1 | 2 | 3;

export const DX = [1, 0, -1, 0] as const;

export const DY = [0, 1, 0, -1] as const;

/** Distance below which two parallel runs count as "close" */
const PROXIMITY_DISTANCE = 14;

/** Clearance kept between routes and node outlines. */
export const NODE_CLEARANCE = 4;

/** Arrow ends closer than this on one side of a node crowd each other (DD-048) */
export const PORT_SPACING = 16;

/** Port offsets along the left and right sides of a node. */
const SIDE_PORT_OFFSETS = [0, -10, 10] as const;

/** Port offsets along the top and bottom sides of a node. */
const END_PORT_OFFSETS = [0, -16, 16, -32, 32] as const;

const OFF_CENTER_PORT_COST = 25;

/** Off-center ports of a diamond sit on its slanted sides; use them only when the tips are taken */
const DIAMOND_OFF_CENTER_PORT_COST = 2000;

/**
 * Leaving a diamond downward from a lower slanted side, or entering it from
 * above on an upper slanted side, keeps the flow direction; when the tips
 * are taken this beats leaving from the top tip against the flow
 * (AGAINST_FLOW_COST plus the detour), but never beats a free tip.
 */
const DIAMOND_SLANT_WITH_FLOW_COST = 120;

/** Using a node side for both incoming and outgoing edges makes the direction hard to read */
const MIXED_SIDE_COST = 40;

/** Leaving a node upward or entering it from below goes against the flow. */
const AGAINST_FLOW_COST = 150;

/** Per grid step along a track, times the track's preference index */
const TRACK_PREFERENCE_COST = 0.5;

export interface Port {
  readonly node: PositionedNode;
  /** Outward direction of the port */
  readonly side: Dir;
  readonly point: Point;
  readonly key: string;
  readonly offCenter: boolean;
}

export interface Grid {
  readonly xs: number[];
  readonly ys: number[];
  /** Preference cost of moving along each vertical line (index of xs) */
  readonly xCost: Float64Array;
  /** Preference cost of moving along each horizontal line (index of ys) */
  readonly yCost: Float64Array;
  /** Point is free of node interiors */
  readonly validPoint: Uint8Array;
  /** Horizontal segment (i,j)-(i+1,j) is blocked by a node */
  readonly hBlocked: Uint8Array;
  /** Vertical segment (i,j)-(i,j+1) is blocked by a node */
  readonly vBlocked: Uint8Array;
  /** Fork/join bar (node index) a point lies in, or -1 */
  readonly barAt: Int32Array;
  /** Fork/join bar (node index) a vertical segment passes through, or -1 */
  readonly vBar: Int32Array;
  /**
   * Packed node (index) whose fixed port ends its stub at the point, or -1
   * (DD-044): other arrows should not bend there before that node is routed
   */
  readonly reserved: Int32Array;
  /**
   * The same for the stub ends of fixed ports into a packed node only
   * (DD-095): an arrow that passes over one would be crossed by the arrow
   * into that node
   */
  readonly reservedIn: Int32Array;
  /**
   * Per vertical line (index of xs): bit 1 when the line to its left, bit 2
   * when the line to its right lies closer than PROXIMITY_DISTANCE, so that
   * a run beside an arrow there costs more (see {@link closeLines})
   */
  readonly closeX: Uint8Array;
  /** The same per horizontal line (index of ys): bit 1 above, bit 2 below */
  readonly closeY: Uint8Array;
  /**
   * Per point, bit `1 << dir` for each direction a route may move on from
   * it, as far as the grid alone tells: to a point of the grid that is free
   * of node interiors, along a segment no node blocks, and inside a fork or
   * join bar only up or down (DD-036). Read once per step of the search
   * instead of five arrays per move (DD-091)
   */
  readonly moves: Uint8Array;
}

/** Occupancy of grid elements by already routed edges (-1 = free). */
export interface Occupancy {
  readonly hSeg: Int32Array;
  readonly vSeg: Int32Array;
  /** Edge running horizontally straight through the point */
  readonly hPass: Int32Array;
  /** Edge running vertically straight through the point */
  readonly vPass: Int32Array;
  /** Edge bending (or attaching a port stub with a bend) at the point */
  readonly bend: Int32Array;
  /** Edge whose port stub ends at the point, or whose first run, where its label goes, passes through it */
  readonly anchor: Int32Array;
  /** Edge whose arrowhead is at the port that the point leads to (DD-074) */
  readonly head: Int32Array;
  /** Port use: "out" for a source port, "in:<group>" for a target port */
  readonly portUse: Map<string, string>;
  /**
   * Merge group of each routed edge (indexed by edge). Edges into the same
   * node of the same kind (loop or not) may share their final path and entry
   * point, like a join in a flowchart.
   */
  readonly group: string[];
  /**
   * Fan-out bundle of each edge, or null: plain arrows leaving the same node
   * that has many of them may share their first stretch, like a bus
   */
  readonly bundle: (string | null)[];
  /**
   * Owners that stand for a stretch several arrows share (DD-061): an index
   * past the edges in `group` and `bundle`, keyed by the kind of sharing and
   * its group or bundle. See {@link trunkOwner}.
   */
  readonly trunks: Map<string, number>;
  /**
   * The steps of each owner: an arrow's two ends, and for a trunk the step
   * its arrows share. Two arrows that have a step in common are kin, and
   * crossing one's kin costs more than crossing a stranger (DD-074)
   */
  readonly steps: (readonly string[])[];
  /** Directions ("in"/"out") already used per node side, keyed "nodeId|side" */
  readonly sideUse: Map<string, Set<"in" | "out">>;
  /** Ports of each node, to keep arrows on one side apart (DD-048) */
  readonly nodePorts: ReadonlyMap<string, readonly Port[]>;
  /** The same ports by the node's index, as the grid names a bar (DD-061) */
  readonly portsOfNode: readonly (readonly Port[])[];
  /** Cost of a conflict: more than any clean route across the whole drawing */
  readonly conflictCost: number;
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Returns the bounding box of a node, grown by the given margin.
 */
function nodeBox(node: PositionedNode, margin: number): Box {
  return {
    left: node.x - node.width / 2 - margin,
    right: node.x + node.width / 2 + margin,
    top: node.y - node.height / 2 - margin,
    bottom: node.y + node.height / 2 + margin,
  };
}

/**
 * Sorts numbers ascending and removes near-duplicates.
 */
function uniqueSorted(values: readonly number[]): number[] {
  const sorted = [...values].map((v) => Math.round(v * 100) / 100).sort((a, b) => a - b);
  const result: number[] = [];
  for (const v of sorted) {
    if (result.length === 0 || v - result[result.length - 1] > 0.01) {
      result.push(v);
    }
  }
  return result;
}

/**
 * Finds the index of a coordinate in a sorted list (exact match after rounding).
 */
function indexOf(list: readonly number[], value: number): number {
  const v = Math.round(value * 100) / 100;
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (Math.abs(list[mid] - v) <= 0.01) return mid;
    if (list[mid] < v) lo = mid + 1;
    else hi = mid - 1;
  }
  return -1;
}

/**
 * Computes the point where a port sits on the outline of a node.
 * Decision nodes are diamonds, so off-center ports lie on the slanted edges;
 * start and end nodes are pills with round ends.
 */
function portPoint(node: PositionedNode, side: Dir, offset: number): Point {
  const hw = node.width / 2;
  const hh = node.height / 2;
  const diamond = node.type === "decision";
  if (node.type === "start" || node.type === "end") {
    // Pill: semicircular ends of radius r on its short axis. In the flow
    // space of horizontal lanes (DD-043) the pill stands upright, so the
    // round ends are at the top and bottom
    const r = Math.min(hw, hh);
    const across = side === 0 || side === 2 ? hw : hh;
    const along = side === 0 || side === 2 ? hh : hw;
    const roundEnd = across >= along;
    const straight = (roundEnd ? across : along) - r;
    const reach = roundEnd
      ? straight + Math.sqrt(Math.max(0, r * r - offset * offset))
      : Math.sqrt(Math.max(0, r * r - Math.max(0, Math.abs(offset) - straight) ** 2)) + (across - r);
    return side === 0 || side === 2
      ? { x: node.x + (side === 0 ? reach : -reach), y: node.y + offset }
      : { x: node.x + offset, y: node.y + (side === 1 ? reach : -reach) };
  }
  if (side === 0 || side === 2) {
    const reach = diamond ? hw * (1 - Math.abs(offset) / hh) : hw;
    return { x: node.x + (side === 0 ? reach : -reach), y: node.y + offset };
  }
  const reach = diamond ? hh * (1 - Math.abs(offset) / hw) : hh;
  return { x: node.x + offset, y: node.y + (side === 1 ? reach : -reach) };
}

/**
 * Lists all candidate ports of a node. `extraOffsets` adds top and bottom
 * ports (used to line up a fork/join bar with each of its branches).
 */
export function nodePorts(node: PositionedNode, extraOffsets: readonly number[] = []): Port[] {
  const ports: Port[] = [];
  for (const side of [0, 1, 2, 3] as const) {
    const horizontalSide = side === 0 || side === 2;
    // A long side takes the spread ports, a short side the close ones: with
    // horizontal lanes (DD-043) a step stands on end, so its long sides face
    // across the flow and its short sides the flow. Extra offsets stay
    // exact, so a bar's port lands on its branch's line
    const long = horizontalSide ? node.height > node.width : node.width >= node.height;
    const offsets = horizontalSide
      ? long
        ? END_PORT_OFFSETS
        : SIDE_PORT_OFFSETS
      : [...new Set([...(long ? END_PORT_OFFSETS : SIDE_PORT_OFFSETS), ...extraOffsets])];
    // Ports keep clear of a box's corners; a diamond's slanted sides take
    // them up to near its tips (horizontal lanes draw it tall and narrow)
    const limit =
      node.type === "decision"
        ? (horizontalSide ? node.height : node.width) / 2 - 8
        : horizontalSide
          ? node.height / 2 - (long ? 12 : 8)
          : node.width / 2 - (long ? 12 : 8);
    for (const offset of offsets) {
      if (Math.abs(offset) > limit) continue;
      // On the grid's 0.01 px precision, so that a stub meets the grid exactly
      const exact = portPoint(node, side, offset);
      ports.push({
        node,
        side,
        point: { x: Math.round(exact.x * 100) / 100, y: Math.round(exact.y * 100) / 100 },
        key: `${node.id}|${side}|${offset}`,
        offCenter: offset !== 0,
      });
    }
  }
  return ports;
}

/** Index of the first value greater than v in an ascending list (its length when none). */
function firstAbove(values: readonly number[], v: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] > v) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Index of the last value less than v in an ascending list (-1 when none). */
function lastBelow(values: readonly number[], v: number): number {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/**
 * Marks, for each grid line, whether the line before it (bit 1) and the
 * line after it (bit 2) lie closer than PROXIMITY_DISTANCE: the lines that
 * the search looks at for running close beside another arrow.
 *
 * @param values - Positions of the lines, ascending
 * @returns The two bits per line
 */
export function closeLines(values: readonly number[]): Uint8Array {
  const close = new Uint8Array(values.length);
  for (let k = 0; k < values.length; k++) {
    if (k > 0 && Math.abs(values[k - 1] - values[k]) < PROXIMITY_DISTANCE) close[k] |= 1;
    if (k + 1 < values.length && Math.abs(values[k + 1] - values[k]) < PROXIMITY_DISTANCE) close[k] |= 2;
  }
  return close;
}

/**
 * Builds the routing grid and precomputes which points and segments are
 * blocked by nodes.
 */
export function buildGrid(input: RouterInput, ports: readonly Port[]): Grid {
  const xValues: number[] = input.trackXs.map((t) => t.position);
  const yValues: number[] = input.trackYs.map((t) => t.position);
  for (const port of ports) {
    if (port.side === 0 || port.side === 2) yValues.push(port.point.y);
    else xValues.push(port.point.x);
  }
  const xs = uniqueSorted(xValues);
  const ys = uniqueSorted(yValues);
  const nx = xs.length;
  const ny = ys.length;
  // Fork/join bars are thin: other arrows may cross them vertically (DD-036)
  const boxes = input.nodes.filter((n) => n.type !== "parallel").map((n) => nodeBox(n, NODE_CLEARANCE));
  const allBoxes = input.nodes.map((n) => nodeBox(n, NODE_CLEARANCE));
  const bars = input.nodes
    .map((n, k) => ({ n, k, b: nodeBox(n, NODE_CLEARANCE) }))
    .filter((x) => x.n.type === "parallel");

  const xCost = new Float64Array(nx);
  const yCost = new Float64Array(ny);
  for (const t of input.trackXs) {
    const i = indexOf(xs, t.position);
    if (i >= 0) xCost[i] = Math.max(xCost[i], t.preference * TRACK_PREFERENCE_COST);
  }
  for (const t of input.trackYs) {
    const j = indexOf(ys, t.position);
    if (j >= 0) yCost[j] = Math.max(yCost[j], t.preference * TRACK_PREFERENCE_COST);
  }

  const validPoint = new Uint8Array(nx * ny);
  const hBlocked = new Uint8Array(nx * ny);
  const vBlocked = new Uint8Array(nx * ny);
  const barAt = new Int32Array(nx * ny).fill(-1);
  const vBar = new Int32Array(nx * ny).fill(-1);

  // Each box marks the grid points and segments it covers (found by binary
  // search), instead of testing every point against every box
  validPoint.fill(1);
  for (const box of allBoxes) {
    // Points strictly inside, segments that overlap the box
    const i0 = firstAbove(xs, box.left);
    const i1 = lastBelow(xs, box.right);
    const j0 = firstAbove(ys, box.top);
    const j1 = lastBelow(ys, box.bottom);
    for (let j = j0; j <= j1; j++) {
      for (let i = Math.max(0, i0 - 1); i <= Math.min(nx - 2, i1); i++) hBlocked[j * nx + i] = 1;
    }
  }
  for (const box of boxes) {
    const i0 = firstAbove(xs, box.left);
    const i1 = lastBelow(xs, box.right);
    const j0 = firstAbove(ys, box.top);
    const j1 = lastBelow(ys, box.bottom);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) validPoint[j * nx + i] = 0;
    }
    for (let i = i0; i <= i1; i++) {
      for (let j = Math.max(0, j0 - 1); j <= Math.min(ny - 2, j1); j++) vBlocked[j * nx + i] = 1;
    }
  }
  // The first bar (in node order) that covers a point or segment owns it
  for (const { k, b: box } of bars) {
    const i0 = firstAbove(xs, box.left);
    const i1 = lastBelow(xs, box.right);
    const j0 = firstAbove(ys, box.top);
    const j1 = lastBelow(ys, box.bottom);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) if (barAt[j * nx + i] < 0) barAt[j * nx + i] = k;
      for (let j = Math.max(0, j0 - 1); j <= Math.min(ny - 2, j1); j++) if (vBar[j * nx + i] < 0) vBar[j * nx + i] = k;
    }
  }

  const moves = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      // A bar's box blocks every horizontal segment that touches a point
      // inside it (the boxes above), so no move sideways leaves or enters a bar
      let open = 0;
      if (i + 1 < nx && validPoint[idx + 1] && !hBlocked[idx]) open |= 1;
      if (j + 1 < ny && validPoint[idx + nx] && !vBlocked[idx]) open |= 2;
      if (i > 0 && validPoint[idx - 1] && !hBlocked[idx - 1]) open |= 4;
      if (j > 0 && validPoint[idx - nx] && !vBlocked[idx - nx]) open |= 8;
      moves[idx] = open;
    }
  }
  return {
    xs, ys, xCost, yCost, validPoint, hBlocked, vBlocked, barAt, vBar, moves,
    reserved: new Int32Array(nx * ny).fill(-1),
    reservedIn: new Int32Array(nx * ny).fill(-1),
    closeX: closeLines(xs),
    closeY: closeLines(ys),
  };
}

/**
 * Checks whether an axis-aligned segment passes through any node other than
 * the excluded one.
 */
function segmentHitsNode(
  a: Point,
  b: Point,
  nodes: readonly PositionedNode[],
  excludeId: string
): boolean {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  const boxes = clearanceBoxes(nodes);
  for (let k = 0; k < nodes.length; k++) {
    if (nodes[k].id === excludeId) continue;
    const box = boxes[k];
    if (left < box.right && right > box.left && top < box.bottom && bottom > box.top) return true;
  }
  return false;
}

/** The boxes of {@link clearanceBoxes}, per list of nodes */
const boxesOf = new WeakMap<readonly PositionedNode[], readonly Box[]>();

/**
 * The box of every node grown by NODE_CLEARANCE, in the order of the list,
 * computed once per list (the nodes of a routing do not move while it runs).
 */
function clearanceBoxes(nodes: readonly PositionedNode[]): readonly Box[] {
  let boxes = boxesOf.get(nodes);
  if (!boxes) {
    boxes = nodes.map((n) => nodeBox(n, NODE_CLEARANCE));
    boxesOf.set(nodes, boxes);
  }
  return boxes;
}

/** Where a port's stub meets the grid: the grid point and the stub's length. */
export interface Reach {
  readonly point: number;
  readonly stubLength: number;
}

/** A port connected to the grid through a straight stub. */
export interface Anchor {
  readonly port: Port;
  /** Grid point index where the stub meets the grid */
  readonly point: number;
  readonly stubLength: number;
  /** Fixed cost of using this port */
  readonly cost: number;
}

/**
 * Connects a port to the first usable grid point in its outward direction.
 * Returns null when the port cannot reach the grid.
 *
 * @param reaches - Where each port meets the grid, filled as ports are
 *   asked for: that depends only on the port and the grid, so a routing
 *   finds it once per port instead of once per arrow (DD-091)
 * @param slant - Pass over the unusable lines inside the whole clearance of
 *   a diamond's box, not only near the port (DD-121); not kept in `reaches`
 */
export function anchorPort(
  port: Port,
  grid: Grid,
  nodes: readonly PositionedNode[],
  isSource: boolean,
  sideUse: ReadonlyMap<string, ReadonlySet<"in" | "out">>,
  loop: boolean,
  reaches?: Map<Port, Reach | null>,
  slant = false
): Anchor | null {
  let reach = slant ? portReach(port, grid, nodes, true) : reaches?.get(port);
  if (reach === undefined) {
    reach = portReach(port, grid, nodes);
    reaches?.set(port, reach);
  }
  if (reach === null) return null;
  const { point: idx, stubLength } = reach;
  const side = port.side;
  let cost = 0;
  if (port.offCenter) {
    if (port.node.type !== "decision") cost += OFF_CENTER_PORT_COST;
    else if (!loop && (isSource ? side === 1 : side === 3)) cost += DIAMOND_SLANT_WITH_FLOW_COST;
    else cost += DIAMOND_OFF_CENTER_PORT_COST;
  }
  const opposite = isSource ? "in" : "out";
  if (sideUse.get(`${port.node.id}|${side}`)?.has(opposite)) cost += MIXED_SIDE_COST;
  if (!loop && isSource && side === 3) cost += AGAINST_FLOW_COST;
  if (!loop && !isSource && side === 1) cost += AGAINST_FLOW_COST;
  return { port, point: idx, stubLength, cost };
}

/**
 * Where a port meets the grid: the first usable grid point in its outward
 * direction and the length of the stub to it, or null when the stub would
 * pass through another step or no such point exists.
 */
function portReach(port: Port, grid: Grid, nodes: readonly PositionedNode[], slant = false): Reach | null {
  const { xs, ys } = grid;
  const nx = xs.length;
  const { point, side } = port;
  let i: number;
  let j: number;
  // The nearest grid line beyond the port (binary search); a line inside the
  // node's own clearance (another step's port line) that is no usable point
  // is passed over for the next one (bars, taller at large font sizes, too).
  // With `slant`, a port on a diamond's slanted side, which lies inside the
  // corner of its box, passes over such lines as far as that box's clearance
  // (DD-121)
  const { node } = port;
  const corner = !slant ? 0 : side === 0 || side === 2 ? node.width / 2 - Math.abs(point.x - node.x) : node.height / 2 - Math.abs(point.y - node.y);
  const inClearance = (at: number): boolean => Math.abs(at - (side === 0 || side === 2 ? point.x : point.y)) <= corner + NODE_CLEARANCE + 0.5;
  const unusable = (idx: number): boolean => !grid.validPoint[idx] || grid.barAt[idx] >= 0;
  if (side === 0 || side === 2) {
    j = indexOf(ys, point.y);
    if (j < 0) return null;
    i = side === 0 ? firstAbove(xs, point.x + 0.5) : lastBelow(xs, point.x - 0.5);
    while (i >= 0 && i < nx && inClearance(xs[i]) && unusable(j * nx + i)) i += side === 0 ? 1 : -1;
    if (i >= nx) i = -1;
  } else {
    i = indexOf(xs, point.x);
    if (i < 0) return null;
    j = side === 1 ? firstAbove(ys, point.y + 0.5) : lastBelow(ys, point.y - 0.5);
    while (j >= 0 && j < ys.length && inClearance(ys[j]) && unusable(j * nx + i)) j += side === 1 ? 1 : -1;
    if (j >= ys.length) j = -1;
  }
  if (i < 0 || j < 0) return null;
  const idx = j * nx + i;
  if (!grid.validPoint[idx] || grid.barAt[idx] >= 0) return null;
  const end = { x: xs[i], y: ys[j] };
  if (segmentHitsNode(point, end, nodes, port.node.id)) return null;

  return { point: idx, stubLength: Math.abs(end.x - point.x) + Math.abs(end.y - point.y) };
}
