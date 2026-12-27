/**
 * Placement of edge labels on their routes (DD-015, DD-048).
 * Works on the lines that the routing gave, in flow space; labelling.ts
 * calls it, before the lines are evened and for each line that moves.
 */

import type { Point, Rect } from "./types.js";
import type { Labels, RouteBox } from "./forms.js";
import type { Slid } from "./routeslide.js";
import { OWN_LINE_GAP, labelRun, labelSize } from "./labelsizes.js";
import type { LabelMeasures } from "./labelsizes.js";

/** Minimum gap between a label box and lines of other edges */
const LABEL_LINE_MARGIN = 3;
/** Another line this near to a label beside its own line may as well be the one it belongs to */
const LABEL_RIVAL = OWN_LINE_GAP + 2;
/** Minimum gap between two edge labels, so they read as separate tags */
const LABEL_GAP = 8;
/** Distance between further label positions tried along a segment */
const LABEL_SLIDE_STEP = 8;
/**
 * What a spot beside the line costs against a spot on it, in px along the
 * route (DD-062): a label beside its line near the step it belongs to reads
 * better than one on the line this much further away
 */
const LABEL_BESIDE_COST = 48;
/** Gap kept between a label and a step's box, and a diamond's slanted sides */
const LABEL_NODE_MARGIN = 2;
const LABEL_DIAMOND_MARGIN = 4;
/**
 * Penalties that make the layout retry with more room (DD-029): a label that
 * had to cover a node, and one that had to cover another edge's line
 */
const LABEL_ON_NODE_PENALTY = 10;
const LABEL_ON_LINE_PENALTY = 1;

/** How far around its line a label that fits nowhere on or beside it looks for a free spot */
const LABEL_SEARCH_RADIUS = 160;
/** A free spot this near to the line is better than lying across another arrow */
const LABEL_NEAR = 40;

/** Farther than this from its step, a reader does not find a label there (as tools/readability.mjs counts `farLabels`) */
const FAR = 60;

/** An arrow as label placement reads it. */
export interface LabeledArrow {
  /** Id of the box it leaves, near which its label belongs */
  readonly from: string;
  /** Its text, or null */
  readonly label: string | null;
}

/** The sizes label placement works with. */
export interface LabelMetrics extends LabelMeasures {
  /** Height of the band with the lane names, which labels keep out of */
  readonly headerHeight: number;
}

/** A rectangle grown by a margin on every side. */
function grownBy(r: Rect, margin: number): Rect {
  return { x: r.x - margin, y: r.y - margin, width: r.width + 2 * margin, height: r.height + 2 * margin };
}

/**
 * Checks whether two rectangles overlap (touching edges do not count).
 */
function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * Checks whether an axis-aligned segment passes through a rectangle.
 */
function segmentHitsRect(p: Point, q: Point, r: Rect): boolean {
  return rectsOverlap(
    {
      x: Math.min(p.x, q.x),
      y: Math.min(p.y, q.y),
      width: Math.abs(p.x - q.x) || HAIR,
      height: Math.abs(p.y - q.y) || HAIR,
    },
    r
  );
}

/**
 * Distance between a rectangle and the nearest segment of a route (0 when
 * a segment touches or crosses it).
 */
function distanceToRoute(box: Rect, route: readonly Point[]): number {
  let nearest = Infinity;
  for (let i = 1; i < route.length; i++) nearest = Math.min(nearest, distanceToSegment(box, route[i - 1], route[i]));
  return nearest;
}

/** Distance between a rectangle and one segment. */
function distanceToSegment(box: Rect, p: Point, q: Point): number {
  const dx = Math.max(0, box.x - Math.max(p.x, q.x), Math.min(p.x, q.x) - (box.x + box.width));
  const dy = Math.max(0, box.y - Math.max(p.y, q.y), Math.min(p.y, q.y) - (box.y + box.height));
  return Math.hypot(dx, dy);
}

/**
 * Whether a label box comes too close to a step. A diamond is tested as
 * the shape it is drawn as (DD-062): the corners of its bounding box are
 * empty, and the spot beside a tip is where a branch's label belongs.
 */
