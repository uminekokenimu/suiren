/**
 * The facts of the check (DD-144): what several of its rules ask of a diagram
 * and its text, worked out once from what was read. Plain data: a rule gets
 * nothing else, and facts written by hand do as well as those of a text.
 */

import type { ParseResult, SourceLocations } from "./types.js";
import type { BrokenArrow, SourceReading, WrittenRef } from "./parser.js";
import type { Written, WrittenArrow, WrittenPhase, WrittenPlace } from "./statements.js";
import { sameNameKey } from "./checknames.js";

/** A place in the source, 1-indexed */
export type Place = WrittenPlace;
/** A step of the diagram */
export type Step = ParseResult["nodes"][number];

/** An arrow at the end of a line that goes on, with where the line that it goes on with begins */
interface ContinuedArrow extends BrokenArrow {
  /** 1-indexed column of the first step on that line, or of its "{" */
  readonly nextColumn: number;
}

/** What the rules of the check ask: the first nine as read, the others following from them. */
export interface Facts {
  /** The text itself */
  readonly source: string;
  /** Its lines, to quote from */
  readonly lines: readonly string[];
  /** What the text means */
  readonly result: ParseResult;
  /** Where lanes, phases, groups, the `ids` line, and the names of steps are written */
  readonly locations: SourceLocations;
  /** Every place a step is written, by its name or by its id alone (DD-130), in source order */
  readonly refs: readonly WrittenRef[];
  /** The arrows at the ends of lines that go on (DD-128) */
  readonly broken: readonly ContinuedArrow[];
  /** Where each comment begins */
  readonly comments: readonly WrittenPlace[];
  /** Every `phase` line with the place of its name, in source order */
  readonly phaseLines: readonly WrittenPhase[];
  /** The arrows by the line they are written on, each line's from left to right */
  readonly arrowsOn: ArrowsByLine;

  /** The aliases of the lanes */
  readonly aliases: ReadonlySet<string>;
  /** The name of each lane, by its alias */
  readonly laneName: ReadonlyMap<string, string>;
  /** Where each lane is defined, by its alias */
  readonly laneAt: ReadonlyMap<string, Place>;
  /** Where each phase is written first, by its name */
  readonly phaseAt: ReadonlyMap<string, Place>;
  /** The steps by their IDs */
  readonly nodeById: ReadonlyMap<string, Step>;
  /** Where each step is written first, by its ID */
  readonly nodeAt: ReadonlyMap<string, Place>;
  /** The steps named like a lane and written nowhere with one (DD-084) */
  readonly namedLikeLane: ReadonlySet<string>;
  /** The arrows of the flow, one way each whatever their heads: lines without a head are none (DD-085) */
  readonly arrows: ParseResult["edges"];
  /** How many of them leave each step; a step that none leaves is not in it */
  readonly arrowsOut: ReadonlyMap<string, number>;
  /** The steps that a line leads to from another step, with or without a head */
  readonly hasIn: ReadonlySet<string>;
  /** The steps from which a line leads to another step, with or without a head */
  readonly hasOut: ReadonlySet<string>;
  /** The decisions with one way out (DD-085): one with none is a loose end */
  readonly single: ReadonlySet<string>;
}

/**
 * The facts of one source.
 *
 * @param source - The text
 * @param lines - Its lines
 * @param reading - The same text as read
 */
export function factsOf(source: string, lines: readonly string[], { result, locations, broken, refs, written }: SourceReading): Facts {
  const place = ({ line, column }: Place): Place => ({ line, column });
  const aliases = new Set(result.lanes.map((l) => l.alias));
  const laneWritten = new Set(locations.mentions.filter((m) => m.laneWritten).map((m) => m.id));
  const arrows = result.edges.filter((e) => e.heads !== "none");
  const arrowsOut = new Map<string, number>();
  for (const e of arrows) arrowsOut.set(e.from, (arrowsOut.get(e.from) ?? 0) + 1);
  const between = result.edges.filter((e) => e.from !== e.to);
  const hasOut = new Set(between.map((e) => e.from));
  const begins = flowBegins(written);
  return {
    source,
    lines,
    result,
    locations,
    refs,
    broken: broken.map((b) => ({ ...b, nextColumn: begins.get(b.next)! })),
    comments: written.comments,
    phaseLines: written.statements.filter((s) => s.kind === "phase"),
    arrowsOn: arrowsByLine(written),
    aliases,
    laneName: new Map(result.lanes.map((l) => [l.alias, l.displayName])),
    laneAt: new Map(locations.lanes.map((l) => [l.alias, place(l)])),
    // The first place of a name is the one that stays
    phaseAt: new Map([...locations.phases].reverse().map((p) => [p.name, place(p)])),
    nodeById: new Map(result.nodes.map((n) => [n.id, n])),
    nodeAt: new Map(locations.nodes.map((n) => [n.id, place(n)])),
    namedLikeLane: new Set(result.nodes.filter((n) => aliases.has(n.label) && !laneWritten.has(n.id)).map((n) => n.id)),
    arrows,
    arrowsOut,
    hasIn: new Set(between.map((e) => e.to)),
    hasOut,
    single: new Set(result.nodes.filter((n) => n.type === "decision" && hasOut.has(n.id) && arrowsOut.get(n.id) === 1).map((n) => n.id)),
  };
}

