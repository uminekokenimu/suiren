/**
 * Step one of reading (DD-139): the text in, the statements as written out,
 * as plain data. Three parts: the forms of the statements, the patterns of
 * the notation with the functions that look at one line of text only, and
 * `statementsOf`, which puts them together. Nothing here knows what a lane
 * or an id stands for, and no message has words yet. The check takes the
 * statements; of the functions it asks one, about the text of a comment.
 * Statements come from this reading alone: no exported function of the
 * package takes them.
 */

import type { ArrowHeads, LineStyle, Mode, NodeType, Orientation } from "./types.js";
import { isSafeLink, sourceLines, withoutUnseen } from "./helpers.js";

/** The other notations whose first line gets a hint (DD-083) */
export type OtherNotation = "flowchart" | "sequence" | "state" | "plantuml";

// ============================================================================
// The statements as written: what step one gives and step two takes (DD-139)
// ============================================================================

/**
 * What a source says, statement by statement, before any name is tied to
 * another (DD-139). Plain data: it survives JSON. Lines and columns are
 * counted from 1; an end column is the one after the last character.
 * Internal, like all forms below.
 */
export interface Written {
  /** In the order of the text. A line that is no statement is one of kind "fault", so nothing is left out */
  readonly statements: readonly Statement[];
  /** Where each comment begins, at its "#": they are no statements, and an editor colors them */
  readonly comments: readonly WrittenPlace[];
}

/** A place in the source: what an error names and an edit starts from */
export interface WrittenPlace {
  readonly line: number;
  readonly column: number;
}

/** One statement. `line` is its first line; a flow may take several. `column` is where its first word stands */
export type Statement =
  | WrittenHeader
  | WrittenTitle
  | WrittenIds
  | WrittenLaneLine
  | WrittenGroup
  | WrittenPhase
  | WrittenLegend
  | WrittenNote
  | WrittenMark
  | WrittenLink
  | WrittenStepLine
  | WrittenFlow
  | WrittenFault;

/** The first line, "swimlane" and its words. Only the first statement can be one; a later one is a fault */
interface WrittenHeader {
  readonly kind: "header";
  readonly line: number;
  readonly orientation?: Orientation;
  readonly mode?: Mode;
  readonly numbered?: true;
  /** A word named twice; the words before it are read all the same */
  readonly fault?: Fault;
}

/** `title Text` (DD-081). That there is only one is for step two */
export interface WrittenTitle extends WrittenPlace {
  readonly kind: "title";
  /** As typed: full-width syntax in it stays */
  readonly text: string;
}

/** `ids` or `ids 21` (DD-130) */
export interface WrittenIds extends WrittenPlace {
  readonly kind: "ids";
  readonly endColumn: number;
  /** The statement as written, for its errors */
  readonly text: string;
  /** The number on it */
  readonly highest?: number;
  /** A number that is none; told after what is wrong with the place of the line */
  readonly fault?: Fault;
}

/** `S = Sales`: a lane where it is defined */
export interface WrittenLaneLine extends WrittenPlace {
  readonly kind: "lane";
  readonly alias: string;
  readonly name: string;
}

/** `group A, B = Name` (DD-076). Whether its lanes are defined and stand side by side is for step two */
export interface WrittenGroup extends WrittenPlace {
  readonly kind: "group";
  readonly lanes: readonly WrittenLane[];
  readonly name: string;
}

/** `phase Name` (DD-075) */
export interface WrittenPhase extends WrittenPlace {
  readonly kind: "phase";
  readonly name: string;
  /** Where the name stands: what a renaming replaces */
  readonly nameColumn: number;
}

/** `legend --> = Text` (DD-048) */
interface WrittenLegend {
  readonly kind: "legend";
  readonly line: number;
  readonly style: LineStyle;
  readonly heads: ArrowHeads;
  readonly text: string;
}

/** `note S: Step = Text` (DD-078) */
export interface WrittenNote extends WrittenPlace {
  readonly kind: "note";
  readonly step: WrittenStep;
  readonly text: string;
}

/** `mark S: Step` (DD-080) */
export interface WrittenMark extends WrittenPlace {
  readonly kind: "mark";
  readonly step: WrittenStep;
}

/** `link S: Step = target` (DD-024) */
export interface WrittenLink extends WrittenPlace {
  readonly kind: "link";
  readonly step: WrittenStep;
  readonly target: string;
  readonly targetColumn: number;
  /** A target that is not allowed; told after what is wrong with the step */
  readonly fault?: Fault;
  /** What the line is where the parts of its step do not hold: always a fault. Absent where they surely hold */
  readonly otherwise?: Fault;
}

/** A step alone on its line */
export interface WrittenStepLine {
  readonly kind: "step";
  readonly line: number;
  readonly step: WrittenStep;
  /** As for a link */
  readonly otherwise?: Fault;
}

/** Steps and arrows, and the list they lead into, if they do. A "{" alone is a flow of a list with nothing before it */
export interface WrittenFlow extends WrittenChain {
  readonly kind: "flow";
  readonly line: number;
  readonly list?: WrittenList;
}

/** A line that is no statement, with what is wrong */
interface WrittenFault {
  readonly kind: "fault";
  readonly line: number;
  readonly fault: Fault;
}

/** Steps with the arrows between them: `arrows[k]` leads from `steps[k]` to `steps[k + 1]`, which may stand on a later line (DD-128) */
export interface WrittenChain {
  readonly steps: readonly WrittenStep[];
  readonly arrows: readonly WrittenArrow[];
  /** What is wrong where the chain breaks off, as an arrow that nothing follows; told after what is wrong with the steps */
  readonly fault?: Fault;
}

/** A list from its "{" to its "}" (DD-047): one thing over many lines. Its place is that of the "{" */
interface WrittenList extends WrittenPlace {
  /** The arrow into it, from the last step of the flow; absent for a "{" alone */
  readonly into?: WrittenArrow;
  /** One chain for each line between the braces */
  readonly members: readonly WrittenChain[];
  /** Where the "}" stands; absent where the text ends first */
  readonly end?: WrittenPlace;
  /** The arrow out of it, and what it leads to */
  readonly out?: WrittenChain & { readonly arrow: WrittenArrow };
  /** What is wrong behind the "}" */
  readonly fault?: Fault;
}

/**
 * One place where a step is written, taken apart as far as its own
 * characters say. Whether the parts hold hangs on what stands above:
 * - an id needs an `ids` line above; "S@x", which is no id, is a wrong one
 *   only behind lanes that are defined;
 * - "S：Pack", with the colon in full width, and "S+L: Load" need all their
 *   lanes defined above;
 * - "S: Pack" always holds: a lane that is not defined is an error there,
 *   and no other reading.
 * Where the parts do not hold, the whole text is a name in the lane of the
 * step before. There is never a third reading, so the form holds both, and
 * step two chooses.
 */
export interface WrittenStep extends WrittenPlace {
  /** The reference as written, without the spaces around it: it ends at `column + text.length` */
  readonly text: string;
  /** The lanes named before the colon or the "@"; none for a name alone or an id alone */
  readonly lanes: readonly WrittenLane[];
  /** The number behind the "@" (DD-130), or "wrong" where something else stands there */
  readonly id?: number | "wrong";
  /** The name behind lanes and id. Absent for "@5", which has it from the place that names the id, and for "S:" */
  readonly name?: WrittenName;
  /** The other reading, the whole text as a name; only where the parts may fail to hold */
  readonly whole?: WrittenName;
  /** Nothing between two arrows, or a brace where a step should stand */
  readonly fault?: Fault;
  /** On the first step below an arrow at a line's end, where that line may be a link: the fault if the parts of `step` hold */
  readonly unless?: Condition;
  /** On the first step of a list that no step leads into, where it may name no lane: the fault if the parts of `step`, the line read as one step, do not hold */
  readonly needs?: Condition;
}

