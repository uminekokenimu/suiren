/**
 * Checks a diagram source for likely mistakes that still parse (DD-047):
 * the same name written two ways (which makes two steps), lanes and phases
 * without steps, and loose ends. In a large diagram a misspelled name quietly
 * becomes a new step that nobody finds in the drawing. So does syntax that
 * is not this DSL's and ends up inside a name (DD-065, DD-083): "->", "<--",
 * a bare "--", a label between pipes, shape brackets typed in full width,
 * Mermaid's braces and nodes with an id. A decision's arrow without a label
 * is noted, and so are a decision with one way out and a loop that nothing
 * leaves (DD-085). Three lines of other notations are read as something else
 * entirely (DD-084): "C => S: Order" defines a lane, a step between two
 * arrows becomes the label of one, and a lane's alias after an arrow is the
 * name of a step. An arrow in a comment after content is noted as well: the
 * "#" of "Ticket # 42 --> B: Fix" hides the rest of the statement.
 */

import type { Locale, NodeMention, NodeType, ParseResult, SourceEdit } from "./types.js";
import { arrowInComment, arrowsIn, parse, readSource } from "./parser.js";
import type { BrokenArrow, SourceReading, WrittenRef } from "./parser.js";
import { idEdits } from "./ids.js";
import { suggestLaneSwap, swappedLanes } from "./laneswap.js";
import type { LaneSwap } from "./laneswap.js";
import type { LayoutOptions } from "./metrics.js";
import { inLanguage, laneSwapOptions, stated } from "./options.js";
import { applyEdits, sourceLines } from "./utils.js";

/** Kind of a finding. */
export type CheckKind =
  | "similar-names"
  | "variant-names"
  | "empty-lane"
  | "empty-phase"
  | "similar-phases"
  | "no-way-in"
  | "no-way-out"
  | "looks-like-arrow"
  | "looks-like-label"
  | "looks-like-shape"
  | "looks-like-lane"
  | "looks-like-step"
  | "unindented-line"
  | "arrow-in-comment"
  | "unlabeled-branch"
  | "single-branch"
  | "closed-loop"
  | "repeated-answer"
  | "missing-id"
  | "low-ids-line"
  | "lane-swap";

/** One finding of {@link checkDiagram}. */
export interface CheckFinding {
  /** "warning": very likely a mistake; "note": worth a look, often intended */
  readonly severity: "warning" | "note";
  readonly kind: CheckKind;
  readonly message: string;
  /** 1-indexed source line where the finding shows, when known */
  readonly line?: number;
  /** 1-indexed column on that line (DD-053) */
  readonly column?: number;
  /** IDs ("ALIAS:Name") of the steps concerned */
  readonly nodes: readonly string[];
}

/**
 * One way to resolve a finding (DD-070), from {@link checkFixes}: the edits
 * give a source that still parses.
 */
export interface CheckFix {
  /** What the fix does, for a menu */
  readonly title: string;
  readonly edits: readonly SourceEdit[];
  /** Set on a fix that is very likely what was meant: an editor may apply it without asking */
  readonly preferred?: true;
}

/**
 * Something that looks like an arrow and is none, before a lane's alias and
 * a colon: "->" and "=>" of other notations, an arrow character, or a
 * full-width arrow right after kana, which is read as part of the name;
 * Mermaid's dotted "-.->"; an arrow that points back ("<--", "<-", "<==",
 * "<..", "←"); and, between spaces, a line without a head or of another
 * length ("--", "-.-", "==", "===", "..", "...") (DD-083)
 */
const ARROW_IN_NAME =
  /(-\.+->|<(?:-+|=+|\.+)|←|[-=ー－−―—–‐]+[>＞]|[→⇒➡➔⟶]|(?<=\s)(?:-\.+-|--|={2,}|\.{2,})(?=\s))\s*([A-Za-z_][A-Za-z0-9_]*)\s*[:：]/;
/** An arrow that points back, from {@link ARROW_IN_NAME} */
const BACK_ARROW = /^(?:<|←)/;

/** The lanes of a step as written before its name: all of them for a step across lanes (DD-124) */
function lanesOf(node: { readonly lane: string; readonly lanes?: readonly string[] }): string {
  return (node.lanes ?? [node.lane]).join("+");
}

/**
 * The arrow of this DSL nearest to one of another notation (DD-083): the
 * same line style, and "---" for a line without a head.
 */
function nearestArrow(token: string): string {
  if (/^(?:-\.+-|--)$/.test(token)) return "---";
  if (/^-\.+->$|^<\.|^\.+$/.test(token)) return "..>";
  return /[=⇒]/.test(token) ? "==>" : "-->";
}
/**
 * Such an arrow is the full-width one that the parser reads elsewhere
 * (DD-065): it stayed in the name because it follows kana or one more "ー"
 */
const WIDE_ARROW_AFTER_KANA = /ーー[>＞]$/;
/**
 * The name of a lane that was a line with "=>" (DD-084): "C => S: Order"
 * defines lane C named "> S: Order" ("C ==> …" one named "=> …"). Only where
 * a lane's alias and a colon follow, checked by the caller.
 */
const ARROW_LANE = /^(=*>)\s*([A-Za-z_][A-Za-z0-9_]*)\s*[:：]\s*(.*)$/;
/** A label that reads like a step: a lane's alias, a colon, and a name (DD-084) */
const STEP_LABEL = /^([A-Za-z_][A-Za-z0-9_]*)\s*[:：]\s*\S/;
/** The arrow of this DSL with a head, for each line style */
const ARROW_OF: Readonly<Record<string, string>> = { solid: "-->", dotted: "..>", thick: "==>" };
/** A label between pipes, as Mermaid writes it after an arrow */
const LABEL_IN_PIPES = /^\|([^|]+)\|/;
/** A lane's alias typed in full width at the start of a name */
const WIDE_ALIAS = /^([Ａ-Ｚａ-ｚ＿][Ａ-Ｚａ-ｚ０-９＿]*)\s*[:：]/;
/** Brackets of shapes as a Japanese input method gives them, and their half-width forms */
const WIDE_BRACKETS: Readonly<Record<string, string>> = { "＜": "<", "＞": ">", "（": "(", "）": ")", "［": "[", "］": "]", "「": "[", "」": "]", "＝": "=", "／": "/", "・": "/", "＠": "@" };

/** Options of {@link checkDiagram} and {@link checkFixes}. */
export interface CheckOptions {
  /**
   * Language of the findings, the titles of their fixes, and the parse
   * errors (default "en", DD-106); names and code from the source stay as
   * written, and the kinds are the same in every language
   */
  readonly locale?: Locale;
  /**
   * Also look for the swap of two neighbouring lanes that leaves the fewest
   * crossings of arrows (`lane-swap`, DD-132; default false): `true`, or the
   * layout options that the diagram is drawn with. It takes trial drawings,
   * at most one less than there are lanes; without it the check draws nothing
   */
  readonly laneSwap?: boolean | LayoutOptions;
}

/** A shape of another notation in a step's name, from {@link otherShape} */
type OtherShape =
  /** A start or an end whose name keeps its square brackets: `written` is the shape of this DSL */
  | { readonly form: "bracketed"; readonly shape: NodeType; readonly written: string }
  /** A plain step named in square brackets */
  | { readonly form: "square"; readonly name: string }
  /** A plain step named in braces */
  | { readonly form: "braces"; readonly name: string }
  /** Steps in braces on one line, between commas, as JSON or Mermaid write a list (DD-116): `members` are the steps */
  | { readonly form: "list"; readonly members: readonly string[] }
  /** Mermaid's node with its id: `written` is the step as this DSL writes it */
  | { readonly form: "mermaid"; readonly id: string; readonly shape: NodeType; readonly written: string };

/** How the turned arrow of a finding may also be written */
type ArrowOr = "arrow" | "line" | null;

/**
 * The words of the check in one language (DD-106): every finding and every
 * title of a fix has a text in each, so that no message is added in one alone
 */
