/**
 * The full evaluation of a drawing (DD-137, DD-147): how hard its arrows are
 * to follow, as data. It reads nothing but the boxes, lines and labels as
 * they are drawn, so it measures a finished diagram and a drawing written by
 * hand alike. It moves nothing and chooses nothing.
 *
 * It stands beside the tool, for the tests: the tool chooses its drawings by
 * the plain sums alone (src/evaluation.ts). An order of choice that reads
 * another measure gets this evaluation handed in, as `evaluate` of the parts
 * (`Parts` in src/integrating.ts).
 */

import { plainSums } from "../dist/evaluation.js";
import { HEAD_LENGTH } from "../dist/labelsizes.js";
import { TRACK_PITCH } from "../dist/spacing.js";

/** An end this near to the middle of a side, as a share of the side's length, stands in the middle: the eye sees no difference */
const MIDDLE_SHARE = 0.05;
/** An end in the first or last third of a side stands nearer to that corner than to the middle part */
const CORNER_SHARE = 1 / 3;
/** Two arrowheads on one side of a step stand right beside each other up to this distance in px: the tool's own ends stand 16 or 32 apart */
const BESIDE = 40;
/** Two places less than this apart, in px, are the same spot: half a pixel is not seen */
const SAME_SPOT = 0.5;
/** Two lines cross where each goes on for more than this, in px, on both sides of the point: else one only touches the other */
const PASSES = 1;
/** Two arrows lie on each other from this length in px: less is where one crosses or touches the other */
const SHARED_LENGTH = 1;
/** A line runs along a gap from this length in px, two pitches of the tool's own tracks: a shorter piece is a step aside */
const ALONG_LENGTH = 2 * TRACK_PITCH;
/**
 * A text hides its line where less than this many px of the whole line are bare, two arrowheads: with less there is a word
 * between two steps and no arrow to see. A thick line's head is 3 px longer than HEAD_LENGTH, which is not counted
 */
const LEAST_BARE = 2 * HEAD_LENGTH;
/** The sums in the order in which they decide: first the faults, then the three criteria of a good arrow. */
export const ORDER = ["overlaps", "labelsOnStep", "labelsOnLine", "textsHideLine", "corners", "endsOffMiddle", "headsBeside"];

/**
 * What the evaluation reads of a drawing. A finished diagram is one; so is
 * a file with a few boxes and lines written by hand, which can leave out
 * everything optional.
 *
 * @typedef {object} Drawing
 * @property nodes - The boxes; `x` and `y` are the middle of a box. `type` tells a bar,
 *   whose ends have no middle to aim at, and a diamond, beside whose tips a
 *   label may stand; `lanes` tells a step across lanes
 * @property edges - The arrows, from `from` over `waypoints` to `to`; every piece runs
 *   straight across or straight down. `line`, `heads` and `loop` tell which
 *   arrows are of one kind and may be joined, `heads` also where an
 *   arrowhead is; an arrow with `connector` has no line to measure
 * @property lanes - The lanes in order, for the gaps between them; `y` and `height` count where `orientation` is horizontal
 */

/**
 * The measures of a drawing: where it is hard to read, as data.
 *
 * @typedef {object} Evaluation
 * @property {ArrowMeasure[]} arrows - One entry for each arrow that is drawn as a line, in the order of the drawing: which arrow is at fault, and how
 * @property {StepFault[]} steps - Faults at steps
 * @property {GapMeasure[]} areas - The gap about each boundary of two lanes: where the lines have too little room
 * @property whole - The sums, by which two drawings of one diagram are compared (`Whole` in src/forms.ts)
 */

/**
 * The measures of one arrow.
 *
 * @typedef {object} ArrowMeasure
 * @property {number} arrow - Its place in the drawing's list of arrows, counted from 0: two arrows can join the same steps
 * @property {string} from - Id of the step it leaves, so that the entry can be read without the drawing
 * @property {string} to - Id of the step it enters
 * @property {number} corners - How often its line turns
 * @property {EndWords} leaves - Where it leaves its first step
 * @property {EndWords} enters - Where it enters its last step
 * @property {number} length - Length of its line in px, rounded
 * @property {number} crossings - How often it crosses other arrows, each of them counted for itself
 * @property {number[]} [onTopOf] - The arrows it lies on without being joined to them, by their place in the drawing; absent when there is none
 * @property {number} [textBare] - How many px of its whole line are bare, neither under its text nor under an arrowhead, rounded; absent when no text stands on its line
 */

