/**
 * Orthogonal edge router for swimlane diagrams.
 *
 * Edges are routed one by one with an A* search on a sparse grid. The grid
 * lines are the routing tracks supplied by the layout engine (vertical tracks
 * in the gutters between lanes, horizontal tracks in the corridors between
 * rows) plus the lines through every node port. A route may only run along
 * grid lines, never enters a node, and avoids sharing a segment or a bend
 * point with an already routed edge. See DD-010 (docs/decisions/).
 *
 * This module decides the order of the arrows, which of them share ports
 * and trunks, and where each may go; routegrid.ts holds the grid and the
 * ports, routesearch.ts the search of one route.
 */

import type { Point, PositionedNode } from "./types.js";
import { NODE_CLEARANCE, PORT_SPACING, nodePorts, connectedOffsets, overItsLane, buildGrid, anchorPort, underSolid } from "./routegrid.js";
import type { RouteRequest, RouterInput, RouterOutput, Dir, Port, Grid, Occupancy, Anchor, Reach } from "./routegrid.js";
import { CONFLICT_COST, newQueue, sharable, trunkOwner, searchRoute, growTree } from "./routesearch.js";
import type { Foe, SearchResult, SearchBuffers, Tree, TreePart, TreePoint, Window } from "./routesearch.js";
import { drawnRoute, searchAgain, straightenAsides } from "./routemend.js";

export type { RouteRequest, Track, RouterInput, RouterOutput } from "./routegrid.js";
export { isWorkLimitError } from "./routesearch.js";

/**
 * Leaving a diamond by a side tip that faces another branch's target, while
 * one's own target lies elsewhere: that branch (routed later, being longer)
 * would otherwise find its straight way taken.
 */
const TIP_FACING_OTHER_COST = 100;

/**
 * Up to this many arrows into one step, an arrow that climbs to join the
 * others is searched again in a wider window (DD-074)
 */
const CLIMB_RETRY_MAX = 8;

/**
 * Records a found route in the occupancy tables and returns the number of
 * conflicts it introduced.
 */
