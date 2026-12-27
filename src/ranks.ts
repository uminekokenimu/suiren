/**
 * The row (rank) of each step: the back edges of loops (loops.ts) are taken
 * out, a step sits below its predecessors or beside them in another lane (DD-009),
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
  predecessors: ReadonlyMap<string, readonly string[]>
): string[] {
  return nodes
    .filter((node) => {
      const preds = predecessors.get(node.id);
      return !preds || preds.length === 0;
    })
    .map((node) => node.id);
}

/**
 * The greatest of some numbers, taken one by one: there can be more rows,
 * lanes, or arrows than a call takes arguments (DD-108).
 *
 * @param values - The numbers
 * @param least - What it is at the least, and without any number
 * @returns The greatest
 */
export function greatest(values: Iterable<number>, least: number): number {
  let most = least;
  for (const value of values) most = Math.max(most, value);
  return most;
}

/** Neighbouring lanes, by the positions of the first and the last from left to right. */
interface LaneSpan {
  readonly lo: number;
  readonly hi: number;
}

/** What the rows follow from. Nothing in it changes while the steps get them. */
export interface RankingInput {
  readonly nodes: readonly Node[];
  /** The steps after each step, without the arrows that close loops: the graph must be acyclic (see findBackEdges) */
  readonly adjacency: ReadonlyMap<string, readonly string[]>;
  /** The steps before each step, by the same arrows */
  readonly predecessors: ReadonlyMap<string, readonly string[]>;
  /** Put every successor at least one row lower, even across lanes */
  readonly staircase: boolean;
  /** Position of each lane alias from left to right */
  readonly laneIndex: ReadonlyMap<string, number>;
  /** Packed sibling groups: a group takes consecutive rows as a block */
  readonly packs: ReadonlyMap<string, PackSlot>;
  /**
   * The stage of each step (see `phaseStages`): the steps of a stage get
   * their rows below all steps of the stages before it (DD-075). No arrow
   * may lead from a later stage to an earlier one (see `findBackEdges`)
   */
  readonly stages: ReadonlyMap<string, number> | null;
  /** The flow of each step (see `flowNumbers`) */
  readonly flows: ReadonlyMap<string, number>;
}

/** The rows as they were given. */
export interface Ranking {
  /** The row of each step */
  readonly ranks: Map<string, number>;
  /** The place of each packed group among those side by side with it, from the left (DD-038); 0 for one that stands alone */
  readonly sides: ReadonlyMap<PackGroup, number>;
}

/** The input with what is looked up in it again and again. */
interface RankingFacts extends RankingInput {
  /** The position of the lane that each step is named in */
  readonly laneOf: ReadonlyMap<string, number>;
  /** The positions of all lanes covered by each step across lanes, in order */
  readonly covers: ReadonlyMap<string, readonly number[]>;
  /** The lanes whose cells a step takes: its own, or from the first to the last one it covers (a lane in between gives the row to its thin part) */
  readonly stands: ReadonlyMap<string, LaneSpan>;
  /** The lanes that each fork/join bar will span (see barSpans); a step is a bar when it is in here */
  readonly bars: ReadonlyMap<string, LaneSpan>;
  /** The line-side kits above each step (see kitsBySteps) */
  readonly kitsOf: ReadonlyMap<string, readonly string[]>;
}

/** Looks up once what the ranking asks again and again. */
function factsOf(input: RankingInput): RankingFacts {
  const { nodes, laneIndex } = input;
  const laneOf = new Map(nodes.map((n) => [n.id, laneIndex.get(n.lane)!]));
  const covers = coveredLanes(nodes, laneIndex);
  const stands = new Map(nodes.map(({ id }) => {
    const cover = covers.get(id) ?? [laneOf.get(id)!];
    return [id, { lo: cover[0], hi: cover[cover.length - 1] }];
  }));
  return { ...input, laneOf, covers, stands, bars: barSpans(input, laneOf, covers), kitsOf: kitsBySteps(input) };
}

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

