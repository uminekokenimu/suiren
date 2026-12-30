/**
 * Placement of edge labels on their routes (DD-015, DD-048).
 * Works on the lines that the routing gave, in flow space; labelling.ts
 * calls it, before the lines are evened and for each line that moves.
 */

import type { Point, Rect } from "./types.js";
import type { Drawn, Labels, RouteBox } from "./forms.js";
import type { Slid } from "./routeslide.js";
import { OWN_LINE_GAP, labelRoom, labelSize } from "./labelsizes.js";
import { HAIR, LABEL_SLIDE_STEP, SHARED_COST, SHARED_NEAR, grownBy, placesAlong, someAlong } from "./labelplaces.js";
import type { Candidate, Places, Priced, SharedStretch, Sizes } from "./labelplaces.js";
import type { LabelMeasures } from "./labelsizes.js";

/** Minimum gap between a label box and lines of other edges */
const LABEL_LINE_MARGIN = 3;
/** Another line this near to a label beside its own line may as well be the one it belongs to */
const LABEL_RIVAL = OWN_LINE_GAP + 2;
/** Minimum gap between two edge labels, so they read as separate tags */
const LABEL_GAP = 8;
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

/**
 * The ways to write a label (DD-156). A long label has three: as placement
 * made room for it, with two lines where its line runs as its text does; with
 * one line on every stretch; and with two lines on every stretch. A label
 * that has one line either way has the first alone.
 */
interface Forms {
  readonly made: Sizes;
  readonly oneLine: Sizes;
  readonly twoLines: Sizes;
  readonly long: boolean;
}

/** The ways to write a label, by its sizes. */
function formsOf(label: string, m: LabelMetrics): Forms {
  const [across, down] = [labelSize(label, m, false), labelSize(label, m, true)];
  const long = across.width !== down.width || across.height !== down.height;
  // The text runs down the flow with horizontal lanes: there the two lines stand on the stretches down it
  const [one, two] = m.transposed ? [across, down] : [down, across];
  return {
    made: { across, down, twoAcross: long && !m.transposed, twoDown: long && m.transposed },
    oneLine: { across: one, down: one, twoAcross: false, twoDown: false },
    twoLines: { across: two, down: two, twoAcross: long, twoDown: long },
    long,
  };
}

/**
 * Whether a line is the room that placement made for the two lines of a long
 * label (DD-156): one straight stretch between two steps that runs as the
 * text does, long enough for the two lines with their bare line, and too
 * short for the text on one line.
 */
