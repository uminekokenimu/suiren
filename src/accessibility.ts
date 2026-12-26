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
import { inLanguage } from "./options.js";

/** Lanes in the summary: a lane alone, or the lanes of a group together (DD-076) */
interface LaneEntry {
  readonly group?: string;
  readonly lanes: readonly string[];
}

/** A count with its noun, in the plural unless it is one */
function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Names in a list, the first {@link MAX_NAMED} of them and how many more */
function nameList(names: readonly string[], separator: string, more: (count: number) => string): string {
  return names.length <= MAX_NAMED ? names.join(separator) : [...names.slice(0, MAX_NAMED), more(names.length - MAX_NAMED)].join(separator);
}

/** Text closed with a full stop, unless it already ends a sentence ("?", "!", "." and their Japanese forms) */
function closed(text: string, stop: string): string {
  return /[.!?。！？]$/.test(text) ? text : `${text}${stop}`;
}

/** Generated wording in one language. */
const EN = {
  title: "Swimlane diagram",
  /** A name from the diagram where it stands in a sentence: as it is in English, in 「」 in Japanese (DD-120) */
  name: (name: string) => name,
  // Short sentences, names apart by semicolons: names hold commas, "and" and
  // parentheses, and a screen reader pauses at a semicolon (DD-045)
  /** The lanes in their order, those of a group together under its name (DD-076), the steps, the arrows, and the phases */
  summary: (lanes: readonly LaneEntry[], steps: number, arrows: number, phases: readonly string[]) => {
    const all = lanes.flatMap((e) => e.lanes);
    return [
      all.length > 0 ? closed(`Swimlane diagram with ${plural(all.length, "lane")}: ${all.join("; ")}`, ".") : "Swimlane diagram with 0 lanes.",
      ...lanes.flatMap((e) => (e.group === undefined ? [] : [closed(`Group ${e.group}: ${e.lanes.join("; ")}`, ".")])),
      ...(phases.length > 0 ? [closed(`${plural(phases.length, "phase")}: ${phases.join("; ")}`, ".")] : []),
      `${plural(steps, "step")} and ${plural(arrows, "connection")}.`,
    ].join(" ");
  },
  /** Kinds of steps, announced in place of a generic role */
  kind: {
    normal: "step",
    decision: "decision",
    start: "start",
    end: "end",
    fork: "fork",
    join: "join",
    bar: "fork and join",
    subprocess: "subprocess",
    datastore: "data store",
    document: "document",
    timer: "timer",
    message: "message",
  },
  /** A step's lane, with the lane's group if it has one (DD-076) */
  lane: (name: string, group?: string) => closed(`Lane: ${name}`, ".") + (group === undefined ? "" : ` ${closed(`Group: ${group}`, ".")}`),
  lanes: (names: readonly string[]) => closed(`Across ${names.length} lanes: ${names.join("; ")}`, "."),
  phase: (name: string) => closed(`Phase: ${name}`, "."),
  /** The number of a step in a numbered diagram (DD-079), its first sentence */
  number: (n: number) => `Step ${n}.`,
  /** A neighbor named with its number (DD-079) */
  numbered: (n: number, name: string) => `${n}. ${name}`,
  /** A step's note (DD-078): its paragraphs */
  note: (paragraphs: readonly string[]) => `Note: ${paragraphs.map((p) => closed(p, ".")).join(" ")}`,
  marked: "Emphasized.",
  from: (names: string) => closed(`Comes from: ${names}`, "."),
  to: (names: string) => closed(`Goes to: ${names}`, "."),
  first: "First step.",
  last: "Last step.",
  // The answer after the step, so that neither bracket stands in another
  /** An arrow's label with the step it leads to */
  labeled: (name: string, label: string) => `${name} if ${label}`,
  /** An arrow's label with the step it comes from (DD-120: from which step, by which answer) */
  labeledFrom: (name: string, label: string) => `${name} answered ${label}`,
  /** A loop-back arrow (DD-014) to an earlier step */
  backTo: (name: string) => `back to ${name}`,
  /** A loop-back arrow (DD-014) from a later step */
  backFrom: (name: string) => `${name}, looping back`,
  more: (count: number) => `and ${count} more`,
  /** Between the names in a list */
  separator: "; ",
  /** Between the sentences of a description */
  sentences: " ",
  // A count of zero says nothing that the first or the last step does not say already
  path: (before: number, after: number) =>
    before + after === 0 ? "" : `Its path: ${before > 0 && after > 0 ? `${plural(before, "step")} before, ${after} after` : before > 0 ? `${plural(before, "step")} before` : `${plural(after, "step")} after`}.`,
  /** The words of the legend of a difference (DD-090) */
  change: { added: "added", removed: "removed", changed: "changed" },
  /** The first sentence of the description of a step of a difference (DD-090) */
  stepChange: { added: "Added.", removed: "Removed.", changed: "Changed." },
  oldName: (name: string) => closed(`Name before: ${name}`, "."),
  /** A renamed step among the changed ones, with its name before (DD-130) */
  renamed: (name: string, oldName: string) => `${name}, before: ${oldName}`,
  /** A neighbor reached by an added or a removed arrow (DD-090) */
  arrowChange: (name: string, change: Change) => `${name}, by ${change === "added" ? "an added" : "a removed"} arrow`,
  /** The accessible name of the drawing of a difference (DD-090) */
  changesTitle: (title: string) => `Changes to ${title}`,
  // One short sentence for each part, its names apart by semicolons
  /** One sentence for a kind of change: how many lanes and steps, with their names (as {@link Wording.name} or {@link Wording.renamed} writes them), and how many arrows */
  changes: (change: Change, lanes: readonly string[], steps: readonly string[], arrows: number, more: (count: number) => string) => {
    const verb = change === "added" ? "Added" : change === "removed" ? "Removed" : "Changed";
    return [
      ...(lanes.length > 0 ? [closed(`${verb} ${plural(lanes.length, "lane")}: ${nameList(lanes, "; ", more)}`, ".")] : []),
      ...(steps.length > 0 ? [closed(`${verb} ${plural(steps.length, "step")}: ${nameList(steps, "; ", more)}`, ".")] : []),
      ...(arrows > 0 ? [`${verb} ${plural(arrows, "arrow")}.`] : []),
    ].join(" ");
  },
};

