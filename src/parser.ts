/**
 * DSL parser for swimlane diagrams.
 * Converts text-based DSL to structured graph data.
 */

import type { ArrowHeads, Lane, LaneGroup, LegendEntry, LineStyle, Mode, Node, Edge, ParseResult, Phase, NodeMention, NodeType, Orientation, SourceLocations } from "./types.js";
import type { Locale } from "./accessibility.js";
import { SwimlaneProcessingError } from "./types.js";
import { localeError, stated } from "./options.js";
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

/**
 * The messages of the parser in one language (DD-106): every error and
 * every hint has a text in each, so that no message is added in one alone
 */
interface ParseWording {
  readonly listBraceEnd: string;
  readonly listBraceStart: string;
  readonly missingNode: string;
  readonly invalidReference: (text: string, wideAlias: boolean) => string;
  readonly undefinedLane: (alias: string, text: string) => string;
  readonly twoShapes: (step: string, first: NodeType, second: NodeType) => string;
  readonly arrowAfterList: string;
  readonly emptyList: string;
  readonly headerTwice: (what: HeaderWord) => string;
  readonly nestedList: string;
  readonly onlyStepsInList: string;
  readonly listLane: string;
  readonly legendArrow: (token: string) => string;
  readonly titleText: string;
  readonly titleTwice: (line: number) => string;
  readonly phaseName: string;
  readonly groupLane: (alias: string) => string;
  readonly groupTwice: (alias: string) => string;
  readonly groupOther: (alias: string, group: string) => string;
  readonly groupGap: (group: string, between: string, before: string, after: string) => string;
  readonly groupAliases: string;
  readonly noteEquals: string;
  readonly noteText: string;
  readonly noteAlone: string;
  readonly markAlone: string;
  readonly linkTarget: (target: string) => string;
  readonly linkTwice: (step: string, link: string) => string;
  readonly duplicateLane: (alias: string, arrow: string | undefined) => string;
  readonly closeWithoutList: string;
  readonly twoPhases: (step: string, first: string, second: string) => string;
  readonly laneAlias: (alias: string, name: string) => string;
  readonly invalidSyntax: (line: string, hint: string | null) => string;
  readonly listNotClosed: string;
  readonly noLanes: string;
  readonly barText: (step: string, note: boolean) => string;
  /** A step written across lanes with a lane twice */
  readonly spanTwice: (alias: string) => string;
  /** A step across lanes in a shape that cannot lie across lanes */
  readonly spanShape: (step: string, shape: NodeType) => string;
  /** A step across lanes written elsewhere with only some of its lanes, or with another set that shares a lane */
  readonly spanLanes: (step: string, first: string, firstLine: number, here: string) => string;
  /** The hints of {@link syntaxHint}, without their parentheses */
  readonly hint: {
    readonly fence: string;
    readonly headerPlace: string;
    readonly headerWords: (words: readonly string[], way: HeaderWay) => string;
    readonly otherHeader: (notation: OtherNotation) => string;
    readonly lane: (alias: string, name: string) => string;
    readonly end: string;
    readonly comment: string;
    readonly arrow: string;
  };
}