/** A fault that hangs on whether the parts of a step hold */
interface Condition {
  readonly step: WrittenStep;
  readonly fault: Fault;
}

/** A lane's alias where it is written: what an editor renames */
export interface WrittenLane {
  readonly alias: string;
  readonly column: number;
}

/** A name without its shape's marks: "<Paid?>" is the text "Paid?" of the shape "decision" */
export interface WrittenName {
  readonly text: string;
  readonly shape: NodeType;
  /** Where the text begins: an edit of the name */
  readonly column: number;
  /** Where the marks of the shape begin: an edit of the name with its shape */
  readonly rawColumn: number;
}

/** One arrow where it is written, with its label */
export interface WrittenArrow extends WrittenPlace {
  readonly endColumn: number;
  readonly label: string | null;
  /** Where the text of the label begins, if it has one: what a fix replaces */
  readonly labelColumn?: number;
  readonly style: LineStyle;
  readonly heads: ArrowHeads;
}

/** Something wrong at a place, not yet in words: these depend on the language and come last, in one place */
export interface Fault extends WrittenPlace {
  /** The key of the message in the tables of words */
  readonly code: TextFault;
  /** What the message is filled with, in its order */
  readonly args: readonly unknown[];
  /** What the text was likely meant to be; its words are the last thing that the message is filled with */
  readonly hint?: Hint;
  /** What a program may read of it */
  readonly details: Readonly<Record<string, unknown>>;
}

/** A hint before it has words: its key in the tables, and what fills it */
interface Hint {
  readonly code: "fence" | "headerPlace" | "headerWords" | "otherHeader" | "lane" | "end" | "comment" | "arrow" | "ids";
  readonly args: readonly unknown[];
}

/** The faults that the text alone shows, whatever is defined in it */
type TextFault =
  | "listBraceEnd" | "listBraceStart" | "missingNode" | "arrowFirst" | "arrowLast" | "arrowLastInList" | "invalidReference"
  | "arrowAfterList" | "headerTwice" | "nestedList" | "onlyStepsInList" | "listLane" | "legendArrow" | "legendText" | "titleText"
  | "phaseName" | "groupAliases" | "groupName" | "noteEquals" | "noteText" | "noteAlone" | "markAlone" | "linkTarget"
  | "idsNumber" | "closeWithoutList" | "laneAlias" | "invalidSyntax";

/** What the first line names twice */
export type HeaderWord = "orientation" | "numbered" | "mode";
/** Which way out an unknown word on the first line gets */
export type HeaderWay = "rows" | "columns" | null;
/** What stands after a line that ends with an arrow where the next step should (DD-128) */
export type AfterArrow = { readonly kind: "blank" } | { readonly kind: "end" } | { readonly kind: "other"; readonly text: string };

// ============================================================================
// The patterns of the notation, and the functions that look at one line only
// ============================================================================

// Regex patterns for parsing
export const ALIAS = "[A-Za-z_][A-Za-z0-9_]*";
const LANE_PATTERN = new RegExp(`^(${ALIAS})\\s*[=＝]\\s*(.+)$`);
/** A node reference: "ALIAS: Name" */
const NODE_PATTERN = new RegExp(`^(${ALIAS})\\s*:\\s*(.+)$`);
/** A step across lanes: "S+L+C: Name" ("+" or "＋", the colon in either width); read so only when every part is a defined alias */
const SPAN_PATTERN = new RegExp(`^(${ALIAS}(?:\\s*[+＋]\\s*${ALIAS})+)\\s*[:：]\\s*(.+)$`);
/**
 * An `ids` line (DD-130): "ids", or "ids 21" with the highest id given so
 * far. The word before "=" or ":" is a lane's alias like any other
 */
const IDS_PATTERN = /^ids(?:\s+([^\s=＝:：]+))?$/;
/** The number of an id (DD-130) */
const ID_NUMBER = "[1-9][0-9]{0,5}";
/** What stands before the "@" of an id: nothing, or the lanes; and what stands behind it */
const ID_PATTERN = new RegExp(`^(?:(${ALIAS}(?:\\s*[+＋]\\s*${ALIAS})*)(\\s*))?[@＠](.*)$`);
/** Behind the "@": the number, and a name if a colon follows */
export const ID_REST_PATTERN = new RegExp(`^(${ID_NUMBER})(?:\\s*[:：]\\s*(.+))?$`);
/** The start of a line that has an id in a text without an `ids` line: "@5", "SM@5:" */
export const ID_LIKE_PATTERN = new RegExp(`^(?:[@＠]${ID_NUMBER}(?![0-9])|${ALIAS}(?:\\s*[+＋]\\s*${ALIAS})*[@＠]${ID_NUMBER}\\s*[:：])`);
/** The same with the colon typed in full width, read so after a defined lane's alias (DD-065) */
const WIDE_NODE_PATTERN = new RegExp(`^(${ALIAS})\\s*：\\s*(.+)$`);
/**
 * An arrow (DD-048): "-->" solid, "..>" dotted, "==>" thick, "---" a line
 * without a head; a label goes inside ("--Label-->", "..Label..>",
 * "==Label==>", "--Label---"), and "<" in front puts a head at both ends.
 * The plain forms are tried first so that "A: X --> B: Y --> C: Z" splits
 * at each arrow.
 */
const ARROW_PATTERN = /(<)?(?:(-->)|(---)|(\.\.>)|(==>)|--(?![->])(.+?)(-->|---)|\.\.(?![.>])(.+?)\.\.>|==(?![=>])(.+?)==>)/g;
/** A legend line: "legend ARROW = Text" */
const LEGEND_PATTERN = /^legend\s+(\S+)\s*[=＝]\s*(.+)$/;
/** A legend line up to its "=", with whatever follows: the text is missing where nothing of that shows */
const LEGEND_START = /^legend\s+(\S+)\s*[=＝](.*)$/;
/**
 * A phase line: "phase Name" (DD-075). The word alone, or before "=" or
 * ":", is a lane's alias like any other
 */
const PHASE_PATTERN = /^phase(?:\s+(.*))?$/;
/**
 * A title line: "title Text" (DD-081). As with "phase", the word alone, or
 * before "=" or ":", is a lane's alias like any other
 */
const TITLE_PATTERN = /^title(?:\s+(.*))?$/;
/**
 * A group line: "group ALIAS, ALIAS = Name" (DD-076). The commas and the
 * equals sign may be typed in full width (DD-065). The word before "=" or
 * ":" is a lane's alias like any other. A line without a name matches too,
 * so that it is told that the name is missing
 */
const GROUP_PATTERN = new RegExp(`^group\\s+((?:${ALIAS})(?:\\s*[,，、]\\s*(?:${ALIAS}))*)\\s*[=＝]\\s*(.*)$`);
/**
 * A note or mark line (DD-078, DD-080): "note ALIAS: Name = Text",
 * "mark ALIAS: Name". The word before "=" or ":" (or alone) is a lane's
 * alias like any other
 */
const STEP_KEYWORD_PATTERN = /^(note|mark)\s+(?![\s=＝:：])/;
/** The start of a link line: "link ALIAS: Name = target" */
const LINK_PATTERN = /^link\s+/;
/**
 * Characters read as a space (DD-059): control characters that come along
 * with pasted text (a vertical tab is the line break inside a paragraph of
 * a slide) and the line and paragraph separators, which would otherwise end
 * every pattern's match. One character for one, so columns stay right.
 */
