/**
 * The words of the check (check.ts) in English and in Japanese (DD-106,
 * DD-149): every finding and every title of a fix.
 */

import type { Locale, NodeType } from "./types.js";
import { inLanguage } from "./options.js";

/** How the turned arrow of a finding may also be written */
export type ArrowOr = "arrow" | "line" | null;

/**
 * A shape of another notation in a step's name, as a finding tells it: what
 * the check finds in a name (checknames.ts) and hands to `otherShape`. It is
 * said here alone, so that a form which the check finds has its words
 */
export type ShapeSaid =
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

/** A count before a swap of two lanes and after it */
interface Counts {
  readonly before: number;
  readonly after: number;
}

/** What a swap of two lanes changes, as `laneSwap` is handed it */
export interface SwapSaid {
  readonly crossings: Counts;
  readonly lanesPassed: Counts;
}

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
  otherShape: (step: string, found: ShapeSaid): string => {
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
  laneSwap: (first: string, second: string, { crossings, lanesPassed }: SwapSaid) =>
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

export type CheckWording = typeof EN;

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
export function checkWording(locale: Locale = "en"): CheckWording {
  return inLanguage(EN, JA, locale);
}