function hitsNode(box: Rect, n: RouteBox): boolean {
  const margin = n.outline === "diamond" ? LABEL_DIAMOND_MARGIN : LABEL_NODE_MARGIN;
  const rect = { x: n.x - n.width / 2 - margin, y: n.y - n.height / 2 - margin, width: n.width + 2 * margin, height: n.height + 2 * margin };
  if (!rectsOverlap(box, rect)) return false;
  if (n.outline !== "diamond") return true;
  // The point of the box nearest to the diamond's center, in the diamond's norm
  const px = Math.min(Math.max(n.x, box.x), box.x + box.width);
  const py = Math.min(Math.max(n.y, box.y), box.y + box.height);
  return Math.abs(px - n.x) / (n.width / 2 + margin) + Math.abs(py - n.y) / (n.height / 2 + margin) < 1;
}

/** Whether a route runs through a rectangle, one of its segments left out if asked. */
function hitsRoute(r: Rect, route: readonly Point[], skipSegment = -1): boolean {
  return route.some((p, i) => i > 0 && i - 1 !== skipSegment && segmentHitsRect(route[i - 1], p, r));
}

/** How many segments of a route run through a rectangle. */
function segmentsIn(r: Rect, route: readonly Point[]): number {
  return route.filter((p, i) => i > 0 && segmentHitsRect(route[i - 1], p, r)).length;
}

