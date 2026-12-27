/**
 * What the parser reads and refuses, line by line (DD-047, DD-065, DD-128,
 * DD-130): every error with its place and its details, the lines that two
 * kinds of statement could take, and which of two faults is told. These
 * tables hold today's reading, also where another one would do: a change of
 * a row is a change that users see.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { checkDiagram, locate, parse, SwimlaneProcessingError } from "../dist/index.js";
import { readSource } from "../dist/parser.js";
import { arrowInComment, arrowsIn } from "../dist/statements.js";

/** Two lanes above most of the sources */
const LANES = "S = 営業\nL = 倉庫\n";
const BOTH = ["lane S = 営業", "lane L = 倉庫"];

/** Words by which the English message of each error is known */
const SAYS = {
  listBraceEnd: "'{' must end its line",
  listBraceStart: "'}' must start its line",
  missingNode: "Missing node before or after an arrow",
  arrowFirst: "no line begins with an arrow",
  arrowLast: "goes on with the next line, and",
  arrowLastInList: "a member of a list does not go on",
  invalidReference: "Invalid node reference",
  undefinedLane: "' in node '",
  twoShapes: "is used as both",
  arrowAfterList: "Expected an arrow after '}'",
  emptyList: "Empty list",
  headerTwice: "The first line names",
  nestedList: "Lists cannot be nested",
  onlyStepsInList: "Only steps can be listed",
  listLane: "must name its lane",
  legendArrow: "Invalid legend arrow",
  legendText: "Expected the meaning of the arrow",
  titleText: "Expected the text of the title",
  titleTwice: "A diagram has one title",
  phaseName: "Expected a name after 'phase'",
  groupLane: "in a group (define",
  groupTwice: "twice in the group",
  groupOther: "a lane can be in one group",
  groupGap: "are not next to each other",
  groupAliases: "Expected the aliases of lanes",
  groupName: "Expected the name of the group",
  noteEquals: "Expected '=' and the text of the note",
  noteText: "Expected the text of the note",
  noteAlone: "Expected a step and its note",
  markAlone: "Expected a step after 'mark'",
  linkTarget: "Unsupported link target",
  linkTwice: "already links to",
  duplicateLane: "Duplicate lane alias",
  closeWithoutList: "'}' without an open list",
  twoPhases: "stands alone under two phases",
  laneAlias: "Invalid lane alias",
  invalidSyntax: "Invalid syntax",
  listNotClosed: "List is not closed",
  noLanes: "No lane definitions found",
  barText: "is a fork/join bar, which",
  spanTwice: "twice in the lanes of the step",
  spanShape: "cannot lie across lanes",
  spanLanes: "is written across",
  idsNumber: "Invalid line 'ids",
  idsTwice: "The 'ids' line is written on line",
  idsPlace: "The 'ids' line must stand before",
  idNumber: "Invalid id in",
  idUnknown: "No step has the id",
  idTwoSteps: "a step that was renamed",
  idTwoIds: "a step has one id",
  idAsName: "is a name that begins with '@'",
  idNoName: "has a lane and an id but no name",
  idNoLane: "has no lane: no step",
};

/** The error of a source and its kind, or null when it reads */
function refusal(source) {
  try {
    parse(source);
  } catch (error) {
    assert.ok(error instanceof SwimlaneProcessingError, String(error));
    assert.strictEqual(error.type, "ParseError");
    const kinds = Object.keys(SAYS).filter((kind) => error.message.includes(SAYS[kind]));
    assert.strictEqual(kinds.length, 1, `${error.message}: ${kinds.join(", ")}`);
    return { error, kind: kinds[0], place: error.line === undefined ? "none" : `${error.line}:${error.column}` };
  }
  return null;
}

/** The kind and the place of the error of a source, "phaseName 3:1" */
function told(source) {
  const refused = refusal(source);
  assert.ok(refused, `reads: ${source}`);
  return `${refused.kind} ${refused.place}`;
}

/** What a source is read as, one text for each thing in it, or its error */
function readAs(source) {
  if (refusal(source)) return [`error ${told(source)}`];
  const d = parse(source);
  return [
    ...(d.title === undefined ? [] : [`title ${d.title}`]),
    ...d.lanes.map((l) => `lane ${l.alias} = ${l.displayName}`),
    ...(d.groups ?? []).map((g) => `group ${g.lanes.join("+")} = ${g.name}`),
    ...(d.legend ?? []).map((l) => `legend ${l.line} ${l.heads} = ${l.text}`),
    ...(d.phases ?? []).map((p) => `phase ${p.name}`),
    ...(locate(source).ids ? ["ids"] : []),
    ...d.nodes.map((n) => [`step ${(n.lanes ?? [n.lane]).join("+")}: ${n.label}`, n.idNumber && `@${n.idNumber}`, n.type !== "normal" && n.type, n.link && `link ${n.link}`, n.marked && "marked", ...(n.notes ?? []).map((t) => `note ${t}`)].filter(Boolean).join(", ")),
    ...d.edges.map((e) => [`arrow ${e.from} > ${e.to}`, e.label, e.line, e.heads].filter(Boolean).join(", ")),
  ];
}