const SPACE_LIKE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029]/g;
/** An inline comment: "#" after whitespace, followed by whitespace or the line end */
const INLINE_COMMENT_PATTERN = /\s[#＃](\s|$)/;
/**
 * Syntax typed with a Japanese input method left on (DD-065): the keys of
 * "-->" give "ーー＞" (or "－－＞" in full-width letters), those of "==>"
 * give "＝＝＞", those of "..>" give "。。＞". Such an arrow is read as the
 * half-width one, one character for one, so columns stay right. A long
 * vowel mark right after kana belongs to the word before it (サーバー) and
 * starts no arrow. Other dashes ("――", the Japanese dash) are text.
 */
const WIDE_DASHES = "ー－";
const DASH = `[-${WIDE_DASHES}]`;
/**
 * A labeled arrow, its opening after a space: "ーーはいーー＞",
 * "＝＝Label＝＝＞", "。。Label。。＞" (groups: opening, label, closing).
 * The label may end in kana. An opening in full width takes a closing in
 * full width: "手順 ーー 補足 --> Next" is a name with a dash and an arrow.
 */
const WIDE_LABELED_PATTERNS: readonly RegExp[] = [
  /(?<![^\s])([<＜]?ーー)(?![-ー－>＞])(.+?)(ーー[>＞]|ーーー(?![-ー－>＞]))/g,
  /(?<![^\s])([<＜]?－－)(?![-ー－>＞])(.+?)(－－[>＞]|－－－(?![-ー－>＞]))/g,
  /(?<![^\s])([<＜]?--)(?![-ー－>＞])(.+?)((?:ーー|－－)[>＞])/g,
  /(?<![^\s])([<＜]?[=＝]{2})(?![=＝>＞])(.+?)([=＝]{2}[>＞])/g,
  /(?<![^\s])([<＜]?[.．。]{2})(?![.．。>＞])(.+?)([.．。]{2}[>＞])/g,
];
/**
 * The closing of each of them, wherever it stands (a lookahead finds
 * closings that overlap): no labeled arrow reaches beyond the last one
 */
const WIDE_CLOSINGS: readonly RegExp[] = [
  /(?=(ーー[>＞]|ーーー(?![-ー－>＞])))/g,
  /(?=(－－[>＞]|－－－(?![-ー－>＞])))/g,
  /(?=((?:ーー|－－)[>＞]))/g,
  /(?=([=＝]{2}[>＞]))/g,
  /(?=([.．。]{2}[>＞]))/g,
];
/** An arrow with a head: "ーー＞", "＜ーー＞", "＝＝＞", "。。＞" */
const WIDE_HEAD_PATTERN = /[<＜]?(?:--|(?<![\u3041-\u30ff])ーー|－－|[=＝]{2}|[.．。]{2})[>＞]/g;
/** A line without a head, between spaces: "ーーー" */
const WIDE_LINE_PATTERN = new RegExp(`(?<=\\s)${DASH}{3}(?=\\s)`, "g");
const HALF_WIDTH: Readonly<Record<string, string>> = { "＝": "=", "．": ".", "。": ".", "＞": ">", "＜": "<" };

/**
 * Reads arrows and list braces typed in full width as their half-width
 * forms (DD-065). Every replacement is one character for one.
 *
 * @param content - A source line without its comment
 * @returns The line with half-width arrows and braces
 */
function halfWidthSyntax(content: string): string {
  // Nothing typed in full width: the usual case
  if (!/[^\u0000-\u007f]/.test(content)) return content;
  const narrow = (token: string): string =>
    /^[\u0000-\u007f]*$/.test(token) ? token : Array.from(token, (c) => (WIDE_DASHES.includes(c) ? "-" : HALF_WIDTH[c] ?? c)).join("");
  let line = content;
  // Labeled arrows first: their label may end in kana ("ーーはいーー＞")
  WIDE_LABELED_PATTERNS.forEach((pattern, k) => {
    // Only up to the last closing (and the character after it, which a
    // closing looks at): from an opening behind it the pattern would read
    // to the end of the line and find nothing, for every such opening
    // (DD-073)
    let end = -1;
    for (const closing of line.matchAll(WIDE_CLOSINGS[k])) end = closing.index + closing[1].length;
    if (end < 0) return;
    line =
      line.slice(0, end + 1).replace(pattern, (_, opening: string, label: string, closing: string) => `${narrow(opening)}${label}${narrow(closing)}`) +
      line.slice(end + 1);
  });
  line = line.replace(WIDE_HEAD_PATTERN, narrow).replace(WIDE_LINE_PATTERN, narrow);
  // A list's braces: "｛" ends its line, "｝" starts its line
  return line.replace(/｛(?=\s*$)/, "{").replace(/^(\s*)｝/, "$1}");
}

/**
 * Node name forms and the shapes they produce. Order matters: the more
 * specific form comes first ("((Name))" before "(Name)").
 */
const SHAPE_PATTERNS: readonly { readonly pattern: RegExp; readonly type: NodeType }[] = [
  { pattern: /^<(.+)>$/, type: "decision" },
  { pattern: /^\(\((.+)\)\)$/, type: "end" },
  { pattern: /^\((.+)\)$/, type: "start" },
  { pattern: /^\[=(.+)=\]$/, type: "parallel" },
  { pattern: /^\[\[(.+)\]\]$/, type: "subprocess" },
  { pattern: /^\[\((.+)\)\]$/, type: "datastore" },
  { pattern: /^\[\/(.+)\/\]$/, type: "document" },
  { pattern: /^\[@(.+)@\]$/, type: "timer" },
  { pattern: /^\[>(.+)>\]$/, type: "message" },
];

/** One arrow as written: its label, line style, and heads (DD-048). */
interface Arrow {
  readonly label: string | null;
  readonly line: LineStyle;
  readonly heads: ArrowHeads;
}

/**
 * Reads an arrow matched by ARROW_PATTERN.
 *
 * @param m - The match
 * @returns Label, line style, and heads
 */
function readArrow(m: RegExpMatchArray): Arrow {
  const [, both, , plain, dotted, thick, label, labelEnd, dottedLabel, thickLabel] = m;
  const line: LineStyle = dotted !== undefined || dottedLabel !== undefined ? "dotted" : thick !== undefined || thickLabel !== undefined ? "thick" : "solid";
  const headless = plain !== undefined || labelEnd === "---";
  const text = (label ?? dottedLabel ?? thickLabel)?.trim() || null;
  return { label: text, line, heads: headless ? "none" : both ? "both" : "end" };
}

/** Whether a reader sees anything of a text: a name of which nothing shows is missing */
function shows(text: string): boolean {
  return withoutUnseen(text).trim() !== "";
}

/** The arrow that a legend line names: its token is one whole arrow without a label, or it is none */
function arrowOfLegend(token: string): Arrow | null {
  const match = arrowMatches(token).at(0);
  const arrow = match && match[0] === token ? readArrow(match) : null;
  return arrow && arrow.label === null ? arrow : null;
}

/**
 * The arrow and the meaning of a legend line; null where the line is none. An
 * arrow and "=" with nothing that shows after them are a legend line whose
 * meaning is missing (the meaning is "" then), and no lane named `=> =` as
 * `legend ==> =` would otherwise read
 */
function legendParts(text: string): { readonly token: string; readonly meaning: string } | null {
  const start = LEGEND_START.exec(text);
  if (start && !shows(start[2]) && arrowOfLegend(start[1]) !== null) return { token: start[1], meaning: "" };
  const match = LEGEND_PATTERN.exec(text);
  return match && shows(match[2]) ? { token: match[1], meaning: match[2] } : null;
}

/** Whether a line is a group line with its name */
function isGroup(text: string): boolean {
  return shows(GROUP_PATTERN.exec(text)?.[2] ?? "");
}

/**
 * Removes an inline comment from a line, keeping column positions intact.
 *
 * @param line - Raw source line
 * @returns The line without its comment
 */
function stripComment(line: string): string {
  if (/^\s*[#＃]/.test(line)) return "";
  const match = INLINE_COMMENT_PATTERN.exec(line);
  return match ? line.slice(0, match.index) : line;
}

/**
 * The arrows written in one source line, as the parser reads them (also
 * those typed in full width, DD-065): where each starts and ends, and its
 * label. For a line by itself, whatever it is part of; the arrows of a
 * source are in its statements.
 *
 * @param line - One raw source line
 * @returns 0-indexed start and end (exclusive) of every arrow, in order
 */
export function arrowsIn(line: string): { start: number; end: number; label: string | null }[] {
  const content = halfWidthSyntax(stripComment(line.replace(SPACE_LIKE, " ")));
  return arrowMatches(content).map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, label: readArrow(m).label }));
}