function commitRoute(
  edgeIndex: number,
  result: SearchResult,
  grid: Grid,
  occ: Occupancy,
  edge: RouteRequest
): number {
  const nx = grid.xs.length;
  const pts = result.points;
  let conflicts = 0;
  const myGroup = occ.group[edgeIndex];
  const myBundle = occ.bundle[edgeIndex];
  const foe: Foe = (owner) =>
    owner >= 0 && owner !== edgeIndex && !sharable(occ, owner, myGroup, myBundle);
  /**
   * The owner of an element once this arrow takes it: the arrow itself, or
   * the trunk it now shares with the arrow or trunk that was there (DD-061)
   */
  // The trunks this arrow may share, found on first use (DD-091: once per
  // route, not once per element)
  let bundleTrunk = -1;
  let groupTrunk = -1;
  const taken = (previous: number): number => {
    if (previous < 0 || previous === edgeIndex || foe(previous)) return edgeIndex;
    const sameGroup = occ.group[previous] === myGroup;
    const sameBundle = myBundle !== null && occ.bundle[previous] === myBundle;
    // The same step to the same step twice (two labels): both may share on
    if (sameGroup && sameBundle) return edgeIndex;
    const trunk = sameBundle
      ? bundleTrunk < 0 ? (bundleTrunk = trunkOwner(occ, "bundle", myBundle)) : bundleTrunk
      : groupTrunk < 0 ? (groupTrunk = trunkOwner(occ, "group", myGroup)) : groupTrunk;
    // A bundle's arrows share the step they leave, a merge's the step they enter
    occ.steps[trunk] ??= [sameBundle ? edge.from : edge.to];
    return trunk;
  };

  const dirBetween = (a: number, b: number): Dir => {
    const ai = a % nx;
    const aj = Math.floor(a / nx);
    const bi = b % nx;
    const bj = Math.floor(b / nx);
    if (bi > ai) return 0;
    if (bi < ai) return 2;
    if (bj > aj) return 1;
    return 3;
  };

  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const d = dirBetween(a, b);
    if (d === 0 || d === 2) {
      const seg = Math.floor(a / nx) * nx + Math.min(a % nx, b % nx);
      if (foe(occ.hSeg[seg])) conflicts++;
      occ.hSeg[seg] = taken(occ.hSeg[seg]);
    } else {
      const seg = Math.min(Math.floor(a / nx), Math.floor(b / nx)) * nx + (a % nx);
      if (foe(occ.vSeg[seg])) conflicts++;
      occ.vSeg[seg] = taken(occ.vSeg[seg]);
      // An arrow that crosses a bar (DD-036) on the line of one of the bar's
      // ports runs where that port's stub would: the port is taken (DD-061)
      const bar = grid.vBar[seg];
      if (bar >= 0) {
        for (const port of occ.portsOfNode[bar]) {
          const upright = port.side === 1 || port.side === 3;
          if (upright && Math.abs(port.point.x - grid.xs[a % nx]) < 0.01 && !occ.portUse.has(port.key)) occ.portUse.set(port.key, "crossed");
        }
      }
    }
  }

  for (let k = 0; k < pts.length; k++) {
    const idx = pts[k];
    const inDir: Dir = k === 0 ? result.source.port.side : dirBetween(pts[k - 1], idx);
    const outDir: Dir =
      k === pts.length - 1
        ? (((result.target.port.side + 2) % 4) as Dir)
        : dirBetween(idx, pts[k + 1]);
    const others = foe;
    if (inDir === outDir) {
      const horizontal = inDir === 0 || inDir === 2;
      if (others(occ.bend[idx]) || others(horizontal ? occ.hPass[idx] : occ.vPass[idx])) {
        conflicts++;
      }
      if (horizontal) occ.hPass[idx] = taken(occ.hPass[idx]);
      else occ.vPass[idx] = taken(occ.vPass[idx]);
    } else {
      if (others(occ.bend[idx]) || others(occ.hPass[idx]) || others(occ.vPass[idx])) {
        conflicts++;
      }
      occ.bend[idx] = taken(occ.bend[idx]);
    }
  }

  occ.anchor[pts[0]] = edgeIndex;
  occ.anchor[pts[pts.length - 1]] = edgeIndex;
  // Where its heads are: at its target, and at its source when it has two (DD-048)
  const heads = edge.kind?.split("|")[1] ?? "end";
  if (heads !== "none") occ.head[pts[pts.length - 1]] = edgeIndex;
  if (heads === "both") occ.head[pts[0]] = edgeIndex;
  if (edge.labeled) {
    // Keep the first run free of crossings: the label is placed there
    for (let k = 1; k < pts.length; k++) {
      occ.anchor[pts[k]] = edgeIndex;
      if (k + 1 < pts.length && dirBetween(pts[k - 1], pts[k]) !== dirBetween(pts[k], pts[k + 1])) break;
    }
  }
  occ.portUse.set(result.source.port.key, myBundle === null ? "out" : `out:${myBundle}`);
  occ.portUse.set(result.target.port.key, `in:${myGroup}`);
  // Keep other arrows clear of the ends (DD-048): no other arrowhead, and no
  // arrow the other way, within PORT_SPACING on the same side
  for (const [port, use] of [[result.target.port, `near-in:${myGroup}`], [result.source.port, "near-out"]] as const) {
    for (const other of occ.nodePorts.get(port.node.id) ?? []) {
      if (other.side !== port.side || other.key === port.key || occ.portUse.has(other.key)) continue;
      if (Math.abs(other.point.x - port.point.x) + Math.abs(other.point.y - port.point.y) < PORT_SPACING) occ.portUse.set(other.key, use);
    }
  }
  const mark = (port: Port, direction: "in" | "out"): void => {
    const key = `${port.node.id}|${port.side}`;
    const set = occ.sideUse.get(key) ?? new Set<"in" | "out">();
    set.add(direction);
    occ.sideUse.set(key, set);
  };
  mark(result.source.port, "out");
  mark(result.target.port, "in");
  return conflicts;
}

/** Extra grid lines around the two nodes that the first search may use */
const SEARCH_WINDOW_MARGIN = 10;

/** A join bar with at least this many arrows in and one out is a kit (DD-042) */
const KIT_MIN = 4;

/** A node with more outgoing arrows than this bundles them (fan-out) */
const FAN_OUT_BUNDLE_MIN = 3;

/** A node whose arrows go to this many other lanes bundles them too: a broadcast (DD-048) */
const BROADCAST_LANES = 3;

/**
 * A decision bundles its branches only beyond this many: up to it, tips and
 * slanted sides give every branch (and its label) its own way out
 */
const DECISION_BUNDLE_MIN = 6;

/**
 * Finds the grid window around a set of anchors, widened by a margin. Returns
 * null when the window would cover nearly the whole grid anyway.
 */
function searchWindow(anchors: readonly Anchor[], grid: Grid): Window | null {
  if (anchors.length === 0) return null;
  const nx = grid.xs.length;
  const ny = grid.ys.length;
  let i0 = nx;
  let i1 = 0;
  let j0 = ny;
  let j1 = 0;
  for (const a of anchors) {
    const i = a.point % nx;
    const j = Math.floor(a.point / nx);
    i0 = Math.min(i0, i);
    i1 = Math.max(i1, i);
    j0 = Math.min(j0, j);
    j1 = Math.max(j1, j);
  }
  const result = {
    i0: Math.max(0, i0 - SEARCH_WINDOW_MARGIN),
    i1: Math.min(nx - 1, i1 + SEARCH_WINDOW_MARGIN),
    j0: Math.max(0, j0 - SEARCH_WINDOW_MARGIN),
    j1: Math.min(ny - 1, j1 + SEARCH_WINDOW_MARGIN),
  };
  const size = (result.i1 - result.i0 + 1) * (result.j1 - result.j0 + 1);
  return size > 0.8 * nx * ny ? null : result;
}