/**
 * Where an end of an arrow stands at its step.
 *
 * @typedef {object} EndWords
 * @property {"top" | "right" | "bottom" | "left"} side - The side of the box around the step, as it stands in the drawing
 * @property {"in the middle" | "near the middle" | "nearer its top" | "nearer its bottom" | "nearer its left" | "nearer its right"} part - The part of that side, in words: the numbers behind them are the evaluation's matter
 * @property {"bar" | "across lanes"} [forced] - What leaves the end no choice of its place: such an end is not held against the drawing
 */

/**
 * Two arrowheads right beside each other on one side of a step.
 *
 * @typedef {object} StepFault
 * @property {string} step - Id of the step
 * @property {"top" | "right" | "bottom" | "left"} side
 * @property {"arrowheads beside each other"} fault
 * @property {[number, number]} arrows - The two arrows, by their place in the drawing
 * @property {number} apart - Distance between the two arrowheads in px, rounded
 */

/**
 * The gap about the boundary of two neighbouring lanes, between the steps on its two sides.
 *
 * @typedef {object} GapMeasure
 * @property {[string, string]} between - Aliases of the two lanes
 * @property {number} lines - How many lines run along the gap; arrows on one line count once
 * @property {number} fit - How many lines have room there
 * @property {"no" | "full" | "over"} crowded - "full" when no further line has room, "over" when more run there than have room
 */

/**
 * What the helpers below work with: a straight piece of a line, `at` its
 * place (x of an upright piece, y of a level one), from `lo` to `hi`; a line,
 * which is an arrow with its place in the drawing (`index`), its `points` and
 * its `pieces`; and a track, a straight stretch with the places of all `lines`
 * that run along exactly it (joined arrows share most of theirs; one that runs
 * along it twice is there twice). The tracks are kept by direction, each list
 * in the order of where they stand, so that the few near a place are found
 * without a look at all.
 */

/** The points at which an arrow begins, turns, and ends: without those on a straight stretch */
function turningPoints({ from, waypoints, to }) {
  const all = [from, ...waypoints, to];
  return all.filter((p, k) => {
    if (k === 0 || k === all.length - 1) return true;
    const [before, after] = [all[k - 1], all[k + 1]];
    return !((before.x === p.x && p.x === after.x) || (before.y === p.y && p.y === after.y));
  });
}

/** The straight pieces between the points of a line */
function piecesOf(points) {
  return points.slice(1).map((q, k) => {
    const p = points[k];
    const upright = p.x === q.x;
    const [a, b] = upright ? [p.y, q.y] : [p.x, q.x];
    return { upright, at: upright ? p.x : p.y, lo: Math.min(a, b), hi: Math.max(a, b) };
  });
}

/** The side by which a line that goes from `p` to `next` leaves a box */
function sideTowards(p, next) {
  const [dx, dy] = [next.x - p.x, next.y - p.y];
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? "right" : "left";
  if (dy !== 0) return dy > 0 ? "bottom" : "top";
  return "right";
}

/** Where an end stands at its step; `next` is the next point of the line, away from the step */
function endAt(box, p, next) {
  const side = sideTowards(p, next);
  const upright = side === "left" || side === "right";
  const share = upright ? (p.y - (box.y - box.height / 2)) / box.height : (p.x - (box.x - box.width / 2)) / box.width;
  const part = share < CORNER_SHARE ? (upright ? "nearer its top" : "nearer its left")
    : share > 1 - CORNER_SHARE ? (upright ? "nearer its bottom" : "nearer its right")
      : Math.abs(share - 0.5) <= MIDDLE_SHARE ? "in the middle"
        : "near the middle";
  // A bar is a line and has no middle to aim at; a step across lanes is met over the lane of the other step
  const forced = box.type === "parallel" ? "bar" : box.lanes ? "across lanes" : undefined;
  return { words: { side, part, ...(forced && { forced }) }, along: upright ? p.y : p.x };
}

/**
 * Which two lines may be joined into one: arrows of one kind, into one step
 * or out of one step. Asked for a million pairs in a large diagram, so the
 * words are numbered once and only numbers are compared.
 */
