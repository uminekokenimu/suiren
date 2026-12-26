/**
 * The difference between two versions of a diagram (DD-090): what was
 * added, removed, and changed, as data with its place in the source, as
 * text, and as one picture of the new version in which the removed parts
 * still stand, visibly gone.
 *
 * Parts are compared by identity: a lane by its alias (or, where its alias
 * changed, by its name, when that name is one lane's in each version; DD-104),
 * a step by its id where both versions have it (DD-130), else by its lane
 * and name, an arrow by its two steps, its label, and its kind. A step with
 * another shape, note, link, or emphasis is changed, and so is a lane with
 * another name, and a step of the same id with another name or lane; a
 * relabeled arrow, and a renamed step without an id, are one removed and
 * one added (renames are not guessed). The title,
 * the phases, the groups of lanes, the legend, the first line, and the
 * alias of a lane are told in the text, not drawn as changes.
 *
 * The picture is the layout of the united diagram: the new version with
 * the removed lanes where they stood, the removed steps in their old lanes,
 * and the removed arrows between their steps, each part with its `change`.
 * The layout and the renderer draw it like any diagram, so every rule of a
 * layout holds for the whole; the renderer adds the marks. Without a
 * difference the united diagram is the new version itself, and its drawing
 * is the new version's, byte for byte.
 */

import type { ArrowHeads, Change, Edge, LaneGroup, LegendEntry, LineStyle, Node, NodeType, ParseResult, SourceLocation, SourceLocations, RendererOptions, Locale } from "./types.js";
import { SwimlaneProcessingError } from "./types.js";
import { locate, parse } from "./parser.js";
import type { ParseOptions } from "./parser.js";
import { layout } from "./layout.js";
import type { LayoutOptions } from "./layout.js";
import { render } from "./renderer.js";
import { checkChoice, checkLayoutOptions, checkRendererOptions, checkText, LOCALES, stated } from "./options.js";

/** Which of the two versions a place is in. */
export type DiffVersion = "old" | "new";

/** A place in one of the two sources: 1-indexed line and column. */
export interface DiffPlace extends SourceLocation {
  /** "new" for what was added or changed, "old" for what was removed */
  readonly version: DiffVersion;
}

/** What may change about a step that stays (DD-090); its name only where an id says that it is the same step (DD-130). */
export type StepAspect = "name" | "shape" | "lanes" | "note" | "link" | "mark";

/** A lane that was added, removed, or renamed. */
export interface LaneDiff {
  readonly change: Change;
  readonly alias: string;
  /** Its name: the new one, or the old one for a removed lane */
  readonly name: string;
  /** The old name of a renamed lane */
  readonly oldName?: string;
  /** Where the lane is defined */
  readonly place: DiffPlace;
}

/** A step that was added, removed, or changed. */
export interface StepDiff {
  readonly change: Change;
  /** "ALIAS:Name" */
  readonly id: string;
  readonly lane: string;
  readonly name: string;
  /** The old name of a renamed step, which its id shows to be the same (DD-130) */
  readonly oldName?: string;
  /** Its shape: the new one, or the old one for a removed step */
  readonly type: NodeType;
  /** What changed about a changed step, in this order: name, shape, lanes, note, link, mark */
  readonly aspects?: readonly StepAspect[];
  /** The old shape of a step whose shape changed */
  readonly oldType?: NodeType;
  /**
   * The lanes of a step across lanes (DD-124), in its version (the old one
   * for a removed step); with `oldLanes`, a step that gained or lost a lane it
   * lies across, or one that its id shows to be the same in another lane
   * (DD-130): its lanes before and now, one lane for a step of one lane
   */
  readonly oldLanes?: readonly string[];
  readonly lanes?: readonly string[];
  /** Where the step is first written */
  readonly place: DiffPlace;
}

/** An arrow that was added or removed (a relabeled arrow is both). */
export interface ArrowDiff {
  readonly change: "added" | "removed";
  /** Step IDs, "ALIAS:Name" */
  readonly from: string;
  readonly to: string;
  /** The lanes of an end that lies across lanes (DD-124), in the arrow's version */
  readonly fromLanes?: readonly string[];
  readonly toLanes?: readonly string[];
  readonly label: string | null;
  readonly line: LineStyle;
  readonly heads: ArrowHeads;
  /** Where the arrow is first written: its source's reference on the arrow's line */
  readonly place: DiffPlace;
}

/** What else may change, told in the text and not drawn as a change. */
export type DiffTopic = "title" | "phase" | "step-phase" | "group" | "legend" | "orientation" | "mode" | "numbered" | "alias";

