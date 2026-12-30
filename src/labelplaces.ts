/**
 * The places on and beside its line that a label could take, in the order
 * in which they are tried (DD-048, DD-062), made as far along the line as
 * they are asked for (DD-165). labels.ts asks for them and holds each
 * against the steps, the lines and the other labels.
 */

import type { Point, Rect } from "./types.js";
import { OWN_LINE_GAP, labelRoom, labelRun } from "./labelsizes.js";

/** Distance between further label positions tried along a segment */
export const LABEL_SLIDE_STEP = 8;
/**
 * What a spot beside the line costs against a spot on it, in px along the
 * route (DD-062): a label beside its line near the step it belongs to reads
 * better than one on the line this much further away
 */
const LABEL_BESIDE_COST = 48;

/** What the thickness of a line counts as where it is held against a rectangle, and the length of a segment of none */
export const HAIR = 0.001;

/** A place this near to a stretch that other lines run on too stands by that stretch */
export const SHARED_NEAR = OWN_LINE_GAP + 1;
/** What a place by such a stretch costs: more than any way along a route */
export const SHARED_COST = 1e9;

/** How far along the route the first places are made */
const FIRST_REACH = 200;
/** How many times as far they are made each time that more are asked for */
const REACH_GROWTH = 4;
/** A shared stretch that reaches this far into the room of a place is told to do so without making the place */
const SURELY = 0.01;

/** The width and the height of a label. */
export type Size = Pick<Rect, "width" | "height">;

/**
 * The sizes of a label on a stretch of its line across the flow and on one
 * down it. They differ for a long label, which has two lines where its line
 * runs as its text does (DD-156).
 */
export interface Sizes {
  readonly across: Size;
  readonly down: Size;
  /** The label has two lines on a stretch across the flow */
  readonly twoAcross: boolean;
  /** The label has two lines on a stretch down the flow */
  readonly twoDown: boolean;
}

/** A place a label could go. */
export interface Candidate {
  readonly box: Rect;
  /** The segment the label sits on, or -1 when it sits beside its line */
  readonly onSegment: number;
  /** Distance along the route from its start to the label, in px */
  readonly at: number;
}

/** A stretch of a route on a track that lies at an x, or at a y. */
export interface SharedStretch {
  readonly down: boolean;
  readonly at: number;
  /** Where it begins and ends along the track */
  readonly lo: number;
  readonly hi: number;
}

/** A place that a label could take, with what it costs: the places are tried in the order of their costs. */
export interface Priced {
  readonly candidate: Candidate;
  readonly cost: number;
}

/** The places of a label in the order of trying, made as far as they are asked for. */
export interface Places {
  /** The place with this number in the order, or undefined after the last one */
  readonly get: (i: number) => Priced | undefined;
  /** All of them, in the order */
  readonly all: () => readonly Priced[];
}

/**
 * A rectangle grown by a margin on every side.
 *
 * @param r - The rectangle
 * @param margin - How far it grows on each side
 * @returns The grown rectangle
 */
export function grownBy(r: Rect, margin: number): Rect {
  return { x: r.x - margin, y: r.y - margin, width: r.width + 2 * margin, height: r.height + 2 * margin };
}

/** A segment of a route, with how a label stands on it and beside it. */
interface Segment {
  /** How far along the route it begins */
  readonly from: number;
  readonly length: number;
  /** Whether it runs across the flow; the x or y at which it lies; and where it begins along itself, and which way it runs */
  readonly horizontal: boolean;
  readonly line: number;
  readonly start: number;
  readonly sign: number;
  /** How much of it the label takes */
  readonly along: number;
  /** Whether it is long enough to carry the label */
  readonly carries: boolean;
  /** How far from its start the first place on it lies */
  readonly first: number;
  /** The place on it this far from its start, and the two beside it there */
  readonly on: (offset: number) => Candidate;
  readonly beside: (offset: number) => Candidate[];
}

/** The segments of a route for a label of some sizes. */
function segmentsOf(route: readonly Point[], sizes: Sizes): Segment[] {
  let before = 0;
  return route.slice(1).map((q, i) => {
    const p = route[i];
    const horizontal = p.y === q.y;
    const { width, height } = horizontal ? sizes.across : sizes.down;
    // A label of two lines goes on a stretch only where that leaves the line in sight, as on a gap that
    // placement made; beside a shorter stretch it stands as a label of one line does (DD-156)
    const twoLines = horizontal ? sizes.twoAcross : sizes.twoDown;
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
    const [line, begin] = horizontal ? [p.y, p.x] : [p.x, p.y];
    const carries = length >= (twoLines ? labelRoom(along) : labelRun(along));
    return { from: start, length, horizontal, line, start: begin, sign, along, carries, first: along / 2 + OWN_LINE_GAP + 6, on, beside };
  });
}

