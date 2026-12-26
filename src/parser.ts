/**
 * DSL parser for swimlane diagrams.
 * Converts text-based DSL to structured graph data.
 */

import type { ArrowHeads, Lane, LaneGroup, LegendEntry, LineStyle, Mode, Node, Edge, ParseResult, Phase, NodeMention, NodeType, Orientation, SourceLocations, Locale } from "./types.js";
import { SwimlaneProcessingError } from "./types.js";
import { inLanguage, stated } from "./options.js";
import { sourceLines } from "./utils.js";

/** Options of {@link parse} and {@link locate}. */
export interface ParseOptions {
  /** Language of the error messages and their hints (default "en", DD-106); names and code from the source stay as written */
  readonly locale?: Locale;
}

/** What the first line names twice */
type HeaderWord = "orientation" | "numbered" | "mode";
/** Which way out an unknown word on the first line gets */
type HeaderWay = "rows" | "columns" | null;
/** The other notations whose first line gets a hint (DD-083) */
type OtherNotation = "flowchart" | "sequence" | "state" | "plantuml";

/** What stands after a line that ends with an arrow where the next step should (DD-128) */
type AfterArrow = { readonly kind: "blank" } | { readonly kind: "end" } | { readonly kind: "other"; readonly text: string };

/**
 * The messages of the parser in one language (DD-106): every error and
 * every hint has a text in each, so that no message is added in one alone
 */
const EN = {
  listBraceEnd: "A list's '{' must end its line",
  listBraceStart: "A list's '}' must start its line",
  missingNode: "Missing node before or after an arrow",
  arrowFirst: "Missing node before an arrow: no line begins with an arrow (to go on with the line above, put the arrow at the end of that line)",
  /** An arrow at the end of a line without a step after it on the next (DD-128) */
  arrowLast: (arrow: string, then: AfterArrow) =>
    `Missing node after '${arrow}': a line that ends with an arrow goes on with the next line, ${
      then.kind === "end" ? "and the text ends here" : then.kind === "blank" ? "and that line is blank" : `and the next line begins with no step: '${then.text}'`
    } (write the next step there: LANE: Node Name)`,
  /** The same on a member of a list, which is one line */
  arrowLastInList: (arrow: string) =>
    `Missing node after '${arrow}': a member of a list does not go on with the next line, which is a member of its own (write the member's steps on one line; an arrow out of every member stands after '}')`,
  invalidReference: (text: string, wideAlias: boolean, hint: string | null) =>
    `Invalid node reference '${text}' (${hint ?? `expected 'LANE: Node Name'${wideAlias ? ", the lane's alias in half-width letters" : ""}`})`,
  undefinedLane: (alias: string, text: string) => `Undefined lane alias '${alias}' in node '${text}'`,
  twoShapes: (step: string, first: NodeType, second: NodeType) => `Node '${step}' is used as both ${first} and ${second}`,
  arrowAfterList: "Expected an arrow after '}'",
  emptyList: "Empty list: write one step per line between '{' and '}'",
  headerTwice: (what: HeaderWord) => `The first line names ${what === "orientation" ? "the orientation" : what === "numbered" ? "'numbered'" : "the mode"} twice`,
  nestedList: "Lists cannot be nested",
  onlyStepsInList: "Only steps can be listed between '{' and '}'",
  listLane: "The first member of a list that no step leads into must name its lane (LANE: Node Name)",
  legendArrow: (token: string) => `Invalid legend arrow '${token}' (use -->, ..>, ==>, ---, or one of them with < in front)`,
  titleText: "Expected the text of the title after 'title' (title Text)",
  titleTwice: (line: number) => `A diagram has one title; it is written on line ${line} already`,
  phaseName: "Expected a name after 'phase' (phase Name)",
  groupLane: (alias: string) => `Undefined lane alias '${alias}' in a group (define the lane above the group line)`,
  groupTwice: (alias: string) => `Lane '${alias}' is written twice in the group`,
  groupOther: (alias: string, group: string) => `Lane '${alias}' is in the group '${group}' already; a lane can be in one group`,
  groupGap: (group: string, between: string, before: string, after: string) =>
    `The lanes of group '${group}' are not next to each other: '${between}' stands between '${before}' and '${after}' (define the lanes of a group in a row)`,
  groupAliases: "Expected the aliases of lanes, separated by commas, after 'group' (group A, B = Name)",
  noteEquals: "Expected '=' and the text of the note after the step (note LANE: Step = Text)",
  noteText: "Expected the text of the note after '=' (note LANE: Step = Text)",
  noteAlone: "Expected a step and its note after 'note' (note LANE: Step = Text)",
  markAlone: "Expected a step after 'mark' (mark LANE: Step)",
  linkTarget: (target: string) => `Unsupported link target '${target}' (use a relative path, http(s), or mailto)`,
  linkTwice: (step: string, link: string) => `Node '${step}' already links to '${link}'`,
  duplicateLane: (alias: string, arrow: string | undefined) =>
    `Duplicate lane alias '${alias}'${arrow ? ` ('=${arrow}' is no arrow; an arrow is '-->' between two steps, each with its lane: '${alias}: Order --> S: Receive')` : ""}`,
  closeWithoutList: "'}' without an open list",
  twoPhases: (step: string, first: string, second: string) => `Node '${step}' stands alone under two phases ('${first}' and '${second}'); it can belong to one`,
  laneAlias: (alias: string, name: string) =>
    `Invalid lane alias '${alias}': an alias takes half-width letters, digits, and '_' and starts with no digit (write 'S = ${name}' and then 'S: Node Name')`,
  invalidSyntax: (line: string, hint: string | null) => `Invalid syntax: '${line}'${hint ? ` (${hint})` : ""}`,
  listNotClosed: "List is not closed: end it with a line starting with '}'",
  noLanes: "No lane definitions found",
  barText: (step: string, note: boolean) => `Node '${step}' is a fork/join bar, which ${note ? "shows no note" : "cannot be marked"}`,
  spanTwice: (alias: string) => `Lane '${alias}' is written twice in the lanes of the step`,
  /** A step across lanes in a shape that cannot lie across lanes */
  spanShape: (step: string, shape: NodeType) =>
    `Node '${step}' is a ${shape} and cannot lie across lanes (a step across lanes is a plain step, a subprocess, a data store or a document)`,
  /** A step across lanes written elsewhere with only some of its lanes, or with another set that shares a lane */
  spanLanes: (step: string, first: string, firstLine: number, here: string) =>
    `Step '${step}' is written across '${first}' on line ${firstLine} and with '${here}' here; write all its lanes here too ('${first}: ${step}'), or give one of the two steps another name`,
  /** An `ids` line with something else than one number behind the word (DD-130) */
  idsNumber: (text: string) => `Invalid line 'ids ${text}': write 'ids' alone, or 'ids 21' with the highest id given so far (1 to 6 half-width digits, no leading zero)`,
  idsTwice: (line: number) => `The 'ids' line is written on line ${line} already`,
  idsPlace: "The 'ids' line must stand before the first step",
  /** "@" with no number of an id behind it: a word, a leading zero, a space */
  idNumber: (text: string) =>
    `Invalid id in '${text}': an id is a number of 1 to 6 half-width digits without a leading zero, with no space around '@', and with ': Node Name' or nothing behind it ('LANE@5: Node Name', '@5: Node Name', '@5'); words are not allowed`,
  /** An id that no place gives a name; `range` the lowest and the highest id in use, or null */
  idUnknown: (id: number, range: readonly [number, number] | null) =>
    `No step has the id @${id}. ${range ? `Ids in use: ${range[0] === range[1] ? `@${range[0]}` : `@${range[0]} to @${range[1]}`}. ` : ""}Write its name here: 'LANE@${id}: Node Name'`,
  idTwoSteps: (id: number, first: string, firstLine: number, here: string, line: number) =>
    `The id @${id} is '${first}' on line ${firstLine} and '${here}' on line ${line}: a step that was renamed has its new name in both places, and another step has another id`,
  idTwoIds: (step: string, first: number, firstLine: number, here: number, line: number) =>
    `Step '${step}' has the id @${first} on line ${firstLine} and the id @${here} on line ${line}; a step has one id`,
  /** "SM: @5" or "SM: @pay": a name that begins with "@" */
  idAsName: (text: string, lane: string, name: string, id: number | null) =>
    `'${text}' is a name that begins with '@'${id === null ? "; an id is a number" : `; write '@${id}' alone for the step with that id`}. A step with this name has an id before the colon: '${lane}@7: ${name}'`,
  /** "SM@5": lanes and an id without a name */
  idNoName: (text: string, id: number) => `'${text}' has a lane and an id but no name: write '@${id}' alone, or '${text}: Node Name'`,
  /** "@5: Name" where no lane is carried over */
  idNoLane: (text: string, id: number, name: string) => `'${text}' has no lane: no step with a lane stands before it to take the lane from (write 'LANE@${id}: ${name}')`,
  /** The hints of {@link syntaxHint}, without their parentheses */
  hint: {
    fence: "a code fence belongs to Markdown; a .swim file holds the diagram alone, without the fence",
    headerPlace: "'swimlane' and its words stand on the first line, with only comments before it",
    headerWords: (words: readonly string[], way: HeaderWay) =>
      `the first line takes ${words.join(", ")} after 'swimlane'${
        way === "rows" ? "; for lanes as rows write 'swimlane horizontal'" : way === "columns" ? "; lanes as columns, with the flow downward, are the default: 'swimlane' alone" : ""
      }`,
    otherHeader: (notation: OtherNotation) =>
      `this is the first line of ${
        { flowchart: "a Mermaid flowchart", sequence: "a Mermaid sequence diagram", state: "a Mermaid state diagram", plantuml: "PlantUML" }[notation]
      }; a suiren diagram begins with 'swimlane' or with its lanes, 'S = Sales'`,
    lane: (alias: string, name: string) => `a lane is defined as '${alias} = ${name}', and its steps are written '${alias}: Step'`,
    end: "'end' closes a subgraph of Mermaid; a lane is defined as 'S = Sales' and needs no end",
    comment: "a comment begins with '#'",
    arrow: "an arrow is '-->' between two steps, each with its lane: 'C: Order --> S: Receive'",
    ids: "'@5' is the id of a step, and ids are read below a line 'ids', which stands before the first step",
  },
};

