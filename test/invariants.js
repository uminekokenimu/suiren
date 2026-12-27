/**
 * Geometric invariants every layout must satisfy. Shared by the routing and
 * property tests. Each check returns a list of human-readable violations.
 */

import { checkDiagram, layout, locate, parse, renderLayout, SwimlaneProcessingError } from "../dist/index.js";
import { getTextEm } from "../dist/utils.js";

/** Returns the polyline of an edge. */
export function points(edge) {
  return [edge.from, ...edge.waypoints, edge.to];
}

/** Returns the segments of an edge as [p, q] pairs. */
export function segments(edge) {
  const pts = points(edge);
  return pts.slice(1).map((q, i) => [pts[i], q]);
}

/** Returns the bounding box of a node. */
export function box(node, inset = 0) {
  return {
    left: node.x - node.width / 2 + inset,
    right: node.x + node.width / 2 - inset,
    top: node.y - node.height / 2 + inset,
    bottom: node.y + node.height / 2 - inset,
  };
}

/** True when an axis-aligned segment enters the open interior of a box. */
export function segmentEntersBox(p, q, b) {
  const left = Math.min(p.x, q.x);
  const right = Math.max(p.x, q.x);
  const top = Math.min(p.y, q.y);
  const bottom = Math.max(p.y, q.y);
  return left < b.right && right > b.left && top < b.bottom && bottom > b.top;
}

/** True when two axis-aligned segments overlap collinearly with positive length. */
export function collinearOverlap([a, b], [c, d]) {
  if (a.y === b.y && c.y === d.y && a.y === c.y) {
    const lo = Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x));
    const hi = Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x));
    return hi - lo > 0.001;
  }
  if (a.x === b.x && c.x === d.x && a.x === c.x) {
    const lo = Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y));
    const hi = Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y));
    return hi - lo > 0.001;
  }
  return false;
}