const EN: ParseWording = {
  listBraceEnd: "A list's '{' must end its line",
  listBraceStart: "A list's '}' must start its line",
  missingNode: "Missing node before or after an arrow",
  invalidReference: (text, wideAlias) => `Invalid node reference '${text}' (expected 'LANE: Node Name'${wideAlias ? ", the lane's alias in half-width letters" : ""})`,
  undefinedLane: (alias, text) => `Undefined lane alias '${alias}' in node '${text}'`,
  twoShapes: (step, first, second) => `Node '${step}' is used as both ${first} and ${second}`,
  arrowAfterList: "Expected an arrow after '}'",
  emptyList: "Empty list: write one step per line between '{' and '}'",
  headerTwice: (what) => `The first line names ${what === "orientation" ? "the orientation" : what === "numbered" ? "'numbered'" : "the mode"} twice`,
  nestedList: "Lists cannot be nested",
  onlyStepsInList: "Only steps can be listed between '{' and '}'",
  listLane: "The first member of a list that no step leads into must name its lane (LANE: Node Name)",
  legendArrow: (token) => `Invalid legend arrow '${token}' (use -->, ..>, ==>, ---, or one of them with < in front)`,
  titleText: "Expected the text of the title after 'title' (title Text)",
  titleTwice: (line) => `A diagram has one title; it is written on line ${line} already`,
  phaseName: "Expected a name after 'phase' (phase Name)",
  groupLane: (alias) => `Undefined lane alias '${alias}' in a group (define the lane above the group line)`,
  groupTwice: (alias) => `Lane '${alias}' is written twice in the group`,
  groupOther: (alias, group) => `Lane '${alias}' is in the group '${group}' already; a lane can be in one group`,
  groupGap: (group, between, before, after) =>
    `The lanes of group '${group}' are not next to each other: '${between}' stands between '${before}' and '${after}' (define the lanes of a group in a row)`,
  groupAliases: "Expected the aliases of lanes, separated by commas, after 'group' (group A, B = Name)",
  noteEquals: "Expected '=' and the text of the note after the step (note LANE: Step = Text)",
  noteText: "Expected the text of the note after '=' (note LANE: Step = Text)",
  noteAlone: "Expected a step and its note after 'note' (note LANE: Step = Text)",
  markAlone: "Expected a step after 'mark' (mark LANE: Step)",
  linkTarget: (target) => `Unsupported link target '${target}' (use a relative path, http(s), or mailto)`,
  linkTwice: (step, link) => `Node '${step}' already links to '${link}'`,
  duplicateLane: (alias, arrow) =>
    `Duplicate lane alias '${alias}'${arrow ? ` ('=${arrow}' is no arrow; an arrow is '-->' between two steps, each with its lane: '${alias}: Order --> S: Receive')` : ""}`,
  closeWithoutList: "'}' without an open list",
  twoPhases: (step, first, second) => `Node '${step}' stands alone under two phases ('${first}' and '${second}'); it can belong to one`,
  laneAlias: (alias, name) =>
    `Invalid lane alias '${alias}': an alias takes half-width letters, digits, and '_' and starts with no digit (write 'S = ${name}' and then 'S: Node Name')`,
  invalidSyntax: (line, hint) => `Invalid syntax: '${line}'${hint ? ` (${hint})` : ""}`,
  listNotClosed: "List is not closed: end it with a line starting with '}'",
  noLanes: "No lane definitions found",
  barText: (step, note) => `Node '${step}' is a fork/join bar, which ${note ? "shows no note" : "cannot be marked"}`,
  spanTwice: (alias) => `Lane '${alias}' is written twice in the lanes of the step`,
  spanShape: (step, shape) =>
    `Node '${step}' is a ${shape} and cannot lie across lanes (a step across lanes is a plain step, a subprocess, a data store or a document)`,
  spanLanes: (step, first, firstLine, here) =>
    `Step '${step}' is written across '${first}' on line ${firstLine} and with '${here}' here; write all its lanes here too ('${first}: ${step}'), or give one of the two steps another name`,
  hint: {
    fence: "a code fence belongs to Markdown; a .swim file holds the diagram alone, without the fence",
    headerPlace: "'swimlane' and its words stand on the first line, with only comments before it",
    headerWords: (words, way) =>
      `the first line takes ${words.join(", ")} after 'swimlane'${
        way === "rows" ? "; for lanes as rows write 'swimlane horizontal'" : way === "columns" ? "; lanes as columns, with the flow downward, are the default: 'swimlane' alone" : ""
      }`,
    otherHeader: (notation) =>
      `this is the first line of ${
        { flowchart: "a Mermaid flowchart", sequence: "a Mermaid sequence diagram", state: "a Mermaid state diagram", plantuml: "PlantUML" }[notation]
      }; a suiren diagram begins with 'swimlane' or with its lanes, 'S = Sales'`,
    lane: (alias, name) => `a lane is defined as '${alias} = ${name}', and its steps are written '${alias}: Step'`,
    end: "'end' closes a subgraph of Mermaid; a lane is defined as 'S = Sales' and needs no end",
    comment: "a comment begins with '#'",
    arrow: "an arrow is '-->' between two steps, each with its lane: 'C: Order --> S: Receive'",
  },
};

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
  invalidReference: (text, wideAlias) => `ステップの書き方が正しくありません：「${text}」（「別名: ステップ名」と書きます${wideAlias ? "。レーンの別名は半角英字で書きます" : ""}）`,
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
  },
};