/**
 * Whether a test holds for one of the places on and beside a route. They are
 * made one at a time, in the order of {@link candidatesAlong}, and no more
 * of them than the answer needs.
 *
 * @param route - The line of the label's arrow
 * @param sizes - The sizes of the label
 * @param test - What is asked of each place
 * @returns True as soon as the test holds for one
 */
export function someAlong(route: readonly Point[], sizes: Sizes, test: (c: Candidate) => boolean): boolean {
  const segments = segmentsOf(route, sizes);
  // Beside a segment too short for the usual distance from its start, the label stands along its middle
  const near = ({ length, carries, first, on, beside }: Segment): boolean => (carries && test(on(first))) || beside(Math.min(length / 2, first)).some(test);
  const further = ({ length, carries, first, on, beside }: Segment): boolean => {
    for (let offset = first + LABEL_SLIDE_STEP; offset <= length - first; offset += LABEL_SLIDE_STEP) {
      if ((carries && test(on(offset))) || beside(offset).some(test)) return true;
    }
    return false;
  };
  return segments.some(near) || segments.some(further);
}

/**
 * The places on and beside a route that a label could take: near the start of
 * each segment first, then further along each, so that a label can slide past
 * lines that cross near the start.
 *
 * @param route - The line of the label's arrow
 * @param sizes - The sizes of the label
 * @returns All the places
 */
export function candidatesAlong(route: readonly Point[], sizes: Sizes): Candidate[] {
  const all: Candidate[] = [];
  someAlong(route, sizes, (c) => {
    all.push(c);
    return false;
  });
  return all;
}

/** Whether a stretch runs through a rectangle, as a segment does that is a hair thick. */
function stretchHitsRect({ down, at, lo, hi }: SharedStretch, r: Rect): boolean {
  const [across, along, thick, long] = down ? [r.x, r.y, r.width, r.height] : [r.y, r.x, r.height, r.width];
  return at < across + thick && at + HAIR > across && lo < along + long && hi > along;
}

/** Whether a place stands by a stretch that other lines run on too. */
function isByShared({ box }: Candidate, shared: readonly SharedStretch[]): boolean {
  if (shared.length === 0) return false;
  const grown = grownBy(box, SHARED_NEAR);
  return shared.some((stretch) => stretchHitsRect(stretch, grown));
}

/**
 * The candidates in the order in which they are tried, each with its cost.
 * Spots on or beside the arrow's own stretches come first, since a label on
 * a shared one is ambiguous; among them the one nearest to the source, a spot
 * beside the line counting as one further along (DD-048: a label beside a
 * line can read as another line's; DD-062: one far from its decision reads
 * as nobody's). Candidates that cost the same keep their order.
 *
 * @param candidates - The places, as {@link candidatesAlong} gives them
 * @param shared - The stretches of the route that other lines run on too
 * @returns The places with their costs, the cheapest first
 */
export function inOrder(candidates: readonly Candidate[], shared: readonly SharedStretch[]): Priced[] {
  /** How far along its route a candidate is: it costs no less */
  const along = (c: Candidate): number => c.at + (c.onSegment >= 0 ? 0 : LABEL_BESIDE_COST);
  const cost = (c: Candidate): number => (isByShared(c, shared) ? SHARED_COST : 0) + along(c);
  return candidates.map((candidate) => ({ candidate, cost: cost(candidate) })).sort((a, b) => a.cost - b.cost);
}

/** The places of one row of a segment have this many numbers in a row: the place on the line, and the two beside it */
const PLACES_IN_ROW = 3;

/** A place with a number that grows as the list of {@link candidatesAlong} goes: places that cost the same are tried in the order of that list. */
interface Listed extends Priced {
  readonly listed: number;
}

/** The order of {@link inOrder} for two places: the cheaper first, and of two that cost the same the one that the list has first. */
function byCostAsListed(a: Listed, b: Listed): number {
  return a.cost - b.cost || a.listed - b.listed;
}

/** How many rows of places a segment has after its first one, counted as {@link someAlong} goes along it. */
function furtherRows({ first, length }: Segment): number {
  let rows = 0;
  for (let offset = first + LABEL_SLIDE_STEP; offset <= length - first; offset += LABEL_SLIDE_STEP) rows++;
  return rows;
}

/** The places on one segment, or those beside it, made from its start on. */
interface Cursor {
  /**
   * Adds the next places, as long as they cost less than `below`, but those
   * by a shared stretch; false once the segment has no more
   */
  readonly take: (below: number, out: Listed[]) => boolean;
}

/**
 * The places on a segment, or those beside it, from its start on: each
 * further one lies further along the route, so costs more than the one before.
 *
 * @param segment - The segment
 * @param numberOf - The number of each of its rows among the rows of the whole list
 * @param onLine - The places on it; else the pairs beside it
 * @param shared - The stretches of the route that other lines run on too
 */