function joining(lines) {
  const numbered = (wordOf) => {
    const numbers = new Map();
    return Int32Array.from(lines, ({ arrow }) => {
      const word = wordOf(arrow);
      const number = numbers.get(word) ?? numbers.size;
      numbers.set(word, number);
      return number;
    });
  };
  const kind = numbered((arrow) => `${arrow.line ?? "solid"} ${arrow.heads ?? "end"} ${arrow.loop ? "back" : "on"}`);
  const [source, target] = [numbered((arrow) => arrow.source), numbered((arrow) => arrow.target)];
  return (i, j) => kind[i] === kind[j] && (target[i] === target[j] || source[i] === source[j]);
}

function tracksOf(lines) {
  const sorted = (upright) => {
    const pieces = lines.flatMap((line, k) => line.pieces.filter((p) => p.upright === upright).map((piece) => ({ piece, k })));
    pieces.sort(({ piece: a }, { piece: b }) => a.at - b.at || a.lo - b.lo || a.hi - b.hi);
    const tracks = [];
    for (const { piece, k } of pieces) {
      const last = tracks[tracks.length - 1];
      if (last && last.at === piece.at && last.lo === piece.lo && last.hi === piece.hi) last.lines.push(k);
      else tracks.push({ ...piece, lines: [k] });
    }
    return tracks;
  };
  return { upright: sorted(true), level: sorted(false) };
}

/** The place in the list of the first track that stands beyond a place in the drawing */
function firstBeyond(tracks, place) {
  let [lo, hi] = [0, tracks.length];
  while (lo < hi) {
    const middle = (lo + hi) >> 1;
    if (tracks[middle].at > place) hi = middle;
    else lo = middle + 1;
  }
  return lo;
}

/** Pairs of lines that have a stretch in common, however short, and may not be joined: in rising order, each pair once */
function pairsOnOneTrack({ upright, level }, lines) {
  const count = lines.length;
  const mayJoin = joining(lines);
  const pairs = new Set();
  for (const tracks of [upright, level]) {
    tracks.forEach((a, i) => {
      for (let k = i; k < tracks.length && tracks[k].at - a.at < SAME_SPOT; k++) {
        const b = tracks[k];
        if (Math.min(a.hi, b.hi) <= Math.max(a.lo, b.lo)) continue;
        a.lines.forEach((one, n) => {
          // The lines of one track among themselves: each pair once
          for (let m = k === i ? n + 1 : 0; m < b.lines.length; m++) {
            const two = b.lines[m];
            if (one !== two && !mayJoin(one, two)) pairs.add(Math.min(one, two) * count + Math.max(one, two));
          }
        });
      }
    });
  }
  return [...pairs].sort((a, b) => a - b).map((pair) => [Math.floor(pair / count), pair % count]);
}

/** How long two lines run on one track */
function sharedLength(one, two) {
  let shared = 0;
  for (const a of one.pieces) {
    for (const b of two.pieces) {
      if (a.upright === b.upright && Math.abs(a.at - b.at) < SAME_SPOT) shared += Math.max(0, Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo));
    }
  }
  return shared;
}

/** Where the lines meet: crossings and arrows on top of each other, per line and in all */
function meetings(lines, tracks) {
  const crossings = lines.map(() => 0);
  const onTopOf = lines.map(() => []);
  const { upright, level } = tracks;
  let [points, overlaps] = [0, 0];
  // The upright tracks come by their x: the points on one x are complete when the next begins
  let onThisX = new Set();
  upright.forEach((a, i) => {
    if (i > 0 && a.at !== upright[i - 1].at) {
      points += onThisX.size;
      onThisX = new Set();
    }
    for (let k = firstBeyond(level, a.lo + PASSES); k < level.length && level[k].at < a.hi - PASSES; k++) {
      const b = level[k];
      if (a.at <= b.lo + PASSES || a.at >= b.hi - PASSES) continue;
      for (const one of a.lines) {
        for (const two of b.lines) {
          if (one === two) continue;
          crossings[one]++;
          crossings[two]++;
          onThisX.add(b.at);
        }
      }
    }
  });
  points += onThisX.size;
  for (const [i, j] of pairsOnOneTrack(tracks, lines)) {
    const [one, two] = [lines[i], lines[j]];
    if (sharedLength(one, two) <= SHARED_LENGTH) continue;
    overlaps++;
    onTopOf[i].push(two.index);
    onTopOf[j].push(one.index);
  }
  return { crossings, onTopOf, points, overlaps };
}