/**
 * Grows a search window by four times its margin on every side. Returns null
 * when it would cover nearly the whole grid (the next search uses all of it).
 */
function widen(area: Window, grid: Grid): Window | null {
  const nx = grid.xs.length;
  const ny = grid.ys.length;
  const grow = 4 * SEARCH_WINDOW_MARGIN;
  const result = {
    i0: Math.max(0, area.i0 - grow),
    i1: Math.min(nx - 1, area.i1 + grow),
    j0: Math.max(0, area.j0 - grow),
    j1: Math.min(ny - 1, area.j1 + grow),
  };
  const size = (result.i1 - result.i0 + 1) * (result.j1 - result.j0 + 1);
  return size > 0.8 * nx * ny ? null : result;
}

/**
 * Groups arrows that may share their first stretch, like a bus (DD-033):
 * - a step with more arrows out than its sides can take apart (more than
 *   FAN_OUT_BUNDLE_MIN, loops not counted; for decisions more than
 *   DECISION_BUNDLE_MIN) bundles them all; labels then go on each arrow's
 *   own last stretch.
 * - a fork bar's branches that drop into the same column share the drop.
 * Loops always keep their own route.
 */
function fanOutBundles(input: RouterInput, nodeMap: ReadonlyMap<string, PositionedNode>): (string | null)[] {
  const counted = (e: RouteRequest): boolean => !e.loop && e.from !== e.to;
  const count = new Map<string, number>();
  const column = (e: RouteRequest): string => `${e.from}|x:${Math.round(nodeMap.get(e.to)!.x)}|${e.kind ?? ""}`;
  const own = (e: RouteRequest): string => `${e.from}|${e.kind ?? ""}`;
  /** Other lanes each source's arrows of one kind go to (broadcasts, DD-048) */
  const lanes = new Map<string, Set<string>>();
  /** Arrows into each node: a broadcast only reaches steps nothing else leads to */
  const into = new Map<string, number>();
  for (const e of input.edges) if (counted(e)) into.set(e.to, (into.get(e.to) ?? 0) + 1);
  const shared = new Set<string>();
  for (const e of input.edges) {
    if (counted(e) && into.get(e.to)! > 1) shared.add(`${e.from}|${e.kind ?? ""}`);
  }
  for (const e of input.edges) {
    if (!counted(e)) continue;
    const key = nodeMap.get(e.from)!.type === "parallel" ? column(e) : own(e);
    count.set(key, (count.get(key) ?? 0) + 1);
    // Node IDs are "LANE:Name"
    const lane = e.to.slice(0, e.to.indexOf(":"));
    if (lane !== e.from.slice(0, e.from.indexOf(":"))) {
      if (!lanes.has(key)) lanes.set(key, new Set());
      lanes.get(key)!.add(lane);
    }
  }
  return input.edges.map((e) => {
    if (!counted(e)) return null;
    if (nodeMap.get(e.from)!.type === "parallel") return count.get(column(e))! > 1 ? column(e) : null;
    if (nodeMap.get(e.from)!.type === "decision") return count.get(own(e))! > DECISION_BUNDLE_MIN ? own(e) : null;
    // A step that sends to three or more other lanes broadcasts: one trunk
    const broadcast = (lanes.get(own(e))?.size ?? 0) >= BROADCAST_LANES && !shared.has(own(e));
    return count.get(own(e))! > FAN_OUT_BUNDLE_MIN || broadcast ? own(e) : null;
  });
}

/** What the routing of one diagram keeps between its arrows. */
interface Routing {
  readonly input: RouterInput;
  readonly nodeMap: ReadonlyMap<string, PositionedNode>;
  /** Position of each node in `input.nodes`: its number as an owner on the grid */
  readonly nodeIndex: ReadonlyMap<string, number>;
  readonly portsByNode: ReadonlyMap<string, Port[]>;
  readonly grid: Grid;
  readonly occ: Occupancy;
  /** The route of each arrow, by its index, once it is routed */
  readonly routes: Point[][];
  /** Trees of routed arrows by fan-out bundle and by merge group (DD-039) */
  readonly bundleTrees: Map<string, Tree>;
  readonly groupTrees: Map<string, Tree>;
  /** How many arrows each merge group has */
  readonly groupSizes: ReadonlyMap<string, number>;
  readonly buffers: SearchBuffers;
  /** Per grid point: how many fan-out bundles have two or more arrows through it */
  readonly bundleTrunks: Int32Array;
  /** Where each port meets the grid, once asked (see anchorPort) */
  readonly reaches: Map<Port, Reach | null>;
  /** The arrows of each merge group (`group|` and its key) and fan-out bundle (`bundle|`), in order */
  readonly members: ReadonlyMap<string, number[]>;
  /** Steps of the search taken by first searches and by second searches (DD-095) */
  readonly steps: { first: number; again: number };
}

