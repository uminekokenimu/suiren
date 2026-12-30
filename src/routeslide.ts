/**
 * Even lines about the lanes' boundaries (DD-129), by sliding the lines of a
 * finished routing (DD-136): a stretch along the flow, with all the arrows
 * that share it, goes to a better track of the gap between two lanes where
 * nothing is in between. Nothing is routed again.
 *
 * Called by labelling.ts, once for the layout that is drawn; the labels
 * follow each move through a function that it hands over (labels.ts).
 */

import type { Point, Rect } from "./types.js";
import type { Drawn, RouteBox, RouteLine, RouteLink } from "./forms.js";
import { CLOSE_RUN_GAP, CLOSE_RUN_LENGTH } from "./spacing.js";

/** A line keeps this far from the ends of others on its track, and from arrowheads */
const NEAR = 16;
/** The least length of a piece across between a stretch and where it leads */
const STUB = 12;
/** Room between a line and a step */
const ROOM = 4;
/** Lines this near to a boundary are seen as standing about it */
const BESIDE = 80;

/** A stretch that moved across the flow. */
export interface Slid {
  readonly was: Drawn;
  /** All lines after the move */
  readonly lines: readonly (readonly Point[])[];
  /** The arrows that moved */
  readonly members: readonly number[];
  /** Where the stretch stood and stands across the flow, and where it begins and ends along it */
  readonly from: number;
  readonly to: number;
  readonly lo: number;
  readonly hi: number;
  /** Whether it went to the other side of the boundary */
  readonly over: boolean;
  /**
   * For whoever answers for the labels to enter all that the answer was read
   * from: {@link slide} then does not ask for a refusal again while that
   * stands. A refusal of which nothing is entered is asked for every time.
   */
  readonly seen?: Seen;
}

/**
 * What an answer about the labels of a move was read from, besides the move
 * itself and the steps, which do not change: while no line and no label
 * changes in one of the places, and no line of one of the arrows, the same
 * move has the same answer.
 */
export interface Seen {
  /** Each place in which lines or labels were looked for, with the room around it that the look reached */
  readonly places: Rect[];
  /** Each arrow whose line was read as a whole */
  readonly arrows: Set<number>;
}

/** What a move changed. */
interface Change {
  /** The arrows whose lines moved */
  readonly arrows: readonly number[];
  /** Where a line or a label stood or stands that is not the same before and after */
  readonly places: readonly Rect[];
}

/** Whether two rectangles overlap or touch. */
function touches(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && a.x + a.width >= b.x && a.y <= b.y + b.height && a.y + a.height >= b.y;
}

/** Straight piece `s` of line `k`: at x along the flow, at y across it */
interface Piece {
  readonly k: number;
  readonly s: number;
  readonly across: boolean;
  readonly at: number;
  readonly lo: number;
  readonly hi: number;
}

/** Pieces along the flow at one x that touch each other: a line, or a trunk with its branches */
interface Bar {
  readonly x: number;
  readonly lo: number;
  readonly hi: number;
  readonly parts: readonly Piece[];
}

/** The gap between two lanes: their boundary, the tracks beside it, and what is near them: nothing else can be in the way there */
interface Gap {
  readonly boundary: number;
  readonly tracks: readonly number[];
  /** Where it begins and ends across the flow, with the room that lines keep beside it */
  readonly first: number;
  readonly last: number;
  readonly nodes: readonly RouteBox[];
  /** The arrows with a piece there; moves within the gap leave them the same */
  readonly arrows: readonly number[];
  /** Their pieces there, as they are now */
  pieces: readonly Piece[];
}

/** The arrows of a bar, each once. */
const membersOf = (bar: Bar): number[] => [...new Set(bar.parts.map((p) => p.k))];

/** The straight pieces of some lines that come within `first` and `last` across the flow. */
function piecesOf(lines: readonly (readonly Point[])[], arrows: Iterable<number>, first: number, last: number): Piece[] {
  const pieces: Piece[] = [];
  for (const k of arrows) {
    const line = lines[k];
    for (let s = 0; s + 1 < line.length; s++) {
      const [a, b] = [line[s], line[s + 1]];
      if (Math.max(a.x, b.x) < first || Math.min(a.x, b.x) > last) continue;
      const across = a.y === b.y;
      const [u, v] = across ? [a.x, b.x] : [a.y, b.y];
      pieces.push({ k, s, across, at: across ? a.y : a.x, lo: Math.min(u, v), hi: Math.max(u, v) });
    }
  }
  return pieces;
}