const EN = {
  step: (label: string, lane: string) => `'${label}' in lane ${lane}`,
  names: (names: readonly string[]) => names.map((n) => `'${n}'`).join(" and "),
  /** Each shape, as a finding names it */
  shape: {
    normal: "a plain step",
    decision: "a decision",
    start: "a start",
    end: "an end",
    parallel: "a fork/join bar",
    subprocess: "a subprocess",
    datastore: "a data store",
    document: "a document",
    timer: "a timer",
    message: "a message",
  },
  similarNames: (names: string, lane: string, width: boolean, count: number): string =>
    `${names} in lane ${lane} differ only in ${EN.differ(width)}, so they are ${count} separate steps`,
  /** How names that look the same differ: in width, spaces, or case, or in characters that look the same */
  differ: (width: boolean): string =>
    width ? "character width, spaces, or case" : "characters that look the same (an invisible character, another dash, or a letter of another script)",
  variantNames: (names: string, lane: string, count: number) =>
    `${names} in lane ${lane} look like one name spelled ${count === 2 ? "two" : "several"} ways, and are ${count} separate steps`,
  arrowLane: (alias: string, name: string, written: string, to: string, rest: string) =>
    `Lane ${alias} ('${name}') is a line with '=${written}' read as the definition of a lane: '=${written}' is no arrow. A step is written ${alias}: Name, and an arrow is --> between two steps: ${alias}: Name --> ${to}: ${rest || "Name"}`,
  emptyLane: (alias: string, name: string) => `Lane ${alias} (${name}) has no steps`,
  emptyPhase: (name: string, below: boolean) =>
    below
      ? `Phase '${name}' has no steps, and is not drawn: the steps below its line belong to the phases under which they are first written (a step written alone on a line belongs to the phase above that line)`
      : `Phase '${name}' has no steps, and is not drawn`,
  similarPhases: (names: string, width: boolean, count: number): string => `Phases ${names} differ only in ${EN.differ(width)}, so they are ${count} separate phases`,
  arrowAfterKana: (step: string) => `${step} is one step: an arrow typed in full width right after kana is read as part of the name; put a space before it`,
  backArrow: (step: string, arrow: string, turned: string) => `${step} is one step: an arrow is written from the step it leaves, so '${arrow}' is none; write ${turned}`,
  otherArrow: (step: string, arrow: string, nearest: string, or: ArrowOr) =>
    `${step} is one step: '${arrow}' is no arrow; write ${nearest}${or === "arrow" ? ", or --> for an arrow" : or === "line" ? ", or --- for a line without a head" : ""}`,
  pipeLabel: (step: string, label: string) => `${step} is a step, not a label: write the label inside the arrow, --${label}-->`,
  wideAlias: (step: string, alias: string) => `${step} names no lane: write the alias in half width, ${alias}:`,
  laneNamed: (step: string, lane: string, name: string) =>
    `${step} is a step of lane ${lane} named like lane ${name}: written without a lane, a step takes the lane before it; a step of lane ${name} is written ${name}: Name`,
  wideShape: (step: string, shape: string, written: string) => `${step} is a plain step: for ${shape} write ${written} with half-width brackets`,
  otherShape: (step: string, found: OtherShape): string => {
    switch (found.form) {
      case "bracketed":
        return `${step} is ${EN.shape[found.shape]} named with its brackets: write ${found.written}`;
      case "square":
        return `${step} is a plain step named with its brackets: square brackets make no shape; write the name without them, ${found.name}`;
      case "braces":
        return `${step} is a plain step: braces make no decision; for a decision write <${found.name}>`;
      case "list":
        return `${step} is one plain step: braces on one line make no list, and commas do not separate steps; write { at the end of the line before the members, each of the ${found.members.length} members on a line of its own, and } at the start of the line after them`;
      case "mermaid":
        return `${step} is one plain step named with Mermaid's id '${found.id}': a step is written without an id, as ${EN.shape[found.shape]}: ${found.written}`;
    }
  },
  /** A name that ends in a comma or a semicolon (DD-116): `mark` as written, `name` without it */
  trailingMark: (step: string, mark: string, name: string) =>
    `${step} ends in '${mark}', which is part of its name: steps are not separated by commas (a list has one member per line); write ${name}`,
  /** An arrow labeled like a step that has heads at both ends: `back` and `on` are the two arrows to write */
  stepLabelBoth: (from: string, to: string, label: string, back: string, on: string) =>
    `The arrow from ${from} to ${to} is labeled '${label}', which reads like a step: arrows are written from the step they leave, so write ${back} and ${on}`,
  /** An arrow labeled like a step with a head at one end: `dash` is no arrow, `written` the line to write */
  stepLabelOne: (from: string, to: string, label: string, dash: string, written: string) =>
    `The arrow from ${from} to ${to} is labeled '${label}', which reads like a step: '${dash}' before it is no arrow of its own; write ${written}, or --- for a line without a head`,
  /**
   * A line in the first column that goes on with a statement (DD-128): the end
   * of the line above and the line itself, as written. By their text, since a
   * block of a Markdown file has other line numbers than its file
   */
  unindented: (above: string, line: string) =>
    `The line '${line}' is not indented and goes on with the line above, which ends with an arrow ('${above}'): indent this line if that is meant, or finish the line above (write the step its arrow leads to, or take the arrow off)`,
  /** A comment after content that holds an arrow (DD-084): the comment, and its "#" written against the next word */
  arrowInComment: (comment: string, joined: string) =>
    `'${comment}' is not read: '#' between spaces begins a comment, and this one holds an arrow. To keep '#' in the text, write it against the next word: '${joined}'; if a comment is meant, put it on a line of its own`,
  singleBranch: (label: string, lane: string) =>
    `Decision '${label}' in lane ${lane} has one arrow out: a decision has an arrow for each answer (--yes--> and --no-->); a step with one way on is written as a plain step, without < >`,
  unlabeledBranch: (from: string, fromLane: string, to: string) =>
    `The arrow from decision '${from}' in lane ${fromLane} to ${to} has no label; write the answer inside the arrow (--yes-->)`,
  /**
   * Arrows of one decision whose answers are one (DD-109): its name and
   * lane, the answers as written, how many arrows, and the steps they lead
   * to, named; `one` when they all lead to one step
   */
  repeatedAnswer: (label: string, lane: string, answers: readonly string[], count: number, to: readonly string[], one: boolean) => {
    const list = (items: readonly string[]): string => (items.length <= 2 ? items.join(" and ") : `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`);
    const said = answers.length === 1 ? `the answer '${answers[0]}'` : `the answers ${list(answers.map((a) => `'${a}'`))}, which differ only in case, width, or spaces`;
    return `Decision '${label}' in lane ${lane} has ${count} arrows with ${said}, ${one ? `all to ${to[0]}: write the answer one way` : `to ${list(to)}: an answer leads one way, so a reader cannot tell these apart; give each arrow its own answer`}`;
  },
  /** The first steps of a loop, each named, and how many more it has */
  closedLoop: (steps: readonly string[], more: number) =>
    `The steps ${
      more > 0 ? `${steps.join(", ")}, and ${more} more` : steps.length === 3 ? `${steps[0]}, ${steps[1]}, and ${steps[2]}` : steps.join(" and ")
    } lead to each other in a loop that no arrow leaves; add a decision that leaves the loop, or an end`,
  /** A loose end with its lane's name */
  where: (label: string, lane: string, laneName: string) => `'${label}' in lane ${lane} (${laneName})`,
  /** `where` from {@link CheckWording.where} */
  noWayIn: (where: string) => `Nothing leads to ${where}; mark a start as (Name)`,
  noWayOut: (where: string) => `${where[0].toUpperCase()}${where.slice(1)} leads nowhere; mark an end as ((Name))`,
  decisionNoWayOut: (label: string, lane: string) =>
    `Decision '${label}' in lane ${lane} has no arrow out: a line without a head (---) is no answer; a decision has an arrow for each answer (--yes--> and --no-->)`,
  /** Steps without an id in a text with ids (DD-130): the first of them, each named, and how many more */
  missingId: (steps: readonly string[], more: number) =>
    steps.length + more === 1
      ? `${steps[0]} has no id: once renamed, it is another step`
      : `${more > 0 ? `${steps.join(", ")}, and ${more} more` : steps.length === 3 ? `${steps[0]}, ${steps[1]}, and ${steps[2]}` : steps.join(" and ")} have no id: once renamed, each is another step`,
  /** The number on the `ids` line, and the highest id in the text, above it */
  lowIdsLine: (line: number, highest: number) =>
    `The highest id given so far is ${line} on the 'ids' line, and the text has @${highest}: once that step is deleted, its number would be given again; write ids ${highest}`,
  /** Two neighbouring lanes, by name, whose swap leaves fewer crossings (DD-132) */
  laneSwap: (first: string, second: string, { crossings, lanesPassed }: Pick<LaneSwap, "crossings" | "lanesPassed">) =>
    `Swapping the lanes '${first}' and '${second}' leaves ${crossings.after} ${crossings.after === 1 ? "crossing" : "crossings"} of arrows instead of ${crossings.before} (lanes passed by arrows: ${lanesPassed.before} before, ${lanesPassed.after} after)`,
  fix: {
    spelling: (name: string, line: number) => `Write '${name}' everywhere (as on line ${line})`,
    removeLane: (alias: string, name: string) => `Remove lane ${alias} (${name})`,
    removePhase: (name: string) => `Remove phase '${name}'`,
    turnArrow: (turned: string) => `Write the arrow from the step it leaves: ${turned}`,
    nearestArrow: (nearest: string, other: string) => `Write ${nearest} for '${other}'`,
    spaceBeforeArrow: "Put a space before the arrow",
    labelInArrow: (label: string) => `Write the label inside the arrow: --${label}-->`,
    halfWidthAlias: (alias: string) => `Write the alias in half width: ${alias}:`,
    halfWidthBrackets: (written: string) => `Write ${written} with half-width brackets`,
    writeShape: (written: string) => `Write ${written}`,
    stepBetween: (head: string, name: string) => `Write the label as a step between two arrows: ${head} ${name} ${head}`,
    mark: (label: string, end: boolean, written: string) => `Mark '${label}' as ${end ? "an end" : "a start"}: ${written}`,
    oneAnswer: (answer: string) => `Write the answer '${answer}' on every arrow`,
    removeMark: (mark: string) => `Take the '${mark}' off the end of the name`,
    writeList: (count: number) => `Write the ${count} members as a list, one per line`,
    indent: "Indent the line, which goes on with the one above",
    joinHash: (joined: string) => `Write '${joined}' as a part of the text`,
    giveIds: (count: number) => (count === 1 ? "Give the step the next free id" : `Give the ${count} steps the next free ids`),
    raiseIds: (highest: number) => `Write ids ${highest}`,
    swapLanes: (first: string, second: string) => `Swap the lanes '${first}' and '${second}'`,
  },
};

type CheckWording = typeof EN;

