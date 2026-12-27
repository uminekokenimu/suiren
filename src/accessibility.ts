/**
 * Accessible text for rendered diagrams (DD-013, DD-045): the default title
 * and summary, and for interactive diagrams a name, a kind, and a
 * description of every step that says what comes before and after it and
 * how long its traced path is, so screen readers can follow the flow that
 * path tracing (DD-031) shows visually.
 *
 * Text is English by default; `locale: "ja"` writes it in Japanese.
 */

import type { Change, LayoutResult, Locale, PositionedEdge, PositionedNode } from "./types.js";
import { nameList, wording } from "./accessibilitywords.js";
import type { Wording } from "./accessibilitywords.js";

/**
 * The default accessible name of a diagram.
 *
 * @param locale - Language of the text
 * @returns "Swimlane diagram" or its translation
 */
export function defaultTitle(locale: Locale = "en"): string {
  return wording(locale).title;
}

/**
 * The default accessible description of a diagram: its lanes, those of a
 * group under the group's name (DD-076), its phases if it has any
 * (DD-075), and how many steps and arrows it has.
 *
 * @param layoutResult - Positioned diagram
 * @param locale - Language of the text
 * @returns Description text
 */
export function describeDiagram(layoutResult: LayoutResult, locale: Locale = "en"): string {
  const w = wording(locale);
  // The lanes in their order; those of a group together under its name (DD-076)
  const entries: { group?: string; lanes: string[] }[] = [];
  for (const lane of layoutResult.lanes) {
    const last = entries.at(-1);
    if (lane.group !== undefined && last?.group === lane.group) last.lanes.push(lane.displayName);
    else entries.push({ ...(lane.group === undefined ? {} : { group: lane.group }), lanes: [lane.displayName] });
  }
  const summary = w.summary(
    entries,
    layoutResult.nodes.length,
    layoutResult.edges.length,
    (layoutResult.phases ?? []).map((p) => p.name)
  );
  // The drawing of a difference (DD-090) says what was added, removed, and changed
  const changes = (["added", "removed", "changed"] as const).flatMap((change) => {
    const lanes = layoutResult.lanes.filter((l) => l.change === change).map((l) => w.name(l.displayName));
    const steps = layoutResult.nodes.filter((n) => n.change === change).map((n) => (n.oldName === undefined ? w.name(n.label) : w.renamed(n.label, n.oldName)));
    const arrows = layoutResult.edges.filter((e) => e.change === change).length;
    return lanes.length + steps.length + arrows === 0 ? [] : [w.changes(change, lanes, steps, arrows, w.more)];
  });
  return [summary, ...changes].join(w.sentences);
}

/**
 * Whether a laid-out diagram is the drawing of a difference (DD-090): a
 * lane, a step, or an arrow has a change.
 */
export function hasChanges(layoutResult: LayoutResult): boolean {
  return layoutResult.lanes.some((l) => l.change) || layoutResult.nodes.some((n) => n.change) || layoutResult.edges.some((e) => e.change);
}

/**
 * The accessible name of a diagram: the given title, and for the drawing of
 * a difference (DD-090) a name that says it shows the changes to it.
 *
 * @param layoutResult - Positioned diagram
 * @param title - The diagram's own name (its title line, the option, or the default)
 * @param locale - Language of the text
 */
export function accessibleTitle(layoutResult: LayoutResult, title: string, locale: Locale = "en"): string {
  return hasChanges(layoutResult) ? wording(locale).changesTitle(title) : title;
}

/**
 * The word for a kind of change in the legend of a difference (DD-090).
 *
 * @param change - The kind of change
 * @param locale - Language of the text
 */
export function changeWord(change: Change, locale: Locale = "en"): string {
  return wording(locale).change[change];
}

/** Accessible text of one step. */
interface StepText {
  /** The step's name, as written */
  readonly name: string;
  /** What kind of step it is ("decision", "start", ...), announced as its role */
  readonly kind: string;
  /**
   * Its number (DD-079) and its emphasis (DD-080) if it has them, its lane (all the lanes it covers for a step across lanes),
   * its phase if it has one, the steps before and after it, its note
   * (DD-078), and the size of its traced path
   */
  readonly description: string;
}

/**
 * Describes every step for screen readers (DD-045).
 *
 * @param layoutResult - Positioned diagram
 * @param traced - For each node (in order), how many steps its traced path
 *   has before and after it (DD-031)
 * @param locale - Language of the text
 * @returns One text per node, in node order
 */
export function describeSteps(
  layoutResult: LayoutResult,
  traced: readonly { readonly before: number; readonly after: number }[],
  locale: Locale = "en"
): StepText[] {
  const w = wording(locale);
  const { nodes, edges, lanes } = layoutResult;
  const laneOf = new Map(lanes.map((l) => [l.alias, l]));
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, PositionedEdge[]>();
  const outgoing = new Map<string, PositionedEdge[]>();
  for (const e of edges) {
    if (e.source === e.target) continue;
    incoming.set(e.target, [...(incoming.get(e.target) ?? []), e]);
    outgoing.set(e.source, [...(outgoing.get(e.source) ?? []), e]);
  }
  const named = (e: PositionedEdge, other: string): string => {
    const neighbor = byId.get(other)!;
    const name = neighbor.number === undefined ? w.name(neighbor.label) : w.numbered(neighbor.number, neighbor.label);
    const plain = e.loop ? (other === e.target ? w.backTo(name) : w.backFrom(name)) : e.label ? (other === e.source ? w.labeledFrom(name, e.label) : w.labeled(name, e.label)) : name;
    // An arrow added or removed in a difference says so (DD-090)
    return e.change === "added" || e.change === "removed" ? w.arrowChange(plain, e.change) : plain;
  };
  const list = (items: readonly string[]): string => nameList(items, w.separator, w.more);
  return nodes.map((node, i) => {
    const ins = incoming.get(node.id) ?? [];
    const outs = outgoing.get(node.id) ?? [];
    const alias = node.id.slice(0, node.id.indexOf(":"));
    const parts = [
      ...(node.change === undefined ? [] : [w.stepChange[node.change]]),
      ...(node.oldName === undefined ? [] : [w.oldName(node.oldName)]),
      ...(node.number === undefined ? [] : [w.number(node.number)]),
      ...(node.marked ? [w.marked] : []),
      // A step across lanes names all the lanes it covers
      node.lanes ? w.lanes(node.lanes.map((l) => laneOf.get(l)?.displayName ?? l)) : w.lane(laneOf.get(alias)?.displayName ?? alias, laneOf.get(alias)?.group),
      ...(node.phase === undefined ? [] : [w.phase(node.phase)]),
      ins.length > 0 ? w.from(list(ins.map((e) => named(e, e.source)))) : w.first,
      outs.length > 0 ? w.to(list(outs.map((e) => named(e, e.target)))) : w.last,
      ...(node.notes === undefined ? [] : [w.note(node.notes)]),
      w.path(traced[i].before, traced[i].after),
    ].filter((part) => part !== "");
    return { name: node.label, kind: kindOf(node, ins.length, outs.length, w), description: parts.join(w.sentences) };
  });
}

/** The kind of a step, telling forks from joins by their arrows. */
function kindOf(node: PositionedNode, ins: number, outs: number, w: Wording): string {
  if (node.type !== "parallel") return w.kind[node.type];
  if (outs >= 2 && ins < 2) return w.kind.fork;
  if (ins >= 2 && outs < 2) return w.kind.join;
  return w.kind.bar;
}