/** The bars at the tracks of a gap, those nearest to the boundary first. */
function barsOf({ boundary, tracks, pieces }: Gap): Bar[] {
  const bars: { x: number; lo: number; hi: number; parts: Piece[] }[] = [];
  for (const p of pieces.filter((q) => !q.across && tracks.includes(q.at)).sort((a, b) => a.at - b.at || a.lo - b.lo)) {
    const last = bars[bars.length - 1];
    if (last && last.x === p.at && p.lo <= last.hi) {
      last.hi = Math.max(last.hi, p.hi);
      last.parts.push(p);
    } else bars.push({ x: p.at, lo: p.lo, hi: p.hi, parts: [p] });
  }
  return bars.sort((a, b) => Math.abs(a.x - boundary) - Math.abs(b.x - boundary) || a.lo - b.lo);
}

/** Whether a bar can go to `x` without passing or touching anything, and without running closer beside anything. */
function isFree(bar: Bar, x: number, lines: readonly (readonly Point[])[], { nodes, pieces }: Gap): boolean {
  const [left, right] = [Math.min(bar.x, x), Math.max(bar.x, x)];
  if (nodes.some((n) => Math.abs(n.x - (left + right) / 2) < (n.width + right - left) / 2 + ROOM && Math.abs(n.y - (bar.lo + bar.hi) / 2) < (n.height + bar.hi - bar.lo) / 2 + ROOM)) return false;
  // The pieces across that lead to the bar and away from it grow or shrink with its move
  const feet: { y: number; end: number; k: number; s: number }[] = [];
  for (const { k, s } of bar.parts) {
    const line = lines[k];
    if (s === 0 || s === line.length - 2) return false;
    for (const [corner, end, foot] of [[s, s - 1, s - 1], [s + 1, s + 2, s + 1]]) {
      const [y, to] = [line[corner].y, line[end].x];
      if (line[end].y !== y || Math.sign(to - x) !== Math.sign(to - bar.x) || Math.abs(to - x) < STUB) return false;
      feet.push({ y, end: to, k, s: foot });
    }
  }
  return pieces.every((p) => {
    if ([...bar.parts, ...feet].some((q) => q.k === p.k && q.s === p.s)) return true;
    if (!p.across) {
      if (p.at >= left && p.at <= right && p.lo <= bar.hi && p.hi >= bar.lo) return false;
      if (p.at === x && p.lo < bar.hi + NEAR && p.hi > bar.lo - NEAR) return false;
      const beside = Math.min(p.hi, bar.hi) - Math.max(p.lo, bar.lo) >= CLOSE_RUN_LENGTH;
      return !(beside && Math.abs(p.at - x) < CLOSE_RUN_GAP && Math.abs(p.at - x) < Math.abs(p.at - bar.x));
    }
    // An arrowhead right beside the bar that crosses its line
    const line = lines[p.k];
    if (p.s === line.length - 2 && p.at > bar.lo && p.at < bar.hi && Math.abs(line[p.s + 1].x - x) < NEAR) return false;
    return feet.every((f) => {
      const gap = Math.abs(p.at - f.y);
      if (gap >= CLOSE_RUN_GAP) return true;
      // On its line: a trunk that goes on past the bar, before and after
      if (gap === 0) return p.lo > right || p.hi < left || (p.lo <= left && p.hi >= right);
      const over = (at: number): number => Math.min(p.hi, Math.max(f.end, at)) - Math.max(p.lo, Math.min(f.end, at));
      return over(x) < CLOSE_RUN_LENGTH || over(bar.x) >= CLOSE_RUN_LENGTH;
    });
  });
}

/**
 * How many tracks of a gap on each side of its boundary carry a line that
 * joins the two sides somewhere along a bar, but for the bar's own arrows.
 */
function joiningBeside(lines: readonly (readonly Point[])[], { boundary, first, last, pieces }: Gap, bar: Bar, members: readonly number[]): { before: number; after: number } {
  const taken = new Set<number>();
  for (const p of pieces) {
    if (p.across || p.at < first + NEAR || p.at > last - NEAR || p.lo >= bar.hi || p.hi <= bar.lo || members.includes(p.k)) continue;
    const line = lines[p.k];
    if (line[0].x < boundary !== line[line.length - 1].x < boundary) taken.add(p.at);
  }
  const before = [...taken].filter((x) => x < boundary).length;
  return { before, after: taken.size - before };
}

