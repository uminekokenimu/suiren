/**
 * The row (rank) of each step: the back edges of loops are taken out, a
 * step sits below its predecessors or beside them in another lane (DD-009),
 * packed groups take their rows as a block (DD-033), fork/join bars move
 * below whatever stands in the lanes they span, the steps of a phase come
 * below all steps of the phases before it (DD-075), and flows that share no
 * arrow stand one below the other where they would be woven into each other
 * in a lane (DD-133).
 */

import type { ParseResult, Node } from "./types.js";
import { SwimlaneProcessingError } from "./types.js";
import { PACK_MIN, barExcluded } from "./packing.js";
import type { PackGroup, PackSlot } from "./packing.js";
import { flowParts, flowTurns, followWoven } from "./flows.js";
import type { FlowPart } from "./flows.js";

/** Rounds of moving fork/join bars below nodes that block their span */
const MAX_BAR_ROUNDS = 8;

/**
 * The stage of each step (DD-075): 0 for a step that belongs to no phase,
 * and one more than the position of its phase otherwise. Stages take their
 * rows one after the other.
 *
 * @param parseResult - Parsed nodes and phases
 * @returns Map from node ID to stage, or null for a diagram without phases
 */
export function phaseStages(parseResult: Pick<ParseResult, "nodes" | "phases">): Map<string, number> | null {
  const { nodes, phases } = parseResult;
  if (!phases || phases.length === 0) return null;
  const index = new Map(phases.map((p, i) => [p.name, i + 1]));
  return new Map(nodes.map((n) => [n.id, n.phase === undefined ? 0 : index.get(n.phase) ?? 0]));
}

/**
 * Builds an adjacency list from edges.
 *
 * @param edges - List of edges from parser
 * @returns Map from node ID to list of successor node IDs
 */
export function buildAdjacencyList(
  edges: ParseResult["edges"]
): Map<string, string[]> {
  const adj = new Map<string, string[]>();
  for (const edge of edges) {
    if (!adj.has(edge.from)) {
      adj.set(edge.from, []);
    }
    adj.get(edge.from)!.push(edge.to);
  }
  return adj;
}

/**
 * Builds a reverse adjacency list (predecessors).
 *
 * @param edges - List of edges from parser
 * @returns Map from node ID to list of predecessor node IDs
 */
export function buildPredecessorList(
  edges: ParseResult["edges"]
): Map<string, string[]> {
  const pred = new Map<string, string[]>();
  for (const edge of edges) {
    if (!pred.has(edge.to)) {
      pred.set(edge.to, []);
    }
    pred.get(edge.to)!.push(edge.from);
  }
  return pred;
}

/**
 * Finds start nodes (nodes with no incoming edges).
 *
 * @param nodes - All nodes
 * @param predecessors - Predecessor map
 * @returns Array of start node IDs
 */
function findStartNodes(
  nodes: readonly Node[],
  predecessors: Map<string, string[]>
): string[] {
  return nodes
    .filter((node) => {
      const preds = predecessors.get(node.id);
      return !preds || preds.length === 0;
    })
    .map((node) => node.id);
}

/**
 * Runs one depth-first search and returns the edges that close a loop.
 *
 * @param nodes - All nodes, in source order
 * @param edges - All edges, in source order
 * @param reverseEdges - Follow each node's outgoing edges in reverse source order
 * @param given - Edges that lead back by definition and are not followed
 * @returns Indices of back edges, with the given ones
 */
