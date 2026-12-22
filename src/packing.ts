/**
 * Packed groups (DD-033, DD-044): equivalent steps of one lane, such as the
 * parts of a kit, are placed in a grid instead of one row each. Finds the
 * groups and gives the geometry of their grids; ranks.ts gives them their
 * rows and placement.ts their places.
 */

import type { ParseResult, Node, Edge } from "./types.js";
import { TRACK_PITCH, TRACK_MARGIN, nodeSize } from "./metrics.js";
import type { Metrics } from "./metrics.js";

/**
 * At least this many equivalent sibling steps in one lane are packed side by
 * side (DD-033)
 */
export const PACK_MIN = 4;

/** Minimum gap between the columns of a packed group: room for two trunks */
const PACK_GAP = 2 * TRACK_MARGIN + 4 * TRACK_PITCH;

/** Equivalent sibling steps packed into a grid inside their lane (DD-033). */
export interface PackGroup {
  /** Member node IDs in source order */
  readonly members: readonly string[];
  /** Columns of the grid */
  readonly columns: number;
  /**
   * A grid of parts whose arrows run as combs (in on the left, out on the
   * right). False for parallel branches of a fork, which sit in one row and
   * keep their normal ports so they drop straight from the bar.
   */
  readonly comb: boolean;
  /**
   * Most groups of its lane that may sit side by side with it, counting
   * itself (packedGroups: "side", DD-038); 1 when stacked
   */
  readonly sides: number;
  /**
   * Steps that feed a kit (a join bar gathering many arrows): the bar does
   * not stretch over their lanes, so it never blocks other lanes' rows
   */
  readonly feedsKit: boolean;
  /**
   * Width of each column: the widest member of all comb groups of the
   * lane, so that the columns of groups in one lane line up and share
   * their routing tracks
   */
  readonly columnWidth: number;
  /**
   * A step and the record beside it (DD-048), in this order. The step
   * stands on its lane's line like any other, so the flow through it stays
   * straight, and the record on one side of it (DD-074)
   */
  readonly record?: boolean;
}

/** Position of a packed node inside its group's grid. */
export interface PackSlot {
  readonly group: PackGroup;
  readonly column: number;
  /** Position among the groups side by side in the lane (packedGroups: "side") */
  readonly side?: number;
  /** For a step and its record: the side of the step the record stands on, 1 right (the default) or -1 left */
  readonly beside?: 1 | -1;
}

/** Free space between a step and the record beside it: as between the columns of a grid */
export function recordGap(m: Metrics): number {
  return Math.max(m.lanePadding, PACK_GAP);
}

/**
 * Chooses the side of every record (DD-074): the right of its step, or the
 * left when the step has an arrow to or from a step on its own row further
 * right and none further left, so that the record does not stand in the
 * way of that arrow.
 *
 * @param packs - The packed groups
 * @param edges - All arrows
 * @param ranks - The row of each step
 * @param laneIndex - Position of each lane, by its alias
 * @param laneOf - The lane of each step
 * @returns The groups, with the side of each record
 */
export function withRecordSides(
  packs: ReadonlyMap<string, PackSlot>,
  edges: readonly Edge[],
  ranks: ReadonlyMap<string, number>,
  laneIndex: ReadonlyMap<string, number>,
  laneOf: ReadonlyMap<string, string>
): Map<string, PackSlot> {
  const side = new Map<PackGroup, 1 | -1>();
  for (const { group } of packs.values()) {
    if (!group.record || side.has(group)) continue;
    const step = group.members[0];
    const lane = laneIndex.get(laneOf.get(step)!)!;
    // Lanes of the steps on its row that it has an arrow with, against its
    // own (0 for its record, which is in its lane)
    const across = edges
      .filter((e) => (e.from === step || e.to === step) && e.from !== e.to)
      .map((e) => (e.from === step ? e.to : e.from))
      .filter((other) => ranks.get(other) === ranks.get(step))
      .map((other) => laneIndex.get(laneOf.get(other)!)! - lane);
    side.set(group, across.some((d) => d > 0) && !across.some((d) => d < 0) ? -1 : 1);
  }
  return new Map([...packs].map(([id, slot]) => [id, slot.group.record ? { ...slot, beside: side.get(slot.group)! } : slot]));
}