/** The column where the part of a flow on each line begins: its first step there, or the "{" of its list. The lines inside a list are not in it */
function flowBegins({ statements }: Written): ReadonlyMap<number, number> {
  const begins = new Map<number, number>();
  for (const statement of statements) {
    if (statement.kind !== "flow") continue;
    const { steps, list } = statement;
    // From left to right on a line, so the first place of a line is where it begins
    for (const { line, column } of [...steps, ...(list ? [list] : []), ...(list?.out?.steps ?? [])]) {
      if (!begins.has(line)) begins.set(line, column);
    }
  }
  return begins;
}

/** An arrow as it is drawn in the source */
export function drawnArrow({ lines }: Pick<Facts, "lines">, { line, column, endColumn }: WrittenArrow): string {
  return lines[line - 1].slice(column - 1, endColumn - 1);
}

/** The arrows of a source by the line they are written on, each line's from left to right */
type ArrowsByLine = ReadonlyMap<number, readonly WrittenArrow[]>;

function arrowsByLine({ statements }: Written): ArrowsByLine {
  const byLine = new Map<number, WrittenArrow[]>();
  const keep = (arrows: readonly WrittenArrow[]): void => {
    for (const arrow of arrows) (byLine.get(arrow.line) ?? byLine.set(arrow.line, []).get(arrow.line)!).push(arrow);
  };
  for (const statement of statements) {
    if (statement.kind !== "flow") continue;
    keep(statement.arrows);
    const { into, members, out } = statement.list ?? { members: [] };
    if (into) keep([into]);
    for (const member of members) keep(member.arrows);
    if (out) keep([out.arrow, ...out.arrows]);
  }
  return byLine;
}

/**
 * Whether an arrow of a line stands between a step on it and the step
 * written next: before it on the same line, or at the end of a line that
 * goes on with it (DD-128).
 */
export function standsBetween(arrow: WrittenArrow, m: WrittenRef, next: WrittenRef, broken: readonly BrokenArrow[]): boolean {
  if (arrow.column < m.endColumn) return false;
  return arrow.endColumn <= next.column || broken.some((b) => b.line === m.line && b.start === arrow.column - 1 && b.next === next.line);
}

/**
 * Where an arrow between two steps is written (DD-083): on a line where the
 * two steps stand next to each other, or at the end of a line that goes on
 * with the second (DD-128), the first arrow between them that `wanted` takes.
 *
 * @param facts - The facts of the source
 * @param from - ID of the step the arrow leaves
 * @param to - ID of the step it leads to
 * @param wanted - Whether an arrow of the line is the one looked for
 */
export function arrowBetween(
  { arrowsOn, refs, broken }: Pick<Facts, "arrowsOn" | "refs" | "broken">,
  from: string,
  to: string,
  wanted: (arrow: WrittenArrow) => boolean
): WrittenArrow | undefined {
  for (const [k, m] of refs.entries()) {
    const next = refs[k + 1];
    if (m.id !== from || next?.id !== to) continue;
    const arrow = arrowsOn.get(m.line)?.find((a) => standsBetween(a, m, next, broken) && wanted(a));
    if (arrow) return arrow;
  }
  return undefined;
}

/** One answer on several arrows of a decision, from {@link repeatedAnswers} */
interface RepeatedAnswer {
  readonly decision: string;
  /** The ways, each once, in the order written: a step and the answer as written */
  readonly ways: readonly { readonly to: string; readonly label: string }[];
}

/**
 * The answers of each decision that are one (DD-109): the arrows out of it
 * with a head and a label whose labels are the same name (see
 * {@link sameNameKey}: also in another case, width, or spacing), when they
 * are two ways or more. Arrows with the same label to the same step are one
 * way.
 *
 * @returns The groups, by decision in source order, then by answer
 */
export function repeatedAnswers(result: ParseResult): RepeatedAnswer[] {
  const groups: RepeatedAnswer[] = [];
  for (const node of result.nodes) {
    if (node.type !== "decision") continue;
    const byKey = new Map<string, { to: string; label: string }[]>();
    for (const e of result.edges) {
      if (e.from !== node.id || e.heads === "none" || e.label === null) continue;
      const key = sameNameKey(e.label);
      const ways = byKey.get(key) ?? byKey.set(key, []).get(key)!;
      if (!ways.some((way) => way.to === e.to && way.label === e.label)) ways.push({ to: e.to, label: e.label });
    }
    for (const ways of byKey.values()) if (ways.length > 1) groups.push({ decision: node.id, ways });
  }
  return groups;
}