function backEdgesByDfs(
  nodes: readonly Node[],
  edges: ParseResult["edges"],
  reverseEdges: boolean,
  given: ReadonlySet<number>
): Set<number> {
  const outgoing = new Map<string, number[]>();
  const hasIncoming = new Set<string>();
  edges.forEach((edge, index) => {
    if (given.has(index)) return;
    const list = outgoing.get(edge.from) ?? [];
    list.push(index);
    outgoing.set(edge.from, list);
    hasIncoming.add(edge.to);
  });
  if (reverseEdges) {
    for (const list of outgoing.values()) list.reverse();
  }

  const state = new Map<string, "active" | "done">();
  const backEdges = new Set<number>(given);
  const roots = [
    ...nodes.filter((n) => !hasIncoming.has(n.id)),
    ...nodes.filter((n) => hasIncoming.has(n.id)),
  ];

  for (const root of roots) {
    if (state.has(root.id)) continue;
    // Iterative DFS: each frame holds a node and the position in its edge list
    const stack: { id: string; next: number }[] = [{ id: root.id, next: 0 }];
    state.set(root.id, "active");
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const list = outgoing.get(frame.id) ?? [];
      if (frame.next >= list.length) {
        state.set(frame.id, "done");
        stack.pop();
        continue;
      }
      const index = list[frame.next++];
      const target = edges[index].to;
      const targetState = state.get(target);
      if (targetState === "active") {
        backEdges.add(index);
      } else if (targetState === undefined) {
        state.set(target, "active");
        stack.push({ id: target, next: 0 });
      }
    }
  }
  return backEdges;
}

/**
 * Finds the edges that close a loop (back edges), so that ranks can be
 * assigned on the remaining acyclic graph (DD-014).
 *
 * A depth-first search starts from the nodes without incoming edges, then
 * from any node not reached yet, both in source order. It runs twice, once
 * following each node's edges in source order and once in reverse, and the
 * run that finds fewer back edges wins; on a tie, the run whose remaining
 * flow is shorter wins (then source order). Fewer and shorter detours is
 * what a reader expects: in "Resolved? --No--> Reopen -->
 * Investigate", the single edge back to Investigate is the loop, not every
 * edge that reaches Resolved?.
 *
 * An arrow from a step of a later phase to a step of an earlier one leads
 * back whatever the order of the lines (DD-075): the steps of a phase stand
 * below those of the phases before it. Such arrows are taken out first,
 * and the search runs on the rest.
 *
 * @param nodes - All nodes, in source order
 * @param edges - All edges, in source order
 * @param stages - The stage of each step (see {@link phaseStages}), or null without phases
 * @returns Indices of back edges
 */
export function findBackEdges(nodes: readonly Node[], edges: ParseResult["edges"], stages: ReadonlyMap<string, number> | null = null): Set<number> {
  const given = new Set<number>();
  if (stages) {
    edges.forEach((e, i) => {
      if (stages.get(e.from)! > stages.get(e.to)!) given.add(i);
    });
  }
  const forward = backEdgesByDfs(nodes, edges, false, given);
  if (forward.size === given.size) return forward;
  const reverse = backEdgesByDfs(nodes, edges, true, given);
  if (reverse.size !== forward.size) {
    return reverse.size < forward.size ? reverse : forward;
  }
  // Same number of loops: keep the one that gives the shorter main flow
  return longestPath(nodes, edges, reverse) < longestPath(nodes, edges, forward)
    ? reverse
    : forward;
}

/**
 * Length (in edges) of the longest path once the given back edges are
 * removed; used to compare loop choices.
 *
 * @param nodes - All nodes
 * @param edges - All edges
 * @param backEdges - Edges to ignore
 * @returns Number of edges on the longest path
 */