/**
 * A change that is told and not drawn: the title, a phase, the phase of a
 * step, a group of lanes, an entry of the legend, or a word of the first line.
 */
export interface OtherDiff {
  readonly topic: DiffTopic;
  readonly change: Change;
  /** The phase, the group, the step ("ALIAS:Name"), the legend's entry, or the lane whose alias changed (its name) */
  readonly name?: string;
  /** The lanes of the step, when it lies across lanes (DD-124) */
  readonly lanes?: readonly string[];
  /** The old value: the title, a step's phase, a group's lanes, the orientation, the mode, a lane's alias */
  readonly old?: string;
  /** The new value */
  readonly new?: string;
}

/** The difference between two versions of a diagram (DD-090). */
export interface DiagramDiff {
  /** True when no lane, step, or arrow changed: the picture is the new version's drawing */
  readonly same: boolean;
  /** Lanes, in the order of the united diagram's lanes */
  readonly lanes: readonly LaneDiff[];
  /** Steps, in the order of the united diagram's steps */
  readonly steps: readonly StepDiff[];
  /** Arrows, in the order of the united diagram's arrows */
  readonly arrows: readonly ArrowDiff[];
  /** What changed beside them */
  readonly other: readonly OtherDiff[];
}

/** Options of {@link renderDiff}: those of a render. */
export interface DiffRenderOptions extends LayoutOptions, RendererOptions {}

/** Options of {@link diffText}. */
export interface DiffTextOptions {
  /** Language of the words: "en" (default) or "ja" */
  readonly locale?: Locale;
  /** How places in the old source are named (default "old"), such as its file */
  readonly oldName?: string;
  /** How places in the new source are named (default "new") */
  readonly newName?: string;
}

/** One version, parsed, with its places */
interface Version {
  readonly result: ParseResult;
  readonly locations: SourceLocations;
}

/**
 * Parses one version; a parse error says which version it is in
 * (`details.version`).
 */
function read(source: string, version: DiffVersion, options: ParseOptions): Version {
  try {
    return { result: parse(source, options), locations: locate(source) };
  } catch (e) {
    if (!(e instanceof SwimlaneProcessingError)) throw e;
    throw new SwimlaneProcessingError({ type: e.type, message: e.message, line: e.line, column: e.column, details: { ...e.details, version } });
  }
}

/** The identity of an arrow: its steps, its label, and its kind */
function arrowKey(e: Edge): string {
  return `${e.from}\u0000${e.to}\u0000${e.label === null ? "\u0001" : e.label}\u0000${e.line ?? "solid"}\u0000${e.heads ?? "end"}`;
}

/** The lanes a step lies across (DD-124), or its one lane */
function lanesOf(node: Node): readonly string[] {
  return node.lanes ?? [node.lane];
}

/**
 * True when two steps lie across the same lanes, in whatever order the two
 * versions define them (DD-104): the order is the diagram's, not the step's
 */
function sameLanes(old: Node, now: Node): boolean {
  const before = lanesOf(old);
  const after = new Set(lanesOf(now));
  return before.length === after.size && before.every((alias) => after.has(alias));
}

/** What changed about a step that is in both versions */
function aspectsOf(old: Node, now: Node): StepAspect[] {
  const aspects: StepAspect[] = [];
  if (old.label !== now.label) aspects.push("name");
  if (old.type !== now.type) aspects.push("shape");
  if (!sameLanes(old, now)) aspects.push("lanes");
  if (JSON.stringify(old.notes ?? []) !== JSON.stringify(now.notes ?? [])) aspects.push("note");
  if (old.link !== now.link) aspects.push("link");
  if ((old.marked ?? false) !== (now.marked ?? false)) aspects.push("mark");
  return aspects;
}

/**
 * The parts of the new version followed by the earlier version's parts that
 * are gone, each of them right after the part before it in the earlier
 * version, so that it stands where it stood.
 *
 * @param current - The new version's parts, already marked
 * @param earlier - The old version's parts
 * @param key - The identity of a part
 * @param gone - The old part as it is drawn, for a part that is gone
 */
function united<T>(current: readonly T[], earlier: readonly T[], key: (t: T) => string, gone: (t: T) => T): T[] {
  const kept = new Set(current.map(key));
  const keys = current.map(key);
  const items = [...current];
  earlier.forEach((item, i) => {
    const k = key(item);
    if (kept.has(k)) return;
    // The part before it in the earlier version is in the list by now, kept or gone
    const at = i === 0 ? 0 : keys.indexOf(key(earlier[i - 1])) + 1;
    keys.splice(at, 0, k);
    items.splice(at, 0, gone(item));
  });
  return items;
}

