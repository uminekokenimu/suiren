// Readability measures of a laid-out diagram (DD-048): geometry that makes
// lines hard to read even though nothing overlaps. Used by the visual check
// (report) and by test/readability.test.js (budget per sample).
//
//   hiddenHeads   arrow tips inside the step they point at (the head vanishes)
//   crowdedHeads  arrowheads of arrows that do not merge, less than 16 px apart
//   besideLabels  labels beside their line instead of on it (not those of twin exits)
//   twinLabels    labels beside their line where two arrows leave one side of a step
//                 next to each other, each label on the outer side of its own line
//                 (DD-074): the price of two branches that do not cross
//   farLabels     labels of a decision's branches more than 60 px from the decision
//                 (DD-062): a reader looks for them at the diamond
//   opposite      arrows in opposite directions less than 16 px apart for 40 px or more
//   unmarkedJoins    points where one arrow's line joins another one's without a junction
//                    dot (not counting joins right before an arrowhead, which need none)
//   bentStraights    arrows between two steps on one row, or one below the other, with
//                    no step between them, that are not one straight line (DD-074)
//   kinCrossings     crossings of two arrows that have a step in common: two branches of
//                    a decision, or the way into a step and the way out of it (DD-074)
//   headCrossings    crossings within 16 px of an arrowhead, where nobody can tell which
//                    line the head belongs to (DD-074)
//   climbs           arrows that move against the flow by 12 px or more (up, or to the left
//                    with horizontal lanes) and are no loops: hooks over the top of a step
//   stepsAside       places where a line leaves its track by less than 24 px and comes back
//                    to it: two short pieces across, in opposite directions, around a piece
//                    along (TODO 1)
//   doubleCrossings  pairs of arrows that cross each other twice or more (TODO 1)

import { lineMarks } from "../dist/linemarks.js";

/** Closer than this, two lines or arrowheads are crowded */
const CLOSE = 16;
/** Further than this from its decision, a branch's label is hard to find */
const FAR = 60;
/** Two arrows that leave a step closer than this are twins */
const TWIN = 24;

/** Straight pieces of an edge */
function segments(edge) {
  const p = [edge.from, ...edge.waypoints, edge.to];
  return p.slice(1).map((q, i) => [p[i], q]);
}

/** Whether a point lies inside a step's outline (not on it) */
function inside(node, p) {
  const dx = Math.abs(p.x - node.x);
  const dy = Math.abs(p.y - node.y);
  const hw = node.width / 2 - 1.5;
  const hh = node.height / 2 - 1.5;
  if (dx >= hw || dy >= hh) return false;
  if (node.type === "decision") return dx / hw + dy / hh < 1 - 0.05;
  if (node.type === "start" || node.type === "end") {
    const r = Math.min(hw, hh);
    const ex = Math.max(0, dx - (hw - r));
    const ey = Math.max(0, dy - (hh - r));
    return ex * ex + ey * ey < r * r;
  }
  return true;
}

/**
 * Measures a laid-out diagram.
 *
 * @param result - LayoutResult from layout()
 * @returns Counts per measure
 */
