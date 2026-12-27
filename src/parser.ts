/**
 * Step two of reading (DD-139): the statements as written in, the content
 * of the diagram out, with the places of everything and the errors in
 * words. It never looks at the text. The public functions `parse` and
 * `locate` run both steps.
 */

import type { Edge, LaneGroup, LegendEntry, Locale, Node, NodeMention, NodeType, ParseResult, SourceLocations } from "./types.js";
import { SwimlaneProcessingError } from "./types.js";
import { checkSource, stated } from "./options.js";
import { coveredLanes, lanesOf, unseenAsCodes } from "./helpers.js";
import { parseWording } from "./parserwords.js";
import type { ParseWording } from "./parserwords.js";
import { ALIAS, ID_LIKE_PATTERN, ID_REST_PATTERN, statementsOf } from "./statements.js";
import type {
  Fault,
  Statement,
  Written,
  WrittenArrow,
  WrittenChain,
  WrittenFlow,
  WrittenGroup,
  WrittenIds,
  WrittenLane,
  WrittenLaneLine,
  WrittenLink,
  WrittenMark,
  WrittenName,
  WrittenNote,
  WrittenPhase,
  WrittenPlace,
  WrittenStep,
  WrittenStepLine,
  WrittenTitle,
} from "./statements.js";

/** Options of {@link parse} and {@link locate}. */
export interface ParseOptions {
  /** Language of the error messages and their hints (default "en", DD-106); names and code from the source stay as written, but for characters that show nothing (written as their codes) */
  readonly locale?: Locale;
}

/** The key of a message in the tables of words */
type FaultCode = Exclude<keyof ParseWording, "hint">;
/** What a message is filled with */
type FaultArgs<Code extends FaultCode> = ParseWording[Code] extends (...args: infer Args) => string ? Args : [];

/**
 * What a source is refused for, not yet in words: a fault that step one
 * found, or one of step two. It is thrown as it is, and gets its words in
 * `contentOf`. Only the lack of any lane has no place.
 */
interface Refusal extends Partial<WrittenPlace>, Pick<Fault, "args" | "hint" | "details"> {
  readonly code: FaultCode;
}

function refusal<Code extends FaultCode>(code: Code, at: WrittenPlace, args: FaultArgs<Code>, details: Readonly<Record<string, unknown>> = {}): Refusal {
  return { code, args, line: at.line, column: at.column, details };
}

/**
 * Puts a refusal into words: the one place where a message is made. What it
 * quotes from the source shows its characters that show nothing as codes, so
 * that a reader sees why the text is refused.
 */
function inWords({ code, args, hint, line, column, details }: Refusal, w: ParseWording): SwimlaneProcessingError {
  const say = (text: unknown, filling: readonly unknown[]): string => (typeof text === "function" ? text(...filling) : String(text));
  const message = say(w[code], hint ? [...args, say(w.hint[hint.code], hint.args)] : args);
  return new SwimlaneProcessingError({ type: "ParseError", message: unseenAsCodes(message), line, column, details });
}

/** Where a reference to a step stands in its line, and the lane it is in */
interface RefPlace extends WrittenPlace {
  /** The lane, or the first of them */
  readonly lane: string;
  /** 1-indexed columns after the lanes, where the reference starts if it names none, and where the name starts with its shape markers */
  readonly laneEndColumn: number;
  readonly rawColumn: number;
  /** 1-indexed column after the reference */
  readonly endColumn: number;
}

/**
 * A reference to a step, once it is settled what its text means. Its lane is
 * "@5" where it is that of the step with this id, which may be named further
 * down.
 */
interface NodeRef extends RefPlace {
  readonly label: string;
  readonly type: NodeType;
  /** 1-indexed column of the name, past the lane and the shape markers (DD-070) */
  readonly nameColumn: number;
  /** Whether the lane's alias is written in the reference */
  readonly laneWritten: boolean;
  /** The lanes of a step written across lanes ("S+L: Name"), as written; `lane` is the first */
  readonly lanes?: readonly string[];
  /** The step's id, where it is written (DD-130) */
  readonly idNumber?: number;
  /** Set where the id stands alone: lane, name and shape come from the place that names it */
  readonly nameless?: true;
}

/** What an id stands for (DD-130): the first place that writes it with a name */
type NamedId = Pick<NodeRef, "lane" | "lanes" | "label" | "type" | "line">;

/** A step written across lanes: its lanes as written (the first is its home) and where first so written */
interface SpanWritten extends WrittenPlace {
  readonly lanes: readonly string[];
}

/** The key of a step across lanes: one of its lanes and its name */
function spanKey(lane: string, label: string): string {
  return `${lane}\u0000${label}`;
}

/** Shapes that cannot lie across lanes */
const NO_SPAN: ReadonlySet<NodeType> = new Set<NodeType>(["decision", "start", "end", "parallel", "timer", "message"]);