/**
 * The merge group of each arrow: arrows of one group may share the way
 * into their target.
 *
 * @param input - Router input
 * @param nodeMap - Nodes by ID
 * @returns The group key of each edge, by index
 */
function mergeGroups(input: RouterInput, nodeMap: ReadonlyMap<string, PositionedNode>): string[] {
  // Kits: join bars with KIT_MIN or more arrows in and a single one out
  const arrowsIn = new Map<string, number>();
  const arrowsOut = new Map<string, number>();
  for (const e of input.edges) {
    if (e.loop || e.from === e.to) continue;
    arrowsIn.set(e.to, (arrowsIn.get(e.to) ?? 0) + 1);
    arrowsOut.set(e.from, (arrowsOut.get(e.from) ?? 0) + 1);
  }
  const kits = new Set(
    input.nodes
      .filter((n) => n.type === "parallel" && (arrowsIn.get(n.id) ?? 0) >= KIT_MIN && arrowsOut.get(n.id) === 1)
      .map((n) => n.id)
  );
  // Arrows into a join bar merge only with arrows from the same lane:
  // branches from different lanes arrive on their own, which is what a
  // join means, while many parts from one lane share one trunk
  return input.edges.map((e) => {
    const pack = input.packed?.get(e.from);
    const kind = e.kind ?? "";
    if (nodeMap.get(e.to)!.type !== "parallel") return `${e.to}|${e.loop ? "loop" : "flow"}|${kind}`;
    // A kit gathers parts (DD-042): all its arrows merge, whatever lane
    // they come from, so its few ports are enough and later arrows join
    // the trunk already routed
    // A loop is drawn dashed (DD-014): it shares no column drop or kit trunk with a plain arrow
    const back = e.loop ? "|loop" : "";
    if (kits.has(e.to)) return `${e.to}|kit|${kind}${back}`;
    return pack !== undefined ? `${e.to}|pack:${pack}|${kind}${back}` : `${e.to}|from:${Math.round(nodeMap.get(e.from)!.x)}|${kind}${back}`;
  });
}

/**
 * Sets up the routing of a diagram: the ports of its nodes, the grid, and
 * an empty record of who runs where.
 *
 * @param input - Router input
 * @returns The state that the arrows are routed in, one after another
 */
function startRouting(input: RouterInput): Routing {
  const nodeMap = new Map(input.nodes.map((n) => [n.id, n]));
  const nodeIndex = new Map(input.nodes.map((n, k) => [n.id, k]));
  const portsByNode = new Map(input.nodes.map((n) => [n.id, nodePorts(n, connectedOffsets(n, input.edges, nodeMap, input.lanes))]));
  const group = mergeGroups(input, nodeMap);
  const allPorts = [...portsByNode.values()].flat();
  const grid = buildGrid(input, allPorts);
  const size = grid.xs.length * grid.ys.length;
  const reaches = new Map<Port, Reach | null>();
  // Packed nodes have fixed ports (see usablePorts): reserve where their
  // stubs end, so that no other arrow bends there first (DD-044)
  for (const node of input.nodes) {
    if (!input.packed?.has(node.id)) continue;
    for (const p of portsByNode.get(node.id)!) {
      const fixed = (p.side === 0 && p.point.y > node.y) || (p.side === 2 && p.point.y < node.y);
      const a = fixed ? anchorPort(p, grid, input.nodes, p.side === 0, new Map(), false, reaches) : null;
      if (a && grid.reserved[a.point] < 0) grid.reserved[a.point] = nodeIndex.get(node.id)!;
      if (a && p.side === 2 && grid.reservedIn[a.point] < 0) grid.reservedIn[a.point] = nodeIndex.get(node.id)!;
    }
  }
  const occ: Occupancy = {
    hSeg: new Int32Array(size).fill(-1),
    vSeg: new Int32Array(size).fill(-1),
    hPass: new Int32Array(size).fill(-1),
    vPass: new Int32Array(size).fill(-1),
    bend: new Int32Array(size).fill(-1),
    anchor: new Int32Array(size).fill(-1),
    head: new Int32Array(size).fill(-1),
    trunks: new Map<string, number>(),
    steps: input.edges.map((e) => [e.from, e.to]),
    portUse: new Map<string, string>(),
    group,
    bundle: fanOutBundles(input, nodeMap),
    sideUse: new Map<string, Set<"in" | "out">>(),
    nodePorts: portsByNode,
    portsOfNode: input.nodes.map((n) => portsByNode.get(n.id) ?? []),
    conflictCost: Math.max(
      CONFLICT_COST,
      2 * (grid.xs[grid.xs.length - 1] - grid.xs[0] + grid.ys[grid.ys.length - 1] - grid.ys[0])
    ),
  };
  const stateCount = size * 4;
  const buffers: SearchBuffers = {
    best: new Float64Array(stateCount),
    parent: new Int32Array(stateCount),
    startOf: new Int32Array(stateCount),
    stamp: new Uint32Array(stateCount),
    generation: 0,
    queue: newQueue(),
    steps: 0,
    limit: input.maxWork ?? Infinity,
    stopAt: Infinity,
    endStamp: new Uint32Array(size),
    hStamp: new Uint32Array(size),
    hValue: new Float64Array(size),
    foe: new Uint8Array(0),
    kin: new Uint8Array(0),
    wronged: null,
  };
  const groupSizes = new Map<string, number>();
  for (const key of group) groupSizes.set(key, (groupSizes.get(key) ?? 0) + 1);
  const members = new Map<string, number[]>();
  const member = (key: string, k: number): void => {
    const list = members.get(key);
    if (list) list.push(k);
    else members.set(key, [k]);
  };
  input.edges.forEach((_, k) => {
    member(`group|${occ.group[k]}`, k);
    if (occ.bundle[k] !== null) member(`bundle|${occ.bundle[k]}`, k);
  });
  return {
    input, nodeMap, nodeIndex, portsByNode, grid, occ, routes: new Array(input.edges.length), bundleTrees: new Map(), groupTrees: new Map(), groupSizes, buffers,
    bundleTrunks: new Int32Array(size),
    reaches,
    members,
    steps: { first: 0, again: 0 },
  };
}

