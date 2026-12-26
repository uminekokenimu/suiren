/**
 * Recording a found route in the router's occupancy tables (routegrid.ts):
 * who runs along each segment and through each point, the trunks that
 * arrows share, and the ports that are taken.
 *
 * Used by router.ts, for each arrow once its route is final.
 */

import { PORT_SPACING } from "./routegrid.js";
import type { Dir, Grid, Occupancy, Port, RouteRequest } from "./routegrid.js";
import { sharable, trunkOwner } from "./routesearch.js";
import type { Foe, SearchResult } from "./routesearch.js";

/**
 * Records a found route in the occupancy tables and returns the number of
 * conflicts it introduced.
 */
export function commitRoute(edgeIndex: number, result: SearchResult, grid: Grid, occ: Occupancy, edge: RouteRequest): number {
  const nx = grid.xs.length;
  const pts = result.points;
  let conflicts = 0;
  const myGroup = occ.group[edgeIndex];
  const myBundle = occ.bundle[edgeIndex];
  const foe: Foe = (owner) =>
    owner >= 0 && owner !== edgeIndex && !sharable(occ, owner, myGroup, myBundle);
  /**
   * The owner of an element once this arrow takes it: the arrow itself, or
   * the trunk it now shares with the arrow or trunk that was there (DD-061)
   */
  // The trunks this arrow may share, found on first use (DD-091: once per
  // route, not once per element)
  let bundleTrunk = -1;
  let groupTrunk = -1;
  const taken = (previous: number): number => {
    if (previous < 0 || previous === edgeIndex || foe(previous)) return edgeIndex;
    const sameGroup = occ.group[previous] === myGroup;
    const sameBundle = myBundle !== null && occ.bundle[previous] === myBundle;
    // The same step to the same step twice (two labels): both may share on
    if (sameGroup && sameBundle) return edgeIndex;
    const trunk = sameBundle
      ? bundleTrunk < 0 ? (bundleTrunk = trunkOwner(occ, "bundle", myBundle)) : bundleTrunk
      : groupTrunk < 0 ? (groupTrunk = trunkOwner(occ, "group", myGroup)) : groupTrunk;
    // A bundle's arrows share the step they leave, a merge's the step they enter
    occ.steps[trunk] ??= [sameBundle ? edge.from : edge.to];
    return trunk;
  };

  const dirBetween = (a: number, b: number): Dir => {
    const ai = a % nx;
    const aj = Math.floor(a / nx);
    const bi = b % nx;
    const bj = Math.floor(b / nx);
    if (bi > ai) return 0;
    if (bi < ai) return 2;
    if (bj > aj) return 1;
    return 3;
  };

  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const d = dirBetween(a, b);
    if (d === 0 || d === 2) {
      const seg = Math.floor(a / nx) * nx + Math.min(a % nx, b % nx);
      if (foe(occ.hSeg[seg])) conflicts++;
      occ.hSeg[seg] = taken(occ.hSeg[seg]);
    } else {
      const seg = Math.min(Math.floor(a / nx), Math.floor(b / nx)) * nx + (a % nx);
      if (foe(occ.vSeg[seg])) conflicts++;
      occ.vSeg[seg] = taken(occ.vSeg[seg]);
      // An arrow that crosses a bar (DD-036) on the line of one of the bar's
      // ports runs where that port's stub would: the port is taken (DD-061)
      const bar = grid.vBar[seg];
      if (bar >= 0) {
        for (const port of occ.portsOfNode[bar]) {
          const upright = port.side === 1 || port.side === 3;
          if (upright && Math.abs(port.point.x - grid.xs[a % nx]) < 0.01 && !occ.portUse.has(port.key)) occ.portUse.set(port.key, "crossed");
        }
      }
    }
  }

  for (let k = 0; k < pts.length; k++) {
    const idx = pts[k];
    const inDir: Dir = k === 0 ? result.source.port.side : dirBetween(pts[k - 1], idx);
    const outDir: Dir =
      k === pts.length - 1
        ? (((result.target.port.side + 2) % 4) as Dir)
        : dirBetween(idx, pts[k + 1]);
    const others = foe;
    if (inDir === outDir) {
      const horizontal = inDir === 0 || inDir === 2;
      if (others(occ.bend[idx]) || others(horizontal ? occ.hPass[idx] : occ.vPass[idx])) {
        conflicts++;
      }
      if (horizontal) occ.hPass[idx] = taken(occ.hPass[idx]);
      else occ.vPass[idx] = taken(occ.vPass[idx]);
    } else {
      if (others(occ.bend[idx]) || others(occ.hPass[idx]) || others(occ.vPass[idx])) {
        conflicts++;
      }
      occ.bend[idx] = taken(occ.bend[idx]);
    }
  }

  occ.anchor[pts[0]] = edgeIndex;
  occ.anchor[pts[pts.length - 1]] = edgeIndex;
  // Where its heads are: at its target, and at its source when it has two (DD-048)
  const heads = edge.kind?.split("|")[1] ?? "end";
  if (heads !== "none") occ.head[pts[pts.length - 1]] = edgeIndex;
  if (heads === "both") occ.head[pts[0]] = edgeIndex;
  if (edge.labeled) {
    // Keep the first run free of crossings: the label is placed there
    for (let k = 1; k < pts.length; k++) {
      occ.anchor[pts[k]] = edgeIndex;
      if (k + 1 < pts.length && dirBetween(pts[k - 1], pts[k]) !== dirBetween(pts[k], pts[k + 1])) break;
    }
  }
  occ.portUse.set(result.source.port.key, myBundle === null ? "out" : `out:${myBundle}`);
  occ.portUse.set(result.target.port.key, `in:${myGroup}`);
  // Keep other arrows clear of the ends (DD-048): no other arrowhead, and no
  // arrow the other way, within PORT_SPACING on the same side
  for (const [port, use] of [[result.target.port, `near-in:${myGroup}`], [result.source.port, "near-out"]] as const) {
    for (const other of occ.nodePorts.get(port.node.id) ?? []) {
      if (other.side !== port.side || other.key === port.key || occ.portUse.has(other.key)) continue;
      if (Math.abs(other.point.x - port.point.x) + Math.abs(other.point.y - port.point.y) < PORT_SPACING) occ.portUse.set(other.key, use);
    }
  }
  const mark = (port: Port, direction: "in" | "out"): void => {
    const key = `${port.node.id}|${port.side}`;
    const set = occ.sideUse.get(key) ?? new Set<"in" | "out">();
    set.add(direction);
    occ.sideUse.set(key, set);
  };
  mark(result.source.port, "out");
  mark(result.target.port, "in");
  return conflicts;
}