/** True when two rectangles overlap. */
export function rectsOverlap(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

/**
 * Builds the rule for which edges may share line segments: arrows of one kind
 * into the same node (a merge, DD-019, DD-048), and arrows of one kind in a
 * fan-out bundle. A bundle is what leaves a step with more than three arrows
 * that close no loop, a decision with more than six (DD-033), a step with
 * arrows to three or more other lanes that nothing else leads to (DD-048), or
 * a fork bar's branches into one column (DD-033).
 *
 * The router has these thresholds too. They are written here a second time on
 * purpose: this states the decided rule, so a router that moves one fails.
 */
export function sharingRule(result) {
  const nodeOf = new Map(result.nodes.map((n) => [n.id, n]));
  const kind = (e) => `${e.line ?? "solid"}|${e.heads ?? "end"}`;
  const laneOf = (id) => id.slice(0, id.indexOf(":"));
  const counted = (e) => !e.loop && e.source !== e.target;
  const keyOf = (e) =>
    (nodeOf.get(e.source).type === "parallel" ? `${e.source}|x:${Math.round(nodeOf.get(e.target).x)}` : e.source) + `|${kind(e)}`;
  const count = new Map();
  const lanes = new Map();
  const into = new Map();
  for (const e of result.edges) if (counted(e)) into.set(e.target, (into.get(e.target) ?? 0) + 1);
  const shared = new Set(result.edges.filter((e) => counted(e) && into.get(e.target) > 1).map(keyOf));
  for (const e of result.edges) {
    if (!counted(e)) continue;
    count.set(keyOf(e), (count.get(keyOf(e)) ?? 0) + 1);
    if (laneOf(e.target) !== laneOf(e.source)) {
      if (!lanes.has(keyOf(e))) lanes.set(keyOf(e), new Set());
      lanes.get(keyOf(e)).add(laneOf(e.target));
    }
  }
  const bundle = (e) => {
    if (!counted(e)) return null;
    const type = nodeOf.get(e.source).type;
    const limit = type === "parallel" ? 1 : type === "decision" ? 6 : 3;
    const broadcast = type !== "parallel" && type !== "decision" && (lanes.get(keyOf(e))?.size ?? 0) >= 3 && !shared.has(keyOf(e));
    return count.get(keyOf(e)) > limit || broadcast ? keyOf(e) : null;
  };
  return (a, b) =>
    (a.target === b.target && a.loop === b.loop && kind(a) === kind(b)) || (bundle(a) !== null && bundle(a) === bundle(b));
}

/**
 * Whether a label box overlaps a step as drawn: its box, or for a decision
 * its diamond (the point of the label nearest to the center lies inside).
 */
export function labelOverNode(label, n) {
  const b = box(n);
  if (!rectsOverlap(label, { x: b.left, y: b.top, width: n.width, height: n.height })) return false;
  if (n.type !== "decision") return true;
  const px = Math.min(Math.max(n.x, label.x), label.x + label.width);
  const py = Math.min(Math.max(n.y, label.y), label.y + label.height);
  return Math.abs(px - n.x) / (n.width / 2) + Math.abs(py - n.y) / (n.height / 2) < 1;
}

/**
 * Every invariant of a layout.
 *
 * @param result - LayoutResult
 * @param options - The layout's options that change how text is measured (see {@link titleProblems})
 * @param content - The parsed diagram the layout was made from. A result alone does not say
 *   which arrows it should hold: without the content, a missing arrow is not seen
 * @returns Violations
 */
export function checkLayout(result, options = {}, content) {
  // Horizontal lanes (DD-043) are checked in flow space, where the flow runs down
  if (result.orientation === "horizontal") return [...checkLayout(toFlow(result), options, content).filter((p) => !p.startsWith("text block of")), ...layoutProblems(result, options), ...stepTextProblems(result)];
  const problems = [...layoutProblems(result, options), ...stepTextProblems(result)];
  const { nodes, edges, lanes } = result;
  if (content) problems.push(...arrowProblems(content, edges));
  problems.push(...flowProblems(result), ...labelReachProblems(result), ...barProblems(result));

  // Nodes never overlap each other
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = box(nodes[i]);
      const b = box(nodes[j]);
      if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
        problems.push(`nodes overlap: ${nodes[i].id} / ${nodes[j].id}`);
      }
    }
  }

  // Nodes other than fork/join bars stay inside the drawing and below the header
  for (const n of nodes) {
    const b = box(n);
    if (b.top < result.headerHeight) problems.push(`node in header: ${n.id}`);
    if (b.left < result.offsetX || b.right > result.width || b.bottom > result.height) {
      problems.push(`node outside drawing: ${n.id}`);
    }
    if (n.type !== "parallel") {
      const lane = lanes.find((l) => n.x >= l.x && n.x <= l.x + l.width);
      if (!lane) problems.push(`node outside every lane: ${n.id}`);
    }
  }

  for (const edge of edges) {
    const name = `${edge.source} -> ${edge.target}`;
    for (const [p, q] of segments(edge)) {
      if (p.x !== q.x && p.y !== q.y) problems.push(`diagonal segment: ${name}`);
      for (const node of nodes) {
        const own = node.id === edge.source || node.id === edge.target;
        // Stubs touch their own node's outline; diamonds and pills attach inside the box
        const shaped = node.type === "decision" || node.type === "start" || node.type === "end";
        const isStub = p === edge.from || q === edge.to;
        if (own && shaped && isStub) continue;
        // Arrows may cross other steps' fork/join bars vertically (DD-036)
        if (!own && node.type === "parallel" && p.x === q.x) continue;
        if (node.parts) {
          // A step across lanes that are not neighbours (DD-124): its solid parts are boxes, and
          // an arrow may cross its thin parts upright only
          if (solidBoxes(node, own ? 1 : 0).some((b) => segmentEntersBox(p, q, b))) problems.push(`edge through node: ${name} / ${node.id}`);
          if (bandBoxes(node).some((b) => segmentEntersBox(p, q, b) && (p.x !== q.x || own))) problems.push(`edge along or onto a thin part: ${name} / ${node.id}`);
          continue;
        }
        if (segmentEntersBox(p, q, box(node, own ? 1 : 0))) {
          problems.push(`edge through node: ${name} / ${node.id}`);
        }
      }
    }
    for (const p of points(edge)) {
      if (p.x < result.offsetX || p.x > result.width || p.y < 0 || p.y > result.height) {
        problems.push(`edge outside drawing: ${name}`);
      }
    }
    if (edge.label && !edge.labelBox) problems.push(`label not placed: ${name}`);
    if (edge.labelBox) {
      const b = edge.labelBox;
      if (b.x < result.offsetX || b.x + b.width > result.width || b.y < 0 || b.y + b.height > result.height) {
        problems.push(`label outside drawing: ${name}`);
      } else if (b.y < result.headerHeight) {
        // The band with the lane names is theirs (DD-063)
        problems.push(`label over the lane names: ${name}`);
      }
    }
  }

  problems.push(...phaseProblems(result));
  problems.push(...groupProblems(result));
  problems.push(...spanProblems(result));

  // Edges never share a segment, except arrows merging into the same node
  // and fan-out bundles
  const share = sharingRule(result);
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      if (share(edges[i], edges[j])) continue;
      const shared = segments(edges[i]).some((s1) => segments(edges[j]).some((s2) => collinearOverlap(s1, s2)));
      if (shared) {
        problems.push(`shared segment: ${edges[i].source}->${edges[i].target} / ${edges[j].source}->${edges[j].target}`);
      }
    }
  }

  // Labels never overlap nodes or each other. A decision is the diamond it
  // is drawn as: the corners of its bounding box are free (DD-062)
  const labels = edges.filter((e) => e.labelBox).map((e) => e.labelBox);
  for (const label of labels) {
    for (const n of nodes) {
      if (labelOverNode(label, n)) problems.push(`label over node ${n.id}`);
    }
  }
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      if (rectsOverlap(labels[i], labels[j])) problems.push("labels overlap");
    }
  }
  return problems;
}

/** Every arrow of the content has a line from its step to its step, and there is no line besides */
function arrowProblems(content, edges) {
  const open = new Map();
  const count = (name, by) => open.set(name, (open.get(name) ?? 0) + by);
  for (const e of content.edges) count(`${e.from} -> ${e.to}`, 1);
  for (const e of edges) count(`${e.source} -> ${e.target}`, -1);
  return [...open].filter(([, n]) => n !== 0).map(([name, n]) => `${n > 0 ? "arrow without its line" : "line without its arrow"}: ${name}`);
}

/**
 * An arrow that is not marked as closing a loop (DD-014) runs with the flow,
 * in flow space: its target does not stand above its source. The two may
 * share a row.
 */
function flowProblems(result) {
  const byId = new Map(result.nodes.map((n) => [n.id, n]));
  return result.edges
    .filter((e) => !e.loop && byId.get(e.target)?.y < byId.get(e.source)?.y - 0.5)
    .map((e) => `arrow against the flow: ${e.source} -> ${e.target}`);
}

/**
 * How far a label may lie from its own line, in heights of its own font. A
 * label stands beside its line, and further off only where the places beside
 * it are taken: at most 2.4 in the samples and in the random diagrams of the
 * fast tier, and 3 among some thousands of further random diagrams.
 */
const LABEL_REACH = 4;

/** A label lies near its own line */
function labelReachProblems(result) {
  const reach = LABEL_REACH * result.labelFontSize;
  return result.edges
    .filter((e) => e.labelBox && segments(e).every(([p, q]) => distanceToSegment(e.labelBox, p, q) > reach))
    .map((e) => `label far from its line: ${e.source} -> ${e.target}`);
}