/** Settled references and the arrows between them */
interface Chain {
  readonly refs: readonly NodeRef[];
  readonly arrows: readonly WrittenArrow[];
}

/** An arrow at the end of a line whose statement goes on with a later one (DD-128). */
export interface BrokenArrow {
  /** 1-indexed line of the arrow */
  readonly line: number;
  /** 0-indexed start and end (exclusive) of the arrow in its line */
  readonly start: number;
  readonly end: number;
  readonly label: string | null;
  /** 1-indexed line of the step it leads to */
  readonly next: number;
}

/** Mutable node record used while the steps are tied. */
interface NodeRecord extends WrittenPlace {
  readonly id: string;
  readonly lane: string;
  /** The lanes a step across lanes covers, in the order of the lanes */
  readonly lanes?: readonly string[];
  readonly label: string;
  type: NodeType;
  link?: string;
  /** The node's phase (DD-075): where it stands alone on a line, or else where it is first written */
  phase?: string;
  /** The phase under which the node stands alone on a line, which is then its phase */
  placed?: string;
  /** Paragraphs of the node's note (DD-078), in the order written, each once */
  notes?: string[];
  /** Whether a `mark` line emphasizes the node (DD-080) */
  marked?: true;
  /** The first `note` or `mark` line of the node, for the error of a bar that has one */
  noted?: WrittenNote | WrittenMark;
}

/**
 * Parses a swimlane DSL string into structured data.
 *
 * Supported lines (see docs/DSL.md):
 * - `ALIAS = Display Name` defines a lane
 * - `ALIAS: Node` declares a node
 * - `ALIAS: Node --> ALIAS: Node [--> ...]` defines a chain of edges;
 *   `--Label-->` labels an edge; a node without `ALIAS:` is in the lane of
 *   the node before it (DD-047); a line that ends with an arrow goes on with
 *   the next line (DD-128)
 * - `NODE --> {`, one member per line, then `} --> NODE` connects the
 *   nodes before and after the list to every member (DD-047)
 * - `link ALIAS: Node = target` links a node to another diagram or page
 * - `title Text` gives the diagram a visible title (DD-081)
 * - `ids` or `ids 21`, before the first step, lets steps have ids:
 *   `ALIAS@5: Node`, and `@5` alone for the same step (DD-130)
 * - `# ...` comments, at the line start or after whitespace
 *
 * The same lane and name always refer to the same node. Shape markers
 * (`<Name>` decision, `(Name)` start, `((Name))` end, `[= Name =]` fork/join
 * bar, `[[ Name ]]` subprocess, `[(Name)]` data store, `[/Name/]` document)
 * apply to the node wherever they are written; conflicting shapes are an error. Identical
 * edges (same source, target, and label) are kept once.
 *
 * @param source - DSL source text
 * @param options - Language of the error messages (DD-106)
 * @returns Parsed lanes, nodes, and edges
 * @throws SwimlaneProcessingError for parse errors
 * @throws RangeError for a source that is no text, or a locale other than "en" and "ja"
 */
export function parse(source: string, options: ParseOptions = {}): ParseResult {
  return readSource(source, stated(options)).result;
}

/**
 * Finds where each lane is defined and where each node is first mentioned
 * (DD-053): the place an editor jumps to from the drawing, and where a
 * check points to. Parses the source as {@link parse} does.
 *
 * @param source - DSL source text
 * @param options - Language of the error messages (DD-106)
 * @returns 1-indexed lines and columns, in the order of the parsed lanes and nodes
 * @throws SwimlaneProcessingError for parse errors
 * @throws RangeError for a source that is no text, or a locale other than "en" and "ja"
 */
export function locate(source: string, options: ParseOptions = {}): SourceLocations {
  return readSource(source, stated(options)).locations;
}

/**
 * One place a step is written, with or without its name, for what edits the
 * references themselves (DD-130). Its lane is the one written, taken over, or
 * the id's.
 */
export interface WrittenRef extends RefPlace {
  /** The step's ID, "ALIAS:Name" */
  readonly id: string;
  /** The id written there */
  readonly idNumber?: number;
  /** Whether the id stands alone */
  readonly nameless: boolean;
}

/** All that one reading of a source gives. */
export interface SourceReading {
  readonly result: ParseResult;
  readonly locations: SourceLocations;
  readonly broken: readonly BrokenArrow[];
  /** Every place a step is written, in source order */
  readonly refs: readonly WrittenRef[];
  /** The statements that were read (DD-139): what looks at the notation itself takes it from them, and not from the lines */
  readonly written: Written;
}

/**
 * {@link parse} and {@link locate} in one reading, with the arrows at the
 * ends of lines that go on (DD-128), every reference, and the statements
 * as written (DD-139), for the check and the forms of ids (DD-130). Internal.
 *
 * @internal
 */
export function readSource(source: string, options: ParseOptions = {}): SourceReading {
  checkSource("source", source);
  const w = parseWording(options.locale);
  return inContent(statementsOf(source), w);
}

