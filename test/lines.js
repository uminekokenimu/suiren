/**
 * Counts of how the lines of a drawing stand (DD-129, DD-136): crossings,
 * lines close beside each other, and their places about the boundaries
 * between the lanes. For the tests of the slide (slide.test.js).
 */

import { CLOSE_RUN_GAP, CLOSE_RUN_LENGTH } from "../dist/routemend.js";

/** Lines beside a lane's boundary are looked at up to this far from it */
const BESIDE = 80;

/** Pieces shorter than this do not count as lines beside a boundary */
const PIECE = 16;

/** The lines of a layout in flow space, where the flow runs down */
export function linesOf(result) {
  const turn = (p) => (result.orientation === "horizontal" ? { x: p.y, y: p.x } : p);
  return result.edges.map((e) => [e.from, ...e.waypoints, e.to].map(turn));
}

/** Where the boundaries between the lanes of a layout are, across the flow */
export const boundariesOf = (result) => result.lanes.slice(1).map((l) => (result.orientation === "horizontal" ? l.y : l.x));

/**
 * How often any two arrows cross, and how many pairs of their pieces run
 * close beside each other in any direction, over all arrows of a
 * finished routing.
 *
 * @param routes - The lines of the arrows
 * @returns The two counts
 */
export function crossingsAndCloseRuns(routes) {
  const pieces = routes.flatMap((line, k) => line.slice(1).map((b, s) => {
    const a = line[s];
    const across = a.y === b.y;
    return { k, across, at: across ? a.y : a.x, lo: across ? Math.min(a.x, b.x) : Math.min(a.y, b.y), hi: across ? Math.max(a.x, b.x) : Math.max(a.y, b.y) };
  }));
  // Along the flow first, then across, each in order: only neighbours in position can run close
  const ways = [pieces.filter((p) => !p.across), pieces.filter((p) => p.across)].map((list) => list.sort((p, q) => p.at - q.at));
  let close = 0;
  for (const list of ways) {
    list.forEach((p, n) => {
      for (let m = n + 1; m < list.length && list[m].at - p.at < CLOSE_RUN_GAP; m++) {
        const q = list[m];
        if (q.k !== p.k && q.at !== p.at && Math.min(p.hi, q.hi) - Math.max(p.lo, q.lo) >= CLOSE_RUN_LENGTH)
          close++;
      }
    });
  }
  let crossings = 0;
  for (const p of ways[0])
    for (const q of ways[1])
      if (q.k !== p.k && p.at > q.lo + 0.5 && p.at < q.hi - 0.5 && q.at > p.lo + 0.5 && q.at < p.hi - 0.5)
        crossings++;
  return [crossings, close];
}

/**
 * How the lines of a finished routing stand about the lanes' boundaries
 * (DD-129): lines on the side of a boundary where neither of their ends
 * lies; the length of the flow over which the lines that join the two sides
 * of a boundary are two or more in number more on one side; how far the
 * farthest line stands from a boundary; and how far all of them do together.
 *
 * @param routes - The lines of the arrows
 * @param boundaries - Where the boundaries between the lanes are, across the flow
 * @returns The four numbers
 */
export function boundaryFaults(routes, boundaries) {
  // The inner pieces along the flow
  const pieces = routes.flatMap((line) => line.slice(1, -2).flatMap((a, k) => {
    const b = line[k + 2];
    const [lo, hi] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
    return a.x === b.x && hi - lo >= PIECE ? [{ x: a.x, lo, hi, from: line[0].x, to: line[line.length - 1].x }] : [];
  }));
  let [wrong, uneven, farthest, all] = [0, 0, 0, 0];
  for (const boundary of boundaries) {
    const joining = [];
    for (const p of pieces) {
      const at = p.x - boundary;
      if (Math.abs(at) > BESIDE)
        continue;
      farthest = Math.max(farthest, Math.abs(at));
      all += Math.abs(at);
      const side = Math.sign(p.from - boundary);
      if (side !== Math.sign(p.to - boundary))
        joining.push(p);
      else if (Math.sign(at) !== side)
        wrong++;
    }
    // Between any two places where one of them begins or ends, the same lines stand there
    const rows = [...new Set(joining.flatMap((p) => [p.lo, p.hi]))].sort((a, b) => a - b);
    rows.slice(1).forEach((hi, k) => {
      const there = new Set(joining.filter((p) => p.lo < hi && p.hi > rows[k]).map((p) => p.x));
      const before = [...there].filter((x) => x < boundary).length;
      if (Math.abs(there.size - 2 * before) > 1)
        uneven += hi - rows[k];
    });
  }
  return [wrong, uneven, farthest, all];
}

/**
 * Lines with both ends on one side of a boundary, and those of them on another track though ±12 is free over
 * all of their length: pushed against a box for nothing.
 */
export function pushed(result) {
  const across = result.orientation === "horizontal";
  const lines = linesOf(result);
  const pieces = lines.flatMap((line, k) => line.slice(1).flatMap((b, s) => (line[s].x === b.x ? [{ k, x: b.x, lo: Math.min(line[s].y, b.y), hi: Math.max(line[s].y, b.y), inner: s > 0 && s < line.length - 2 }] : [])));
  const boxes = result.nodes.map((n) => (across ? { x: n.y, y: n.x, w: n.height, h: n.width } : { x: n.x, y: n.y, w: n.width, h: n.height }));
  let count = 0;
  for (const lane of result.lanes.slice(1)) {
    const boundary = across ? lane.y : lane.x;
    for (const p of pieces.filter((q) => q.inner && q.hi - q.lo >= 16 && Math.abs(q.x - boundary) <= 80)) {
      const [a, b] = [lines[p.k][0], lines[p.k].at(-1)].map((end) => Math.sign(end.x - boundary));
      const track = boundary + 12 * a;
      if (a !== b || Math.abs(p.x - boundary) < 12.5) continue;
      const taken = pieces.some((q) => q.k !== p.k && Math.abs(q.x - track) < 14 && q.lo < p.hi && q.hi > p.lo) || boxes.some((q) => Math.abs(q.x - track) < q.w / 2 + 4 && q.y - q.h / 2 < p.hi && q.y + q.h / 2 > p.lo);
      if (!taken) count++;
    }
  }
  return count;
}