/** The distance from a box to a segment that runs along an axis */
function distanceToSegment(b, p, q) {
  const dx = Math.max(0, b.x - Math.max(p.x, q.x), Math.min(p.x, q.x) - (b.x + b.width));
  const dy = Math.max(0, b.y - Math.max(p.y, q.y), Math.min(p.y, q.y) - (b.y + b.height));
  return Math.hypot(dx, dy);
}

/**
 * A fork or join bar, in flow space: it reaches across lanes towards its
 * branches (DD-036), so it lies on its own lane and within the band from the
 * first to the last lane of itself and of the steps its arrows join. Every
 * other step is held to its lane, or to the lanes it covers, by
 * layoutProblems and spanProblems.
 */
function barProblems(result) {
  const laneOf = (id) => id.slice(0, id.indexOf(":"));
  const lanes = new Map(result.lanes.map((l) => [l.alias, l]));
  const byId = new Map(result.nodes.map((n) => [n.id, n]));
  const inside = (bar) => {
    const own = lanes.get(laneOf(bar.id));
    if (!own) return false;
    const joined = result.edges.flatMap((e) => (e.source === bar.id ? [e.target] : e.target === bar.id ? [e.source] : []));
    const band = [own, ...joined.flatMap((id) => byId.get(id)?.lanes ?? [laneOf(id)]).map((alias) => lanes.get(alias)).filter(Boolean)];
    const b = box(bar);
    return b.right > own.x && b.left < own.x + own.width && b.left >= Math.min(...band.map((l) => l.x)) - 0.5 && b.right <= Math.max(...band.map((l) => l.x + l.width)) + 0.5;
  };
  return result.nodes.filter((n) => n.type === "parallel" && !inside(n)).map((bar) => `bar outside its lanes: ${bar.id}`);
}

/**
 * Phases (DD-075), in flow space: the bands follow each other from the
 * first to the end of the drawing; every step stands inside the band of its
 * phase, and a step without one above the first band; the band of the
 * phase titles holds nothing else; no arrow runs along the line between two
 * phases, or within a track's distance of it.
 */
function phaseProblems(result) {
  const phases = result.phases ?? [];
  const problems = [];
  const { nodes, edges } = result;
  if (phases.length === 0) {
    if (result.phaseHeaderSize !== undefined) problems.push("a band for phase titles without phases");
    for (const n of nodes) if (n.phase !== undefined) problems.push(`node of a phase that is not drawn: ${n.id}`);
    return problems;
  }
  if (!(result.phaseHeaderSize > 0)) problems.push("phases without a band for their titles");
  const left = result.offsetX + result.phaseHeaderSize;
  if (left > 0) problems.push("the band of the phase titles lies over the lanes");
  if (new Set(phases.map((p) => p.name)).size !== phases.length) problems.push("a phase is drawn twice");
  phases.forEach((phase, k) => {
    if (!(phase.size > 0)) problems.push(`phase without length: ${phase.name}`);
    if (phase.start < result.headerHeight) problems.push(`phase in the header: ${phase.name}`);
    if (k > 0 && Math.abs(phases[k - 1].start + phases[k - 1].size - phase.start) > 0.01) problems.push(`phases apart or over each other: ${phases[k - 1].name} / ${phase.name}`);
    if (k === phases.length - 1 && Math.abs(phase.start + phase.size - result.height) > 0.01) problems.push(`the last phase ends before the drawing: ${phase.name}`);
    if (!nodes.some((n) => n.phase === phase.name)) problems.push(`phase without steps is drawn: ${phase.name}`);
  });
  for (const n of nodes) {
    const b = box(n);
    const phase = phases.find((p) => p.name === n.phase);
    if (n.phase !== undefined && !phase) problems.push(`node of a phase that is not drawn: ${n.id}`);
    if (phase && (b.top < phase.start || b.bottom > phase.start + phase.size)) problems.push(`node outside its phase: ${n.id} / ${phase.name}`);
    if (n.phase === undefined && b.bottom > phases[0].start) problems.push(`node without a phase inside one: ${n.id}`);
    if (b.left < left) problems.push(`node in the band of the phase titles: ${n.id}`);
  }
  // The lines between phases: where a band starts below the header
  const lines = phases.map((p) => p.start).filter((y) => y > result.headerHeight);
  for (const edge of edges) {
    const name = `${edge.source} -> ${edge.target}`;
    if (points(edge).some((p) => p.x < left)) problems.push(`edge in the band of the phase titles: ${name}`);
    if (edge.labelBox && edge.labelBox.x < left) problems.push(`label in the band of the phase titles: ${name}`);
    for (const [p, q] of segments(edge)) {
      if (p.y === q.y && p.x !== q.x && lines.some((y) => Math.abs(p.y - y) < 11.99)) problems.push(`edge along the line between two phases: ${name}`);
    }
  }
  return problems;
}

/**
 * Groups of lanes (DD-076), in flow space: every group reaches over exactly
 * its lanes, which stand next to each other and name it; the groups follow
 * each other without lying over one another; their names have a part of
 * the header band, and the names of the lanes the rest.
 */