/**
 * The messages for a language.
 *
 * @throws RangeError for a language other than "en" and "ja"
 */
function parseWording(locale: Locale = "en"): ParseWording {
  if (locale === "en") return EN;
  if (locale === "ja") return JA;
  throw localeError(locale);
}

// Regex patterns for parsing
const ALIAS = "[A-Za-z_][A-Za-z0-9_]*";
const LANE_PATTERN = new RegExp(`^(${ALIAS})\\s*[=＝]\\s*(.+)$`);
/** A node reference: "ALIAS: Name" */
const NODE_PATTERN = new RegExp(`^(${ALIAS})\\s*:\\s*(.+)$`);
/** A step across lanes: "S+L+C: Name" ("+" or "＋", the colon in either width); read so only when every part is a defined alias */
const SPAN_PATTERN = new RegExp(`^(${ALIAS}(?:\\s*[+＋]\\s*${ALIAS})+)\\s*[:：]\\s*(.+)$`);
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
}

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
 * shape markers from the name. Also for the steps that the rules of the
 * policy checks name (DD-089), which may keep or leave out the markers.
 *
 * @param label - Raw node label from DSL
 * @returns The type, the cleaned label, and where it starts in `label` (0-indexed)
 */
export function parseNodeLabel(label: string): { type: NodeType; label: string; start: number } {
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
 * Parses one node reference: "ALIAS: Name", or a bare "Name" in the lane
 * of the node written just before it (DD-047).
 *
 * @param text - Text of the reference (may have surrounding whitespace)
 * @param offset - 0-indexed position of `text` in the source line
 * @param lineNumber - 1-indexed line number for errors
 * @param laneAliases - Defined lane aliases
 * @param w - The words of the errors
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
  carriedLane: string | null = null
): NodeRef {
  const leading = text.length - text.trimStart().length;
  const trimmed = text.trim();
  const column = offset + leading + 1;
  if (trimmed === "{" || trimmed === "}") {
    throw new SwimlaneProcessingError({
      type: "ParseError",
      message: trimmed === "{" ? w.listBraceEnd : w.listBraceStart,
      line: lineNumber,
      column,
      details: { text: trimmed },
    });
  }
  const span = spanMatch(trimmed, laneAliases);
  if (span) {
    const parts = span[1].split(/\s*[+＋]\s*/);
    const twice = parts.find((alias, k) => parts.indexOf(alias) !== k);
    if (twice !== undefined) {
      throw new SwimlaneProcessingError({ type: "ParseError", message: w.spanTwice(twice), line: lineNumber, column, details: { alias: twice } });
    }
    const rawLabel = span[2];
    const { type, label, start } = parseNodeLabel(rawLabel);
    const nameColumn = column + trimmed.length - rawLabel.length + start;
    return { lane: parts[0], label, type, column, line: lineNumber, nameColumn, laneWritten: true, lanes: parts };
  }
  const match = nodeMatch(trimmed, laneAliases);
  if (!match && carriedLane !== null && trimmed !== "") {
    // A name without a lane stays in the lane of the node before it
    const { type, label, start } = parseNodeLabel(trimmed);
    return { lane: carriedLane, label, type, column, line: lineNumber, nameColumn: column + start, laneWritten: false };
  }
  if (!match) {
    throw new SwimlaneProcessingError({
      type: "ParseError",
      message: trimmed === "" ? w.missingNode : w.invalidReference(trimmed, /^[Ａ-Ｚａ-ｚ＿]/.test(trimmed)),
      line: lineNumber,
      column,
      details: { text: trimmed },
    });
  }
  const [, lane, rawLabel] = match;
  if (!laneAliases.has(lane)) {
    throw new SwimlaneProcessingError({
      type: "ParseError",
      message: w.undefinedLane(lane, trimmed),
      line: lineNumber,
      column,
      details: { alias: lane },
    });
  }
  // The raw label is the rest of the reference
  const { type, label, start } = parseNodeLabel(rawLabel);
  return { lane, label, type, column, line: lineNumber, nameColumn: column + trimmed.length - rawLabel.length + start, laneWritten: true };
}