const JA: CheckWording = {
  step: (label, lane) => `レーン ${lane} の「${label}」`,
  names: (names) => (names.length === 2 ? `「${names[0]}」と「${names[1]}」` : names.map((n) => `「${n}」`).join("、")),
  shape: {
    normal: "普通のステップ",
    decision: "分岐",
    start: "開始",
    end: "終了",
    parallel: "並列の開始・合流",
    subprocess: "サブプロセス",
    datastore: "データストア",
    document: "帳票",
    timer: "タイマー",
    message: "メッセージ",
  },
  similarNames: (names, lane, width, count) => `レーン ${lane} の${names}は、${JA.differ(width)}だけが違うため、別々の ${count} 個のステップになっています`,
  differ: (width) => (width ? "文字の幅・空白・大文字小文字" : "見た目が同じ文字（見えない文字、別のダッシュ、別の文字体系の文字）"),
  variantNames: (names, lane, count) => `レーン ${lane} の${names}は同じ名前の表記ゆれに見えますが、別々の ${count} 個のステップです`,
  arrowLane: (alias, name, written, to, rest) =>
    `レーン ${alias}（「${name}」）は、「=${written}」を含む行がレーンの定義として読まれたものです。「=${written}」は矢印ではありません。ステップは「${alias}: 名前」、矢印は 2 つのステップの間に「-->」と書きます。例：${alias}: 名前 --> ${to}: ${rest || "名前"}`,
  emptyLane: (alias, name) => `レーン ${alias}（「${name}」）にステップがありません`,
  emptyPhase: (name, below) =>
    `フェーズ「${name}」にステップがないため、描かれません${
      below ? "。その行より下のステップは、最初に書かれた場所のフェーズに属します（1 行に単独で書いたステップは、その行の上のフェーズに属します）" : ""
    }`,
  similarPhases: (names, width, count) => `フェーズ${names}は、${JA.differ(width)}だけが違うため、別々の ${count} 個のフェーズになっています`,
  arrowAfterKana: (step) => `${step}は 1 つのステップです。かなの直後に全角で入力した矢印は、名前の一部として読まれます。矢印の前に空白を入れてください`,
  backArrow: (step, arrow, turned) => `${step}は 1 つのステップです。矢印は出ていく側のステップから書くため、「${arrow}」は矢印になりません。「${turned}」と書いてください`,
  otherArrow: (step, arrow, nearest, or) =>
    `${step}は 1 つのステップです。「${arrow}」は矢印ではありません。「${nearest}」と書いてください${or === "arrow" ? "（矢印にするなら「-->」）" : or === "line" ? "（矢じりのない線なら「---」）" : ""}`,
  pipeLabel: (step, label) => `${step}はラベルではなくステップです。ラベルは矢印の中に「--${label}-->」と書いてください`,
  wideAlias: (step, alias) => `${step}はどのレーンも指していません。別名は半角で「${alias}:」と書いてください`,
  laneNamed: (step, lane, name) =>
    `${step}は、名前がレーン ${name} と同じですが、レーン ${lane} のステップです。レーンを書かないステップは、直前のステップのレーンに入ります。レーン ${name} のステップは「${name}: 名前」と書きます`,
  wideShape: (step, shape, written) => `${step}は普通のステップです。${shape}にするには、半角の括弧で「${written}」と書いてください`,
  otherShape: (step, found) => {
    switch (found.form) {
      case "bracketed":
        return `${step}は、括弧も名前に含まれた${JA.shape[found.shape]}です。「${found.written}」と書いてください`;
      case "square":
        return `${step}は、括弧も名前に含まれた普通のステップです。角括弧では形になりません。括弧を外して「${found.name}」と書いてください`;
      case "braces":
        return `${step}は普通のステップです。波括弧では分岐になりません。分岐にするには「<${found.name}>」と書いてください`;
      case "list":
        return `${step}は 1 つの普通のステップです。1 行に書いた波括弧はリストにならず、カンマはステップを区切りません。「{」をメンバーの前の行の末尾に、${found.members.length} 個のメンバーを 1 行に 1 つずつ、「}」をその次の行の先頭に書いてください`;
      case "mermaid":
        return `${step}は、Mermaid の ID「${found.id}」も名前に含まれた、1 つの普通のステップです。ステップは ID を付けずに、${JA.shape[found.shape]}として「${found.written}」と書きます`;
    }
  },
  trailingMark: (step, mark, name) =>
    `${step}の末尾の「${mark}」は名前の一部になります。ステップはカンマで区切りません（リストには 1 行に 1 つずつ書きます）。「${name}」と書いてください`,
  stepLabelBoth: (from, to, label, back, on) =>
    `${from}から${to}への矢印のラベル「${label}」は、ステップのように読めます。矢印は出ていく側のステップから書くため、「${back}」と「${on}」を書いてください`,
  stepLabelOne: (from, to, label, dash, written) =>
    `${from}から${to}への矢印のラベル「${label}」は、ステップのように読めます。その前の「${dash}」だけでは矢印になりません。「${written}」と書くか、矢じりのない線なら「---」と書いてください`,
  unindented: (above, line) =>
    `行「${line}」は字下げがなく、矢印で終わる上の行「${above}」の続きになっています。続きなら、この行を字下げしてください。別の文なら、上の行を完成させてください（矢印の先のステップを書くか、矢印を削除します）`,
  arrowInComment: (comment, joined) =>
    `「${comment}」は読まれません。前後に空白のある「#」から行末まではコメントになり、このコメントには矢印が含まれています。「#」を文字として残すには、次の語との間を空けずに「${joined}」と書いてください。コメントのつもりなら、別の行に書いてください`,
  singleBranch: (label, lane) =>
    `レーン ${lane} の分岐「${label}」から出る矢印は 1 本だけです。分岐には答えごとに矢印を書きます（「--yes-->」と「--no-->」）。先が 1 つしかないステップは、「< >」を付けずに普通のステップとして書いてください`,
  unlabeledBranch: (from, fromLane, to) => `レーン ${fromLane} の分岐「${from}」から${to}への矢印にラベルがありません。答えを矢印の中に書いてください（「--yes-->」）`,
  repeatedAnswer: (label, lane, answers, count, to, one) =>
    `レーン ${lane} の分岐「${label}」から、${answers.length === 1 ? `答え「${answers[0]}」` : `大文字小文字・幅・空白だけが違う答え${answers.map((a) => `「${a}」`).join("、")}`}の矢印が ${count} 本出ています${
      one ? `（行き先はどれも${to[0]}）。答えは 1 通りに書いてください` : `（行き先は${to.join("、")}）。1 つの答えが指す道は 1 本なので、読む人には区別できません。矢印ごとに別の答えを書いてください`
    }`,
  closedLoop: (steps, more) =>
    `${steps.length === 2 && more === 0 ? steps.join("と") : steps.join("、")}${more > 0 ? `ほか ${more} 個のステップ` : ""}は、抜け出す矢印のないループで互いにつながっています。ループを抜ける分岐か、終了を加えてください`,
  where: (label, lane, laneName) => `レーン ${lane}（「${laneName}」）の「${label}」`,
  noWayIn: (where) => `${where}には、どこからも矢印が来ていません。開始なら「(名前)」と書いてください`,
  noWayOut: (where) => `${where}から、どこへも矢印が出ていません。終了なら「((名前))」と書いてください`,
  decisionNoWayOut: (label, lane) =>
    `レーン ${lane} の分岐「${label}」から出る矢印がありません。矢じりのない線（「---」）は答えになりません。分岐には答えごとに矢印を書きます（「--yes-->」と「--no-->」）`,
  missingId: (steps, more) =>
    `${steps.length === 2 && more === 0 ? steps.join("と") : steps.join("、")}${more > 0 ? `ほか ${more} 個のステップ` : ""}に id がありません。名前を変えると、別のステップになります`,
  lowIdsLine: (line, highest) => `「ids」の行にある最大の id は ${line} ですが、本文に「@${highest}」があります。そのステップを削除すると、同じ番号がもう一度使われてしまいます。「ids ${highest}」と書いてください`,
  laneSwap: (first, second, { crossings, lanesPassed }) =>
    `レーン「${first}」と「${second}」を入れ替えると、矢印の交差が ${crossings.before} か所から ${crossings.after} か所に減ります（矢印がまたぐレーンの境目の合計：${lanesPassed.before} → ${lanesPassed.after}）`,
  fix: {
    spelling: (name, line) => `すべて「${name}」と書く（${line} 行目のとおり）`,
    removeLane: (alias, name) => `レーン ${alias}（「${name}」）を削除する`,
    removePhase: (name) => `フェーズ「${name}」を削除する`,
    turnArrow: (turned) => `矢印を出ていく側のステップから書く：${turned}`,
    nearestArrow: (nearest, other) => `「${other}」を「${nearest}」に書き換える`,
    spaceBeforeArrow: "矢印の前に空白を入れる",
    labelInArrow: (label) => `ラベルを矢印の中に書く：--${label}-->`,
    halfWidthAlias: (alias) => `別名を半角で書く：${alias}:`,
    halfWidthBrackets: (written) => `半角の括弧で「${written}」と書く`,
    writeShape: (written) => `「${written}」と書く`,
    stepBetween: (head, name) => `ラベルを 2 本の矢印の間のステップとして書く：${head} ${name} ${head}`,
    mark: (label, end, written) => `「${label}」を${end ? "終了" : "開始"}にする：${written}`,
    oneAnswer: (answer) => `どの矢印にも答え「${answer}」と書く`,
    removeMark: (mark) => `名前の末尾の「${mark}」を削除する`,
    writeList: (count) => `${count} 個のメンバーを 1 行に 1 つずつのリストにする`,
    indent: "上の行の続きとして字下げする",
    joinHash: (joined) => `「${joined}」と続けて書き、文字として残す`,
    giveIds: (count) => (count === 1 ? "次の空いている id を付ける" : `${count} 個のステップに、次の空いている id を付ける`),
    raiseIds: (highest) => `「ids ${highest}」と書く`,
    swapLanes: (first, second) => `レーン「${first}」と「${second}」を入れ替える`,
  },
};

/** The words for a language ({@link inLanguage}) */
function checkWording(locale: Locale = "en"): CheckWording {
  return inLanguage(EN, JA, locale);
}

/**
 * The half-width form of a name wrapped in full-width shape brackets, when
 * the parser would read that form as a shape: "（開始）" gives "(開始)".
 *
 * @param label - Name of a plain step
 * @returns The half-width form and its shape, or null
 */
function shapeMeant(label: string): { written: string; shape: NodeType } | null {
  const chars = Array.from(label);
  if (chars.length < 3) return null;
  const narrow = (part: string[]): string => part.map((c) => WIDE_BRACKETS[c] ?? c).join("");
  const edge = Math.min(2, Math.floor((chars.length - 1) / 2));
  const written = narrow(chars.slice(0, edge)) + chars.slice(edge, chars.length - edge).join("") + narrow(chars.slice(chars.length - edge));
  if (written === label || !"<([".includes(written[0]) || !">)]".includes(written[written.length - 1])) return null;
  try {
    // The parser decides what is a shape
    const probe = parse(`X = x\nX: ${written}`);
    return probe.nodes.length === 1 && probe.nodes[0].type !== "normal" ? { written, shape: probe.nodes[0].type } : null;
  } catch {
    return null;
  }
}

/** How this DSL writes each shape, from its name */
const SHAPE_FORMS: Readonly<Record<string, (name: string) => string>> = {
  normal: (name) => name,
  decision: (name) => `<${name}>`,
  start: (name) => `(${name})`,
  end: (name) => `((${name}))`,
  datastore: (name) => `[(${name})]`,
  subprocess: (name) => `[[${name}]]`,
  document: (name) => `[/${name}/]`,
};
/**
 * Mermaid's shapes after a node's id (DD-083), longest opening first: "[x]"
 * a box, "{x}" and "{{x}}" a decision, "([x])" a start, "((x))" an end,
 * "[(x)]" a data store, "[[x]]" a subprocess, "[/x/]" a document. A single
 * round bracket is not among them: "f(x)" and "検品(全数)" are names.
 */