function groupProblems(result) {
  const groups = result.laneGroups ?? [];
  const problems = [];
  const grouped = result.lanes.filter((l) => l.group !== undefined);
  if (groups.length === 0) {
    if (result.laneGroupHeaderSize !== undefined) problems.push("a header for groups without groups");
    if (grouped.length > 0) problems.push(`a lane of a group that is not drawn: ${grouped[0].alias}`);
    return problems;
  }
  if (!(result.laneGroupHeaderSize > 0 && result.laneGroupHeaderSize < result.headerHeight)) problems.push(`no room for the names of the lanes beside those of the groups: ${result.laneGroupHeaderSize} of ${result.headerHeight}`);
  const taken = new Set();
  groups.forEach((group, k) => {
    const members = result.lanes.filter((l) => l.x >= group.start - 0.01 && l.x + l.width <= group.start + group.size + 0.01);
    if (members.length === 0) problems.push(`group without lanes: ${group.name}`);
    if (Math.abs(members.reduce((sum, l) => sum + l.width, 0) - group.size) > 0.01 || Math.abs(Math.min(...members.map((l) => l.x)) - group.start) > 0.01) problems.push(`group does not reach over its lanes exactly: ${group.name}`);
    for (const l of members) {
      if (l.group !== group.name) problems.push(`lane under a group that is not its own: ${l.alias} / ${group.name}`);
      if (taken.has(l.alias)) problems.push(`lane under two groups: ${l.alias}`);
      taken.add(l.alias);
    }
    if (k > 0 && group.start < groups[k - 1].start + groups[k - 1].size - 0.01) problems.push(`groups lie over each other or out of order: ${groups[k - 1].name} / ${group.name}`);
  });
  for (const l of grouped) if (!taken.has(l.alias)) problems.push(`lane of a group outside every group: ${l.alias}`);
  return problems;
}

/** The solid parts of a step across lanes that are not neighbours (DD-124), as boxes, shrunk by `inset` */
function solidBoxes(node, inset = 0) {
  return node.parts.map((p) => ({ left: p.x + inset, right: p.x + p.width - inset, top: p.y + inset, bottom: p.y + p.height - inset }));
}

/** The stretch between its boxes, where the tie is drawn (DD-124); arrows cross it upright only */
function bandBoxes(node) {
  return node.joins.map((b) => ({ left: b.x, right: b.x + b.width, top: b.y, bottom: b.y + b.height }));
}

/**
 * Steps across lanes, in flow space: the box covers the line of every lane
 * it covers and reaches out of none of them; no step of a covered lane
 * stands on its row (its cells are its own); an arrow between it and a step
 * of a covered lane meets it in the part over that lane, unless it shares
 * its end with another arrow (a trunk) or the step is a fork/join bar. That no box lies
 * over it and no arrow runs through it the general rules check.
 */
function spanProblems(result) {
  const problems = [];
  const laneOf = (id) => id.slice(0, id.indexOf(":"));
  for (const wide of result.nodes.filter((n) => n.lanes)) {
    const b = box(wide);
    const covered = wide.lanes.map((alias) => result.lanes.find((l) => l.alias === alias));
    if (covered.some((l) => !l)) {
      problems.push(`step across lanes over a lane that is not drawn: ${wide.id}`);
      continue;
    }
    // Lanes that are not neighbours (DD-124): a solid part over every lane of the step, none over a lane in between
    const solid = wide.parts ? solidBoxes(wide) : [b];
    const reach = result.lanes.filter((l) => l.x + l.width > covered[0].x && l.x < covered[covered.length - 1].x + covered[covered.length - 1].width);
    for (const l of reach.filter((l) => !wide.lanes.includes(l.alias))) {
      if (solid.some((s) => s.left < l.x + l.width - 0.5 && s.right > l.x + 0.5)) problems.push(`solid part over a lane in between: ${wide.id} / ${l.alias}`);
    }
    for (const l of covered) {
      if (!solid.some((s) => s.left < l.x + l.width && s.right > l.x)) problems.push(`step across lanes misses a lane: ${wide.id} / ${l.alias}`);
      // The line of a lane (not always its middle, DD-074): where most of its steps of one lane stand;
      // the middle of the columns of a grid (DD-033), which stand around it at equal numbers
      // A record may stand beside its step (DD-048): records count only in a lane of records
      const own = result.nodes.filter((n) => !n.lanes && n.type !== "parallel" && laneOf(n.id) === l.alias);
      const steps = own.some((n) => n.type !== "datastore" && n.type !== "document") ? own.filter((n) => n.type !== "datastore" && n.type !== "document") : own;
      const count = new Map();
      for (const n of steps) count.set(Math.round(n.x), (count.get(Math.round(n.x)) ?? 0) + 1);
      const most = Math.max(...count.values());
      const tied = [...count].filter(([, c]) => c === most).map(([x]) => x);
      const line = tied.length === 0 ? undefined : tied.reduce((sum, x) => sum + x, 0) / tied.length;
      // A solid part over one lane stands on a line of its steps, a grid's middle included
      const onStep = wide.parts !== undefined && own.some((n) => solid.some((s) => s.left < n.x && s.right > n.x));
      if (line !== undefined && !onStep && !solid.some((s) => s.left < line && s.right > line)) problems.push(`step across lanes leaves the middle of a lane free: ${wide.id} / ${l.alias}`);
    }
    if (b.left < covered[0].x - 0.5 || b.right > covered[covered.length - 1].x + covered[covered.length - 1].width + 0.5) problems.push(`step across lanes reaches out of its lanes: ${wide.id}`);
    for (const other of result.nodes) {
      if (other === wide || !reach.some((l) => l.alias === laneOf(other.id))) continue;
      const o = box(other);
      if (o.top < b.bottom && o.bottom > b.top) problems.push(`step on the row of a step across lanes: ${other.id} / ${wide.id}`);
    }
    for (const edge of result.edges) {
      for (const [end, otherId] of [["from", edge.target], ["to", edge.source]]) {
        if ((end === "from" ? edge.source : edge.target) !== wide.id || otherId === wide.id) continue;
        if (wide.parts && !solid.some((s) => edge[end].x >= s.left - 0.5 && edge[end].x <= s.right + 0.5)) problems.push(`arrow meets a thin part: ${edge.source} -> ${edge.target}`);
        // Another step across lanes: over any lane that both cover
        const otherNode = result.nodes.find((n) => n.id === otherId);
        const parts = covered.filter((l) => (otherNode.lanes ?? [laneOf(otherId)]).includes(l.alias));
        // A fork/join bar stands on no lane's line; arrows that leave on one trunk or merge into one
        // (a list, DD-033) meet the box where their trunk does
        const shared = result.edges.some((other) => other !== edge && (end === "from" ? other.source : other.target) === wide.id && Math.abs(other[end].x - edge[end].x) < 0.5 && Math.abs(other[end].y - edge[end].y) < 0.5);
        if (parts.length === 0 || shared || otherNode.type === "parallel") continue;
        // A solid part that two other arrows meet already may have no port left for it (every port is offered then)
        const busy = (lane) => {
          const part = solid.find((s) => s.left < lane.x + lane.width && s.right > lane.x);
          const ends = result.edges.flatMap((e) => [e.source === wide.id && e !== edge ? e.from : null, e.target === wide.id && e !== edge ? e.to : null]).filter(Boolean);
          return part !== undefined && ends.filter((p) => p.x >= part.left - 0.5 && p.x <= part.right + 0.5).length >= 2;
        };
        if (wide.parts && parts.some(busy)) continue;
        const x = edge[end].x;
        if (!parts.some((lane) => x >= lane.x - 0.5 && x <= lane.x + lane.width + 0.5)) problems.push(`arrow meets a step across lanes outside the part over its lane: ${edge.source} -> ${edge.target}`);
      }
    }
  }
  return problems;
}

