/**
 * The arrows that close a loop: a fact of the content alone. An arrow is
 * one when a search from the entry steps meets it on the way back (DD-014),
 * or when it leads from a later phase to an earlier one (DD-075). The rows
 * are given without them, and they are drawn as ways back.
 */

import type { ParseResult, Node } from "./types.js";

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
 * The arrows of a diagram that close a loop (see {@link findBackEdges}).
 *
 * @param content - Parsed nodes, edges, and phases
 * @returns Indices of those arrows in `edges`
 */
export function loopArrows(content: Pick<ParseResult, "nodes" | "edges" | "phases">): Set<number> {
  return findBackEdges(content.nodes, content.edges, phaseStages(content));
}