/**
 * Moves a removed lane that would stand inside a group of lanes (DD-076)
 * to just after the group: the lanes of a group stand next to each other.
 * Lanes in `stay` keep their places among them: the lanes in between of a
 * step across lanes that are not neighbours (DD-124).
 */
function outsideGroups(lanes: ParseResult["lanes"], groups: readonly LaneGroup[], stay: ReadonlySet<string> = new Set()): ParseResult["lanes"] {
  let result = [...lanes];
  for (const group of groups) {
    const at = result.map((l, i) => (group.lanes.includes(l.alias) ? i : -1)).filter((i) => i >= 0);
    const first = at[0];
    const last = at[at.length - 1];
    const kept = (l: ParseResult["lanes"][number]): boolean => group.lanes.includes(l.alias) || stay.has(l.alias);
    const inside = result.slice(first, last + 1).filter((l) => !kept(l));
    if (inside.length === 0) continue;
    const members = result.slice(first, last + 1).filter(kept);
    result = [...result.slice(0, first), ...members, ...inside, ...result.slice(last + 1)];
  }
  return result;
}

/**
 * The steps with the lanes of each removed step across lanes in the order of
 * the united diagram: the old version may define them in another order
 * (DD-104), and the layout expects the diagram's (DD-124). For the drawing
 * only: the data and the text name them as the old version writes them.
 */
function inLaneOrder(nodes: readonly Node[], lanes: ParseResult["lanes"]): Node[] {
  return nodes.map((node) => {
    if (node.change !== "removed" || !node.lanes) return node;
    const covered = new Set(node.lanes);
    return { ...node, lanes: lanes.filter((l) => covered.has(l.alias)).map((l) => l.alias) };
  });
}

/**
 * The lanes of the old version whose alias changed (DD-104): each lane that
 * has no lane of its alias in the new version, matched to a new lane with no
 * lane of its alias in the old one, by the name, where that name is one such
 * lane's on each side. Anything less certain (the name changed too, or two
 * lanes share it) stays a lane removed and a lane added.
 *
 * @returns The new alias of each such old lane
 */
function aliasRenames(o: ParseResult, n: ParseResult): Map<string, string> {
  const oldAliases = new Set(o.lanes.map((l) => l.alias));
  const newAliases = new Set(n.lanes.map((l) => l.alias));
  const byName = (lanes: ParseResult["lanes"], others: ReadonlySet<string>): Map<string, string[]> => {
    const names = new Map<string, string[]>();
    for (const l of lanes) if (!others.has(l.alias)) names.set(l.displayName, [...(names.get(l.displayName) ?? []), l.alias]);
    return names;
  };
  const before = byName(o.lanes, newAliases);
  const after = byName(n.lanes, oldAliases);
  const renames = new Map<string, string>();
  for (const [name, aliases] of before) {
    const now = after.get(name);
    if (aliases.length === 1 && now?.length === 1) renames.set(aliases[0], now[0]);
  }
  return renames;
}

/** The old version with the aliases of the new one (DD-104): its lanes, steps, arrows, and groups */
function withAliases(o: ParseResult, renames: ReadonlyMap<string, string>): ParseResult {
  if (renames.size === 0) return o;
  const alias = (a: string): string => renames.get(a) ?? a;
  const nodeIds = new Map(o.nodes.map((node) => [node.id, `${alias(node.lane)}:${node.label}`]));
  const id = (x: string): string => nodeIds.get(x) ?? x;
  return {
    ...o,
    lanes: o.lanes.map((l) => (renames.has(l.alias) ? { ...l, alias: alias(l.alias) } : l)),
    nodes: o.nodes.map((node) => {
      const moved = renames.has(node.lane) ? { ...node, id: id(node.id), lane: alias(node.lane) } : node;
      return node.lanes?.some((l) => renames.has(l)) ? { ...moved, lanes: node.lanes.map(alias) } : moved;
    }),
    edges: o.edges.map((e) => (renames.has(e.from.slice(0, e.from.indexOf(":"))) || renames.has(e.to.slice(0, e.to.indexOf(":"))) ? { ...e, from: id(e.from), to: id(e.to) } : e)),
    ...(o.groups ? { groups: o.groups.map((g) => ({ ...g, lanes: g.lanes.map(alias) })) } : {}),
  };
}

/**
 * The old version with the steps that the ids match (DD-130) under the IDs
 * they have in the new one, so that everything compared after it by lane
 * and name meets the same step. Each keeps its old name and lane. A step
 * whose lane and name another step has now is another step: its ID gets a
 * space at its end, as no step of a text has one.
 */