/**
 * The steps that a fork/join bar stretches over: a fork's outgoing branches,
 * a join's incoming ones, since the single arrow on the other side can reach
 * the bar anywhere. A bar that is both, or neither, stretches over all.
 *
 * @param bar - ID of the bar; an arrow from it to itself does not count
 * @param outgoing - IDs of the steps that its arrows lead to
 * @param incoming - IDs of the steps that arrows lead to it from
 * @returns The IDs of the steps, one for each arrow
 */
export function branchesOf(bar: string, outgoing: readonly string[], incoming: readonly string[]): string[] {
  const after = outgoing.filter((id) => id !== bar);
  const before = incoming.filter((id) => id !== bar);
  if (after.length >= 2 && before.length < 2) return after;
  if (before.length >= 2 && after.length < 2) return before;
  return [...after, ...before];
}

/**
 * Lanes each fork/join bar will stretch across (see stretchBars): a fork's
 * branches, a join's incoming lanes, and the bar's own lane.
 *
 * @returns Map from bar ID to its first and last lane index
 */
function barSpans(
  { nodes, adjacency, predecessors, packs }: RankingInput,
  laneOf: ReadonlyMap<string, number>,
  covers: ReadonlyMap<string, readonly number[]>
): Map<string, LaneSpan> {
  const packed = barExcluded(packs);
  const spans = new Map<string, LaneSpan>();
  for (const bar of nodes.filter((n) => n.type === "parallel")) {
    const neighbors = branchesOf(bar.id, adjacency.get(bar.id) ?? [], predecessors.get(bar.id) ?? []);
    // A step across lanes reaches the bar from its covered lane nearest the bar's
    const own = laneOf.get(bar.id)!;
    const lanes = [bar.id, ...neighbors.filter((id) => !packed.has(id))].map((id) => nearestLane(covers.get(id), laneOf.get(id)!, own));
    spans.set(bar.id, { lo: Math.min(...lanes), hi: Math.max(...lanes) });
  }
  return spans;
}

/**
 * Line-side kits (DD-042): a join bar gathering many arrows whose only step
 * after it is in its own lane is placed right above that step, as late as
 * possible, instead of as soon as its parts are ready; otherwise the kits
 * for later steps would take the rows that the steps before them need.
 *
 * @returns Map from the ID of such a step to its kits
 */
function kitsBySteps({ nodes, adjacency, predecessors, packs, stages }: RankingInput): Map<string, readonly string[]> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const kitsOf = new Map<string, readonly string[]>();
  for (const n of nodes) {
    const after = adjacency.get(n.id) ?? [];
    if (n.type !== "parallel" || after.length !== 1 || (predecessors.get(n.id) ?? []).length < PACK_MIN) continue;
    const step = byId.get(after[0])!;
    if (step.lane !== n.lane || step.type === "parallel" || packs.has(step.id) || step.lanes !== undefined) continue;
    // A kit of another phase than its step cannot wait for it
    if (stages && stages.get(step.id) !== stages.get(n.id)) continue;
    kitsOf.set(step.id, [...(kitsOf.get(step.id) ?? []), n.id]);
  }
  return kitsOf;
}

/**
 * The cells (one lane on one row) that are taken while the steps get their
 * rows. A cell is taken by one step alone, or by packed groups that stand
 * side by side in it (DD-038): then it lists their places from the left.
 */
export type RankGrid = Map<string, Set<number>>;

function cellOf(lane: number, row: number): string {
  return `${lane}:${row}`;
}

/** Whether nothing stands in any of the lanes on a row. */
function isFree(grid: RankGrid, { lo, hi }: LaneSpan, row: number): boolean {
  for (let lane = lo; lane <= hi; lane++) {
    if (grid.has(cellOf(lane, row))) return false;
  }
  return true;
}

/**
 * The first row from `from` on that is free in every one of the lanes.
 *
 * @param grid - The cells taken so far
 * @param lanes - Positions of the first and the last lane that must be free
 * @param from - The first row that will do
 * @returns The row
 */
export function firstFreeRow(grid: RankGrid, lanes: LaneSpan, from: number): number {
  let row = from;
  while (!isFree(grid, lanes, row)) row++;
  return row;
}

/**
 * Takes the cells of some lanes on a row for one step alone.
 *
 * @param grid - The cells taken so far; these are added
 * @param lanes - Positions of the first and the last lane
 * @param row - The row
 */
