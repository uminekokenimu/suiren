/**
 * The separate flows of a diagram, parts that share no arrow, and which of
 * them have to take their rows one after the other so that they do not
 * stand woven into each other in a lane (DD-133). ranks.ts gives the rows.
 */

import type { Node, Edge } from "./types.js";

/**
 * The flow each step belongs to: steps joined by arrows, whatever way these
 * point, are one flow. Flows are numbered in the order in which their first
 * steps are written.
 *
 * @param nodes - All nodes, in source order
 * @param edges - All edges, loops among them
 * @returns Map from node ID to the number of its flow, from 0
 */
export function flowNumbers(nodes: readonly Node[], edges: readonly Edge[]): Map<string, number> {
  const beside = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    beside.get(e.from)!.push(e.to);
    beside.get(e.to)!.push(e.from);
  }
  const flows = new Map<string, number>();
  let count = 0;
  for (const { id } of nodes) {
    if (flows.has(id)) continue;
    const stack = [id];
    flows.set(id, count);
    while (stack.length > 0) {
      for (const other of beside.get(stack.pop()!)!) {
        if (flows.has(other)) continue;
        flows.set(other, count);
        stack.push(other);
      }
    }
    count++;
  }
  return flows;
}

/** The steps that one flow has in one phase, and the parts it stands below. */
export interface FlowPart {
  readonly flow: number;
  /** The stage of its steps (0 without phases, see `phaseStages`) */
  readonly stage: number;
  readonly steps: readonly string[];
  /** Its place among all parts: of two that are woven, the one with the lower number stands above */
  readonly place: number;
  /** Parts of the same phase with a lower place that it follows; filled by {@link followWoven} */
  readonly after: Set<FlowPart>;
}

/**
 * Cuts the flows of a diagram at its phases, which keep their rows, and
 * gives the parts their places: the one that begins higher in the first
 * ranking comes first, and of those that begin on the same row the one
 * written first. The places stay when the steps are ranked again, so that no
 * two parts can come to follow each other.
 *
 * @param nodes - All nodes, in source order
 * @param flows - The flow of each step (see {@link flowNumbers})
 * @param stages - The stage of each step, or null without phases
 * @param ranks - The row of each step before any part follows another
 * @returns Map from node ID to its part
 */
export function flowParts(
  nodes: readonly Node[],
  flows: ReadonlyMap<string, number>,
  stages: ReadonlyMap<string, number> | null,
  ranks: ReadonlyMap<string, number>
): Map<string, FlowPart> {
  const found = new Map<string, { flow: number; stage: number; steps: string[]; first: number }>();
  for (const { id } of nodes) {
    const flow = flows.get(id)!;
    const stage = stages?.get(id) ?? 0;
    const key = `${stage}:${flow}`;
    if (!found.has(key)) found.set(key, { flow, stage, steps: [], first: Infinity });
    const part = found.get(key)!;
    part.steps.push(id);
    part.first = Math.min(part.first, ranks.get(id)!);
  }
  const parts = new Map<string, FlowPart>();
  [...found.values()]
    .sort((a, b) => a.first - b.first || a.flow - b.flow)
    .forEach(({ flow, stage, steps }, place) => {
      const part: FlowPart = { flow, stage, steps, place, after: new Set() };
      for (const id of steps) parts.set(id, part);
    });
  return parts;
}

/**
 * Finds the parts that stand woven into each other: in some lane, the rows
 * from the first to the last step of one overlap those of another. Those
 * that overlap, directly or through a third, are put in the order of their
 * places: each follows the one before it. A part that follows another stands
 * wholly below it, so parts found again bring at least one new pair, and
 * repeating comes to an end.
 *
 * @param parts - The part of each step; `after` is added to
 * @param ranks - The row of each step
 * @param reach - First and last lane index that each step takes on its row
 * @returns Whether any part has to follow another that it did not follow yet
 */
export function followWoven(
  parts: ReadonlyMap<string, FlowPart>,
  ranks: ReadonlyMap<string, number>,
  reach: (id: string) => { lo: number; hi: number }
): boolean {
  /** Rows of each part in each lane, by stage and lane */
  const lanes = new Map<string, Map<FlowPart, { first: number; last: number }>>();
  for (const [id, part] of parts) {
    const row = ranks.get(id)!;
    const { lo, hi } = reach(id);
    for (let lane = lo; lane <= hi; lane++) {
      const key = `${part.stage}:${lane}`;
      if (!lanes.has(key)) lanes.set(key, new Map());
      const rows = lanes.get(key)!;
      const { first, last } = rows.get(part) ?? { first: row, last: row };
      rows.set(part, { first: Math.min(first, row), last: Math.max(last, row) });
    }
  }
  let found = false;
  const follow = (woven: FlowPart[]): void => {
    woven.sort((a, b) => a.place - b.place);
    for (let k = 1; k < woven.length; k++) {
      if (woven[k].after.has(woven[k - 1])) continue;
      woven[k].after.add(woven[k - 1]);
      found = true;
    }
  };
  for (const rows of lanes.values()) {
    let woven: FlowPart[] = [];
    let end = -1;
    for (const [part, { first, last }] of [...rows].sort((a, b) => a[1].first - b[1].first)) {
      if (first > end) {
        follow(woven);
        woven = [];
      }
      woven.push(part);
      end = Math.max(end, last);
    }
    follow(woven);
  }
  return found;
}

/**
 * The turn of each step: the steps of a turn get their rows when all steps
 * of the turns before it have theirs. Phases come one after the other, and
 * within a phase a part comes after those it follows.
 *
 * @param parts - The part of each step
 * @returns Map from node ID to its turn
 */
export function flowTurns(parts: ReadonlyMap<string, FlowPart>): Map<string, number> {
  const all = [...new Set(parts.values())].sort((a, b) => a.place - b.place);
  // A part follows only parts with a lower place, so those have their level
  const level = new Map<FlowPart, number>();
  for (const part of all) level.set(part, Math.max(-1, ...[...part.after].map((p) => level.get(p)!)) + 1);
  return new Map([...parts].map(([id, part]) => [id, part.stage * all.length + level.get(part)!]));
}