/**
 * Whether an arrow can be one straight line (DD-074): its two steps stand
 * on one row, or one below the other on one line, and no step stands
 * between them. Not an arrow back against the flow, which gives way to the
 * arrow it answers, and not one of a bar or of a packed step, whose ports
 * are not at the middle of their sides.
 *
 * @param r - The routing
 * @param e - The arrow
 * @returns Whether a straight line between the two sides that face each other is free of steps
 */
function straightLine(r: Routing, e: RouteRequest): boolean {
  const a = r.nodeMap.get(e.from)!;
  const b = r.nodeMap.get(e.to)!;
  if (e.loop || a === b || a.type === "parallel" || b.type === "parallel") return false;
  if (r.input.packed?.has(a.id) || r.input.packed?.has(b.id)) return false;
  const onRow = Math.abs(a.y - b.y) < 0.5;
  // A step under a step across lanes stands on a line inside it
  const wide = a.lanes && !b.lanes ? a : b.lanes && !a.lanes ? b : null;
  const narrow = wide === a ? b : a;
  const onLine = wide ? underSolid(wide, narrow.x, 12) : Math.abs(a.x - b.x) < 0.5;
  if (onRow === onLine) return false;
  // The stretch between the two sides, along the row or down the line
  const [first, second] = (onRow ? a.x < b.x : a.y < b.y) ? [a, b] : [b, a];
  const from = onRow ? first.x + first.width / 2 : first.y + first.height / 2;
  const to = onRow ? second.x - second.width / 2 : second.y - second.height / 2;
  if (to <= from) return false;
  return !r.input.nodes.some((n) => {
    if (n === a || n === b) return false;
    const [along, across, length, breadth] = onRow ? [n.x, n.y - a.y, n.width, n.height] : [n.y, n.x - narrow.x, n.height, n.width];
    return Math.abs(across) < breadth / 2 + NODE_CLEARANCE && along + length / 2 > from && along - length / 2 < to;
  });
}

/**
 * The order in which the arrows are routed. First those that can be one
 * straight line ({@link straightLine}): nothing serves them better than the
 * two sides that face each other, and an arrow that comes from another row
 * can bend into another side (DD-074). Then, as among them, shortest
 * first, by the distance between the two nodes, so that short connections
 * get the most direct paths.
 *
 * @param r - The routing
 * @returns Edge indices
 */
function routingOrder(r: Routing): number[] {
  const distance = (e: RouteRequest): number => {
    const a = r.nodeMap.get(e.from)!;
    const b = r.nodeMap.get(e.to)!;
    // A fork/join bar is wide: measure from its nearest point, not its center
    const slack = (a.type === "parallel" || a.lanes ? a.width / 2 : 0) + (b.type === "parallel" || b.lanes ? b.width / 2 : 0);
    return Math.max(0, Math.abs(a.x - b.x) - slack) + Math.abs(a.y - b.y);
  };
  return r.input.edges
    .map((e, index) => ({ index, straight: straightLine(r, e), d: distance(e) }))
    .sort((a, b) => Number(b.straight) - Number(a.straight) || a.d - b.d || a.index - b.index)
    .map((e) => e.index);
}