function withIds(o: ParseResult, n: ParseResult): ParseResult {
  const now = new Map(n.nodes.flatMap((node) => (node.idNumber === undefined ? [] : [[node.idNumber, node.id] as const])));
  const matched = new Map(o.nodes.flatMap((node) => (node.idNumber !== undefined && now.has(node.idNumber) ? [[node.id, now.get(node.idNumber)!] as const] : [])));
  const taken = new Set(matched.values());
  const id = (x: string): string => matched.get(x) ?? (taken.has(x) ? `${x} ` : x);
  if (o.nodes.every((node) => id(node.id) === node.id)) return o;
  return {
    ...o,
    nodes: o.nodes.map((node) => ({ ...node, id: id(node.id) })),
    edges: o.edges.map((e) => ({ ...e, from: id(e.from), to: id(e.to) })),
  };
}

/** The difference and the united diagram, from one reading of both versions */
function compare(old: Version, now: Version): { diff: DiagramDiff; united: ParseResult } {
  const n = now.result;
  // A lane whose alias alone changed is the same lane (DD-104): the old version is read with the new aliases
  const renames = aliasRenames(old.result, n);
  const named = withAliases(old.result, renames);
  // A step with the same id is the same step, whatever its lane and name (DD-130)
  const o = withIds(named, n);
  /** A removed part's step as the old version writes it */
  const oldId = new Map(o.nodes.map((node, i) => [node.id, old.result.nodes[i].id]));
  const asWritten = (id: string): string => oldId.get(id) ?? id;
  const place = (version: DiffVersion, at: SourceLocation): DiffPlace => ({ version, line: at.line, column: at.column });

  // Lanes, by alias
  const oldLanes = new Map(o.lanes.map((l, i) => [l.alias, { lane: l, at: old.locations.lanes[i] }]));
  const laneChange = new Map<string, Change>();
  n.lanes.forEach((l) => {
    const before = oldLanes.get(l.alias);
    if (!before) laneChange.set(l.alias, "added");
    else if (before.lane.displayName !== l.displayName) laneChange.set(l.alias, "changed");
  });
  const lanes = united(
    n.lanes.map((l) => (laneChange.has(l.alias) ? { ...l, change: laneChange.get(l.alias)! } : l)),
    o.lanes,
    (l) => l.alias,
    (l) => ({ ...l, change: "removed" as const })
  );

  // Steps, by the ID they have now: that of the step with the same id, else their lane and name
  const oldNodes = new Map(o.nodes.map((node, i) => [node.id, { node, at: old.locations.nodes[i] }]));
  const newIds = new Set(n.nodes.map((node) => node.id));
  const aspects = new Map<string, StepAspect[]>();
  const nodeChange = new Map<string, Change>();
  for (const node of n.nodes) {
    const before = oldNodes.get(node.id);
    if (!before) nodeChange.set(node.id, "added");
    else {
      const changed = aspectsOf(before.node, node);
      if (changed.length > 0) {
        nodeChange.set(node.id, "changed");
        aspects.set(node.id, changed);
      }
    }
  }
  // The phases of removed steps stand where they stood, also where the new version has dropped them
  const newPhases = new Set((n.phases ?? []).map((p) => p.name));
  const keptPhases = new Set(o.nodes.filter((node) => !newIds.has(node.id) && node.phase !== undefined).map((node) => node.phase!));
  const phases = united(n.phases ?? [], (o.phases ?? []).filter((p) => newPhases.has(p.name) || keptPhases.has(p.name)), (p) => p.name, (p) => p);
  const nodes = united(
    n.nodes.map((node) => {
      const change = nodeChange.get(node.id);
      return change ? { ...node, change, ...(aspects.get(node.id)?.includes("name") ? { oldName: oldNodes.get(node.id)!.node.label } : {}) } : node;
    }),
    o.nodes,
    (node) => node.id,
    (node) => ({ ...node, change: "removed" as const })
  );

  // Arrows, by their steps, label, and kind
  const oldKeys = new Set(o.edges.map(arrowKey));
  const edges = united(
    n.edges.map((e) => (oldKeys.has(arrowKey(e)) ? e : { ...e, change: "added" as const })),
    o.edges,
    arrowKey,
    (e) => ({ ...e, change: "removed" as const })
  );

  // The data, in the order of the united diagram
  const newLaneAt = new Map(n.lanes.map((l, i) => [l.alias, now.locations.lanes[i]]));
  const laneDiffs: LaneDiff[] = lanes.flatMap((l): LaneDiff[] => {
    if (l.change === undefined) return [];
    if (l.change === "removed") return [{ change: "removed", alias: l.alias, name: l.displayName, place: place("old", oldLanes.get(l.alias)!.at) }];
    const before = oldLanes.get(l.alias);
    return [{ change: l.change, alias: l.alias, name: l.displayName, ...(before ? { oldName: before.lane.displayName } : {}), place: place("new", newLaneAt.get(l.alias)!) }];
  });
  const newNodeAt = new Map(n.nodes.map((node, i) => [node.id, now.locations.nodes[i]]));
  // The lanes of the steps across lanes of each version, by ID, both as that version writes them: a text names them with all their lanes (DD-124)
  const oldAcross = new Map(old.result.nodes.flatMap((node) => (node.lanes ? [[node.id, node.lanes] as const] : [])));
  const newAcross = new Map(n.nodes.flatMap((node) => (node.lanes ? [[node.id, node.lanes] as const] : [])));
  const across = (version: ReadonlyMap<string, readonly string[]>, id: string): { lanes?: readonly string[] } => {
    const lanes = version.get(id);
    return lanes ? { lanes } : {};
  };
  const stepDiffs: StepDiff[] = nodes.flatMap((node): StepDiff[] => {
    if (node.change === undefined) return [];
    const common = { id: node.id, lane: node.lane, name: node.label, type: node.type };
    const writtenOld = (removed: Node): { id: string; lane: string } => {
      const id = asWritten(removed.id);
      return { id, lane: id.slice(0, id.indexOf(":")) };
    };
    if (node.change === "removed") {
      const written = writtenOld(node);
      return [{ change: "removed", ...common, ...written, ...across(oldAcross, written.id), place: place("old", oldNodes.get(node.id)!.at) }];
    }
    const changed = aspects.get(node.id);
    const oldNode = oldNodes.get(node.id)?.node;
    const lanes = changed?.includes("lanes") ? { oldLanes: lanesOf(oldNode!), lanes: lanesOf(node) } : across(newAcross, node.id);
    return [{ change: node.change, ...common, ...(changed?.includes("name") ? { oldName: oldNode!.label } : {}), ...(changed ? { aspects: changed } : {}), ...(changed?.includes("shape") ? { oldType: oldNode?.type } : {}), ...lanes, place: place("new", newNodeAt.get(node.id)!) }];
  });
  const oldEdgeAt = new Map(o.edges.map((e, i) => [arrowKey(e), old.locations.edges[i]]));
  const newEdgeAt = new Map(n.edges.map((e, i) => [arrowKey(e), now.locations.edges[i]]));
  const arrowDiffs: ArrowDiff[] = edges.flatMap((e): ArrowDiff[] => {
    if (e.change !== "added" && e.change !== "removed") return [];
    const version = e.change === "added" ? "new" : "old";
    const at = (version === "new" ? newEdgeAt : oldEdgeAt).get(arrowKey(e))!;
    const [from, to] = version === "old" ? [asWritten(e.from), asWritten(e.to)] : [e.from, e.to];
    const lanes = version === "old" ? oldAcross : newAcross;
    const ends = { ...(lanes.has(from) ? { fromLanes: lanes.get(from) } : {}), ...(lanes.has(to) ? { toLanes: lanes.get(to) } : {}) };
    return [{ change: e.change, from, to, ...ends, label: e.label, line: e.line ?? "solid", heads: e.heads ?? "end", place: place(version, at) }];
  });

  const same = laneDiffs.length + stepDiffs.length + arrowDiffs.length === 0;
  const aliases: OtherDiff[] = [...renames].map(([before, after]) => ({ topic: "alias", change: "changed", name: n.lanes.find((l) => l.alias === after)!.displayName, old: before, new: after }));
  const diff: DiagramDiff = { same, lanes: laneDiffs, steps: stepDiffs, arrows: arrowDiffs, other: [...aliases, ...otherChanges(o, n, oldNodes)] };
  // The lanes of a step across lanes stand as in the new version: a removed lane moves out from among them (DD-124)
  const drawnLanes = outsideGroups(
    outsideGroups(lanes, n.groups ?? []),
    n.nodes.flatMap((node) => (node.lanes ? [{ name: node.id, lanes: node.lanes }] : [])),
    new Set(n.lanes.map((l) => l.alias))
  );
  // Without a difference this is the new version as parsed, part for part, so it is drawn byte for byte
  const merged: ParseResult = {
    ...n,
    lanes: drawnLanes,
    nodes: inLaneOrder(nodes, drawnLanes),
    edges,
    ...(phases.length > 0 ? { phases } : {}),
  };
  return { diff, united: merged };
}