export function readability(result) {
  const { nodes, edges } = result;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const counts = { hiddenHeads: 0, crowdedHeads: 0, besideLabels: 0, twinLabels: 0, farLabels: 0, opposite: 0, unmarkedJoins: 0, bentStraights: 0, kinCrossings: 0, headCrossings: 0, climbs: 0, stepsAside: 0, doubleCrossings: 0 };

  for (const e of edges) if (inside(byId.get(e.target), e.to)) counts.hiddenHeads++;

  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const d = Math.hypot(edges[i].to.x - edges[j].to.x, edges[i].to.y - edges[j].to.y);
      if (d > 0.5 && d < CLOSE) counts.crowdedHeads++;
    }
  }

  for (const e of edges) {
    if (!e.labelBox) continue;
    const b = e.labelBox;
    const touches = segments(e).some(([a, q]) =>
      Math.max(a.x, q.x) >= b.x - 1 && Math.min(a.x, q.x) <= b.x + b.width + 1 &&
      Math.max(a.y, q.y) >= b.y - 1 && Math.min(a.y, q.y) <= b.y + b.height + 1);
    if (!touches) {
      // Beside its line: at a twin exit the label says which of the two lines it means
      // when it stands on the far side of its own line, seen from the twin
      const twin = edges.find((o) => o !== e && o.source === e.source && Math.abs(o.from.x - e.from.x) + Math.abs(o.from.y - e.from.y) < TWIN);
      const center = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      const across = twin && Math.abs(twin.from.x - e.from.x) >= Math.abs(twin.from.y - e.from.y) ? "x" : "y";
      const outer = twin && Math.sign(center[across] - e.from[across]) === Math.sign(e.from[across] - twin.from[across]);
      if (outer) counts.twinLabels++;
      else counts.besideLabels++;
    }
    // Distance from the label to the box of the decision it belongs to
    const source = byId.get(e.source);
    if (source.type === "decision" && !e.connector) {
      const dx = Math.max(0, Math.abs(b.x + b.width / 2 - source.x) - b.width / 2 - source.width / 2);
      const dy = Math.max(0, Math.abs(b.y + b.height / 2 - source.y) - b.height / 2 - source.height / 2);
      if (Math.hypot(dx, dy) > FAR) counts.farLabels++;
    }
  }

  const all = edges.flatMap((e, k) => segments(e).map((s) => ({ k, s })));
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      if (all[i].k === all[j].k) continue;
      const [a, b] = all[i].s;
      const [p, q] = all[j].s;
      const h1 = a.y === b.y;
      if (h1 !== (p.y === q.y)) continue;
      const gap = h1 ? Math.abs(a.y - p.y) : Math.abs(a.x - p.x);
      if (gap === 0 || gap >= CLOSE) continue;
      const [u1, u2, v1, v2] = h1 ? [a.x, b.x, p.x, q.x] : [a.y, b.y, p.y, q.y];
      if (Math.sign(u2 - u1) === Math.sign(v2 - v1)) continue;
      const overlap = Math.min(Math.max(u1, u2), Math.max(v1, v2)) - Math.max(Math.min(u1, u2), Math.min(v1, v2));
      if (overlap >= 40) counts.opposite++;
    }
  }

  // Arrows that could be one straight line and are not
  const loops = (e) => e.loop || e.source === e.target;
  for (const e of edges) {
    if (e.connector || loops(e) || e.waypoints.length === 0) continue;
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    if (s.type === "parallel" || t.type === "parallel") continue;
    const onRow = Math.abs(s.y - t.y) < 0.5;
    if (onRow === Math.abs(s.x - t.x) < 0.5) continue;
    const [along, across, size, breadth] = onRow ? ["x", "y", "width", "height"] : ["y", "x", "height", "width"];
    const [first, second] = s[along] < t[along] ? [s, t] : [t, s];
    const from = first[along] + first[size] / 2;
    const to = second[along] - second[size] / 2;
    const blocked = nodes.some((n) => n !== s && n !== t && Math.abs(n[across] - s[across]) < n[breadth] / 2 + 4 && n[along] + n[size] / 2 > from && n[along] - n[size] / 2 < to);
    if (to > from && !blocked) counts.bentStraights++;
  }

  // Crossings of two arrows that share a step, and crossings at an arrowhead
  /** Where a horizontal and a vertical piece cross (not at their ends), or null */
  const crossing = ([a, b], [c, d]) => {
    const h = a.y === b.y;
    if (h === (c.y === d.y)) return null;
    const [[h1, h2], [v1, v2]] = h ? [[a, b], [c, d]] : [[c, d], [a, b]];
    const inside = v1.x > Math.min(h1.x, h2.x) + 0.5 && v1.x < Math.max(h1.x, h2.x) - 0.5 && h1.y > Math.min(v1.y, v2.y) + 0.5 && h1.y < Math.max(v1.y, v2.y) - 0.5;
    return inside ? { x: v1.x, y: h1.y } : null;
  };
  const headed = (e) => (e.heads ?? "end") !== "none";
  for (let i = 0; i < edges.length; i++) {
    for (let j = 0; j < edges.length; j++) {
      const [e, f] = [edges[i], edges[j]];
      if (i === j || e.connector || f.connector) continue;
      const kin = [e.source, e.target].some((id) => id === f.source || id === f.target);
      const last = segments(e).at(-1);
      let crossed = 0;
      for (const t of segments(f)) {
        // each pair once for the kin and for crossing twice, each head against every other arrow
        if (i < j) for (const s of segments(e)) if (crossing(s, t)) crossed++;
        const at = headed(e) ? crossing(last, t) : null;
        if (at && Math.abs(at.x - e.to.x) + Math.abs(at.y - e.to.y) < CLOSE) counts.headCrossings++;
      }
      if (kin) counts.kinCrossings += crossed;
      if (crossed >= 2) counts.doubleCrossings++;
    }
  }

  // Steps aside: across by a few px, along, and back across by about as much
  const ASIDE = 24;
  for (const e of edges) {
    if (e.connector) continue;
    const s = segments(e);
    // On its track before and after
    for (let k = 2; k + 2 < s.length; k++) {
      const [[a, b], [, c], [, d]] = [s[k - 1], s[k], s[k + 1]];
      const across = a.x === b.x ? "y" : "x";
      const out = b[across] - a[across];
      const back = d[across] - c[across];
      const along = across === "y" ? "x" : "y";
      // The track goes on the same way before and after
      const way = (p, q) => Math.sign(q[along] - p[along]);
      const onward = way(...s[k - 2]) === way(b, c) && way(...s[k + 2]) === way(b, c);
      if (onward && Math.abs(out) < ASIDE && Math.abs(back) < ASIDE && Math.sign(out) === -Math.sign(back)) counts.stepsAside++;
    }
  }

  // Arrows that go against the flow
  const horizontal = result.orientation === "horizontal";
  for (const e of edges) {
    if (e.connector || loops(e)) continue;
    const p = [e.from, ...e.waypoints, e.to];
    if (p.some((q, k) => k > 0 && (horizontal ? p[k - 1].x - q.x : p[k - 1].y - q.y) >= 12)) counts.climbs++;
  }

  // Joins: a bend of one path inside another path's segment, without a dot
  const dots = new Set(lineMarks(edges, result.orientation === "horizontal").junctions.map((p) => `${p.x},${p.y}`));
  const joins = new Set();
  for (let i = 0; i < edges.length; i++) {
    for (const v of edges[i].waypoints) {
      for (let j = 0; j < edges.length; j++) {
        if (i === j) continue;
        const on = segments(edges[j]).some(([p, q]) =>
          (p.x === q.x && v.x === p.x && v.y > Math.min(p.y, q.y) && v.y < Math.max(p.y, q.y)) ||
          (p.y === q.y && v.y === p.y && v.x > Math.min(p.x, q.x) && v.x < Math.max(p.x, q.x)));
        if (on) joins.add(`${v.x},${v.y}`);
      }
    }
  }
  const nearTip = (key) => {
    const [x, y] = key.split(",").map(Number);
    return edges.some((e) => Math.abs(e.to.x - x) + Math.abs(e.to.y - y) < CLOSE);
  };
  for (const key of joins) if (!dots.has(key) && !nearTip(key)) counts.unmarkedJoins++;
  return counts;
}