/**
 * The first arrow in a comment that stands after content on its line
 * (DD-084), for the check: a statement says only where its comment begins,
 * not what is in it. A line without a head counts only between two texts:
 * "# --- the end ---" is a rule drawn with dashes.
 *
 * @param line - One raw source line
 * @param hash - 0-indexed place of the "#" that begins its comment
 * @returns 0-indexed place of the arrow, or null; also for a line that is a comment from its start
 */
export function arrowBehind(line: string, hash: number): number | null {
  const text = line.replace(SPACE_LIKE, " ");
  if (text.slice(0, hash).trim() === "") return null;
  const comment = halfWidthSyntax(` ${text.slice(hash + 1)}`);
  const isText = (part: string): boolean => /[\p{L}\p{N}]/u.test(part);
  const found = arrowMatches(comment).find((m) => readArrow(m).heads !== "none" || (isText(comment.slice(0, m.index)) && isText(comment.slice(m.index! + m[0].length))));
  return found ? hash + found.index! : null;
}

/**
 * The comment of one line with its arrow, if it has one: {@link arrowBehind}
 * where no statements are at hand.
 *
 * @param line - One raw source line
 * @returns 0-indexed places of the "#" and of the arrow, or null
 */
export function arrowInComment(line: string): { readonly hash: number; readonly arrow: number } | null {
  const hash = commentAt(line.replace(SPACE_LIKE, " "));
  const arrow = hash < 0 ? null : arrowBehind(line, hash);
  return arrow === null ? null : { hash, arrow };
}

/**
 * The arrows of a text, as ARROW_PATTERN matches them, in time that grows
 * with the length of the text and not with its square (DD-073). From every
 * "--", "..", or "==" that no arrow end of its kind follows, the pattern
 * alone reads on to the end of the line and finds nothing; a line full of
 * them took a second per 64 kB. Such beginnings behind the last end of
 * their kind cannot start an arrow, and are blanked for the search. What
 * is found is read from the text itself, since a blank may lie inside the
 * label of an arrow of another kind.
 *
 * @param text - A line or a part of one
 * @returns The matches, in order, with the places and labels that `text.matchAll(ARROW_PATTERN)` gives
 */
function arrowMatches(text: string): RegExpMatchArray[] {
  let search = text;
  const blank = (begin: string, from: number): void => {
    if (search.indexOf(begin, from) >= 0) search = search.slice(0, from) + search.slice(from).replaceAll(begin, "\u0000\u0000");
  };
  blank("--", Math.max(text.lastIndexOf("-->"), text.lastIndexOf("---")) + 3);
  blank("..", text.lastIndexOf("..>") + 3);
  blank("==", text.lastIndexOf("==>") + 3);
  const matches = [...search.matchAll(ARROW_PATTERN)];
  if (search !== text) {
    for (const m of matches) {
      // A label follows "<" (if any) and the two characters of the beginning
      const labelStart = (m.index ?? 0) + (m[1] ? 1 : 0) + 2;
      for (const k of [6, 8, 9]) if (m[k] !== undefined) m[k] = text.slice(labelStart, labelStart + m[k].length);
    }
  }
  return matches;
}

/**
 * Reads a link line, "link ALIAS: Name = target": the target is the last
 * word of the line, so names may contain "=". The "=" that counts is the
 * first one with nothing but the target after it; found from the end of
 * the line, in one pass (a pattern tried every "=" and every space, DD-073).
 *
 * @param line - A trimmed line
 * @returns The reference and the target, or null when the line is no link line
 */
export function linkParts(line: string): { ref: string; target: string } | null {
  const head = LINK_PATTERN.exec(line);
  if (!head) return null;
  const from = head[0].length;
  // The last word, and what stands before the space in front of it
  let wordStart = line.length;
  while (wordStart > from && !/\s/.test(line[wordStart - 1])) wordStart--;
  let before = wordStart - 1;
  while (before >= from && /\s/.test(line[before])) before--;
  const equals = (i: number): boolean => line[i] === "=" || line[i] === "＝";
  const parts = (at: number): { ref: string; target: string } | null => {
    const ref = line.slice(from, at).trimEnd();
    const target = line.slice(at + 1).trimStart();
    return ref !== "" && shows(target) ? { ref, target } : null;
  };
  // "… = target": the "=" stands alone or ends the word before
  if (wordStart < line.length && before >= from && equals(before)) {
    const found = parts(before);
    if (found) return found;
  }
  // "…=target": inside the last word, the first "=" with a reference before it
  for (let i = wordStart; i < line.length - 1; i++) {
    if (!equals(i)) continue;
    const found = parts(i);
    if (found) return found;
  }
  return null;
}

/**
 * Reads what looks like a lane with an alias that is none ("受付 = Reception"):
 * the text before the first "=", when no colon stands in it, and the text
 * after it. In one pass (DD-073).
 *
 * @param line - A trimmed line that is no valid syntax
 * @returns The alias as written and the lane's name, or null
 */
export function laneLike(line: string): { alias: string; name: string } | null {
  const at = line.search(/[=＝]/);
  if (at <= 0) return null;
  const alias = line.slice(0, at).trimEnd();
  const name = line.slice(at + 1).trimStart();
  return /[:：]/.test(alias) || name === "" ? null : { alias, name };
}

/** The words that the first line takes after "swimlane" */
const HEADER_WORDS = ["horizontal", "vertical", "document", "screen", "overview", "numbered"];
/** The first line: "swimlane" and any of its words */
const HEADER = new RegExp(`^swimlane((?:\\s+(?:${HEADER_WORDS.join("|")}))*)$`, "i");
/** The first lines of other notations (DD-083), and what each is */
const OTHER_HEADERS: readonly { readonly pattern: RegExp; readonly what: OtherNotation }[] = [
  { pattern: /^(?:flowchart|graph)(?:\s+(?:TD|TB|BT|LR|RL))?$/i, what: "flowchart" },
  { pattern: /^sequenceDiagram$/i, what: "sequence" },
  { pattern: /^stateDiagram(?:-v2)?$/i, what: "state" },
  { pattern: /^@(?:start|end)uml\b/i, what: "plantuml" },
];

/**
 * Reads the part of a note line after the word (DD-078): the reference
 * and the text. The text begins at the first equals sign that stands
 * between whitespace, so a name may hold "=" inside a word; without one,
 * at the first equals sign, so Japanese typed without spaces works
 * ("受付＝3営業日以内"). In one pass (DD-073).
 *
 * @param rest - What follows "note" and its spaces
 * @returns The reference, the text, and where the equals sign stands in `rest`; null without an equals sign
 */
export function noteParts(rest: string): { ref: string; text: string; at: number } | null {
  const equals = (c: string | undefined): boolean => c === "=" || c === "＝";
  let first = -1;
  let at = -1;
  for (let i = 0; i < rest.length; i++) {
    if (!equals(rest[i])) continue;
    if (first < 0) first = i;
    if (i > 0 && /\s/.test(rest[i - 1]) && /\s/.test(rest[i + 1] ?? "")) {
      at = i;
      break;
    }
  }
  if (at < 0) at = first;
  if (at < 0) return null;
  return { ref: rest.slice(0, at).trimEnd(), text: rest.slice(at + 1).trim(), at };
}

/**
 * Determines the shape of a node from its written form and strips the
 * shape markers from the name.
 *
 * @param label - Raw node label from DSL
 * @returns The type, the cleaned label, and where it starts in `label` (0-indexed)
 */