type ParseWording = typeof EN;

/** The shapes as the Japanese messages name them */
const SHAPE_JA: Readonly<Record<NodeType, string>> = {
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
};

const JA: ParseWording = {
  listBraceEnd: "リストの「{」は行の末尾に書いてください",
  listBraceStart: "リストの「}」は行の先頭に書いてください",
  missingNode: "矢印の前か後ろにステップがありません",
  arrowFirst: "矢印の前にステップがありません。行を矢印で始めることはできません（上の行の続きを書くには、矢印を上の行の末尾に書きます）",
  arrowLast: (arrow, then) =>
    `「${arrow}」の後にステップがありません。矢印で終わる行は次の行に続きますが、${
      then.kind === "end" ? "ここで文が終わっています" : then.kind === "blank" ? "次の行が空です" : `次の行「${then.text}」はステップで始まっていません`
    }（次のステップを「別名: ステップ名」と書いてください）`,
  arrowLastInList: (arrow) =>
    `「${arrow}」の後にステップがありません。リストの項目は次の行に続きません。次の行は別の項目です（項目の中のステップは 1 行に書き、すべての項目から出る矢印は「}」の後に書きます）`,
  invalidReference: (text, wideAlias, hint) => `ステップの書き方が正しくありません：「${text}」（${hint ?? `「別名: ステップ名」と書きます${wideAlias ? "。レーンの別名は半角英字で書きます" : ""}`}）`,
  undefinedLane: (alias, text) => `ステップ「${text}」のレーンの別名「${alias}」は定義されていません`,
  twoShapes: (step, first, second) => `ステップ「${step}」が${SHAPE_JA[first]}と${SHAPE_JA[second]}の両方の形で書かれています`,
  arrowAfterList: "「}」の後には矢印を書いてください",
  emptyList: "リストが空です。「{」と「}」の間に、1 行に 1 つずつステップを書いてください",
  headerTwice: (what) => `1 行目で${what === "orientation" ? "向き" : what === "numbered" ? "「numbered」" : "モード"}を 2 回指定しています`,
  nestedList: "リストは入れ子にできません",
  onlyStepsInList: "「{」と「}」の間に書けるのはステップだけです",
  listLane: "前にステップのないリストでは、最初の項目にレーンを書いてください（「別名: ステップ名」）",
  legendArrow: (token) => `凡例の矢印「${token}」が正しくありません（「-->」「..>」「==>」「---」か、その前に「<」を付けたものを使います）`,
  titleText: "「title」の後にタイトルを書いてください（「title タイトル」）",
  titleTwice: (line) => `タイトルは 1 つだけです。すでに ${line} 行目に書かれています`,
  phaseName: "「phase」の後に名前を書いてください（「phase 名前」）",
  groupLane: (alias) => `グループのレーンの別名「${alias}」は定義されていません（グループの行より上でレーンを定義してください）`,
  groupTwice: (alias) => `レーン「${alias}」がグループに 2 回書かれています`,
  groupOther: (alias, group) => `レーン「${alias}」はすでにグループ「${group}」に入っています。レーンは 1 つのグループにしか入れません`,
  groupGap: (group, between, before, after) =>
    `グループ「${group}」のレーンが隣り合っていません。「${before}」と「${after}」の間に「${between}」があります（グループのレーンは続けて定義してください）`,
  groupAliases: "「group」の後にレーンの別名をカンマ区切りで書いてください（「group A, B = 名前」）",
  noteEquals: "ステップの後に「=」と注記の文を書いてください（「note 別名: ステップ = 文」）",
  noteText: "「=」の後に注記の文を書いてください（「note 別名: ステップ = 文」）",
  noteAlone: "「note」の後にステップと注記の文を書いてください（「note 別名: ステップ = 文」）",
  markAlone: "「mark」の後にステップを書いてください（「mark 別名: ステップ」）",
  linkTarget: (target) => `リンク先「${target}」には対応していません（相対パス、http(s)、mailto を使います）`,
  linkTwice: (step, link) => `ステップ「${step}」はすでに「${link}」にリンクしています`,
  duplicateLane: (alias, arrow) =>
    `レーンの別名「${alias}」が重複しています${arrow ? `（「=${arrow}」は矢印ではありません。矢印は、レーン付きの 2 つのステップの間に「-->」と書きます。例：「${alias}: 注文 --> S: 受付」）` : ""}`,
  closeWithoutList: "「}」に対応する「{」がありません",
  twoPhases: (step, first, second) => `ステップ「${step}」が 2 つのフェーズ（「${first}」と「${second}」）の下に単独で書かれています。属するフェーズは 1 つだけです`,
  laneAlias: (alias, name) =>
    `レーンの別名「${alias}」が正しくありません。別名には半角の英字・数字・「_」を使い、数字では始めません（「S = ${name}」と書き、ステップは「S: ステップ名」と書きます）`,
  invalidSyntax: (line, hint) => `書き方が正しくありません：「${line}」${hint ? `（${hint}）` : ""}`,
  listNotClosed: "リストが閉じていません。「}」で始まる行で閉じてください",
  noLanes: "レーンが定義されていません",
  barText: (step, note) => `ステップ「${step}」は並列の開始・合流なので、${note ? "注記は表示されません" : "強調できません"}`,
  spanTwice: (alias) => `レーン「${alias}」がステップのレーンに 2 回書かれています`,
  spanShape: (step, shape) =>
    `ステップ「${step}」は${SHAPE_JA[shape]}なので、複数のレーンにまたがれません（またがれるのは普通のステップ、サブプロセス、データストア、帳票です）`,
  spanLanes: (step, first, firstLine, here) =>
    `ステップ「${step}」は ${firstLine} 行目で「${first}」にまたがって書かれていますが、ここでは「${here}」と書かれています。ここにも「${first}: ${step}」とすべてのレーンを書くか、2 つのステップの一方に別の名前を付けてください`,
  idsNumber: (text) => `「ids ${text}」の書き方が正しくありません。「ids」だけを書くか、これまでに付けた最大の id を添えて「ids 21」のように書いてください（半角数字 1〜6 桁、先頭に 0 は付けません）`,
  idsTwice: (line) => `「ids」の行はすでに ${line} 行目に書かれています`,
  idsPlace: "「ids」の行は最初のステップより前に書いてください",
  idNumber: (text) =>
    `「${text}」の id が正しくありません。id は半角数字 1〜6 桁で、先頭に 0 は付けません。「@」の前後に空白は入れず、後ろには「: ステップ名」だけを書けます（「別名@5: ステップ名」「@5: ステップ名」「@5」）。言葉は使えません`,
  idUnknown: (id, range) =>
    `id が @${id} のステップはありません。${range ? `使われている id は ${range[0] === range[1] ? `@${range[0]}` : `@${range[0]}〜@${range[1]}`} です。` : ""}ここに名前を書いてください（「別名@${id}: ステップ名」）`,
  idTwoSteps: (id, first, firstLine, here, line) =>
    `id @${id} が ${firstLine} 行目では「${first}」、${line} 行目では「${here}」です。名前を変えたのなら両方を新しい名前にし、別のステップなら別の id を付けてください`,
  idTwoIds: (step, first, firstLine, here, line) => `ステップ「${step}」の id が ${firstLine} 行目では @${first}、${line} 行目では @${here} です。1 つのステップの id は 1 つだけです`,
  idAsName: (text, lane, name, id) =>
    `「${text}」は「@」で始まる名前です。${id === null ? "id は数字です。" : `その id のステップを指すには「@${id}」だけを書きます。`}この名前のステップは、コロンの前に id を付けて書きます（「${lane}@7: ${name}」）`,
  idNoName: (text, id) => `「${text}」にはレーンと id がありますが、名前がありません。「@${id}」だけを書くか、「${text}: ステップ名」と書いてください`,
  idNoLane: (text, id, name) => `「${text}」のレーンがわかりません。レーンを引き継げるステップが前にありません（「別名@${id}: ${name}」と書いてください）`,
  hint: {
    fence: "コードフェンスは Markdown のものです。.swim ファイルには、フェンスを付けずに図だけを書きます",
    headerPlace: "「swimlane」とその語は 1 行目に書きます。その前に書けるのはコメントだけです",
    headerWords: (words, way) =>
      `1 行目の「swimlane」の後に書けるのは${words.map((w) => `「${w}」`).join("、")}です${
        way === "rows" ? "。レーンを横に並べるには「swimlane horizontal」と書きます" : way === "columns" ? "。レーンを縦に並べて上から下へ流れる図が既定なので、「swimlane」だけで構いません" : ""
      }`,
    otherHeader: (notation) =>
      `これは${
        { flowchart: " Mermaid のフローチャート", sequence: " Mermaid のシーケンス図", state: " Mermaid の状態遷移図", plantuml: " PlantUML " }[notation]
      }の 1 行目です。suiren の図は「swimlane」か、レーンの定義（「S = 営業」）で始まります`,
    lane: (alias, name) => `レーンは「${alias} = ${name}」と定義し、そのステップは「${alias}: ステップ」と書きます`,
    end: "「end」は Mermaid のサブグラフを閉じる語です。レーンは「S = 営業」と定義し、end は要りません",
    comment: "コメントは「#」で始めます",
    arrow: "矢印は、レーン付きの 2 つのステップの間に「-->」と書きます。例：「C: 注文 --> S: 受付」",
    ids: "「@5」はステップの id です。id を使うには、最初のステップより前に「ids」だけの行を書いてください",
  },
};