/** The changes that are told and not drawn: the title, phases, groups, the legend, the first line */
function otherChanges(o: ParseResult, n: ParseResult, oldNodes: ReadonlyMap<string, { readonly node: Node }>): OtherDiff[] {
  const other: OtherDiff[] = [];
  const valued = (topic: DiffTopic, before: string | undefined, after: string | undefined): void => {
    if (before === after) return;
    const change: Change = before === undefined ? "added" : after === undefined ? "removed" : "changed";
    other.push({ topic, change, ...(before === undefined ? {} : { old: before }), ...(after === undefined ? {} : { new: after }) });
  };
  valued("title", o.title, n.title);
  // Phases by name, and the steps that stay but moved to another phase
  const oldPhases = (o.phases ?? []).map((p) => p.name);
  const newPhases = (n.phases ?? []).map((p) => p.name);
  for (const name of newPhases) if (!oldPhases.includes(name)) other.push({ topic: "phase", change: "added", name });
  for (const name of oldPhases) if (!newPhases.includes(name)) other.push({ topic: "phase", change: "removed", name });
  for (const node of n.nodes) {
    const before = oldNodes.get(node.id)?.node;
    if (before && before.phase !== node.phase) {
      other.push({ topic: "step-phase", change: "changed", name: node.id, ...(node.lanes ? { lanes: node.lanes } : {}), ...(before.phase === undefined ? {} : { old: before.phase }), ...(node.phase === undefined ? {} : { new: node.phase }) });
    }
  }
  // Groups of lanes by name, and their lanes
  const lanesOf = (g: LaneGroup): string => g.lanes.join(", ");
  const oldGroups = new Map((o.groups ?? []).map((g) => [g.name, lanesOf(g)]));
  const newGroups = new Map((n.groups ?? []).map((g) => [g.name, lanesOf(g)]));
  for (const [name, members] of newGroups) {
    const before = oldGroups.get(name);
    if (before === undefined) other.push({ topic: "group", change: "added", name, new: members });
    else if (before !== members) other.push({ topic: "group", change: "changed", name, old: before, new: members });
  }
  for (const [name, members] of oldGroups) if (!newGroups.has(name)) other.push({ topic: "group", change: "removed", name, old: members });
  // The legend, entry by entry
  const entry = (l: LegendEntry): string => `${arrowText(null, l.line, l.heads)} ${l.text}`;
  const oldLegend = (o.legend ?? []).map(entry);
  const newLegend = (n.legend ?? []).map(entry);
  for (const name of newLegend) if (!oldLegend.includes(name)) other.push({ topic: "legend", change: "added", name });
  for (const name of oldLegend) if (!newLegend.includes(name)) other.push({ topic: "legend", change: "removed", name });
  // The first line
  valued("orientation", o.orientation ?? "vertical", n.orientation ?? "vertical");
  valued("mode", o.mode ?? "document", n.mode ?? "document");
  if ((o.numbered ?? false) !== (n.numbered ?? false)) other.push({ topic: "numbered", change: n.numbered ? "added" : "removed" });
  return other;
}