function parseNodeLabel(label: string): { type: NodeType; label: string; start: number } {
  const trimmed = label.trim();
  const leading = label.length - label.trimStart().length;
  for (const { pattern, type } of SHAPE_PATTERNS) {
    const match = trimmed.match(pattern);
    if (match && shows(match[1])) {
      // Every shape opens and closes with markers of the same length
      const opening = (trimmed.length - match[1].length) / 2;
      return { type, label: match[1].trim(), start: leading + opening + match[1].length - match[1].trimStart().length };
    }
  }
  return { type: "normal", label: trimmed, start: leading };
}

// ============================================================================
// Step one: the text in, the statements out (DD-139)
// ============================================================================

/** One line of the source as the statements read it */
interface TextLine {
  /** 1-indexed */
  readonly number: number;
  /** As written, but for characters read as a space (DD-059) */
  readonly raw: string;
  /** Without its comment, its syntax in half width; columns are those of `raw` */
  readonly content: string;
  /** The content without the spaces around it; empty for a line with only a comment */
  readonly text: string;
}

function fault(code: TextFault, line: number, column: number, args: readonly unknown[] = [], details: Readonly<Record<string, unknown>> = {}): Fault {
  return { code, line, column, args, details };
}

/** Whether what follows a word makes the word a lane's alias: "title = Titles", "phase: Name" */
function isAliasUse(rest: string | undefined): boolean {
  return /^[=＝:：]/.test(rest ?? "");
}

/** 1-indexed column of the first character of a line's content */
function firstColumn(line: TextLine): number {
  return line.content.length - line.content.trimStart().length + 1;
}

/** Reads a name with its shape's marks, which begin at a column */
function nameAt(raw: string, column: number): WrittenName {
  const { type, label, start } = parseNodeLabel(raw);
  return { text: label, shape: type, column: column + start, rawColumn: column };
}

/** The aliases in "A + B" or "A, B", which begins at a column */
function lanesAt(text: string, column: number): WrittenLane[] {
  return Array.from(text.matchAll(ALIASES), (m) => ({ alias: m[0], column: column + m.index }));
}
const ALIASES = new RegExp(ALIAS, "g");

/** Lanes and a colon, and what stands behind it: with nothing that shows there, "S:", the name is missing */
const BARE_LANES_PATTERN = new RegExp(`^(${ALIAS}(?:\\s*[+＋]\\s*${ALIAS})*)\\s*[:：](.*)$`);

/**
 * Takes one reference apart as far as its own characters say.
 *
 * @param text - The reference, with any spaces around it
 * @param offset - 0-indexed position of `text` in its line
 * @param line - 1-indexed line
 * @param missing - What is wrong where nothing is written
 */
function stepAt(text: string, offset: number, line: number, missing: TextFault = "missingNode"): WrittenStep {
  const trimmed = text.trim();
  const column = offset + (text.length - text.trimStart().length) + 1;
  const place = { line, column, text: trimmed };
  if (trimmed === "" || trimmed === "{" || trimmed === "}") {
    const code = trimmed === "" ? missing : trimmed === "{" ? "listBraceEnd" : "listBraceStart";
    return { ...place, lanes: [], fault: fault(code, line, column, [], { text: trimmed }) };
  }
  /** A name that ends the reference */
  const last = (raw: string): WrittenName => nameAt(raw, column + trimmed.length - raw.length);
  const one = NODE_PATTERN.exec(trimmed);
  if (one && shows(one[2])) return { ...place, lanes: [{ alias: one[1], column }], name: last(one[2]) };
  const id = idAt(trimmed);
  if (id) {
    const lanes = id.before === undefined ? [] : lanesAt(id.before, column);
    return { ...place, lanes, id: id.number, ...(id.name === undefined ? {} : { name: last(id.name) }), whole: last(trimmed) };
  }
  const several = SPAN_PATTERN.exec(trimmed) ?? WIDE_NODE_PATTERN.exec(trimmed);
  if (several && shows(several[2])) return { ...place, lanes: lanesAt(several[1], column), name: last(several[2]), whole: last(trimmed) };
  const bare = BARE_LANES_PATTERN.exec(trimmed);
  if (bare && !shows(bare[2])) return { ...place, lanes: lanesAt(bare[1], column), whole: last(trimmed) };
  return { ...place, lanes: [], name: last(trimmed) };
}

/**
 * Takes a reference with an id apart (DD-130), or null for one without.
 * What stands behind the "@" and is no number is a mistyped id, so that it
 * becomes no new step, but for "A@{", which begins a shape of Mermaid, and
 * for what follows a space and does not look like an id.
 */