/** The messages for a language ({@link inLanguage}) */
function parseWording(locale: Locale = "en"): ParseWording {
  return inLanguage(EN, JA, locale);
}

// Regex patterns for parsing
const ALIAS = "[A-Za-z_][A-Za-z0-9_]*";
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
const ID_REST_PATTERN = new RegExp(`^(${ID_NUMBER})(?:\\s*[:：]\\s*(.+))?$`);
/** The start of a line that has an id in a text without an `ids` line: "@5", "SM@5:" */
const ID_LIKE_PATTERN = new RegExp(`^(?:[@＠]${ID_NUMBER}(?![0-9])|${ALIAS}(?:\\s*[+＋]\\s*${ALIAS})*[@＠]${ID_NUMBER}\\s*[:：])`);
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
 * ":" is a lane's alias like any other
 */
const GROUP_PATTERN = new RegExp(`^group\\s+((?:${ALIAS})(?:\\s*[,，、]\\s*(?:${ALIAS}))*)\\s*[=＝]\\s*(.+)$`);
/**
 * A note or mark line (DD-078, DD-080): "note ALIAS: Name = Text",
 * "mark ALIAS: Name". The word before "=" or ":" (or alone) is a lane's
 * alias like any other
 */
const STEP_KEYWORD_PATTERN = /^(note|mark)\s+(?![\s=＝:：])/;
/** The start of a link line: "link ALIAS: Name = target" */
const LINK_PATTERN = /^link\s+/;
/**
 * Accepted link targets: relative paths and fragments, or http(s) and
 * mailto URLs. Other schemes (such as "javascript:") are rejected.
 */
const SAFE_LINK_PATTERN = /^(?:https?:|mailto:|[^:]*$)/i;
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

/** A node reference found in a flow or node line. */
interface NodeRef {
  readonly lane: string;
  readonly label: string;
  readonly type: NodeType;
  /** 1-indexed column of the reference in the source line */
  readonly column: number;
  /** 1-indexed source line of the reference */
  readonly line: number;
  /** 1-indexed column of the name, past the lane and the shape markers (DD-070) */
  readonly nameColumn: number;
  /** Whether the lane's alias is written in the reference */
  readonly laneWritten: boolean;
  /** The lanes of a step written across lanes ("S+L: Name"), as written; `lane` is the first */
  readonly lanes?: readonly string[];
  /** 1-indexed columns after the lanes, where the reference starts if it names none, and where the name starts with its shape markers */
  readonly laneEndColumn: number;
  readonly rawColumn: number;
  /** 1-indexed column after the reference */
  readonly endColumn: number;
  /** The step's id, where it is written (DD-130) */
  readonly idNumber?: number;
  /** Set where the id stands alone: the name comes from the place that writes it */
  readonly nameless?: true;
}

/** What an id stands for (DD-130): the first place that writes it with a name */
interface NamedId {
  readonly lane: string;
  readonly lanes?: readonly string[];
  readonly label: string;
  readonly type: NodeType;
  readonly line: number;
}

/**
 * How the ids of a text with an `ids` line are read (DD-130). An id may
 * stand above the place that names it, so such a text is read twice: the
 * first reading finds the names (`names` is null; a lane taken over from an
 * id is written as that id, "@5"), the second has them.
 */
interface IdReading {
  readonly names: ReadonlyMap<number, NamedId> | null;
}

/** The parts of a reference with an id (DD-130), or what is wrong with it */
type IdParts =
  | { readonly kind: "id"; readonly before: string | null; readonly number: number; readonly rawLabel: string | null }
  | { readonly kind: "wrong" }
  /** A reference without an id */
  | { readonly kind: "none" };

/** A step written across lanes: its lanes as written (the first is its home) and where first so written */
interface SpanWritten {
  readonly lanes: readonly string[];
  readonly line: number;
  readonly column: number;
}

/** The key of a step across lanes: one of its lanes and its name */
function spanKey(lane: string, label: string): string {
  return `${lane}\u0000${label}`;
}

/** Shapes that cannot lie across lanes */
const NO_SPAN: ReadonlySet<NodeType> = new Set<NodeType>(["decision", "start", "end", "parallel", "timer", "message"]);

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