/**
 * Turns a layout with horizontal lanes back into flow space (x and y
 * swapped), so the same invariants apply.
 */
function toFlow(r) {
  const point = (p) => ({ x: p.y, y: p.x });
  const turn = (p) => ({ ...p, x: p.y, y: p.x, width: p.height, height: p.width });
  return {
    ...r,
    orientation: "vertical",
    lanes: r.lanes.map((l) => ({ ...l, x: l.y, width: l.height })),
    nodes: r.nodes.map((n) => ({
      ...n,
      x: n.y,
      y: n.x,
      width: n.height,
      height: n.width,
      ...(n.parts ? { parts: n.parts.map(turn), joins: n.joins.map(turn) } : {}),
    })),
    edges: r.edges.map((e) => ({
      ...e,
      from: point(e.from),
      to: point(e.to),
      waypoints: e.waypoints.map(point),
      labelBox: e.labelBox && { x: e.labelBox.y, y: e.labelBox.x, width: e.labelBox.height, height: e.labelBox.width },
    })),
    width: r.height,
    // A title's word may widen the page beyond the lanes, which is no part of the flow (DD-081)
    height: r.title ? Math.max(...r.lanes.map((l) => l.x + l.width)) : r.width,
    // The title's band is checked on the page (titleProblems), not in flow space
    offsetX: (r.offsetY ?? 0) + (r.title?.size ?? 0),
    offsetY: undefined,
    title: undefined,
  };
}