/** Kind, source, "line:column", details, and words of the message that no detail holds */
const ERRORS = [
  ["listBraceEnd", "S = 営業\n S: X --> { --> S: Y", "2:11", { text: "{" }],
  ["listBraceEnd", `${LANES}S: 受付 ーー＞ L: 出荷 --> { --> S: Y`, "3:21", { text: "{" }],
  ["listBraceStart", "S = 営業\nS: X --> } --> S: Y", "2:10", { text: "}" }],
  ["missingNode", `${LANES}S: X --> --> S: Y`, "3:10", { text: "" }],
  ["missingNode", `${LANES}S: 受付 ーー＞  ＝＝＞ {`, "3:12", { text: "" }],
  ["missingNode", `${LANES}S: X --> {\n  --> S: Y\n}`, "4:3", { text: "" }],
  ["arrowFirst", `${LANES}  --> S: X`, "3:3", { text: "" }],
  ["arrowFirst", `${LANES}ーー＞ S: X`, "3:1", { text: "" }],
  ["arrowLast", `${LANES}  S: X --yes-->  # end`, "3:8", { arrow: "--yes-->" }, "and the text ends here"],
  ["arrowLast", `${LANES}S: 受付 ーーはいーー＞\n\nS: Y`, "3:7", { arrow: "ーーはいーー＞" }, "and that line is blank"],
  ["arrowLast", `${LANES}S: X -->\n# note\n  phase P`, "3:6", { arrow: "-->" }, "begins with no step: 'phase P'"],
  ["arrowLast", `${LANES}S: X --> {\n S: Y\n} ..>\n{`, "5:3", { arrow: "..>" }, "begins with no step: '{'"],
  ["arrowLast", `${LANES}S: X --> S: Y ==>`, "3:15", { arrow: "==>" }, "and the text ends here"],
  ["arrowLastInList", `${LANES}S: X --> {\n  S: Y --ok-->\n  S: Z\n}`, "4:8", { arrow: "--ok-->" }],
  ["invalidReference", `${LANES}X --> S: Y`, "3:1", { text: "X" }, "(expected 'LANE: Node Name'"],
  ["invalidReference", `${LANES}  Ｓ: X --> S: Y`, "3:3", { text: "Ｓ: X" }, "(expected 'LANE: Node Name', the lane's alias in half-width letters"],
  ["invalidReference", `${LANES}@5 --> S: Y`, "3:1", { text: "@5" }, "('@5' is"],
  ["invalidReference", `${LANES}note X = 文`, "3:6", { text: "X" }, "(expected 'LANE: Node Name'"],
  ["invalidReference", `${LANES}mark  注意：X`, "3:7", { text: "注意：X" }, "(expected 'LANE: Node Name'"],
  ["undefinedLane", `${LANES}S: X -->  Q: Y`, "3:11", { alias: "Q" }, "in node 'Q: Y'"],
  ["undefinedLane", `${LANES}Q: Y`, "3:1", { alias: "Q" }, "in node 'Q: Y'"],
  ["undefinedLane", `${LANES}note Q: Y = t`, "3:6", { alias: "Q" }, "in node 'Q: Y'"],
  ["undefinedLane", `${LANES}link Q: Y = a.md`, "3:6", { alias: "Q" }, "in node 'Q: Y'"],
  ["spanTwice", `${LANES}S+L ＋ S: X`, "3:1", { alias: "S" }],
  ["twoShapes", `${LANES}S: <X> --> S: (X)`, "3:12", { node: "S:X", shapes: ["decision", "start"] }, "Node 'S: X'"],
  ["twoShapes", `${LANES}S+L: [[X]]\n  L+S: [(X)]`, "4:3", { node: "S:X", shapes: ["subprocess", "datastore"] }, "Node 'S+L: X'"],
  ["arrowAfterList", `${LANES}S: X --> {\n  S: Y\n  }  S: Z --> S: W`, "5:4", {}],
  ["arrowAfterList", `${LANES}S: X --> {\n  S: Y\n  ｝ 済み`, "5:4", {}],
  ["emptyList", `${LANES}  S: X --> {\n\n}`, "3:12", {}],
  ["emptyList", `${LANES} ｛\n｝ --> S: X`, "3:2", {}],
  ["headerTwice", "# c\nswimlane horizontal numbered vertical", "2:30", { word: "vertical" }, "names the orientation twice"],
  ["headerTwice", "swimlane numbered Numbered", "1:19", { word: "numbered" }, "names 'numbered' twice"],
  ["headerTwice", " swimlane screen document", "1:18", { word: "document" }, "names the mode twice"],
  ["nestedList", `${LANES}S: X --> {\n  S: Y --> {\n}`, "4:3", {}],
  ["nestedList", `${LANES}{\n  {`, "4:3", {}],
  ["onlyStepsInList", `${LANES}S: X --> {\n  B = M\n}`, "4:3", {}],
  ["onlyStepsInList", `${LANES}S: X --> {\n  link S: X = a.md\n}`, "4:3", {}],
  ["listLane", `${LANES}{\n  受付\n}`, "4:3", {}],
  ["legendArrow", `${LANES} legend -x-> = 文`, "3:9", { arrow: "-x->" }],
  ["legendArrow", `${LANES}legend --ok--> = 文`, "3:8", { arrow: "--ok-->" }],
  ["legendArrow", `${LANES}legend -->x = 文`, "3:8", { arrow: "-->x" }],
  // A meaning that is missing or of which nothing shows, behind every arrow: `legend ==> =` is no lane named `=> =`
  ["legendText", `${LANES}legend --> =`, "3:1", {}],
  ["legendText", `${LANES}legend ==> =  # no meaning yet`, "3:1", {}],
  ["legendText", `${LANES}legend --> = \u200b`, "3:1", {}],
  ["legendText", `${LANES}  legend ==> = \u200b\u2060`, "3:3", {}],
  ["legendText", `${LANES}legend <==> ＝ \u200b`, "3:1", {}],
  ["titleText", "  title  \nS = 営業", "1:3", {}],
  ["titleTwice", "title T\nS = 営業\n  title 題", "3:3", { line: 1 }],
  ["phaseName", `${LANES}  phase  # c`, "3:3", {}],
  ["groupLane", "S = 営業\n group  S、Z ＝ 社内", "2:11", { alias: "Z" }],
  ["groupTwice", `${LANES}group S, L, S = G`, "3:13", { alias: "S" }],
  ["groupOther", `${LANES}group S = G\ngroup L，S = H`, "4:9", { alias: "S", groups: ["G", "H"] }],
  ["groupGap", `${LANES}C = 経理\n  group C, S = G`, "4:3", { lanes: ["S", "C"], between: "L" }],
  ["groupAliases", `${LANES}  group 営業 = G`, "3:3", { line: "group 営業 = G" }],
  ["groupName", `${LANES}  group S、L ＝`, "3:3", { line: "group S、L ＝" }],
  ["noteEquals", `${LANES}  note S: X`, "3:3", { line: "note S: X" }],
  ["noteText", `${LANES}note S: 受付 ＝`, "3:12", { line: "note S: 受付 ＝" }],
  ["noteText", `${LANES} note S: X =  # c`, "3:12", { line: "note S: X =" }],
  ["noteAlone", `${LANES} note`, "3:2", { line: "note" }],
  ["markAlone", `${LANES}  mark`, "3:3", { line: "mark" }],
  ["linkTarget", `${LANES}  link S: X = javascript:alert(1)`, "3:15", { target: "javascript:alert(1)" }],
  ["linkTwice", `${LANES}link S: X = a.md\nlink S: X ＝ b.md`, "4:13", { node: "S:X", links: ["a.md", "b.md"] }],
  ["duplicateLane", `${LANES}  S ＝ M`, "3:3", { alias: "S" }],
  ["duplicateLane", `${LANES}S ==> L: Order`, "3:1", { alias: "S" }, "('==>' is no arrow"],
  ["closeWithoutList", `${LANES}  }`, "3:3", {}],
  ["closeWithoutList", `${LANES} ｝ --> S: X`, "3:2", {}],
  ["twoPhases", `${LANES}phase P\nS: X\nphase Q\n  S: X`, "6:3", { node: "S:X", phases: ["P", "Q"] }],
  ["laneAlias", "  受付 ＝ Reception", "1:3", { line: "受付 ＝ Reception" }, "write 'S = Reception'"],
  ["laneAlias", "Ｓ=営業", "1:1", { line: "Ｓ=営業" }, "write 'S = 営業'"],
  ["invalidSyntax", `${LANES}  hello`, "3:3", { line: "hello" }, "Invalid syntax: 'hello'"],
  ["invalidSyntax", `${LANES}受付：X`, "3:1", { line: "受付：X" }, "Invalid syntax: '受付：X'"],
  ["invalidSyntax", `${LANES}  link @5 = a.md`, "3:3", { line: "link @5 = a.md" }, "ids are read below a line 'ids'"],
  ["invalidSyntax", `${LANES}Ｓ：X`, "3:1", { line: "Ｓ：X" }, "Invalid syntax: 'Ｓ：X'"],
  ["listNotClosed", `${LANES}  S: X --> {\nS: Y`, "3:12", {}],
  ["listNotClosed", `${LANES} {`, "3:2", {}],
  ["noLanes", "", "none", {}],
  ["noLanes", "title T\n# c", "none", {}],
  ["barText", `${LANES}note S: Bar = t\nS: [= Bar =]`, "3:1", { node: "S:Bar" }, "shows no note"],
  ["barText", `${LANES}S: [= Bar =]\n  mark S: Bar`, "4:3", { node: "S:Bar" }, "cannot be marked"],
  ["spanShape", `${LANES}S: A --> S+L: X\nL+S: <X>`, "3:10", { node: "S:X", shape: "decision" }, "Node 'S+L: X'"],
  ["spanShape", `${LANES}  S+L: (X)`, "3:3", { node: "S:X", shape: "start" }, "Node 'S+L: X'"],
  ["spanLanes", `${LANES}C = 経理\nS+L: X\n  L+C: X`, "5:3", { lanes: [["S", "L"], ["L", "C"]], lines: [4, 5] }, "Step 'X' is written across 'S+L' on line 4 and with 'L+C' here;"],
  ["spanLanes", `${LANES}S+L: X --> S: Y\nL: X --> S: Y`, "4:1", { lanes: [["S", "L"], ["L"]], lines: [3, 4] }, "Step 'X' is written across 'S+L' on line 3 and with 'L' here;"],
  ["spanLanes", `${LANES}L: X\nS+L: X`, "3:1", { lanes: [["S", "L"], ["L"]], lines: [4, 3] }, "Step 'X' is written across 'S+L' on line 4 and with 'L' here;"],
  ["idsNumber", `${LANES}  ids  03`, "3:8", { line: "ids  03" }],
  ["idsNumber", `${LANES}ids 1234567`, "3:5", { line: "ids 1234567" }],
  ["idsNumber", `${LANES}ids ５`, "3:5", { line: "ids ５" }],
  ["idsTwice", `${LANES}ids\n  ids 5`, "4:3", { line: "ids 5" }],
  ["idsPlace", `${LANES}S: X\n ids`, "4:2", { line: "ids" }],
  ["idNumber", `${LANES}ids\nS@pay: X`, "4:1", { text: "S@pay: X" }],
  ["idNumber", `${LANES}ids\nS: X --> S @5: Y`, "4:10", { text: "S @5: Y" }],
  ["idNumber", `${LANES}ids\nS: X --> @05`, "4:10", { text: "@05" }],
  ["idNumber", `${LANES}ids\nS@5: X --> @`, "4:12", { text: "@" }],
  ["idUnknown", `${LANES}ids\nS@2: X --> L@7: Y -->  @9`, "4:24", { id: 9 }, "Ids in use: @2 to @7"],
  ["idUnknown", `${LANES}ids\nS: X --> @3 --> @1`, "4:10", { id: 3 }],
  ["idUnknown", `${LANES}ids\nS@2: X --> @3`, "4:12", { id: 3 }, "Ids in use: @2"],
  ["idTwoSteps", `${LANES}ids\nS@2: X\n  S@2: Y`, "5:3", { id: 2, lines: [4, 5] }, "The id @2 is 'S: X' on line 4 and 'S: Y' on line 5"],
  ["idTwoSteps", `${LANES}ids\nS@2: X --> L@2: X`, "4:12", { id: 2, lines: [4, 4] }, "The id @2 is 'S: X' on line 4 and 'L: X' on line 4"],
  ["idTwoSteps", `${LANES}ids\nS+L@2: X\nS＠2：X`, "5:1", { id: 2, lines: [4, 5] }, "The id @2 is 'S+L: X' on line 4 and 'S: X' on line 5"],
  ["idTwoIds", `${LANES}ids\nS@2: X\nS: Y --> S@3: X`, "5:10", { node: "S:X", ids: [2, 3], lines: [4, 5] }],
  ["idAsName", `${LANES}ids\nS: @5`, "4:1", { text: "S: @5" }, "write '@5' alone"],
  ["idAsName", `${LANES}ids\nS: X --> S+L： @pay`, "4:10", { text: "S+L： @pay" }, "an id is a number"],
  ["idNoName", `${LANES}ids\n S@5`, "4:2", { id: 5 }, "write '@5' alone, or 'S@5: Node Name'"],
  ["idNoName", `${LANES}ids\nS: X --> S+L@5`, "4:10", { id: 5 }, "write '@5' alone, or 'S+L@5: Node Name'"],
  ["idNoLane", `${LANES}ids\n  @5: X`, "4:3", { id: 5 }, "'@5: X'"],
  ["idNoLane", `${LANES}ids\n@1 --> @2: X\n@2 --> @1: Y`, "4:8", { id: 2 }, "'@2: X'"],
  ["invalidSyntax", "  ```swimlane", "1:3", { line: "```swimlane" }, "a code fence belongs to Markdown"],
  ["invalidSyntax", `${LANES}swimlane`, "3:1", { line: "swimlane" }, "stand on the first line"],
  ["invalidSyntax", " swimlane LR", "1:2", { line: "swimlane LR" }, "after 'swimlane'; for lanes as rows write 'swimlane horizontal')"],
  ["invalidSyntax", "swimlane wide TD", "1:1", { line: "swimlane wide TD" }, "after 'swimlane'; lanes as columns, with the flow downward, are the default: 'swimlane' alone)"],
  ["invalidSyntax", "swimlane wide", "1:1", { line: "swimlane wide" }, "after 'swimlane')"],
  ["invalidSyntax", "graph LR", "1:1", { line: "graph LR" }, "first line of a Mermaid flowchart"],
  ["invalidSyntax", "sequenceDiagram", "1:1", { line: "sequenceDiagram" }, "first line of a Mermaid sequence diagram"],
  ["invalidSyntax", "stateDiagram", "1:1", { line: "stateDiagram" }, "first line of a Mermaid state diagram"],
  ["invalidSyntax", "@startuml x", "1:1", { line: "@startuml x" }, "first line of PlantUML"],
  ["invalidSyntax", "lane B: Billing", "1:1", { line: "lane B: Billing" }, "a lane is defined as 'B = Billing'"],
  ["invalidSyntax", "participant \"請求 係\" as B", "1:1", { line: "participant \"請求 係\" as B" }, "a lane is defined as 'B = 請求 係'"],
  ["invalidSyntax", "actor B as Billing", "1:1", { line: "actor B as Billing" }, "a lane is defined as 'B = Billing'"],
  ["invalidSyntax", "subgraph 請求 Team", "1:1", { line: "subgraph 請求 Team" }, "a lane is defined as 'T = 請求 Team'"],
  ["invalidSyntax", "|請求|", "1:1", { line: "|請求|" }, "a lane is defined as 'L = 請求'"],
  ["invalidSyntax", `${LANES} end`, "3:2", { line: "end" }, "closes a subgraph"],
  ["invalidSyntax", `${LANES}%% x`, "3:1", { line: "%% x" }, "a comment begins with '#'"],
  ["invalidSyntax", `${LANES} S@5: X`, "3:2", { line: "S@5: X" }, "ids are read below a line 'ids'"],
  ["invalidSyntax", `${LANES}X → Y`, "3:1", { line: "X → Y" }, "(an arrow is '-->'"],
  ["invalidSyntax", `${LANES}X -- Y`, "3:1", { line: "X -- Y" }, "(an arrow is '-->'"],
];