function cursorOf(segment: Segment, numberOf: (row: number) => number, onLine: boolean, shared: readonly SharedStretch[]): Cursor {
  const { from, length, first, horizontal, line, start, sign, along } = segment;
  // A shared stretch on the line of this segment passes through the room around every place on and
  // beside it that it reaches along the line: such places are left out without being made. Whether
  // it reaches one is asked here with a margin, so that the test of the place itself decides the close ones
  const here = shared.filter((stretch) => stretch.down !== horizontal && stretch.at === line);
  const surelyByShared = (offset: number): boolean => {
    const low = start + sign * offset - along / 2 - SHARED_NEAR;
    const high = low + along + 2 * SHARED_NEAR;
    return here.some(({ lo, hi }) => lo + SURELY < high && hi - SURELY > low);
  };
  const make = onLine ? (offset: number): Candidate[] => [segment.on(offset)] : segment.beside;
  // In a row the place on the line comes first, then the two beside it
  const [extra, slot] = onLine ? [0, 0] : [LABEL_BESIDE_COST, 1];
  // The same offsets, added up in the same way, as in someAlong
  let offset = onLine ? first : Math.min(length / 2, first);
  let row = 0;
  return {
    take(below, out) {
      for (; row === 0 || offset <= length - first; row++) {
        const cost = from + offset + extra;
        if (cost >= below) return true;
        if (!surelyByShared(offset)) {
          const made = make(offset);
          for (let side = 0; side < made.length; side++) {
            if (!isByShared(made[side], shared)) out.push({ candidate: made[side], cost, listed: numberOf(row) * PLACES_IN_ROW + slot + side });
          }
        }
        offset = row === 0 ? first + LABEL_SLIDE_STEP : offset + LABEL_SLIDE_STEP;
      }
      return false;
    },
  };
}

/**
 * The places of a label in the order of trying, made as far as they are
 * asked for (DD-165): most labels take a place near the start of their line,
 * and a line is as long as the drawing is large.
 *
 * What `get` gives is the list `inOrder(candidatesAlong(route, sizes), shared)`,
 * place by place:
 *
 * - a place that stands by no shared stretch costs its way along the route.
 *   The places are made in bands of that way, each band {@link REACH_GROWTH}
 *   times as far as the one before; a band holds every such place that costs
 *   less than its end and not less than its start, and is sorted as the list
 *   is. So the bands, one after the other, are the start of the list;
 * - a place by a shared stretch costs more than any way along a route, so
 *   all of these come after all the others. They are made only when the
 *   others are used up, and then the whole list is made as before.
 *
 * Nothing is kept beyond the object that is returned, which is for one label
 * on one route among the lines as they are: a caller makes a new one for
 * another route or other shared stretches.
 *
 * @param route - The line of the label's arrow
 * @param sizes - The sizes of the label
 * @param shared - The stretches of the route that other lines run on too
 * @returns The places, by their number in the order of trying
 */
export function placesAlong(route: readonly Point[], sizes: Sizes, shared: readonly SharedStretch[]): Places {
  /** The start of the list: the places that cost less than `reach`, but those by shared stretches */
  const known: Priced[] = [];
  let reach = 0;
  /** What makes the next places; those of a segment that has no more are dropped */
  let cursors: Cursor[] | null = null;
  /** The whole list, once it was made */
  let full: readonly Priced[] | null = null;
  const all = (): readonly Priced[] => (full ??= inOrder(candidatesAlong(route, sizes), shared));
  const cursorsOf = (): Cursor[] => {
    const segments = segmentsOf(route, sizes);
    // The list has the first row of every segment, and then the further rows, segment by segment
    let rows = segments.length;
    return segments.flatMap((segment, s) => {
      const furtherFrom = rows;
      rows += furtherRows(segment);
      const numberOf = (row: number): number => (row === 0 ? s : furtherFrom + row - 1);
      return [...(segment.carries ? [cursorOf(segment, numberOf, true, shared)] : []), cursorOf(segment, numberOf, false, shared)];
    });
  };
  const get = (i: number): Priced | undefined => {
    while (full === null && i >= known.length) {
      cursors ??= cursorsOf();
      if (cursors.length === 0) {
        // `known` is every place but those by shared stretches, which follow it in the whole list
        if (shared.length === 0) return undefined;
        return all()[i];
      }
      reach = reach === 0 ? FIRST_REACH : reach * REACH_GROWTH;
      const band: Listed[] = [];
      cursors = cursors.filter((cursor) => cursor.take(reach, band));
      for (const { candidate, cost } of band.sort(byCostAsListed)) known.push({ candidate, cost });
    }
    return (full ?? known)[i];
  };
  return { get, all };
}
