/**
 * Lines for a request written by hand that names none (DD-145, DD-147), for
 * the tests alone: through the gaps between the boxes, and around all of
 * them. Whoever knows the picture names better ones (asking does, for a
 * swimlane); these need nothing but the boxes.
 */

import { TRACK_MARGIN, TRACK_PITCH } from "../dist/spacing.js";
import { BOX_CLEARANCE } from "../dist/routegrid.js";

/** The room taken beside a box that no other box faces there: enough for its first choice and one on either side */
const OPEN_ROOM = 2 * (TRACK_MARGIN + TRACK_PITCH);
/** At most this many lines on either side of the middle of a gap */
const BESIDE = 2;

/**
 * Finds places for lines among some boxes. Beside each side of each box is
 * a gap: up to the nearest box that faces it there, or OPEN_ROOM where none
 * does, but not off the ground. A line runs through the middle of each gap,
 * and further ones on either side of it where they keep the distance from
 * the boxes. Of lines closer than the pitch one is kept: the better choice,
 * then the one between two boxes, then the one in the narrower gap, which
 * has no other place.
 *
 * @param boxes - The boxes
 * @returns The lines down the flow and across it, each kind in order
 */
export function findLines(boxes) {
  return {
    down: linesIn(gapsOf(boxes.map((b) => ({ lo: b.x - b.width / 2, hi: b.x + b.width / 2, start: b.y - b.height / 2, end: b.y + b.height / 2 })))),
    across: linesIn(gapsOf(boxes.map((b) => ({ lo: b.y - b.height / 2, hi: b.y + b.height / 2, start: b.x - b.width / 2, end: b.x + b.width / 2 })))),
  };
}

/**
 * The gaps on both sides of each box. A box as one kind of line sees it: its
 * two edges beside the line (`lo`, `hi`), and where it begins and ends along
 * it (`start`, `end`). A gap is a free stretch beside a box, from one edge to
 * the next; it is `open` where no box faces it on its far side.
 */
function gapsOf(sides) {
  return sides.flatMap((a) => {
    let before = a.lo - OPEN_ROOM;
    let after = a.hi + OPEN_ROOM;
    let faced = false;
    let facing = false;
    for (const b of sides) {
      if (b === a || b.end <= a.start || b.start >= a.end) continue;
      if (b.lo < a.lo) [before, faced] = [faced ? Math.max(before, b.hi) : b.hi, true];
      if (b.hi > a.hi) [after, facing] = [facing ? Math.min(after, b.lo) : b.lo, true];
    }
    return [{ from: Math.max(0, before), to: a.lo, open: !faced }, { from: a.hi, to: after, open: !facing }];
  });
}

/** The lines through some gaps. */
function linesIn(gaps) {
  const found = gaps
    .filter(({ from, to }) => to - from > 2 * BOX_CLEARANCE)
    .flatMap(({ from, to, open }) => {
      const middle = (from + to) / 2;
      const lines = [{ at: middle, choice: 0, room: to - from, open }];
      for (let k = 1; k <= BESIDE && middle - k * TRACK_PITCH >= from + TRACK_MARGIN; k++) {
        for (const at of [middle - k * TRACK_PITCH, middle + k * TRACK_PITCH]) lines.push({ at, choice: k, room: to - from, open });
      }
      return lines;
    })
    .sort((a, b) => a.choice - b.choice || Number(a.open) - Number(b.open) || a.room - b.room || a.at - b.at);
  const kept = [];
  for (const { at, choice } of found) {
    if (kept.every((line) => Math.abs(line.at - at) >= TRACK_PITCH)) kept.push({ at, choice });
  }
  return kept.sort((a, b) => a.at - b.at);
}