/**
 * Step two of reading (DD-139): what the statements mean, with the errors
 * in words. It never sees the text. Internal.
 *
 * @param written - The statements, as `statementsOf` gives them
 * @throws SwimlaneProcessingError for the first fault
 *
 * @internal
 */
export function contentOf(written: Written, options: ParseOptions = {}): SourceReading {
  return inContent(written, parseWording(options.locale));
}

function inContent(written: Written, w: ParseWording): SourceReading {
  try {
    const settled = settleAll(written.statements);
    return contentFrom(written, settled, tieAll(settled));
  } catch (error) {
    // A refusal is plain data; an Error is a fault of the program
    throw error instanceof Error ? error : inWords(error as Refusal, w);
  }
}

// ---- First the walk down: what each reference means, given what stands above it ----

/** What the statements above a place define, and the statements settled so far */
interface Settled {
  readonly lanes: WrittenLaneLine[];
  readonly aliases: Set<string>;
  readonly groups: LaneGroup[];
  title: WrittenTitle | undefined;
  /** The `ids` line (DD-130) */
  ids: WrittenIds | undefined;
  /** The statements that have steps, and the phases between them, in source order: what is left to tie */
  readonly parts: SettledPart[];
}

/** A statement that has steps, with its references settled, or the phase that begins between two */
type SettledPart =
  | WrittenPhase
  /** The chains of a flow. Of a list each member reads as a line of its own, "BEFORE --> MEMBER --> AFTER" */
  | { readonly kind: "flow"; readonly chains: readonly Chain[] }
  /** A statement about one step */
  | { readonly kind: "one"; readonly statement: OneStep; readonly ref: NodeRef };

/** The statements with one step */
type OneStep = WrittenNote | WrittenMark | WrittenLink | WrittenStepLine;

/**
 * Settles all statements. What stands above the first fault is tied before
 * that fault is told, so a fault of the steps above it comes first; in a
 * text with an `ids` line, whose names may stand further down, the fault is
 * told at once.
 */
function settleAll(statements: readonly Statement[]): Settled {
  const above: Settled = { lanes: [], aliases: new Set(), groups: [], title: undefined, ids: undefined, parts: [] };
  try {
    for (const statement of statements) settle(statement, above);
    // The one error without a place
    if (above.lanes.length === 0) throw { code: "noLanes", args: [], details: {} } satisfies Refusal;
  } catch (fault) {
    if (!(fault instanceof Error) && !above.ids) tie(above, NO_NAMES);
    throw fault;
  }
  return above;
}

/** Settles one statement: checks it against what stands above it, and adds to that what it says itself */
function settle(statement: Statement, above: Settled): void {
  switch (statement.kind) {
    case "fault":
      throw statement.fault;
    case "header":
      if (statement.fault) throw statement.fault;
      return;
    case "legend":
      return;
    case "phase":
      above.parts.push(statement);
      return;
    case "title":
      if (above.title) throw refusal("titleTwice", statement, [above.title.line], { line: above.title.line });
      above.title = statement;
      return;
    case "ids":
      if (above.ids) throw refusal("idsTwice", statement, [above.ids.line], { line: statement.text });
      if (above.parts.some((part) => part.kind !== "phase")) throw refusal("idsPlace", statement, [], { line: statement.text });
      if (statement.fault) throw statement.fault;
      above.ids = statement;
      return;
    case "lane":
      settleLane(statement, above);
      return;
    case "group":
      above.groups.push(settleGroup(statement, above));
      return;
    case "link":
    case "step":
      if (statement.otherwise && !holds(statement.step, above)) throw statement.otherwise;
      above.parts.push({ kind: "one", statement, ref: settleStep(statement.step, null, above) });
      if (statement.kind === "link" && statement.fault) throw statement.fault;
      return;
    case "note":
    case "mark":
      above.parts.push({ kind: "one", statement, ref: settleStep(statement.step, null, above) });
      return;
    case "flow":
      settleFlow(statement, above);
  }
}

/** An arrow "=>" before an alias and a colon, at the start of a lane's name (DD-084) */
const ARROW_BEFORE_ALIAS = new RegExp(String.raw`^(=*>)\s*${ALIAS}\s*[:：]`);

function settleLane(lane: WrittenLaneLine, above: Settled): void {
  const { alias, name } = lane;
  if (above.aliases.has(alias)) {
    // A line of another notation, "C => S: Order", where C is a lane already (DD-084)
    const arrow = ARROW_BEFORE_ALIAS.exec(name)?.[1];
    throw refusal("duplicateLane", lane, [alias, arrow], { alias });
  }
  above.aliases.add(alias);
  above.lanes.push(lane);
}