/** Fonts measured as monospace or as wide, as the layout chooses them from the font family (DD-046; metrics.ts) */
const MONOSPACE_FONT = /mono|courier|consolas|menlo|monaco/i;
const WIDE_FONT = /^\s*["']?(verdana|dejavu sans|bitstream vera sans|geneva)\b/i;

/** How the layout measures text under these options (DD-029, DD-046) */
function textMeasure({ textWidthScale, textMetrics, fontFamily = "" }) {
  const chosen = textMetrics ?? (MONOSPACE_FONT.test(fontFamily) ? "monospace" : WIDE_FONT.test(fontFamily) ? "wide" : "proportional");
  return { ...(chosen === "monospace" ? { monospace: true } : {}), ...(chosen === "wide" ? { wide: true } : {}), ...(textWidthScale !== undefined && textWidthScale !== 1 ? { scale: textWidthScale } : {}) };
}

/**
 * The visible title (DD-081), on the page: its band lies above everything
 * else from the top of the drawing area, nothing else lies in it, its lines
 * are its text and fit the drawing's width (a line wider than the drawing
 * only where one word is), and without a title the drawing area is what it
 * was (no top edge above the lanes of vertical lanes).
 *
 * The lines are measured as the layout measured them: pass the options it
 * was given where they change the widths of text (`textWidthScale`,
 * `textMetrics`, `fontFamily`); without them, the default measure.
 *
 * @param result - LayoutResult
 * @param {{ textWidthScale?: number, textMetrics?: string, fontFamily?: string }} [options] - The layout's options
 * @returns Violations
 */
export function titleProblems(result, options = {}) {
  const problems = [];
  const t = result.title;
  const horizontal = result.orientation === "horizontal";
  if (!t) {
    if (!horizontal && result.offsetY !== undefined) problems.push(`a top edge above vertical lanes without a title: ${result.offsetY}`);
    return problems;
  }
  const top = result.offsetY ?? 0;
  const bottom = top + t.size;
  if (!(t.lines.length > 0) || t.lines.some((line) => line.trim() === "")) problems.push("title without lines, or with an empty one");
  if (t.lines.join("").replace(/\s+/g, "") !== t.text.replace(/\s+/g, "")) problems.push(`title lines differ from its text: ${JSON.stringify(t.lines)}`);
  if (Math.abs(t.size - (t.lines.length * t.lineHeight + 2 * t.padding)) > 0.01) problems.push(`title band (${t.size}) not as high as its lines`);
  if (!(t.fontSize > result.fontSize)) problems.push(`title not larger than the names of steps: ${t.fontSize}`);
  // Nothing else in the band: lanes, steps, arrows, labels all start at its bottom or below
  const tops = [
    ...result.lanes.map((l) => (horizontal ? l.y : 0)),
    ...result.nodes.map((n) => n.y - n.height / 2),
    ...result.edges.flatMap((e) => [e.from, ...e.waypoints, e.to].map((p) => p.y)),
    ...result.edges.filter((e) => e.labelBox).map((e) => e.labelBox.y),
  ];
  // With horizontal lanes the band of the phase titles stands right below the title's
  const phases = horizontal ? result.phaseHeaderSize ?? 0 : 0;
  if (tops.some((y) => y < bottom + phases - 0.01)) problems.push(`something lies in the band of the title: ${Math.min(...tops)} above ${bottom + phases}`);
  // The lines fit the drawing's width, where one word allows it
  const width = result.width - result.offsetX;
  const widest = Math.max(...t.lines.map((line) => getTextEm(line, { bold: true, ...textMeasure(options) }) * t.fontSize));
  if (widest > width) problems.push(`title line (${widest.toFixed(1)}) wider than the drawing (${width})`);
  return problems;
}

const ENTITY = /^&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/;

/**
 * Checks that a string is well-formed XML (DD-057): one root, balanced tags,
 * quoted and unique attributes, no raw `<` or stray `&` in text or values,
 * no "--" in comments, and only characters XML allows (DD-059).
 *
 * @param text - SVG or XML text
 * @returns Violations (empty when well-formed)
 */
export function xmlProblems(text) {
  const problems = [];
  // Characters outside XML 1.0's Char (DD-059): C0 controls other than tab,
  // LF, and CR; U+FFFE and U+FFFF; half a surrogate pair
  const forbidden = text.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDFFF]/u);
  if (forbidden) problems.push(`character not allowed in XML: U+${forbidden[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}`);
  const stack = [];
  let i = 0;
  let roots = 0;
  const n = text.length;
  const badText = (s, where) => {
    for (let k = 0; k < s.length; k++) {
      const c = s[k];
      if (c === "<") problems.push(`raw < in ${where}`);
      if (c === "&" && !ENTITY.test(s.slice(k))) problems.push(`bad & in ${where}: ${JSON.stringify(s.slice(k, k + 12))}`);
    }
  };
  while (i < n) {
    if (text[i] !== "<") {
      const j = text.indexOf("<", i);
      const t = text.slice(i, j === -1 ? n : j);
      badText(t, "text");
      if (stack.length === 0 && t.trim() !== "") problems.push(`text outside root: ${JSON.stringify(t.slice(0, 30))}`);
      i = j === -1 ? n : j;
      continue;
    }
    if (text.startsWith("<!--", i)) {
      const j = text.indexOf("-->", i + 4);
      if (j === -1) return [...problems, "unterminated comment"];
      if (text.slice(i + 4, j).includes("--")) problems.push("-- inside comment");
      i = j + 3;
      continue;
    }
    if (text.startsWith("<?", i)) {
      const j = text.indexOf("?>", i);
      if (j === -1) return [...problems, "unterminated PI"];
      i = j + 2;
      continue;
    }
    if (text.startsWith("<![CDATA[", i)) {
      const j = text.indexOf("]]>", i);
      if (j === -1) return [...problems, "unterminated CDATA"];
      i = j + 3;
      continue;
    }
    if (text.startsWith("<!", i)) {
      const j = text.indexOf(">", i);
      i = j + 1;
      continue;
    }
    if (text.startsWith("</", i)) {
      const j = text.indexOf(">", i);
      if (j === -1) return [...problems, "unterminated end tag"];
      const name = text.slice(i + 2, j).trim();
      const open = stack.pop();
      if (open !== name) problems.push(`mismatched end tag </${name}> for <${open}>`);
      i = j + 1;
      continue;
    }
    // Start tag: scan attributes respecting quotes
    let j = i + 1;
    while (j < n && /[^\s/>]/.test(text[j])) j++;
    const name = text.slice(i + 1, j);
    if (!/^[A-Za-z_][\w.:-]*$/.test(name)) problems.push(`bad tag name ${JSON.stringify(name)}`);
    const seen = new Set();
    let selfClosing = false;
    for (;;) {
      while (j < n && /\s/.test(text[j])) j++;
      if (j >= n) return [...problems, `unterminated start tag <${name}>`];
      if (text[j] === ">") {
        j++;
        break;
      }
      if (text[j] === "/") {
        if (text[j + 1] !== ">") problems.push(`stray / in <${name}>`);
        selfClosing = true;
        j += 2;
        break;
      }
      let k = j;
      while (k < n && /[^\s=/>]/.test(text[k])) k++;
      const attr = text.slice(j, k);
      if (!/^[A-Za-z_:][\w.:-]*$/.test(attr)) problems.push(`bad attribute name ${JSON.stringify(attr)} in <${name}>`);
      if (seen.has(attr)) problems.push(`duplicate attribute ${attr} in <${name}>`);
      seen.add(attr);
      while (k < n && /\s/.test(text[k])) k++;
      if (text[k] !== "=") {
        problems.push(`attribute ${attr} without value in <${name}>`);
        j = k;
        continue;
      }
      k++;
      while (k < n && /\s/.test(text[k])) k++;
      const q = text[k];
      if (q !== '"' && q !== "'") {
        problems.push(`unquoted value of ${attr} in <${name}>`);
        while (k < n && /[^\s>]/.test(text[k])) k++;
        j = k;
        continue;
      }
      const e = text.indexOf(q, k + 1);
      if (e === -1) return [...problems, `unterminated attribute value of ${attr}`];
      badText(text.slice(k + 1, e), `attribute ${attr} of <${name}>`);
      j = e + 1;
    }
    if (stack.length === 0) roots++;
    if (!selfClosing) stack.push(name);
    i = j;
  }
  if (stack.length > 0) problems.push(`unclosed tags: ${stack.join(", ")}`);
  if (roots !== 1) problems.push(`${roots} root elements`);
  return problems;
}

const BAD_VALUES = /\b(NaN|undefined|Infinity|null|\[object Object\])\b/;