/**
 * The ports of a node that an arrow may leave from or arrive at, each with
 * the grid point its stub ends at.
 *
 * @param r - The routing
 * @param index - The arrow
 * @param node - Its source or target
 * @param isSource - Whether the arrow leaves the node
 * @returns The ports that are free or may be shared, where they reach the grid
 */
function usablePorts(r: Routing, index: number, node: PositionedNode, isSource: boolean): Anchor[] {
  const { input, grid, occ } = r;
  const edge = input.edges[index];
  const myGroup = occ.group[index];
  const myBundle = occ.bundle[index];
  const ports = r.portsByNode.get(node.id)!;
  // Incoming edges of the same group may share an entry point (merge),
  // outgoing edges of the same bundle an exit point
  const free = ports.filter((p) => {
    const use = occ.portUse.get(p.key);
    return (
      use === undefined ||
      (!isSource && use === `in:${myGroup}`) ||
      (isSource && myBundle !== null && use === `out:${myBundle}`) ||
      // Next to an exit, other exits may still leave (same direction);
      // next to an entry, arrows that merge with it may still arrive
      (isSource && use === "near-out") ||
      (!isSource && use === `near-in:${myGroup}`)
    );
  });
  const reach = (list: readonly Port[], slant = false): Anchor[] =>
    list
      .map((p) => anchorPort(p, grid, input.nodes, isSource, occ.sideUse, edge.loop ?? false, r.reaches, slant))
      .filter((a): a is Anchor => a !== null);
  // Packed siblings: in on the left above the middle, out on the right
  // below it, so the stubs into one column and out of its neighbor never
  // meet in the gap between them
  if (input.packed?.has(node.id)) {
    const side = isSource ? 0 : 2;
    const fixed = ports.filter(
      (p) => p.side === side && (isSource ? p.point.y > node.y : p.point.y < node.y)
    );
    const anchored = reach(fixed);
    // Should those ports be blocked, the node's other ports still work
    if (anchored.length > 0) return anchored;
  }
  // A node with more edges than ports that reach shares ports rather than
  // failing (a shared stub is a blemish, a line through steps is no route);
  // first a decision offers its free slant ports across its box's corner (DD-121)
  const open = reach(free);
  if (open.length > 0 || free.length === ports.length) return open;
  const slanted = node.type === "decision" ? reach(free, true) : [];
  return slanted.length > 0 ? slanted : reach(ports);
}

/**
 * Where an arrow may start and end: the usable ports of its two nodes,
 * narrowed where the shape of a node asks for it (the tips of a decision,
 * the two sides of a self-loop).
 *
 * @param r - The routing
 * @param index - The arrow
 * @returns Anchors at the source and at the target
 */
function endAnchors(r: Routing, index: number): { sourceAnchors: Anchor[]; targetAnchors: Anchor[] } {
  const { input, occ } = r;
  const edge = input.edges[index];
  const fromNode = r.nodeMap.get(edge.from)!;
  const toNode = r.nodeMap.get(edge.to)!;
  let sourceAnchors = usablePorts(r, index, fromNode, true);
  let targetAnchors = usablePorts(r, index, toNode, false);
  // A step across lanes meets a step of a covered lane over that lane
  [sourceAnchors, targetAnchors] = [overItsLane(sourceAnchors, fromNode, toNode, input.lanes), overItsLane(targetAnchors, toNode, fromNode, input.lanes)];
  if (fromNode.type === "decision" && !edge.loop && fromNode !== toNode) {
    // A side tip faces the targets of branches still to be routed; a
    // branch whose own target is not that way leaves the tip to them
    const faces = (target: PositionedNode, side: Dir): boolean =>
      side === 0 ? target.x > fromNode.x + fromNode.width / 2 : target.x < fromNode.x - fromNode.width / 2;
    const own = toNode;
    const wanted = new Set<Dir>();
    input.edges.forEach((other, k) => {
      if (k === index || r.routes[k] !== undefined || other.from !== edge.from || other.loop || other.from === other.to) return;
      const target = r.nodeMap.get(other.to)!;
      for (const side of [0, 2] as const) if (faces(target, side) && !faces(own, side)) wanted.add(side);
    });
    if (wanted.size > 0) sourceAnchors = sourceAnchors.map((a) => (wanted.has(a.port.side) ? { ...a, cost: a.cost + TIP_FACING_OTHER_COST } : a));
  }
  if (toNode.type === "decision") {
    // A diamond has only four tips: arrows of the same kind join at the tip
    // they already use, which keeps the other tips free for the branches
    const joined = targetAnchors.filter(
      (a) => occ.portUse.get(a.port.key) === `in:${occ.group[index]}`
    );
    if (joined.length > 0) targetAnchors = joined;
  }
  if (fromNode === toNode) {
    // A self-loop leaves on the right and comes back from the top, so it
    // forms a visible loop instead of a tiny hook on one side
    const right = sourceAnchors.filter((a) => a.port.side === 0);
    const top = targetAnchors.filter((a) => a.port.side === 3);
    if (right.length > 0 && top.length > 0) {
      sourceAnchors = right;
      targetAnchors = top;
    }
  }
  return { sourceAnchors, targetAnchors };
}

