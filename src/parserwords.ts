/**
 * The messages of the parser (parser.ts) in English and in Japanese (DD-106,
 * DD-149): every error and every hint.
 */

import type { Locale, NodeType } from "./types.js";
import type { AfterArrow, HeaderWay, HeaderWord, OtherNotation } from "./statements.js";
import { inLanguage } from "./options.js";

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
  invalidReference: (text: string, wideAlias: boolean, hint?: string) =>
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
  legendText: "Expected the meaning of the arrow after '=' (legend --> = Text)",
  titleText: "Expected the text of the title after 'title' (title Text)",
  titleTwice: (line: number) => `A diagram has one title; it is written on line ${line} already`,
  phaseName: "Expected a name after 'phase' (phase Name)",
  groupLane: (alias: string) => `Undefined lane alias '${alias}' in a group (define the lane above the group line)`,
  groupTwice: (alias: string) => `Lane '${alias}' is written twice in the group`,
  groupOther: (alias: string, group: string) => `Lane '${alias}' is in the group '${group}' already; a lane can be in one group`,
  groupGap: (group: string, between: string, before: string, after: string) =>
    `The lanes of group '${group}' are not next to each other: '${between}' stands between '${before}' and '${after}' (define the lanes of a group in a row)`,
  groupAliases: "Expected the aliases of lanes, separated by commas, after 'group' (group A, B = Name)",
  groupName: "Expected the name of the group after '=' (group A, B = Name)",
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
  invalidSyntax: (line: string, hint?: string) => `Invalid syntax: '${line}'${hint ? ` (${hint})` : ""}`,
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
  /** What a text was likely meant to be ({@link Hint}), without the parentheses */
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

export type ParseWording = typeof EN;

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
  legendText: "「=」の後に矢印の意味を書いてください（「legend --> = 意味」）",
  titleText: "「title」の後にタイトルを書いてください（「title タイトル」）",
  titleTwice: (line) => `タイトルは 1 つだけです。すでに ${line} 行目に書かれています`,
  phaseName: "「phase」の後に名前を書いてください（「phase 名前」）",
  groupLane: (alias) => `グループのレーンの別名「${alias}」は定義されていません（グループの行より上でレーンを定義してください）`,
  groupTwice: (alias) => `レーン「${alias}」がグループに 2 回書かれています`,
  groupOther: (alias, group) => `レーン「${alias}」はすでにグループ「${group}」に入っています。レーンは 1 つのグループにしか入れません`,
  groupGap: (group, between, before, after) =>
    `グループ「${group}」のレーンが隣り合っていません。「${before}」と「${after}」の間に「${between}」があります（グループのレーンは続けて定義してください）`,
  groupAliases: "「group」の後にレーンの別名をカンマ区切りで書いてください（「group A, B = 名前」）",
  groupName: "「=」の後にグループの名前を書いてください（「group A, B = 名前」）",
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
export function parseWording(locale: Locale = "en"): ParseWording {
  return inLanguage(EN, JA, locale);
}
