/**
 * The entrance of the routing (DD-141, DD-145): a request in, the lines out;
 * and, before any search, whether a request has lines enough (DD-154).
 */

import type { Lines, Request, RouteBox } from "./forms.js";
import { BOX_CLEARANCE, buildGrid, connectedOffsets, portsOfBox } from "./routegrid.js";
import { routeEdges } from "./router.js";

export { isWorkLimitError } from "./router.js";
export { workLimitError } from "./routesearch.js";

/**
 * Draws the lines of a request. The request is taken as it is: asking makes
 * the only ones that the tool routes, and the tests check what it makes
 * (test/requestcheck.js, DD-147).
 *
 * @param request - The boxes, the links wanted between them, and where lines may run
 * @returns One line per link, in order, and what the routing says of its own work
 * @throws SwimlaneProcessingError (LayoutError) when the limit of the request is reached (DD-073)
 */
export function route(request: Request): Lines {
  return routeEdges(request);
}

/** How many lines a request lacks in each direction at its narrowest place; none where that is 0 or less. */
export interface LinesMissing {
  /** Lines down the flow, which more room between the columns of boxes gives */
  readonly down: number;
  /** Lines across the flow, which more room between the rows gives */
  readonly across: number;
}

/**
 * How many lines more a request would need, at the least, for its links to
 * keep apart: at every place, the links that have to pass it, however they
 * run, against the lines that no box stands on there. Links that might share
 * a stretch count as one. A request that lacks a line cannot be routed without
 * a conflict, so this tells it before the search, which takes far longer. One
 * that lacks none may still come out with conflicts.
 *
 * @param request - The boxes, the links, and the lines to run on
 * @param share - Lines wanted for each link that has to pass (1 for the least)
 * @returns The lines missing in each direction, below 0 for lines to spare
 */
export function linesMissing(request: Request, share = 1): LinesMissing {
  const boxOf = new Map(request.boxes.map((n) => [n.id, n]));
  const { xs, ys, vBlocked, hBlocked } = buildGrid(request, request.boxes.flatMap((n) => portsOfBox(n, connectedOffsets(n, request.links, boxOf, request.bands))));
  const nx = xs.length;
  const kins = kinsOf(request);
  /** The narrowest place along one axis: `reach` gives a box's two ends on it, `isFree` whether a line passes between two values */
  const worst = (values: readonly number[], reach: (box: RouteBox) => [number, number], lines: number, isFree: (gap: number, line: number) => boolean): number => {
    const passing = values.map(() => new Set<number>());
    request.links.forEach(({ from, to }, k) => {
      const [first, second] = [reach(boxOf.get(from)!), reach(boxOf.get(to)!)].sort((a, b) => a[0] + a[1] - b[0] - b[1]);
      // Out of its box a link runs on its stub up to the first line beyond the box's clearance at most, and only
      // from there on is it held against others
      const beyond = values.findIndex((v) => v > first[1] + BOX_CLEARANCE + 0.5);
      if (beyond < 0) return;
      for (let gap = beyond; gap + 1 < values.length && values[gap + 1] < second[0] - BOX_CLEARANCE - 0.5; gap++) passing[gap].add(kins[k]);
    });
    return passing.reduce((most, { size }, gap) => {
      if (size === 0) return most;
      let free = 0;
      for (let line = 0; line < lines; line++) if (isFree(gap, line)) free++;
      return Math.max(most, Math.ceil(size * share) - free);
    }, -Infinity);
  };
  return {
    down: worst(ys, (b) => [b.y - b.height / 2, b.y + b.height / 2], nx, (gap, i) => vBlocked[gap * nx + i] === 0),
    across: worst(xs, (b) => [b.x - b.width / 2, b.x + b.width / 2], ys.length, (gap, j) => hBlocked[j * nx + gap] === 0),
  };
}

/**
 * A number for each link, the same for links that might share a stretch, with
 * each other or by way of others: those that look the same and lead into one
 * box, or out of one. The router lets fewer share (its merge groups and
 * bundles), never others.
 */
function kinsOf({ links }: Request): number[] {
  const kins = links.map((_, k) => k);
  const kinOf = (k: number): number => {
    let kin = k;
    while (kins[kin] !== kin) kin = kins[kin];
    return kin;
  };
  const looks = links.map((e) => `${e.kind ?? "solid"}|${e.heads ?? "end"}`);
  const into = links.map((e, k) => JSON.stringify([e.to, e.back ?? false, looks[k]]));
  // A link back against the flow leaves its box alone
  const outOf = links.map((e, k) => (e.back ? null : JSON.stringify([e.from, looks[k]])));
  for (const keys of [into, outOf]) {
    const first = new Map<string, number>();
    keys.forEach((key, k) => {
      if (key === null) return;
      if (first.has(key)) kins[kinOf(k)] = kinOf(first.get(key)!);
      else first.set(key, k);
    });
  }
  return links.map((_, k) => kinOf(k));
}