/** The lanes of a group (DD-076), in the order of the lanes, where they stand next to each other */
function settleGroup(group: WrittenGroup, { lanes, aliases, groups }: Settled): LaneGroup {
  const { name, line } = group;
  group.lanes.forEach(({ alias, column }, k) => {
    const at = { line, column };
    if (!aliases.has(alias)) throw refusal("groupLane", at, [alias], { alias });
    if (group.lanes.findIndex((other) => other.alias === alias) !== k) throw refusal("groupTwice", at, [alias], { alias });
    const other = groups.find((g) => g.lanes.includes(alias));
    if (other) throw refusal("groupOther", at, [alias, other.name], { alias, groups: [other.name, name] });
  });
  const positions = group.lanes.map(({ alias }) => lanes.findIndex((l) => l.alias === alias)).sort((a, b) => a - b);
  const inOrder = positions.map((at) => lanes[at].alias);
  const gap = positions.findIndex((at, k) => k > 0 && at !== positions[k - 1] + 1);
  if (gap > 0) {
    const between = lanes[positions[gap - 1] + 1].alias;
    throw refusal("groupGap", group, [name, between, inOrder[gap - 1], inOrder[gap]], { lanes: inOrder, between });
  }
  return { name, lanes: inOrder };
}

/** Settles the steps of a flow, and expands its list, so that the short and the long form give the same (DD-047) */
function settleFlow({ steps, arrows, fault, list }: WrittenFlow, above: Settled): void {
  const own = settleChain({ steps, arrows, fault }, null, above);
  if (own.refs.length > 0) above.parts.push({ kind: "flow", chains: [own] });
  if (!list) return;
  const before = own.refs.at(-1);
  const members: Chain[] = [];
  // A member without a lane is in the lane of the step written last
  let lane = before?.lane ?? null;
  for (const written of list.members) {
    const member = settleChain(written, lane, above);
    members.push(member);
    lane = member.refs[member.refs.length - 1].lane;
  }
  if (!list.end) throw refusal("listNotClosed", list, []);
  if (list.fault) throw list.fault;
  const after = list.out && settleChain(list.out, null, above);
  if (members.length === 0) throw refusal("emptyList", list, []);
  const chains = members.map((member) => ({
    refs: [...(before ? [before] : []), ...member.refs, ...(after ? after.refs : [])],
    arrows: [...(before ? [list.into!] : []), ...member.arrows, ...(after ? [list.out!.arrow, ...after.arrows] : [])],
  }));
  above.parts.push({ kind: "flow", chains });
}

/**
 * Settles the steps of a chain. A step without a lane takes the lane of
 * the step before it, the first one `carriedLane` (null: it must name its
 * lane).
 */
function settleChain({ steps, arrows, fault }: WrittenChain, carriedLane: string | null, above: Settled): Chain {
  const refs: NodeRef[] = [];
  let lane = carriedLane;
  for (const step of steps) {
    const ref = settleStep(step, lane, above);
    refs.push(ref);
    lane = ref.lane;
  }
  if (fault) throw fault;
  return { refs, arrows };
}

/**
 * Whether the parts of a reference hold, given what stands above it. If
 * not, its whole text is a name. The one rule by which step two chooses
 * between the two readings that {@link WrittenStep} holds: an id needs an
 * `ids` line (DD-130), so that a text without one reads as before; a sign
 * that may belong to a name ("注意：高温", "A+B: x", "S@x") needs its lanes
 * defined (DD-065, DD-124).
 */
function holds(step: WrittenStep, above: Settled): boolean {
  if (typeof step.id === "number") return above.ids !== undefined;
  if (step.id === "wrong") return above.ids !== undefined && areLanes(step.lanes, above);
  return step.lanes.length > 0 && step.name !== undefined && (step.whole === undefined || areLanes(step.lanes, above));
}

function areLanes(lanes: readonly WrittenLane[], above: Settled): boolean {
  return lanes.every(({ alias }) => above.aliases.has(alias));
}