/**
 * Compares two versions of a diagram (DD-090): the lanes, steps, and arrows
 * that were added, removed, or changed, each with its place in the source
 * it is in, and what else changed (title, phases, groups, legend, first line).
 *
 * @param oldSource - The earlier version's DSL source
 * @param newSource - The new version's DSL source
 * @param options - Language of the parse errors (DD-106)
 * @returns The difference; `same` when no lane, step, or arrow changed
 * @throws SwimlaneProcessingError for a parse error, with `details.version` "old" or "new"
 *
 * @example
 * ```typescript
 * const diff = diffDiagrams("A = Team\nA: Draft --> A: Send", "A = Team\nA: Draft --> A: Review --> A: Send");
 * diff.steps; // [{ change: "added", id: "A:Review", ... }]
 * ```
 */
export function diffDiagrams(oldSource: string, newSource: string, options: ParseOptions = {}): DiagramDiff {
  options = stated(options);
  return compare(read(oldSource, "old", options), read(newSource, "new", options)).diff;
}

/**
 * The united diagram of two versions (DD-090): the new version with the
 * removed lanes where they stood, the removed steps in their old lanes, and
 * the removed arrows between their steps, every part that differs with its
 * `change`. Laid out and rendered like any diagram, it is the picture of
 * the difference ({@link renderDiff}). Without a difference it is the new
 * version as parsed.
 *
 * @param oldSource - The earlier version's DSL source
 * @param newSource - The new version's DSL source
 * @param options - Language of the parse errors (DD-106)
 * @throws SwimlaneProcessingError for a parse error, with `details.version` "old" or "new"
 */
export function unitedDiagram(oldSource: string, newSource: string, options: ParseOptions = {}): ParseResult {
  options = stated(options);
  return compare(read(oldSource, "old", options), read(newSource, "new", options)).united;
}