/** The first of `count` places in a row from which on a test holds (it holds for none before that one, and for all after it). */
function firstWhere(count: number, holds: (i: number) => boolean): number {
  let [lo, hi] = [0, count];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (holds(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** A box over more cells than this is not entered in them, but asked about every time */
const MOST_CELLS = 256;
/** Side of a cell, in heights of a label: about as large as a step */
const CELL_IN_LABELS = 8;

/** Things that take up room, found by the place that they take up. */
interface Occupied<T> {
  /** Enters a thing with the room it takes up */
  readonly add: (room: Rect, thing: T) => void;
  /** Whether a test holds for one of the things, if it can hold only for those whose room overlaps an area */
  readonly some: (area: Rect, test: (thing: T) => boolean) => boolean;
}

/**
 * Keeps things by the square cells of the ground that their room touches, so
 * that a question about one place does not go through all of them.
 */
function occupied<T>(cell: number): Occupied<T> {
  const all: T[] = [];
  const large: T[] = [];
  const cells = new Map<number, T[]>();
  const range = ({ x, y, width, height }: Rect) => {
    const [left, right] = [Math.floor(x / cell), Math.floor((x + width) / cell)];
    const [top, bottom] = [Math.floor(y / cell), Math.floor((y + height) / cell)];
    return { left, right, top, bottom, count: (right - left + 1) * (bottom - top + 1) };
  };
  /** One number for a column and a row, far more of which there are than any drawing has */
  const key = (column: number, row: number): number => row * 2 ** 26 + column;
  return {
    add(room, thing) {
      all.push(thing);
      const { left, right, top, bottom, count } = range(room);
      if (count > MOST_CELLS) {
        large.push(thing);
        return;
      }
      for (let row = top; row <= bottom; row++) {
        for (let column = left; column <= right; column++) {
          const there = cells.get(key(column, row));
          if (there) there.push(thing);
          else cells.set(key(column, row), [thing]);
        }
      }
    },
    some(area, test) {
      const { left, right, top, bottom, count } = range(area);
      if (count >= all.length) return all.some(test);
      for (let row = top; row <= bottom; row++) {
        for (let column = left; column <= right; column++) {
          if (cells.get(key(column, row))?.some(test)) return true;
        }
      }
      return large.some(test);
    },
  };
}

/** What the thickness of a line counts as where it is held against a rectangle, and the length of a segment of none */
const HAIR = 0.001;

/** A segment of a route on a track. */
interface Piece {
  readonly p: Point;
  readonly q: Point;
  readonly route: number;
}

/** A stretch along a track: where it begins and ends. */
interface Stretch {
  readonly lo: number;
  readonly hi: number;
}

/** The segments of all routes that lie on one straight line, across the flow or along it. */
interface Track {
  readonly at: number;
  /** By where they begin */
  readonly pieces: readonly Piece[];
  /** Where they begin and where they end, each in order */
  readonly begins: readonly number[];
  readonly ends: readonly number[];
}

/** The segments of the routes, by the straight lines on which they lie, and these in order. */
interface Tracks {
  /** Tracks at an x, and at a y */
  readonly down: readonly Track[];
  readonly across: readonly Track[];
  /** Segments that are neither, which a drawn route does not have */
  readonly slanted: readonly Piece[];
}

/** Where a segment on a track begins and ends, as a rectangle around it has it. */
function extent({ p, q }: Piece, along: "x" | "y"): Stretch {
  const lo = Math.min(p[along], q[along]);
  return { lo, hi: lo + (Math.abs(p[along] - q[along]) || HAIR) };
}

/** Sorts the segments of the routes by the straight lines on which they lie. */
function tracksOf(routes: readonly (readonly Point[])[]): Tracks {
  const [down, across] = [new Map<number, Piece[]>(), new Map<number, Piece[]>()];
  const slanted: Piece[] = [];
  routes.forEach((points, route) => {
    for (let i = 1; i < points.length; i++) {
      const [p, q] = [points[i - 1], points[i]];
      const [tracks, at] = p.x === q.x ? [down, p.x] : [across, p.y];
      if (p.x !== q.x && p.y !== q.y) slanted.push({ p, q, route });
      else if (tracks.has(at)) tracks.get(at)!.push({ p, q, route });
      else tracks.set(at, [{ p, q, route }]);
    }
  });
  const inOrder = (tracks: ReadonlyMap<number, Piece[]>, along: "x" | "y"): Track[] =>
    [...tracks]
      .sort(([a], [b]) => a - b)
      .map(([at, pieces]) => {
        const extents = pieces.map((piece) => ({ piece, ...extent(piece, along) })).sort((a, b) => a.lo - b.lo);
        return { at, pieces: extents.map((e) => e.piece), begins: extents.map((e) => e.lo), ends: extents.map((e) => e.hi).sort((a, b) => a - b) };
      });
  return { down: inOrder(down, "y"), across: inOrder(across, "x"), slanted };
}

/** The number of the first of some tracks, in order, that reaches past a place: those after it follow it across the ground. */
function firstTrackPast(tracks: readonly Track[], place: number): number {
  return firstWhere(tracks.length, (k) => tracks[k].at + HAIR > place);
}

/** How many pieces of a track lie over a stretch of it: all that begin before its end, less those that have ended by its start. */
function piecesOver({ begins, ends }: Track, { lo, hi }: Stretch): number {
  return firstWhere(begins.length, (i) => begins[i] >= hi) - firstWhere(ends.length, (i) => ends[i] > lo);
}

/** How many segments of some tracks run through a rectangle that reaches so far across them and along them; the count stops once it is more than `enough`. */
function piecesIn(tracks: readonly Track[], across: Stretch, along: Stretch, enough: number): number {
  let count = 0;
  for (let i = firstTrackPast(tracks, across.lo); i < tracks.length && tracks[i].at < across.hi && count <= enough; i++) count += piecesOver(tracks[i], along);
  return count;
}

/** How many segments of all routes run through a rectangle, the sum of {@link segmentsIn} over them, if that is not more than `enough`. */
function segmentsOfAll(r: Rect, { down, across, slanted }: Tracks, enough: number): number {
  const [x, y] = [{ lo: r.x, hi: r.x + r.width }, { lo: r.y, hi: r.y + r.height }];
  const upright = piecesIn(down, x, y, enough);
  if (upright > enough) return upright;
  return upright + piecesIn(across, y, x, enough) + slanted.filter(({ p, q }) => segmentHitsRect(p, q, r)).length;
}

/** Whether a route other than `own` comes nearer to a rectangle than a distance. */
function othersWithin(box: Rect, distance: number, own: number, { down, across, slanted }: Tracks): boolean {
  const near = ({ p, q, route }: Piece): boolean => route !== own && distanceToSegment(box, p, q) < distance;
  // A pixel more than needed: which piece is near is for the distance to say
  const r = grownBy(box, distance + 1);
  const nearOn = (tracks: readonly Track[], over: Stretch, along: Stretch): boolean => {
    for (let i = firstTrackPast(tracks, over.lo); i < tracks.length && tracks[i].at < over.hi; i++) {
      if (piecesOver(tracks[i], along) > 0 && tracks[i].pieces.some(near)) return true;
    }
    return false;
  };
  const [x, y] = [{ lo: r.x, hi: r.x + r.width }, { lo: r.y, hi: r.y + r.height }];
  return nearOn(down, x, y) || nearOn(across, y, x) || slanted.some(near);
}

/** The width and the height of a label. */
type Size = Pick<Rect, "width" | "height">;

/** A place a label could go. */
interface Candidate {
  readonly box: Rect;
  /** The segment the label sits on, or -1 when it sits beside its line */
  readonly onSegment: number;
  /** Distance along the route from its start to the label, in px */
  readonly at: number;
}

/**
 * The places on and beside a route that a label could take: near the start of
 * each segment first, then further along each, so that a label can slide past
 * lines that cross near the start.
 */
function candidatesAlong(route: readonly Point[], { width, height }: Size): Candidate[] {
  let before = 0;
  const segments = route.slice(1).map((q, i) => {
    const p = route[i];
    const horizontal = p.y === q.y;
    const length = horizontal ? Math.abs(q.x - p.x) : Math.abs(q.y - p.y);
    const sign = horizontal ? Math.sign(q.x - p.x) : Math.sign(q.y - p.y);
    const along = horizontal ? width : height;
    const start = before;
    before = before + Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
    /** The middle of a label this far along the segment */
    const middle = (offset: number): Point => (horizontal ? { x: p.x + sign * offset, y: p.y } : { x: p.x, y: p.y + sign * offset });
    const on = (offset: number): Candidate => {
      const { x, y } = middle(offset);
      return { box: { x: x - width / 2, y: y - height / 2, width, height }, onSegment: i, at: start + offset };
    };
    const beside = (offset: number): Candidate[] => {
      const { x, y } = middle(offset);
      const corners = horizontal
        ? [{ x: x - width / 2, y: y - OWN_LINE_GAP - height }, { x: x - width / 2, y: y + OWN_LINE_GAP }]
        : [{ x: x + OWN_LINE_GAP, y: y - height / 2 }, { x: x - OWN_LINE_GAP - width, y: y - height / 2 }];
      return corners.map((corner) => ({ box: { ...corner, width, height }, onSegment: -1, at: start + offset }));
    };
    return { length, along, first: along / 2 + OWN_LINE_GAP + 6, on, beside };
  });
  // Beside a segment too short for the usual distance from its start, the label stands along its middle
  const near = segments.flatMap(({ length, along, first, on, beside }) => [...(length >= labelRun(along) ? [on(first)] : []), ...beside(Math.min(length / 2, first))]);
  const further = segments.flatMap(({ length, first, on, beside }) => {
    const spots: Candidate[] = [];
    for (let offset = first + LABEL_SLIDE_STEP; offset <= length - first; offset += LABEL_SLIDE_STEP) spots.push(on(offset), ...beside(offset));
    return spots;
  });
  return [...near, ...further];
}

/** A stretch of a route on a track that lies at an x, or at a y. */
interface SharedStretch extends Stretch {
  readonly down: boolean;
  readonly at: number;
}

/**
 * The stretches of a route that other lines run on too (a merge or a bundle).
 * Only the part of a segment that others run on for more than a point counts:
 * before a merge joins or after the last branch has left, the line is the
 * arrow's own. Stretches that touch are one.
 */
function sharedStretches(route: readonly Point[], own: number, tracks: Tracks): SharedStretch[] {
  const shared: SharedStretch[] = [];
  for (let i = 1; i < route.length; i++) {
    const [p, q] = [route[i - 1], route[i]];
    const down = p.x === q.x;
    if (!down && p.y !== q.y) continue;
    const [line, at, along] = down ? ([tracks.down, p.x, "y"] as const) : ([tracks.across, p.y, "x"] as const);
    const { pieces } = line[firstWhere(line.length, (k) => line[k].at >= at)];
    const [from, to] = [Math.min(p[along], q[along]), Math.max(p[along], q[along])];
    let last: { down: boolean; at: number; lo: number; hi: number } | null = null;
    // The pieces come in the order in which they begin, and so do the parts of them on this segment
    for (const { p: a, q: b, route: other } of pieces) {
      if (other === own) continue;
      const [lo, end] = [Math.max(from, Math.min(a[along], b[along])), Math.min(to, Math.max(a[along], b[along]))];
      if (!(end - lo > 1)) continue;
      const hi = lo + (end - lo);
      if (last !== null && lo <= last.hi) last.hi = Math.max(last.hi, hi);
      else shared.push((last = { down, at, lo, hi }));
    }
  }
  return shared;
}

/** Whether a stretch runs through a rectangle, as {@link segmentHitsRect} has it for a segment. */
function stretchHitsRect({ down, at, lo, hi }: SharedStretch, r: Rect): boolean {
  const [across, along, thick, long] = down ? [r.x, r.y, r.width, r.height] : [r.y, r.x, r.height, r.width];
  return at < across + thick && at + HAIR > across && lo < along + long && hi > along;
}

/**
 * The candidates in the order in which they are tried. Spots on or beside the
 * arrow's own stretches come first, since a label on a shared one is
 * ambiguous; among them the one nearest to the source, a spot beside the line
 * counting as one further along (DD-048: a label beside a line can read as
 * another line's; DD-062: one far from its decision reads as nobody's).
 */
function inOrder(candidates: readonly Candidate[], shared: readonly SharedStretch[]): Candidate[] {
  const besideShared = ({ box }: Candidate): boolean => {
    const grown = grownBy(box, OWN_LINE_GAP + 1);
    return shared.some((stretch) => stretchHitsRect(stretch, grown));
  };
  const cost = (c: Candidate): number => (shared.length > 0 && besideShared(c) ? 1e9 : 0) + (c.at + (c.onSegment >= 0 ? 0 : LABEL_BESIDE_COST));
  return candidates
    .map((candidate) => ({ candidate, cost: cost(candidate) }))
    .sort((a, b) => a.cost - b.cost)
    .map(({ candidate }) => candidate);
}

/** A place away from the line. */
interface Spot {
  readonly box: Rect;
  /** Distance to the line */
  readonly away: number;
}

/** The places around the one that a label would have had, off its own line, the nearest to the line first. */
function spotsAround(wanted: Rect, route: readonly Point[]): Spot[] {
  const spots: (Spot & { readonly moved: number })[] = [];
  for (let dx = -LABEL_SEARCH_RADIUS; dx <= LABEL_SEARCH_RADIUS; dx += LABEL_SLIDE_STEP) {
    for (let dy = -LABEL_SEARCH_RADIUS; dy <= LABEL_SEARCH_RADIUS; dy += LABEL_SLIDE_STEP) {
      const box = { ...wanted, x: wanted.x + dx, y: wanted.y + dy };
      const away = distanceToRoute(box, route);
      if (away >= OWN_LINE_GAP) spots.push({ box, away, moved: Math.abs(dx) + Math.abs(dy) });
    }
  }
  return spots.sort((a, b) => a.away - b.away || a.moved - b.moved);
}

/** The middle of the longest segment of a route, below the lane names: where a label goes that has no place at all. */
function onLongestSegment(route: readonly Point[], { width, height }: Size, m: LabelMetrics): Rect | null {
  let longest = -1;
  let box: Rect | null = null;
  for (let i = 1; i < route.length; i++) {
    const [p, q] = [route[i - 1], route[i]];
    const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
    if (length <= longest) continue;
    longest = length;
    box = { x: (p.x + q.x) / 2 - width / 2, y: Math.max(m.headerHeight + LABEL_NODE_MARGIN, (p.y + q.y) / 2 - height / 2), width, height };
  }
  return box;
}

/** Whether a label may stand in a place, whatever lines run there: below the lane names (DD-063), over no step, and apart from other labels. */
function standsFree(box: Rect, nodes: Pick<Occupied<RouteBox>, "some">, labels: Pick<Occupied<Rect>, "some">, m: LabelMetrics): boolean {
  if (box.y < m.headerHeight + LABEL_NODE_MARGIN) return false;
  const grown = grownBy(box, LABEL_GAP / 2);
  return !nodes.some(box, (n) => hitsNode(box, n)) && !labels.some(grown, (r) => rectsOverlap(grown, grownBy(r, LABEL_GAP / 2)));
}

/** What the labels are placed among. */
interface Ground {
  readonly nodes: Occupied<RouteBox>;
  /** The labels that have their place, each with its part of the gap between two */
  readonly labels: Occupied<Rect>;
  readonly tracks: Tracks;
}

/** The steps, the lines, and the labels that have their place, each found by where it is. */
function groundOf(nodes: readonly RouteBox[], routes: readonly (readonly Point[])[], placed: readonly (Rect | null)[], m: LabelMetrics): Ground {
  const cell = CELL_IN_LABELS * m.labelHeight;
  const ground: Ground = { nodes: occupied(cell), labels: occupied(cell), tracks: tracksOf(routes) };
  // A pixel more than the wider margin: whether a label comes too close is for hitsNode to say
  for (const n of nodes) ground.nodes.add(grownBy({ x: n.x - n.width / 2, y: n.y - n.height / 2, width: n.width, height: n.height }, LABEL_DIAMOND_MARGIN + 1), n);
  for (const box of placed) if (box) standsNow(box, ground);
  return ground;
}

/** Enters a label that has its place. */
function standsNow(box: Rect, { labels }: Ground): void {
  labels.add(grownBy(box, LABEL_GAP / 2), box);
}

/**
 * Places edge labels on their routes, one after the other.
 *
 * Candidate positions lie on every segment and beside it, every few px
 * along the route (`candidatesAlong`). They are tried nearest to the source
 * first, where a reader looks for a branch's label (DD-062), a spot beside
 * the line counting as one further along; spots on the arrow's own stretches
 * come before spots where it runs with others (`inOrder`). A position must
 * not overlap any node or already placed label, and must not cover another
 * edge (a label "on" its own segment hides only that segment). If nothing
 * qualifies, a free spot close by is taken, else the position covering the
 * fewest other edges, else a free spot further away (DD-063); as a last
 * resort the label goes to the middle of the longest segment.
 *
 * The time goes into the tests of the candidates, of which there are as many
 * as the routes are long, and of the spots around a line where none will do:
 * each asks what is near it, not all steps, labels, and lines.
 *
 * @param edges - The arrows with their texts
 * @param routes - Routed polylines in the same order
 * @param nodes - The boxes of the steps
 * @param m - The sizes of labels
 * @returns Label box per edge (null for unlabeled edges), and a penalty for
 *   labels that had to cover other lines or nodes
 */
export function placeLabels(edges: readonly LabeledArrow[], routes: readonly (readonly Point[])[], nodes: readonly RouteBox[], m: LabelMetrics): Labels {
  let penalty = 0;
  const ground = groundOf(nodes, routes, [], m);
  const boxes = edges.map((edge, index) => {
    if (!edge.label) return null;
    const { box, penalty: cost } = placeLabel({ size: labelSize(edge.label, m), route: routes[index], own: index }, ground, m);
    penalty += cost;
    if (box) standsNow(box, ground);
    return box;
  });
  return { boxes, penalty };
}

/** A label that wants a place: its size, its line, and the number of that line. */
interface Wanted {
  readonly size: Size;
  readonly route: readonly Point[];
  readonly own: number;
}

/** How many segments of the lines but a label's own come nearer to a place than a margin; the count stops once it is more than `enough`. */
function othersIn(box: Rect, margin: number, { route }: Wanted, { tracks }: Ground, enough: number): number {
  const grown = grownBy(box, margin);
  const own = segmentsIn(grown, route);
  return segmentsOfAll(grown, tracks, own + enough) - own;
}

/** Whether a place on or beside a line is free of steps, of other labels, and of the rest of the line. */
function fits(c: Candidate, { route }: Wanted, { nodes, labels }: Ground, m: LabelMetrics): boolean {
  return !hitsRoute(c.box, route, c.onSegment) && standsFree(c.box, nodes, labels, m);
}

/**
 * Whether a place fits and keeps a margin from all other lines. These are
 * asked about first: where many run together, most places fail by them.
 */
function isPlain(c: Candidate, margin: number, label: Wanted, ground: Ground, m: LabelMetrics): boolean {
  return othersIn(c.box, margin, label, ground, 0) === 0 && fits(c, label, ground, m);
}

/** The places for a label on and beside its line, in the order of trying. */
function placesFor({ size, route, own }: Wanted, { tracks }: Ground): Candidate[] {
  return inOrder(candidatesAlong(route, size), sharedStretches(route, own, tracks));
}

/** The first of some places that is plain, or null; preferably one where, beside its line, no other line comes as close as its own. */
function plainPlace(places: readonly Candidate[], label: Wanted, ground: Ground, m: LabelMetrics): Rect | null {
  const plain =
    places.find((c) => isPlain(c, c.onSegment < 0 ? LABEL_RIVAL : LABEL_LINE_MARGIN, label, ground, m)) ??
    places.find((c) => isPlain(c, LABEL_LINE_MARGIN, label, ground, m));
  return plain?.box ?? null;
}

/** Finds the place of one label among the steps, the lines, and the labels that have theirs (see {@link placeLabels}). */
function placeLabel(label: Wanted, ground: Ground, m: LabelMetrics): { readonly box: Rect | null; readonly penalty: number } {
  const { size, route, own } = label;
  const candidates = placesFor(label, ground);
  const plain = plainPlace(candidates, label, ground, m);
  if (plain) return { box: plain, penalty: 0 };
  const isFree = (box: Rect): boolean => standsFree(box, ground.nodes, ground.labels, m);

  // A label lying across another arrow reads as that arrow's: rather a
  // free spot close by that is plainly its own (DD-063)
  const spots = candidates.length > 0 ? spotsAround(candidates[0].box, route) : [];
  const near = spots.find((s) => s.away <= LABEL_NEAR && isFree(s.box) && !othersWithin(s.box, s.away + OWN_LINE_GAP, own, ground.tracks));
  if (near) return { box: near.box, penalty: LABEL_ON_LINE_PENALTY };

  // Cover as few other edges as possible
  let fewest = Infinity;
  let covering: Rect | null = null;
  for (const c of candidates) {
    const count = othersIn(c.box, LABEL_LINE_MARGIN, label, ground, fewest);
    if (count >= fewest || !fits(c, label, ground, m)) continue;
    fewest = count;
    covering = c.box;
  }
  if (covering) return { box: covering, penalty: LABEL_ON_LINE_PENALTY };

  // No spot on or beside the line (DD-063): the nearest free one around it,
  // clear of other lines when there is such a one, since a label a little away
  // from its line still reads, and one over a step hides the step's name
  const free = spots.find((s) => isFree(s.box) && othersIn(s.box, LABEL_LINE_MARGIN, label, ground, 0) === 0) ?? spots.find((s) => isFree(s.box));
  return { box: free?.box ?? onLongestSegment(route, size, m), penalty: LABEL_ON_LINE_PENALTY + LABEL_ON_NODE_PENALTY };
}

/** How much farther from its step a label may come that stood far from it already */
const LABEL_FARTHER = 24;

/**
 * The labels after a stretch of some lines moved across the flow (DD-136).
 * A label that stands as well as before stays; one on or beside the stretch
 * moves with it, a little along it if need be; one that then has no place is placed again, the others
 * where they are. Each stands as near to its own line as before, not far
 * from its step where it was near, and over no step, no other label, and no
 * line that it did not lie over.
 *
 * @param edges - The arrows with their texts
 * @param move - The lines and the labels before, and the lines after
 * @param nodes - The boxes of the steps
 * @param m - The sizes of labels
 * @returns The labels' boxes, or null when one of them has no place
 */
export function labelsAfterSlide(
  edges: readonly LabeledArrow[],
  move: Slid,
  nodes: readonly RouteBox[],
  m: LabelMetrics
): readonly (Rect | null)[] | null {
  const { was, lines, members, from, to, lo, hi } = move;
  // Only labels beside the way of the stretch can have lost their place
  const strip = grownBy({ x: Math.min(from, to), y: lo, width: Math.abs(to - from), height: hi - lo }, LABEL_RIVAL);
  const near = was.boxes.flatMap((box, k) => (box && rectsOverlap(box, strip) ? [k] : []));
  if (near.length === 0) return was.boxes;
  const boxes = [...was.boxes];
  const others = (box: Rect, k: number, routes: readonly (readonly Point[])[], margin: number): number =>
    routes.reduce((sum, route, i) => (i === k ? sum : sum + segmentsIn(grownBy(box, margin), route)), 0);
  /** How far places are from the step that the arrow of label `k` leaves */
  const fromStepOf = (k: number): ((box: Rect) => number) => {
    const n = nodes.find((node) => node.id === edges[k].from)!;
    return (box) => {
      const dx = Math.abs(box.x + box.width / 2 - n.x) - (box.width + n.width) / 2;
      const dy = Math.abs(box.y + box.height / 2 - n.y) - (box.height + n.height) / 2;
      return Math.hypot(Math.max(0, dx), Math.max(0, dy));
    };
  };
  const fromStep = (box: Rect, k: number): number => fromStepOf(k)(box);
  /** Whether label `k` in this place is as near to its line and as clear of the others as it was */
  const reads = (box: Rect, k: number): boolean => {
    const before = was.boxes[k]!;
    return (
      // Beside its line instead of on it only for a line that changes sides, and nearer to its step, where labels are looked for (DD-062)
      distanceToRoute(box, lines[k]) <= Math.max(distanceToRoute(before, was.lines[k]), move.over && fromStep(box, k) < fromStep(before, k) ? OWN_LINE_GAP : 0) + 0.01 &&
      segmentsIn(box, lines[k]) <= Math.max(1, segmentsIn(before, was.lines[k])) &&
      others(box, k, lines, LABEL_LINE_MARGIN) <= others(before, k, was.lines, LABEL_LINE_MARGIN)
    );
  };
  /** The same for a label that is not placed again, which would choose a spot beside its line with care */
  const holds = (box: Rect, k: number): boolean =>
    reads(box, k) &&
    segmentsIn(box, lines[k]) <= segmentsIn(was.boxes[k]!, was.lines[k]) &&
    (segmentsIn(box, lines[k]) > 0 || others(box, k, lines, LABEL_RIVAL) <= others(was.boxes[k]!, k, was.lines, LABEL_RIVAL));
  /** Which places leave label `k` near its step, or little farther from it than it was */
  const noFartherOf = (k: number): ((box: Rect) => boolean) => {
    const distance = fromStepOf(k);
    const before = distance(was.boxes[k]!);
    const most = before > FAR ? before + LABEL_FARTHER : FAR;
    return (box) => distance(box) <= most;
  };
  const clear = (box: Rect, k: number): boolean =>
    standsFree(box, { some: (_, test) => nodes.some(test) }, { some: (_, test) => boxes.some((r, i) => i !== k && r !== null && test(r)) }, m);
  const alongSteps = Array.from({ length: 2 * (LABEL_SEARCH_RADIUS / LABEL_SLIDE_STEP) + 1 }, (_, i) => (i % 2 === 0 ? -1 : 1) * Math.ceil(i / 2) * LABEL_SLIDE_STEP);
  const open: number[] = [];
  for (const k of near) {
    const box = was.boxes[k]!;
    // On or beside the stretch: else the line would run through the label's edge
    const along = members.includes(k) && segmentHitsRect({ x: from, y: lo }, { x: from, y: hi }, grownBy(box, OWN_LINE_GAP + 1));
    if (!along && holds(box, k)) continue;
    // With the stretch, and where something is in the way there a little along it
    const [least, most] = [lo + OWN_LINE_GAP - box.y, hi - OWN_LINE_GAP - box.y - box.height];
    const shifts = along ? alongSteps.filter((by) => by === 0 || (by >= least && by <= most)) : [];
    const noFarther = noFartherOf(k);
    const moved = shifts.map((by) => ({ ...box, x: box.x + to - from, y: box.y + by })).find((b) => holds(b, k) && noFarther(b) && clear(b, k));
    if (moved) boxes[k] = moved;
    else open.push(k);
  }
  if (open.length === 0) return boxes;
  for (const k of open) boxes[k] = null;
  const ground = groundOf(nodes, lines, boxes, m);
  for (const k of open) {
    const label: Wanted = { size: labelSize(edges[k].label!, m), route: lines[k], own: k };
    const noFarther = noFartherOf(k);
    // Few places are near the step: where none of them will do, the others need no look
    const mayDo = (c: Candidate): boolean => noFarther(c.box) && isPlain(c, LABEL_LINE_MARGIN, label, ground, m);
    if (!candidatesAlong(label.route, label.size).some(mayDo)) return null;
    const box = plainPlace(placesFor(label, ground), label, ground, m);
    if (box === null || !noFarther(box) || !reads(box, k)) return null;
    boxes[k] = box;
    standsNow(box, ground);
  }
  return boxes;
}