function isRoomForTwoLines(route: readonly Point[], { made, oneLine, twoLines }: Forms): boolean {
  if (route.length !== 2) return false;
  const [p, q] = route;
  const horizontal = p.y === q.y;
  if (!(horizontal ? made.twoAcross : made.twoDown)) return false;
  const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
  const along = ({ across, down }: Sizes): number => (horizontal ? across.width : down.height);
  return length >= labelRoom(along(twoLines)) && length < labelRoom(along(oneLine));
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
function onLongestSegment(route: readonly Point[], sizes: Sizes, m: LabelMetrics): Rect | null {
  let longest = -1;
  let box: Rect | null = null;
  for (let i = 1; i < route.length; i++) {
    const [p, q] = [route[i - 1], route[i]];
    const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
    if (length <= longest) continue;
    longest = length;
    const { width, height } = p.y === q.y ? sizes.across : sizes.down;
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
  readonly nodes: Pick<Occupied<RouteBox>, "some">;
  /** The labels that have their place, each with its part of the gap between two */
  readonly labels: Occupied<Rect>;
  readonly tracks: Tracks;
}

/** The steps, the lines, and the labels that have their place, each found by where it is. */
function groundOf(nodes: readonly RouteBox[], routes: readonly (readonly Point[])[], placed: readonly (Rect | null)[], m: LabelMetrics): Ground {
  const cell = CELL_IN_LABELS * m.labelHeight;
  const steps = occupied<RouteBox>(cell);
  // A pixel more than the wider margin: whether a label comes too close is for hitsNode to say
  for (const n of nodes) steps.add(grownBy({ x: n.x - n.width / 2, y: n.y - n.height / 2, width: n.width, height: n.height }, LABEL_DIAMOND_MARGIN + 1), n);
  const ground: Ground = { nodes: steps, labels: occupied(cell), tracks: tracksOf(routes) };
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
 * along the route (`candidatesAlong` in labelplaces.ts). They are tried nearest to the source
 * first, where a reader looks for a branch's label (DD-062), a spot beside
 * the line counting as one further along; spots on the arrow's own stretches
 * come before spots where it runs with others (`inOrder` there). A position must
 * not overlap any node or already placed label, and must not cover another
 * edge (a label "on" its own segment hides only that segment). If nothing
 * qualifies, a free spot close by is taken, else the position covering the
 * fewest other edges, else a free spot further away (DD-063); as a last
 * resort the label goes to the middle of the longest segment.
 *
 * The time goes into the tests of the candidates, of which there are as many
 * as the routes are long, and of the spots around a line where none will do:
 * each asks what is near it, not all steps, labels, and lines. And the
 * candidates are made only as far along the route as they are asked for
 * (`placesAlong`, DD-165): most labels take one near the start.
 *
 * A long label is written as placement made room for it, or, where that way
 * has no clear place, with one line, or on a straight line between two steps
 * with two lines on that line whichever way it runs (DD-156). On the room made
 * for its two lines it reports no penalty: the drawing has paid for its room.
 *
 * @param edges - The arrows with their texts
 * @param routes - Routed polylines in the same order
 * @param nodes - The boxes of the steps
 * @param m - The sizes of labels
 * @param onOneLine - Every long label has one line, but on the room made for its two: what the labels would report without their second line
 * @returns Label box per edge (null for unlabeled edges), and a penalty for
 *   labels that had to cover other lines or nodes
 */
export function placeLabels(edges: readonly LabeledArrow[], routes: readonly (readonly Point[])[], nodes: readonly RouteBox[], m: LabelMetrics, onOneLine = false): Labels {
  let penalty = 0;
  const ground = groundOf(nodes, routes, [], m);
  const boxes = edges.map((edge, index) => {
    if (!edge.label) return null;
    const { box, penalty: cost } = placeLabel(wantedFor(edge.label, routes[index], index, m, onOneLine), ground, m);
    penalty += cost;
    if (box) standsNow(box, ground);
    return box;
  });
  return { boxes, penalty };
}

/**
 * Whether a label is long: it has two lines where its line runs as its text does (DD-156).
 *
 * @param label - Label text
 * @param m - The sizes of labels
 * @returns True for a label with two ways to be written
 */
export function isLongLabel(label: string, m: LabelMetrics): boolean {
  return formsOf(label, m).long;
}

/** A label with the ways it may be written on its line, in the order of trying (see {@link placeLabels}). */
function wantedFor(label: string, route: readonly Point[], own: number, m: LabelMetrics, onOneLine: boolean): Wanted {
  const forms = formsOf(label, m);
  if (!forms.long) return { sizes: forms.made, others: [], route, own, hasItsRoom: false };
  if (isRoomForTwoLines(route, forms)) return { sizes: forms.made, others: [], route, own, hasItsRoom: true };
  if (onOneLine) return { sizes: forms.oneLine, others: [], route, own, hasItsRoom: false };
  // Two lines across their text take more of a line than one: only on the straight line between two steps, whose room placement measured
  return { sizes: forms.made, others: route.length === 2 ? [forms.oneLine, forms.twoLines] : [forms.oneLine], route, own, hasItsRoom: false };
}

/** A label that wants a place: its sizes, its line, and the number of that line. */
interface Wanted {
  readonly sizes: Sizes;
  /** Other ways to write it (DD-156): the places of all the ways are tried in one order, and at one place this way comes before them */
  readonly others: readonly Sizes[];
  /** It stands on the room that placement made for its two lines: no round with more room is tried for its sake */
  readonly hasItsRoom: boolean;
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
function placesFor({ sizes, route, own }: Wanted, { tracks }: Ground): Places {
  return placesAlong(route, sizes, sharedStretches(route, own, tracks));
}

/**
 * Whether the margin of the first look beside a line reaches past the room in
 * which a stretch counts as shared: then a place by a shared stretch has
 * another line within that margin, and is known not to be plain there
 */
const RIVAL_REACHES_SHARED = LABEL_RIVAL > SHARED_NEAR;

/**
 * The first of some places, which are in the order of trying, that is plain
 * and costs less than `below`.
 *
 * Two kinds of places are passed over, because the answer for them is known
 * to be no (DD-165): in the first look a place beside the line by a shared
 * stretch, where another line runs nearer than this look lets one come; and
 * in the second look every place on the line, which the first look asked
 * about with the same margin.
 *
 * @param strictly - The first look: beside its line, no other line may come as close to the label as its own.
 *   Without it the second look, which is taken only after the first has found no place among all the places
 *   of the same way (no `below`), with the same steps, lines and labels
 */
function firstPlain(places: Places, strictly: boolean, label: Wanted, ground: Ground, m: LabelMetrics, below = Infinity): Priced | null {
  for (let i = 0, place = places.get(0); place !== undefined && place.cost < below; place = places.get(++i)) {
    const c = place.candidate;
    const beside = c.onSegment < 0;
    if (strictly ? beside && RIVAL_REACHES_SHARED && place.cost >= SHARED_COST : !beside) continue;
    if (isPlain(c, strictly && beside ? LABEL_RIVAL : LABEL_LINE_MARGIN, label, ground, m)) return place;
  }
  return null;
}

/** The first of some places that is plain, or null; preferably one where, beside its line, no other line comes as close as its own. */
function plainPlace(places: Places, label: Wanted, ground: Ground, m: LabelMetrics): Rect | null {
  return (firstPlain(places, true, label, ground, m) ?? firstPlain(places, false, label, ground, m))?.candidate.box ?? null;
}

/**
 * The plain place of a label that can be written in several ways (DD-156).
 * The places of all the ways are tried in one order, the place nearest to the
 * source first, and at one place the way that comes first: so a label keeps
 * one line near its source where two lines have no clear place there, rather
 * than move along its line or beside the lanes (DD-062).
 *
 * @param places - The places of the first way, which is `label` itself, in the order of trying
 * @param shared - The stretches of its route that other lines run on too
 */
function plainPlaceOfWays(label: Wanted, places: Places, shared: readonly SharedStretch[], ground: Ground, m: LabelMetrics): Rect | null {
  const ways: readonly Wanted[] = [label, ...label.others.map((sizes) => ({ ...label, sizes }))];
  // The places of each way, made as far as its first look went and made further by its second
  const all: (Places | undefined)[] = [places];
  for (const strictly of [true, false]) {
    let best: Priced | null = null;
    for (const [k, written] of ways.entries()) {
      // Of a later way only a place before the one that is found counts: at the same place the earlier way stands
      const below: number = best?.cost ?? Infinity;
      const its = (all[k] ??= placesAlong(written.route, written.sizes, shared));
      best = firstPlain(its, strictly, written, ground, m, below) ?? best;
    }
    if (best) return best.candidate.box;
  }
  return null;
}

/** Finds the place of one label among the steps, the lines, and the labels that have theirs (see {@link placeLabels}). */
function placeLabel(label: Wanted, ground: Ground, m: LabelMetrics): { readonly box: Rect | null; readonly penalty: number } {
  const shared = sharedStretches(label.route, label.own, ground.tracks);
  const places = placesAlong(label.route, label.sizes, shared);
  const plain = label.others.length > 0 ? plainPlaceOfWays(label, places, shared, ground, m) : plainPlace(places, label, ground, m);
  if (plain) return { box: plain, penalty: 0 };
  const { box, penalty } = withoutClearPlace(label, places.all().map(({ candidate }) => candidate), ground, m);
  return { box, penalty: label.hasItsRoom ? 0 : penalty };
}

/** The place of a label that has no clear one on or beside its line, and what that costs (DD-063). */
function withoutClearPlace(label: Wanted, candidates: readonly Candidate[], ground: Ground, m: LabelMetrics): { readonly box: Rect | null; readonly penalty: number } {
  const { sizes, route, own } = label;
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
  return { box: free?.box ?? onLongestSegment(route, sizes, m), penalty: LABEL_ON_LINE_PENALTY + LABEL_ON_NODE_PENALTY };
}

/** A ground that is only read. */
interface StandingGround {
  readonly nodes: Pick<Occupied<RouteBox>, "some">;
  readonly labels: Pick<Occupied<Rect>, "some">;
  readonly tracks: Tracks;
}

/** The ground of a drawing, with the steps and the sizes that it was made for. */
interface KeptGround {
  readonly ground: StandingGround;
  readonly nodes: readonly RouteBox[];
  readonly m: LabelMetrics;
}

/**
 * The ground of a drawing whose lines are slid, kept as long as the drawing
 * is (DD-165): the slide asks about many moves of one drawing, and each move
 * changes little of it.
 *
 * A kept ground does not go stale. It is found by the drawing itself, which
 * is not written to: a move that is made gives a new drawing, which gets a
 * ground of its own, and a move that is taken back gives the drawing before,
 * whose ground still holds. It is made again for other steps or other sizes.
 * And nothing is entered in it once it is made, which its type does not
 * allow: what a move changes is held beside it ({@link labelsAfterSlide}).
 */
const groundsKept = new WeakMap<Drawn, KeptGround>();

/** The steps, the lines and the labels of a drawing before a move, each found by where it is. */
function groundBefore(was: Drawn, nodes: readonly RouteBox[], m: LabelMetrics): StandingGround {
  const kept = groundsKept.get(was);
  if (kept !== undefined && kept.nodes === nodes && kept.m === m) return kept.ground;
  const ground = groundOf(nodes, was.lines, was.boxes, m);
  groundsKept.set(was, { ground, nodes, m });
  return ground;
}

/**
 * The tracks after some routes changed, made from the tracks before, which
 * stay as they are (DD-165): only the tracks on which these routes lay or
 * lie are made again.
 *
 * Whatever reads tracks reads from the result what it reads from
 * `tracksOf(lines)`: the same tracks in the same order, each with the same
 * pieces and the same begins and ends. Pieces of one track that begin at the
 * same place may stand in another order among themselves, which no reader
 * tells apart: the pieces over a stretch are counted from the begins and the
 * ends, a piece that is near is found whichever comes first, and of the parts
 * that others share with a segment those that touch are joined.
 *
 * @param tracks - The tracks of the lines before
 * @param was - The lines before
 * @param lines - The lines after
 * @param members - The numbers of the lines that changed
 */
function tracksAfter(tracks: Tracks, was: readonly (readonly Point[])[], lines: readonly (readonly Point[])[], members: readonly number[]): Tracks {
  const [before, after] = [was, lines].map((routes) => tracksOf(members.map((k) => routes[k])));
  if (tracks.slanted.length + before.slanted.length + after.slanted.length > 0) return tracksOf(lines);
  const moved = new Set(members);
  const again = (all: readonly Track[], old: readonly Track[], now: readonly Track[], along: "x" | "y"): Track[] => {
    const nowAt = new Map(now.map((t) => [t.at, t.pieces]));
    const result = [...all];
    for (const at of new Set([...old, ...now].map((t) => t.at))) {
      const i = firstWhere(result.length, (k) => result[k].at >= at);
      const there = i < result.length && result[i].at === at;
      const stay = there ? result[i].pieces.filter((p) => !moved.has(p.route)) : [];
      const pieces = [...stay, ...(nowAt.get(at) ?? []).map((p) => ({ ...p, route: members[p.route] }))];
      const extents = pieces.map((piece) => ({ piece, ...extent(piece, along) })).sort((a, b) => a.lo - b.lo);
      const track = { at, pieces: extents.map((e) => e.piece), begins: extents.map((e) => e.lo), ends: extents.map((e) => e.hi).sort((a, b) => a - b) };
      result.splice(i, there ? 1 : 0, ...(pieces.length > 0 ? [track] : []));
    }
    return result;
  };
  return { down: again(tracks.down, before.down, after.down, "y"), across: again(tracks.across, before.across, after.across, "x"), slanted: [] };
}

/** How much farther from its step a label may come that stood far from it already */
const LABEL_FARTHER = 24;

/**
 * How far around a place the questions about it reach, and a pixel more: for
 * another label its gap, for a line the widest margin (a line is a hair thick)
 */
const ASKED_AROUND = Math.max(LABEL_GAP, LABEL_RIVAL, LABEL_LINE_MARGIN) + 1;

/**
 * The labels after a stretch of some lines moved across the flow (DD-136).
 * A label that stands as well as before stays; one on or beside the stretch
 * moves with it, a little along it if need be; one that then has no place is placed again, the others
 * where they are. Each stands as near to its own line as before, not far
 * from its step where it was near, and over no step, no other label, and no
 * line that it did not lie over.
 *
 * The steps, lines and labels before the move are found in a ground that is
 * kept for the drawing ({@link groundsKept}); what the move changes is held
 * beside it: the tracks of the lines that moved ({@link tracksAfter}), the
 * labels that left their places, and those that have a new one (DD-165).
 *
 * @param edges - The arrows with their texts
 * @param move - The lines and the labels before, and the lines after. Where it has a `seen`, all that the answer is read
 *   from is entered there: every place that is asked about, and every arrow whose line is read as a whole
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
  const { was, lines, members, from, to, lo, hi, seen } = move;
  // Only labels beside the way of the stretch can have lost their place
  const strip = grownBy({ x: Math.min(from, to), y: lo, width: Math.abs(to - from), height: hi - lo }, LABEL_RIVAL);
  seen?.places.push(strip);
  const near = was.boxes.flatMap((box, k) => (box && rectsOverlap(box, strip) ? [k] : []));
  if (near.length === 0) return was.boxes;
  const boxes = [...was.boxes];
  // The lines of the arrows that move and of the labels by their way are read as wholes
  for (const k of [...members, ...near]) seen?.arrows.add(k);
  /** Enters a place that is asked about, with all the room that the questions reach */
  const asked = (box: Rect): void => void seen?.places.push(grownBy(box, ASKED_AROUND));
  const kept = groundBefore(was, nodes, m);
  let after: Tracks | undefined;
  /** The tracks of the lines after the move, made when they are first asked for */
  const tracksNow = (): Tracks => (after ??= tracksAfter(kept.tracks, was.lines, lines, members));
  const others = (box: Rect, k: number, routes: readonly (readonly Point[])[], margin: number): number => {
    const grown = grownBy(box, margin);
    return segmentsOfAll(grown, routes === was.lines ? kept.tracks : tracksNow(), Infinity) - segmentsIn(grown, routes[k]);
  };
  /** The labels that no longer stand where they stood, and those that have a new place: few, so these are all asked */
  const gone = new Set<Rect>();
  const come: Rect[] = [];
  /** The labels as they stand now: those of the kept ground but the ones that left, and the ones that came */
  const labelsNow: Pick<Occupied<Rect>, "some"> = { some: (area, test) => come.some(test) || kept.labels.some(area, (r) => !gone.has(r) && test(r)) };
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
    standsFree(box, kept.nodes, { some: (area, test) => labelsNow.some(area, (r) => r !== was.boxes[k] && test(r)) }, m);
  const alongSteps = Array.from({ length: 2 * (LABEL_SEARCH_RADIUS / LABEL_SLIDE_STEP) + 1 }, (_, i) => (i % 2 === 0 ? -1 : 1) * Math.ceil(i / 2) * LABEL_SLIDE_STEP);
  const open: number[] = [];
  for (const k of near) {
    const box = was.boxes[k]!;
    // On or beside the stretch: else the line would run through the label's edge
    const along = members.includes(k) && segmentHitsRect({ x: from, y: lo }, { x: from, y: hi }, grownBy(box, OWN_LINE_GAP + 1));
    asked(box);
    if (!along && holds(box, k)) continue;
    // With the stretch, and where something is in the way there a little along it
    const [least, most] = [lo + OWN_LINE_GAP - box.y, hi - OWN_LINE_GAP - box.y - box.height];
    const shifts = along ? alongSteps.filter((by) => by === 0 || (by >= least && by <= most)) : [];
    if (shifts.length > 0) asked({ ...box, x: box.x + to - from, y: box.y + Math.min(...shifts), height: box.height + Math.max(...shifts) - Math.min(...shifts) });
    const noFarther = noFartherOf(k);
    const moved = shifts.map((by) => ({ ...box, x: box.x + to - from, y: box.y + by })).find((b) => holds(b, k) && noFarther(b) && clear(b, k));
    if (moved) {
      boxes[k] = moved;
      gone.add(box);
      come.push(moved);
    } else open.push(k);
  }
  if (open.length === 0) return boxes;
  for (const k of open) {
    gone.add(was.boxes[k]!);
    boxes[k] = null;
  }
  const ground: Ground = { nodes: kept.nodes, labels: { ...labelsNow, add: (_, box) => void come.push(box) }, tracks: tracksNow() };
  for (const k of open) {
    const label: Wanted = { sizes: formsOf(edges[k].label!, m).made, others: [], route: lines[k], own: k, hasItsRoom: false };
    const noFarther = noFartherOf(k);
    // Few places are near the step: where none of them will do, the others need no look
    const mayDo = (c: Candidate): boolean => {
      if (!noFarther(c.box)) return false;
      asked(c.box);
      return isPlain(c, LABEL_LINE_MARGIN, label, ground, m);
    };
    if (!someAlong(label.route, label.sizes, mayDo)) return null;
    // From here on any place along its line may be asked about, on it and on both sides of it, and what shares a stretch with it
    const [xs, ys] = [lines[k].map((p) => p.x), lines[k].map((p) => p.y)];
    const room = Math.max(label.sizes.across.width, label.sizes.across.height, label.sizes.down.width, label.sizes.down.height) + OWN_LINE_GAP;
    asked(grownBy({ x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }, room));
    const box = plainPlace(placesFor(label, ground), label, ground, m);
    if (box === null || !noFarther(box) || !reads(box, k)) return null;
    boxes[k] = box;
    standsNow(box, ground);
  }
  return boxes;
}
