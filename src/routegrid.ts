/**
 * The grid of the router (router.ts): the ports of each box, the sparse grid
 * of lines that links may run on (those of the request, and those of the
 * ports), who occupies its points and segments, and what it costs to leave or enter a box at each port.
 */

import type { Request, RouteBox, RouteLink } from "./forms.js";
import type { Point } from "./types.js";

/** Direction index: 0 = right (+x), 1 = down (+y), 2 = left, 3 = up. */
export type Dir = 0 | 1 | 2 | 3;

export const DX = [1, 0, -1, 0] as const;

export const DY = [0, 1, 0, -1] as const;

/**
 * Which way it is from one grid point to another on the same grid line.
 *
 * @param a - Index of the first grid point
 * @param b - Index of the second, another point
 * @param nx - How many vertical lines the grid has
 * @returns The direction from `a` to `b`
 */
export function dirBetween(a: number, b: number, nx: number): Dir {
  const ai = a % nx;
  const bi = b % nx;
  if (bi !== ai) return bi > ai ? 0 : 2;
  return b > a ? 1 : 3;
}

/** Distance below which two parallel runs count as "close" */
const PROXIMITY_DISTANCE = 14;

/** Clearance kept between routes and box outlines. */
export const BOX_CLEARANCE = 4;

/** Link ends closer than this on one side of a box crowd each other (DD-048) */
export const PORT_SPACING = 16;

/** Port offsets along the left and right sides of a box. */
const SIDE_PORT_OFFSETS = [0, -10, 10] as const;

/** Port offsets along the top and bottom sides of a box. */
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

/** Using a box side for both incoming and outgoing links makes the direction hard to read */
const MIXED_SIDE_COST = 40;

/** Leaving a box upward or entering it from below goes against the flow. */
const AGAINST_FLOW_COST = 150;

/** Per grid step along a line of the request, times its place among the choices of its gap */
const CHOICE_COST = 0.5;

export interface Port {
  readonly box: RouteBox;
  /** Outward direction of the port */
  readonly side: Dir;
  readonly point: Point;
  readonly key: string;
  readonly offCenter: boolean;
}

export interface Grid {
  /** The boxes of the request, by their number */
  readonly boxes: readonly RouteBox[];
  /** What each box draws solid, grown by the clearance: the stub of a port must not run through another box */
  readonly solid: readonly (readonly Extent[])[];
  readonly xs: number[];
  readonly ys: number[];
  /** Preference cost of moving along each vertical line (index of xs) */
  readonly xCost: Float64Array;
  /** Preference cost of moving along each horizontal line (index of ys) */
  readonly yCost: Float64Array;
  /** Point is free of box interiors */
  readonly validPoint: Uint8Array;
  /** Horizontal segment (i,j)-(i+1,j) is blocked by a box */
  readonly hBlocked: Uint8Array;
  /** Vertical segment (i,j)-(i,j+1) is blocked by a box */
  readonly vBlocked: Uint8Array;
  /** Fork/join bar (box index) a point lies in, or -1 */
  readonly barAt: Int32Array;
  /** Fork/join bar (box index) a vertical segment passes through, or -1 */
  readonly vBar: Int32Array;
  /**
   * Box of a comb (index) whose fixed port ends its stub at the point, or -1
   * (DD-044): other links should not bend there before that box is routed
   */
  readonly reserved: Int32Array;
  /**
   * The same for the stub ends of fixed ports into a box of a comb only
   * (DD-095): a link that passes over one would be crossed by the link
   * into that box
   */
  readonly reservedIn: Int32Array;
  /**
   * Per vertical line (index of xs): bit 1 when the line to its left, bit 2
   * when the line to its right lies closer than PROXIMITY_DISTANCE, so that
   * a run beside a link there costs more (see {@link closeLines})
   */
  readonly closeX: Uint8Array;
  /** The same per horizontal line (index of ys): bit 1 above, bit 2 below */
  readonly closeY: Uint8Array;
  /**
   * Per point, bit `1 << dir` for each direction a route may move on from
   * it, as far as the grid alone tells: to a point of the grid that is free
   * of box interiors, along a segment no box blocks, and inside a fork or
   * join bar only up or down (DD-036). Read once per step of the search
   * instead of five arrays per move (DD-091)
   */
  readonly moves: Uint8Array;
  /**
   * The boxes (indices) whose "bar" is the thin part of a box across bands
   * that are not neighbours (DD-124): crossed as a bar is, at a smaller cost;
   * each with the middle of each stretch along the row (0.3 to 0.7)
   */
  readonly ties: ReadonlyMap<number, readonly (readonly [number, number])[]>;
}