/** A chain of node references and the arrows between them. */
interface Chain {
  readonly refs: NodeRef[];
  readonly arrows: Arrow[];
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

/** A list opened with "{" and not yet closed (DD-047). */
interface OpenList {
  /** Line and column of the "{" */
  readonly line: number;
  readonly column: number;
  /** The node before the list, connected to every member */
  readonly before: NodeRef | null;
  /** The arrow into the list */
  readonly arrow: Arrow | null;
  readonly members: Chain[];
  /** Lane of the node written last, carried over to a member without one */
  lane: string | null;
}

/** Mutable node record used while parsing. */
interface NodeRecord {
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
  noted?: { readonly word: string; readonly line: number; readonly column: number };
  /** Where the node is first mentioned */
  readonly line: number;
  readonly column: number;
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
 * label. For the fixes of the check (DD-070), which change an arrow in
 * place.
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
 * (DD-084), for the check. A line without a head counts only between two
 * texts: "# --- the end ---" is a rule drawn with dashes.
 *
 * @param line - One raw source line
 * @returns 0-indexed places of the "#" and of the arrow, or null; also for a line that is a comment from its start
 */
export function arrowInComment(line: string): { readonly hash: number; readonly arrow: number } | null {
  const text = line.replace(SPACE_LIKE, " ");
  const hash = stripComment(text).length + 1;
  if (hash >= text.length || /^\s*[#＃]/.test(text)) return null;
  const comment = halfWidthSyntax(` ${text.slice(hash + 1)}`);
  const isText = (part: string): boolean => /[\p{L}\p{N}]/u.test(part);
  const found = arrowMatches(comment).find((m) => readArrow(m).heads !== "none" || (isText(comment.slice(0, m.index)) && isText(comment.slice(m.index! + m[0].length))));
  return found ? { hash, arrow: hash + found.index! } : null;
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
    return ref !== "" && target !== "" ? { ref, target } : null;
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
 * @param w - The words of the hints
 * @returns The hint, without its parentheses, or null
 */
function syntaxHint(line: string, w: ParseWording["hint"]): string | null {
  if (/^(?:`{3,}|~{3,})/.test(line)) return w.fence;
  const header = /^swimlane\b(.*)$/i.exec(line);
  if (header) {
    const words = header[1].trim().split(/\s+/).filter((word) => word !== "");
    const unknown = words.filter((word) => !HEADER_WORDS.includes(word.toLowerCase()));
    if (unknown.length === 0) return w.headerPlace;
    const said = unknown.map((word) => word.toUpperCase());
    const way = said.some((word) => word === "LR" || word === "RL") ? "rows" : said.some((word) => word === "TD" || word === "TB") ? "columns" : null;
    return w.headerWords(HEADER_WORDS, way);
  }
  const other = OTHER_HEADERS.find((h) => h.pattern.test(line));
  if (other) return w.otherHeader(other.what);
  // A lane as other notations define it: "lane B: Billing", "participant B as Billing", "actor Customer", "|Billing|"
  const lane =
    /^lane\s+([A-Za-z_][A-Za-z0-9_]*)\s*[:：]\s*(.+)$/.exec(line)?.slice(1) ??
    /^(?:participant|actor)\s+"([^"]+)"\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/.exec(line)?.slice(1).reverse() ??
    /^(?:participant|actor)\s+([A-Za-z_][A-Za-z0-9_]*)\s+as\s+(.+)$/.exec(line)?.slice(1) ??
    /^(?:lane|participant|actor|subgraph)\s+(.+)$/.exec(line)?.slice(1) ??
    /^\|([^|]+)\|$/.exec(line)?.slice(1);
  if (lane) {
    const name = (lane[1] ?? lane[0]).trim().replace(/^"(.*)"$/, "$1");
    const alias = lane.length > 1 ? lane[0] : aliasFor(name);
    return w.lane(alias, name);
  }
  if (line === "end") return w.end;
  if (/^(?:%%|\/\/|')/.test(line)) return w.comment;
  if (ID_LIKE_PATTERN.test(line)) return w.ids;
  if (/->|=>|<-|[→⇒←]|\s(?:--|==|\.\.\.?)\s/.test(line)) return w.arrow;
  return null;
}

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
    if (match && match[1].trim() !== "") {
      // Every shape opens and closes with markers of the same length
      const opening = (trimmed.length - match[1].length) / 2;
      return { type, label: match[1].trim(), start: leading + opening + match[1].length - match[1].trimStart().length };
    }
  }
  return { type: "normal", label: trimmed, start: leading };
}

/** A parse error at a place in the source (1-indexed), with what a program may read of it as `details` */
function parseError(message: string, line: number, column: number, details: Record<string, unknown> = {}): SwimlaneProcessingError {
  return new SwimlaneProcessingError({ type: "ParseError", message, line, column, details });
}

/**
 * Creates a unique node ID from lane alias and label.
 *
 * @param lane - Lane alias
 * @param label - Node label (already cleaned of decision markers)
 * @returns Unique node ID
 */
function createNodeId(lane: string, label: string): string {
  return `${lane}:${label}`;
}

/**
 * Matches "ALIAS: Name". A colon typed in full width counts after the
 * alias of a defined lane (DD-065); after anything else it is part of a
 * name ("注意：高温").
 */
function nodeMatch(text: string, laneAliases: ReadonlySet<string>): RegExpMatchArray | null {
  const match = text.match(NODE_PATTERN);
  if (match) return match;
  const wide = text.match(WIDE_NODE_PATTERN);
  return wide && laneAliases.has(wide[1]) ? wide : null;
}

/**
 * Matches "S+L+C: Name", a step across lanes, when every part is the alias
 * of a defined lane; anything else keeps the meaning it had before.
 */
function spanMatch(text: string, laneAliases: ReadonlySet<string>): RegExpMatchArray | null {
  const match = text.match(SPAN_PATTERN);
  return match && match[1].split(/\s*[+＋]\s*/).every((alias) => laneAliases.has(alias)) ? match : null;
}

/**
 * Takes a reference with an id apart (DD-130). "@" with no number behind it
 * is wrong where it stands first or right after defined lanes, so that a
 * mistyped id is no new step; anywhere else it belongs to a name
 * ("info@example.com"). "A@{" begins a shape of Mermaid.
 *
 * @param text - A trimmed reference
 * @param laneAliases - Defined lane aliases
 */
function idParts(text: string, laneAliases: ReadonlySet<string>): IdParts {
  const match = ID_PATTERN.exec(text);
  if (!match) return { kind: "none" };
  const [, before, space, rest] = match;
  const lanes = before === undefined ? null : before.split(/\s*[+＋]\s*/);
  const id = ID_REST_PATTERN.exec(rest);
  if (id && !space) return { kind: "id", before: before ?? null, number: Number(id[1]), rawLabel: id[2] ?? null };
  if (lanes && (/^\s*\{/.test(rest) || !lanes.every((alias) => laneAliases.has(alias)))) return { kind: "none" };
  // With a space before the "@", only what looks like an id is one that went wrong
  if (space && !/^\s*[0-9]+\s*(?:[:：]|$)/.test(rest)) return { kind: "none" };
  return { kind: "wrong" };
}

/** Whether a reference begins as one with an id does, right or wrong (DD-130), in a text with an `ids` line */
function beginsWithId(text: string, laneAliases: ReadonlySet<string>, ids: IdReading | null): boolean {
  return ids !== null && idParts(text, laneAliases).kind !== "none";
}

/**
 * Parses one node reference: "ALIAS: Name", or a bare "Name" in the lane
 * of the node written just before it (DD-047).
 *
 * @param text - Text of the reference (may have surrounding whitespace)
 * @param offset - 0-indexed position of `text` in the source line
 * @param lineNumber - 1-indexed line number for errors
 * @param laneAliases - Defined lane aliases
 * @param w - The words of the errors
 * @param ids - How ids are read, or null in a text without an `ids` line
 * @param carriedLane - Lane of the node written just before, or null at the start of a line
 * @returns Parsed node reference
 * @throws SwimlaneProcessingError for malformed references or undefined lanes
 */
function parseNodeRef(
  text: string,
  offset: number,
  lineNumber: number,
  laneAliases: ReadonlySet<string>,
  w: ParseWording,
  ids: IdReading | null,
  carriedLane: string | null = null
): NodeRef {
  const leading = text.length - text.trimStart().length;
  const trimmed = text.trim();
  const column = offset + leading + 1;
  if (trimmed === "{" || trimmed === "}") {
    throw parseError(trimmed === "{" ? w.listBraceEnd : w.listBraceStart, lineNumber, column, { text: trimmed });
  }
  const fail = (message: string, details: Record<string, unknown>): SwimlaneProcessingError => parseError(message, lineNumber, column, details);
  const end = column + trimmed.length;
  /** The reference: its lane or lanes, and its name, which ends it */
  const named = (before: string | null, rawLabel: string, idNumber?: number): NodeRef => {
    const laneWritten = before !== null;
    const lanes = before === null ? [carriedLane!] : before.split(/\s*[+＋]\s*/);
    const undefinedLane = lanes.find((alias) => laneWritten && !laneAliases.has(alias));
    if (undefinedLane !== undefined) throw fail(w.undefinedLane(undefinedLane, trimmed), { alias: undefinedLane });
    const twice = lanes.find((alias, k) => lanes.indexOf(alias) !== k);
    if (twice !== undefined) throw fail(w.spanTwice(twice), { alias: twice });
    const { type, label, start } = parseNodeLabel(rawLabel);
    return {
      lane: lanes[0],
      label,
      type,
      column,
      line: lineNumber,
      nameColumn: end - rawLabel.length + start,
      laneEndColumn: column + (before?.length ?? 0),
      rawColumn: end - rawLabel.length,
      endColumn: end,
      laneWritten,
      ...(lanes.length > 1 ? { lanes } : {}),
      ...(idNumber === undefined ? {} : { idNumber }),
    };
  };
  const id = ids ? idParts(trimmed, laneAliases) : null;
  if (id?.kind === "wrong") throw fail(w.idNumber(trimmed), { text: trimmed });
  if (id?.kind === "id") {
    const { before, number, rawLabel } = id;
    if (rawLabel !== null) {
      if (before === null && carriedLane === null) throw fail(w.idNoLane(trimmed, number, rawLabel), { id: number });
      return named(before, rawLabel, number);
    }
    if (before !== null) throw fail(w.idNoName(trimmed, number), { id: number });
    const place = { column, line: lineNumber, nameColumn: end, laneEndColumn: column, rawColumn: end, endColumn: end, laneWritten: false, idNumber: number, nameless: true } as const;
    // The first reading does not know the step yet: its lane is the id's
    if (!ids!.names) return { lane: `@${number}`, label: "", type: "normal", ...place };
    // The first reading has seen that every id has a name
    const step = ids!.names.get(number)!;
    return { lane: step.lane, label: step.label, type: step.type, ...(step.lanes ? { lanes: step.lanes } : {}), ...place };
  }
  /** A name that begins with "@" has an id before it, so that no "SM: @5" is a new step (DD-130) */
  const checkName = (lanes: string, rawLabel: string): void => {
    if (!ids || !/^[@＠]/.test(rawLabel)) return;
    const meant = ID_REST_PATTERN.exec(rawLabel.slice(1));
    throw fail(w.idAsName(trimmed, lanes, rawLabel, meant && meant[2] === undefined ? Number(meant[1]) : null), { text: trimmed });
  };
  const span = spanMatch(trimmed, laneAliases);
  if (span) {
    checkName(span[1], span[2]);
    return named(span[1], span[2]);
  }
  const match = nodeMatch(trimmed, laneAliases);
  // A name without a lane stays in the lane of the node before it
  if (!match && carriedLane !== null && trimmed !== "") return named(null, trimmed);
  if (!match) {
    const hint = !ids && ID_LIKE_PATTERN.test(trimmed) ? w.hint.ids : null;
    throw fail(trimmed === "" ? w.missingNode : w.invalidReference(trimmed, /^[Ａ-Ｚａ-ｚ＿]/.test(trimmed), hint), { text: trimmed });
  }
  if (laneAliases.has(match[1])) checkName(match[1], match[2]);
  return named(match[1], match[2]);
}

/**
 * Parses a chain of node references separated by arrows. A node without
 * a lane takes the lane of the node before it; the first node takes
 * `carriedLane` (null: it must name its lane). A last arrow with nothing
 * behind it is among the arrows, without a node for it: the caller goes on
 * with the next line (DD-128).
 *
 * @param text - Part of a source line
 * @param offset - 0-indexed position of `text` in the line
 * @param lineNumber - 1-indexed line number for errors
 * @param laneAliases - Defined lane aliases
 * @param carriedLane - Lane for a first node without one
 * @param w - The words of the errors
 * @param ids - How ids are read, or null in a text without an `ids` line
 * @param missingFirst - What to say when the text begins with an arrow
 * @returns The references, the arrows between them, and the arrow that ends the text, if one does
 * @throws SwimlaneProcessingError for malformed references
 */
function parseChain(
  text: string,
  offset: number,
  lineNumber: number,
  laneAliases: ReadonlySet<string>,
  carriedLane: string | null,
  w: ParseWording,
  ids: IdReading | null,
  missingFirst: string = w.missingNode
): Chain & { readonly ending: { readonly start: number; readonly end: number } | null } {
  const refs: NodeRef[] = [];
  const arrows: Arrow[] = [];
  let start = 0;
  let lane = carriedLane;
  let ending: { start: number; end: number } | null = null;
  const push = (end: number): void => {
    const words = refs.length === 0 ? { ...w, missingNode: missingFirst } : w;
    const ref = parseNodeRef(text.slice(start, end), offset + start, lineNumber, laneAliases, words, ids, lane);
    refs.push(ref);
    lane = ref.lane;
  };
  for (const arrow of arrowMatches(text)) {
    const index = arrow.index ?? 0;
    push(index);
    arrows.push(readArrow(arrow));
    start = index + arrow[0].length;
    if (text.slice(start).trim() === "") ending = { start: offset + index, end: offset + start };
  }
  if (!ending) push(text.length);
  return { refs, arrows, ending };
}

/** Whether a text is a step that names its lane, or its id in a text with an `ids` line: such a line declares the step */
function isStep(text: string, laneAliases: ReadonlySet<string>, ids: IdReading | null): boolean {
  return nodeMatch(text, laneAliases) !== null || spanMatch(text, laneAliases) !== null || beginsWithId(text, laneAliases, ids);
}

/** The same for the step of a link line, whose colon after the alias is a half-width one */
function isLinkStep(text: string, laneAliases: ReadonlySet<string>, ids: IdReading | null): boolean {
  return NODE_PATTERN.test(text) || spanMatch(text, laneAliases) !== null || beginsWithId(text, laneAliases, ids);
}

/**
 * Whether a line after an arrow at a line's end is a statement of its own
 * kind and no step (DD-128): what the line would be if it stood alone, or
 * a mark of Markdown or of another notation's comments. A step with such a
 * name is written with its lane.
 */
function noStep(line: string, laneAliases: ReadonlySet<string>, ids: IdReading | null): boolean {
  const word = (pattern: RegExp): boolean => {
    const match = pattern.exec(line);
    return match !== null && !/^[=＝:：]/.test(match[1] ?? "");
  };
  const link = linkParts(line);
  return (
    HEADER.test(line) ||
    LEGEND_PATTERN.test(line) ||
    word(TITLE_PATTERN) ||
    word(PHASE_PATTERN) ||
    GROUP_PATTERN.test(line) ||
    STEP_KEYWORD_PATTERN.test(line) ||
    /^(?:note|mark)$/.test(line) ||
    (link !== null && isLinkStep(link.ref, laneAliases, ids)) ||
    // "Plan ==> W: Pack" is a step and a thick arrow here, where a step is awaited
    (LANE_PATTERN.test(line) && arrowMatches(line)[0]?.index !== line.indexOf("=")) ||
    // A lane whose alias is in other letters ("受付 = Reception"), which is an error by itself too; a bar "[= Name =]" is a step
    (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(laneLike(line)?.alias ?? "") && arrowMatches(line).length === 0) ||
    line.startsWith("}") ||
    /^(?:`{3,}|~{3,}|%%|\/\/)/.test(line)
  );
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
 * @throws RangeError for a locale other than "en" and "ja"
 */
export function parse(source: string, options: ParseOptions = {}): ParseResult {
  options = stated(options);
  return parseWithLocations(source, parseWording(options.locale)).result;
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
 * @throws RangeError for a locale other than "en" and "ja"
 */
export function locate(source: string, options: ParseOptions = {}): SourceLocations {
  options = stated(options);
  return parseWithLocations(source, parseWording(options.locale)).locations;
}

/** One place a step is written, with or without its name, for what edits the references themselves (DD-130) */
export interface WrittenRef {
  /** The step's ID, "ALIAS:Name" */
  readonly id: string;
  /** The id written there */
  readonly idNumber?: number;
  /** Whether the id stands alone */
  readonly nameless: boolean;
  /** The lane the reference is in, or the first one: written, taken over, or the id's */
  readonly lane: string;
  readonly line: number;
  readonly column: number;
  /** 1-indexed columns after the lanes, and of the name with its shape markers */
  readonly laneEndColumn: number;
  readonly rawColumn: number;
  /** 1-indexed column after the reference */
  readonly endColumn: number;
}

/** All that one reading of a source gives. */
export interface SourceReading {
  readonly result: ParseResult;
  readonly locations: SourceLocations;
  readonly broken: readonly BrokenArrow[];
  /** Every place a step is written, in source order */
  readonly refs: readonly WrittenRef[];
}

/**
 * {@link parse} and {@link locate} in one reading, with the arrows at the
 * ends of lines that go on (DD-128) and every reference, for the check and
 * the forms of ids (DD-130). Internal.
 *
 * @internal
 */
export function readSource(source: string, options: ParseOptions = {}): SourceReading {
  return parseWithLocations(source, parseWording(options.locale));
}

/**
 * What each id stands for (DD-130), from the first places that name them. A
 * lane that such a place takes over from an id is that id's own.
 *
 * @param found - The first place of each id that has the name
 * @param alone - The first place of each id that stands alone
 * @throws SwimlaneProcessingError for an id without a name, or without a lane
 */
function resolveIds(found: ReadonlyMap<number, NodeRef>, alone: ReadonlyMap<number, NodeRef>, w: ParseWording): ReadonlyMap<number, NamedId> {
  const fail = (message: string, ref: NodeRef, id: number): SwimlaneProcessingError => parseError(message, ref.line, ref.column, { id });
  const unnamed = [...alone].filter(([number]) => !found.has(number)).sort(([, a], [, b]) => a.line - b.line || a.column - b.column);
  for (const [number, ref] of unnamed.slice(0, 1)) {
    let range: [number, number] | null = null;
    for (const used of found.keys()) range = range ? [Math.min(range[0], used), Math.max(range[1], used)] : [used, used];
    throw fail(w.idUnknown(number, range), ref, number);
  }
  const names = new Map<number, NamedId>();
  /** The lane of an id, along the ids that it is taken over from; found once for each */
  const laneOf = (number: number): string => {
    const way = new Set<number>();
    let at = number;
    while (!names.has(at)) {
      const ref = found.get(at)!;
      // Names that take their lanes from each other's ids
      if (way.has(at)) throw fail(w.idNoLane(`@${at}: ${ref.label}`, at, ref.label), ref, at);
      way.add(at);
      if (!ref.lane.startsWith("@")) break;
      at = Number(ref.lane.slice(1));
    }
    const lane = names.get(at)?.lane ?? found.get(at)!.lane;
    for (const each of way) {
      const { lanes, label, type, line } = found.get(each)!;
      names.set(each, { lane, ...(lanes ? { lanes } : {}), label, type, line });
    }
    return lane;
  };
  for (const number of found.keys()) laneOf(number);
  return names;
}

/** Parses the source and records where lanes and nodes are written, with errors in the words given. */
function parseWithLocations(
  source: string,
  w: ParseWording,
  spans?: ReadonlyMap<string, SpanWritten>,
  names: ReadonlyMap<number, NamedId> | null = null
): SourceReading {
  /** The arrows at the ends of lines that go on with a later one (DD-128) */
  const broken: BrokenArrow[] = [];
  /** The steps written across lanes, by each covered lane and name (the first pass finds them, the second merges) */
  const spanWritten = new Map<string, SpanWritten>();
  const lines = sourceLines(source).map((line) => line.replace(SPACE_LIKE, " "));
  const lanes: Lane[] = [];
  const laneLocations: { alias: string; line: number; column: number }[] = [];
  const nodeRecords: NodeRecord[] = [];
  const nodeById = new Map<string, NodeRecord>();
  /** Every place a node is written, keyed by line and column (lists repeat refs) */
  const mentions = new Map<string, NodeMention>();
  const edges: Edge[] = [];
  /** Where each edge is first written (DD-090): its source's reference on the arrow's line */
  const edgeLocations: { line: number; column: number }[] = [];
  const edgeKeys = new Set<string>();
  const laneAliases = new Set<string>();

  const legend: LegendEntry[] = [];
  const phases: Phase[] = [];
  const phaseLocations: { name: string; line: number; column: number }[] = [];
  const groups: LaneGroup[] = [];
  const groupLocations: { name: string; line: number; column: number; lanes: { alias: string; column: number }[] }[] = [];
  /** The phase that the steps written from here on belong to */
  let phase: string | undefined;
  let inHeader = true;
  let orientation: Orientation | undefined;
  let mode: Mode | undefined;
  let numbered = false;
  /** The `title` line (DD-081): its text and where it is written */
  let title: { text: string; line: number; column: number } | undefined;

  /** The `ids` line (DD-130): where it is written, and the number on it */
  let idsLine: { line: number; column: number; endColumn: number; highest?: number } | undefined;
  /** How ids are read from here on: null without an `ids` line above */
  let ids: IdReading | null = null;
  /** The first place of each id that has the name (the first reading) */
  const namedFirst = new Map<number, NodeRef>();
  /** The first place of each id where it stands alone (the first reading) */
  const aloneFirst = new Map<number, NodeRef>();
  /** The id of each step, and where it is first written with it */
  const idOfNode = new Map<string, { readonly number: number; readonly line: number }>();
  /** Every place a step is written, keyed like the mentions */
  const written = new Map<string, WrittenRef>();

  /** A step as messages name it: with all its lanes when it lies across lanes */
  const named = (lane: string, label: string): string => {
    const across = (spans ?? spanWritten).get(spanKey(lane, label));
    return `${across ? across.lanes.join("+") : lane}: ${label}`;
  };

  const addNode = (ref: NodeRef): string => {
    if (ids && !ids.names) {
      // The first reading of a text with ids only finds their names; every place stands for itself
      const { idNumber } = ref;
      const first = ref.nameless ? aloneFirst : namedFirst;
      // The members of a list are read after the statement that closes it: first is what stands first in the text
      const earlier = idNumber === undefined ? undefined : first.get(idNumber);
      if (idNumber !== undefined && (!earlier || ref.line < earlier.line || (ref.line === earlier.line && ref.column < earlier.column))) first.set(idNumber, ref);
      const id = `${ref.line}:${ref.column}`;
      if (!nodeById.has(id)) nodeById.set(id, { id, lane: ref.lane, label: ref.label, type: ref.type, line: ref.line, column: ref.column });
      return id;
    }
    if (ref.idNumber !== undefined && !ref.nameless) {
      const first = ids!.names!.get(ref.idNumber)!;
      const lanesOf = (step: { readonly lane: string; readonly lanes?: readonly string[] }): string => (step.lanes ?? [step.lane]).join("+");
      const sorted = (step: { readonly lane: string; readonly lanes?: readonly string[] }): string => [...(step.lanes ?? [step.lane])].sort().join("+");
      if (first.label !== ref.label || sorted(first) !== sorted(ref)) {
        throw parseError(
          w.idTwoSteps(ref.idNumber, `${lanesOf(first)}: ${first.label}`, first.line, `${lanesOf(ref)}: ${ref.label}`, ref.line),
          ref.line, ref.column, { id: ref.idNumber, lines: [first.line, ref.line] }
        );
      }
    }
    if (ref.lanes) {
      const written = ref.lanes.join("+");
      const set = [...ref.lanes].sort().join("+");
      for (const alias of ref.lanes) {
        const earlier = spanWritten.get(spanKey(alias, ref.label));
        if (earlier && [...earlier.lanes].sort().join("+") !== set) {
          throw parseError(
            w.spanLanes(ref.label, earlier.lanes.join("+"), earlier.line, written),
            ref.line, ref.column, { lanes: [earlier.lanes, ref.lanes], lines: [earlier.line, ref.line] }
          );
        }
      }
      for (const alias of ref.lanes) {
        if (!spanWritten.has(spanKey(alias, ref.label))) spanWritten.set(spanKey(alias, ref.label), { lanes: ref.lanes, line: ref.line, column: ref.column });
      }
    }
    // A step across lanes is named with all its lanes every time: a covered
    // lane alone with its name is neither that step nor another one (DD-124)
    const across = spans?.get(spanKey(ref.lane, ref.label));
    if (across && !ref.lanes) {
      throw parseError(
        w.spanLanes(ref.label, across.lanes.join("+"), across.line, ref.lane),
        ref.line, ref.column, { lanes: [across.lanes, [ref.lane]], lines: [across.line, ref.line] }
      );
    }
    const id = createNodeId(across ? across.lanes[0] : ref.lane, ref.label);
    const place = `${ref.line}:${ref.column}`;
    if (!written.has(place)) {
      const { line, column, laneEndColumn, rawColumn, endColumn, idNumber } = ref;
      const numbered = idNumber === undefined ? {} : { idNumber };
      written.set(place, { id, ...numbered, nameless: ref.nameless ?? false, lane: ref.lane, line, column, laneEndColumn, rawColumn, endColumn });
      if (!ref.nameless) mentions.set(place, { id, line, column, nameColumn: ref.nameColumn, nameEndColumn: ref.nameColumn + ref.label.length, laneWritten: ref.laneWritten, ...numbered });
    }
    if (ref.idNumber !== undefined) {
      const known = idOfNode.get(id);
      if (!known) idOfNode.set(id, { number: ref.idNumber, line: ref.line });
      else if (known.number !== ref.idNumber) {
        throw parseError(
          w.idTwoIds(named(ref.lane, ref.label), known.number, known.line, ref.idNumber, ref.line),
          ref.line, ref.column, { node: id, ids: [known.number, ref.idNumber], lines: [known.line, ref.line] }
        );
      }
    }
    const existing = nodeById.get(id);
    if (existing) {
      // A shaped reference turns a plain node into that shape; two different
      // shapes for one node are a mistake
      if (ref.type !== "normal" && ref.type !== existing.type) {
        if (existing.type !== "normal") {
          throw parseError(w.twoShapes(named(ref.lane, ref.label), existing.type, ref.type), ref.line, ref.column, { node: id, shapes: [existing.type, ref.type] });
        }
        existing.type = ref.type;
      }
    } else {
      const covered = across ? lanes.filter((l) => across.lanes.includes(l.alias)).map((l) => l.alias) : undefined;
      const record: NodeRecord = {
        id,
        lane: across ? across.lanes[0] : ref.lane,
        label: ref.label,
        type: ref.type,
        ...(covered ? { lanes: covered } : {}),
        ...(phase === undefined ? {} : { phase }),
        line: ref.line,
        column: ref.column,
      };
      nodeById.set(id, record);
      nodeRecords.push(record);
    }
    return id;
  };

  /** Adds the nodes of a chain and an edge per arrow */
  const addChain = (refs: readonly NodeRef[], arrows: readonly Arrow[]): void => {
    const ids = refs.map((ref) => addNode(ref));
    for (let i = 0; i < arrows.length; i++) {
      const { label, line, heads } = arrows[i];
      // Defaults stay unwritten, so earlier results compare equal
      const edge: Edge = {
        from: ids[i],
        to: ids[i + 1],
        label,
        ...(line === "solid" ? {} : { line }),
        ...(heads === "end" ? {} : { heads }),
      };
      const key = `${edge.from}\u0000${edge.to}\u0000${edge.label ?? ""}\u0000${line}\u0000${heads}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push(edge);
        edgeLocations.push({ line: refs[i].line, column: refs[i].column });
      }
    }
  };

  let list: OpenList | null = null;

  /** A source line as the statements read it: without its comment, its syntax in half width */
  const contentOf = (index: number): string => halfWidthSyntax(stripComment(lines[index]));

  /**
   * The line that a line ending with an arrow goes on with (DD-128): the
   * next one, past lines that are only a comment. An error at the arrow
   * where that line is blank, missing, or of another kind ("{" too, where
   * no list may follow).
   */
  const nextLine = (index: number, ending: { readonly start: number; readonly end: number }, lists: boolean): number => {
    const fail = (then: AfterArrow): SwimlaneProcessingError => {
      const arrow = lines[index].slice(ending.start, ending.end);
      return parseError(w.arrowLast(arrow, then), index + 1, ending.start + 1, { arrow });
    };
    let next = index + 1;
    while (next < lines.length && lines[next].trim() !== "" && stripComment(lines[next]).trim() === "") next++;
    if (next >= lines.length || lines[next].trim() === "") {
      throw fail({ kind: lines.slice(next).every((line) => line.trim() === "") ? "end" : "blank" });
    }
    const text = contentOf(next).trim();
    if (noStep(text, laneAliases, ids) || (!lists && text === "{")) throw fail({ kind: "other", text });
    return next;
  };

  /**
   * Reads the chain of a flow statement from a place in its first line to
   * its end, over every line that ends with an arrow (DD-128). With
   * `lists`, the chain may end with an arrow and the "{" of a list.
   */
  const readStatement = (
    lineIndex: number,
    offset: number,
    lists: boolean,
    missingFirst?: string
  ): Chain & { readonly last: number; readonly brace: { readonly line: number; readonly column: number } | null } => {
    const refs: NodeRef[] = [];
    const arrows: Arrow[] = [];
    for (let index = lineIndex, from = offset; ; from = 0) {
      const content = contentOf(index);
      const text = content.slice(from);
      const found = arrowMatches(text).at(-1);
      const tail = found ? found.index! + found[0].length : 0;
      const brace = lists && (found || arrows.length > 0) && text.slice(tail).trim() === "{";
      if (!brace || found) {
        const chain = parseChain(brace ? text.slice(0, found!.index) : text, from, index + 1, laneAliases, refs.at(-1)?.lane ?? null, w, ids, refs.length === 0 && arrows.length === 0 ? missingFirst : undefined);
        refs.push(...chain.refs);
        arrows.push(...chain.arrows);
        // "--> --> {": no step between the last arrow and the one into the list
        if (chain.ending && brace) throw parseError(w.missingNode, index + 1, from + found!.index! + 1, { text: "" });
        if (chain.ending) {
          const next = nextLine(index, chain.ending, lists);
          broken.push({ line: index + 1, start: chain.ending.start, end: chain.ending.end, label: chain.arrows.at(-1)!.label, next: next + 1 });
          index = next;
          continue;
        }
      }
      if (brace && found) arrows.push(readArrow(found));
      return { refs, arrows, last: index, brace: brace ? { line: index + 1, column: content.lastIndexOf("{") + 1 } : null };
    }
  };

  /**
   * Closes a list: each member reads as its own line
   * "BEFORE --> MEMBER --> AFTER", so nodes and edges come out in the
   * same order as if the lines were written out. Returns the index of the
   * statement's last line
   */
  const closeList = (open: OpenList, content: string, lineNumber: number): number => {
    let last = lineNumber - 1;
    const brace = content.indexOf("}");
    const rest = content.slice(brace + 1);
    let after: Chain | null = null;
    let closing: Arrow | null = null;
    if (rest.trim() !== "") {
      const arrow = arrowMatches(rest).at(0);
      if (!arrow || arrow.index === undefined || rest.slice(0, arrow.index).trim() !== "") {
        throw parseError(w.arrowAfterList, lineNumber, brace + 2);
      }
      closing = readArrow(arrow);
      const start = brace + 1 + arrow.index + arrow[0].length;
      if (content.slice(start).trim() === "") {
        // "} -->": the steps after the list begin on the next line
        const next = nextLine(last, { start: start - arrow[0].length, end: start }, false);
        broken.push({ line: lineNumber, start: start - arrow[0].length, end: start, label: closing.label, next: next + 1 });
        const chain = readStatement(next, 0, false);
        after = chain;
        last = chain.last;
      } else {
        const chain = readStatement(last, start, false);
        after = chain;
        last = chain.last;
      }
    }
    if (open.members.length === 0) throw parseError(w.emptyList, open.line, open.column);
    for (const member of open.members) {
      const refs = [...(open.before ? [open.before] : []), ...member.refs, ...(after ? after.refs : [])];
      const arrows = [...(open.before ? [open.arrow!] : []), ...member.arrows, ...(after ? [closing!, ...after.arrows] : [])];
      addChain(refs, arrows);
    }
    return last;
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const lineNumber = lineIndex + 1;
    const content = contentOf(lineIndex);
    const line = content.trim();

    // Skip empty lines and comments
    if (line === "") {
      continue;
    }

    // Skip optional "swimlane" header, which may name the orientation
    // (DD-043) and the mode (DD-049), in any order
    // and whether the steps are numbered (DD-079)
    const header = inHeader ? HEADER.exec(line) : null;
    if (header) {
      const words = header[1].trim().toLowerCase().split(/\s+/).filter((word) => word !== "");
      for (const word of words) {
        const isOrientation = word === "horizontal" || word === "vertical";
        const isNumbered = word === "numbered";
        if ((isOrientation && orientation !== undefined) || (isNumbered && numbered) || (!isOrientation && !isNumbered && mode !== undefined)) {
          throw parseError(
            w.headerTwice(isOrientation ? "orientation" : isNumbered ? "numbered" : "mode"),
            lineNumber, content.toLowerCase().lastIndexOf(word) + 1, { word }
          );
        }
        if (isOrientation) orientation = word as Orientation;
        else if (isNumbered) numbered = true;
        else mode = word as Mode;
      }
      inHeader = false;
      continue;
    }
    inHeader = false;

    // Inside a list (DD-047): member lines until "}"
    if (list) {
      const column = content.length - content.trimStart().length + 1;
      if (line.startsWith("}")) {
        lineIndex = closeList(list, content, lineNumber);
        list = null;
      } else if (line.endsWith("{")) {
        throw parseError(w.nestedList, lineNumber, column);
      } else if (LANE_PATTERN.test(line) || linkParts(line) !== null) {
        throw parseError(w.onlyStepsInList, lineNumber, column);
      } else {
        if (list.lane === null && list.members.length === 0 && !isStep(line, laneAliases, ids)) {
          // A fan-in list ("{" on its own line) has no step before it to take the lane from
          throw parseError(w.listLane, lineNumber, column);
        }
        const member = parseChain(content, 0, lineNumber, laneAliases, list.lane, w, ids);
        if (member.ending) {
          // Every line of a list is a member: going on would join two of them without a word (DD-128)
          const arrow = lines[lineIndex].slice(member.ending.start, member.ending.end);
          throw parseError(w.arrowLastInList(arrow), lineNumber, member.ending.start + 1, { arrow });
        }
        list.members.push(member);
        list.lane = member.refs[member.refs.length - 1].lane;
      }
      continue;
    }

    // Legend: what one kind of arrow means (DD-048)
    const legendMatch = LEGEND_PATTERN.exec(line);
    if (legendMatch) {
      const [, token, text] = legendMatch;
      const arrow = arrowMatches(token).at(0);
      if (!arrow || arrow[0] !== token || readArrow(arrow).label !== null) {
        throw parseError(w.legendArrow(token), lineNumber, content.indexOf(token) + 1, { arrow: token });
      }
      const { line: style, heads } = readArrow(arrow);
      legend.push({ line: style, heads, text: text.trim() });
      continue;
    }

    // Title (DD-081): one per diagram, everything after the word
    const titleMatch = TITLE_PATTERN.exec(line);
    if (titleMatch && !/^[=＝:：]/.test(titleMatch[1] ?? "")) {
      const column = content.indexOf("title") + 1;
      // The text as typed: what reads full-width syntax as half-width does not touch it
      const text = stripComment(lines[lineIndex]).slice(column - 1 + "title".length).trim();
      if (text === "") {
        throw parseError(w.titleText, lineNumber, column);
      }
      if (title !== undefined) {
        throw parseError(w.titleTwice(title.line), lineNumber, column, { line: title.line });
      }
      title = { text, line: lineNumber, column };
      continue;
    }

    // Phase (DD-075): the steps first written below it belong to it; a
    // name written again goes on with that phase
    const phaseMatch = PHASE_PATTERN.exec(line);
    if (phaseMatch && !/^[=＝:：]/.test(phaseMatch[1] ?? "")) {
      // The line is trimmed, and the pattern takes the spaces before the name
      const name = phaseMatch[1] ?? "";
      const column = content.indexOf("phase") + 1;
      if (name === "") {
        throw parseError(w.phaseName, lineNumber, column);
      }
      if (!phases.some((p) => p.name === name)) phases.push({ name });
      phaseLocations.push({ name, line: lineNumber, column });
      phase = name;
      continue;
    }

    // Group (DD-076): lanes that belong together
    const groupMatch = GROUP_PATTERN.exec(line);
    if (groupMatch) {
      const start = content.indexOf("group");
      // Where each alias stands: the list begins after the word and its spaces
      const listStart = start + "group".length + (/^\s*/.exec(content.slice(start + "group".length))?.[0].length ?? 0);
      const written: { alias: string; column: number }[] = [];
      for (const m of groupMatch[1].matchAll(new RegExp(ALIAS, "g"))) written.push({ alias: m[0], column: listStart + m.index + 1 });
      const fail = (message: string, column: number, details: Record<string, unknown>): SwimlaneProcessingError => parseError(message, lineNumber, column, details);
      const name = groupMatch[2];
      written.forEach(({ alias, column }, k) => {
        if (!laneAliases.has(alias)) throw fail(w.groupLane(alias), column, { alias });
        if (written.findIndex((other) => other.alias === alias) !== k) throw fail(w.groupTwice(alias), column, { alias });
        const other = groups.find((g) => g.lanes.includes(alias));
        if (other) throw fail(w.groupOther(alias, other.name), column, { alias, groups: [other.name, name] });
      });
      // The lanes of a group stand next to each other, in the order of the lanes
      const positions = written.map((entry) => lanes.findIndex((l) => l.alias === entry.alias)).sort((a, b) => a - b);
      const gap = positions.findIndex((at, k) => k > 0 && at !== positions[k - 1] + 1);
      if (gap > 0) {
        const between = lanes[positions[gap - 1] + 1].alias;
        throw fail(
          w.groupGap(name, between, lanes[positions[gap - 1]].alias, lanes[positions[gap]].alias),
          start + 1,
          { lanes: positions.map((at) => lanes[at].alias), between }
        );
      }
      groups.push({ name, lanes: positions.map((at) => lanes[at].alias) });
      groupLocations.push({ name, line: lineNumber, column: start + 1, lanes: written });
      continue;
    }
    // What begins like a group line and is none: a lane called "group" has "=" or ":" right after the word,
    // and a line with an arrow (whose label may hold "=") is a flow line, as after any other word
    if (/^group\s+[^=＝:：\s][^:：]*[=＝]/.test(line) && arrowMatches(content).length === 0) {
      throw parseError(w.groupAliases, lineNumber, content.indexOf("group") + 1, { line });
    }

    // Note (DD-078) and mark (DD-080): a paragraph of a step's note, or
    // emphasis of a step. A line with an arrow before the text is a flow
    // line, as after any other word
    const keyword = STEP_KEYWORD_PATTERN.exec(line);
    if (keyword) {
      const word = keyword[1];
      const start = content.indexOf(word);
      const restStart = start + keyword[0].length;
      const rest = content.slice(restStart).trimEnd();
      const fail = (message: string, column: number): SwimlaneProcessingError => parseError(message, lineNumber, column, { line });
      const parts = word === "note" ? noteParts(rest) : null;
      const refText = word === "note" ? (parts ? parts.ref : rest) : rest;
      if (arrowMatches(refText).length === 0) {
        if (word === "note" && !parts) throw fail(w.noteEquals, start + 1);
        if (parts && parts.text === "") throw fail(w.noteText, restStart + parts.at + 1);
        const ref = parseNodeRef(refText, restStart, lineNumber, laneAliases, w, ids);
        const record = nodeById.get(addNode(ref))!;
        record.noted ??= { word, line: lineNumber, column: start + 1 };
        if (parts) {
          record.notes ??= [];
          if (!record.notes.includes(parts.text)) record.notes.push(parts.text);
        } else {
          record.marked = true;
        }
        continue;
      }
    }
    if (/^(?:note|mark)$/.test(line)) {
      throw parseError(line === "note" ? w.noteAlone : w.markAlone, lineNumber, content.indexOf(line) + 1, { line });
    }

    // Link: makes a node point to another diagram or page
    const link = linkParts(line);
    if (link && isLinkStep(link.ref, laneAliases, ids)) {
      const { ref: refText, target } = link;
      const offset = content.indexOf(refText);
      const id = addNode(parseNodeRef(refText, offset, lineNumber, laneAliases, w, ids));
      const targetColumn = content.lastIndexOf(target) + 1;
      if (!SAFE_LINK_PATTERN.test(target)) {
        throw parseError(w.linkTarget(target), lineNumber, targetColumn, { target });
      }
      const record = nodeById.get(id)!;
      if (record.link !== undefined && record.link !== target) {
        throw parseError(w.linkTwice(named(record.lane, record.label), record.link), lineNumber, targetColumn, { node: id, links: [record.link, target] });
      }
      record.link = target;
      continue;
    }

    // Ids (DD-130): the steps below may have one
    const idsMatch = IDS_PATTERN.exec(line);
    if (idsMatch) {
      const column = content.indexOf("ids") + 1;
      const fail = (message: string, at = column): SwimlaneProcessingError => parseError(message, lineNumber, at, { line });
      if (idsLine) throw fail(w.idsTwice(idsLine.line));
      if (nodeRecords.length > 0) throw fail(w.idsPlace);
      const highest = idsMatch[1];
      if (highest !== undefined && !new RegExp(`^${ID_NUMBER}$`).test(highest)) throw fail(w.idsNumber(highest), content.lastIndexOf(highest) + 1);
      idsLine = { line: lineNumber, column, endColumn: column + line.length, ...(highest === undefined ? {} : { highest: Number(highest) }) };
      ids = { names };
      continue;
    }

    // Lane definition
    const laneMatch = line.match(LANE_PATTERN);
    if (laneMatch) {
      const [, alias, displayName] = laneMatch;
      if (laneAliases.has(alias)) {
        // A line of another notation, "C => S: Order", where C is a lane already (DD-084)
        const arrow = /^(=*>)\s*[A-Za-z_][A-Za-z0-9_]*\s*[:：]/.exec(displayName)?.[1];
        throw parseError(w.duplicateLane(alias, arrow), lineNumber, content.indexOf(alias) + 1, { alias });
      }
      laneAliases.add(alias);
      lanes.push({ alias, displayName: displayName.trim() });
      laneLocations.push({ alias, line: lineNumber, column: content.indexOf(alias) + 1 });
      continue;
    }

    if (line.startsWith("}")) {
      throw parseError(w.closeWithoutList, lineNumber, content.indexOf("}") + 1);
    }

    // A list opened without a node before it: "{" alone
    if (line === "{") {
      list = { line: lineNumber, column: content.indexOf("{") + 1, before: null, arrow: null, members: [], lane: null };
      continue;
    }

    // Flow definition: split the line at every arrow, and go on with the
    // next line after an arrow at the end (DD-128)
    if (arrowMatches(content).length > 0) {
      const { refs, arrows, last, brace } = readStatement(lineIndex, 0, true, w.arrowFirst);
      if (brace) {
        // "BEFORE --> {": a list follows
        const arrow = arrows.pop()!;
        addChain(refs, arrows);
        const before = refs[refs.length - 1];
        list = { ...brace, before, arrow, members: [], lane: before.lane };
      } else {
        addChain(refs, arrows);
      }
      lineIndex = last;
      continue;
    }

    // Standalone node declaration
    if (isStep(line, laneAliases, ids)) {
      const ref = parseNodeRef(content, 0, lineNumber, laneAliases, w, ids);
      const record = nodeById.get(addNode(ref))!;
      // A step written alone below a phase line belongs to that phase,
      // wherever it is written first (DD-075): the way to say where a
      // step belongs that several phases lead to
      if (phase !== undefined) {
        if (record.placed !== undefined && record.placed !== phase) {
          throw parseError(
            w.twoPhases(named(record.lane, record.label), record.placed, phase),
            lineNumber, ref.column, { node: record.id, phases: [record.placed, phase] }
          );
        }
        record.phase = record.placed = phase;
      }
      continue;
    }

    // Unknown syntax. A lane whose alias is not in half-width letters is
    // the usual case in Japanese, and gets the way out (DD-065); a line of
    // another notation gets a hint (DD-083)
    const idLink = link !== null && ID_LIKE_PATTERN.test(link.ref);
    const lane = idLink ? null : laneLike(line);
    throw parseError(
      lane ? w.laneAlias(lane.alias, lane.name) : w.invalidSyntax(line, idLink ? w.hint.ids : syntaxHint(line, w.hint)),
      lineNumber, content.length - content.trimStart().length + 1, { line }
    );
  }

  if (list) {
    throw parseError(w.listNotClosed, list.line, list.column);
  }

  // Validate at least one lane exists
  if (lanes.length === 0) {
    // The one error without a place
    throw new SwimlaneProcessingError({ type: "ParseError", message: w.noLanes, details: {} });
  }

  if (idsLine && !names) return parseWithLocations(source, w, undefined, resolveIds(namedFirst, aloneFirst, w));

  // A bar shows no text and no emphasis (DD-078, DD-080), wherever its shape is written
  const bar = nodeRecords.find((r) => r.type === "parallel" && r.noted !== undefined);
  if (bar) {
    const { word, line, column } = bar.noted!;
    throw parseError(w.barText(`${bar.lane}: ${bar.label}`, word === "note"), line, column, { node: bar.id });
  }

  if (!spans && spanWritten.size > 0) {
    // Every reference to a covered lane and the name is the step: read again with them known
    return parseWithLocations(source, w, spanWritten, names);
  }
  const refused = nodeRecords.find((r) => r.lanes !== undefined && NO_SPAN.has(r.type));
  if (refused) {
    const at = spans!.get(spanKey(refused.lane, refused.label))!;
    throw parseError(w.spanShape(named(refused.lane, refused.label), refused.type), at.line, at.column, { node: refused.id, shape: refused.type });
  }

  const nodes: Node[] = nodeRecords.map((r) => ({
    id: r.id,
    lane: r.lane,
    ...(r.lanes === undefined ? {} : { lanes: r.lanes }),
    label: r.label,
    type: r.type,
    ...(r.link === undefined ? {} : { link: r.link }),
    ...(r.phase === undefined ? {} : { phase: r.phase }),
    ...(r.notes === undefined ? {} : { notes: r.notes }),
    ...(r.marked ? { marked: true as const } : {}),
    ...(idOfNode.has(r.id) ? { idNumber: idOfNode.get(r.id)!.number } : {}),
  }));
  const result: ParseResult = {
    lanes,
    nodes,
    edges,
    ...(orientation ? { orientation } : {}),
    ...(mode ? { mode } : {}),
    ...(numbered ? { numbered } : {}),
    ...(legend.length > 0 ? { legend } : {}),
    ...(phases.length > 0 ? { phases } : {}),
    ...(groups.length > 0 ? { groups } : {}),
    ...(title ? { title: title.text } : {}),
  };
  const inOrder = <T extends { readonly line: number; readonly column: number }>(places: Iterable<T>): T[] => [...places].sort((a, b) => a.line - b.line || a.column - b.column);
  const refs = inOrder(written.values());
  const locations: SourceLocations = {
    lanes: laneLocations,
    nodes: nodeRecords.map((r) => ({ id: r.id, line: r.line, column: r.column })),
    edges: edgeLocations,
    mentions: inOrder(mentions.values()),
    phases: phaseLocations,
    groups: groupLocations,
    ...(title ? { title: { line: title.line, column: title.column } } : {}),
    ...(idsLine ? { ids: idsLine, idMentions: refs.flatMap((r) => (r.nameless ? [{ id: r.id, idNumber: r.idNumber!, line: r.line, column: r.column, endColumn: r.endColumn }] : [])) } : {}),
  };
  return { result, locations, broken, refs };
}