/** Settles what one written step refers to, in the lane of the step before it where it names none */
function settleStep(step: WrittenStep, carriedLane: string | null, above: Settled): NodeRef {
  if (step.unless && holds(step.unless.step, above)) throw step.unless.fault;
  if (step.needs && !holds(step.needs.step, above)) throw step.needs.fault;
  if (step.fault) throw step.fault;
  const { text, line, column, lanes, id, name } = step;
  const fail = <Code extends FaultCode>(code: Code, args: FaultArgs<Code>, details: Readonly<Record<string, unknown>>): Refusal => refusal(code, step, args, details);

  if (!holds(step, above)) {
    // "B:" with a defined lane lacks its step's name: it is no name itself
    const lacksName = id === undefined && name === undefined && areLanes(lanes, above);
    if (carriedLane !== null && !lacksName) return refTo((step.whole ?? name)!, step, [carriedLane], false);
    const invalid = fail("invalidReference", [text, /^[Ａ-Ｚａ-ｚ＿]/.test(text)], { text });
    throw !above.ids && ID_LIKE_PATTERN.test(text) ? { ...invalid, hint: { code: "ids", args: [] } } : invalid;
  }
  if (id === "wrong") throw fail("idNumber", [text], { text });
  /** The name with its shape's marks, which ends the reference */
  const raw = name ? text.slice(name.rawColumn - column) : "";
  if (id !== undefined) {
    if (!name && lanes.length > 0) throw fail("idNoName", [text, id], { id });
    if (!name) {
      const end = column + text.length;
      return { lane: `@${id}`, label: "", type: "normal", line, column, nameColumn: end, laneEndColumn: column, rawColumn: end, endColumn: end, laneWritten: false, idNumber: id, nameless: true };
    }
    if (lanes.length === 0 && carriedLane === null) throw fail("idNoLane", [text, id, raw], { id });
  } else if (above.ids && /^[@＠]/.test(raw) && areLanes(lanes, above)) {
    // A name that begins with "@" has an id before it, so that no "SM: @5" is a new step (DD-130)
    const meant = ID_REST_PATTERN.exec(raw.slice(1));
    throw fail("idAsName", [text, text.slice(0, lanesEnd(step) - column), raw, meant && meant[2] === undefined ? Number(meant[1]) : null], { text });
  }
  const aliases = lanes.map(({ alias }) => alias);
  const undefinedLane = aliases.find((alias) => !above.aliases.has(alias));
  if (undefinedLane !== undefined) throw fail("undefinedLane", [undefinedLane, text], { alias: undefinedLane });
  const twice = aliases.find((alias, k) => aliases.indexOf(alias) !== k);
  if (twice !== undefined) throw fail("spanTwice", [twice], { alias: twice });
  const ref = refTo(name!, step, aliases.length > 0 ? aliases : [carriedLane!], aliases.length > 0);
  return id === undefined ? ref : { ...ref, idNumber: id };
}

/** 1-indexed column after the lanes of a reference, where it starts if it names none */
function lanesEnd({ lanes, column }: WrittenStep): number {
  const last = lanes.at(-1);
  return last ? last.column + last.alias.length : column;
}

/** A reference by a name, in lanes that it writes or that are taken over */
function refTo(name: WrittenName, step: WrittenStep, lanes: readonly string[], laneWritten: boolean): NodeRef {
  return {
    lane: lanes[0],
    label: name.text,
    type: name.shape,
    column: step.column,
    line: step.line,
    nameColumn: name.column,
    laneEndColumn: laneWritten ? lanesEnd(step) : step.column,
    rawColumn: name.rawColumn,
    endColumn: step.column + step.text.length,
    laneWritten,
    ...(lanes.length > 1 ? { lanes } : {}),
  };
}

// ---- Then the tying: which references are one step, and what is said of it ----

type IdNames = ReadonlyMap<number, NamedId>;
type Spans = ReadonlyMap<string, SpanWritten>;

/** A text without ids */
const NO_NAMES: IdNames = new Map();

/** The steps and arrows of a source, and every place where they are written */
interface Tied {
  /** The steps, by their ID, in the order in which they are first written */
  readonly nodes: Map<string, NodeRecord>;
  readonly edges: Map<string, Edge>;
  /** Where each edge is first written (DD-090): its source's reference on the arrow's line */
  readonly edgeLocations: WrittenPlace[];
  /** Every place a step is written, keyed by line and column (lists repeat references) */
  readonly written: Map<string, WrittenRef>;
  /** Those with a name */
  readonly mentions: Map<string, NodeMention>;
  /** The id of each step, and where it is first written with it */
  readonly idOfNode: Map<string, { readonly number: number; readonly line: number }>;
  /** The steps written across lanes, by each covered lane and name */
  readonly spanWritten: Map<string, SpanWritten>;
  /** The phase that the steps written from here on belong to */
  phase?: string;
}

/** What is known of a step before the tying, wherever it is written */
interface Known {
  /** The lanes in their order */
  readonly lanes: readonly WrittenLaneLine[];
  /** What each id stands for */
  readonly names: IdNames;
  /** The steps across lanes; absent in the first walk, which finds them */
  readonly spans?: Spans;
}

/**
 * Ties the steps. A step across lanes may be written so further down than
 * its name alone: where there is one, every reference is tied again with
 * all of them known (DD-124).
 */
function tieAll(settled: Settled): Tied {
  const names = settled.ids ? resolveIds(settled.parts) : NO_NAMES;
  const tied = tie(settled, names);
  refuseBarText(tied);
  const spans = tied.spanWritten;
  if (spans.size === 0) return tied;
  const again = tie(settled, names, spans);
  refuseBarText(again);
  for (const { id, lane, lanes, label, type } of again.nodes.values()) {
    if (lanes === undefined || !NO_SPAN.has(type)) continue;
    const at = spans.get(spanKey(lane, label))!;
    throw refusal("spanShape", at, [`${at.lanes.join("+")}: ${label}`, type], { node: id, shape: type });
  }
  return again;
}

/** A bar shows no text and no emphasis (DD-078, DD-080), wherever its shape is written */
function refuseBarText({ nodes }: Tied): void {
  for (const { id, lane, label, type, noted } of nodes.values()) {
    if (type === "parallel" && noted) throw refusal("barText", noted, [`${lane}: ${label}`, noted.kind === "note"], { node: id });
  }
}