/** Occupancy of grid elements by already routed links (-1 = free). */
export interface Occupancy {
  readonly hSeg: Int32Array;
  readonly vSeg: Int32Array;
  /** Link running horizontally straight through the point */
  readonly hPass: Int32Array;
  /** Link running vertically straight through the point */
  readonly vPass: Int32Array;
  /** Link bending (or attaching a port stub with a bend) at the point */
  readonly bend: Int32Array;
  /** Link whose port stub ends at the point, or whose first run, where its label goes, passes through it */
  readonly anchor: Int32Array;
  /** Link whose arrowhead is at the port that the point leads to (DD-074) */
  readonly head: Int32Array;
  /** Port use: "out" for a source port, "in:<group>" for a target port */
  readonly portUse: Map<string, string>;
  /**
   * Merge group of each routed link (indexed by link). Links into the same
   * box of the same kind (back or not) may share their final path and entry
   * point, like a join in a flowchart.
   */
  readonly group: string[];
  /**
   * Fan-out bundle of each link, or null: plain links leaving the same box
   * that has many of them may share their first stretch, like a bus
   */
  readonly bundle: (string | null)[];
  /**
   * Owners that stand for a stretch several links share (DD-061): an index
   * past the links in `group` and `bundle`, keyed by the kind of sharing and
   * its group or bundle. See {@link trunkOwner}.
   */
  readonly trunks: Map<string, number>;
  /**
   * The boxes of each owner, by their numbers: a link's two ends, and for a
   * trunk the box its links share. Two links that have a box in common are
   * kin, and crossing one's kin costs more than crossing a stranger (DD-074)
   */
  readonly ends: (readonly number[])[];
  /** Directions ("in"/"out") already used per box side, keyed "boxId|side" */
  readonly sideUse: Map<string, Set<"in" | "out">>;
  /** Ports of each box, to keep links on one side apart (DD-048) */
  readonly ports: ReadonlyMap<string, readonly Port[]>;
  /** The same ports by the box's index, as the grid names a bar (DD-061) */
  readonly portsByNumber: readonly (readonly Port[])[];
  /** Cost of a conflict: more than any clean route across the whole drawing */
  readonly conflictCost: number;
}