/** The length of the flow over which the lines that join the two sides of a boundary, on a track of its gap or near it, are two or more in number more on one side. */
function unevenness(lines: readonly (readonly Point[])[], { boundary, arrows }: Gap): number {
  const joining = piecesOf(lines, arrows, boundary - BESIDE, boundary + BESIDE).filter(
    (p) => !p.across && lines[p.k][0].x < boundary !== lines[p.k][lines[p.k].length - 1].x < boundary
  );
  // Between any two places where one of them begins or ends, the same lines stand there
  const rows = [...new Set(joining.flatMap((p) => [p.lo, p.hi]))].sort((a, b) => a - b);
  return rows.slice(1).reduce((sum, hi, k) => {
    const there = new Set(joining.filter((p) => p.lo < hi && p.hi > rows[k]).map((p) => p.at));
    const more = [...there].reduce((n, x) => n + Math.sign(x - boundary), 0);
    return Math.abs(more) > 1 ? sum + hi - rows[k] : sum;
  }, 0);
}

/**
 * Slides the lines of a finished routing toward even spacing about the
 * lanes' boundaries (DD-129):
 *
 * - lines whose ends lie on one side of the boundary stay on that side, on
 *   the free track nearest to the boundary;
 * - lines that join the two sides go to the side with fewer lines; one
 *   line more on one side goes where more of its steps lie.
 *
 * Never farther from the boundary, and only where no step, no line and no
 * arrowhead is in the way, no line then runs close beside another, and every
 * label finds a place as good as it had: so nothing crosses that did not.
 * A line that joins the two sides makes room for a lane's own line where
 * the other side is as good for it.
 *
 * @param drawn - The lines of the arrows and their labels
 * @param edges - The arrows
 * @param nodes - The boxes of the steps
 * @param down - The tracks, those between two lanes with the boundary they stand about
 * @param carry - Gives the labels after a move, or null when one of them has no place; it may tell what a refusal was read from ({@link Slid.seen})
 * @returns The lines and the labels, moved where that is free and better
 */