/**
 * Horizontal distance between the columns of a packed group and the width
 * of its widest member.
 */
export function packGeometry(group: PackGroup, nodeById: ReadonlyMap<string, Node>, m: Metrics): { width: number; pitch: number } {
  const width = group.columnWidth || Math.max(...group.members.map((id) => nodeSize(nodeById.get(id)!, m).width));
  // Each gap carries the comb out of one column and the comb into the next
  return { width, pitch: width + Math.max(m.lanePadding, PACK_GAP) };
}

/** Width a packed group needs for all its columns. */
export function packWidth(group: PackGroup, nodeById: ReadonlyMap<string, Node>, m: Metrics): number {
  const { width, pitch } = packGeometry(group, nodeById, m);
  return (group.columns - 1) * pitch + width;
}

/** Gap between packed groups side by side: room for a comb out and a comb in */
export function sideGap(m: Metrics): number {
  return 2 * Math.max(m.lanePadding, PACK_GAP);
}

/**
 * Widths of the side-by-side positions of packed groups in each lane
 * (packedGroups: "side"): each position is as wide as its widest group.
 */
export function sideWidths(
  nodes: readonly Node[],
  packs: ReadonlyMap<string, PackSlot>,
  m: Metrics
): Map<string, number[]> {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const widths = new Map<string, number[]>();
  for (const [id, slot] of packs) {
    // A step with its record is no grid: it stands on the lane's line like a plain step
    if (slot.side === undefined || slot.group.record) continue;
    const lane = nodeById.get(id)!.lane;
    if (!widths.has(lane)) widths.set(lane, []);
    const list = widths.get(lane)!;
    list[slot.side] = Math.max(list[slot.side] ?? 0, packWidth(slot.group, nodeById, m));
  }
  return widths;
}

/** Width of packed groups side by side, including the gaps between them. */
export function sideTotal(widths: readonly number[], m: Metrics): number {
  return widths.reduce((sum, w) => sum + w, 0) + (widths.length - 1) * sideGap(m);
}

/**
 * Finds groups of equivalent sibling steps: steps in the same lane (and the
 * same phase) with the same shape, the same predecessors, and the same
 * successors, connected only by unlabeled arrows that are not loops. Such steps (for example the parts
 * that go into one kit) carry the same meaning in the flow, so they are
 * packed side by side in a grid instead of taking one row each. The grid is
 * about as wide as it is tall.
 *
 * @param nodes - All nodes
 * @param edges - All edges
 * @param backEdges - Indices of loop-closing edges
 * @param m - Layout metrics (for the grid's proportions)
 * @param side - Groups of one lane will sit side by side (DD-038): make each
 *   narrower, so that the groups together are about as wide as they are tall
 * @returns Map from member node ID to its slot
 */