/**
 * What each id stands for (DD-130), from the first places that name them. A
 * lane that such a place takes over from an id is that id's own.
 */
function resolveIds(parts: readonly SettledPart[]): IdNames {
  /** The first place of each id that has the name, and the first where it stands alone */
  const found = new Map<number, NodeRef>();
  const alone = new Map<number, NodeRef>();
  const isBefore = (a: WrittenPlace, b: WrittenPlace): boolean => a.line < b.line || (a.line === b.line && a.column < b.column);
  for (const part of parts) {
    const refs = part.kind === "flow" ? part.chains.flatMap((chain) => chain.refs) : part.kind === "one" ? [part.ref] : [];
    for (const ref of refs) {
      if (ref.idNumber === undefined) continue;
      const places = ref.nameless ? alone : found;
      const earlier = places.get(ref.idNumber);
      // A list repeats what stands behind it: first is what stands first in the text
      if (!earlier || isBefore(ref, earlier)) places.set(ref.idNumber, ref);
    }
  }
  const [unnamed] = [...alone.values()].filter((ref) => !found.has(ref.idNumber!)).sort((a, b) => a.line - b.line || a.column - b.column);
  if (unnamed) {
    let range: [number, number] | null = null;
    for (const used of found.keys()) range = range ? [Math.min(range[0], used), Math.max(range[1], used)] : [used, used];
    throw refusal("idUnknown", unnamed, [unnamed.idNumber!, range], { id: unnamed.idNumber });
  }
  const names = new Map<number, NamedId>();
  for (const number of found.keys()) {
    // The lane of an id, along the ids that it is taken over from; found once for each
    const way = new Set<number>();
    let at = number;
    while (!names.has(at)) {
      const ref = found.get(at)!;
      // Names that take their lanes from each other's ids
      if (way.has(at)) throw refusal("idNoLane", ref, [`@${at}: ${ref.label}`, at, ref.label], { id: at });
      way.add(at);
      if (!ref.lane.startsWith("@")) break;
      at = Number(ref.lane.slice(1));
    }
    const lane = names.get(at)?.lane ?? found.get(at)!.lane;
    for (const each of way) {
      const { lanes, label, type, line } = found.get(each)!;
      names.set(each, { lane, ...(lanes ? { lanes } : {}), label, type, line });
    }
  }
  return names;
}

/** Goes through the settled statements once and ties what they say of one step together */
function tie({ parts, lanes }: Settled, names: IdNames, spans?: Spans): Tied {
  const known: Known = { lanes, names, spans };
  const tied: Tied = { nodes: new Map(), edges: new Map(), edgeLocations: [], written: new Map(), mentions: new Map(), idOfNode: new Map(), spanWritten: new Map() };
  for (const part of parts) {
    // The steps first written below a phase line belong to it (DD-075)
    if (part.kind === "phase") tied.phase = part.name;
    else if (part.kind === "flow") for (const chain of part.chains) tieChain(chain, tied, known);
    else tieOne(part.statement, part.ref, tied, known);
  }
  return tied;
}

/** Adds the steps of a chain, and an edge for each arrow */
function tieChain({ refs, arrows }: Chain, tied: Tied, known: Known): void {
  const ids = refs.map((ref) => tieStep(ref, tied, known).id);
  arrows.forEach(({ label, style, heads }, i) => {
    const [from, to] = [ids[i], ids[i + 1]];
    const key = `${from}\u0000${to}\u0000${label ?? ""}\u0000${style}\u0000${heads}`;
    if (tied.edges.has(key)) return;
    // Defaults stay unwritten, so earlier results compare equal
    tied.edges.set(key, { from, to, label, ...(style === "solid" ? {} : { line: style }), ...(heads === "end" ? {} : { heads }) });
    tied.edgeLocations.push({ line: refs[i].line, column: refs[i].column });
  });
}

/** Adds what a statement says of its one step */
function tieOne(statement: OneStep, ref: NodeRef, tied: Tied, known: Known): void {
  const record = tieStep(ref, tied, known);
  const step = (): string => stepName(record.lane, record.label, tied, known);
  switch (statement.kind) {
    case "note":
      record.noted ??= statement;
      record.notes ??= [];
      if (!record.notes.includes(statement.text)) record.notes.push(statement.text);
      return;
    case "mark":
      record.noted ??= statement;
      record.marked = true;
      return;
    case "link": {
      const { target, targetColumn, line, fault } = statement;
      // A target that is not allowed is told by itself
      if (fault) return;
      if (record.link !== undefined && record.link !== target) {
        throw refusal("linkTwice", { line, column: targetColumn }, [step(), record.link], { node: record.id, links: [record.link, target] });
      }
      record.link = target;
      return;
    }
    case "step": {
      // A step written alone below a phase line belongs to that phase,
      // wherever it is written first (DD-075): the way to say where a
      // step belongs that several phases lead to
      const { phase } = tied;
      if (phase === undefined) return;
      if (record.placed !== undefined && record.placed !== phase) {
        throw refusal("twoPhases", ref, [step(), record.placed, phase], { node: record.id, phases: [record.placed, phase] });
      }
      record.phase = record.placed = phase;
    }
  }
}

