/**
 * Orthogonal router: lines between boxes that run straight across or
 * straight down.
 *
 * Links are routed one by one with an A* search on a sparse grid. The grid
 * lines are the lines of the request (down the flow between the columns of
 * boxes, and across it between the rows) plus the lines through every port
 * of a box. A route may only run along grid lines, never enters a box, and
 * avoids sharing a segment or a bend point with an already routed link. See
 * DD-010 (docs/decisions/), and DD-145 for what is read of a request.
 *
 * This module decides the order of the links, which of them share ports
 * and trunks, and where each may go; routegrid.ts holds the grid and the
 * ports, routesearch.ts the search of one route.
 */

import type { Lines, Request, RouteBox, RouteLink } from "./forms.js";
import type { Point } from "./types.js";
import { BOX_CLEARANCE, portsOfBox, connectedOffsets, overItsBand, buildGrid, anchorPort, underSolid } from "./routegrid.js";
import type { Dir, Port, Grid, Occupancy, Anchor, Reach } from "./routegrid.js";
import { commitRoute } from "./routecommit.js";
import { newQueue } from "./routequeue.js";
import { CONFLICT_COST, barsOf, growTree, isWorkLimitError, searchRoute, windowAround } from "./routesearch.js";
import type { SearchResult, SearchBuffers, Tree, TreePart, TreePoint, Window } from "./routesearch.js";
import { drawnRoute, searchAgain, straightenAsides } from "./routemend.js";

export { isWorkLimitError } from "./routesearch.js";

/**
 * Leaving a diamond by a side tip that faces another branch's target, while
 * one's own target lies elsewhere: that branch (routed later, being longer)
 * would otherwise find its straight way taken.
 */
const TIP_FACING_OTHER_COST = 100;

/**
 * Up to this many links into one box, a link that climbs to join the
 * others is searched again in a wider window (DD-074)
 */
const CLIMB_RETRY_MAX = 8;

/** Extra grid lines around the two boxes that the first search may use */
const SEARCH_WINDOW_MARGIN = 10;

/** A join bar with at least this many links in and one out is a kit (DD-042) */
const KIT_MIN = 4;

/** A box with more outgoing links than this bundles them (fan-out) */
const FAN_OUT_BUNDLE_MIN = 3;

/** A box whose links go to this many other groups bundles them too: a broadcast (DD-048) */
const BROADCAST_GROUPS = 3;

/**
 * A diamond bundles its branches only beyond this many: up to it, tips and
 * slanted sides give every branch (and its label) its own way out
 */
const DIAMOND_BUNDLE_MIN = 6;

/**
 * Finds the grid window around a set of anchors, widened by a margin. Returns
 * null when the window would cover nearly the whole grid anyway.
 */