/** Pairs of arrowheads right beside each other; arrows joined into one line end on one spot and are no pair */
function headsBeside(lines, ends) {
  const sides = new Map();
  const head = (step, { words: { side }, along }, arrow) => {
    const key = `${side} ${step}`;
    const entry = sides.get(key) ?? { step, side, heads: [] };
    entry.heads.push({ along, arrow });
    sides.set(key, entry);
  };
  lines.forEach(({ arrow, index }, k) => {
    if (arrow.heads !== "none") head(arrow.target, ends[k].enters, index);
    if (arrow.heads === "both") head(arrow.source, ends[k].leaves, index);
  });
  return [...sides.values()].flatMap(({ step, side, heads }) => {
    heads.sort((a, b) => a.along - b.along);
    return heads.slice(1).flatMap((second, k) => {
      const first = heads[k];
      const apart = second.along - first.along;
      if (apart <= SAME_SPOT || apart > BESIDE) return [];
      return [{ step, side, fault: "arrowheads beside each other", arrows: [first.arrow, second.arrow], apart: Math.round(apart) }];
    });
  });
}

/** How far a stretch is from a place, zero when it holds the place */
function distance(lo, hi, place) {
  return Math.max(lo - place, place - hi, 0);
}

/** Labels that lie on a step, and labels that lie on another arrow's line */
function labelFaults(boxes, lines, { upright, level }) {
  let [labelsOnStep, labelsOnLine] = [0, 0];
  lines.forEach((line, own) => {
    const label = line.arrow.labelBox;
    if (!label) return;
    const [left, right, top, bottom] = [label.x, label.x + label.width, label.y, label.y + label.height];
    const onStep = ({ x, y, width, height, type }) => {
      const [w, h] = [width / 2, height / 2];
      if (left >= x + w - SAME_SPOT || right <= x - w + SAME_SPOT || top >= y + h - SAME_SPOT || bottom <= y - h + SAME_SPOT) return false;
      // The corners of the box around a diamond are free: a label may stand there
      return type !== "decision" || distance(left, right, x) / w + distance(top, bottom, y) / h < 1;
    };
    /** Whether another line runs through an area, given across the tracks and along them */
    const isCrossed = (tracks, from, to, lo, hi) => {
      for (let k = firstBeyond(tracks, from); k < tracks.length && tracks[k].at < to; k++) {
        const t = tracks[k];
        if (t.lo < hi && t.hi > lo && t.lines.some((other) => other !== own)) return true;
      }
      return false;
    };
    if (boxes.some(onStep)) labelsOnStep++;
    if (isCrossed(upright, left, right, top, bottom) || isCrossed(level, top, bottom, left, right)) labelsOnLine++;
  });
  return { labelsOnStep, labelsOnLine };
}

/**
 * How many px of an arrow's whole line are bare, neither under its text nor
 * under an arrowhead; undefined where no text stands on the line. The whole
 * line counts and not the stretch under the text alone: a line that turns a
 * corner and goes on in plain sight is seen.
 */
function bareLine({ arrow: { labelBox: text, heads }, points, pieces }) {
  if (!text) return undefined;
  let [bare, underText] = [0, 0];
  pieces.forEach((piece, k) => {
    const { upright, at, lo, hi } = piece;
    const [near, far, from, to] = upright ? [text.x, text.x + text.width, text.y, text.y + text.height] : [text.y, text.y + text.height, text.x, text.x + text.width];
    // From where to where the piece lies under the text: nowhere when it passes beside it
    const start = at > near && at < far ? Math.min(hi, Math.max(lo, from)) : lo;
    const end = at > near && at < far ? Math.max(start, Math.min(hi, to)) : lo;
    underText += end - start;
    // The heads take their part off the ends of the line; under the text or not, no px counts twice
    const [p, q] = [points[k], points[k + 1]];
    const rising = upright ? q.y > p.y : q.x > p.x;
    const atFirst = k === 0 && heads === "both" ? HEAD_LENGTH : 0;
    const atLast = k === pieces.length - 1 && heads !== "none" ? HEAD_LENGTH : 0;
    const [first, last] = [lo + (rising ? atFirst : atLast), hi - (rising ? atLast : atFirst)];
    bare += Math.max(0, last - first) - Math.max(0, Math.min(last, end) - Math.max(first, start));
  });
  return underText > 0 ? bare : undefined;
}