/** A step as messages name it: with all its lanes when it lies across lanes */
function stepName(lane: string, label: string, tied: Tied, known: Known): string {
  const across = (known.spans ?? tied.spanWritten).get(spanKey(lane, label));
  return `${across ? across.lanes.join("+") : lane}: ${label}`;
}

/** The lanes of a step in an order by which two of them compare */
function sortedLanes(step: Pick<NamedId, "lane" | "lanes">): string {
  return [...coveredLanes(step)].sort().join("+");
}

/** A reference with what its ids stand for: its own where it has no name, and that of the step it takes its lane from */
function named(ref: NodeRef, names: IdNames): NodeRef {
  if (ref.nameless) {
    const { lane, lanes, label, type } = names.get(ref.idNumber!)!;
    return { ...ref, lane, label, type, ...(lanes ? { lanes } : {}) };
  }
  return ref.lane.startsWith("@") ? { ...ref, lane: names.get(Number(ref.lane.slice(1)))!.lane } : ref;
}

/** Ties one reference to its step, which it makes where it is the first */
function tieStep(settled: NodeRef, tied: Tied, known: Known): NodeRecord {
  const ref = named(settled, known.names);
  if (ref.idNumber !== undefined && !ref.nameless) checkIdName(ref, ref.idNumber, known.names.get(ref.idNumber)!);
  const across = tieSpan(ref, tied, known);
  const id = `${across ? across.lanes[0] : ref.lane}:${ref.label}`;
  keepPlace(ref, id, tied);
  if (ref.idNumber !== undefined) {
    const first = tied.idOfNode.get(id);
    if (!first) tied.idOfNode.set(id, { number: ref.idNumber, line: ref.line });
    else if (first.number !== ref.idNumber) {
      throw refusal(
        "idTwoIds", ref, [stepName(ref.lane, ref.label, tied, known), first.number, first.line, ref.idNumber, ref.line],
        { node: id, ids: [first.number, ref.idNumber], lines: [first.line, ref.line] }
      );
    }
  }
  const existing = tied.nodes.get(id);
  if (existing) {
    // A shaped reference turns a plain node into that shape; two different
    // shapes for one node are a mistake
    if (ref.type !== "normal" && ref.type !== existing.type) {
      if (existing.type !== "normal") {
        throw refusal("twoShapes", ref, [stepName(ref.lane, ref.label, tied, known), existing.type, ref.type], { node: id, shapes: [existing.type, ref.type] });
      }
      existing.type = ref.type;
    }
    return existing;
  }
  const record: NodeRecord = {
    id,
    lane: across ? across.lanes[0] : ref.lane,
    label: ref.label,
    type: ref.type,
    ...(across ? { lanes: known.lanes.filter((l) => across.lanes.includes(l.alias)).map((l) => l.alias) } : {}),
    ...(tied.phase === undefined ? {} : { phase: tied.phase }),
    line: ref.line,
    column: ref.column,
  };
  tied.nodes.set(id, record);
  return record;
}

/** An id is one step wherever it is written with a name (DD-130) */
function checkIdName(ref: NodeRef, number: number, first: NamedId): void {
  if (first.label === ref.label && sortedLanes(first) === sortedLanes(ref)) return;
  throw refusal(
    "idTwoSteps", ref, [number, `${lanesOf(first)}: ${first.label}`, first.line, `${lanesOf(ref)}: ${ref.label}`, ref.line],
    { id: number, lines: [first.line, ref.line] }
  );
}

/**
 * The step across lanes that a reference means, if it is one. Such a step
 * is named with all its lanes every time: a covered lane alone with its
 * name is neither that step nor another one (DD-124)
 */
function tieSpan(ref: NodeRef, { spanWritten }: Tied, { spans }: Known): SpanWritten | undefined {
  const { lane, lanes, label, line, column } = ref;
  const other = (earlier: SpanWritten): Refusal =>
    refusal("spanLanes", ref, [label, earlier.lanes.join("+"), earlier.line, lanesOf(ref)], { lanes: [earlier.lanes, coveredLanes(ref)], lines: [earlier.line, line] });
  for (const alias of lanes ?? []) {
    const earlier = spanWritten.get(spanKey(alias, label));
    if (earlier && sortedLanes({ lane, lanes: earlier.lanes }) !== sortedLanes(ref)) throw other(earlier);
  }
  for (const alias of lanes ?? []) {
    if (!spanWritten.has(spanKey(alias, label))) spanWritten.set(spanKey(alias, label), { lanes: lanes!, line, column });
  }
  const across = spans?.get(spanKey(lane, label));
  if (across && !lanes) throw other(across);
  return across;
}