function idAt(text: string): { readonly before?: string; readonly number: number | "wrong"; readonly name?: string } | null {
  const match = ID_PATTERN.exec(text);
  if (!match) return null;
  const [, before, space, rest] = match;
  const id = ID_REST_PATTERN.exec(rest);
  if (id && !space && (id[2] === undefined || shows(id[2]))) return { before, number: Number(id[1]), name: id[2] };
  if (before !== undefined && /^\s*\{/.test(rest)) return null;
  if (space && !/^\s*[0-9]+\s*(?:[:：]|$)/.test(rest)) return null;
  return { before, number: "wrong" };
}

/** Whether a reference names its lanes and a name, or an id: the parts hold, or may */
function isAddressed(step: WrittenStep): boolean {
  return step.id !== undefined || (step.lanes.length > 0 && step.name !== undefined);
}

/** An arrow as `arrowMatches` finds it in a part of a line that begins at `offset` */
function arrowAt(match: RegExpMatchArray, offset: number, line: number): WrittenArrow {
  const { label, line: style, heads } = readArrow(match);
  const column = offset + match.index! + 1;
  const endColumn = column + match[0].length;
  if (label === null) return { line, column, endColumn, label, style, heads };
  // The label follows "<" (if any) and the two characters of the beginning
  const opening = (match[1] ? 1 : 0) + 2;
  const inner = match[0].slice(opening);
  return { line, column, endColumn, label, labelColumn: column + opening + inner.length - inner.trimStart().length, style, heads };
}

/** The steps and arrows of one part of a line */
interface LineChain {
  readonly steps: WrittenStep[];
  readonly arrows: WrittenArrow[];
  /** Whether the last arrow has nothing behind it, and so no step here */
  readonly ending: boolean;
}

/**
 * Splits a part of a line at its arrows.
 *
 * @param text - The part
 * @param offset - 0-indexed position of `text` in its line
 * @param line - 1-indexed line
 * @param missingFirst - What is wrong where the part begins with an arrow
 */
function chainAt(text: string, offset: number, line: number, missingFirst?: TextFault): LineChain {
  const steps: WrittenStep[] = [];
  const arrows: WrittenArrow[] = [];
  let start = 0;
  const step = (end?: number): void => {
    const written = text.slice(start, end);
    // Where nothing shows, nothing is written; blanks of the same length keep the columns
    steps.push(stepAt(shows(written) ? written : " ".repeat(written.length), offset + start, line, steps.length === 0 ? missingFirst : undefined));
  };
  for (const match of arrowMatches(text)) {
    step(match.index);
    arrows.push(arrowAt(match, offset, line));
    start = match.index! + match[0].length;
  }
  const ending = arrows.length > 0 && !shows(text.slice(start));
  if (!ending) step();
  return { steps, arrows, ending };
}

/**
 * The step of a line that is a link, or may be one: `sure` where its text
 * alone says so, else it hangs on the lanes and the `ids` line above. A
 * colon in full width behind one alias makes no link.
 */
function linkStep(text: string): { readonly ref: string; readonly target: string; readonly sure: boolean } | null {
  const link = linkParts(text);
  if (!link) return null;
  if (NODE_PATTERN.test(link.ref)) return { ...link, sure: true };
  const step = stepAt(link.ref, 0, 1);
  const isOneAlias = step.lanes.length === 1 && !("id" in step);
  return isAddressed(step) && !isOneAlias ? { ...link, sure: false } : null;
}

/**
 * The parts of a line that is a link of lanes and no step, "link B: = docs.md":
 * a statement of its own, and refused for its reference as a note or a mark is.
 * It is no link below an arrow, where the same line is a step, nor with an
 * arrow in it.
 */
function unnamedLinkStep(line: TextLine): ReturnType<typeof linkStep> {
  if (arrowMatches(line.content).length > 0) return null;
  const link = linkParts(line.text);
  const bare = link && BARE_LANES_PATTERN.exec(link.ref);
  return bare && !shows(bare[2]) ? { ...link, sure: true } : null;
}

/**
 * Whether a line after an arrow at a line's end is a statement of its own
 * kind and no step (DD-128): what the line would be if it stood alone, or
 * a mark of Markdown or of another notation's comments. A step with such a
 * name is written with its lane.
 */
function isOtherKind(text: string): boolean {
  const word = (pattern: RegExp): boolean => {
    const match = pattern.exec(text);
    return match !== null && !isAliasUse(match[1]);
  };
  return (
    HEADER.test(text) ||
    legendParts(text) !== null ||
    word(TITLE_PATTERN) ||
    word(PHASE_PATTERN) ||
    isGroup(text) ||
    STEP_KEYWORD_PATTERN.test(text) ||
    /^(?:note|mark)$/.test(text) ||
    // "Plan ==> W: Pack" is a step and a thick arrow here, where a step is awaited
    (LANE_PATTERN.test(text) && arrowMatches(text)[0]?.index !== text.indexOf("=")) ||
    // A lane whose alias is in other letters ("受付 = Reception"), which is an error by itself too; a bar "[= Name =]" is a step
    (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(laneLike(text)?.alias ?? "") && arrowMatches(text).length === 0) ||
    text.startsWith("}") ||
    /^(?:`{3,}|~{3,}|%%|\/\/)/.test(text)
  );
}

/** Where a chain goes on after an arrow at a line's end, or what is wrong at the arrow */
type GoingOn = { readonly fault: Fault } | { readonly fault?: undefined; readonly next: number; readonly unless?: Condition };

/**
 * The line that a line ending with an arrow goes on with (DD-128): the
 * next one, past lines that are only a comment. A fault at the arrow where
 * that line is blank, missing, or of another kind ("{" too, where no list
 * may follow).
 *
 * @param index - 0-indexed line of the arrow, as `next` in what is given back
 */
function goOn(lines: readonly TextLine[], index: number, arrow: WrittenArrow, lists: boolean): GoingOn {
  const drawn = lines[index].raw.slice(arrow.column - 1, arrow.endColumn - 1);
  const broken = (then: AfterArrow): Fault => fault("arrowLast", arrow.line, arrow.column, [drawn, then], { arrow: drawn });
  const isBlank = (line: TextLine): boolean => line.raw.trim() === "";
  let next = index + 1;
  while (next < lines.length && lines[next].text === "" && !isBlank(lines[next])) next++;
  if (next >= lines.length || isBlank(lines[next])) {
    while (next < lines.length && isBlank(lines[next])) next++;
    return { fault: broken({ kind: next >= lines.length ? "end" : "blank" }) };
  }
  const { text, content, number } = lines[next];
  const other = broken({ kind: "other", text });
  if (isOtherKind(text) || (!lists && text === "{")) return { fault: other };
  const link = linkStep(text);
  if (!link) return { next };
  return link.sure ? { fault: other } : { next, unless: { step: stepAt(link.ref, content.indexOf(link.ref), number), fault: other } };
}

/** A chain over all its lines, the last of them (0-indexed), and the "{" that it ends with, if it does */
interface FlowChain {
  readonly chain: WrittenChain;
  readonly last: number;
  readonly brace?: WrittenPlace;
}

/**
 * Reads steps and arrows from a place in a line to their end, over every
 * line that ends with an arrow (DD-128).
 *
 * @param lines - All lines
 * @param first - 0-indexed line to begin on
 * @param offset - 0-indexed position in that line
 * @param lists - Whether the chain may end with an arrow and the "{" of a list
 * @param missingFirst - What is wrong where the text begins with an arrow
 * @param condition - What hangs on the first step, where the chain begins below an arrow
 */
function flowAt(lines: readonly TextLine[], first: number, offset: number, lists: boolean, missingFirst?: TextFault, condition?: Condition): FlowChain {
  const steps: WrittenStep[] = [];
  const arrows: WrittenArrow[] = [];
  let unless = condition;
  for (let index = first, from = offset; ; from = 0) {
    const { content, number } = lines[index];
    const text = content.slice(from);
    const found = lists ? arrowMatches(text).at(-1) : undefined;
    const isList = lists && (found !== undefined || arrows.length > 0) && text.slice(found ? found.index! + found[0].length : 0).trim() === "{";
    const brace = { line: number, column: content.lastIndexOf("{") + 1 };
    if (isList && !found) return { chain: { steps, arrows }, last: index, brace };

    const part = chainAt(isList ? text.slice(0, found!.index) : text, from, number, steps.length === 0 ? missingFirst : undefined);
    if (unless) part.steps[0] = { ...part.steps[0], unless };
    // One by one: a line may hold more steps than a call takes as arguments
    for (const step of part.steps) steps.push(step);
    for (const arrow of part.arrows) arrows.push(arrow);
    if (isList) {
      // "--> --> {": no step between the last arrow and the one into the list
      if (part.ending) steps.push(stepAt("", from + found!.index!, number));
      arrows.push(arrowAt(found!, from, number));
      return { chain: { steps, arrows }, last: index, brace };
    }
    if (!part.ending) return { chain: { steps, arrows }, last: index };
    const on = goOn(lines, index, arrows[arrows.length - 1], lists);
    if (on.fault) return { chain: { steps, arrows, fault: on.fault }, last: index };
    unless = on.unless;
    index = on.next;
  }
}

/** One line of a list between its braces. `placed` says whether a step before it has a lane to take over */
function memberAt(line: TextLine, placed: boolean): WrittenChain {
  const { content, text, number } = line;
  if (text.endsWith("{")) return { steps: [], arrows: [], fault: fault("nestedList", number, firstColumn(line)) };
  if (LANE_PATTERN.test(text) || linkParts(text) !== null) return { steps: [], arrows: [], fault: fault("onlyStepsInList", number, firstColumn(line)) };
  const { steps, arrows, ending } = chainAt(content, 0, number);
  if (!placed && !NODE_PATTERN.test(text)) {
    steps[0] = { ...steps[0], needs: { step: stepAt(content, 0, number), fault: fault("listLane", number, firstColumn(line)) } };
  }
  if (!ending) return { steps, arrows };
  // Every line of a list is a member: going on would join two of them without a word (DD-128)
  const { column, endColumn } = arrows[arrows.length - 1];
  const drawn = line.raw.slice(column - 1, endColumn - 1);
  return { steps, arrows, fault: fault("arrowLastInList", number, column, [drawn], { arrow: drawn }) };
}

/** What stands behind the "}" of a list, with the 0-indexed last line of it */
function listOut(lines: readonly TextLine[], index: number): { readonly last: number } & Pick<WrittenList, "out" | "fault"> {
  const { content, number } = lines[index];
  const from = content.indexOf("}") + 1;
  const rest = content.slice(from);
  if (rest.trim() === "") return { last: index };
  const found = arrowMatches(rest).at(0);
  if (!found || rest.slice(0, found.index).trim() !== "") return { last: index, fault: fault("arrowAfterList", number, from + 1) };
  const arrow = arrowAt(found, from, number);
  // "} -->": the steps after the list begin on the next line
  const isEnding = content.slice(arrow.endColumn - 1).trim() === "";
  const on: GoingOn = isEnding ? goOn(lines, index, arrow, false) : { next: index };
  if (on.fault) return { last: index, fault: on.fault };
  const { chain, last } = flowAt(lines, on.next, isEnding ? 0 : arrow.endColumn - 1, false, undefined, on.unless);
  return { last, out: { arrow, ...chain } };
}

/** Reads a list from its "{" on: every line is a member until one begins with "}" */
function listAt(lines: readonly TextLine[], brace: WrittenPlace, into?: WrittenArrow): { readonly list: WrittenList; readonly last: number } {
  const members: WrittenChain[] = [];
  const open = { ...brace, ...(into ? { into } : {}), members };
  for (let index = brace.line; index < lines.length; index++) {
    const line = lines[index];
    if (line.text === "") continue;
    if (line.text.startsWith("}")) {
      const { last, ...behind } = listOut(lines, index);
      return { list: { ...open, end: { line: line.number, column: firstColumn(line) }, ...behind }, last };
    }
    members.push(memberAt(line, into !== undefined || members.length > 0));
  }
  return { list: open, last: lines.length };
}

/** The first line (DD-043, DD-049, DD-079): its words in any order, each thing once */
function headerAt({ content, text, number }: TextLine): Statement | null {
  const header = HEADER.exec(text);
  if (!header) return null;
  const said: { orientation?: Orientation; mode?: Mode; numbered?: true } = {};
  for (const word of header[1].trim().toLowerCase().split(/\s+/).filter((each) => each !== "")) {
    const what: HeaderWord = word === "horizontal" || word === "vertical" ? "orientation" : word === "numbered" ? "numbered" : "mode";
    if (said[what] !== undefined) {
      return { kind: "header", line: number, ...said, fault: fault("headerTwice", number, content.toLowerCase().lastIndexOf(word) + 1, [what], { word }) };
    }
    if (what === "orientation") said.orientation = word as Orientation;
    else if (what === "numbered") said.numbered = true;
    else said.mode = word as Mode;
  }
  return { kind: "header", line: number, ...said };
}

/** A line that is no statement */
function faultLine(line: number, column: number, code: TextFault, args?: readonly unknown[], details?: Readonly<Record<string, unknown>>): WrittenFault {
  return { kind: "fault", line, fault: fault(code, line, column, args, details) };
}

/** Legend: what one kind of arrow means (DD-048) */
function legendAt({ content, text, number }: TextLine): Statement | null {
  const legend = legendParts(text);
  if (!legend) return null;
  const { token, meaning } = legend;
  const arrow = arrowOfLegend(token);
  if (!arrow) return faultLine(number, content.indexOf(token) + 1, "legendArrow", [token], { arrow: token });
  if (meaning === "") return faultLine(number, content.indexOf("legend") + 1, "legendText");
  return { kind: "legend", line: number, style: arrow.line, heads: arrow.heads, text: meaning.trim() };
}

/** Title (DD-081): everything after the word */
function titleAt({ raw, content, text, number }: TextLine): Statement | null {
  const match = TITLE_PATTERN.exec(text);
  if (!match || isAliasUse(match[1])) return null;
  const column = content.indexOf("title") + 1;
  // The text as typed: what reads full-width syntax as half-width does not touch it
  const title = stripComment(raw).slice(column - 1 + "title".length).trim();
  return !shows(title) ? faultLine(number, column, "titleText") : { kind: "title", line: number, column, text: title };
}

/** Phase (DD-075) */
function phaseAt({ content, text, number }: TextLine): Statement | null {
  const match = PHASE_PATTERN.exec(text);
  if (!match || isAliasUse(match[1])) return null;
  const name = match[1] ?? "";
  const column = content.indexOf("phase") + 1;
  if (!shows(name)) return faultLine(number, column, "phaseName");
  // The name ends the line
  return { kind: "phase", line: number, column, name, nameColumn: column + text.length - name.length };
}

/** Group (DD-076): lanes that belong together */
function groupAt({ content, text, number }: TextLine): Statement | null {
  const column = content.indexOf("group") + 1;
  const match = GROUP_PATTERN.exec(text);
  if (match) {
    if (!shows(match[2])) return faultLine(number, column, "groupName", [], { line: text });
    // The aliases begin after the word and its spaces
    const behind = content.slice(column - 1 + "group".length);
    const lanes = lanesAt(match[1], column + "group".length + behind.length - behind.trimStart().length);
    return { kind: "group", line: number, column, lanes, name: match[2] };
  }
  // What begins like a group line and is none: a lane called "group" has "=" or ":" right after the word,
  // and a line with an arrow (whose label may hold "=") is a flow line, as after any other word
  if (/^group\s+[^=＝:：\s][^:：]*[=＝]/.test(text) && arrowMatches(content).length === 0) return faultLine(number, column, "groupAliases", [], { line: text });
  return null;
}

/**
 * Note (DD-078) and mark (DD-080): a paragraph of a step's note, or
 * emphasis of a step. A line with an arrow before the text is a flow line,
 * as after any other word
 */
function noteAt({ content, text, number }: TextLine): Statement | null {
  const details = { line: text };
  const keyword = STEP_KEYWORD_PATTERN.exec(text);
  // "mark" before nothing that shows is the word alone
  if (keyword && shows(text.slice(keyword[0].length))) {
    const isNote = keyword[1] === "note";
    const column = content.indexOf(keyword[1]) + 1;
    const from = column - 1 + keyword[0].length;
    const rest = content.slice(from).trimEnd();
    let parts = isNote ? noteParts(rest) : null;
    // A text that shows nothing is read as if the line ended at its "="
    if (parts && !shows(parts.text)) parts = noteParts(rest.slice(0, parts.at + 1));
    const ref = parts ? parts.ref : rest;
    if (arrowMatches(ref).length === 0) {
      if (!isNote) return { kind: "mark", line: number, column, step: stepAt(ref, from, number) };
      if (!parts) return faultLine(number, column, "noteEquals", [], details);
      if (parts.text === "") return faultLine(number, from + parts.at + 1, "noteText", [], details);
      return { kind: "note", line: number, column, step: stepAt(ref, from, number), text: parts.text };
    }
  }
  const alone = /^(note|mark)$/.exec(withoutUnseen(text).trim())?.[1];
  if (alone) return faultLine(number, content.indexOf(alone) + 1, alone === "note" ? "noteAlone" : "markAlone", [], details);
  return null;
}

/** Link (DD-024): makes a step point to another diagram or page */
function linkAt(line: TextLine): Statement | null {
  const { content, text, number } = line;
  const link = linkStep(text) ?? unnamedLinkStep(line);
  if (!link) return null;
  const { ref, target, sure } = link;
  const targetColumn = content.lastIndexOf(target) + 1;
  return {
    kind: "link",
    line: number,
    column: content.indexOf("link") + 1,
    step: stepAt(ref, content.indexOf(ref), number),
    target,
    targetColumn,
    ...(isSafeLink(target) ? {} : { fault: fault("linkTarget", number, targetColumn, [target], { target }) }),
    ...(sure ? {} : { otherwise: noLink(line) }),
  };
}

/**
 * What a line is that would be a link if the parts of its step held: a flow
 * whose first step has no lane, since "link" and a space stand before it,
 * or no statement
 */
function noLink(line: TextLine): Fault {
  const arrow = arrowMatches(line.content).at(0);
  if (!arrow) return unknownLine(line);
  const first = line.content.slice(0, arrow.index).trim();
  return fault("invalidReference", line.number, firstColumn(line), [first, false], { text: first });
}

/** Ids (DD-130): the steps below may have one */
function idsAt({ content, text, number }: TextLine): Statement | null {
  const match = IDS_PATTERN.exec(text);
  if (!match) return null;
  const column = content.indexOf("ids") + 1;
  const ids = { kind: "ids", line: number, column, endColumn: column + text.length, text } as const;
  const highest = match[1];
  if (highest === undefined) return ids;
  if (ONLY_ID_NUMBER.test(highest)) return { ...ids, highest: Number(highest) };
  return { ...ids, fault: fault("idsNumber", number, content.lastIndexOf(highest) + 1, [highest], { line: text }) };
}
const ONLY_ID_NUMBER = new RegExp(`^${ID_NUMBER}$`);

/** A lane where it is defined */
function laneAt({ content, text, number }: TextLine): Statement | null {
  const lane = LANE_PATTERN.exec(text);
  return lane && shows(lane[2]) ? { kind: "lane", line: number, column: content.indexOf(lane[1]) + 1, alias: lane[1], name: lane[2].trim() } : null;
}

/**
 * The kinds that take one line and are known by how it begins. The order
 * decides what a line is that two of them could take: "title x --> y" is
 * a title, "link S: A = b" no lane
 */
const LINE_KINDS: readonly ((line: TextLine) => Statement | null)[] = [legendAt, titleAt, phaseAt, groupAt, noteAt, linkAt, idsAt, laneAt];

/** The statement that begins on a line, with the 0-indexed last line of it */
function statementAt(lines: readonly TextLine[], index: number): { readonly statement: Statement; readonly last: number } {
  const line = lines[index];
  const { content, text, number } = line;
  for (const read of LINE_KINDS) {
    const statement = read(line);
    if (statement) return { statement, last: index };
  }
  if (text.startsWith("}")) return { statement: faultLine(number, content.indexOf("}") + 1, "closeWithoutList"), last: index };
  // A list opened without a step before it
  if (text === "{") {
    const { list, last } = listAt(lines, { line: number, column: firstColumn(line) });
    return { statement: { kind: "flow", line: number, steps: [], arrows: [], list }, last };
  }
  if (arrowMatches(content).length > 0) {
    const { chain, last, brace } = flowAt(lines, index, 0, true, "arrowFirst");
    if (!brace) return { statement: { kind: "flow", line: number, ...chain }, last };
    // "BEFORE --> {": the last arrow leads into the list
    const found = listAt(lines, brace, chain.arrows.at(-1));
    return { statement: { kind: "flow", line: number, steps: chain.steps, arrows: chain.arrows.slice(0, -1), list: found.list }, last: found.last };
  }
  const step = stepAt(content, 0, number);
  if (!isAddressed(step)) return { statement: { kind: "fault", line: number, fault: unknownLine(line) }, last: index };
  return { statement: { kind: "step", line: number, step, ...("whole" in step ? { otherwise: unknownLine(line) } : {}) }, last: index };
}

/**
 * What is wrong with a line that is no statement. A lane whose alias is
 * not in half-width letters is the usual case in Japanese, and gets the way
 * out (DD-065); a line of another notation gets a hint (DD-083)
 */
function unknownLine(line: TextLine): Fault {
  const { text, number } = line;
  const isIdLink = ID_LIKE_PATTERN.test(linkParts(text)?.ref ?? "");
  const lane = isIdLink ? null : laneLike(text);
  if (lane && shows(lane.name)) return fault("laneAlias", number, firstColumn(line), [lane.alias, lane.name], { line: text });
  const hint: Hint | null = isIdLink ? { code: "ids", args: [] } : syntaxHint(text);
  return { ...fault("invalidSyntax", number, firstColumn(line), [text], { line: text }), ...(hint ? { hint } : {}) };
}

/**
 * A lane's alias made from its name, for a hint: the first ASCII letter,
 * capital, or "L" when the name has none.
 */
function aliasFor(name: string): string {
  return (/[A-Za-z]/.exec(name)?.[0] ?? "L").toUpperCase();
}

/**
 * What a line that is no syntax of this DSL was likely meant to be, as a
 * hint for the error (DD-083): a lane of another notation, the first line of
 * another notation, an unknown word on the first line, a code fence, a
 * comment marker of another notation, or an arrow of another notation.
 *
 * @param line - A trimmed line that matched nothing
 * @returns The hint, or null
 */
function syntaxHint(line: string): Hint | null {
  const hint = (code: Hint["code"], ...args: readonly unknown[]): Hint => ({ code, args });
  if (/^(?:`{3,}|~{3,})/.test(line)) return hint("fence");
  const header = /^swimlane\b(.*)$/i.exec(line);
  if (header) {
    const words = header[1].trim().split(/\s+/).filter((word) => word !== "");
    const unknown = words.filter((word) => !HEADER_WORDS.includes(word.toLowerCase()));
    if (unknown.length === 0) return hint("headerPlace");
    const said = unknown.map((word) => word.toUpperCase());
    const way: HeaderWay = said.some((word) => word === "LR" || word === "RL") ? "rows" : said.some((word) => word === "TD" || word === "TB") ? "columns" : null;
    return hint("headerWords", HEADER_WORDS, way);
  }
  const other = OTHER_HEADERS.find((h) => h.pattern.test(line));
  if (other) return hint("otherHeader", other.what);
  // A lane as other notations define it: "lane B: Billing", "participant B as Billing", "actor Customer", "|Billing|"
  const lane =
    new RegExp(String.raw`^lane\s+(${ALIAS})\s*[:：]\s*(.+)$`).exec(line)?.slice(1) ??
    new RegExp(String.raw`^(?:participant|actor)\s+"([^"]+)"\s+as\s+(${ALIAS})$`).exec(line)?.slice(1).reverse() ??
    new RegExp(String.raw`^(?:participant|actor)\s+(${ALIAS})\s+as\s+(.+)$`).exec(line)?.slice(1) ??
    /^(?:lane|participant|actor|subgraph)\s+(.+)$/.exec(line)?.slice(1) ??
    /^\|([^|]+)\|$/.exec(line)?.slice(1);
  if (lane) {
    const name = (lane[1] ?? lane[0]).trim().replace(/^"(.*)"$/, "$1");
    const alias = lane.length > 1 ? lane[0] : aliasFor(name);
    return hint("lane", alias, name);
  }
  if (line === "end") return hint("end");
  if (/^(?:%%|\/\/|')/.test(line)) return hint("comment");
  if (ID_LIKE_PATTERN.test(line)) return hint("ids");
  if (/->|=>|<-|[→⇒←]|\s(?:--|==|\.\.\.?)\s/.test(line)) return hint("arrow");
  return null;
}

/** The 0-indexed place of the "#" that begins a line's comment, or -1 */
function commentAt(raw: string): number {
  const before = stripComment(raw).length;
  if (before === raw.length) return -1;
  return before === 0 ? raw.search(/[#＃]/) : before + 1;
}

/**
 * Step one of reading (DD-139): turns a source into its statements as
 * written. It asks the text alone, and never what a lane or an id stands
 * for. Between lines it knows three things, all of them the shape of the
 * text: whether this is the first statement (here), whether the line above
 * ends with an arrow (`flowAt`), and whether a list is open (`listAt`).
 *
 * @param source - DSL source text
 * @returns The statements, those that are faults among them; it never throws
 */
export function statementsOf(source: string): Written {
  const lines = sourceLines(source).map((line, index): TextLine => {
    const raw = line.replace(SPACE_LIKE, " ");
    const content = halfWidthSyntax(stripComment(raw));
    return { number: index + 1, raw, content, text: content.trim() };
  });
  const statements: Statement[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (lines[index].text === "") continue;
    const header = statements.length === 0 ? headerAt(lines[index]) : null;
    if (header) {
      statements.push(header);
      continue;
    }
    const { statement, last } = statementAt(lines, index);
    statements.push(statement);
    index = last;
  }
  const comments = lines.flatMap(({ raw, number }) => {
    const at = commentAt(raw);
    return at < 0 ? [] : [{ line: number, column: at + 1 }];
  });
  return { statements, comments };
}