/**
 * Renders the difference between two versions of a diagram as one SVG
 * picture (DD-090): the new version, with what was added marked "+", what
 * was removed still drawn where it stood (hollow and dashed, thin, struck
 * through, marked "−"), and what changed marked "~", without color; a
 * legend under the drawing names the marks that occur, and the accessible
 * text says what changed. Without a difference it is the new version's
 * drawing, byte for byte.
 *
 * @param oldSource - The earlier version's DSL source
 * @param newSource - The new version's DSL source
 * @param options - The options of a render; `locale` also of the parse errors (DD-106)
 * @returns SVG string
 * @throws SwimlaneProcessingError for a parse error (with `details.version`) or a layout error
 * @throws RangeError for invalid option values
 */
export function renderDiff(oldSource: string, newSource: string, options: DiffRenderOptions = {}): string {
  options = stated(options);
  checkLayoutOptions(options);
  checkRendererOptions(options);
  return render(layout(unitedDiagram(oldSource, newSource, { locale: options.locale }), options), options);
}

/** The words of the text in one language */
const EN = {
  none: "No changes.",
  noneDrawn: "No changes to lanes, steps, or arrows.",
  count: (total: number, parts: readonly string[]) => `${total} change${total === 1 ? "" : "s"}: ${parts.join(", ")}.`,
  tally: (n: number, part: "lane" | "step" | "arrow", change: Change) => `${n} ${part}${n === 1 ? "" : "s"} ${change}`,
  lane: (change: Change, alias: string, name: string, oldName?: string) => `${change} lane ${alias} (${change === "changed" ? `${oldName} → ${name}` : name})`,
  step: (change: Change, step: string, aspects: readonly string[]) => `${change} step ${step}${aspects.length > 0 ? ` (${aspects.join("; ")})` : ""}`,
  name: (from: string, to: string) => `name: ${from} → ${to}`,
  shape: (from: string, to: string) => `shape: ${from} → ${to}`,
  /** The lanes of a step before and now, those of a step across lanes written "S+L" */
  lanes: (from: string, to: string) => `${from.includes("+") || to.includes("+") ? "lanes" : "lane"}: ${from} → ${to}`,
  aspect: { note: "note", link: "link", mark: "mark" },
  arrow: (change: Change, arrow: string) => `${change} arrow ${arrow}`,
  other: (d: OtherDiff, step: (id: string) => string) => {
    const quoted = (t: string | undefined): string => `"${t}"`;
    switch (d.topic) {
      case "title":
        return d.change === "changed" ? `title changed: ${quoted(d.old)} → ${quoted(d.new)}` : `title ${d.change}: ${quoted(d.new ?? d.old)}`;
      case "phase":
        return `phase ${d.change}: ${d.name}`;
      case "step-phase":
        return `step ${step(d.name!)} moved from ${d.old === undefined ? "no phase" : `phase ${d.old}`} to ${d.new === undefined ? "no phase" : `phase ${d.new}`}`;
      case "group":
        return d.change === "changed" ? `group changed: ${d.name} (${d.old} → ${d.new})` : `group ${d.change}: ${d.name} (${d.new ?? d.old})`;
      case "legend":
        return `legend ${d.change}: ${d.name}`;
      case "numbered":
        return d.change === "added" ? "steps numbered now" : "steps no longer numbered";
      case "alias":
        return `lane alias changed: ${d.name} (${d.old} → ${d.new})`;
      default:
        return `${d.topic} changed: ${d.old} → ${d.new}`;
    }
  },
};

type DiffWording = typeof EN;

const JA_CHANGE: Readonly<Record<Change, string>> = { added: "追加", removed: "削除", changed: "変更" };
const JA_PART = { lane: "レーン", step: "ステップ", arrow: "矢印" } as const;