/**
 * Checks a rendered SVG (DD-057): well-formed, no NaN or undefined in it,
 * unique ids (all with `idPrefix` when given), width and height matching
 * the viewBox, numeric attributes, every expected label's words present,
 * tabindex only when interactive.
 *
 * @param svg - SVG text
 * @param options - idPrefix, expectLabels, expectInteractive
 * @returns Violations
 */
export function svgProblems(svg, { idPrefix, expectLabels = [], expectInteractive } = {}) {
  const problems = xmlProblems(svg).map((p) => `xml: ${p}`);
  const bad = svg.match(BAD_VALUES);
  if (bad) problems.push(`bad value in output: ${bad[0]} near ${JSON.stringify(svg.slice(Math.max(0, bad.index - 40), bad.index + 20))}`);
  const ids = [...svg.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) problems.push(`duplicate ids: ${[...new Set(dup)].slice(0, 5).join(", ")}`);
  if (ids.some((id) => id === "")) problems.push("empty id");
  if (idPrefix) for (const id of ids) if (!id.startsWith(idPrefix)) problems.push(`id without prefix: ${id}`);
  // Root svg has width, height, viewBox consistent
  const m = /<svg[^>]*\swidth="([^"]+)"[^>]*\sheight="([^"]+)"[^>]*\sviewBox="([^"]+)"/.exec(svg);
  if (!m) problems.push("svg without width/height/viewBox");
  else {
    const [vx, vy, vw, vh] = m[3].split(/\s+/).map(Number);
    if (![vx, vy, vw, vh].every(Number.isFinite)) problems.push(`viewBox not finite: ${m[3]}`);
    if (Number(m[1]) !== vw || Number(m[2]) !== vh) problems.push(`width/height ${m[1]}x${m[2]} differ from viewBox ${m[3]}`);
  }
  // Every numeric-looking attribute finite
  for (const a of svg.matchAll(/\s(x|y|width|height|x1|y1|x2|y2|cx|cy|r|rx|ry|font-size|stroke-width)="([^"]*)"/g)) {
    if (a[2] !== "" && !/^-?\d+(\.\d+)?(px|em|%)?$/.test(a[2])) problems.push(`non-numeric ${a[1]}="${a[2]}"`);
  }
  const text = svg.replace(/<[^>]*>/g, " ");
  const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const plain = unescape(text);
  for (const label of expectLabels) {
    // Wrapped labels are split across tspans; check each word
    const words = label.split(/\s+/).filter(Boolean);
    for (const w of words) if (!plain.includes(w)) problems.push(`label text missing: ${JSON.stringify(w)} of ${JSON.stringify(label)}`);
  }
  if (expectInteractive === true && !/tabindex="0"/.test(svg)) problems.push("interactive without tabindex");
  if (expectInteractive === false && /tabindex=/.test(svg)) problems.push("tabindex without interactive");
  return problems;
}

const near = (a, b, eps = 0.51) => Math.abs(a - b) <= eps;

/**
 * Further geometry (DD-057): finite numbers, lanes tiling the drawing, every
 * node inside its lane, stubs on their node's outline, no zero-length or
 * doubled-back or collinear bends, label boxes with a size.
 *
 * @param result - LayoutResult
 * @param options - The layout's options that change how text is measured (see {@link titleProblems})
 * @returns Violations
 */
export function layoutProblems(result, options = {}) {
  const problems = [...titleProblems(result, options)];
  const horizontal = result.orientation === "horizontal";
  const { nodes, edges, lanes } = result;
  for (const [k, v] of Object.entries({ width: result.width, height: result.height, headerHeight: result.headerHeight, offsetX: result.offsetX })) {
    if (!Number.isFinite(v)) problems.push(`${k} not finite: ${v}`);
  }
  for (const n of nodes) {
    for (const k of ["x", "y", "width", "height"]) if (!Number.isFinite(n[k])) problems.push(`node ${n.id} ${k} not finite`);
    if (n.width <= 0 || n.height <= 0) problems.push(`node ${n.id} has no size`);
    if (n.lines && n.lines.join(" ").replace(/\s+/g, "") !== n.label.replace(/\s+/g, "")) problems.push(`wrapped lines differ from label: ${n.id}`);
  }
  // Lanes tile the drawing along the cross axis
  const sorted = [...lanes].sort((a, b) => (horizontal ? a.y - b.y : a.x - b.x));
  for (let i = 0; i < sorted.length; i++) {
    const l = sorted[i];
    const start = horizontal ? l.y : l.x;
    const size = horizontal ? l.height : l.width;
    if (!(size > 0)) problems.push(`lane ${l.alias} has no size`);
    if (i > 0) {
      const p = sorted[i - 1];
      const end = horizontal ? p.y + p.height : p.x + p.width;
      if (!near(end, start)) problems.push(`lanes ${p.alias}/${l.alias} do not tile: ${end} vs ${start}`);
    }
  }
  const laneOf = new Map(lanes.map((l) => [l.alias, l]));
  for (const n of nodes) {
    // A step across lanes reaches over all of them (spanProblems)
    if (n.type === "parallel" || n.lanes) continue;
    const alias = n.id.slice(0, n.id.indexOf(":"));
    const l = laneOf.get(alias);
    if (!l) {
      problems.push(`node ${n.id} in unknown lane`);
      continue;
    }
    const c = horizontal ? n.y : n.x;
    const half = horizontal ? n.height / 2 : n.width / 2;
    const start = horizontal ? l.y : l.x;
    const size = horizontal ? l.height : l.width;
    if (c - half < start - 0.51 || c + half > start + size + 0.51) problems.push(`node ${n.id} sticks out of its lane ${alias}`);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const e of edges) {
    const name = `${e.source}->${e.target}`;
    const pts = [e.from, ...e.waypoints, e.to];
    for (const p of pts) if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) problems.push(`edge ${name} point not finite`);
    // Stubs: inside the expanded box of their node
    for (const [p, id, what] of [[e.from, e.source, "from"], [e.to, e.target, "to"]]) {
      const nd = byId.get(id);
      if (!nd) {
        problems.push(`edge ${name} ${what} unknown node`);
        continue;
      }
      const b = box(nd, -1);
      if (p.x < b.left || p.x > b.right || p.y < b.top || p.y > b.bottom) problems.push(`edge ${name} ${what} point off its node`);
      const rect = !["decision", "start", "end"].includes(nd.type);
      if (rect) {
        const onEdge = near(p.x, nd.x - nd.width / 2) || near(p.x, nd.x + nd.width / 2) || near(p.y, nd.y - nd.height / 2) || near(p.y, nd.y + nd.height / 2);
        if (!onEdge) problems.push(`edge ${name} ${what} point not on the outline of ${id}`);
      }
    }
    // Segments: no zero length, no U-turn (a segment reversing along the previous one)
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (a.x === b.x && a.y === b.y) problems.push(`edge ${name} has a zero-length segment`);
      if (i >= 2) {
        const z = pts[i - 2];
        const d1 = { x: Math.sign(a.x - z.x), y: Math.sign(a.y - z.y) };
        const d2 = { x: Math.sign(b.x - a.x), y: Math.sign(b.y - a.y) };
        if ((d1.x !== 0 && d1.x === -d2.x) || (d1.y !== 0 && d1.y === -d2.y)) problems.push(`edge ${name} turns back on itself`);
        if ((d1.x !== 0 && d1.x === d2.x) || (d1.y !== 0 && d1.y === d2.y)) problems.push(`edge ${name} has a collinear bend`);
      }
    }
    if (e.labelBox && (!(e.labelBox.width > 0) || !(e.labelBox.height > 0))) problems.push(`edge ${name} label box has no size`);
  }
  return problems;
}