/** The gap about each boundary of two lanes: from the last step before it to the first one after it */
function gapsOf({ nodes, lanes = [], orientation }, lines) {
  const level = orientation === "horizontal";
  const strips = lanes.map((lane) => (level ? { alias: lane.alias, lo: lane.y ?? 0, size: lane.height ?? 0 } : { alias: lane.alias, lo: lane.x, size: lane.width }));
  // The boxes of one lane only, across the lanes: bars and steps across lanes stand over the boundaries
  const boxes = nodes
    .filter((n) => n.type !== "parallel" && !n.lanes)
    .map((n) => (level ? { at: n.y, half: n.height / 2 } : { at: n.x, half: n.width / 2 }));
  const pieces = lines.flatMap((line) => line.pieces.filter((p) => p.upright !== level && p.hi - p.lo >= ALONG_LENGTH));
  return strips.slice(1).map((after, k) => {
    const before = strips[k];
    const inside = (strip) => boxes.filter((b) => b.at >= strip.lo && b.at < strip.lo + strip.size);
    // A lane without steps gives half of its width
    const lo = inside(before).reduce((most, b) => Math.max(most, b.at + b.half), -Infinity);
    const hi = inside(after).reduce((least, b) => Math.min(least, b.at - b.half), Infinity);
    const from = lo === -Infinity ? before.lo + before.size / 2 : lo;
    const to = hi === Infinity ? after.lo + after.size / 2 : hi;
    const running = new Set(pieces.filter((p) => p.at > from && p.at < to).map((p) => Math.round(p.at))).size;
    const fit = Math.max(0, Math.floor((to - from - 2 * TRACK_PITCH) / TRACK_PITCH) + 1);
    return { between: [before.alias, after.alias], lines: running, fit, crowded: running > fit ? "over" : running === fit && fit > 0 ? "full" : "no" };
  });
}

/** The sum of a number over a list */
function sum(list, of) {
  return list.reduce((total, item) => total + of(item), 0);
}

/**
 * Measures a drawing (DD-137): each arrow, the faults at steps, the gaps
 * between lanes, and the sums of the whole.
 *
 * @param drawing - A finished diagram, or boxes and lines written by hand
 * @param said - What the makers of the drawing reported of their own work,
 *   which the drawing does not show; passed on among the sums
 * @returns The measures, as plain data
 * @throws RangeError when an arrow names a step that the drawing does not have
 */
export function evaluate(drawing, said = {}) {
  const boxes = new Map(drawing.nodes.map((n) => [n.id, n]));
  const boxOf = (id) => {
    const box = boxes.get(id);
    if (!box) throw new RangeError(`An arrow names a step that the drawing does not have: ${JSON.stringify(id)}`);
    return box;
  };
  const lines = drawing.edges.flatMap((arrow, index) => {
    if (arrow.connector) return [];
    const points = turningPoints(arrow);
    return [{ arrow, index, points, pieces: piecesOf(points) }];
  });
  const ends = lines.map(({ arrow, points }) => ({
    leaves: endAt(boxOf(arrow.source), points[0], points[1]),
    enters: endAt(boxOf(arrow.target), points[points.length - 1], points[points.length - 2]),
  }));
  const tracks = tracksOf(lines);
  const { crossings, onTopOf, points, overlaps } = meetings(lines, tracks);
  const bare = lines.map(bareLine);
  const arrows = lines.map((line, k) => ({
    arrow: line.index,
    from: line.arrow.source,
    to: line.arrow.target,
    corners: line.points.length - 2,
    leaves: ends[k].leaves.words,
    enters: ends[k].enters.words,
    length: Math.round(sum(line.pieces, (p) => p.hi - p.lo)),
    crossings: crossings[k],
    ...(onTopOf[k].length > 0 && { onTopOf: onTopOf[k] }),
    ...(bare[k] !== undefined && { textBare: Math.round(bare[k]) }),
  }));
  const steps = headsBeside(lines, ends);
  const areas = gapsOf(drawing, lines);
  const offMiddle = ({ part, forced }) => (part !== "in the middle" && !forced ? 1 : 0);
  const whole = {
    arrows: arrows.length,
    overlaps,
    ...labelFaults(drawing.nodes, lines, tracks),
    textsHideLine: bare.filter((px) => px !== undefined && px < LEAST_BARE).length,
    corners: sum(arrows, (a) => a.corners),
    endsOffMiddle: sum(arrows, (a) => offMiddle(a.leaves) + offMiddle(a.enters)),
    headsBeside: steps.length,
    crossings: points,
    crowdedGaps: areas.filter((a) => a.crowded === "over").length,
    length: sum(arrows, (a) => a.length),
    ...plainSums(drawing, said),
  };
  return { arrows, steps, areas, whole };
}