describe("every error of the parser: its place and its details", () => {
  it("has a row for every message of the table of words", () => {
    const text = readFileSync(new URL("../src/parserwords.ts", import.meta.url), "utf8");
    const table = text.slice(text.indexOf("\nconst EN = {"), text.indexOf("\n  hint: {"));
    const kinds = [...table.matchAll(/^ {2}(\w+):/gm)].map((m) => m[1]).sort();
    assert.ok(kinds.length > 40, String(kinds.length));
    assert.deepStrictEqual(Object.keys(SAYS).sort(), kinds);
    assert.deepStrictEqual([...new Set(ERRORS.map(([kind]) => kind))].sort(), kinds);
  });

  for (const [kind, source, place, details, words = ""] of ERRORS) {
    it(`${kind}: ${JSON.stringify(source)}`, () => {
      const refused = refusal(source);
      assert.ok(refused, "it reads");
      assert.deepStrictEqual([refused.kind, refused.place, refused.error.details], [kind, place, details]);
      assert.ok(refused.error.message.includes(words), refused.error.message);
    });
  }
});

/** Lines that two kinds of statement could take, and what they are read as */
const READINGS = [
  // A link line whose step does not hold is no link, and never another statement that reads
  ["S = 営業\nlink S+L: X = a.md", ["error invalidSyntax 2:1"]],
  [`${LANES}link S+L: X = a.md`, [...BOTH, "step S+L: X, link a.md"]],
  ["S = 営業\nlink S+L: X ==>\nS: Y", ["error invalidReference 2:1"]],
  [`${LANES}link S+L: X ==>\nS: Y`, [...BOTH, "step S+L: X, link =>", "step S: Y"]],
  [`${LANES}link S：X = a.md`, ["error invalidSyntax 3:1"]],
  [`${LANES}link S＋L：X = a.md`, [...BOTH, "step S+L: X, link a.md"]],
  [`${LANES}S: X\nlink @5 = a.md`, ["error invalidSyntax 4:1"]],
  [`${LANES}ids\nS@5: X\nlink @5 = a.md`, [...BOTH, "ids", "step S: X, @5, link a.md"]],
  // A colon in full width, and lanes joined by "+", count after lanes defined above
  ["L = 倉庫\nS：X", ["error invalidSyntax 2:1"]],
  [`${LANES}S：X`, [...BOTH, "step S: X"]],
  [`${LANES}S: X --> 注意：高温`, [...BOTH, "step S: X", "step S: 注意：高温", "arrow S:X > S:注意：高温"]],
  [`${LANES}S: X --> L：高温`, [...BOTH, "step S: X", "step L: 高温", "arrow S:X > L:高温"]],
  ["L = 倉庫\nL: X --> S：Y", ["lane L = 倉庫", "step L: X", "step L: S：Y", "arrow L:X > L:S：Y"]],
  ["S = 営業\nS: X --> S+L: Y", ["lane S = 営業", "step S: X", "step S: S+L: Y", "arrow S:X > S:S+L: Y"]],
  ["S = 営業\nS: X --> S+L：Y", ["lane S = 営業", "step S: X", "step S: S+L：Y", "arrow S:X > S:S+L：Y"]],
  [`${LANES}S: X --> S+L: Y`, [...BOTH, "step S: X", "step S+L: Y", "arrow S:X > S:Y"]],
  ["S = 営業\nS+L: Y", ["error invalidSyntax 2:1"]],
  // Below an arrow, a line that would be a link by itself is refused; else it is the next step
  ["S = 営業\nS: X -->\nlink S+L: P = q", ["lane S = 営業", "step S: X", "step S: link S+L: P = q", "arrow S:X > S:link S+L: P = q"]],
  [`${LANES}S: X -->\nlink S+L: P = q`, ["error arrowLast 3:6"]],
  ["S = 営業\nS: X -->\nlink P = q", ["lane S = 営業", "step S: X", "step S: link P = q", "arrow S:X > S:link P = q"]],
  ["S = 営業\nS: X -->\nlink Q: P = q", ["error arrowLast 2:6"]],
  ["S = 営業\nS: X -->\nlink S：P = q", ["lane S = 営業", "step S: X", "step S: link S：P = q", "arrow S:X > S:link S：P = q"]],
  ["S = 営業\nS: X -->\nlink @5 = q", ["lane S = 営業", "step S: X", "step S: link @5 = q", "arrow S:X > S:link @5 = q"]],
  ["S = 営業\nids\nS@5: X -->\nlink @5 = q", ["error arrowLast 3:8"]],
  // Below an arrow, what begins another statement is no step
  [`${LANES}S: X -->\nlegend --> = 文`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\nphase P`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\ntitle T`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\ngroup S = G`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\nnote S: Y`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\nmark S: Y`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\nnote`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\nmark`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\n// c`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\n%% c`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\n\`\`\``, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\nnote = 注記`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\nphase`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\nids 5`, [...BOTH, "step S: X", "step S: ids 5", "arrow S:X > S:ids 5"]],
  // Inside a list every line is a member, whatever it would be outside
  [`${LANES}S: X --> {\n  phase P\n}`, [...BOTH, "step S: X", "step S: phase P", "arrow S:X > S:phase P"]],
  [`${LANES}S: X\nphase P`, [...BOTH, "phase P", "step S: X"]],
  [`${LANES}S: X --> {\n  title T\n}`, [...BOTH, "step S: X", "step S: title T", "arrow S:X > S:title T"]],
  [`${LANES}S: X\ntitle T`, ["title T", ...BOTH, "step S: X"]],
  [`${LANES}S: X --> {\n  legend\n}`, [...BOTH, "step S: X", "step S: legend", "arrow S:X > S:legend"]],
  [`${LANES}S: X --> {\n  legend --> = 文\n}`, [...BOTH, "step S: X", "step S: legend", "step S: = 文", "arrow S:X > S:legend", "arrow S:legend > S:= 文"]],
  [`${LANES}S: X\nlegend --> = 文`, [...BOTH, "legend solid end = 文", "step S: X"]],
  [`${LANES}S: X --> {\n  note S: X = t\n}`, [...BOTH, "step S: X", "step S: note S: X = t", "arrow S:X > S:note S: X = t"]],
  [`${LANES}S: X --> {\n  mark S: X\n}`, [...BOTH, "step S: X", "step S: mark S: X", "arrow S:X > S:mark S: X"]],
  [`${LANES}mark S: X`, [...BOTH, "step S: X, marked"]],
  [`${LANES}S: X --> {\n  group S = G\n}`, [...BOTH, "step S: X", "step S: group S = G", "arrow S:X > S:group S = G"]],
  [`${LANES}S: X --> {\n  ids\n}`, [...BOTH, "step S: X", "step S: ids", "arrow S:X > S:ids"]],
  [`${LANES}ids\nS: X`, [...BOTH, "ids", "step S: X"]],
  [`${LANES}S: X --> {\n  swimlane\n}`, [...BOTH, "step S: X", "step S: swimlane", "arrow S:X > S:swimlane"]],
  [`${LANES}S: X --> {\n  link S+L P = q\n}`, ["error onlyStepsInList 4:3"]],
  // The order in which the kinds are tried: a word first, then its lane, then an arrow
  [`${LANES}title S: x --> S: y`, ["title S: x --> S: y", ...BOTH]],
  [`${LANES}S: X -->\ntitle S: x --> S: y`, ["error arrowLast 3:6"]],
  ["title：受付\ntitle: Y", ["error invalidSyntax 1:1"]],
  ["title = 題\ntitle: X", ["lane title = 題", "step title: X"]],
  ["title ＝ 題", ["lane title = 題"]],
  [`${LANES}phase S: x --> S: y`, [...BOTH, "phase S: x --> S: y"]],
  ["phase = 工程\nphase: X", ["lane phase = 工程", "step phase: X"]],
  ["phase ＝ 工程\nphase：X", ["lane phase = 工程", "step phase: X"]],
  [`${LANES}Plan ==> S: X`, [...BOTH, "lane Plan = => S: X"]],
  [`${LANES}S: X -->\nPlan ==> S: Y`, [...BOTH, "step S: X", "step S: Plan", "step S: Y", "arrow S:X > S:Plan", "arrow S:Plan > S:Y, thick"]],
  [`${LANES}S: X -->\nPlan = Y`, ["error arrowLast 3:6"]],
  [`${LANES}S: X --> {\n  Plan ==> S: Y\n}`, ["error onlyStepsInList 4:3"]],
  [`${LANES}S: X -->\n[= Bar =]`, [...BOTH, "step S: X", "step S: Bar, parallel", "arrow S:X > S:Bar"]],
  [`${LANES}S: X -->\n受付 = Reception`, ["error arrowLast 3:6"]],
  [`${LANES}S: X -->\n受付 ＝＝＞ L: Y`, [...BOTH, "step S: X", "step S: 受付", "step L: Y", "arrow S:X > S:受付", "arrow S:受付 > L:Y, thick"]],
  // note and mark take a line only without an arrow in the step
  [`${LANES}note S: X --> S: Y`, ["error invalidReference 3:1"]],
  ["note = 注記\nnote: X --> Y", ["lane note = 注記", "step note: X", "step note: Y", "arrow note:X > note:Y"]],
  [`${LANES}note S: X = a --> b`, [...BOTH, "step S: X, note a --> b"]],
  [`${LANES}note S: X --a = b--> S: Y`, [...BOTH, "step S: X --a, note b--> S: Y"]],
  ["note = 注記\nnote: X", ["lane note = 注記", "step note: X"]],
  ["note ＝ 注記\nnote：X", ["lane note = 注記", "step note: X"]],
  [`${LANES}mark S: X --> S: Y`, ["error invalidReference 3:1"]],
  ["mark = 印\nmark: X", ["lane mark = 印", "step mark: X"]],
  [`${LANES}mark S+L: X`, [...BOTH, "step S+L: X, marked"]],
  // group, legend, link, ids, and swimlane, or lanes with these names
  [`${LANES}group S: X --> S: Y`, ["error invalidReference 3:1"]],
  [`${LANES}group S --a=b--> S: Y`, ["error invalidReference 3:1"]],
  ["group = 班\ngroup: X", ["lane group = 班", "step group: X"]],
  [`${LANES}group S, L = G`, [...BOTH, "group S+L = G"]],
  [`${LANES}group 1x = y`, ["error groupAliases 3:1"]],
  [`${LANES}group S, L =`, ["error groupName 3:1"]],
  ["legend = 凡例\nlegend: X", ["lane legend = 凡例", "step legend: X"]],
  [`${LANES}legend ==> ＝ 急ぎ`, [...BOTH, "legend thick end = 急ぎ"]],
  ["link = 連携\nlink: X", ["lane link = 連携", "step link: X"]],
  [`${LANES}link S = a.md`, ["error laneAlias 3:1"]],
  [`${LANES}link S: a = b = c.md`, [...BOTH, "step S: a = b, link c.md"]],
  ["S = x\nlink S: a=b.md", ["lane S = x", "step S: a, link b.md"]],
  ["ids = 番号\nids: X", ["lane ids = 番号", "step ids: X"]],
  ["S = x\nids 5 = Y", ["error laneAlias 2:1"]],
  [`${LANES}ids --> S: X`, ["error invalidReference 3:1"]],
  [`${LANES}ids\nS: X -->\nids`, [...BOTH, "ids", "step S: X", "step S: ids", "arrow S:X > S:ids"]],
  ["S = 営業\nswimlane = X\nswimlane: Y", ["lane S = 営業", "lane swimlane = X", "step swimlane: Y"]],
  ["swimlane = 図\nswimlane: X", ["lane swimlane = 図", "step swimlane: X"]],
  [`${LANES}S: X -->\nswimlane`, ["error arrowLast 3:6"]],
  ["ids =番号", ["lane ids = 番号"]],
  ["ids ：X", ["error invalidSyntax 1:1"]],
  [`${LANES}ids 123456\nS@123456: X`, [...BOTH, "ids", "step S: X, @123456"]],
  [`${LANES}S\u000b:\u000b受\u000b付\u2028--> L: Y`, [...BOTH, "step S: 受 付", "step L: Y", "arrow S:受 付 > L:Y"]],
  // "@" with and without an ids line
  [`${LANES}S: X --> @5`, [...BOTH, "step S: X", "step S: @5", "arrow S:X > S:@5"]],
  [`${LANES}ids\nS@5: X --> S: Y --> @5`, [...BOTH, "ids", "step S: X, @5", "step S: Y", "arrow S:X > S:Y", "arrow S:Y > S:X"]],
  [`${LANES}S: X --> S@5: Y`, [...BOTH, "step S: X", "step S: S@5: Y", "arrow S:X > S:S@5: Y"]],
  [`${LANES}ids\nS: X --> S@5: Y`, [...BOTH, "ids", "step S: X", "step S: Y, @5", "arrow S:X > S:Y"]],
  [`${LANES}ids\nS: X --> info@example.com`, [...BOTH, "ids", "step S: X", "step S: info@example.com", "arrow S:X > S:info@example.com"]],
  [`${LANES}ids\nS: X --> S@example.com`, ["error idNumber 4:10"]],
  [`${LANES}ids\nS: X --> S@{ shape }`, [...BOTH, "ids", "step S: X", "step S: S@{ shape }", "arrow S:X > S:S@{ shape }"]],
  // Comments, braces, and names that hold signs
  [`${LANES}S: X#1 --> S: Y # c`, [...BOTH, "step S: X#1", "step S: Y", "arrow S:X#1 > S:Y"]],
  [`${LANES}S: X --> S: Y ＃ c --> S: Z`, [...BOTH, "step S: X", "step S: Y", "arrow S:X > S:Y"]],
  [`${LANES}S: X -->\n} --> S: Y`, ["error arrowLast 3:6"]],
  [`${LANES}{\nS: X\n} --> S: Y`, [...BOTH, "step S: X", "step S: Y", "arrow S:X > S:Y"]],
  [`${LANES}S: X -->\n{\nS: Y\n}`, [...BOTH, "step S: X", "step S: Y", "arrow S:X > S:Y"]],
  [`${LANES}S: a = b`, [...BOTH, "step S: a = b"]],
  ["S = a: b", ["lane S = a: b"]],
  ["S = a --> b", ["lane S = a --> b"]],
];

describe("lines that two kinds of statement could take", () => {
  for (const [source, reading] of READINGS) {
    it(JSON.stringify(source), () => assert.deepStrictEqual(readAs(source), reading));
  }

  it("cuts every reference and every name out of its line at the places it gives", () => {
    const lines = [
      "  S ＝ 営業",
      "L = 倉庫",
      " ids 12",
      "  S@5: <可？> ーーはいーー＞  L ：  [= 並列 =] --> 受付 # c",
      "\tS ＋ L@7 ： [[ 会議 ]] ..> @5 ==>",
      "# c",
      "  完了 --> {",
      "   (( 終 ))",
      "  L: no",
      " ｝ ーー＞ S：Ｘ",
      "note  @7 ＝ 文",
      " mark L : 受付",
      "link S+L@7: 会議 = a.md",
    ];
    const { locations, refs, broken } = readSource(lines.join("\n"));
    const cut = (line, from, to) => lines[line - 1].slice(from - 1, to - 1);
    assert.deepStrictEqual(refs.map((r) => `${r.line} ${r.id}|${cut(r.line, r.column, r.laneEndColumn)}|${cut(r.line, r.laneEndColumn, r.rawColumn)}|${cut(r.line, r.rawColumn, r.endColumn)}|`), [
      "4 S:可？|S|@5: |<可？>|",
      "4 L:並列|L| ：  |[= 並列 =]|",
      "4 L:受付|||受付|",
      "5 S:会議|S ＋ L|@7 ： |[[ 会議 ]]|",
      "5 S:可？||@5||",
      "7 S:完了|||完了|",
      "8 S:終|||(( 終 ))|",
      "9 L:no|L|: |no|",
      "10 S:Ｘ|S|：|Ｘ|",
      "11 S:会議||@7||",
      "12 L:受付|L| : |受付|",
      "13 S:会議|S+L|@7: |会議|",
    ]);
    assert.deepStrictEqual(locations.mentions.map((m) => `${m.line} ${cut(m.line, m.nameColumn, m.nameEndColumn)}${m.laneWritten ? "" : " (lane taken over)"}`), [
      "4 可？",
      "4 並列",
      "4 受付 (lane taken over)",
      "5 会議",
      "7 完了 (lane taken over)",
      "8 終 (lane taken over)",
      "9 no",
      "10 Ｘ",
      "12 受付",
      "13 会議",
    ]);
    assert.deepStrictEqual(broken, [{ line: 5, start: 27, end: 30, label: null, next: 7 }]);
    assert.deepStrictEqual([locations.lanes, locations.ids], [[{ alias: "S", line: 1, column: 3 }, { alias: "L", line: 2, column: 1 }], { line: 3, column: 2, endColumn: 8, highest: 12 }]);
  });
});

/** A line, its arrows ("place|arrow|label"), and what the parser makes of them, or null for a line it refuses */
const ARROWS = [
  ["S: X --> S: Y <--> S: Z ---  S: W", ["5|-->|", "14|<-->|", "24|---|"], ["plain", "both", "none"]],
  ["S: X --a--> S: Y <--a b--> S: Z --a--- S: W", ["5|--a-->|a", "17|<--a b-->|a b", "32|--a---|a"], ["a", "a b both", "a none"]],
  ["S: X ..> S: Y <..a..> S: Z ==> S: V <==a==> S: W", ["5|..>|", "14|<..a..>|a", "27|==>|", "36|<==a==>|a"], ["dotted", "a dotted both", "thick", "a thick both"]],
  ["S: X ーー＞ S: Y ＜ーー＞ S: Z ーーー S: W", ["5|ーー＞|", "14|＜ーー＞|", "24|ーーー|"], ["plain", "both", "none"]],
  ["S: X －－＞ S: Y －－a－－＞ S: Z －－－ S: W", ["5|－－＞|", "14|－－a－－＞|a", "26|－－－|"], ["plain", "a", "none"]],
  ["S: X ＝＝＞ S: Y ＝＝急ぎ＝＝＞ S: Z 。。＞ S: V ．．a．．＞ S: W", ["5|＝＝＞|", "14|＝＝急ぎ＝＝＞|急ぎ", "27|。。＞|", "36|．．a．．＞|a"], ["thick", "急ぎ thick", "dotted", "a dotted"]],
  ["S: X ーーはいーー＞ S: Y ーーサーバーーーー S: Z", ["5|ーーはいーー＞|はい", "18|ーーサーバーーーー|サーバー"], ["はい", "サーバー none"]],
  ["S: サーバーーー＞ S: Y --はいーー＞ S: Z", ["16|--はいーー＞|はい"], ["はい"]],
  ["S: 手順 ーー 補足 --> S: Y", ["12|-->|"], ["plain"]],
  ["S: X <==a -- b==> S: Y .. c == d", ["5|<==a -- b==>|a -- b"], ["a -- b thick both"]],
  ["S: a--b c--> S: Y # --> S: Z", ["4|--b c-->|b c"], ["b c"]],
  ["  # S: X --> S: Y", [], []],
  ["S: X --> S: Y --> {", ["5|-->|", "14|-->|"], null],
  ["S: X === S: Y ...> S: Z <-- S: W", ["15|..>|"], ["dotted"]],
];

/** A line, and where the "#" of its comment and the first arrow behind it stand */
const COMMENTS = [
  ["S: X # --> S: Y", { hash: 5, arrow: 7 }],
  ["S: X ＃ ーー＞ S: Y", { hash: 5, arrow: 7 }],
  ["S: X # --- end ---", null],
  ["S: X # a --- b", { hash: 5, arrow: 9 }],
  ["S: X#1 --> S: Y", null],
  ["  # S: X --> S: Y", null],
  ["S: X --> S: Y #", null],
  ["S: X # 注 ..a..> b", { hash: 5, arrow: 9 }],
];

describe("the arrows of one line", () => {
  for (const [line, arrows, read] of ARROWS) {
    it(line, () => {
      assert.deepStrictEqual(arrowsIn(line).map(({ start, end, label }) => `${start}|${line.slice(start, end)}|${label ?? ""}`), arrows);
      const source = `S = 営業\n${line}`;
      if (read === null) assert.ok(refusal(source));
      else assert.deepStrictEqual(parse(source).edges.map((e) => [e.label, e.line, e.heads].filter(Boolean).join(" ") || "plain"), read);
    });
  }

  for (const [line, place] of COMMENTS) {
    it(`in a comment: ${line}`, () => assert.deepStrictEqual(arrowInComment(line), place));
  }
});

/** A fault of each of the three places where the parser finds one: in the text of a line; at a lane, a name, or an id on the way down; where two places are tied together */
const FAULTS = { text: "phase", down: "S: x --> Q: y", end: "S: <X> --> S: (X)" };

/** The fault above, the one below, and which is told: without an ids line, and with one */
const PAIRS = [
  ["text", "down", "phaseName 3:1", "phaseName 4:1"],
  ["down", "text", "undefinedLane 3:10", "undefinedLane 4:10"],
  ["text", "end", "phaseName 3:1", "phaseName 4:1"],
  ["end", "text", "twoShapes 3:12", "phaseName 5:1"],
  ["down", "end", "undefinedLane 3:10", "undefinedLane 4:10"],
  ["end", "down", "twoShapes 3:12", "undefinedLane 5:10"],
];

/** A fault between two places; whether it needs an ids line; its error; whether it is told before a fault below it in a text without ids */
const TIES = [
  ["S: <X>\nS: (X)", false, "twoShapes 4:1", true],
  ["phase P\nS: X\nphase Q\nS: X", false, "twoPhases 6:1", true],
  ["link S: X = a\nlink S: X = b", false, "linkTwice 4:13", true],
  ["S+L: X\nS: X", false, "spanLanes 4:1", false],
  ["S: [= X =]\nnote S: X = t", false, "barText 4:1", false],
  ["S+L: <X>", false, "spanShape 3:1", false],
  ["S: A --> @9", true, "idUnknown 4:10", false],
  ["S@1: A --> S@1: B", true, "idTwoSteps 4:12", false],
  ["S@1: A --> S@2: A", true, "idTwoIds 4:12", false],
  ["@1 --> @2: X\n@2 --> @1: Y", true, "idNoLane 4:8", false],
];

/** Two faults in one line, in one statement, or both between places: the one that is told */
const SAME = [
  [`${LANES}S: X\nids 03`, "idsPlace 4:1"],
  [`${LANES}ids\nids 03`, "idsTwice 4:1"],
  [`${LANES}ids\nS: X\nids`, "idsTwice 5:1"],
  [`${LANES}note Q: X`, "noteEquals 3:1"],
  [`${LANES}note Q: X =`, "noteText 3:11"],
  [`${LANES}note Q: X = t`, "undefinedLane 3:6"],
  [`${LANES}S: <X>\nlink S: (X) = javascript:1`, "twoShapes 4:6"],
  [`${LANES}link S: X = a\nlink S: X = b:c`, "linkTarget 4:13"],
  [`${LANES}link Q: X = b:c`, "undefinedLane 3:6"],
  [`${LANES}title T\ntitle`, "titleText 4:1"],
  [`${LANES}group Z, Z = G`, "groupLane 3:7"],
  [`${LANES}group S = G\ngroup S, S = H`, "groupOther 4:7"],
  [`${LANES}group S = G\ngroup S, Z = H`, "groupOther 4:7"],
  [`${LANES}C = c\ngroup S, C, C = G`, "groupTwice 4:13"],
  [`${LANES}C = c\ngroup L = G\ngroup S, L, C = H`, "groupOther 5:10"],
  [`${LANES}S: X --> Q: Y --> {\n`, "undefinedLane 3:10"],
  [`${LANES}S: X --> --> Q: Y`, "missingNode 3:10"],
  [`${LANES}S+S+Q: X`, "invalidSyntax 3:1"],
  [`${LANES}S+S: X --> Q: Y`, "spanTwice 3:1"],
  [`${LANES}S: <X> --> S: (X) -->`, "arrowLast 3:19"],
  [`${LANES}S: X --> {\n} Y`, "arrowAfterList 4:2"],
  [`${LANES}S: X --> {\n} -->`, "arrowLast 4:3"],
  [`${LANES}S: X --> {\n} --> Q: Y`, "undefinedLane 4:7"],
  [`${LANES}S: X --> {\n S: Y -->  --> {\n}`, "nestedList 4:2"],
  [`${LANES}S: X --> {\n Q: Y -->\n}`, "undefinedLane 4:2"],
  [`${LANES}{\n B = {\n}`, "nestedList 4:2"],
  [`${LANES}{\n B = M\n}`, "onlyStepsInList 4:2"],
  [`${LANES}{\n S = \n}`, "listLane 4:2"],
  [`${LANES}S: X --> {\n Q: Y`, "undefinedLane 4:2"],
  [`${LANES}S: <X> --> {\n S: (X)`, "listNotClosed 3:12"],
  [`${LANES}S: <X> --> {\n S: (X)\n Q: Y\n}`, "undefinedLane 5:2"],
  [`${LANES}S: X --a--> \nphase`, "arrowLast 3:6"],
  [`${LANES}ids\nS@1: <A> --> S@1: (A) --> @7`, "idUnknown 4:27"],
  [`${LANES}ids\n@7 --> S@05: X`, "idNumber 4:8"],
  [`${LANES}ids\n@7 --> S@1: B\n@8`, "idUnknown 4:1"],
  [`${LANES}ids\n@8\n@3 --> @2: X\n@2 --> @3: Y`, "idUnknown 4:1"],
  [`${LANES}ids\nS+L: A --> S@1: A --> S@2: A`, "idTwoIds 4:23"],
  [`${LANES}ids\nS@1: <A> --> S@2: (A)`, "idTwoIds 4:14"],
  [`${LANES}ids\nS+S@05: X`, "idNumber 4:1"],
  [`${LANES}ids\nS+S+Q@5: X`, "undefinedLane 4:1"],
  [`${LANES}ids\nQ@5`, "idNoName 4:1"],
  [`${LANES}ids\nQ@5: X`, "undefinedLane 4:1"],
  [`${LANES}ids\nS+S: @5`, "idAsName 4:1"],
  [`${LANES}ids\nQ: @5`, "undefinedLane 4:1"],
  [`${LANES}S+L: <X>\nS: [= B =]\nnote S: B = t`, "barText 5:1"],
  [`${LANES}S+L: X\nS: [= B =]\nmark S: B\nL: X`, "barText 5:1"],
  [`${LANES}S+L: X --> S: X --> S: <Z> --> S: (Z)`, "twoShapes 3:32"],
  [`${LANES}S: X --> S: <Z> --> S: (Z)\nS+L: X`, "twoShapes 3:21"],
  [`${LANES}S: [= B =]\nmark S: B\nS: [= C =]\nnote S: A = t\nnote S: C = t`, "barText 4:1"],
  ["S: X", "undefinedLane 1:1"],
  ["phase P", "noLanes none"],
  ["{", "listNotClosed 1:1"],
  ["S = a\nS = b\nphase", "duplicateLane 2:1"],
];

describe("two faults in one source: which is told", () => {
  for (const [above, below, without, withIds] of PAIRS) {
    it(`${above} above ${below}`, () => {
      assert.strictEqual(told(`${LANES}${FAULTS[above]}\n${FAULTS[below]}`), without);
      assert.strictEqual(told(`${LANES}ids\n${FAULTS[above]}\n${FAULTS[below]}`), withIds);
    });
  }

  for (const [source, needsIds, fault, first] of TIES) {
    it(`${fault}, with another fault below it`, () => {
      assert.strictEqual(told(`${LANES}${needsIds ? "ids\n" : ""}${source}`), fault);
      for (const [below, kind, column] of [["phase", "phaseName", 1], ["S: x --> Q: y", "undefinedLane", 10], ["S: Z --> {\nS: W", "listNotClosed", 10]]) {
        const line = 3 + source.split("\n").length;
        if (!needsIds) assert.strictEqual(told(`${LANES}${source}\n${below}`), first ? fault : `${kind} ${line}:${column}`);
        assert.strictEqual(told(`${LANES}ids\n${source}\n${below}`), `${kind} ${line + 1}:${column}`);
      }
    });
  }

  for (const [source, fault] of SAME) {
    it(JSON.stringify(source), () => assert.strictEqual(told(source), fault));
  }
});

describe("several findings of the check on one line", () => {
  const list = (source) => checkDiagram(source).map((f) => `${f.severity} ${f.kind} ${f.line}:${f.column} ${f.nodes.join(" | ")}`.trim());

  it("gives the warnings first, then by line, then in the order of the rules", () => {
    const source = [
      "S = 営業",
      "L = 倉庫",
      "C => S: Order",
      "ids 2",
      "phase P",
      "phase Ｐ",
      "S@1: (Go) --> S@7: 受付 -> L: 出荷 --> サーバー <-- L: Q --> サーバ --> L",
      "  S: <可?> --> |yes| Ａ: 次 --> S: <可?> # --> L: X",
      "S: 受付  -> L: 出荷 --> （終わり） --はい--> S: <可?> --はい--> L: Z",
    ].join("\n");
    assert.deepStrictEqual(list(source), [
      "warning looks-like-arrow 3:1",
      "warning empty-lane 3:1",
      "warning empty-phase 5:1",
      "warning similar-phases 6:1",
      "warning looks-like-arrow 7:15 S:受付 -> L: 出荷",
      "warning looks-like-lane 7:62 S:L",
      "warning looks-like-step 7:41 S:サーバー | S:サーバ",
      "warning looks-like-label 8:15 S:|yes| Ａ: 次",
      "warning similar-names 9:1 S:受付 -> L: 出荷 | S:受付  -> L: 出荷",
      "warning looks-like-arrow 9:1 S:受付  -> L: 出荷",
      "warning looks-like-shape 9:21 S:（終わり）",
      "note low-ids-line 4:1",
      "note variant-names 7:54 S:サーバー | S:サーバ",
      "note no-way-out 7:62 S:L",
      "note missing-id 7:36 S:サーバー | S:サーバ | S:L | S:可? | S:|yes| Ａ: 次 | S:受付  -> L: 出荷 | S:（終わり） | L:Z",
      "note unlabeled-branch 8:11 S:可? | S:|yes| Ａ: 次",
      "note arrow-in-comment 8:38 S:可?",
      "note no-way-in 9:1 S:受付  -> L: 出荷",
      "note no-way-out 9:51 L:Z",
    ]);
  });

  it("places the finding about a low number at the word ids", () => {
    assert.deepStrictEqual(list("  # c\nS = 営業\n ids 2 # ours\nS@1: (受付) --> S@12: ((出荷))"), ["note low-ids-line 3:2"]);
  });
});