const JA: DiffWording = {
  none: "変更はありません。",
  noneDrawn: "レーン、ステップ、矢印に変更はありません。",
  count: (total, parts) => `変更 ${total} 件：${parts.join("、")}。`,
  tally: (n, part, change) => `${JA_PART[part]}${JA_CHANGE[change]} ${n}`,
  lane: (change, alias, name, oldName) => `レーン${JA_CHANGE[change]}：${alias}（${change === "changed" ? `${oldName} → ${name}` : name}）`,
  step: (change, step, aspects) => `ステップ${JA_CHANGE[change]}：${step}${aspects.length > 0 ? `（${aspects.join("、")}）` : ""}`,
  name: (from, to) => `名前 ${from} → ${to}`,
  shape: (from, to) => `形 ${from} → ${to}`,
  lanes: (from, to) => `レーン ${from} → ${to}`,
  aspect: { note: "注記", link: "リンク", mark: "強調" },
  arrow: (change, arrow) => `矢印${JA_CHANGE[change]}：${arrow}`,
  other: (d, step) => {
    switch (d.topic) {
      case "title":
        return d.change === "changed" ? `タイトル変更：「${d.old}」→「${d.new}」` : `タイトル${JA_CHANGE[d.change]}：「${d.new ?? d.old}」`;
      case "phase":
        return `フェーズ${JA_CHANGE[d.change]}：${d.name}`;
      case "step-phase":
        return `ステップ「${step(d.name!)}」のフェーズ：${d.old ?? "なし"} → ${d.new ?? "なし"}`;
      case "group":
        return d.change === "changed" ? `グループ変更：${d.name}（${d.old} → ${d.new}）` : `グループ${JA_CHANGE[d.change]}：${d.name}（${d.new ?? d.old}）`;
      case "legend":
        return `凡例${JA_CHANGE[d.change]}：${d.name}`;
      case "numbered":
        return d.change === "added" ? "番号付けを追加" : "番号付けを削除";
      case "orientation":
        return `向き変更：${d.old} → ${d.new}`;
      case "alias":
        return `レーンの別名変更：${d.name}（${d.old} → ${d.new}）`;
      default:
        return `モード変更：${d.old} → ${d.new}`;
    }
  },
};

/** A step as it is written: "ALIAS: Name", or "S+L: Name" with all its lanes for a step across lanes (DD-124) */
function stepText(id: string, lanes?: readonly string[]): string {
  const at = id.indexOf(":");
  return `${lanes ? lanes.join("+") : id.slice(0, at)}: ${id.slice(at + 1)}`;
}

/** An arrow as it is written: "-->", "--label-->", "..>", "==label==>", "<-->", "---" */
function arrowText(label: string | null, line: LineStyle, heads: ArrowHeads): string {
  const c = line === "dotted" ? "." : line === "thick" ? "=" : "-";
  const end = heads === "none" ? c : ">";
  return `${heads === "both" ? "<" : ""}${c}${c}${label === null ? "" : `${label}${c}${c}`}${end}`;
}

/**
 * The difference in words (DD-090): a first line with how many lanes,
 * steps, and arrows were added, removed, and changed ("No changes." when
 * nothing changed), then one line for each, after its place
 * ("new:5:1: added step AP: Approve"), then the changes that are not drawn.
 *
 * @param diff - From {@link diffDiagrams}
 * @param options - The language, and how the two sources are named in places
 * @returns Lines of text, joined by line feeds
 * @throws RangeError for invalid option values
 */
export function diffText(diff: DiagramDiff, options: DiffTextOptions = {}): string {
  options = stated(options);
  const locale = options.locale ?? "en";
  checkChoice("locale", locale, LOCALES);
  checkText("oldName", options.oldName);
  checkText("newName", options.newName);
  const w = locale === "ja" ? JA : EN;
  const names = { old: options.oldName ?? "old", new: options.newName ?? "new" };
  const at = (p: DiffPlace): string => `${names[p.version]}:${p.line}:${p.column}: `;
  const tallies: string[] = [];
  const count = (part: "lane" | "step" | "arrow", list: readonly { readonly change: Change }[]): void => {
    for (const change of ["added", "removed", "changed"] as const) {
      const n = list.filter((d) => d.change === change).length;
      if (n > 0) tallies.push(w.tally(n, part, change));
    }
  };
  count("lane", diff.lanes);
  count("step", diff.steps);
  count("arrow", diff.arrows);
  const total = diff.lanes.length + diff.steps.length + diff.arrows.length;
  const lines = [diff.same ? (diff.other.length === 0 ? w.none : w.noneDrawn) : w.count(total, tallies)];
  for (const d of diff.lanes) lines.push(at(d.place) + w.lane(d.change, d.alias, d.name, d.oldName));
  for (const d of diff.steps) {
    const aspects = (d.aspects ?? []).map((a) => (a === "name" ? w.name(d.oldName!, d.name) : a === "shape" ? w.shape(d.oldType!, d.type) : a === "lanes" ? w.lanes(d.oldLanes!.join("+"), d.lanes!.join("+")) : w.aspect[a]));
    lines.push(at(d.place) + w.step(d.change, stepText(d.id, d.lanes), aspects));
  }
  for (const d of diff.arrows) lines.push(at(d.place) + w.arrow(d.change, `${stepText(d.from, d.fromLanes)} ${arrowText(d.label, d.line, d.heads)} ${stepText(d.to, d.toLanes)}`));
  for (const d of diff.other) lines.push(w.other(d, (id) => stepText(id, d.lanes)));
  return lines.join("\n");
}