const MERMAID_SHAPES: readonly { readonly open: string; readonly close: string; readonly shape: NodeType }[] = [
  { open: "([", close: "])", shape: "start" },
  { open: "((", close: "))", shape: "end" },
  { open: "[(", close: ")]", shape: "datastore" },
  { open: "[[", close: "]]", shape: "subprocess" },
  { open: "[/", close: "/]", shape: "document" },
  { open: "{{", close: "}}", shape: "decision" },
  { open: "[", close: "]", shape: "normal" },
  { open: "{", close: "}", shape: "decision" },
];
/** A Mermaid node's id: ASCII, right before its opening bracket */
const MERMAID_ID = /^([A-Za-z_][A-Za-z0-9_]*)([[{(].*)$/;

/**
 * A shape of another notation in a step's name (DD-083): a whole name in
 * braces, a whole name in square brackets (also inside a start or an end,
 * as Mermaid's "([Start])" gives), or Mermaid's node with its id. Braces
 * are a list written on one line (DD-116) only where every part between
 * their commas is a step with the alias of a lane, "{ B: Pick, B: Pack }";
 * anything else in braces is a decision written as Mermaid writes it,
 * "{Paid, shipped?}" and "{1,000 yen or more?}" among them.
 *
 * @param label - The step's name
 * @param type - The step's shape
 * @param aliases - The lanes' aliases (without them, braces are never a list)
 * @returns What was found, and the name to write in its place (inside the shape for a start or an end), or null
 */
function otherShape(label: string, type: string, aliases: ReadonlySet<string> = new Set()): { found: OtherShape; text: string } | null {
  const square = /^\[([^[\]]+)\]$/.exec(label);
  if (square && square[1].trim() !== "" && (type === "start" || type === "end")) {
    const name = square[1].trim();
    return { found: { form: "bracketed", shape: type as NodeType, written: SHAPE_FORMS[type](name) }, text: name };
  }
  if (type !== "normal") return null;
  if (square && square[1].trim() !== "") {
    const name = square[1].trim();
    return { found: { form: "square", name }, text: name };
  }
  const braces = /^\{\{([^{}]+)\}\}$|^\{([^{}]+)\}$/.exec(label);
  const members = braces ? (braces[1] ?? braces[2]).split(LIST_COMMA).map((m) => m.trim()).filter((m) => m !== "") : [];
  if (members.length > 1 && members.every((m) => aliases.has(LIST_MEMBER.exec(m)?.[1] ?? ""))) return { found: { form: "list", members }, text: label };
  if (braces) {
    const name = (braces[1] ?? braces[2]).trim();
    if (name !== "") return { found: { form: "braces", name }, text: `<${name}>` };
  }
  const node = MERMAID_ID.exec(label);
  if (!node) return null;
  const [, id, rest] = node;
  for (const { open, close, shape } of MERMAID_SHAPES) {
    if (!rest.startsWith(open) || !rest.endsWith(close)) continue;
    const name = rest.slice(open.length, rest.length - close.length).trim();
    // Brackets of its own kind inside are something else: "a[0] and b[1]"
    if (name === "" || Array.from(open + close).some((c) => name.includes(c))) return null;
    const written = SHAPE_FORMS[shape](name);
    return { found: { form: "mermaid", id, shape, written }, text: written };
  }
  return null;
}

/**
 * Whether a name written in place of a step's name (inside its shape for a
 * start or an end) parses as one step and no longer holds a shape of another
 * notation: the condition of a fix for {@link otherShape}
 */
function resolves(text: string, type: string): boolean {
  // One step alone on its line always parses
  const probe = parse(`X = x\nX: ${type === "normal" ? text : SHAPE_FORMS[type](text)}`);
  return shapeMeant(probe.nodes[0].label) === null && otherShape(probe.nodes[0].label, probe.nodes[0].type) === null;
}

/** The commas that JSON, YAML, and Mermaid put between the members of a list, in half and full width (DD-116) */
const LIST_COMMA = /[,，、]/;
/** A member of a list written on one line: the alias of a lane, a colon, and a name (DD-116) */
const LIST_MEMBER = /^([A-Za-z_][A-Za-z0-9_]*)\s*[:：]\s*\S/;
/** A comma or a semicolon at the end of a name, with the spaces before it (DD-116) */
const TRAILING_MARK = /\s*([,，、;；])$/;

/**
 * A comma or a semicolon at the end of a step's name (DD-116): a member of a
 * list written as JSON writes it, `B: Pick,`, or a step ended as a statement
 * of Mermaid, `B;`.
 *
 * @returns The mark, and the name without it, or null
 */
function trailingMark(label: string): { mark: string; name: string } | null {
  const found = TRAILING_MARK.exec(label);
  // The end of a character reference, "&amp;", is no mark
  if (!found || (found[1] === ";" && /&#?\w+;$/.test(label))) return null;
  const name = label.slice(0, found.index);
  return name.trim() === "" ? null : { mark: found[1], name };
}

/** Whether a name holds what was meant as syntax (the looks-like findings): its own fix comes first */
function meantAsSyntax(label: string, type: string): boolean {
  return trailingMark(label) !== null || ARROW_IN_NAME.test(label) || LABEL_IN_PIPES.test(label) || WIDE_ALIAS.test(label) || shapeMeant(label) !== null || otherShape(label, type) !== null;
}

/** Shapes that may end a flow without an arrow out */
const MAY_END = new Set(["end", "datastore", "document", "subprocess", "message"]);
/** Shapes that may start a flow without an arrow in */
const MAY_START = new Set(["start", "datastore", "document", "timer", "message"]);

/**
 * The key under which names count as the same: Unicode compatibility
 * form (full-width and half-width letters, digits, and spaces become one),
 * runs of spaces as one, and no case.
 */
function sameNameKey(label: string): string {
  return label.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * Letters of one script that look like letters of another (DD-068): Cyrillic
 * and Greek capitals and a few small letters like Latin ones, the katakana
 * "he" like the hiragana, and kanji like katakana (入力 typed as 入カ)
 */
const LOOK_ALIKES: Readonly<Record<string, string>> = Object.fromEntries(
  [
    ["АВЕКМНОРСТХУІЈЅ", "ABEKMHOPCTXYIJS"],
    ["аеорсухіјѕ", "aeopcyxijs"],
    ["ΑΒΕΖΗΙΚΜΝΟΡΤΥΧο", "ABEZHIKMNOPTYXo"],
    ["ヘベペ", "へべぺ"],
    ["力口二八工夕卜", "カロニハエタト"],
  ].flatMap(([from, to]) => Array.from(from, (c, i) => [c, Array.from(to)[i]]))
);
/** Characters nobody sees: format characters (a zero-width space, a soft hyphen) and variation selectors */
const INVISIBLE = /[\p{Cf}\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/gu;
/** Dashes that look like a hyphen; the long vowel mark too where it follows no kana (typed for "-" with the input method on) */
const DASH_LIKE = /[\u2010-\u2015\u2212]|(?<![\u3041-\u30ff])ー/g;

/**
 * The key under which names look the same (DD-068): as {@link sameNameKey},
 * and without invisible characters, with one kind of dash, and with
 * look-alike letters as one.
 */
function lookAlikeKey(label: string): string {
  const plain = label.normalize("NFKC").replace(INVISIBLE, "").replace(DASH_LIKE, "-");
  return sameNameKey(Array.from(plain, (c) => LOOK_ALIKES[c] ?? c).join(""));
}

/** Names of at least this many characters count as one when they differ only in voicing marks */
const VOICING_MIN = 5;
/** Particles of one hiragana (as in wrap.ts): after a kanji they are no okurigana */
const PARTICLES = "はがをにへとでものやか";

/**
 * The key under which names are one name spelled two ways (DD-068):
 * - the long vowel mark at the end of a katakana word of four characters or
 *   more (サーバー and サーバ, as JIS Z 8301 leaves it out);
 * - okurigana, one or two hiragana after a kanji that are not a particle
 *   (受け付け, 受付け, and 受付);
 * - voicing marks in a name of five characters or more (バックアップ and
 *   パックアップ: the marks are easy to miss on a screen);
 * - a doubled letter (Shipping and Shiping).
 */
function variantKey(label: string): string {
  const spelled = lookAlikeKey(label)
    // The long vowel mark that ends a katakana word of four characters or more
    // (looking three back from each mark: reading every run to its end took the square of its length, DD-073)
    .replace(/(?<=[ァ-ヺー]{3})ー(?![ァ-ヺー])/g, "")
    .replace(/(?<=[\u4e00-\u9fff々])[ぁ-ゖ]{1,2}(?![ぁ-ゖ])/g, (kana) => (kana.length === 1 && PARTICLES.includes(kana) ? kana : ""))
    .replace(/([a-z])\1+/g, "$1");
  // Short words differ in a voicing mark and are two words (パス and バス)
  if (Array.from(spelled).length < VOICING_MIN) return spelled;
  return spelled.normalize("NFD").replace(/[\u3099\u309A]/g, "").normalize("NFC");
}

/** Names of at least this many characters count as one when two neighbors changed places (not "form" and "from") */
const SWAP_MIN = 6;

/** Whether two names differ only in two neighbors that have changed places (Recieve and Receive). */
function swapped(a: string, b: string): boolean {
  if (a.length !== b.length || a === b) return false;
  const [x, y] = [Array.from(a), Array.from(b)];
  if (x.length < SWAP_MIN) return false;
  const i = x.findIndex((c, k) => c !== y[k]);
  return i + 1 < x.length && x[i] === y[i + 1] && x[i + 1] === y[i] && x.slice(i + 2).join("") === y.slice(i + 2).join("");
}

/**
 * Phases whose names look the same and are not (DD-075), as the names of
 * steps do (see {@link lookAlikeKey}).
 *
 * @param phases - The phases of a diagram
 * @returns Groups of two or more names, in source order
 */
function similarPhases(phases: readonly { readonly name: string }[]): string[][] {
  const groups = new Map<string, string[]>();
  for (const { name } of phases) groups.set(lookAlikeKey(name), [...(groups.get(lookAlikeKey(name)) ?? []), name]);
  return [...groups.values()].filter((names) => names.length > 1);
}

/** A line of the source for a message, at most 40 characters of it: its end or its beginning */
function shortened(line: string, end: boolean): string {
  const chars = Array.from(line.trim());
  if (chars.length <= 40) return chars.join("");
  return end ? `…${chars.slice(-39).join("")}` : `${chars.slice(0, 39).join("")}…`;
}

/**
 * The "#" of a comment that holds an arrow, written against the word after
 * it (DD-084), or against the arrow where no word stands before that.
 */
function joinedHash(line: string, { hash, arrow }: NonNullable<ReturnType<typeof arrowInComment>>): string {
  const rest = line.slice(hash + 1, arrow).trim() || line.slice(arrow);
  return shortened(line[hash] + rest.split(/\s/)[0], false);
}

/** One arrow of a line, as `arrowsIn` gives it */
type LineArrow = ReturnType<typeof arrowsIn>[number];

/**
 * Whether an arrow of a line stands between a step on it and the step
 * written next: before it on the same line, or at the end of a line that
 * goes on with it (DD-128).
 */
function standsBetween(arrow: LineArrow, m: WrittenRef, next: WrittenRef, broken: readonly BrokenArrow[]): boolean {
  if (arrow.start < m.endColumn - 1) return false;
  return arrow.end <= next.column - 1 || broken.some((b) => b.line === m.line && b.start === arrow.start && b.next === next.line);
}

/**
 * Where an arrow between two steps is written (DD-083): on a line where the
 * two steps stand next to each other, or at the end of a line that goes on
 * with the second (DD-128), the first arrow between them that `wanted` takes.
 *
 * @param lines - The lines of the source
 * @param refs - Every place a step is written, by its name or by its id alone (DD-130)
 * @param broken - The arrows at the ends of lines that go on
 * @param from - ID of the step the arrow leaves
 * @param to - ID of the step it leads to
 * @param wanted - Whether an arrow of the line is the one looked for
 * @returns The 1-indexed line and column of the arrow, and the arrow itself, or undefined
 */
function arrowBetween(
  lines: readonly string[],
  refs: readonly WrittenRef[],
  broken: readonly BrokenArrow[],
  from: string,
  to: string,
  wanted: (arrow: LineArrow, text: string) => boolean
): { line: number; column: number; arrow: LineArrow } | undefined {
  for (const [k, m] of refs.entries()) {
    const next = refs[k + 1];
    if (m.id !== from || next?.id !== to) continue;
    const text = lines[m.line - 1];
    const arrow = arrowsIn(text).find((a) => standsBetween(a, m, next, broken) && wanted(a, text));
    if (arrow) return { line: m.line, column: arrow.start + 1, arrow };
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
function repeatedAnswers(result: ParseResult): RepeatedAnswer[] {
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

/**
 * Loops that nothing leaves (DD-085): groups of two steps or more that lead
 * to each other in a circle and from which no arrow leads to a step outside
 * the group. The groups are found as by Tarjan's algorithm for strongly
 * connected components, without recursion; only those that nothing leaves
 * are exact, and only those are kept.
 *
 * @param ids - IDs of the steps, in source order
 * @param arrows - The arrows, each from its first step to its second
 * @returns The loops in the order of their first steps, each in source order
 */
function closedLoops(ids: readonly string[], arrows: readonly { readonly from: string; readonly to: string }[]): string[][] {
  const next = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const a of arrows) next.get(a.from)!.push(a.to);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const component = new Map<string, number>();
  const groups: string[][] = [];
  for (const root of ids) {
    if (index.has(root)) continue;
    const work: { id: string; edge: number }[] = [{ id: root, edge: 0 }];
    index.set(root, index.size);
    low.set(root, index.get(root)!);
    stack.push(root);
    while (work.length > 0) {
      const top = work[work.length - 1];
      const out = next.get(top.id)!;
      if (top.edge < out.length) {
        const to = out[top.edge++];
        if (!index.has(to)) {
          index.set(to, index.size);
          low.set(to, index.get(to)!);
          stack.push(to);
          work.push({ id: to, edge: 0 });
        } else {
          // Also into a group found already (Tarjan asks for steps still on the stack): that may join groups
          // that have an arrow out anyway, through this one, and never takes a step into a loop that nothing leaves
          low.set(top.id, Math.min(low.get(top.id)!, index.get(to)!));
        }
        continue;
      }
      work.pop();
      if (work.length > 0) {
        const parent = work[work.length - 1].id;
        low.set(parent, Math.min(low.get(parent)!, low.get(top.id)!));
      }
      if (low.get(top.id) !== index.get(top.id)) continue;
      const group: string[] = [];
      let id: string;
      do {
        id = stack.pop()!;
        component.set(id, groups.length);
        group.push(id);
      } while (id !== top.id);
      groups.push(group);
    }
  }
  const order = new Map(ids.map((id, i) => [id, i]));
  return groups
    .filter((group, k) => group.length > 1 && group.every((id) => next.get(id)!.every((to) => component.get(to) === k)))
    .map((group) => group.sort((a, b) => order.get(a)! - order.get(b)!))
    .sort((a, b) => order.get(a[0])! - order.get(b[0])!);
}

/**
 * Checks a diagram for likely mistakes. Parse errors are thrown as by
 * `parse`; everything here parses but probably does not mean what was
 * meant.
 *
 * - warning `similar-names`: names in one lane that differ only in
 *   character width, spaces, or case ("DR1 部品揃い" and "DR1　部品揃い"), or
 *   only in characters that look the same: an invisible character, another
 *   dash, a letter of another script (DD-068)
 * - note `variant-names`: names in one lane that look like one name spelled
 *   two ways: サーバー and サーバ, 受け付け and 受付, バックアップ and
 *   パックアップ, Shipping and Shiping, Recieve and Receive (DD-068)
 * - warning `empty-lane`: a lane without steps
 * - warning `empty-phase`: a phase without steps (DD-075), which is not
 *   drawn: every step written below its line is written first under
 *   another phase, and belongs there
 * - warning `similar-phases`: phases whose names look the same and are not,
 *   so the second does not go on with the first
 * - warning `looks-like-arrow`, `looks-like-label`, `looks-like-shape`,
 *   `looks-like-lane`: a name that holds what was meant as syntax (DD-065):
 *   "受付 -> B: 出荷" is one step, "|yes| Next" is a step and no label,
 *   "（開始）" is a plain step, "Ａ: 受付" names no lane; and the forms of
 *   other notations (DD-083): "<--" and a bare "--",
 *   "==", or "..." before a lane, "{Paid?}", "[Start]", and Mermaid's node
 *   with its id, "Check[Check stock]"; a lane named like the rest of an arrow
 *   ("C => S: Order" defines lane C named "> S: Order") and a step named like a
 *   lane, written without one ("--> S") (DD-084); a name that ends in a comma
 *   or a semicolon ("B: Pick," in a list, as JSON writes it) and steps in
 *   braces between commas on one line ("{ B: Pick, B: Pack }"), which are one
 *   step and no list (DD-116)
 * - warning `looks-like-step`: an arrow labeled like a step of a defined lane,
 *   "S: Ship <-- W: Pick --> C: Done" or "S: Receive -- W: Pick --> C: Done"
 *   (DD-084)
 * - warning `unindented-line`: a line that begins in the first column and goes
 *   on with a statement whose line ends with an arrow (DD-128): it reads like a
 *   statement of its own, below one that was cut after its arrow
 * - note `arrow-in-comment`: a comment after content on its line that holds an
 *   arrow, "A: Ticket # 42 --> B: Fix" (DD-084); never a line that is a comment
 *   from its start
 * - note `no-way-in` / `no-way-out`: a step that nothing leads to (not a
 *   start, data store, or document) or that leads nowhere (not an end,
 *   data store, document, or subprocess); a decision whose only lines out
 *   are lines without a head leads nowhere as well (DD-092)
 * - note `unlabeled-branch`: an arrow out of a decision without a label,
 *   other than a line without a head (DD-083)
 * - note `single-branch`: a decision with one arrow out, other than lines
 *   without a head (DD-085); it gets no `unlabeled-branch` as well
 * - note `closed-loop`: steps that lead to each other in a circle that no
 *   arrow leaves (DD-085)
 * - note `repeated-answer`: arrows out of a decision with one answer, or
 *   answers that differ only in case, width, or spaces, to different steps
 *   or written two ways (DD-109); arrows that differ only in their line are one
 * - note `missing-id`: steps without an id in a text with an `ids` line, all in
 *   one finding, and note `low-ids-line`: a number on that line below the
 *   highest id of the text (DD-130). Two steps whose names look the same and
 *   that have two ids are `similar-names`, as they are without ids
 * - note `lane-swap`, only with the option `laneSwap` (DD-132): two
 *   neighbouring lanes whose swap leaves fewer crossings of arrows
 *
 * @param source - DSL source text
 * @param options - Language of the findings and the parse errors (DD-106), and whether to look for a swap of lanes
 * @returns Findings, warnings first, then in source order
 * @throws SwimlaneProcessingError for parse errors, and for a diagram over the `limits` in `laneSwap`
 * @throws RangeError for a locale other than "en" and "ja", or a wrong `laneSwap`
 */
export function checkDiagram(source: string, options: CheckOptions = {}): CheckFinding[] {
  return findingsWithFixes(source, options).map(({ finding }) => finding);
}

/** A finding with the ways to resolve it, made and tried when they are asked for */
interface FoundWithFixes {
  readonly finding: CheckFinding;
  readonly fixes: () => CheckFix[];
}

/**
 * {@link checkDiagram}, each finding with its fixes (DD-070, DD-086): the rule
 * that finds a mistake hands what it found to the maker of the fix
 * ({@link fixMakers}), so that nothing is looked for twice, and a finding
 * whose fixes nobody asks for costs nothing more. Internal: the command
 * line's `check --json` uses it; the public API is `checkFixes`.
 *
 * @internal
 * @param source - DSL source text
 * @param options - As for `checkDiagram`
 * @param asked - The one finding whose fixes are wanted ({@link checkFixes}): then nothing is drawn, and a
 *   swap of lanes is the one of that finding, by its place
 * @returns The findings of `checkDiagram(source, options)`, in the same order
 * @throws SwimlaneProcessingError for parse errors, and for a diagram over the `limits` in `laneSwap`
 * @throws RangeError for a locale other than "en" and "ja", or a wrong `laneSwap`
 */
export function findingsWithFixes(source: string, options: CheckOptions = {}, asked?: CheckFinding): FoundWithFixes[] {
  options = stated(options);
  const w = checkWording(options.locale);
  const swapOptions = laneSwapOptions(options.laneSwap);
  const reading = readSource(source, options);
  const { result, locations, broken, refs } = reading;
  /** Where a node is first mentioned, for the position of a finding */
  const nodeAt = new Map(locations.nodes.map((n) => [n.id, { line: n.line, column: n.column }]));
  const laneAt = new Map(locations.lanes.map((l) => [l.alias, { line: l.line, column: l.column }]));
  const laneName = new Map(result.lanes.map((l) => [l.alias, l.displayName]));
  const found: FoundWithFixes[] = [];
  const fix = fixMakers(source, reading, options.locale);
  /** Adds a finding; of the fixes proposed for it, those whose source still parses are given */
  const add = (severity: CheckFinding["severity"]) => (kind: CheckKind, message: string, at: Place | undefined, nodes: readonly string[], fixes: () => CheckFix[] = () => []): void => {
    // Of the place only what a finding declares: a rule may pass one that holds more
    found.push({ finding: { severity, kind, message, ...(at && { line: at.line, column: at.column }), nodes }, fixes: () => fixes().filter(({ edits }) => fix.tried(edits) !== null) });
  };
  const [warn, note] = [add("warning"), add("note")];

  /**
   * Steps of one lane under one key, in source order; a step across lanes
   * (DD-124) is a step of each lane it covers, and the same steps found in
   * two of its lanes are one finding
   */
  const grouped = (key: (label: string) => string): { lane: string; nodes: typeof result.nodes }[] => {
    const groups = new Map<string, { lane: string; nodes: typeof result.nodes }>();
    for (const node of result.nodes) {
      for (const lane of node.lanes ?? [node.lane]) {
        const k = `${lane}:${key(node.label)}`;
        groups.set(k, { lane, nodes: [...(groups.get(k)?.nodes ?? []), node] });
      }
    }
    const seen = new Set<string>();
    return [...groups.values()].filter((g) => {
      const ids = g.nodes.map((n) => n.id).join("\n");
      if (g.nodes.length < 2 || seen.has(ids)) return false;
      seen.add(ids);
      return true;
    });
  };
  const quoted = (nodes: typeof result.nodes): string => w.names(nodes.map((n) => n.label));
  for (const { lane, nodes } of grouped(lookAlikeKey)) {
    const width = new Set(nodes.map((n) => sameNameKey(n.label))).size === 1;
    warn("similar-names", w.similarNames(quoted(nodes), lane, width, nodes.length), nodeAt.get(nodes[1].id), nodes.map((n) => n.id), () => fix.oneName(nodes, true));
  }
  // One name spelled two ways (DD-068): steps that are not already the same to the eye
  const variants = grouped(variantKey).map(({ lane, nodes }) => ({ lane, nodes: nodes.filter((n, i) => nodes.findIndex((o) => lookAlikeKey(o.label) === lookAlikeKey(n.label)) === i) }));
  // and names in which two neighbors changed places
  for (const { lane, nodes } of grouped((label) => Array.from(lookAlikeKey(label)).sort().join(""))) {
    nodes.forEach((a, i) => {
      for (const b of nodes.slice(i + 1)) if (swapped(lookAlikeKey(a.label), lookAlikeKey(b.label))) variants.push({ lane, nodes: [a, b] });
    });
  }
  for (const { lane, nodes } of variants) {
    if (nodes.length < 2) continue;
    note("variant-names", w.variantNames(quoted(nodes), lane, nodes.length), nodeAt.get(nodes[1].id), nodes.map((n) => n.id), () => fix.oneName(nodes, false));
  }

  const aliases = new Set(result.lanes.map((l) => l.alias));
  // A line with "=>" read as a lane (DD-084): before "empty-lane", which the same lane often gets
  for (const lane of result.lanes) {
    const arrow = ARROW_LANE.exec(lane.displayName);
    if (!arrow || !aliases.has(arrow[2])) continue;
    const [, written, to, rest] = arrow;
    warn("looks-like-arrow", w.arrowLane(lane.alias, lane.displayName, written, to, rest), laneAt.get(lane.alias), []);
  }

  result.lanes.forEach((lane, index) => {
    // A step across lanes is in every lane it covers
    if (result.nodes.some((n) => n.lane === lane.alias || n.lanes?.includes(lane.alias))) return;
    warn("empty-lane", w.emptyLane(lane.alias, lane.displayName), laneAt.get(lane.alias), [], () => fix.withoutLane(index));
  });

  // Phases (DD-075): one that holds no step, and names that look the same
  const phaseAt = (name: string): Place | undefined => {
    const first = locations.phases.find((p) => p.name === name);
    return first && { line: first.line, column: first.column };
  };
  for (const phase of result.phases ?? []) {
    if (result.nodes.some((n) => n.phase === phase.name)) continue;
    // The steps written under its lines, which belong to where they are written first
    const lines = locations.phases.map((p, i) => ({ ...p, end: locations.phases[i + 1]?.line ?? Infinity })).filter((p) => p.name === phase.name);
    const below = new Set(refs.filter((m) => lines.some((p) => m.line > p.line && m.line < p.end)).map((m) => m.id));
    warn("empty-phase", w.emptyPhase(phase.name, below.size > 0), phaseAt(phase.name), [...below], () => fix.withoutPhase(phase.name));
  }
  for (const names of similarPhases(result.phases ?? [])) {
    const width = new Set(names.map(sameNameKey)).size === 1;
    warn("similar-phases", w.similarPhases(w.names(names), width, names.length), phaseAt(names[1]), [], () => fix.onePhaseName(names));
  }

  /** Steps written with their lane somewhere: a name like an alias is then meant (DD-084) */
  const laneWritten = new Set(locations.mentions.filter((m) => m.laneWritten).map((m) => m.id));
  /** A step named like a lane and written without one (DD-084): its loose end gets no fix of its own */
  const namedLikeLane = (node: Step): boolean => aliases.has(node.label) && !laneWritten.has(node.id);
  for (const node of result.nodes) {
    const looksLike = (what: "arrow" | "label" | "lane" | "shape", message: string, fixes?: () => CheckFix[]): void => warn(`looks-like-${what}`, message, nodeAt.get(node.id), [node.id], fixes);
    const step = w.step(node.label, lanesOf(node));
    const arrowsInName = [...node.label.matchAll(new RegExp(ARROW_IN_NAME.source, "g"))].filter((m) => aliases.has(m[2]));
    if (arrowsInName.length > 0) {
      const [arrow] = arrowsInName;
      // "ーー＞" is read as an arrow (the parser, DD-065), but not right after kana
      const kana = WIDE_ARROW_AFTER_KANA.test(arrow[1]);
      const nearest = nearestArrow(arrow[1]);
      const or: ArrowOr = nearest === "---" ? "arrow" : /^(?:={2,}|\.{2,})$/.test(arrow[1]) ? "line" : null;
      looksLike(
        "arrow",
        kana ? w.arrowAfterKana(step) : BACK_ARROW.test(arrow[1]) ? w.backArrow(step, arrow[1], turnedRound(node, arrow).turned) : w.otherArrow(step, arrow[1], nearest, or),
        () => fix.arrowsInName(node, arrowsInName)
      );
    }
    const label = LABEL_IN_PIPES.exec(node.label);
    if (label) looksLike("label", w.pipeLabel(step, label[1].trim()), () => fix.labelInArrow(node, label));
    const wide = WIDE_ALIAS.exec(node.label);
    if (wide && aliases.has(wide[1].normalize("NFKC"))) looksLike("lane", w.wideAlias(step, wide[1].normalize("NFKC")), () => fix.halfWidthAlias(node, wide));
    if (namedLikeLane(node)) looksLike("lane", w.laneNamed(step, node.lane, node.label));
    const meant = node.type === "normal" ? shapeMeant(node.label) : null;
    if (meant) looksLike("shape", w.wideShape(step, w.shape[meant.shape], meant.written), () => fix.halfWidthBrackets(node, meant.written));
    const other = meant ? null : otherShape(node.label, node.type, aliases);
    if (other) looksLike("shape", w.otherShape(step, other.found), () => fix.otherShape(node, other, aliases));
    const mark = trailingMark(node.label);
    if (mark) looksLike("shape", w.trailingMark(step, mark.mark, mark.name), () => fix.withoutMark(node, mark.mark));
  }

  const lines = sourceLines(source);
  const nodeById = new Map(result.nodes.map((n) => [n.id, n]));
  /** How many findings of a source are warnings: an edit that is offered only where it leaves no new one */
  const warnings = (list: readonly CheckFinding[]): number => list.filter((f) => f.severity === "warning").length;
  /** Whether the check of the source after an edit passes `wanted`, which gets its findings and the warnings of the source as it is */
  const checkedAfter = (edit: SourceEdit, wanted: (after: readonly CheckFinding[], before: number) => boolean): boolean =>
    fix.tried([edit]) !== null && wanted(checkDiagram(applyEdits(source, [edit]), { locale: options.locale }), warnings(found.map((f) => f.finding)));
  // A label that reads like a step (DD-084): "S: Ship <-- W: Pick --> C: Done", "S: Receive -- W: Pick --> C: Done"
  for (const edge of result.edges) {
    const step = edge.label === null ? null : STEP_LABEL.exec(edge.label);
    if (!step || !aliases.has(step[1])) continue;
    const [from, to] = [nodeById.get(edge.from)!, nodeById.get(edge.to)!];
    const arrow = ARROW_OF[edge.line ?? "solid"];
    const [fromStep, toStep] = [w.step(from.label, lanesOf(from)), w.step(to.label, lanesOf(to))];
    const message =
      edge.heads === "both"
        ? w.stepLabelBoth(fromStep, toStep, edge.label!, `${edge.label} ${arrow} ${lanesOf(from)}: ${from.label}`, `${edge.label} ${arrow} ${lanesOf(to)}: ${to.label}`)
        : w.stepLabelOne(fromStep, toStep, edge.label!, arrow.slice(0, 2), `${lanesOf(from)}: ${from.label} ${arrow} ${edge.label} ${edge.heads === "none" ? "---" : arrow} ${lanesOf(to)}: ${to.label}`);
    const place = arrowBetween(lines, refs, broken, edge.from, edge.to, (a) => a.label === edge.label);
    const at = place ? { line: place.line, column: place.column } : nodeAt.get(edge.from)!;
    // Certainly right only where the finding goes and nothing new is warned about (a step written twice, a name like another)
    const certain = (edit: SourceEdit): boolean =>
      checkedAfter(edit, (after, before) => warnings(after) < before && !after.some((f) => f.kind === "looks-like-step" && f.message === message));
    warn("looks-like-step", message, at, [edge.from, edge.to], () => fix.stepBetween(at, place ? lines[place.line - 1].slice(place.arrow.start, place.arrow.end) : "", certain));
  }

  /** The arrows of the flow, one way each whatever their heads: lines without a head are none (DD-085) */
  const arrows = result.edges.filter((e) => e.heads !== "none");
  const hasIn = new Set<string>();
  const hasOut = new Set<string>();
  for (const e of result.edges) {
    if (e.from === e.to) continue;
    hasOut.add(e.from);
    hasIn.add(e.to);
  }
  // A decision with one way out (DD-085): one with none stays a loose end
  const single = new Set(result.nodes.filter((n) => n.type === "decision" && hasOut.has(n.id) && arrows.filter((e) => e.from === n.id).length === 1).map((n) => n.id));
  for (const id of single) {
    const node = nodeById.get(id)!;
    note("single-branch", w.singleBranch(node.label, node.lane), nodeAt.get(id), [id]);
  }

  // A decision's arrow without a label (DD-083): at the line where it is written, when one line holds both steps
  for (const edge of result.edges) {
    const from = nodeById.get(edge.from)!;
    if (from.type !== "decision" || edge.label !== null || edge.heads === "none" || single.has(from.id)) continue;
    const to = nodeById.get(edge.to)!;
    const place = arrowBetween(lines, refs, broken, edge.from, edge.to, (a, text) => a.label === null && !text.slice(a.start, a.end).endsWith("---"));
    note("unlabeled-branch", w.unlabeledBranch(from.label, from.lane, w.step(to.label, lanesOf(to))), place ?? nodeAt.get(edge.from), [edge.from, edge.to]);
  }

  // One answer on several arrows of a decision (DD-109): at the second arrow
  for (const { decision: id, ways } of repeatedAnswers(result)) {
    const to = [...new Set(ways.map((way) => way.to))];
    const place = arrowBetween(lines, refs, broken, id, ways[1].to, (a) => a.label === ways[1].label);
    const decision = nodeById.get(id)!;
    const at = place ? { line: place.line, column: place.column } : nodeAt.get(id)!;
    const message = w.repeatedAnswer(
      decision.label,
      decision.lane,
      [...new Set(ways.map((way) => way.label))],
      ways.length,
      to.map((step) => w.step(nodeById.get(step)!.label, lanesOf(nodeById.get(step)!))),
      to.length === 1
    );
    // Only answers written two ways to one step
    note("repeated-answer", message, at, [id, ...to], () => (to.length === 1 ? fix.oneAnswer(id, to[0], ways.map((way) => way.label)) : []));
  }

  // A line in the first column that goes on with the statement above (DD-128)
  for (const b of broken) {
    const line = lines[b.next - 1];
    if (/^\s/.test(line)) continue;
    const after = refs.findIndex((m) => m.line >= b.next);
    const message = w.unindented(shortened(lines[b.line - 1].slice(0, b.end), true), shortened(line, false));
    warn("unindented-line", message, { line: b.next, column: 1 }, [...new Set([refs[after - 1].id, refs[after].id])], () => fix.indented(b.next));
  }

  // An arrow behind a "#" (DD-084): at the "#", with the step before it
  const lastOnLine = new Map(refs.map((m) => [m.line, m.id]));
  lines.forEach((line, i) => {
    const comment = arrowInComment(line);
    if (!comment) return;
    const step = lastOnLine.get(i + 1);
    const at = { line: i + 1, column: comment.hash + 1 };
    const joined = joinedHash(line, comment);
    // Only where it gives an arrow back and nothing new is warned about
    const givesBack = (edit: SourceEdit): boolean => (fix.tried([edit])?.edges.length ?? 0) > result.edges.length && checkedAfter(edit, (after, before) => warnings(after) <= before);
    note("arrow-in-comment", w.arrowInComment(shortened(line.slice(comment.hash), false), joined), at, step === undefined ? [] : [step], () => (step === undefined ? [] : fix.joinedHash(step, at, joined, givesBack)));
  });

  // A loop that nothing leaves (DD-085): at the step of the loop written first
  for (const loop of closedLoops(result.nodes.map((n) => n.id), arrows)) {
    const named = loop.slice(0, 3).map((id) => w.step(nodeById.get(id)!.label, lanesOf(nodeById.get(id)!)));
    note("closed-loop", w.closedLoop(named, loop.length - named.length), nodeAt.get(loop[0]), loop);
  }

  for (const node of result.nodes) {
    const where = w.where(node.label, lanesOf(node), (node.lanes ?? [node.lane]).map((l) => laneName.get(l)!).join("+"));
    const mark = (end: boolean) => (): CheckFix[] => (node.type === "normal" && !meantAsSyntax(node.label, node.type) && !namedLikeLane(node) ? fix.marked(node, end) : []);
    if (!hasIn.has(node.id) && !MAY_START.has(node.type)) note("no-way-in", w.noWayIn(where), nodeAt.get(node.id), [node.id], mark(false));
    if (!hasOut.has(node.id) && !MAY_END.has(node.type)) note("no-way-out", w.noWayOut(where), nodeAt.get(node.id), [node.id], mark(true));
    // A decision whose lines out all lack a head (DD-092): no answer
    else if (node.type === "decision" && !arrows.some((e) => e.from === node.id)) note("no-way-out", w.decisionNoWayOut(node.label, node.lane), nodeAt.get(node.id), [node.id]);
  }

  // A text with ids (DD-130): the steps without one, together at the first of them, and a number on the line that is behind
  if (locations.ids) {
    const without = result.nodes.filter((n) => n.idNumber === undefined);
    if (without.length > 0) {
      const named = without.slice(0, 3).map((n) => w.step(n.label, lanesOf(n)));
      note("missing-id", w.missingId(named, without.length - named.length), nodeAt.get(without[0].id), without.map((n) => n.id), () => fix.nextIds(without));
    }
    const { line, column, endColumn, highest = Infinity } = locations.ids;
    const last = result.nodes.reduce((max, n) => Math.max(max, n.idNumber ?? 0), 0);
    if (last > highest) note("low-ids-line", w.lowIdsLine(highest, last), { line, column }, [], () => fix.raisedIds({ line, column, endLine: line, endColumn, text: `ids ${last}` }, last));
  }

  // The one swap of neighbouring lanes with the fewest crossings (DD-132): it draws, so only when asked for
  const swap = !asked && swapOptions && suggestLaneSwap(result, swapOptions);
  if (swap) {
    const [first, second] = swap.lanes;
    note("lane-swap", w.laneSwap(laneName.get(first)!, laneName.get(second)!, swap), laneAt.get(first), [], () => fix.swappedLanes(result.lanes.findIndex((l) => l.alias === first)));
  } else if (asked?.kind === "lane-swap") {
    note("lane-swap", asked.message, { line: asked.line, column: asked.column }, [], () => fix.swappedLanes(locations.lanes.findIndex((l) => l.line === asked.line && l.column === asked.column)));
  }

  const rank = (f: CheckFinding): number => (f.severity === "warning" ? 0 : 1);
  return found
    .map((f, i) => ({ f, i }))
    .sort((a, b) => rank(a.f.finding) - rank(b.f.finding) || (a.f.finding.line ?? 0) - (b.f.finding.line ?? 0) || a.i - b.i)
    .map(({ f }) => f);
}

/**
 * The name of a phase as it stands in its line: the text after "phase" up
 * to an inline comment or the end of the line, without the spaces after it.
 */
function writtenPhase(rest: string): string {
  const comment = /\s[#＃](\s|$)/.exec(rest);
  return (comment ? rest.slice(0, comment.index) : rest).trimEnd();
}

/**
 * Ways to resolve one finding of {@link checkDiagram} (DD-070), as edits of
 * the source: the other spelling for names written two ways, the nearest
 * arrow for one of another notation (an arrow that points back turned
 * round, DD-083), the label inside the arrow, half-width brackets and
 * aliases, the shape of this DSL for one of another notation, the head of an
 * arrow whose label reads like a step (DD-084), a start or
 * end shape for a loose end, two blanks before a line that goes on with the
 * one above (DD-128), a "#" written against the next word where that gives an
 * arrow back (DD-084), the removal
 * of a lane or a phase without steps, one spelling for phases whose
 * names look the same, and two lanes that change places (DD-132). A fix is offered only when the edited
 * source still parses; a finding may have several fixes (one per
 * spelling), or none. A spelling that makes steps of several phases one
 * is not offered where that leaves a phase without steps (DD-101).
 *
 * @param source - The source the finding was found in
 * @param finding - One finding of `checkDiagram(source)`, in the same language as `options`
 * @param options - Language of the titles of the fixes and the parse errors (DD-106)
 * @returns The fixes, the likeliest first
 * @throws SwimlaneProcessingError for parse errors
 * @throws RangeError for a locale other than "en" and "ja", or a wrong `laneSwap`
 */
export function checkFixes(source: string, finding: CheckFinding, options: CheckOptions = {}): CheckFix[] {
  const { kind, line, column, message } = finding;
  const nodes = JSON.stringify(finding.nodes);
  // The finding may be a copy (from JSON): the rules run again, and the same one is found by its kind, place, and steps
  const same = findingsWithFixes(source, options, finding).filter(({ finding: f }) => f.kind === kind && f.line === line && f.column === column && JSON.stringify(f.nodes) === nodes);
  return (same.find(({ finding: f }) => f.message === message) ?? same[0])?.fixes() ?? [];
}

/** A place in the source, 1-indexed, as a finding gives it */
type Place = Pick<CheckFinding, "line" | "column">;
/** A step of the diagram */
type Step = ParseResult["nodes"][number];

/** A step's name turned round at an arrow that points back (DD-083): what stands before the arrow, and the statement that says the rest */
function turnedRound(node: Step, arrow: RegExpExecArray): { before: string; turned: string } {
  const before = node.label.slice(0, arrow.index).trim();
  return { before, turned: `${node.label.slice(arrow.index + arrow[1].length).trim()} ${nearestArrow(arrow[1])} ${lanesOf(node)}: ${before}` };
}

/**
 * What makes the fixes of one source (DD-070): a function for each kind of
 * mistake, which gets what its rule found and gives the edits. Nothing is
 * prepared before a fix is asked for.
 *
 * @param source - The source the findings are found in
 * @param reading - The same source as read
 * @param locale - Language of the titles
 */
function fixMakers(source: string, { result, locations: places, broken, refs }: SourceReading, locale: Locale | undefined) {
  const w = checkWording(locale).fix;
  const lines = sourceLines(source);
  /** Every step is written somewhere: its mentions in the order written */
  const mentionsOf = ({ id }: Step): NodeMention[] => places.mentions.filter((m) => m.id === id);
  /** At how many places a step is written, by name or id */
  const placesOf = (id: string): number => refs.filter((ref) => ref.id === id).length;
  /** Whether some place writes a step by the id alone (DD-130): it goes with the name, and an edit that makes more of the name than a name would miss it */
  const byId = ({ id }: Step): boolean => refs.some((ref) => ref.nameless && ref.id === id);
  /** The name as written at a mention, and an edit that replaces it or a part of it */
  const written = (m: NodeMention): string => (lines[m.line - 1] ?? "").slice(m.nameColumn - 1, m.nameEndColumn - 1);
  const inName = (m: NodeMention, from: number, to: number, text: string): SourceEdit => ({ line: m.line, column: m.nameColumn + from, endLine: m.line, endColumn: m.nameColumn + to, text });
  const wholeName = (m: NodeMention, text: string): SourceEdit => inName(m, 0, m.nameEndColumn - m.nameColumn, text);
  /** An edit that takes a whole line out, with its line end when one follows */
  const withoutLine = (line: number): SourceEdit =>
    line < lines.length ? { line, column: 1, endLine: line + 1, endColumn: 1, text: "" } : { line, column: 1, endLine: line, endColumn: lines[line - 1].length + 1, text: "" };
  /** What begins a new line after a mention: the source's line end, and the blanks its line begins with */
  const newLine = (m: NodeMention): string => (source.includes("\r\n") ? "\r\n" : "\n") + /^\s*/.exec(lines[m.line - 1])![0];

  /** The diagram after edits, or null where the source does not parse any more */
  const tried = (edits: readonly SourceEdit[]): ParseResult | null => {
    try {
      return parse(applyEdits(source, edits));
    } catch {
      return null;
    }
  };
  /** Whether edits leave a phase without steps that had some (DD-101) */
  const emptiesPhase = (edits: readonly SourceEdit[]): boolean => {
    const after = tried(edits);
    const held = new Set(after?.nodes.map((n) => n.phase));
    return after !== null && result.nodes.some((n) => n.phase !== undefined && !held.has(n.phase));
  };

  /**
   * The arrow of a name that points back turned round (DD-083), only where
   * that is certainly right: the one arrow of a step written once, last on
   * its line, whose rest is one step; the arrow goes on a line of its own below
   */
  const turnedArrow = (node: Step, arrows: readonly RegExpExecArray[]): CheckFix[] => {
    const [m] = mentionsOf(node);
    if (arrows.length !== 1 || placesOf(node.id) !== 1 || !/^\s*(?:[#＃](?:\s.*)?)?$/.test(lines[m.line - 1].slice(m.nameEndColumn - 1))) return [];
    const { before, turned } = turnedRound(node, arrows[0]);
    const edits = [wholeName(m, `${before}${newLine(m)}${turned}`)];
    // At most the one turned round is new (it may be there already); inside a list, the members' arrows would be too.
    // The arrows as they were have the step under its own name
    const renamed = (id: string): string => (id === node.id ? `${node.lane}:${before}` : id);
    const known = new Set(result.edges.map((e) => `${renamed(e.from)}>${renamed(e.to)}`));
    const fixed = tried(edits);
    return fixed && fixed.edges.filter((e) => !known.has(`${e.from}>${e.to}`)).length <= 1 ? [{ title: w.turnArrow(turned), edits, preferred: true }] : [];
  };

  return {
    tried,

    /** One fix per spelling of steps whose names look the same: every other spelling becomes this one */
    oneName(nodes: readonly Step[], sameToTheEye: boolean): CheckFix[] {
      const counts = nodes.map((n) => placesOf(n.id));
      const most = Math.max(...counts);
      const phases = new Set(nodes.map((n) => n.phase)).size;
      return nodes
        .flatMap((kept, i): CheckFix[] => {
          const edits = nodes.filter((other) => other !== kept).flatMap((other) => mentionsOf(other).map((m) => wholeName(m, kept.label)));
          // The spelling written most often is very likely the one meant
          const preferred = sameToTheEye && counts[i] === most && counts.filter((c) => c === most).length === 1;
          // Steps of several phases become one, of the phase where it is written first: not where that empties a phase
          if (phases > 1 && emptiesPhase(edits)) return [];
          return [{ title: w.spelling(kept.label, mentionsOf(kept)[0].line), edits, ...(preferred ? { preferred: true as const } : {}) }];
        })
        .sort((a, b) => Number(b.preferred ?? false) - Number(a.preferred ?? false));
    },

    /** The lane out, with its place in the line of its group (DD-076): the alias and a comma, or the line of a group of this lane alone */
    withoutLane(index: number): CheckFix[] {
      const { alias, displayName } = result.lanes[index];
      const edits = [withoutLine(places.lanes[index].line)];
      for (const group of places.groups) {
        const k = group.lanes.findIndex((l) => l.alias === alias);
        if (k < 0) continue;
        if (group.lanes.length === 1) {
          edits.push(withoutLine(group.line));
          continue;
        }
        const end = (at: number): number => group.lanes[at].column + group.lanes[at].alias.length;
        const [column, endColumn] = k + 1 < group.lanes.length ? [group.lanes[k].column, group.lanes[k + 1].column] : [end(k - 1), end(k)];
        edits.push({ line: group.line, column, endLine: group.line, endColumn, text: "" });
      }
      return [{ title: w.removeLane(alias, displayName), edits }];
    },

    /** Every line of a phase out: it may be written several times */
    withoutPhase: (name: string): CheckFix[] => [{ title: w.removePhase(name), edits: places.phases.filter((p) => p.name === name).map((p) => withoutLine(p.line)) }],

    /** One fix per spelling of phases whose names look the same: the lines of the others take it */
    onePhaseName: (names: readonly string[]): CheckFix[] =>
      names.map((kept) => ({
        title: w.spelling(kept, places.phases.find((p) => p.name === kept)!.line),
        edits: places.phases
          .filter((p) => p.name !== kept && names.includes(p.name))
          .map((p): SourceEdit => {
            // The name as written: from the first character after "phase" to the end of the line's content
            const text = lines[p.line - 1];
            const start = p.column - 1 + "phase".length + (/^\s*/.exec(text.slice(p.column - 1 + "phase".length))?.[0].length ?? 0);
            return { line: p.line, column: start + 1, endLine: p.line, endColumn: start + 1 + writtenPhase(text.slice(start)).length, text: kept };
          }),
      })),

    /** The nearest arrows of this DSL for those in a name, or the one that points back turned round */
    arrowsInName(node: Step, arrows: readonly RegExpExecArray[]): CheckFix[] {
      if (arrows.some((a) => BACK_ARROW.test(a[1]))) return turnedArrow(node, arrows);
      if (byId(node)) return [];
      const other = arrows.find((a) => !WIDE_ARROW_AFTER_KANA.test(a[1]))?.[1];
      const edits = mentionsOf(node).flatMap((m) =>
        arrows.map((arrow) => {
          const end = arrow.index + arrow[1].length;
          // The parser reads the arrow after kana once a space stands before it
          if (WIDE_ARROW_AFTER_KANA.test(arrow[1])) return inName(m, end - 3, end - 3, " ");
          const before = arrow.index > 0 && !/\s/.test(node.label[arrow.index - 1]) ? " " : "";
          const after = /\s/.test(node.label[end]) ? "" : " ";
          return inName(m, arrow.index, end, `${before}${nearestArrow(arrow[1])}${after}`);
        })
      );
      return [{ title: other ? w.nearestArrow(nearestArrow(other), other) : w.spaceBeforeArrow, edits, preferred: true }];
    },

    /** The label between pipes at the start of a name inside the arrow before it, at every place the step is written, or not at all */
    labelInArrow(node: Step, pipes: RegExpExecArray): CheckFix[] {
      if (byId(node)) return [];
      const label = pipes[1].trim();
      const length = pipes[0].length + /^\s*/.exec(node.label.slice(pipes[0].length))![0].length;
      const edits: SourceEdit[] = [];
      for (const m of mentionsOf(node)) {
        const own = lines[m.line - 1] ?? "";
        // The arrow that ends right before the reference, when it has no label yet: at the end of the
        // line that goes on with it, when the reference begins its own (DD-128)
        const above = own.slice(0, m.column - 1).trim() === "" ? broken.find((b) => b.next === m.line) : undefined;
        const at = above?.line ?? m.line;
        const line = lines[at - 1] ?? "";
        const arrow = above ?? arrowsIn(line).find((a) => a.end <= m.column - 1 && line.slice(a.end, m.column - 1).trim() === "");
        if (!arrow || arrow.label !== null) return [];
        // "--" and ">" take the label and one more "--" between them: -->, ..>, ==>, and --- alike
        const dashes = line.slice(arrow.end - 3, arrow.end - 1);
        // The pipes go; a space stays between the arrow and the step
        const gap = !above && arrow.end === m.column - 1 ? " " : "";
        edits.push({ line: at, column: arrow.end, endLine: at, endColumn: arrow.end, text: `${label}${dashes}` }, inName(m, 0, length, gap));
      }
      return [{ title: w.labelInArrow(label), edits, preferred: true }];
    },

    /** A lane's alias in half width, only where the name is all there is: after a lane or inside a shape it would stay a name */
    halfWidthAlias(node: Step, wide: RegExpExecArray): CheckFix[] {
      const alias = wide[1].normalize("NFKC");
      const mentions = mentionsOf(node);
      if (mentions.some((m) => m.nameColumn !== m.column)) return [];
      return [{ title: w.halfWidthAlias(alias), edits: mentions.map((m) => inName(m, 0, wide[0].length, `${alias}:`)), preferred: true }];
    },

    halfWidthBrackets: (node: Step, text: string): CheckFix[] => [{ title: w.halfWidthBrackets(text), edits: mentionsOf(node).map((m) => wholeName(m, text)), preferred: true }],

    /** The shape or the list of this DSL for one of another notation */
    otherShape(node: Step, { found, text }: NonNullable<ReturnType<typeof otherShape>>, aliases: ReadonlySet<string>): CheckFix[] {
      if (found.form !== "list") {
        if (!resolves(text, node.type)) return [];
        return [{ title: w.writeShape(node.type === "normal" ? text : SHAPE_FORMS[node.type](text)), edits: mentionsOf(node).map((m) => wholeName(m, text)), preferred: true }];
      }
      // A list where it is written (DD-116): { ends its line, a member on each line, } begins the next.
      // Written twice, the other place stays a step in braces between commas, and the list is not offered
      const [m] = mentionsOf(node);
      const edits = [wholeName(m, `{${found.members.map((member) => `${newLine(m)}  ${member}`).join("")}${newLine(m)}}`)];
      const resolved = tried(edits)?.nodes.every((n) => otherShape(n.label, n.type, aliases)?.found.form !== "list");
      return resolved ? [{ title: w.writeList(found.members.length), edits, preferred: true }] : [];
    },

    /** The mark goes wherever the step is written (DD-116): the name without it is the one meant */
    withoutMark(node: Step, mark: string): CheckFix[] {
      const edits = mentionsOf(node).flatMap((m) => {
        const name = written(m);
        const at = TRAILING_MARK.exec(name);
        return at ? [inName(m, at.index, name.length, "")] : [];
      });
      return edits.length > 0 ? [{ title: w.removeMark(mark), edits, preferred: true }] : [];
    },

    /** A step between two arrows for one read as a label: the beginning of the arrow takes the head of its kind, "-- W: Pick -->" becomes "--> W: Pick -->" */
    stepBetween({ line, column }: Required<Place>, drawn: string, certain: (edit: SourceEdit) => boolean): CheckFix[] {
      // One way and with a head
      if (drawn.startsWith("<") || drawn.endsWith("---")) return [];
      const edit: SourceEdit = { line, column: column + 2, endLine: line, endColumn: column + 2, text: ">" };
      return certain(edit) ? [{ title: w.stepBetween(`${drawn.slice(0, 2)}>`, drawn.slice(2, -3).trim()), edits: [edit], preferred: true }] : [];
    },

    /** One fix per spelling of an answer, that every arrow from the decision to the step takes (DD-109) */
    oneAnswer: (decision: string, to: string, answers: readonly string[]): CheckFix[] =>
      [...new Set(answers)].flatMap((kept): CheckFix[] => {
        const edits: SourceEdit[] = [];
        refs.forEach((m, k) => {
          const next = refs[k + 1];
          if (m.id !== decision || next?.id !== to) return;
          const text = lines[m.line - 1];
          for (const a of arrowsIn(text)) {
            if (!standsBetween(a, m, next, broken) || a.label === null || a.label === kept || !answers.includes(a.label)) continue;
            const written = text.slice(a.start, a.end);
            const open = (written.startsWith("<") ? 1 : 0) + 2;
            const inner = written.slice(open, written.length - 3);
            const column = a.start + open + inner.length - inner.trimStart().length + 1;
            edits.push({ line: m.line, column, endLine: m.line, endColumn: column + inner.trim().length, text: kept });
          }
        });
        // Only where the edits leave every arrow of the group with that answer
        const after = edits.length > 0 ? tried(edits) : null;
        return after && !repeatedAnswers(after).some((g) => g.decision === decision && g.ways.some((way) => way.label === kept)) ? [{ title: w.oneAnswer(kept), edits }] : [];
      }),

    /** Not a preferred fix: the line may as well be a statement of its own, below one that was cut */
    indented: (line: number): CheckFix[] => [{ title: w.indent, edits: [{ line, column: 1, endLine: line, endColumn: 1, text: "  " }] }],

    /**
     * The step before the "#" takes the text into its name: only where it is written nowhere else, and its line does not
     * go on with the next one. Not a preferred fix: the comment may be one
     */
    joinedHash(step: string, { line, column }: Required<Place>, joined: string, givesBack: (edit: SourceEdit) => boolean): CheckFix[] {
      if (placesOf(step) !== 1 || broken.some((b) => b.line === line)) return [];
      const blanks = /^\s*/.exec(lines[line - 1].slice(column))![0].length;
      const edit: SourceEdit = { line, column: column + 1, endLine: line, endColumn: column + blanks + 1, text: "" };
      return givesBack(edit) ? [{ title: w.joinHash(joined), edits: [edit] }] : [];
    },

    /** Ids as `suiren ids --add` writes them, but for the steps with an id, whose places stay as they are */
    nextIds(without: readonly Step[]): CheckFix[] {
      const ids = new Set(without.map((n) => n.id));
      const kept = new Set(refs.flatMap((ref) => (ids.has(ref.id) ? [] : [`${ref.line}:${ref.column}`])));
      try {
        return [{ title: w.giveIds(without.length), edits: idEdits(source, "add", { locale }).edits.filter((e) => !kept.has(`${e.line}:${e.column}`)) }];
      } catch {
        // No number is left
        return [];
      }
    },

    raisedIds: (edit: SourceEdit, highest: number): CheckFix[] => [{ title: w.raiseIds(highest), edits: [edit] }],

    /** Two neighbouring definitions change places from the alias to the end of the line, comments on it included (DD-132) */
    swappedLanes(at: number): CheckFix[] {
      const [first, second] = [places.lanes[at], places.lanes[at + 1]];
      if (at <= 0 || !second) return [];
      const rest = (place: typeof first): string => lines[place.line - 1].slice(place.column - 1);
      const inPlaceOf = (place: typeof first, text: string): SourceEdit => ({ line: place.line, column: place.column, endLine: place.line, endColumn: lines[place.line - 1].length + 1, text });
      const edits = [inPlaceOf(first, rest(second)), inPlaceOf(second, rest(first))];
      // A comment on a line above either, below the lane before, may tell of one lane and would then stand at the other
      if (lines.slice(places.lanes[at - 1].line, second.line - 1).some((line) => /^\s*[#＃]/.test(line))) return [];
      // Only where the diagram is as it is but for the two lanes: a step or a group written between the two
      // definitions may be an error then, or read as something else
      if (JSON.stringify(tried(edits)) !== JSON.stringify(swappedLanes(result, at))) return [];
      return [{ title: w.swapLanes(result.lanes[at].displayName, result.lanes[at + 1].displayName), edits }];
    },

    /** A step with a loose end as a start or an end. A shape written once applies everywhere: the first mention takes it */
    marked(node: Step, end: boolean): CheckFix[] {
      const [first] = mentionsOf(node);
      const [open, close] = end ? ["((", "))"] : ["(", ")"];
      return [{ title: w.mark(node.label, end, `${open}${node.label}${close}`), edits: [wholeName(first, `${open}${written(first)}${close}`)] }];
    },
  };
}