export function findPackGroups(
  nodes: readonly Node[],
  edges: ParseResult["edges"],
  backEdges: ReadonlySet<number>,
  m: Metrics,
  side = false
): Map<string, PackSlot> {
  const packable = new Set(["normal", "subprocess", "datastore", "document"]);
  const excluded = new Set<string>();
  const preds = new Map<string, Set<string>>();
  const succs = new Map<string, Set<string>>();
  edges.forEach((e, i) => {
    if (e.label !== null || backEdges.has(i) || e.from === e.to) {
      excluded.add(e.from);
      excluded.add(e.to);
      return;
    }
    if (!succs.has(e.from)) succs.set(e.from, new Set());
    succs.get(e.from)!.add(e.to);
    if (!preds.has(e.to)) preds.set(e.to, new Set());
    preds.get(e.to)!.add(e.from);
  });
  // A step in a grid has one port in and one out, and arrows share a port
  // only when they are of one kind (DD-048): a step with two kinds of arrows
  // in, or two kinds out, stays out of grids
  const mixed = new Set<string>();
  const kindsIn = new Map<string, Set<string>>();
  const kindsOut = new Map<string, Set<string>>();
  for (const e of edges) {
    const kind = `${e.line ?? "solid"}|${e.heads ?? "end"}`;
    for (const [kinds, id] of [[kindsOut, e.from], [kindsIn, e.to]] as const) {
      if (!kinds.has(id)) kinds.set(id, new Set());
      if (kinds.get(id)!.add(kind).size > 1) mixed.add(id);
    }
  }
  // Attached records (DD-048): a data store or document that one step of
  // its lane writes to with a line without a head or a dotted arrow, and
  // that nothing else touches, sits beside that step on its row
  const touching = new Map<string, number>();
  for (const e of edges) {
    touching.set(e.from, (touching.get(e.from) ?? 0) + 1);
    touching.set(e.to, (touching.get(e.to) ?? 0) + 1);
  }
  const nodeOf = new Map(nodes.map((n) => [n.id, n]));
  const attached: [Node, Node][] = [];
  edges.forEach((e, i) => {
    const step = nodeOf.get(e.from)!;
    const record = nodeOf.get(e.to)!;
    const quiet = e.heads === "none" || e.line === "dotted";
    if (!quiet || backEdges.has(i) || e.from === e.to) return;
    if (record.type !== "datastore" && record.type !== "document") return;
    if (touching.get(record.id) !== 1 || record.lane !== step.lane || step.type === "parallel") return;
    // A step across lanes is never a member of a grid, nor gets a record beside it
    if (step.lanes || record.lanes) return;
    // A record of another phase stands in that phase's rows (DD-075)
    if (record.phase !== step.phase) return;
    if (excluded.has(step.id) && attached.some(([s]) => s.id === step.id)) return;
    if (attached.some(([s]) => s.id === step.id)) return;
    attached.push([step, record]);
    excluded.add(step.id);
    excluded.add(record.id);
  });
  // Steps of two phases stand in different rows, so they make no grid together (DD-075)
  const key = (n: Node): string =>
    [n.lane, n.type, [...(preds.get(n.id) ?? [])].sort().join("\u0000"), [...(succs.get(n.id) ?? [])].sort().join("\u0000"), ...(n.phase === undefined ? [] : [n.phase])].join("\u0001");
  const byKey = new Map<string, Node[]>();
  for (const n of nodes) {
    if (!packable.has(n.type) || excluded.has(n.id) || n.lanes) continue;
    if (!preds.has(n.id) && !succs.has(n.id)) continue;
    const k = key(n);
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(n);
  }
  const slots = new Map<string, PackSlot>();
  for (const [step, record] of attached) {
    const group: PackGroup = { members: [step.id, record.id], columns: 2, comb: false, sides: 1, feedsKit: false, columnWidth: 0, record: true };
    slots.set(step.id, { group, column: 0 });
    slots.set(record.id, { group, column: 1 });
  }
  /** Comb groups to make, and how many groups of a lane become ready together */
  const candidates: { members: Node[]; intoKit: boolean; key: string }[] = [];
  const stacked = new Map<string, number>();
  /** Comb groups with the key of the groups that become ready together */
  const combs: { group: { -readonly [K in keyof PackGroup]: PackGroup[K] }; key: string; width: number; height: number }[] = [];
  // Plain arrows into each node, for kits (join bars that gather many parts)
  const gathered = new Map<string, number>();
  for (const [id, from] of preds) gathered.set(id, from.size);
  const typeOf = new Map(nodes.map((n) => [n.id, n.type]));
  for (const members of byKey.values()) {
    // Parallel branches of one fork into the same lane sit side by side in
    // one row, even when there are only two of them
    const fromFork = [...(preds.get(members[0].id) ?? [])].every((id) => typeOf.get(id) === "parallel");
    if (fromFork && members.length >= 2 && preds.has(members[0].id)) {
      const group: PackGroup = { members: members.map((n) => n.id), columns: members.length, comb: false, sides: 1, feedsKit: false, columnWidth: 0 };
      members.forEach((n, k) => slots.set(n.id, { group, column: k }));
      continue;
    }
    // Parts into a kit: steps whose only successor is a join bar that
    // gathers many arrows are packed even when there are few of them, so
    // the bar stays in its own lane and does not block other lanes' rows
    const succ = [...(succs.get(members[0].id) ?? [])];
    const intoKit = succ.length === 1 && typeOf.get(succ[0]) === "parallel" && (gathered.get(succ[0]) ?? 0) >= PACK_MIN;
    const parts = members.filter((n) => !mixed.has(n.id));
    if (parts.length === 0) continue;
    if (intoKit && parts.length === 1) {
      // A single part keeps its normal arrow (a comb of one only costs routing)
      const group: PackGroup = { members: [parts[0].id], columns: 1, comb: false, sides: 1, feedsKit: true, columnWidth: 0 };
      slots.set(parts[0].id, { group, column: 0 });
      continue;
    }
    if (parts.length < PACK_MIN && !intoKit) continue;
    const key = [parts[0].lane, [...(preds.get(parts[0].id) ?? [])].sort().join("\u0000")].join("\u0001");
    candidates.push({ members: parts, intoKit, key });
    stacked.set(key, (stacked.get(key) ?? 0) + 1);
  }
  // One column width per lane
  const laneColumn = new Map<string, number>();
  for (const { members } of candidates) {
    const widest = Math.max(...members.map((n) => nodeSize(n, m).width));
    laneColumn.set(members[0].lane, Math.max(laneColumn.get(members[0].lane) ?? 0, widest));
  }
  for (const { members, intoKit, key } of candidates) {
    const width = laneColumn.get(members[0].lane)!;
    const pitch = width + Math.max(m.lanePadding, PACK_GAP);
    // A grid about as wide as tall; when g groups of a lane become ready
    // together and stack (the default), each is g times as wide as tall, so
    // the lane's block stays about square and each group's rows stay next
    // to the kit it feeds
    const share = side ? 1 : stacked.get(key)!;
    const columns = Math.min(
      members.length,
      Math.max(2, Math.ceil(Math.sqrt((members.length * m.rowHeight * share) / pitch)))
    );
    const group: PackGroup = { members: members.map((n) => n.id), columns, comb: true, sides: 1, feedsKit: intoKit, columnWidth: width };
    members.forEach((n, k) => slots.set(n.id, { group, column: k % columns }));
    combs.push({ group, key, width: columns * pitch, height: Math.ceil(members.length / columns) * m.rowHeight });
  }
  if (!side) return slots;
  // Groups side by side (DD-038): the groups that become ready together
  // (same lane, same predecessors) are tiled about as wide as tall
  const tiles = new Map<string, { count: number; width: number; height: number }>();
  for (const c of combs) {
    const t = tiles.get(c.key) ?? { count: 0, width: 0, height: 0 };
    tiles.set(c.key, { count: t.count + 1, width: t.width + c.width, height: t.height + c.height });
  }
  for (const c of combs) {
    const t = tiles.get(c.key)!;
    // n groups of average size w by h, s to a row of groups, make a block
    // of s * w by (n / s) * h: square when s = sqrt(n * h / w)
    // (rounded up: the option asks for groups side by side)
    c.group.sides = Math.max(1, Math.min(t.count, Math.ceil(Math.sqrt((t.count * t.height) / t.width))));
  }
  return slots;
}

/**
 * IDs of packed nodes that fork/join bars do not stretch over: combs reach
 * the bar through their trunk, kit feeders through their own arrow.
 */
export function barExcluded(packs: ReadonlyMap<string, PackSlot>): Set<string> {
  return new Set([...packs].filter(([, slot]) => slot.group.comb || slot.group.feedsKit).map(([id]) => id));
}

/**
 * Numbers the packed groups, for the router: arrows of one group into the
 * same node may merge.
 */
export function packGroupNumbers(packs: ReadonlyMap<string, PackSlot>): Map<string, number> {
  const numbers = new Map<PackGroup, number>();
  const result = new Map<string, number>();
  for (const [id, slot] of packs) {
    if (!slot.group.comb) continue;
    if (!numbers.has(slot.group)) numbers.set(slot.group, numbers.size);
    result.set(id, numbers.get(slot.group)!);
  }
  return result;
}