/**
 * Checks the text of the steps (DD-078, DD-079), on the page: the text
 * block of a note within its step, a paragraph of lines per note line, and
 * the numbers 1, 2, 3, ... in the order of the steps, on the steps of the
 * work only.
 *
 * @param result - LayoutResult
 * @returns Violations
 */
function stepTextProblems(result) {
  const problems = [];
  const { nodes } = result;
  // Notes (DD-078): the text block within its step, the lines of every paragraph
  for (const n of nodes) {
    if (n.noteLines === undefined) continue;
    if (n.type === "parallel") problems.push(`bar with a note: ${n.id}`);
    if (!(n.textWidth > 0 && n.textWidth <= Math.min(n.width, ...(n.parts ?? []).map((p) => p.width)))) problems.push(`text block of ${n.id} (${n.textWidth}) wider than its step (${n.width})`);
    if (n.noteLines.length !== (n.notes ?? []).length || n.noteLines.some((lines) => lines.length === 0)) problems.push(`note of ${n.id} drawn without its paragraphs`);
  }
  // Numbers (DD-079): 1, 2, 3, ... in the order of the steps, only on the steps of the work; none on a removed step of a difference (DD-090)
  const numbered = nodes.filter((n) => n.number !== undefined);
  if (numbered.some((n, k) => n.number !== k + 1 || n.change === "removed" || ["start", "end", "parallel", "datastore", "document"].includes(n.type))) {
    problems.push(`step numbers out of order or on the wrong steps: ${numbered.map((n) => `${n.number} ${n.type}`).join(", ")}`);
  }
  if (numbered.length > 0 && nodes.some((n) => n.number === undefined && n.change !== "removed" && ["normal", "decision", "subprocess", "timer", "message"].includes(n.type))) {
    problems.push("a step of the work without a number in a numbered diagram");
  }
  return problems;
}

/**
 * Checks what the library makes of a source that may be damaged (DD-058):
 * either a typed parse error with a line and a column inside the source,
 * the same from `locate()`, or a drawing that is well-formed XML. Layout
 * faults are not this check's business (see {@link checkLayout}).
 *
 * @param source - Any text
 * @param optionSets - Options to draw with (the default ones when left out)
 * @returns Violations
 */
export function mutationProblems(source, optionSets = [{}]) {
  const problems = [];
  // A carriage return alone ends a line too (DD-073), as the parser counts them
  const lineCount = source.split(/\r\n|\r|\n/).length;
  let parsed;
  try {
    parsed = parse(source);
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) return [`parse threw ${e?.constructor?.name}: ${e?.message}`];
    if (e.type !== "ParseError") problems.push(`parse threw a ${e.type}`);
    if (e.message !== "No lane definitions found") {
      if (!Number.isInteger(e.line) || e.line < 1 || e.line > lineCount) problems.push(`line ${e.line} is not in the source (${lineCount} lines): ${e.message}`);
      if (!Number.isInteger(e.column) || e.column < 1) problems.push(`column ${e.column}: ${e.message}`);
    }
    if (/undefined|\[object|NaN/.test(e.message)) problems.push(`message leaks a value: ${e.message}`);
    try {
      locate(source);
      problems.push("locate() accepts what parse() rejects");
    } catch (e2) {
      if (!(e2 instanceof SwimlaneProcessingError)) problems.push(`locate threw ${e2?.constructor?.name}`);
    }
    return problems.map((p) => `${p}\n${JSON.stringify(source)}`);
  }
  try {
    locate(source);
    checkDiagram(source);
    for (const options of optionSets) {
      for (const p of xmlProblems(renderLayout(layout(parsed, options), options))) problems.push(`drawing is not XML: ${p}`);
    }
  } catch (e) {
    // A layout may refuse a diagram, but only with the documented error
    if (!(e instanceof SwimlaneProcessingError)) problems.push(`${e?.constructor?.name}: ${e?.message}`);
  }
  return problems.map((p) => `${p}\n${JSON.stringify(source)}`);
}