type Wording = typeof EN;

const JA: Wording = {
  title: "スイムレーン図",
  name: (name) => `「${name}」`,
  summary: (entries, steps, arrows, phases) =>
    `スイムレーン図：${entries.reduce((n, e) => n + e.lanes.length, 0)} レーン` +
    (entries.length > 0
      ? `（${entries.map((e) => (e.group === undefined ? `「${e.lanes[0]}」` : `グループ「${e.group}」の${e.lanes.map((l) => `「${l}」`).join("と")}`)).join("、")}）`
      : "") +
    (phases.length > 0 ? `、${phases.length} フェーズ（${phases.map((p) => `「${p}」`).join("、")}）` : "") +
    `、${steps} ステップ、矢印 ${arrows} 本。`,
  kind: {
    normal: "ステップ",
    decision: "分岐",
    start: "開始",
    end: "終了",
    fork: "並列の開始",
    join: "並列の合流",
    bar: "並列の開始・合流",
    subprocess: "サブプロセス",
    datastore: "データストア",
    document: "帳票",
    timer: "タイマー",
    message: "メッセージ",
  },
  lane: (name, group) => (group === undefined ? `レーン「${name}」。` : `レーン「${name}」（グループ「${group}」）。`),
  lanes: (names) => `${names.map((n) => `レーン「${n}」`).join("、")}にまたがる。`,
  phase: (name) => `フェーズ「${name}」。`,
  number: (n) => `手順 ${n}。`,
  numbered: (n, name) => `手順 ${n}「${name}」`,
  note: (paragraphs) => `注記：${paragraphs.map((p) => closed(p, "。")).join("")}`,
  marked: "強調表示。",
  from: (names) => `前のステップ：${names}。`,
  to: (names) => `次のステップ：${names}。`,
  first: "最初のステップ。",
  last: "最後のステップ。",
  labeled: (name, label) => `「${label}」の場合は${name}`,
  labeledFrom: (name, label) => `${name}から「${label}」で`,
  backTo: (name) => `${name}（前のステップへ戻る）`,
  backFrom: (name) => `${name}（後のステップから戻る）`,
  more: (count) => `ほか ${count} ステップ`,
  separator: "、",
  sentences: "",
  // A count of zero says nothing that the first or the last step does not say already
  path: (before, after) =>
    before + after === 0 ? "" : `経路：${[before > 0 ? `前に ${before} ステップ` : "", after > 0 ? `後に ${after} ステップ` : ""].filter(Boolean).join("、")}。`,
  change: { added: "追加", removed: "削除", changed: "変更" },
  stepChange: { added: "追加。", removed: "削除。", changed: "変更。" },
  oldName: (name) => `変更前の名前「${name}」。`,
  renamed: (name, oldName) => `「${name}」、変更前は「${oldName}」`,
  arrowChange: (name, change) => `${name}（${change === "added" ? "追加" : "削除"}された矢印）`,
  changesTitle: (title) => `「${title}」の変更点`,
  changes: (change, lanes, steps, arrows, more) => {
    const parts = [
      ...(lanes.length > 0 ? [`${lanes.length} レーン（${nameList(lanes, "、", more)}）`] : []),
      ...(steps.length > 0 ? [`${steps.length} ステップ（${nameList(steps, "、", more)}）`] : []),
      ...(arrows > 0 ? [`矢印 ${arrows} 本`] : []),
    ];
    return `${change === "added" ? "追加" : change === "removed" ? "削除" : "変更"}：${parts.join("、")}。`;
  },
};

/** Neighbors named in a description before the rest are only counted */
const MAX_NAMED = 12;

/** The wording for a language ({@link inLanguage}) */
function wording(locale: Locale): Wording {
  return inLanguage(EN, JA, locale);
}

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
export interface StepText {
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