/**
 * The routed arrows that an arrow may run with: those of its fan-out
 * bundle, which it may branch off, and those of its merge group, which it
 * may join (not into a decision, whose tips {@link endAnchors} handles).
 *
 * @param r - The routing
 * @param index - The arrow
 * @returns The tree to start from and the tree to join, each or both null
 */
function sharedTrees(r: Routing, index: number): { startTree: TreePart | null; joinTree: TreePart | null } {
  const { occ, bundleTrees, groupTrees } = r;
  const edge = r.input.edges[index];
  const myGroup = occ.group[index];
  const myBundle = occ.bundle[index];
  // A branch of a fan-out leaves its trunk only where the arrow that laid
  // the trunk does not yet run with a merge into its own target (DD-057)
  const bundle = myBundle === null ? null : bundleTrees.get(myBundle) ?? null;
  let startTree: TreePart | null = null;
  if (bundle !== null) {
    const points: [number, TreePoint][] = [];
    // The merge tree of the arrow that laid each point (few arrows lay a bundle)
    let lastEdge = -1;
    let merge: Tree | undefined;
    bundle.points.forEach((tp, point) => {
      if (tp.edge !== lastEdge) {
        lastEdge = tp.edge;
        merge = groupTrees.get(occ.group[tp.edge]);
      }
      if ((merge?.count.get(point) ?? 0) < 2) points.push([point, tp]);
    });
    startTree = { points, runs: bundle.runs };
  }
  // A merge joins another arrow into the node, but not on the stretch that
  // arrow still shares with the other branches of its fan-out (DD-057):
  // joined there, this arrow would read as leading to those branches too
  // (counted per point as the bundles grow, DD-091, less this arrow's own bundle)
  const onTrunk = (point: number): boolean =>
    r.bundleTrunks[point] - ((bundle?.count.get(point) ?? 0) >= 2 ? 1 : 0) > 0;
  const group = r.nodeMap.get(edge.to)!.type === "decision" || edge.from === edge.to ? null : groupTrees.get(myGroup) ?? null;
  let joinTree: TreePart | null = null;
  if (group !== null) {
    const points: [number, TreePoint][] = [];
    group.points.forEach((tp, point) => {
      if (!onTrunk(point)) points.push([point, tp]);
    });
    joinTree = { points, runs: group.runs };
  }
  return { startTree, joinTree };
}

/**
 * Searches the route of one arrow: near its two ends first, then in a
 * wider window, and on the whole grid only when that finds no route or only
 * one through other arrows (the whole grid is slow on large diagrams).
 *
 * @param r - The routing
 * @param index - The arrow
 * @returns The cheapest route found, or null when the grid has none
 */
