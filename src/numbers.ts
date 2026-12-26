/**
 * The numbers of the steps (DD-079), of `swimlane numbered`: the layout
 * sizes and places them.
 */

import type { Node } from "./types.js";

/** The kinds of steps that get a number (DD-079): the steps of the work */
const NUMBERED_TYPES: ReadonlySet<Node["type"]> = new Set(["normal", "decision", "subprocess", "timer", "message"]);

/**
 * Numbers the steps of the work (DD-079) from 1, in the order in which
 * they are first written (the order of the parsed nodes): rectangles,
 * decisions, subprocesses, timers, and messages. Starts, ends, bars, data
 * stores, and documents get none.
 *
 * @param nodes - The parsed nodes, in source order
 * @returns The number of each numbered step
 */
export function stepNumbers(nodes: readonly Node[]): Map<string, number> {
  const numbers = new Map<string, number>();
  // A removed step of a difference (DD-090) has no number, so the others keep those of the new version
  for (const node of nodes) if (NUMBERED_TYPES.has(node.type) && node.change !== "removed") numbers.set(node.id, numbers.size + 1);
  return numbers;
}