function searchWindow(anchors: readonly Anchor[], grid: Grid): Window | null {
  if (anchors.length === 0) return null;
  const nx = grid.xs.length;
  const ny = grid.ys.length;
  const result = windowAround(anchors.map((a) => a.point), grid, SEARCH_WINDOW_MARGIN);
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

/** The look of a link's line: only links that look the same share a stretch (DD-048) */
function lookOf(link: RouteLink): string {
  return `${link.kind ?? "solid"}|${link.heads ?? "end"}`;
}

/**
 * Groups links that may share their first stretch, like a bus (DD-033):
 * - a box with more links out than its sides can take apart (more than
 *   FAN_OUT_BUNDLE_MIN, links back not counted; for diamonds more than
 *   DIAMOND_BUNDLE_MIN) bundles them all; labels then go on each link's
 *   own last stretch.
 * - a fork bar's branches that drop into the same column share the drop.
 * Loops always keep their own route.
 */
function fanOutBundles(request: Request, boxOf: Setup["boxOf"], numberOf: Setup["numberOf"]): (string | null)[] {
  const counted = (e: RouteLink): boolean => !e.back && e.from !== e.to;
  const count = new Map<string, number>();
  const column = (e: RouteLink): string => `${numberOf.get(e.from)}|x:${Math.round(boxOf.get(e.to)!.x)}|${lookOf(e)}`;
  const own = (e: RouteLink): string => `${numberOf.get(e.from)}|${lookOf(e)}`;
  /** Other groups each source's links of one kind go to (broadcasts, DD-048) */
  const groups = new Map<string, Set<string | undefined>>();
  /** Links into each box: a broadcast only reaches boxes nothing else leads to */
  const into = new Map<string, number>();
  for (const e of request.links) if (counted(e)) into.set(e.to, (into.get(e.to) ?? 0) + 1);
  const shared = new Set<string>();
  for (const e of request.links) {
    if (counted(e) && into.get(e.to)! > 1) shared.add(own(e));
  }
  for (const e of request.links) {
    if (!counted(e)) continue;
    const key = boxOf.get(e.from)!.thin ? column(e) : own(e);
    count.set(key, (count.get(key) ?? 0) + 1);
    const group = boxOf.get(e.to)!.group;
    if (group !== boxOf.get(e.from)!.group) {
      if (!groups.has(key)) groups.set(key, new Set());
      groups.get(key)!.add(group);
    }
  }
  return request.links.map((e) => {
    if (!counted(e)) return null;
    if (boxOf.get(e.from)!.thin) return count.get(column(e))! > 1 ? column(e) : null;
    if (boxOf.get(e.from)!.outline === "diamond") return count.get(own(e))! > DIAMOND_BUNDLE_MIN ? own(e) : null;
    // A box that sends to three or more other groups broadcasts: one trunk
    const broadcast = (groups.get(own(e))?.size ?? 0) >= BROADCAST_GROUPS && !shared.has(own(e));
    return count.get(own(e))! > FAN_OUT_BUNDLE_MIN || broadcast ? own(e) : null;
  });
}

/** What the routing of one diagram keeps between its links. */
interface Routing {
  readonly request: Request;
  readonly boxOf: ReadonlyMap<string, RouteBox>;
  /** Place of each box in `request.boxes`: its number as an owner on the grid */
  readonly numberOf: ReadonlyMap<string, number>;
  readonly portsByBox: ReadonlyMap<string, Port[]>;
  readonly grid: Grid;
  readonly occ: Occupancy;
  /** The route of each link, by its index, once it is routed */
  readonly routes: Point[][];
  /** Trees of routed links by fan-out bundle and by merge group (DD-039) */
  readonly bundleTrees: Map<string, Tree>;
  readonly groupTrees: Map<string, Tree>;
  /** How many links each merge group has */
  readonly groupSizes: ReadonlyMap<string, number>;
  readonly buffers: SearchBuffers;
  /** Per grid point: how many fan-out bundles have two or more links through it */
  readonly bundleTrunks: Int32Array;
  /** Where each port meets the grid, once asked (see anchorPort) */
  readonly reaches: Map<Port, Reach | null>;
  /** The links of each merge group (`group|` and its key) and fan-out bundle (`bundle|`), in order */
  readonly members: ReadonlyMap<string, number[]>;
  /** Steps of the search taken by first searches and by second searches (DD-095) */
  readonly steps: { first: number; again: number };
}

/** What another routing of the same boxes, links, and lines takes over: nothing in it changes with the routes */
type Setup = Pick<Routing, "boxOf" | "numberOf" | "portsByBox" | "grid" | "buffers" | "reaches">;

/**
 * The merge group of each link: links of one group may share the way
 * into their target.
 *
 * @param request - The request
 * @param boxOf - Boxes by ID
 * @param numberOf - Their numbers: a key begins with one, so that no name in it can make two keys the same
 * @returns The group key of each link, by index
 */
function mergeGroups(request: Request, boxOf: Setup["boxOf"], numberOf: Setup["numberOf"]): string[] {
  // Kits: join bars with KIT_MIN or more links in and a single one out
  const arrowsIn = new Map<string, number>();
  const arrowsOut = new Map<string, number>();
  for (const e of request.links) {
    if (e.back || e.from === e.to) continue;
    arrowsIn.set(e.to, (arrowsIn.get(e.to) ?? 0) + 1);
    arrowsOut.set(e.from, (arrowsOut.get(e.from) ?? 0) + 1);
  }
  const kits = new Set(
    request.boxes
      .filter((n) => n.thin && (arrowsIn.get(n.id) ?? 0) >= KIT_MIN && arrowsOut.get(n.id) === 1)
      .map((n) => n.id)
  );
  // Links into a join bar merge only with links from the same column or comb:
  // branches from different places arrive on their own, which is what a
  // join means, while many parts from one place share one trunk
  return request.links.map((e) => {
    const comb = boxOf.get(e.from)!.comb;
    const look = lookOf(e);
    const into = numberOf.get(e.to);
    if (!boxOf.get(e.to)!.thin) return `${into}|${e.back ? "back" : "flow"}|${look}`;
    // A kit gathers parts (DD-042): all its links merge, whatever place
    // they come from, so its few ports are enough and later links join
    // the trunk already routed
    // A link back is drawn dashed (DD-014): it shares no column drop or kit trunk with a plain link
    const back = e.back ? "|back" : "";
    if (kits.has(e.to)) return `${into}|kit|${look}${back}`;
    return comb !== undefined ? `${into}|comb:${comb}|${look}${back}` : `${into}|from:${Math.round(boxOf.get(e.from)!.x)}|${look}${back}`;
  });
}

/**
 * Sets up the routing of a diagram: the ports of its boxes, the grid, and
 * an empty record of who runs where.
 *
 * @param request - The request
 * @param known - The ports and the grid, where a routing of the same boxes, links, and lines has made them
 * @returns The state that the links are routed in, one after another
 */
function startRouting(request: Request, known?: Setup): Routing {
  const setup = known ?? newSetup(request);
  const { boxOf, numberOf, portsByBox, grid, buffers } = setup;
  const size = grid.xs.length * grid.ys.length;
  const group = mergeGroups(request, boxOf, numberOf);
  const occ: Occupancy = {
    hSeg: new Int32Array(size).fill(-1),
    vSeg: new Int32Array(size).fill(-1),
    hPass: new Int32Array(size).fill(-1),
    vPass: new Int32Array(size).fill(-1),
    bend: new Int32Array(size).fill(-1),
    anchor: new Int32Array(size).fill(-1),
    head: new Int32Array(size).fill(-1),
    trunks: new Map<string, number>(),
    ends: request.links.map((e) => [numberOf.get(e.from)!, numberOf.get(e.to)!]),
    portUse: new Map<string, string>(),
    group,
    bundle: fanOutBundles(request, boxOf, numberOf),
    sideUse: new Map<string, Set<"in" | "out">>(),
    ports: portsByBox,
    portsByNumber: request.boxes.map((n) => portsByBox.get(n.id) ?? []),
    conflictCost: Math.max(
      CONFLICT_COST,
      2 * (grid.xs[grid.xs.length - 1] - grid.xs[0] + grid.ys[grid.ys.length - 1] - grid.ys[0])
    ),
  };
  buffers.steps = 0;
  buffers.limit = request.limit ?? Infinity;
  const groupSizes = new Map<string, number>();
  for (const key of group) groupSizes.set(key, (groupSizes.get(key) ?? 0) + 1);
  const members = new Map<string, number[]>();
  const member = (key: string, k: number): void => {
    const list = members.get(key);
    if (list) list.push(k);
    else members.set(key, [k]);
  };
  request.links.forEach((_, k) => {
    member(`group|${occ.group[k]}`, k);
    if (occ.bundle[k] !== null) member(`bundle|${occ.bundle[k]}`, k);
  });
  return {
    request, ...setup, occ, routes: new Array(request.links.length), bundleTrees: new Map(), groupTrees: new Map(), groupSizes,
    bundleTrunks: new Int32Array(size),
    members,
    steps: { first: 0, again: 0 },
  };
}

/** Makes the ports of a diagram's boxes, its grid, and the arrays that the searches on it use. */
function newSetup(request: Request): Setup {
  const boxOf = new Map(request.boxes.map((n) => [n.id, n]));
  const numberOf = new Map(request.boxes.map((n, k) => [n.id, k]));
  const portsByBox = new Map(request.boxes.map((n) => [n.id, portsOfBox(n, connectedOffsets(n, request.links, boxOf, request.bands))]));
  const allPorts = [...portsByBox.values()].flat();
  const grid = buildGrid(request, allPorts);
  const size = grid.xs.length * grid.ys.length;
  const reaches = new Map<Port, Reach | null>();
  // Boxes of a comb have fixed ports (see usablePorts): reserve where their
  // stubs end, so that no other link bends there first (DD-044)
  for (const box of request.boxes) {
    if (box.comb === undefined) continue;
    for (const p of portsByBox.get(box.id)!) {
      const fixed = (p.side === 0 && p.point.y > box.y) || (p.side === 2 && p.point.y < box.y);
      const a = fixed ? anchorPort(p, grid, p.side === 0, new Map(), false, reaches) : null;
      if (a && grid.reserved[a.point] < 0) grid.reserved[a.point] = numberOf.get(box.id)!;
      if (a && p.side === 2 && grid.reservedIn[a.point] < 0) grid.reservedIn[a.point] = numberOf.get(box.id)!;
    }
  }
  const stateCount = size * 4;
  const buffers: SearchBuffers = {
    best: new Float64Array(stateCount),
    parent: new Int32Array(stateCount),
    startOf: new Int32Array(stateCount),
    stamp: new Uint32Array(stateCount),
    generation: 0,
    queue: newQueue(),
    steps: 0,
    limit: Infinity,
    stopAt: Infinity,
    endStamp: new Uint32Array(size),
    hStamp: new Uint32Array(size),
    hValue: new Float64Array(size),
    foe: new Uint8Array(0),
    kin: new Uint8Array(0),
    wronged: null,
  };
  return { boxOf, numberOf, portsByBox, grid, buffers, reaches };
}

/**
 * Whether a link can be one straight line (DD-074): its two boxes stand
 * on one row, or one below the other on one line, and no box stands
 * between them. Not a link back against the flow, which gives way to the
 * link it answers, and not one of a bar or of a box of a comb, whose ports
 * are not at the middle of their sides.
 *
 * @param r - The routing
 * @param e - The link
 * @returns Whether a straight line between the two sides that face each other is free of boxes
 */
function straightLine(r: Routing, e: RouteLink): boolean {
  const a = r.boxOf.get(e.from)!;
  const b = r.boxOf.get(e.to)!;
  if (e.back || a === b || a.thin || b.thin) return false;
  if (a.comb !== undefined || b.comb !== undefined) return false;
  const onRow = Math.abs(a.y - b.y) < 0.5;
  // A box under a box across bands stands on a line inside it
  const wide = a.across && !b.across ? a : b.across && !a.across ? b : null;
  const narrow = wide === a ? b : a;
  const onLine = wide ? underSolid(wide, narrow.x, 12) : Math.abs(a.x - b.x) < 0.5;
  if (onRow === onLine) return false;
  // The stretch between the two sides, along the row or down the line
  const [first, second] = (onRow ? a.x < b.x : a.y < b.y) ? [a, b] : [b, a];
  const from = onRow ? first.x + first.width / 2 : first.y + first.height / 2;
  const to = onRow ? second.x - second.width / 2 : second.y - second.height / 2;
  if (to <= from) return false;
  return !r.request.boxes.some((n) => {
    if (n === a || n === b) return false;
    const [along, across, length, breadth] = onRow ? [n.x, n.y - a.y, n.width, n.height] : [n.y, n.x - narrow.x, n.height, n.width];
    return Math.abs(across) < breadth / 2 + BOX_CLEARANCE && along + length / 2 > from && along - length / 2 < to;
  });
}

/**
 * The order in which the links are routed. First those that can be one
 * straight line ({@link straightLine}): nothing serves them better than the
 * two sides that face each other, and a link that comes from another row
 * can bend into another side (DD-074). Then, as among them, shortest
 * first, by the distance between the two boxes, so that short connections
 * get the most direct paths.
 *
 * @param r - The routing
 * @returns Link indices
 */
function routingOrder(r: Routing): number[] {
  const distance = (e: RouteLink): number => {
    const a = r.boxOf.get(e.from)!;
    const b = r.boxOf.get(e.to)!;
    // A fork/join bar is wide: measure from its nearest point, not its center
    const slack = (a.thin || a.across ? a.width / 2 : 0) + (b.thin || b.across ? b.width / 2 : 0);
    return Math.max(0, Math.abs(a.x - b.x) - slack) + Math.abs(a.y - b.y);
  };
  return r.request.links
    .map((e, index) => ({ index, straight: straightLine(r, e), d: distance(e) }))
    .sort((a, b) => Number(b.straight) - Number(a.straight) || a.d - b.d || a.index - b.index)
    .map((e) => e.index);
}

/**
 * The ports of a box that a link may leave from or arrive at, each with
 * the grid point its stub ends at.
 *
 * @param r - The routing
 * @param index - The link
 * @param box - Its source or target
 * @param isSource - Whether the link leaves the box
 * @returns The ports that are free or may be shared, where they reach the grid
 */
function usablePorts(r: Routing, index: number, box: RouteBox, isSource: boolean): Anchor[] {
  const { request, grid, occ } = r;
  const link = request.links[index];
  const myGroup = occ.group[index];
  const myBundle = occ.bundle[index];
  const ports = r.portsByBox.get(box.id)!;
  // Incoming links of the same group may share an entry point (merge),
  // outgoing links of the same bundle an exit point
  const free = ports.filter((p) => {
    const use = occ.portUse.get(p.key);
    return (
      use === undefined ||
      (!isSource && use === `in:${myGroup}`) ||
      (isSource && myBundle !== null && use === `out:${myBundle}`) ||
      // Next to an exit, other exits may still leave (same direction);
      // next to an entry, links that merge with it may still arrive
      (isSource && use === "near-out") ||
      (!isSource && use === `near-in:${myGroup}`)
    );
  });
  const reach = (list: readonly Port[], slant = false): Anchor[] =>
    list
      .map((p) => anchorPort(p, grid, isSource, occ.sideUse, link.back ?? false, r.reaches, slant))
      .filter((a): a is Anchor => a !== null);
  // Boxes of a comb: in on the left above the middle, out on the right
  // below it, so the stubs into one column and out of its neighbor never
  // meet in the gap between them
  if (box.comb !== undefined) {
    const side = isSource ? 0 : 2;
    const fixed = ports.filter(
      (p) => p.side === side && (isSource ? p.point.y > box.y : p.point.y < box.y)
    );
    const anchored = reach(fixed);
    // Should those ports be blocked, the box's other ports still work
    if (anchored.length > 0) return anchored;
  }
  // A box with more links than ports that reach shares ports rather than
  // failing (a shared stub is a blemish, a line through boxes is no route);
  // first a diamond offers its free slant ports across its box's corner (DD-121)
  const open = reach(free);
  if (open.length > 0 || free.length === ports.length) return open;
  const slanted = box.outline === "diamond" ? reach(free, true) : [];
  return slanted.length > 0 ? slanted : reach(ports);
}

/**
 * Where a link may start and end: the usable ports of its two boxes,
 * narrowed where the shape of a box asks for it (the tips of a diamond,
 * the two sides of a self-loop).
 *
 * @param r - The routing
 * @param index - The link
 * @returns Anchors at the source and at the target
 */
function endAnchors(r: Routing, index: number): { sourceAnchors: Anchor[]; targetAnchors: Anchor[] } {
  const { request, occ } = r;
  const link = request.links[index];
  const fromBox = r.boxOf.get(link.from)!;
  const toBox = r.boxOf.get(link.to)!;
  let sourceAnchors = usablePorts(r, index, fromBox, true);
  let targetAnchors = usablePorts(r, index, toBox, false);
  // A box across bands meets a box of a covered band over that band
  [sourceAnchors, targetAnchors] = [overItsBand(sourceAnchors, fromBox, toBox, request.bands), overItsBand(targetAnchors, toBox, fromBox, request.bands)];
  if (fromBox.outline === "diamond" && !link.back && fromBox !== toBox) {
    // A side tip faces the targets of branches still to be routed; a
    // branch whose own target is not that way leaves the tip to them
    const faces = (target: RouteBox, side: Dir): boolean =>
      side === 0 ? target.x > fromBox.x + fromBox.width / 2 : target.x < fromBox.x - fromBox.width / 2;
    const own = toBox;
    const wanted = new Set<Dir>();
    request.links.forEach((other, k) => {
      if (k === index || r.routes[k] !== undefined || other.from !== link.from || other.back || other.from === other.to) return;
      const target = r.boxOf.get(other.to)!;
      for (const side of [0, 2] as const) if (faces(target, side) && !faces(own, side)) wanted.add(side);
    });
    if (wanted.size > 0) sourceAnchors = sourceAnchors.map((a) => (wanted.has(a.port.side) ? { ...a, cost: a.cost + TIP_FACING_OTHER_COST } : a));
  }
  if (toBox.outline === "diamond") {
    // A diamond has only four tips: links of the same kind join at the tip
    // they already use, which keeps the other tips free for the branches
    const joined = targetAnchors.filter(
      (a) => occ.portUse.get(a.port.key) === `in:${occ.group[index]}`
    );
    if (joined.length > 0) targetAnchors = joined;
  }
  if (fromBox === toBox) {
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
 * The routed links that a link may run with: those of its fan-out
 * bundle, which it may branch off, and those of its merge group, which it
 * may join (not into a diamond, whose tips {@link endAnchors} handles).
 *
 * @param r - The routing
 * @param index - The link
 * @returns The tree to start from and the tree to join, each or both null
 */
function sharedTrees(r: Routing, index: number): { startTree: TreePart | null; joinTree: TreePart | null } {
  const { occ, bundleTrees, groupTrees } = r;
  const link = r.request.links[index];
  const myGroup = occ.group[index];
  const myBundle = occ.bundle[index];
  // A branch of a fan-out leaves its trunk only where the link that laid
  // the trunk does not yet run with a merge into its own target (DD-057)
  const bundle = myBundle === null ? null : bundleTrees.get(myBundle) ?? null;
  let startTree: TreePart | null = null;
  if (bundle !== null) {
    const points: [number, TreePoint][] = [];
    // The merge tree of the link that laid each point (few links lay a bundle)
    let lastLink = -1;
    let merge: Tree | undefined;
    bundle.points.forEach((tp, point) => {
      if (tp.link !== lastLink) {
        lastLink = tp.link;
        merge = groupTrees.get(occ.group[tp.link]);
      }
      if ((merge?.count.get(point) ?? 0) < 2) points.push([point, tp]);
    });
    startTree = { points, runs: bundle.runs };
  }
  // A merge joins another link into the box, but not on the stretch that
  // link still shares with the other branches of its fan-out (DD-057):
  // joined there, this link would read as leading to those branches too
  // (counted per point as the bundles grow, DD-091, less this link's own bundle)
  const onTrunk = (point: number): boolean =>
    r.bundleTrunks[point] - ((bundle?.count.get(point) ?? 0) >= 2 ? 1 : 0) > 0;
  const group = r.boxOf.get(link.to)!.outline === "diamond" || link.from === link.to ? null : groupTrees.get(myGroup) ?? null;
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
 * Searches the route of one link: near its two ends first, then in a
 * wider window, and on the whole grid only when that finds no route or only
 * one through other links (the whole grid is slow on large diagrams).
 *
 * @param r - The routing
 * @param index - The link
 * @returns The cheapest route found, or null when the grid has none
 */
function findRoute(r: Routing, index: number): SearchResult | null {
  const { grid, occ } = r;
  const link = r.request.links[index];
  const { sourceAnchors, targetAnchors } = endAnchors(r, index);
  const { startTree, joinTree } = sharedTrees(r, index);
  const task = { grid, occ, buffers: r.buffers, index, back: link.back ?? false, ownBars: barsOf(link, r.boxOf, r.numberOf), startTree, joinTree };
  const search = (area: Window | null): SearchResult | null => searchRoute(sourceAnchors, targetAnchors, { ...task, area });
  // The window covers this link's own ends, where a branch stands in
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
  // A link that climbs to join the links into its box (against the flow,
  // and not back) may have found only the near part of their tree, where it
  // starts (DD-074). Not where many links gather (the parts of a kit): their
  // tree is large and all around, and the wider search costs much there
  const nx = grid.xs.length;
  const few = (r.groupSizes.get(occ.group[index]) ?? 0) <= CLIMB_RETRY_MAX;
  const climbs = (found: SearchResult): boolean =>
    joinTree !== null && !link.back && few &&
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
 * Routes all links orthogonally around boxes.
 *
 * Links are routed shortest first (by the distance between box centers) so
 * that short connections get the most direct paths. The result is
 * deterministic for a given input.
 *
 * A route that wrongs a routed link is mended (DD-095). A mended route can
 * leave a later link no way but over another one; so a routing that ends
 * with conflicts is done once more without mending (up to REDO_WORK), and
 * the one with fewer conflicts is kept (rare: the work of both counts).
 * Where the limit of the request ends the second one, the first is kept.
 *
 * @param request - The boxes, the links, and the lines to run on
 * @returns One polyline per link, plus the number of unavoidable conflicts
 * @throws SwimlaneProcessingError (LayoutError) when the limit does not give one routing (DD-073)
 */
export function routeEdges(request: Request): Lines {
  const { setup, ...mended } = routeAll(request, true);
  if (mended.conflicts === 0 || mended.work > REDO_WORK) return mended;
  const { limit = Infinity } = request;
  try {
    const { setup: _, ...plain } = routeAll({ ...request, limit: limit - mended.work }, false, setup);
    return { ...(plain.conflicts < mended.conflicts ? plain : mended), work: mended.work + plain.work };
  } catch (e) {
    // The work allowed is used up (DD-073): the routing that is complete is the one, and the second took all that was left
    if (isWorkLimitError(e)) return { ...mended, work: limit };
    throw e;
  }
}

/**
 * One routing of all links (see {@link routeEdges}).
 *
 * @param request - The boxes, the links, and the lines to run on
 * @param mend - Whether routes that wrong routed links are mended (DD-095)
 * @param known - The ports and the grid, where another routing of the same input has made them
 * @returns One polyline per link, the number of conflicts, the work, and the ports and the grid
 */
function routeAll(request: Request, mend: boolean, known?: Setup): Lines & { readonly setup: Setup } {
  const r = startRouting(request, known);
  const { grid, occ, routes } = r;
  const treeOf = (map: Map<string, Tree>, key: string): Tree => {
    if (!map.has(key)) map.set(key, { points: new Map(), runs: new Map(), count: new Map() });
    return map.get(key)!;
  };
  let conflicts = 0;
  for (const index of routingOrder(r)) {
    const link = request.links[index];
    const before = r.buffers.steps;
    const found = findRoute(r, index);
    const steps = r.buffers.steps - before;
    r.steps.first += steps;
    const result = found && (mend ? straightenAsides(r, index, searchAgain(r, index, found, steps)) : found);
    if (!result) {
      // No grid path exists; fall back to a direct connection.
      const fromBox = r.boxOf.get(link.from)!;
      const toBox = r.boxOf.get(link.to)!;
      conflicts++;
      routes[index] = [
        { x: fromBox.x, y: fromBox.y + fromBox.height / 2 },
        { x: toBox.x, y: toBox.y - toBox.height / 2 },
      ];
      continue;
    }
    conflicts += commitRoute(index, result, grid, occ, link);
    const myBundle = occ.bundle[index];
    if (myBundle !== null) growTree(treeOf(r.bundleTrees, myBundle), result, index, "source", grid, r.bundleTrunks);
    growTree(treeOf(r.groupTrees, occ.group[index]), result, index, "target", grid);
    routes[index] = drawnRoute(grid, result);
  }

  const { boxOf, numberOf, portsByBox, buffers, reaches } = r;
  return { lines: routes, conflicts, work: buffers.steps, setup: { boxOf, numberOf, portsByBox, grid, buffers, reaches } };
}