export function slide(
  drawn: Drawn,
  edges: readonly Pick<RouteLink, "from" | "to">[],
  nodes: readonly RouteBox[],
  down: readonly RouteLine[],
  carry: (move: Slid) => readonly (Rect | null)[] | null
): Drawn {
  let now = drawn;
  const nodeX = new Map(nodes.map((n) => [n.id, n.x]));

  /**
   * The moves that the labels refused, each with what its refusal was read
   * from. A step of the slide asks for the moves of every bar anew, and after
   * one move nearly all of them are the same questions as before: these are
   * not asked again. The answer is the same as an asking would give, since a
   * refusal is kept only as long as all that it was read from stands:
   *
   * - a move is named by its gap, the track and the ends of its bar, and the
   *   track it goes to. Which lines the bar holds is not named: one that
   *   comes to the bar or leaves it moves on or off that track beside it, and
   *   so changes the way of the stretch, the first place every refusal holds;
   * - every move that is made forgets the refusals that hold one of its
   *   arrows or a place that it changed ({@link forget}), and so does every
   *   move that is taken back ({@link makeRoom});
   * - a refusal of which nothing was told is not kept.
   *
   * Whether the bar is free to go (`isFree`) is not kept: it is asked first,
   * every time that no refusal stands.
   */
  const refused = new Map<string, Seen>();
  /** Forgets every refusal that was read from something that a move changed, or changes back */
  const forget = ({ arrows, places }: Change): void => {
    for (const [key, seen] of refused) {
      if (arrows.some((k) => seen.arrows.has(k)) || seen.places.some((a) => places.some((b) => touches(a, b)))) refused.delete(key);
    }
  };

  /** Moves a bar to a track and gives what that changed; null, and nothing moved, where it cannot go */
  const move = (gap: Gap, bar: Bar, to: number): Change | null => {
    const key = [gap.boundary, bar.x, to, bar.lo, bar.hi].join("|");
    if (refused.has(key) || !isFree(bar, to, now.lines, gap)) return null;
    const lines = [...now.lines];
    for (const { k, s } of bar.parts) lines[k] = lines[k].map((p, c) => (c === s || c === s + 1 ? { x: to, y: p.y } : p));
    const members = membersOf(bar);
    const seen: Seen = { places: [], arrows: new Set() };
    const boxes = carry({ was: now, lines, members, from: bar.x, to, lo: bar.lo, hi: bar.hi, over: bar.x < gap.boundary !== to < gap.boundary, seen });
    if (boxes === null) {
      if (seen.places.length + seen.arrows.size > 0) refused.set(key, seen);
      return null;
    }
    // The lines change between the two tracks alone: there the bar stood and stands, and the
    // pieces across that lead to it are longer or shorter by that way
    const between: Rect = { x: Math.min(bar.x, to), y: bar.lo, width: Math.abs(to - bar.x), height: bar.hi - bar.lo };
    const labels = boxes.flatMap((box, k) => (box === now.boxes[k] ? [] : [box, now.boxes[k]].filter((b): b is Rect => b !== null)));
    const change: Change = { arrows: members, places: [between, ...labels] };
    forget(change);
    now = { lines, boxes };
    gap.pieces = piecesOf(lines, gap.arrows, gap.first, gap.last);
    return change;
  };

  /** The sides of a boundary, as signs, on which the lines of a bar begin and end */
  const sidesOf = (bar: Bar, boundary: number): ReadonlySet<number> =>
    new Set(membersOf(bar).flatMap((k) => [now.lines[k][0], now.lines[k][now.lines[k].length - 1]]).map((p) => Math.sign(p.x - boundary)));

  /** How the places of a bar are judged, as offsets from the boundary: by the side first (`rank`), and in all (`order`, less than 0 for the better first) */
  const judge = (bar: Bar, gap: Gap): { rank: (at: number) => number; order: (a: number, b: number) => number } => {
    const { boundary } = gap;
    const members = membersOf(bar);
    const sides = sidesOf(bar, boundary);
    const joins = sides.size > 1;
    const { before, after } = joins ? joiningBeside(now.lines, gap, bar, members) : { before: 0, after: 0 };
    const rank = (at: number): number => (joins ? Math.abs(before - after + (at < 0 ? 1 : -1)) : Number(!sides.has(Math.sign(at))));
    // The side on which more of its steps lie, where it joins the two
    const steps = joins ? [...new Set(members.flatMap((k) => [edges[k].from, edges[k].to]))] : [];
    const more = Math.sign(steps.reduce((sum, id) => sum + Math.sign(nodeX.get(id)! - boundary), 0));
    // One line more on one side: there where more of its steps are, else where it is
    const odd = (at: number): number => (Math.sign(at) === (more || Math.sign(bar.x - boundary)) ? 0 : 1);
    const order = (a: number, b: number): number => rank(a) - rank(b) || (more !== 0 ? odd(a) - odd(b) : 0) || Math.round(Math.abs(a) - Math.abs(b)) || odd(a) - odd(b);
    return { rank, order };
  };

  /**
   * Moves a lane's own bar to a track that one line holds which joins the
   * two sides, where that line can as well stand as near on the other side.
   */
  const makeRoom = (gap: Gap, bar: Bar, to: number): boolean => {
    const holders = barsOf(gap).filter((b) => b.x === to && b.lo < bar.hi + NEAR && b.hi > bar.lo - NEAR);
    if (holders.length !== 1 || sidesOf(holders[0], gap.boundary).size < 2) return false;
    const [holder, { boundary }, before, held] = [holders[0], gap, now, gap.pieces];
    const { rank } = judge(holder, gap);
    const offset = to - boundary;
    const other = gap.tracks.find((t) => Math.abs(t - boundary + offset) < 0.5);
    const first = other === undefined || rank(-offset) > rank(offset) ? null : move(gap, holder, other);
    if (first === null) return false;
    const second = move(gap, bar, to);
    if (second !== null && unevenness(now.lines, gap) <= unevenness(before.lines, gap)) return true;
    // Taken back: what the moves changed is changed again, so the refusals read from it since are forgotten too
    [now, gap.pieces] = [before, held];
    forget(first);
    if (second !== null) forget(second);
    return false;
  };

  /** Moves the first bar of a gap that can stand better; false when none can */
  const step = (gap: Gap): boolean => {
    const { boundary, tracks } = gap;
    for (const bar of barsOf(gap)) {
      const offset = bar.x - boundary;
      const { order } = judge(bar, gap);
      const own = sidesOf(bar, boundary).size === 1;
      const better = tracks
        .filter((t) => Math.abs(t - boundary) <= Math.abs(offset) + 0.01 && order(t - boundary, offset) < 0)
        .sort((a, b) => order(a - boundary, b - boundary));
      if (better.some((t) => move(gap, bar, t) !== null || (own && makeRoom(gap, bar, t)))) return true;
    }
    return false;
  };

  for (const boundary of new Set(down.flatMap((t) => (t.about === undefined ? [] : [t.about])))) {
    const tracks = down.filter((t) => t.about === boundary).map((t) => t.at);
    const [first, last] = [Math.min(...tracks) - NEAR, Math.max(...tracks) + NEAR];
    const pieces = piecesOf(now.lines, now.lines.keys(), first, last);
    const gap: Gap = {
      boundary,
      tracks,
      first,
      last,
      nodes: nodes.filter((n) => n.x + n.width / 2 > first && n.x - n.width / 2 < last),
      arrows: [...new Set(pieces.map((p) => p.k))],
      pieces,
    };
    // Each move is better by itself; the bound is for two that would follow each other around
    for (let n = 4 * now.lines.length; n > 0 && step(gap); n--);
  }
  return now;
}