function longestPath(
  nodes: readonly Node[],
  edges: ParseResult["edges"],
  backEdges: ReadonlySet<number>
): number {
  const indegree = new Map(nodes.map((n) => [n.id, 0]));
  const outgoing = new Map<string, string[]>();
  edges.forEach((e, i) => {
    if (backEdges.has(i)) return;
    indegree.set(e.to, (indegree.get(e.to) ?? 0) + 1);
    const list = outgoing.get(e.from) ?? [];
    list.push(e.to);
    outgoing.set(e.from, list);
  });
  const depth = new Map(nodes.map((n) => [n.id, 0]));
  const queue = nodes.filter((n) => indegree.get(n.id) === 0).map((n) => n.id);
  let longest = 0;
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const next of outgoing.get(id) ?? []) {
      depth.set(next, Math.max(depth.get(next)!, depth.get(id)! + 1));
      longest = Math.max(longest, depth.get(next)!);
      indegree.set(next, indegree.get(next)! - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  return longest;
}

/**
 * Lanes each fork/join bar will stretch across (see stretchBars): a fork's
 * branches, a join's incoming lanes, and the bar's own lane.
 *
 * @returns Map from bar ID to its first and last lane index
 */
/**
 * The positions of the lanes that each step across lanes covers, in order
 * (none for a step in one lane).
 */
function coveredLanes(nodes: readonly Node[], laneIndex: ReadonlyMap<string, number>): Map<string, readonly number[]> {
  return new Map(nodes.filter((n) => n.lanes !== undefined).map((n) => [n.id, n.lanes!.map((alias) => laneIndex.get(alias)!)]));
}

/**
 * The lane of a step nearest to the lane at position `other`: one of its
 * covered lanes for a step across lanes (of two as near, the earlier one;
 * DD-124), else its own lane `lane`.
 */
function nearestLane(cover: readonly number[] | undefined, lane: number, other: number): number {
  if (!cover) return lane;
  return cover.reduce((best, at) => (Math.abs(at - other) < Math.abs(best - other) ? at : best));
}

function barSpans(
  nodes: readonly Node[],
  adjacency: Map<string, string[]>,
  predecessors: Map<string, string[]>,
  laneIndex: ReadonlyMap<string, number>,
  packed: ReadonlySet<string>
): Map<string, { lo: number; hi: number }> {
  const laneOf = new Map(nodes.map((n) => [n.id, laneIndex.get(n.lane)!]));
  const covers = coveredLanes(nodes, laneIndex);
  const spans = new Map<string, { lo: number; hi: number }>();
  for (const bar of nodes.filter((n) => n.type === "parallel")) {
    const outgoing = (adjacency.get(bar.id) ?? []).filter((id) => id !== bar.id);
    const incoming = (predecessors.get(bar.id) ?? []).filter((id) => id !== bar.id);
    const neighbors =
      outgoing.length >= 2 && incoming.length < 2
        ? outgoing
        : incoming.length >= 2 && outgoing.length < 2
          ? incoming
          : [...outgoing, ...incoming];
    // A step across lanes reaches the bar from its covered lane nearest the bar's
    const own = laneOf.get(bar.id)!;
    const lanes = [bar.id, ...neighbors.filter((id) => !packed.has(id))].map((id) => nearestLane(covers.get(id), laneOf.get(id)!, own));
    spans.set(bar.id, { lo: Math.min(...lanes), hi: Math.max(...lanes) });
  }
  return spans;
}

/**
 * Assigns ranks, then moves every fork/join bar that shares its row with a
 * node in a lane it spans one row further down, and repeats. Moving the bar
 * rather than the node keeps the other lanes' flows straight, and the bar
 * can then reach all its branches.
 *
 * Flows that share no arrow and come out woven into each other in a lane
 * are ranked again one after the other, the one that begins higher first,
 * until no two are (DD-133). A diagram of one flow is ranked once.
 *
 * @param flows - The flow of each step (see `flowNumbers`)
 */
export function assignRanksAroundBars(
  nodes: readonly Node[],
  adjacency: Map<string, string[]>,
  predecessors: Map<string, string[]>,
  staircase: boolean,
  laneIndex: ReadonlyMap<string, number>,
  packs: ReadonlyMap<string, PackSlot>,
  sides: Map<PackGroup, number> | null,
  stages: ReadonlyMap<string, number> | null,
  flows: ReadonlyMap<string, number>
): Map<string, number> {
  const spans = barSpans(nodes, adjacency, predecessors, laneIndex, barExcluded(packs));
  const covers = coveredLanes(nodes, laneIndex);
  const laneOf = new Map(nodes.map((n) => [n.id, laneIndex.get(n.lane)!]));
  /** The lanes a step takes on its row: all that a bar or a step across lanes reaches over */
  const reach = (id: string): { lo: number; hi: number } => {
    const cover = covers.get(id);
    if (cover) return { lo: cover[0], hi: cover[cover.length - 1] };
    return spans.get(id) ?? { lo: laneOf.get(id)!, hi: laneOf.get(id)! };
  };

  const rank = (turns: ReadonlyMap<string, number> | null, parts: ReadonlyMap<string, FlowPart> | null): Map<string, number> => {
    const barMinRanks = new Map<string, number>();
    const assign = (): Map<string, number> => assignRanks(nodes, adjacency, predecessors, staircase, laneIndex, spans, barMinRanks, packs, sides, stages, turns, parts);
    let ranks = assign();
    for (let round = 0; round < MAX_BAR_ROUNDS; round++) {
      let moved = false;
      for (const [bar, { lo, hi }] of spans) {
        const row = ranks.get(bar);
        const blocked = nodes.some((n) => {
          const lane = laneIndex.get(n.lane)!;
          // A step across lanes blocks every lane it covers
          const [first, last] = n.lanes ? [laneIndex.get(n.lanes[0])!, laneIndex.get(n.lanes[n.lanes.length - 1])!] : [lane, lane];
          return n.id !== bar && ranks.get(n.id) === row && last >= lo && first <= hi;
        });
        if (blocked && row !== undefined) {
          barMinRanks.set(bar, row + 1);
          moved = true;
        }
      }
      if (!moved) break;
      ranks = assign();
    }
    return ranks;
  };

  let ranks = rank(stages, null);
  if (!nodes.some((n) => flows.get(n.id)! > 0)) return ranks;
  const parts = flowParts(nodes, flows, stages, ranks);
  while (followWoven(parts, ranks, reach)) ranks = rank(flowTurns(parts), parts);
  return ranks;
}

/**
 * Assigns ranks to nodes using BFS from start nodes.
 * Rank = max predecessor rank + 1, but if that lane+rank cell is
 * already occupied, increment rank until a free cell is found (DD-009).
 * The graph must be acyclic (back edges removed, see findBackEdges).
 *
 * @param nodes - All nodes
 * @param adjacency - Adjacency list
 * @param predecessors - Predecessor list
 * @param staircase - Put every successor at least one row lower, even across lanes
 * @param laneIndex - Position of each lane alias from left to right
 * @param spans - Lanes each fork/join bar spans (see barSpans)
 * @param barMinRanks - Lowest allowed row of bars that had to move down
 * @param packs - Packed sibling groups: a group takes consecutive rows as a block
 * @param sides - When given, groups of one lane may sit side by side on the
 *   same rows (DD-038); filled with each group's position from the left
 * @param stages - The stage of each step (see {@link phaseStages}): the steps
 *   of a stage get their rows below all steps of the stages before it
 *   (DD-075). No arrow may lead from a later stage to an earlier one (see
 *   {@link findBackEdges})
 * @param turns - The turn of each step: the steps of a turn get their rows
 *   when all steps of the turns before it have theirs. The stages, or the
 *   finer turns of flows that follow each other (see `flowTurns`)
 * @param parts - The part of a flow each step belongs to: it stands below
 *   the parts it follows (DD-133)
 * @returns Map from node ID to rank
 * @throws SwimlaneProcessingError if the graph still contains a cycle (internal error)
 */
function assignRanks(
  nodes: readonly Node[],
  adjacency: Map<string, string[]>,
  predecessors: Map<string, string[]>,
  staircase: boolean,
  laneIndex: ReadonlyMap<string, number>,
  spans: ReadonlyMap<string, { lo: number; hi: number }>,
  barMinRanks: ReadonlyMap<string, number>,
  packs: ReadonlyMap<string, PackSlot>,
  sides: Map<PackGroup, number> | null,
  stages: ReadonlyMap<string, number> | null,
  turns: ReadonlyMap<string, number> | null,
  parts: ReadonlyMap<string, FlowPart> | null
): Map<string, number> {
  const ranks = new Map<string, number>();
  sides?.clear();
  /** Side positions taken on rows that only packed groups use, per lane+rank cell */
  const sidesTaken = new Map<string, Set<number>>();
  const startNodes = findStartNodes(nodes, predecessors);

  // Build node ID to lane and type lookups
  const nodeLanes = new Map(nodes.map((n) => [n.id, n.lane]));
  const nodeTypes = new Map(nodes.map((n) => [n.id, n.type]));
  /** The lanes each step across lanes covers */
  const covers = coveredLanes(nodes, laneIndex);

  // Track occupied lane+rank cells
  const occupiedCells = new Set<string>();
  const laneAliases = [...laneIndex.entries()].sort((a, b) => a[1] - b[1]).map(([alias]) => alias);
  /** Direction (-1 left, +1 right) of the same-row handoff that put a node on its row */
  const rowDirection = new Map<string, number>();

  /**
   * Rows to step down between a predecessor and a successor (DD-017):
   * a step in the same lane, into or out of a fork/join bar, or with the
   * staircase layout goes one row down. A handoff to another lane stays on
   * the row unless it would reverse the direction the row is already
   * flowing in, or a lane in between already has a node on that row; then
   * the flow would run back over itself, so it steps down as well.
   */
  function rowStep(pred: string, successor: string): number {
    const bar = nodeTypes.get(pred) === "parallel" || nodeTypes.get(successor) === "parallel";
    let from = laneIndex.get(nodeLanes.get(pred)!)!;
    let to = laneIndex.get(nodeLanes.get(successor)!)!;
    if (covers.size > 0) {
      // Between steps across lanes, the lanes of the two that stand nearest each other
      from = nearestLane(covers.get(pred), from, nearestLane(covers.get(successor), to, from));
      to = nearestLane(covers.get(successor), to, from);
    }
    if (staircase || bar || from === to) return 1;
    const direction = Math.sign(to - from);
    const previous = rowDirection.get(pred) ?? 0;
    if (previous !== 0 && previous !== direction) return 1;
    const rank = ranks.get(pred)!;
    for (let i = Math.min(from, to) + 1; i < Math.max(from, to); i++) {
      if (occupiedCells.has(`${laneAliases[i]}:${rank}`)) return 1;
    }
    return 0;
  }

  /** The first row from `minRank` on that is free in every one of the lanes */
  function firstFreeRow(lanes: readonly string[], minRank: number): number {
    let rank = minRank;
    while (lanes.some((alias) => occupiedCells.has(`${alias}:${rank}`))) rank++;
    return rank;
  }

  /**
   * Assigns a rank to a node, ensuring no lane+rank collision. A fork/join
   * bar starts no higher than its minimum from `barMinRanks` and takes the
   * first row that is free across all lanes it will span.
   */
  function assignRankToNode(nodeId: string, minRank: number): void {
    const lane = nodeLanes.get(nodeId)!;
    const slot = packs.get(nodeId);
    if (slot) {
      // The whole group takes a block of consecutive free rows in its lane
      const { members, columns } = slot.group;
      const rows = Math.ceil(members.length / columns);
      // A side position is free on a row nobody uses, or on a row that only
      // other groups use at other positions (side by side, DD-038)
      const fits = (first: number, side: number): boolean => {
        for (let r = first; r < first + rows; r++) {
          const cell = `${lane}:${r}`;
          if (!occupiedCells.has(cell)) continue;
          const taken = sidesTaken.get(cell);
          if (!sides || !taken || taken.has(side)) return false;
        }
        return true;
      };
      let first = minRank;
      let side = 0;
      for (;;) {
        // Beyond the rightmost position taken on these rows, one is always free
        let limit = 0;
        for (let r = first; sides && r < first + rows; r++) {
          for (const k of sidesTaken.get(`${lane}:${r}`) ?? []) limit = Math.max(limit, k + 1);
        }
        side = [...Array(Math.min(limit + 1, slot.group.sides)).keys()].find((k) => fits(first, k)) ?? -1;
        if (side >= 0) break;
        first++;
      }
      members.forEach((id, k) => ranks.set(id, first + Math.floor(k / columns)));
      for (let r = first; r < first + rows; r++) {
        const cell = `${lane}:${r}`;
        occupiedCells.add(cell);
        if (!sidesTaken.has(cell)) sidesTaken.set(cell, new Set());
        sidesTaken.get(cell)!.add(side);
      }
      sides?.set(slot.group, side);
      return;
    }
    const bar = nodeTypes.get(nodeId) === "parallel" ? spans.get(nodeId)! : null;
    const cover = covers.get(nodeId);
    // The lanes whose cells must be free: those a bar will span, the whole reach of a step
    // across lanes (a lane in between gives the row to its thin part), or the step's own
    const lanes = bar ? laneAliases.slice(bar.lo, bar.hi + 1) : cover ? laneAliases.slice(cover[0], cover[cover.length - 1] + 1) : [lane];
    const rank = firstFreeRow(lanes, bar ? Math.max(minRank, barMinRanks.get(nodeId) ?? 0) : minRank);
    ranks.set(nodeId, rank);
    // A bar takes the cell of its own lane alone
    for (const alias of bar ? [lane] : lanes) occupiedCells.add(`${alias}:${rank}`);
  }

  // Line-side kits (DD-042): a join bar gathering many arrows whose only
  // step after it is in its own lane is placed right above that step, as
  // late as possible, instead of as soon as its parts are ready; otherwise
  // the kits for later steps would take the rows that the steps before
  // them need
  const kitsOf = new Map<string, string[]>();
  for (const n of nodes) {
    const after = adjacency.get(n.id) ?? [];
    if (n.type !== "parallel" || after.length !== 1 || (predecessors.get(n.id) ?? []).length < PACK_MIN) continue;
    const step = after[0];
    if (nodeLanes.get(step) !== n.lane || nodeTypes.get(step) === "parallel" || packs.has(step) || covers.has(step)) continue;
    // A kit of another phase than its step cannot wait for it
    if (stages && stages.get(step) !== stages.get(n.id)) continue;
    kitsOf.set(step, [...(kitsOf.get(step) ?? []), n.id]);
  }
  const kitStep = new Set([...kitsOf.values()].flat());
  /** Lowest rows of kits whose parts are ready, waiting for their step */
  const deferred = new Map<string, number>();

  /**
   * Ranks a step together with its waiting kits: the first row from
   * `minRank` where the step and, right above it, one free row per kit fit.
   */
  function assignWithKits(nodeId: string, minRank: number, kits: readonly string[]): void {
    const lane = nodeLanes.get(nodeId)!;
    // The kit that is ready last sits nearest to the step
    const order = [...kits].sort((a, b) => deferred.get(b)! - deferred.get(a)!);
    const lowest = (k: string): number => Math.max(deferred.get(k)!, barMinRanks.get(k) ?? 0);
    let rank = minRank;
    for (;;) {
      const fits =
        !occupiedCells.has(`${lane}:${rank}`) &&
        order.every((k, j) => rank - 1 - j >= lowest(k) && !occupiedCells.has(`${lane}:${rank - 1 - j}`));
      if (fits) break;
      rank++;
    }
    order.forEach((k, j) => {
      ranks.set(k, rank - 1 - j);
      occupiedCells.add(`${lane}:${rank - 1 - j}`);
    });
    ranks.set(nodeId, rank);
    occupiedCells.add(`${lane}:${rank}`);
  }

  // Stages (DD-075) and flows one after the other (DD-133): the turn that is
  // getting its rows, the first row of its stage, and the steps of later
  // turns that are ready and wait for theirs
  const stageOf = (id: string): number => stages?.get(id) ?? 0;
  const turnOf = (id: string): number => turns?.get(id) ?? 0;
  let turn = 0;
  let stage = 0;
  let floor = 0;
  /** The first row a step may take: in its stage, and below the parts of flows that its own follows */
  const floors = new Map<FlowPart, number>();
  const floorOf = (id: string): number => {
    const part = parts?.get(id);
    if (!part || part.after.size === 0) return floor;
    if (!floors.has(part)) {
      let row = floor;
      for (const before of part.after) {
        for (const step of before.steps) row = Math.max(row, ranks.get(step)! + 1);
      }
      floors.set(part, row);
    }
    return floors.get(part)!;
  };
  const waiting = new Map<number, { id: string; minRank: number; start: boolean }[]>();
  const held = new Set<string>();
  const hold = (id: string, minRank: number, start: boolean): void => {
    const t = turnOf(id);
    if (!waiting.has(t)) waiting.set(t, []);
    waiting.get(t)!.push({ id, minRank, start });
    held.add(id);
  };

  const queue: string[] = [];
  const starts = new Set(startNodes);
  /**
   * Gives a step that nothing leads to its row, and queues it. The members
   * of its group that something leads to got their rows with it and are
   * queued too: the record beside it (DD-048), which only its step leads to
   */
  const placeStart = (nodeId: string, minRank: number): void => {
    if (!ranks.has(nodeId)) {
      assignRankToNode(nodeId, minRank);
      for (const id of packs.get(nodeId)?.group.members ?? []) {
        if (!starts.has(id)) queue.push(id);
      }
    }
    queue.push(nodeId);
  };
  // Initialize start nodes with rank 0 (or next available if collision)
  for (const nodeId of startNodes) {
    if (turnOf(nodeId) > 0) hold(nodeId, 0, true);
    else placeStart(nodeId, 0);
  }

  /** Gives a step whose predecessors have their rows its own, and queues it */
  const place = (successor: string, minRank: number, preds: readonly string[]): void => {
    if (kitStep.has(successor)) {
      // A line-side kit waits for its step
      deferred.set(successor, minRank);
      queue.push(successor);
      return;
    }
    const kits = (kitsOf.get(successor) ?? []).filter((k) => deferred.has(k) && !ranks.has(k));
    if (kits.length > 0) assignWithKits(successor, minRank, kits);
    else assignRankToNode(successor, minRank);
    // Packed siblings were ranked together; queue the others too
    for (const id of packs.get(successor)?.group.members ?? []) {
      if (id !== successor) queue.push(id);
    }
    // Remember the direction when the node shares a row with a predecessor in another lane
    const rank = ranks.get(successor)!;
    const sameRow = preds.find(
      (pred) => ranks.get(pred) === rank && nodeLanes.get(pred) !== nodeLanes.get(successor)
    );
    if (sameRow) {
      rowDirection.set(
        successor,
        Math.sign(
          laneIndex.get(nodeLanes.get(successor)!)! - laneIndex.get(nodeLanes.get(sameRow)!)!
        )
      );
    }
    queue.push(successor);
  };

  // Process nodes in topological order, turn by turn
  let processed = 0;
  for (;;) {
    while (queue.length > 0) {
      const nodeId = queue.shift()!;
      processed++;

      const successors = adjacency.get(nodeId) || [];

      for (const successor of successors) {
        // Check if all predecessors have been assigned ranks
        const preds = predecessors.get(successor) || [];
        const allPredsDone = preds.every((pred) => ranks.has(pred) || deferred.has(pred));

        if (allPredsDone && !ranks.has(successor) && !deferred.has(successor) && !held.has(successor)) {
          const minRank = Math.max(
            ...preds.map((pred) => (ranks.get(pred) ?? deferred.get(pred)!) + rowStep(pred, successor))
          );
          // A step of the turn at work has a predecessor in it, so it stands below its first row anyway
          if (turnOf(successor) > turn) hold(successor, minRank, false);
          else place(successor, minRank, preds);
        }
      }
    }
    if (waiting.size === 0) break;
    turn = Math.min(...waiting.keys());
    const ready = waiting.get(turn)!;
    waiting.delete(turn);
    if (stageOf(ready[0].id) > stage) {
      // The next stage starts below everything that has a row
      stage = stageOf(ready[0].id);
      for (const rank of ranks.values()) floor = Math.max(floor, rank + 1);
    }
    for (const { id, minRank, start } of ready) {
      // A step of a grid has its row when another one of the grid got theirs
      if (start) placeStart(id, floorOf(id));
      else if (!ranks.has(id)) place(id, Math.max(minRank, floorOf(id)), predecessors.get(id) || []);
    }
  }

  // Every node is reachable once back edges are removed, and is visited
  // once; anything else is a bug
  if (processed !== nodes.length) {
    const unranked = nodes.filter((n) => !ranks.has(n.id)).map((n) => n.id);
    throw new SwimlaneProcessingError({
      type: "LayoutError",
      message: `Internal error: could not rank nodes ${unranked.join(", ")}`,
      details: { nodes: unranked },
    });
  }

  return ranks;
}