/** Keeps where a step is written, once for each place: a list repeats its references */
function keepPlace(ref: NodeRef, id: string, { written, mentions }: Tied): void {
  const { line, column, lane, label, nameColumn, laneEndColumn, rawColumn, endColumn, laneWritten, idNumber, nameless } = ref;
  const place = `${line}:${column}`;
  if (written.has(place)) return;
  const numbered = idNumber === undefined ? {} : { idNumber };
  written.set(place, { id, ...numbered, nameless: nameless ?? false, lane, line, column, laneEndColumn, rawColumn, endColumn });
  if (!nameless) mentions.set(place, { id, line, column, nameColumn, nameEndColumn: nameColumn + label.length, laneWritten, ...numbered });
}

// ---- Last the content ----

/** The arrows at the ends of lines that go on (DD-128): what they lead to, a step or a list, stands on a later line */
function brokenArrows(statements: readonly Statement[]): BrokenArrow[] {
  const broken: BrokenArrow[] = [];
  const look = (arrows: readonly WrittenArrow[], targets: readonly WrittenPlace[]): void =>
    arrows.forEach(({ line, column, endColumn, label }, k) => {
      if (targets[k].line > line) broken.push({ line, start: column - 1, end: endColumn - 1, label, next: targets[k].line });
    });
  for (const statement of statements) {
    if (statement.kind !== "flow") continue;
    const { steps, arrows, list } = statement;
    look(arrows, steps.slice(1));
    if (list?.into) look([list.into], [list]);
    if (list?.out) look([list.out.arrow, ...list.out.arrows], list.out.steps);
  }
  return broken;
}

/** Puts the content and the places together */
function contentFrom(written: Written, { lanes, groups, title, ids }: Settled, tied: Tied): SourceReading {
  const { statements } = written;
  const ofKind = <Kind extends Statement["kind"]>(kind: Kind): Extract<Statement, { kind: Kind }>[] =>
    statements.filter((s): s is Extract<Statement, { kind: Kind }> => s.kind === kind);
  const inOrder = <T extends WrittenPlace>(places: Iterable<T>): T[] => [...places].sort((a, b) => a.line - b.line || a.column - b.column);
  const placeOf = ({ line, column }: WrittenPlace): WrittenPlace => ({ line, column });
  const [header] = ofKind("header");
  const legend = ofKind("legend").map(({ style, heads, text }): LegendEntry => ({ line: style, heads, text }));
  const phases = ofKind("phase");
  const records = [...tied.nodes.values()];

  const nodes = records.map(({ id, lane, lanes, label, type, link, phase, notes, marked }): Node => {
    const idNumber = tied.idOfNode.get(id)?.number;
    return {
      id,
      lane,
      ...(lanes === undefined ? {} : { lanes }),
      label,
      type,
      ...(link === undefined ? {} : { link }),
      ...(phase === undefined ? {} : { phase }),
      ...(notes === undefined ? {} : { notes }),
      ...(marked ? { marked } : {}),
      ...(idNumber === undefined ? {} : { idNumber }),
    };
  });
  const result: ParseResult = {
    lanes: lanes.map(({ alias, name }) => ({ alias, displayName: name })),
    nodes,
    edges: [...tied.edges.values()],
    ...(header?.orientation ? { orientation: header.orientation } : {}),
    ...(header?.mode ? { mode: header.mode } : {}),
    ...(header?.numbered ? { numbered: true } : {}),
    ...(legend.length > 0 ? { legend } : {}),
    // A name written again goes on with that phase (DD-075)
    ...(phases.length > 0 ? { phases: [...new Set(phases.map(({ name }) => name))].map((name) => ({ name })) } : {}),
    ...(groups.length > 0 ? { groups } : {}),
    ...(title ? { title: title.text } : {}),
  };

  const refs = inOrder(tied.written.values());
  const locations: SourceLocations = {
    lanes: lanes.map((lane) => ({ alias: lane.alias, ...placeOf(lane) })),
    nodes: records.map((record) => ({ id: record.id, ...placeOf(record) })),
    edges: tied.edgeLocations,
    mentions: inOrder(tied.mentions.values()),
    phases: phases.map((phase) => ({ name: phase.name, ...placeOf(phase) })),
    groups: ofKind("group").map((group) => ({ name: group.name, ...placeOf(group), lanes: group.lanes })),
    ...(title ? { title: placeOf(title) } : {}),
    ...(ids
      ? {
          ids: { ...placeOf(ids), endColumn: ids.endColumn, ...(ids.highest === undefined ? {} : { highest: ids.highest }) },
          idMentions: refs.flatMap((r) => (r.nameless ? [{ id: r.id, idNumber: r.idNumber!, line: r.line, column: r.column, endColumn: r.endColumn }] : [])),
        }
      : {}),
  };
  return { result, locations, broken: brokenArrows(statements), refs, written };
}