/**
 * Parses a chain of node references separated by arrows. A node without
 * a lane takes the lane of the node before it; the first node takes
 * `carriedLane` (null: it must name its lane).
 *
 * @param text - Part of a source line
 * @param offset - 0-indexed position of `text` in the line
 * @param lineNumber - 1-indexed line number for errors
 * @param laneAliases - Defined lane aliases
 * @param carriedLane - Lane for a first node without one
 * @param w - The words of the errors
 * @returns The references and the arrows between them
 * @throws SwimlaneProcessingError for malformed references
 */
function parseChain(
  text: string,
  offset: number,
  lineNumber: number,
  laneAliases: ReadonlySet<string>,
  carriedLane: string | null,
  w: ParseWording
): Chain {
  const refs: NodeRef[] = [];
  const arrows: Arrow[] = [];
  let start = 0;
  let lane = carriedLane;
  const push = (end: number): void => {
    const ref = parseNodeRef(text.slice(start, end), offset + start, lineNumber, laneAliases, w, lane);
    refs.push(ref);
    lane = ref.lane;
  };
  for (const arrow of arrowMatches(text)) {
    const index = arrow.index ?? 0;
    push(index);
    arrows.push(readArrow(arrow));
    start = index + arrow[0].length;
  }
  push(text.length);
  return { refs, arrows };
}