export function takeRow(grid: RankGrid, { lo, hi }: LaneSpan, row: number): void {
  for (let lane = lo; lane <= hi; lane++) grid.set(cellOf(lane, row), new Set());
}

/**
 * Finds room for a packed group in its lane and takes it: the first block of
 * rows that is free, or used only by other groups that leave a place beside
 * them.
 *
 * @param grid - The cells taken so far; those of the group are added
 * @param lane - Position of the lane
 * @param rows - How many rows the group needs, one below the other
 * @param from - The first row that will do
 * @param most - How many places from the left the group may choose from
 * @returns The first row of the block, and the place of the group in it from the left
 */
export function takeBlock(grid: RankGrid, lane: number, rows: number, from: number, most: number): { row: number; side: number } {
  for (let row = from; ; row++) {
    const cells = Array.from({ length: rows }, (_, k) => cellOf(lane, row + k));
    const taken = cells.flatMap((cell) => (grid.has(cell) ? [grid.get(cell)!] : []));
    // A step alone leaves no place beside it
    if (taken.some((sides) => sides.size === 0)) continue;
    // Beyond the rightmost place taken on these rows, one is always free
    let side = 0;
    while (taken.some((sides) => sides.has(side))) side++;
    if (side >= most) continue;
    for (const cell of cells) grid.set(cell, (grid.get(cell) ?? new Set()).add(side));
    return { row, side };
  }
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
 * @param input - The steps, their arrows and lanes, and how they may stand
 * @returns The row of each step, and the place of each packed group on its rows
 */
export function assignRanksAroundBars(input: RankingInput): Ranking {
  const facts = factsOf(input);
  const { nodes, flows, stages, bars, stands } = facts;
  /** The lanes a step takes on its row: all that a bar or a step across lanes reaches over */
  const reach = (id: string): LaneSpan => bars.get(id) ?? stands.get(id)!;

  const rank = (turns: ReadonlyMap<string, number> | null, parts: ReadonlyMap<string, FlowPart> | null): Ranking => {
    const barMinRanks = new Map<string, number>();
    let ranking = assignRanks(facts, barMinRanks, turns, parts);
    for (let round = 0; round < MAX_BAR_ROUNDS; round++) {
      const { ranks } = ranking;
      let moved = false;
      for (const [bar, { lo, hi }] of bars) {
        const row = ranks.get(bar);
        const blocked = nodes.some(({ id }) => {
          // A step across lanes blocks every lane it covers; another bar only its own
          const { lo: first, hi: last } = stands.get(id)!;
          return id !== bar && ranks.get(id) === row && last >= lo && first <= hi;
        });
        if (blocked && row !== undefined) {
          barMinRanks.set(bar, row + 1);
          moved = true;
        }
      }
      if (!moved) break;
      ranking = assignRanks(facts, barMinRanks, turns, parts);
    }
    return ranking;
  };

  let ranking = rank(stages, null);
  if (!nodes.some((n) => flows.get(n.id)! > 0)) return ranking;
  const parts = flowParts(nodes, flows, stages, ranking.ranks);
  while (followWoven(parts, ranking.ranks, reach)) ranking = rank(flowTurns(parts), parts);
  return ranking;
}

/**
 * Assigns ranks to nodes using BFS from start nodes.
 * Rank = max predecessor rank + 1, but if that lane+rank cell is
 * already occupied, increment rank until a free cell is found (DD-009).
 *
 * @param facts - What does not change from one ranking to the next
 * @param barMinRanks - Lowest allowed row of bars that had to move down
 * @param turns - The turn of each step: the steps of a turn get their rows
 *   when all steps of the turns before it have theirs. The stages, or the
 *   finer turns of flows that follow each other (see `flowTurns`)
 * @param parts - The part of a flow each step belongs to: it stands below
 *   the parts it follows (DD-133)
 * @returns The row of each step, and the place of each packed group on its rows
 * @throws SwimlaneProcessingError if the graph still contains a cycle (internal error)
 */
function assignRanks(
  facts: RankingFacts,
  barMinRanks: ReadonlyMap<string, number>,
  turns: ReadonlyMap<string, number> | null,
  parts: ReadonlyMap<string, FlowPart> | null
): Ranking {
  const { nodes, adjacency, predecessors, staircase, packs, stages, laneOf, covers, stands, bars, kitsOf } = facts;
  const ranks = new Map<string, number>();
  const sides = new Map<PackGroup, number>();
  const grid: RankGrid = new Map();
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
    let from = laneOf.get(pred)!;
    let to = laneOf.get(successor)!;
    if (covers.size > 0) {
      // Between steps across lanes, the lanes of the two that stand nearest each other
      from = nearestLane(covers.get(pred), from, nearestLane(covers.get(successor), to, from));
      to = nearestLane(covers.get(successor), to, from);
    }
    if (staircase || bars.has(pred) || bars.has(successor) || from === to) return 1;
    const direction = Math.sign(to - from);
    const previous = rowDirection.get(pred) ?? 0;
    if (previous !== 0 && previous !== direction) return 1;
    const between = { lo: Math.min(from, to) + 1, hi: Math.max(from, to) - 1 };
    return isFree(grid, between, ranks.get(pred)!) ? 0 : 1;
  }

  /**
   * Assigns a rank to a node, ensuring no lane+rank collision. A fork/join
   * bar starts no higher than its minimum from `barMinRanks` and takes the
   * first row that is free across all lanes it will span.
   */
  function assignRankToNode(nodeId: string, minRank: number): void {
    const slot = packs.get(nodeId);
    if (slot) {
      // The whole group takes a block of consecutive free rows in its lane
      const { members, columns, sides: most } = slot.group;
      const { row, side } = takeBlock(grid, laneOf.get(nodeId)!, Math.ceil(members.length / columns), minRank, most);
      members.forEach((id, k) => ranks.set(id, row + Math.floor(k / columns)));
      sides.set(slot.group, side);
      return;
    }
    const own = stands.get(nodeId)!;
    const rank = firstFreeRow(grid, bars.get(nodeId) ?? own, Math.max(minRank, barMinRanks.get(nodeId) ?? 0));
    ranks.set(nodeId, rank);
    // A bar takes the cell of its own lane alone
    takeRow(grid, own, rank);
  }

  const kitStep = new Set([...kitsOf.values()].flat());
  /** Lowest rows of kits whose parts are ready, waiting for their step */
  const deferred = new Map<string, number>();

  /**
   * Ranks a step together with its waiting kits: the first row from
   * `minRank` where the step and, right above it, one free row per kit fit.
   */
  function assignWithKits(nodeId: string, minRank: number, kits: readonly string[]): void {
    const own = stands.get(nodeId)!;
    // The kit that is ready last sits nearest to the step
    const order = [...kits].sort((a, b) => deferred.get(b)! - deferred.get(a)!);
    const lowest = (k: string): number => Math.max(deferred.get(k)!, barMinRanks.get(k) ?? 0);
    const fits = (rank: number): boolean => isFree(grid, own, rank) && order.every((k, j) => rank - 1 - j >= lowest(k) && isFree(grid, own, rank - 1 - j));
    let rank = minRank;
    while (!fits(rank)) rank++;
    [nodeId, ...order].forEach((id, j) => {
      ranks.set(id, rank - j);
      takeRow(grid, own, rank - j);
    });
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
  const startNodes = findStartNodes(nodes, predecessors);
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
      (pred) => ranks.get(pred) === rank && laneOf.get(pred) !== laneOf.get(successor)
    );
    if (sameRow) rowDirection.set(successor, Math.sign(laneOf.get(successor)! - laneOf.get(sameRow)!));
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
          const minRank = greatest(preds.map((pred) => (ranks.get(pred) ?? deferred.get(pred)!) + rowStep(pred, successor)), -Infinity);
          // A step of the turn at work has a predecessor in it, so it stands below its first row anyway
          if (turnOf(successor) > turn) hold(successor, minRank, false);
          else place(successor, minRank, preds);
        }
      }
    }
    if (waiting.size === 0) break;
    turn = [...waiting.keys()].reduce((first, other) => Math.min(first, other));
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

  return { ranks, sides };
}