interface Extent {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * The rectangle of a box, grown by the given margin.
 */
function extentOf(box: RouteBox, margin: number): Extent {
  return {
    left: box.x - box.width / 2 - margin,
    right: box.x + box.width / 2 + margin,
    top: box.y - box.height / 2 - margin,
    bottom: box.y + box.height / 2 + margin,
  };
}

/**
 * The rectangles that a box draws solid, grown by the given margin: its
 * own, or the solid parts of a box across bands that are not neighbours
 * (DD-124), whose thin parts are no wall (see {@link tieExtents}).
 */
function solidExtents(box: RouteBox, margin: number): Extent[] {
  if (!box.parts) return [extentOf(box, margin)];
  return box.parts.map((p) => ({ left: p.x - margin, right: p.x + p.width + margin, top: p.y - margin, bottom: p.y + p.height + margin }));
}

/**
 * What joins the solid parts of a box across bands that are not neighbours
 * (DD-124), grown by the given margin across them: links cross them as they
 * cross a fork/join bar (DD-036), but never run along them, bend or end on them.
 */
function tieExtents(box: RouteBox, margin: number): Extent[] {
  return (box.ties ?? []).map((b) => ({ left: b.x, right: b.x + b.width, top: b.y - margin, bottom: b.y + b.height + margin }));
}

/**
 * Whether a point across the flow lies under a solid part of a box across
 * bands (its whole rectangle when its bands are neighbours), keeping `inset` px
 * from the ends of the part.
 *
 * @param box - The box across bands
 * @param x - The point across the flow
 * @param inset - Distance to keep from the ends of the part
 */
export function underSolid(box: RouteBox, x: number, inset: number): boolean {
  return solidExtents(box, -inset).some((b) => x > b.left && x < b.right);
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
 * Computes the point where a port sits on the outline of a box.
 * The off-center ports of a diamond lie on its slanted edges; a pill has
 * round ends.
 */
function portPoint(box: RouteBox, side: Dir, offset: number): Point {
  const hw = box.width / 2;
  const hh = box.height / 2;
  const diamond = box.outline === "diamond";
  if (box.outline === "pill") {
    // Pill: semicircular ends of radius r on its short axis. In the flow
    // space of a turned picture (DD-043) the pill stands upright, so the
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
      ? { x: box.x + (side === 0 ? reach : -reach), y: box.y + offset }
      : { x: box.x + offset, y: box.y + (side === 1 ? reach : -reach) };
  }
  if (side === 0 || side === 2) {
    const reach = diamond ? hw * (1 - Math.abs(offset) / hh) : hw;
    return { x: box.x + (side === 0 ? reach : -reach), y: box.y + offset };
  }
  const reach = diamond ? hh * (1 - Math.abs(offset) / hw) : hh;
  return { x: box.x + offset, y: box.y + (side === 1 ? reach : -reach) };
}

/**
 * The offsets of the extra top and bottom ports of a box: a fork/join bar
 * offers one straight above or below each connected box, and a box across
 * bands the usual spread of ports around the point where it meets each
 * connected box (see {@link meetingPart}). None for any other box.
 */
export function connectedOffsets(n: RouteBox, links: readonly RouteLink[], boxOf: ReadonlyMap<string, RouteBox>, bands?: Request["bands"]): number[] {
  if (!n.thin && !n.across) return [];
  const others = links
    .filter((e) => (n.across ? (e.from === n.id) !== (e.to === n.id) : e.from === n.id || e.to === n.id))
    .map((e) => boxOf.get(e.from === n.id ? e.to : e.from)!);
  if (!n.across) return others.map((o) => o.x - n.x);
  return others.flatMap((o) => {
    const part = meetingPart(n, o, bands);
    return part ? END_PORT_OFFSETS.map((d) => part.at - n.x + d) : [];
  });
}

/**
 * Where a box across bands meets another box, across the flow: over the
 * band of a box that stands under it, at that box's line; over the bands
 * that another box across bands covers too, at their middle; for a box
 * beside it, over the band at its end that faces that box, so that the
 * link need not run along under it. Null for a fork/join bar, for a box
 * that lies in one band, and without the bands.
 *
 * @param box - The box whose ports are meant
 * @param other - The box at the link's other end
 * @param bands - The bands across the flow (see {@link Request.bands})
 * @returns The stretch the ports should lie in and the point to meet at
 */
function meetingPart(box: RouteBox, other: RouteBox, bands: Request["bands"]): { lo: number; hi: number; at: number } | null {
  if (!box.across || other === box || other.thin || !bands) return null;
  const solid = solidExtents(box, 0);
  if (other.across) {
    // Over the bands both cover: where their solid parts overlap, the first such stretch
    for (const a of solid) {
      for (const b of solidExtents(other, 0)) {
        const [lo, hi] = [Math.max(a.left, b.left), Math.min(a.right, b.right)];
        if (hi > lo) return { lo, hi, at: (lo + hi) / 2 };
      }
    }
  }
  // The solid part under the other box, else the nearest one (of two as
  // near, the earlier), at its end that faces the other box (DD-124)
  const distance = (b: Extent): number => Math.max(0, b.left - other.x, other.x - b.right);
  const part = solid.reduce((best, b) => (distance(b) < distance(best) ? b : best));
  const [left, right] = [part.left, part.right];
  const under = other.x > left && other.x < right;
  const point = under ? other.x : other.x < (left + right) / 2 ? left + 0.5 : right - 0.5;
  const band = bands.find((l) => point >= l.x && point <= l.x + l.width);
  if (!band) return null;
  const [lo, hi] = [Math.max(left, band.x), Math.min(right, band.x + band.width)];
  return { lo, hi, at: under ? other.x : (lo + hi) / 2 };
}

/**
 * Lists all candidate ports of a box. `extraOffsets` adds top and bottom
 * ports (used to line up a fork/join bar with each of its branches).
 */
export function portsOfBox(box: RouteBox, extraOffsets: readonly number[] = []): Port[] {
  const ports: Port[] = [];
  for (const side of [0, 1, 2, 3] as const) {
    const horizontalSide = side === 0 || side === 2;
    // A long side takes the spread ports, a short side the close ones: with
    // a turned picture (DD-043) a box stands on end, so its long sides face
    // across the flow and its short sides the flow. Extra offsets stay
    // exact, so a bar's port lands on its branch's line
    const long = horizontalSide ? box.height > box.width : box.width >= box.height;
    const offsets = horizontalSide
      ? long
        ? END_PORT_OFFSETS
        : SIDE_PORT_OFFSETS
      : [...new Set([...(long ? END_PORT_OFFSETS : SIDE_PORT_OFFSETS), ...extraOffsets])];
    // Ports keep clear of a box's corners; a diamond's slanted sides take
    // them up to near its tips (a turned picture draws it tall and narrow)
    const limit =
      box.outline === "diamond"
        ? (horizontalSide ? box.height : box.width) / 2 - 8
        : horizontalSide
          ? box.height / 2 - (long ? 12 : 8)
          : box.width / 2 - (long ? 12 : 8);
    for (const offset of offsets) {
      if (Math.abs(offset) > limit) continue;
      // A box across bands that are not neighbours is met on its solid parts only (DD-124)
      if (box.parts && !horizontalSide && !underSolid(box, box.x + offset, long ? 12 : 8)) continue;
      // On the grid's 0.01 px precision, so that a stub meets the grid exactly
      const exact = portPoint(box, side, offset);
      ports.push({
        box,
        side,
        point: { x: Math.round(exact.x * 100) / 100, y: Math.round(exact.y * 100) / 100 },
        key: `${box.id}|${side}|${offset}`,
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
 * the search looks at for running close beside another link.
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
 * blocked by boxes.
 */
export function buildGrid(request: Request, ports: readonly Port[]): Grid {
  const xValues: number[] = request.lines.down.map((l) => l.at);
  const yValues: number[] = request.lines.across.map((l) => l.at);
  for (const port of ports) {
    if (port.side === 0 || port.side === 2) yValues.push(port.point.y);
    else xValues.push(port.point.x);
  }
  const xs = uniqueSorted(xValues);
  const ys = uniqueSorted(yValues);
  const nx = xs.length;
  const ny = ys.length;
  // Fork/join bars are thin: other links may cross them vertically (DD-036)
  // and so may they cross the thin part of a box across bands (DD-124)
  const solid = request.boxes.map((n) => solidExtents(n, BOX_CLEARANCE));
  const walls = solid.filter((_, k) => !request.boxes[k].thin).flat();
  const all = request.boxes.flatMap((n, k) => [...solid[k], ...tieExtents(n, BOX_CLEARANCE)]);
  const bars = request.boxes
    .map((n, k) => ({ n, k, b: extentOf(n, BOX_CLEARANCE) }))
    .filter((x) => x.n.thin)
    .concat(request.boxes.flatMap((n, k) => tieExtents(n, BOX_CLEARANCE).map((b) => ({ n, k, b }))));
  const full = (n: RouteBox): [number, number][] => (n.ties ?? []).map((b) => [b.x + 0.3 * b.width, b.x + 0.7 * b.width]);
  const ties = new Map(request.boxes.flatMap((n, k) => (n.parts ? [[k, full(n)] as const] : [])));

  const xCost = new Float64Array(nx);
  const yCost = new Float64Array(ny);
  for (const { at, choice = 0 } of request.lines.down) {
    const i = indexOf(xs, at);
    if (i >= 0) xCost[i] = Math.max(xCost[i], choice * CHOICE_COST);
  }
  for (const { at, choice = 0 } of request.lines.across) {
    const j = indexOf(ys, at);
    if (j >= 0) yCost[j] = Math.max(yCost[j], choice * CHOICE_COST);
  }

  const validPoint = new Uint8Array(nx * ny);
  const hBlocked = new Uint8Array(nx * ny);
  const vBlocked = new Uint8Array(nx * ny);
  const barAt = new Int32Array(nx * ny).fill(-1);
  const vBar = new Int32Array(nx * ny).fill(-1);

  // Each box marks the grid points and segments it covers (found by binary
  // search), instead of testing every point against every box
  validPoint.fill(1);
  for (const box of all) {
    // Points strictly inside, segments that overlap the box
    const i0 = firstAbove(xs, box.left);
    const i1 = lastBelow(xs, box.right);
    const j0 = firstAbove(ys, box.top);
    const j1 = lastBelow(ys, box.bottom);
    for (let j = j0; j <= j1; j++) {
      for (let i = Math.max(0, i0 - 1); i <= Math.min(nx - 2, i1); i++) hBlocked[j * nx + i] = 1;
    }
  }
  for (const box of walls) {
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
  // The first bar (in box order) that covers a point or segment owns it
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
    boxes: request.boxes, solid, xs, ys, xCost, yCost, validPoint, hBlocked, vBlocked, barAt, vBar, moves, ties,
    reserved: new Int32Array(nx * ny).fill(-1),
    reservedIn: new Int32Array(nx * ny).fill(-1),
    closeX: closeLines(xs),
    closeY: closeLines(ys),
  };
}

/**
 * Checks whether an axis-aligned segment passes through any box other than
 * its own.
 */
function segmentHitsBox(a: Point, b: Point, grid: Grid, own: RouteBox): boolean {
  const left = Math.min(a.x, b.x);
  const right = Math.max(a.x, b.x);
  const top = Math.min(a.y, b.y);
  const bottom = Math.max(a.y, b.y);
  const { boxes, solid } = grid;
  for (let k = 0; k < boxes.length; k++) {
    if (boxes[k] === own) continue;
    for (const s of solid[k]) if (left < s.right && right > s.left && top < s.bottom && bottom > s.top) return true;
  }
  return false;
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
 * The anchors of a box across bands that a link between it and another
 * box may use: those in the part where it meets that box (see
 * {@link meetingPart}), its sides included where they stand there. Every
 * anchor for a fork/join bar, for a box that lies in one band, or when
 * none there reach.
 *
 * @param anchors - The usable anchors of the box
 * @param box - The box they belong to
 * @param other - The box at the link's other end
 * @param bands - The bands across the flow (see {@link Request.bands})
 * @returns The anchors to use
 */
export function overItsBand(anchors: Anchor[], box: RouteBox, other: RouteBox, bands: Request["bands"]): Anchor[] {
  const part = meetingPart(box, other, bands);
  if (!part) return anchors;
  const over = anchors.filter((a) => a.port.point.x >= part.lo - 0.5 && a.port.point.x <= part.hi + 0.5);
  return over.length > 0 ? over : anchors;
}

/**
 * Connects a port to the first usable grid point in its outward direction.
 * Returns null when the port cannot reach the grid.
 *
 * @param reaches - Where each port meets the grid, filled as ports are
 *   asked for: that depends only on the port and the grid, so a routing
 *   finds it once per port instead of once per link (DD-091)
 * @param slant - Pass over the unusable lines inside the whole clearance of
 *   a diamond's box, not only near the port (DD-121); not kept in `reaches`
 */
export function anchorPort(
  port: Port,
  grid: Grid,
  isSource: boolean,
  sideUse: ReadonlyMap<string, ReadonlySet<"in" | "out">>,
  back: boolean,
  reaches?: Map<Port, Reach | null>,
  slant = false
): Anchor | null {
  let reach = slant ? portReach(port, grid, true) : reaches?.get(port);
  if (reach === undefined) {
    reach = portReach(port, grid);
    reaches?.set(port, reach);
  }
  if (reach === null) return null;
  const { point: idx, stubLength } = reach;
  const side = port.side;
  let cost = 0;
  if (port.offCenter) {
    if (port.box.outline !== "diamond") cost += OFF_CENTER_PORT_COST;
    else if (!back && (isSource ? side === 1 : side === 3)) cost += DIAMOND_SLANT_WITH_FLOW_COST;
    else cost += DIAMOND_OFF_CENTER_PORT_COST;
  }
  const opposite = isSource ? "in" : "out";
  if (sideUse.get(`${port.box.id}|${side}`)?.has(opposite)) cost += MIXED_SIDE_COST;
  if (!back && isSource && side === 3) cost += AGAINST_FLOW_COST;
  if (!back && !isSource && side === 1) cost += AGAINST_FLOW_COST;
  return { port, point: idx, stubLength, cost };
}

/**
 * Where a port meets the grid: the first usable grid point in its outward
 * direction and the length of the stub to it, or null when the stub would
 * pass through another box or no such point exists.
 */
function portReach(port: Port, grid: Grid, slant = false): Reach | null {
  const { xs, ys } = grid;
  const nx = xs.length;
  const { point, side } = port;
  let i: number;
  let j: number;
  // The nearest grid line beyond the port (binary search); a line inside the
  // box's own clearance (another box's port line) that is no usable point
  // is passed over for the next one (bars, taller at large font sizes, too).
  // With `slant`, a port on a diamond's slanted side, which lies inside the
  // corner of its box, passes over such lines as far as that box's clearance
  // (DD-121)
  const { box } = port;
  const corner = !slant ? 0 : side === 0 || side === 2 ? box.width / 2 - Math.abs(point.x - box.x) : box.height / 2 - Math.abs(point.y - box.y);
  const inClearance = (at: number): boolean => Math.abs(at - (side === 0 || side === 2 ? point.x : point.y)) <= corner + BOX_CLEARANCE + 0.5;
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
  if (segmentHitsBox(point, end, grid, port.box)) return null;

  return { point: idx, stubLength: Math.abs(end.x - point.x) + Math.abs(end.y - point.y) };
}

/**
 * What crossing the tie of box `k` at `x` costs on top of crossing
 * a link: nothing in the middle of its stretch, more near its ends, where the
 * link could be taken for an edge of the box (DD-124)
 */
export function tieEdgeCost(grid: Grid, k: number, x: number): number {
  return grid.ties.get(k)!.some(([lo, hi]) => x >= lo - 0.5 && x <= hi + 0.5) ? 0 : TIE_EDGE_COST;
}

/** Crossing a tie outside the middle 0.3 to 0.7 of its stretch */
const TIE_EDGE_COST = 200;