/**
 * Parses a swimlane DSL string into structured data.
 *
 * Supported lines (see docs/DSL.md):
 * - `ALIAS = Display Name` defines a lane
 * - `ALIAS: Node` declares a node
 * - `ALIAS: Node --> ALIAS: Node [--> ...]` defines a chain of edges;
 *   `--Label-->` labels an edge; a node without `ALIAS:` is in the lane of
 *   the node before it (DD-047)
 * - `NODE --> {`, one member per line, then `} --> NODE` connects the
 *   nodes before and after the list to every member (DD-047)
 * - `link ALIAS: Node = target` links a node to another diagram or page
 * - `title Text` gives the diagram a visible title (DD-081)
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

/** Parses the source and records where lanes and nodes are written, with errors in the words given. */
function parseWithLocations(
  source: string,
  w: ParseWording,
  spans?: ReadonlyMap<string, SpanWritten>
): { result: ParseResult; locations: SourceLocations } {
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

  /** A step as messages name it: with all its lanes when it lies across lanes */
  const named = (lane: string, label: string): string => {
    const across = (spans ?? spanWritten).get(spanKey(lane, label));
    return `${across ? across.lanes.join("+") : lane}: ${label}`;
  };

  const addNode = (ref: NodeRef): string => {
    if (ref.lanes) {
      const written = ref.lanes.join("+");
      const set = [...ref.lanes].sort().join("+");
      for (const alias of ref.lanes) {
        const earlier = spanWritten.get(spanKey(alias, ref.label));
        if (earlier && [...earlier.lanes].sort().join("+") !== set) {
          throw new SwimlaneProcessingError({
            type: "ParseError",
            message: w.spanLanes(ref.label, earlier.lanes.join("+"), earlier.line, written),
            line: ref.line,
            column: ref.column,
            details: { lanes: [earlier.lanes, ref.lanes], lines: [earlier.line, ref.line] },
          });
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
      throw new SwimlaneProcessingError({
        type: "ParseError",
        message: w.spanLanes(ref.label, across.lanes.join("+"), across.line, ref.lane),
        line: ref.line,
        column: ref.column,
        details: { lanes: [across.lanes, [ref.lane]], lines: [across.line, ref.line] },
      });
    }
    const id = createNodeId(across ? across.lanes[0] : ref.lane, ref.label);
    const place = `${ref.line}:${ref.column}`;
    if (!mentions.has(place)) {
      mentions.set(place, { id, line: ref.line, column: ref.column, nameColumn: ref.nameColumn, nameEndColumn: ref.nameColumn + ref.label.length, laneWritten: ref.laneWritten });
    }
    const existing = nodeById.get(id);
    if (existing) {
      // A shaped reference turns a plain node into that shape; two different
      // shapes for one node are a mistake
      if (ref.type !== "normal" && ref.type !== existing.type) {
        if (existing.type !== "normal") {
          throw new SwimlaneProcessingError({
            type: "ParseError",
            message: w.twoShapes(named(ref.lane, ref.label), existing.type, ref.type),
            line: ref.line,
            column: ref.column,
            details: { node: id, shapes: [existing.type, ref.type] },
          });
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
  const listError = (message: string, line: number, column: number): SwimlaneProcessingError =>
    new SwimlaneProcessingError({ type: "ParseError", message, line, column, details: {} });

  /**
   * Closes a list: each member reads as its own line
   * "BEFORE --> MEMBER --> AFTER", so nodes and edges come out in the
   * same order as if the lines were written out
   */
  const closeList = (open: OpenList, content: string, lineNumber: number): void => {
    const brace = content.indexOf("}");
    const rest = content.slice(brace + 1);
    let after: Chain | null = null;
    let closing: Arrow | null = null;
    if (rest.trim() !== "") {
      const arrow = arrowMatches(rest).at(0);
      if (!arrow || arrow.index === undefined || rest.slice(0, arrow.index).trim() !== "") {
        throw listError(w.arrowAfterList, lineNumber, brace + 2);
      }
      closing = readArrow(arrow);
      const start = brace + 1 + arrow.index + arrow[0].length;
      after = parseChain(content.slice(start), start, lineNumber, laneAliases, null, w);
    }
    if (open.members.length === 0) throw listError(w.emptyList, open.line, open.column);
    for (const member of open.members) {
      const refs = [...(open.before ? [open.before] : []), ...member.refs, ...(after ? after.refs : [])];
      const arrows = [...(open.before ? [open.arrow!] : []), ...member.arrows, ...(after ? [closing!, ...after.arrows] : [])];
      addChain(refs, arrows);
    }
  };

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const lineNumber = lineIndex + 1;
    const content = halfWidthSyntax(stripComment(lines[lineIndex]));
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
          throw new SwimlaneProcessingError({
            type: "ParseError",
            message: w.headerTwice(isOrientation ? "orientation" : isNumbered ? "numbered" : "mode"),
            line: lineNumber,
            column: content.toLowerCase().lastIndexOf(word) + 1,
            details: { word },
          });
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
        closeList(list, content, lineNumber);
        list = null;
      } else if (line.endsWith("{")) {
        throw listError(w.nestedList, lineNumber, column);
      } else if (LANE_PATTERN.test(line) || linkParts(line) !== null) {
        throw listError(w.onlyStepsInList, lineNumber, column);
      } else {
        if (list.lane === null && list.members.length === 0 && !nodeMatch(content.trim(), laneAliases) && !spanMatch(content.trim(), laneAliases)) {
          // A fan-in list ("{" on its own line) has no step before it to take the lane from
          throw listError(w.listLane, lineNumber, column);
        }
        const member = parseChain(content, 0, lineNumber, laneAliases, list.lane, w);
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
        throw new SwimlaneProcessingError({
          type: "ParseError",
          message: w.legendArrow(token),
          line: lineNumber,
          column: content.indexOf(token) + 1,
          details: { arrow: token },
        });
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
        throw new SwimlaneProcessingError({
          type: "ParseError",
          message: w.titleText,
          line: lineNumber,
          column,
          details: {},
        });
      }
      if (title !== undefined) {
        throw new SwimlaneProcessingError({
          type: "ParseError",
          message: w.titleTwice(title.line),
          line: lineNumber,
          column,
          details: { line: title.line },
        });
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
        throw new SwimlaneProcessingError({
          type: "ParseError",
          message: w.phaseName,
          line: lineNumber,
          column,
          details: {},
        });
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
      const fail = (message: string, column: number, details: Record<string, unknown>): SwimlaneProcessingError =>
        new SwimlaneProcessingError({ type: "ParseError", message, line: lineNumber, column, details });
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
      throw new SwimlaneProcessingError({
        type: "ParseError",
        message: w.groupAliases,
        line: lineNumber,
        column: content.indexOf("group") + 1,
        details: { line },
      });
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
      const fail = (message: string, column: number): SwimlaneProcessingError =>
        new SwimlaneProcessingError({ type: "ParseError", message, line: lineNumber, column, details: { line } });
      const parts = word === "note" ? noteParts(rest) : null;
      const refText = word === "note" ? (parts ? parts.ref : rest) : rest;
      if (arrowMatches(refText).length === 0) {
        if (word === "note" && !parts) throw fail(w.noteEquals, start + 1);
        if (parts && parts.text === "") throw fail(w.noteText, restStart + parts.at + 1);
        const ref = parseNodeRef(refText, restStart, lineNumber, laneAliases, w);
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
      throw new SwimlaneProcessingError({
        type: "ParseError",
        message: line === "note" ? w.noteAlone : w.markAlone,
        line: lineNumber,
        column: content.indexOf(line) + 1,
        details: { line },
      });
    }

    // Link: makes a node point to another diagram or page
    const link = linkParts(line);
    if (link && (NODE_PATTERN.test(link.ref) || spanMatch(link.ref, laneAliases))) {
      const { ref: refText, target } = link;
      const offset = content.indexOf(refText);
      const id = addNode(parseNodeRef(refText, offset, lineNumber, laneAliases, w));
      const targetColumn = content.lastIndexOf(target) + 1;
      if (!SAFE_LINK_PATTERN.test(target)) {
        throw new SwimlaneProcessingError({
          type: "ParseError",
          message: w.linkTarget(target),
          line: lineNumber,
          column: targetColumn,
          details: { target },
        });
      }
      const record = nodeById.get(id)!;
      if (record.link !== undefined && record.link !== target) {
        throw new SwimlaneProcessingError({
          type: "ParseError",
          message: w.linkTwice(named(record.lane, record.label), record.link),
          line: lineNumber,
          column: targetColumn,
          details: { node: id, links: [record.link, target] },
        });
      }
      record.link = target;
      continue;
    }

    // Lane definition
    const laneMatch = line.match(LANE_PATTERN);
    if (laneMatch) {
      const [, alias, displayName] = laneMatch;
      if (laneAliases.has(alias)) {
        // A line of another notation, "C => S: Order", where C is a lane already (DD-084)
        const arrow = /^(=*>)\s*[A-Za-z_][A-Za-z0-9_]*\s*[:：]/.exec(displayName)?.[1];
        throw new SwimlaneProcessingError({
          type: "ParseError",
          message: w.duplicateLane(alias, arrow),
          line: lineNumber,
          column: content.indexOf(alias) + 1,
          details: { alias },
        });
      }
      laneAliases.add(alias);
      lanes.push({ alias, displayName: displayName.trim() });
      laneLocations.push({ alias, line: lineNumber, column: content.indexOf(alias) + 1 });
      continue;
    }

    if (line.startsWith("}")) {
      throw listError(w.closeWithoutList, lineNumber, content.indexOf("}") + 1);
    }

    // A list opened without a node before it: "{" alone
    if (line === "{") {
      list = { line: lineNumber, column: content.indexOf("{") + 1, before: null, arrow: null, members: [], lane: null };
      continue;
    }

    // Flow definition: split the line at every arrow
    const arrows = arrowMatches(content);
    if (arrows.length > 0) {
      const last = arrows[arrows.length - 1];
      const tailStart = (last.index ?? 0) + last[0].length;
      if (content.slice(tailStart).trim() === "{") {
        // "BEFORE --> {": a list follows
        const { refs, arrows: chainArrows } = parseChain(content.slice(0, last.index), 0, lineNumber, laneAliases, null, w);
        addChain(refs, chainArrows);
        const before = refs[refs.length - 1];
        list = {
          line: lineNumber,
          column: content.lastIndexOf("{") + 1,
          before,
          arrow: readArrow(last),
          members: [],
          lane: before.lane,
        };
        continue;
      }
      const { refs, arrows: chainArrows } = parseChain(content, 0, lineNumber, laneAliases, null, w);
      addChain(refs, chainArrows);
      continue;
    }

    // Standalone node declaration
    if (nodeMatch(line, laneAliases) || spanMatch(line, laneAliases)) {
      const ref = parseNodeRef(content, 0, lineNumber, laneAliases, w);
      const record = nodeById.get(addNode(ref))!;
      // A step written alone below a phase line belongs to that phase,
      // wherever it is written first (DD-075): the way to say where a
      // step belongs that several phases lead to
      if (phase !== undefined) {
        if (record.placed !== undefined && record.placed !== phase) {
          throw new SwimlaneProcessingError({
            type: "ParseError",
            message: w.twoPhases(named(record.lane, record.label), record.placed, phase),
            line: lineNumber,
            column: ref.column,
            details: { node: record.id, phases: [record.placed, phase] },
          });
        }
        record.phase = record.placed = phase;
      }
      continue;
    }

    // Unknown syntax. A lane whose alias is not in half-width letters is
    // the usual case in Japanese, and gets the way out (DD-065); a line of
    // another notation gets a hint (DD-083)
    const lane = laneLike(line);
    throw new SwimlaneProcessingError({
      type: "ParseError",
      message: lane ? w.laneAlias(lane.alias, lane.name) : w.invalidSyntax(line, syntaxHint(line, w.hint)),
      line: lineNumber,
      column: content.length - content.trimStart().length + 1,
      details: { line },
    });
  }

  if (list) {
    throw listError(w.listNotClosed, list.line, list.column);
  }

  // Validate at least one lane exists
  if (lanes.length === 0) {
    throw new SwimlaneProcessingError({
      type: "ParseError",
      message: w.noLanes,
      details: {},
    });
  }

  // A bar shows no text and no emphasis (DD-078, DD-080), wherever its shape is written
  const bar = nodeRecords.find((r) => r.type === "parallel" && r.noted !== undefined);
  if (bar) {
    const { word, line, column } = bar.noted!;
    throw new SwimlaneProcessingError({
      type: "ParseError",
      message: w.barText(`${bar.lane}: ${bar.label}`, word === "note"),
      line,
      column,
      details: { node: bar.id },
    });
  }

  if (!spans && spanWritten.size > 0) {
    // Every reference to a covered lane and the name is the step: read again with them known
    return parseWithLocations(source, w, spanWritten);
  }
  const refused = nodeRecords.find((r) => r.lanes !== undefined && NO_SPAN.has(r.type));
  if (refused) {
    const at = spans!.get(spanKey(refused.lane, refused.label))!;
    throw new SwimlaneProcessingError({
      type: "ParseError",
      message: w.spanShape(named(refused.lane, refused.label), refused.type),
      line: at.line,
      column: at.column,
      details: { node: refused.id, shape: refused.type },
    });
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
  const locations: SourceLocations = {
    lanes: laneLocations,
    nodes: nodeRecords.map((r) => ({ id: r.id, line: r.line, column: r.column })),
    edges: edgeLocations,
    mentions: [...mentions.values()].sort((a, b) => a.line - b.line || a.column - b.column),
    phases: phaseLocations,
    groups: groupLocations,
    ...(title ? { title: { line: title.line, column: title.column } } : {}),
  };
  return { result, locations };
}
