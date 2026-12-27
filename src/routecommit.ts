/**
 * Recording a found route in the router's occupancy tables (routegrid.ts):
 * who runs along each segment and through each point, the trunks that
 * links share, and the ports that are taken.
 *
 * Used by router.ts, for each link once its route is final.
 */

import { PORT_SPACING, dirBetween } from "./routegrid.js";
import type { RouteLink } from "./forms.js";
import type { Dir, Grid, Occupancy, Port } from "./routegrid.js";
import { sharable, trunkOwner } from "./routesearch.js";
import type { Foe, SearchResult } from "./routesearch.js";

/**
 * Records a found route in the occupancy tables and returns the number of
 * conflicts it introduced.
 */
export function commitRoute(index: number, result: SearchResult, grid: Grid, occ: Occupancy, link: RouteLink): number {
  const nx = grid.xs.length;
  const pts = result.points;
  let conflicts = 0;
  const myGroup = occ.group[index];
  const myBundle = occ.bundle[index];
  const foe: Foe = (owner) =>
    owner >= 0 && owner !== index && !sharable(occ, owner, myGroup, myBundle);
  /**
   * The owner of an element once this link takes it: the link itself, or
   * the trunk it now shares with the link or trunk that was there (DD-061)
   */
  // The trunks this link may share, found on first use (DD-091: once per
  // route, not once per element)
  let bundleTrunk = -1;
  let groupTrunk = -1;
  const taken = (previous: number): number => {
    if (previous < 0 || previous === index || foe(previous)) return index;
    const sameGroup = occ.group[previous] === myGroup;
    const sameBundle = myBundle !== null && occ.bundle[previous] === myBundle;
    // The same box to the same box twice (two labels): both may share on
    if (sameGroup && sameBundle) return index;
    const trunk = sameBundle
      ? bundleTrunk < 0 ? (bundleTrunk = trunkOwner(occ, "bundle", myBundle)) : bundleTrunk
      : groupTrunk < 0 ? (groupTrunk = trunkOwner(occ, "group", myGroup)) : groupTrunk;
    // A bundle's links share the box they leave, a merge's the box they enter
    occ.ends[trunk] ??= [occ.ends[index][sameBundle ? 0 : 1]];
    return trunk;
  };

  for (let k = 0; k + 1 < pts.length; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    const d = dirBetween(a, b, nx);
    if (d === 0 || d === 2) {
      const seg = Math.floor(a / nx) * nx + Math.min(a % nx, b % nx);
      if (foe(occ.hSeg[seg])) conflicts++;
      occ.hSeg[seg] = taken(occ.hSeg[seg]);
    } else {
      const seg = Math.min(Math.floor(a / nx), Math.floor(b / nx)) * nx + (a % nx);
      if (foe(occ.vSeg[seg])) conflicts++;
      occ.vSeg[seg] = taken(occ.vSeg[seg]);
      // A link that crosses a bar (DD-036) on the line of one of the bar's
      // ports runs where that port's stub would: the port is taken (DD-061)
      const bar = grid.vBar[seg];
      if (bar >= 0) {
        for (const port of occ.portsByNumber[bar]) {
          const upright = port.side === 1 || port.side === 3;
          if (upright && Math.abs(port.point.x - grid.xs[a % nx]) < 0.01 && !occ.portUse.has(port.key)) occ.portUse.set(port.key, "crossed");
        }
      }
    }
  }

  for (let k = 0; k < pts.length; k++) {
    const idx = pts[k];
    const inDir: Dir = k === 0 ? result.source.port.side : dirBetween(pts[k - 1], idx, nx);
    const outDir: Dir =
      k === pts.length - 1
        ? (((result.target.port.side + 2) % 4) as Dir)
        : dirBetween(idx, pts[k + 1], nx);
    if (inDir === outDir) {
      const horizontal = inDir === 0 || inDir === 2;
      if (foe(occ.bend[idx]) || foe(horizontal ? occ.hPass[idx] : occ.vPass[idx])) {
        conflicts++;
      }
      if (horizontal) occ.hPass[idx] = taken(occ.hPass[idx]);
      else occ.vPass[idx] = taken(occ.vPass[idx]);
    } else {
      if (foe(occ.bend[idx]) || foe(occ.hPass[idx]) || foe(occ.vPass[idx])) {
        conflicts++;
      }
      occ.bend[idx] = taken(occ.bend[idx]);
    }
  }

  occ.anchor[pts[0]] = index;
  occ.anchor[pts[pts.length - 1]] = index;
  // Where its heads are: at its target, and at its source when it has two (DD-048)
  const heads = link.heads ?? "end";
  if (heads !== "none") occ.head[pts[pts.length - 1]] = index;
  if (heads === "both") occ.head[pts[0]] = index;
  if (link.labelled) {
    // Keep the first run free of crossings: the label is placed there
    for (let k = 1; k < pts.length; k++) {
      occ.anchor[pts[k]] = index;
      if (k + 1 < pts.length && dirBetween(pts[k - 1], pts[k], nx) !== dirBetween(pts[k], pts[k + 1], nx)) break;
    }
  }
  occ.portUse.set(result.source.port.key, myBundle === null ? "out" : `out:${myBundle}`);
  occ.portUse.set(result.target.port.key, `in:${myGroup}`);
  // Keep other links clear of the ends (DD-048): no other arrowhead, and no
  // link the other way, within PORT_SPACING on the same side
  for (const [port, use] of [[result.target.port, `near-in:${myGroup}`], [result.source.port, "near-out"]] as const) {
    for (const other of occ.ports.get(port.box.id) ?? []) {
      if (other.side !== port.side || other.key === port.key || occ.portUse.has(other.key)) continue;
      if (Math.abs(other.point.x - port.point.x) + Math.abs(other.point.y - port.point.y) < PORT_SPACING) occ.portUse.set(other.key, use);
    }
  }
  const mark = (port: Port, direction: "in" | "out"): void => {
    const key = `${port.box.id}|${port.side}`;
    const set = occ.sideUse.get(key) ?? new Set<"in" | "out">();
    set.add(direction);
    occ.sideUse.set(key, set);
  };
  mark(result.source.port, "out");
  mark(result.target.port, "in");
  return conflicts;
}