function findRoute(r: Routing, index: number): SearchResult | null {
  const { grid, occ } = r;
  const edge = r.input.edges[index];
  const fromNode = r.nodeMap.get(edge.from)!;
  const toNode = r.nodeMap.get(edge.to)!;
  const ownBars = new Set(
    [fromNode, toNode].filter((n) => n.type === "parallel" || n.parts).map((n) => r.nodeIndex.get(n.id)!)
  );
  const { sourceAnchors, targetAnchors } = endAnchors(r, index);
  const { startTree, joinTree } = sharedTrees(r, index);
  // Arrows and trunks that have a step in common with this arrow (DD-074)
  const kin: Foe = (owner) => (occ.steps[owner] ?? []).some((id) => id === edge.from || id === edge.to);
  const search = (area: Window | null): SearchResult | null =>
    searchRoute(
      sourceAnchors, targetAnchors, grid, occ, occ.group[index], occ.bundle[index], edge.loop ?? false, r.buffers, area, ownBars, startTree, joinTree,
      [r.nodeIndex.get(fromNode.id)!, r.nodeIndex.get(toNode.id)!],
      kin
    );
  // The window covers this arrow's own ends, where a branch stands in
  // for the shared end: its point nearest to the other end
  const nearest = (points: TreePart["points"], ends: readonly Anchor[]): Anchor[] => {
    let best = -1;
    let bestDistance = Infinity;
    const nx = grid.xs.length;
    for (const [point] of points) {
      for (const e of ends) {
        const d =
          Math.abs(grid.xs[point % nx] - grid.xs[e.point % nx]) +
          Math.abs(grid.ys[Math.floor(point / nx)] - grid.ys[Math.floor(e.point / nx)]);
        if (d < bestDistance) {
          bestDistance = d;
          best = point;
        }
      }
    }
    return best < 0 ? [] : [{ ...ends[0], point: best }];
  };
  const fromEnds = startTree ? nearest(startTree.points, targetAnchors) : sourceAnchors;
  const toEnds = joinTree ? nearest(joinTree.points, sourceAnchors) : targetAnchors;
  const near = searchWindow([...fromEnds, ...toEnds], grid);
  let result = near ? search(near) : null;
  // An arrow that climbs to join the arrows into its step (against the flow,
  // and no loop) may have found only the near part of their tree, where it
  // starts (DD-074). Not where many arrows gather (the parts of a kit): their
  // tree is large and all around, and the wider search costs much there
  const nx = grid.xs.length;
  const few = (r.groupSizes.get(occ.group[index]) ?? 0) <= CLIMB_RETRY_MAX;
  const climbs = (found: SearchResult): boolean =>
    joinTree !== null && !edge.loop && few &&
    found.points.some((point, k) => k > 0 && Math.floor(point / nx) < Math.floor(found.points[k - 1] / nx));
  if (near && (!result || result.cost >= occ.conflictCost || climbs(result))) {
    // A wider window before the whole grid
    const wider = widen(near, grid);
    if (wider) {
      const second = search(wider);
      if (second && (!result || second.cost < result.cost)) result = second;
    }
  }
  if (!result || result.cost >= occ.conflictCost) {
    const full = search(null);
    if (full && (!result || full.cost < result.cost)) result = full;
  }
  return result;
}

/**
 * A routing that ends with conflicts is done again without mending only up
 * to this many steps of the search (DD-095): a dense drawing that takes more
 * has conflicts of its own density, and twice its work for them is too much
 */
const REDO_WORK = 1_000_000;

/**
 * Routes all edges orthogonally around nodes.
 *
 * Edges are routed shortest first (by the distance between node centers) so
 * that short connections get the most direct paths. The result is
 * deterministic for a given input.
 *
 * A route that wrongs a routed arrow is mended (DD-095). A mended route can
 * leave a later arrow no way but over another one; so a routing that ends
 * with conflicts is done once more without mending (up to REDO_WORK), and
 * the one with fewer conflicts is kept (rare: the work of both counts).
 *
 * @param input - Positioned nodes, edges, and routing tracks
 * @returns One polyline per edge, plus the number of unavoidable conflicts
 */
export function routeEdges(input: RouterInput): RouterOutput {
  const mended = routeAll(input, true);
  if (mended.conflicts === 0 || mended.work > REDO_WORK) return mended;
  const plain = routeAll({ ...input, maxWork: (input.maxWork ?? Infinity) - mended.work }, false);
  const work = mended.work + plain.work;
  return plain.conflicts < mended.conflicts ? { ...plain, work } : { ...mended, work };
}

/**
 * One routing of all edges (see {@link routeEdges}).
 *
 * @param input - Positioned nodes, edges, and routing tracks
 * @param mend - Whether routes that wrong routed arrows are mended (DD-095)
 * @returns One polyline per edge, the number of conflicts, and the work
 */
function routeAll(input: RouterInput, mend: boolean): RouterOutput {
  const r = startRouting(input);
  const { grid, occ, routes } = r;
  const treeOf = (map: Map<string, Tree>, key: string): Tree => {
    if (!map.has(key)) map.set(key, { points: new Map(), runs: new Map(), count: new Map() });
    return map.get(key)!;
  };
  let conflicts = 0;
  for (const index of routingOrder(r)) {
    const edge = input.edges[index];
    const steps = r.buffers.steps;
    const found = findRoute(r, index);
    r.steps.first += r.buffers.steps - steps;
    const result = found && (mend ? straightenAsides(r, index, searchAgain(r, index, found, r.buffers.steps - steps)) : found);
    if (!result) {
      // No grid path exists; fall back to a direct connection.
      const fromNode = r.nodeMap.get(edge.from)!;
      const toNode = r.nodeMap.get(edge.to)!;
      conflicts++;
      routes[index] = [
        { x: fromNode.x, y: fromNode.y + fromNode.height / 2 },
        { x: toNode.x, y: toNode.y - toNode.height / 2 },
      ];
      continue;
    }
    conflicts += commitRoute(index, result, grid, occ, edge);
    const myBundle = occ.bundle[index];
    if (myBundle !== null) growTree(treeOf(r.bundleTrees, myBundle), result, index, "source", grid, r.bundleTrunks);
    growTree(treeOf(r.groupTrees, occ.group[index]), result, index, "target", grid);
    routes[index] = drawnRoute(grid, result);
  }

  return { routes, conflicts, work: r.buffers.steps };
}
