/**
 * Reading in two steps (DD-139): the statements as written between them.
 * They are plain data that a person can write by hand; step one gives them
 * for every text, also a damaged one, and knows no lanes and no ids.
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { SwimlaneProcessingError } from "../dist/index.js";
import { contentOf, readSource } from "../dist/parser.js";
import { statementsOf } from "../dist/statements.js";

const examples = new URL("../examples/", import.meta.url);
/** Every sample: its name and its text */
const SAMPLES = readdirSync(examples, { recursive: true })
  .filter((file) => file.endsWith(".swim"))
  .sort()
  .map((file) => [file, readFileSync(new URL(file.replaceAll("\\", "/"), examples), "utf8")]);

const step = (line, column, text, lanes, name, more = {}) => ({ line, column, text, lanes: lanes.map(([alias, at]) => ({ alias, column: at })), ...(name ? { name } : {}), ...more });
const name = (text, column, shape = "normal", rawColumn = column) => ({ text, shape, column, rawColumn });
const arrow = (line, column, endColumn, more = {}) => ({ line, column, endColumn, label: null, style: "solid", heads: "end", ...more });

/** A text, its statements written by hand, and what they mean: the steps, the arrows */
const BY_HAND = [
  {
    text: "swimlane numbered\nC = Clinic # the front desk\nP = Pharmacy\nC: (Visit) --> P: <Known?> ==new==> Register",
    written: {
      statements: [
        { kind: "header", line: 1, numbered: true },
        { kind: "lane", line: 2, column: 1, alias: "C", name: "Clinic" },
        { kind: "lane", line: 3, column: 1, alias: "P", name: "Pharmacy" },
        {
          kind: "flow",
          line: 4,
          steps: [
            step(4, 1, "C: (Visit)", [["C", 1]], name("Visit", 5, "start", 4)),
            step(4, 16, "P: <Known?>", [["P", 16]], name("Known?", 20, "decision", 19)),
            step(4, 37, "Register", [], name("Register", 37)),
          ],
          arrows: [arrow(4, 12, 15), arrow(4, 28, 36, { label: "new", labelColumn: 30, style: "thick" })],
        },
      ],
      comments: [{ line: 2, column: 12 }],
    },
    nodes: ["C:Visit start", "P:Known? decision", "P:Register normal"],
    edges: ["C:Visit > P:Known?", "P:Known? > P:Register new"],
  },
  {
    // A list over many lines, an arrow at a line's end, a step across lanes, and a colon in full width
    text: "C = 窓口\nP = 薬局\nC: 受付 --> {\n  P：確認\n  C+P: 相談\n} -->\nP: 会計",
    written: {
      statements: [
        { kind: "lane", line: 1, column: 1, alias: "C", name: "窓口" },
        { kind: "lane", line: 2, column: 1, alias: "P", name: "薬局" },
        {
          kind: "flow",
          line: 3,
          steps: [step(3, 1, "C: 受付", [["C", 1]], name("受付", 4))],
          arrows: [],
          list: {
            line: 3,
            column: 11,
            into: arrow(3, 7, 10),
            members: [
              { steps: [step(4, 3, "P：確認", [["P", 3]], name("確認", 5), { whole: name("P：確認", 3) })], arrows: [] },
              { steps: [step(5, 3, "C+P: 相談", [["C", 3], ["P", 5]], name("相談", 8), { whole: name("C+P: 相談", 3) })], arrows: [] },
            ],
            end: { line: 6, column: 1 },
            out: { arrow: arrow(6, 3, 6), steps: [step(7, 1, "P: 会計", [["P", 1]], name("会計", 4))], arrows: [] },
          },
        },
      ],
      comments: [],
    },
    nodes: ["C:受付 normal", "P:確認 normal", "P:会計 normal", "C:相談 normal C+P"],
    edges: ["C:受付 > P:確認", "P:確認 > P:会計", "C:受付 > C:相談", "C:相談 > P:会計"],
  },
  {
    // An id that stands above the place that names it, and statements about one step
    text: "C = Clinic\nids 7\nphase Morning\nC@2: Open --> @7\nC@7: Visit\nnote @7 = By phone\nlink C: Open = open.swim",
    written: {
      statements: [
        { kind: "lane", line: 1, column: 1, alias: "C", name: "Clinic" },
        { kind: "ids", line: 2, column: 1, endColumn: 6, text: "ids 7", highest: 7 },
        { kind: "phase", line: 3, column: 1, name: "Morning", nameColumn: 7 },
        {
          kind: "flow",
          line: 4,
          steps: [
            step(4, 1, "C@2: Open", [["C", 1]], name("Open", 6), { id: 2, whole: name("C@2: Open", 1) }),
            step(4, 15, "@7", [], undefined, { id: 7, whole: name("@7", 15) }),
          ],
          arrows: [arrow(4, 11, 14)],
        },
        {
          kind: "step",
          line: 5,
          step: step(5, 1, "C@7: Visit", [["C", 1]], name("Visit", 6), { id: 7, whole: name("C@7: Visit", 1) }),
          otherwise: { code: "invalidSyntax", line: 5, column: 1, args: ["C@7: Visit"], details: { line: "C@7: Visit" }, hint: { code: "ids", args: [] } },
        },
        { kind: "note", line: 6, column: 1, step: step(6, 6, "@7", [], undefined, { id: 7, whole: name("@7", 6) }), text: "By phone" },
        { kind: "link", line: 7, column: 1, step: step(7, 6, "C: Open", [["C", 6]], name("Open", 9)), target: "open.swim", targetColumn: 16 },
      ],
      comments: [],
    },
    nodes: ["C:Open normal @2 Morning open.swim", "C:Visit normal @7 Morning By phone"],
    edges: ["C:Open > C:Visit"],
  },
];

/** The keys that each form may have; a key that says what a lane or an id stands for would be a new one */
const KEYS = {
  written: ["comments", "statements"],
  place: ["column", "line"],
  header: ["fault", "kind", "line", "mode", "numbered", "orientation"],
  title: ["column", "kind", "line", "text"],
  ids: ["column", "endColumn", "fault", "highest", "kind", "line", "text"],
  lane: ["alias", "column", "kind", "line", "name"],
  group: ["column", "kind", "lanes", "line", "name"],
  phase: ["column", "kind", "line", "name", "nameColumn"],
  legend: ["heads", "kind", "line", "style", "text"],
  note: ["column", "kind", "line", "step", "text"],
  mark: ["column", "kind", "line", "step"],
  link: ["column", "fault", "kind", "line", "otherwise", "step", "target", "targetColumn"],
  step: ["kind", "line", "otherwise", "step"],
  flow: ["arrows", "fault", "kind", "line", "list", "steps"],
  fault: ["fault", "kind", "line"],
  list: ["column", "end", "fault", "into", "line", "members", "out"],
  chain: ["arrow", "arrows", "fault", "steps"],
  written_step: ["column", "fault", "id", "lanes", "line", "name", "needs", "text", "unless", "whole"],
  condition: ["fault", "step"],
  written_lane: ["alias", "column"],
  written_name: ["column", "rawColumn", "shape", "text"],
  written_arrow: ["column", "endColumn", "heads", "label", "labelColumn", "line", "style"],
};

/** Goes through all that the statements hold and compares the keys; gives the kinds and the keys seen */
function keysOf(written, seen = new Set()) {
  const has = (form, value) => {
    for (const key of Object.keys(value)) {
      assert.ok(KEYS[form].includes(key), `${form}.${key}`);
      seen.add(`${form}.${key}`);
    }
  };
  const stepKeys = (value) => {
    has("written_step", value);
    value.lanes.forEach((lane) => has("written_lane", lane));
    for (const reading of [value.name, value.whole]) if (reading) has("written_name", reading);
    for (const condition of [value.unless, value.needs]) {
      if (!condition) continue;
      has("condition", condition);
      stepKeys(condition.step);
    }
  };
  const chainKeys = ({ steps, arrows }) => {
    steps.forEach(stepKeys);
    arrows.forEach((each) => has("written_arrow", each));
  };
  has("written", written);
  written.comments.forEach((place) => has("place", place));
  for (const statement of written.statements) {
    has(statement.kind, statement);
    if (statement.step) stepKeys(statement.step);
    if (statement.kind !== "flow") continue;
    chainKeys(statement);
    const { list } = statement;
    if (!list) continue;
    has("list", list);
    if (list.end) has("place", list.end);
    if (list.into) has("written_arrow", list.into);
    for (const chain of [...list.members, ...(list.out ? [list.out] : [])]) {
      has("chain", chain);
      chainKeys(chain);
    }
    if (list.out) has("written_arrow", list.out.arrow);
  }
  return seen;
}

/** Every step and every arrow in the statements, in source order */
function piecesOf({ statements }) {
  const chains = statements.flatMap((s) => (s.kind !== "flow" ? [] : [s, ...(s.list ? [{ steps: [], arrows: s.list.into ? [s.list.into] : [] }, ...s.list.members, ...(s.list.out ? [{ steps: s.list.out.steps, arrows: [s.list.out.arrow, ...s.list.out.arrows] }] : [])] : [])]));
  return { steps: [...statements.flatMap((s) => (s.step ? [s.step] : [])), ...chains.flatMap((c) => c.steps)].sort((a, b) => a.line - b.line || a.column - b.column), arrows: chains.flatMap((c) => c.arrows) };
}

/** Lines that hang on what stands above them, and lines that are faults, in every kind */
const LINES = [
  "S：X", "S+L: X", "S＋L：X --> Y", "S: X --> S：Y", "S@5: X", "@5", "@x", "S@x: Y", "S @ 5: X", "A@{ shape: x }", "S:", "S: --> L: X", "note S+L: X = y", "mark @5",
  "link S+L: X = a.md", "link @5: X = a.md", "link S+L: X ==>", "link S: X = javascript:x", "link X", "phase P", "phase", "title 図", "title", "group S, L = G", "group S L = G", "ids", "ids 21", "ids 03",
  "legend ..> = 文", "legend -> = 文", "note S: X", "note S: X =", "note", "mark", "swimlane", "swimlane LR", "{", "{\n  X\n}", "{\n  S@5: --> X\n  Y -->\n}", "{\n  S = X\n  {\n}", "}", "} --> S: X", "S = 別名", "受付 = X", "end",
  "S: X --> {\n  Y\n} --> L: Z ==> Q", "S: X --> {\n} Y", "S: X -->\n{\n  Y\n} -->\n# c\n  link S+L: P = q", "S: X -->\nlink @5 = q", "S: X -->", "S: X -->\nphase P", "S: X --> --> Y", "S: X --> --> {", "--> S: X", "S: { --> }", "S: X --> { --> Y", "S: X # --> Y",
];

/** Texts with a line lost, cut, said twice, or with signs put into it, the same ones in every run */
function damaged(count) {
  let state = 139;
  const random = (below) => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor(state / 65536) % below;
  };
  const texts = SAMPLES.map(([, text]) => text).filter((text) => text.length < 6000);
  const signs = ["{", "}", "-->", "ーー＞", "@", "@5", ":", "：", "+", "=", "ids\n", "link ", "note ", "phase ", " # ", "\n", "\u2028", "｛", "\ud83d"];
  return Array.from({ length: count }, (_, k) => {
    if (k % 3 === 0) return Array.from({ length: 1 + random(5) }, () => LINES[random(LINES.length)]).join("\n");
    const lines = texts[random(texts.length)].split("\n");
    const at = random(lines.length);
    const cut = random(lines[at].length + 1);
    const kind = random(4);
    if (kind === 0) lines.splice(at, 1);
    else if (kind === 1) lines[at] = lines[at].slice(0, cut);
    else if (kind === 2) lines[at] = lines[at].slice(0, cut) + signs[random(signs.length)] + lines[at].slice(cut);
    else lines.splice(at, 0, LINES[random(LINES.length)]);
    return lines.join("\n");
  });
}

describe("step one: the text in, the statements as written out (DD-139)", () => {
  for (const { text, written } of BY_HAND) {
    it(`gives the statements written by hand: ${JSON.stringify(text)}`, () => assert.deepStrictEqual(statementsOf(text), written));
  }

  it("finds in every sample the steps where they are written, and is plain data", () => {
    for (const [file, text] of SAMPLES) {
      const written = statementsOf(text);
      assert.deepStrictEqual(JSON.parse(JSON.stringify(written)), written, file);
      const { steps } = piecesOf(written);
      const { refs, broken } = readSource(text);
      assert.deepStrictEqual(
        steps.map((s) => [s.line, s.column, s.column + s.text.length, s.name?.rawColumn]),
        refs.map((r) => [r.line, r.column, r.endColumn, r.nameless ? undefined : r.rawColumn]),
        file
      );
      assert.ok(broken.length <= piecesOf(written).arrows.length, file);
    }
  });

  it("cuts every piece out of its line at the places it gives", () => {
    for (const text of [...SAMPLES.map(([, sample]) => sample), ...LINES]) {
      const lines = text.split("\n");
      const written = statementsOf(text);
      const { steps, arrows } = piecesOf(written);
      for (const { line, column } of written.comments) assert.match(lines[line - 1][column - 1], /[#＃]/);
      for (const s of steps) {
        assert.strictEqual(lines[s.line - 1].slice(s.column - 1).startsWith(s.text), true, s.text);
        for (const lane of s.lanes) assert.ok(lines[s.line - 1].startsWith(lane.alias, lane.column - 1), s.text);
        for (const reading of [s.name, s.whole]) if (reading) assert.ok(lines[s.line - 1].startsWith(reading.text, reading.column - 1), s.text);
      }
      for (const a of arrows) {
        assert.match(lines[a.line - 1].slice(a.column - 1, a.endColumn - 1), /^<?(?:---|(?:--|\.\.|==).*(?:>|---))$/);
        if (a.label !== null) assert.ok(lines[a.line - 1].startsWith(a.label, a.labelColumn - 1), a.label);
      }
    }
  });

  it("gives statements for every text and never throws, the faults among them", () => {
    let faults = 0;
    for (const text of ["", "\n\n", "# c", "\u0000", "{", "}", "-->", ...LINES, ...damaged(600)]) {
      const written = statementsOf(text);
      assert.deepStrictEqual(JSON.parse(JSON.stringify(written)), written, text);
      faults += written.statements.filter((s) => s.kind === "fault").length;
      // Nothing is left out: every line with content is in a statement
      const first = text.split(/\r\n|\n|\r/).findIndex((line) => /[^\s#＃\u0000-\u001f\u2028]/.test(line) && !/^\s*[#＃]/.test(line));
      if (first >= 0) assert.strictEqual(written.statements[0].line, first + 1, text);
    }
    assert.ok(faults > 100, String(faults));
  });

  it("goes on after a fault", () => {
    const { statements } = statementsOf("phase\nS = 営業\nS: X -->\n\nend\nS: Y");
    assert.deepStrictEqual(statements.map((s) => `${s.kind} ${s.line}`), ["fault 1", "lane 2", "flow 3", "fault 5", "step 6"]);
    assert.strictEqual(statements[2].fault.code, "arrowLast");
  });

  it("knows no lanes and no ids: a line gives the same whatever is defined above it", () => {
    for (const line of LINES) {
      const [defined, plain] = ["title T\nS = 営業\nL = 倉庫\nids", "title T\n\n\n"].map((above) => statementsOf(`${above}\n${line}`).statements.filter((s) => s.line > 4));
      assert.deepStrictEqual(defined, plain, line);
    }
  });

  it("has the keys of the forms and no others", () => {
    const seen = new Set();
    const texts = [...LINES, "swimlane horizontal screen numbered screen", "# c", ...SAMPLES.map(([, sample]) => sample)];
    for (const text of texts) keysOf(statementsOf(text), seen);
    assert.deepStrictEqual([...seen].sort(), Object.entries(KEYS).flatMap(([form, keys]) => keys.map((key) => `${form}.${key}`)).sort());
  });
});

describe("the reading hands out the statements (DD-139)", () => {
  it("gives with the content the statements of step one, for every sample", () => {
    for (const [file, text] of SAMPLES) assert.deepStrictEqual(readSource(text).written, statementsOf(text), file);
  });
});

describe("step two: the statements in, the content out (DD-139)", () => {
  for (const { text, written, nodes, edges } of BY_HAND) {
    it(`reads the statements written by hand: ${JSON.stringify(text)}`, () => {
      const reading = contentOf(written);
      assert.deepStrictEqual(
        reading.result.nodes.map((n) => [n.id, n.type, n.idNumber && `@${n.idNumber}`, n.lanes?.join("+"), n.phase, n.notes, n.link].filter(Boolean).join(" ")),
        nodes
      );
      assert.deepStrictEqual(reading.result.edges.map((e) => `${e.from} > ${e.to}${e.label ? ` ${e.label}` : ""}`), edges);
      assert.deepStrictEqual(reading, readSource(text));
    });
  }

  it("chooses between the two readings of a reference by what stands above it", () => {
    const statements = [
      { kind: "lane", line: 1, column: 1, alias: "S", name: "Sales" },
      { kind: "flow", line: 2, steps: [step(2, 1, "S: X", [["S", 1]], name("X", 4)), step(2, 10, "L：Y", [["L", 10]], name("Y", 12), { whole: name("L：Y", 10) })], arrows: [arrow(2, 6, 9)] },
    ];
    assert.deepStrictEqual(contentOf({ statements, comments: [] }).result.nodes.map((n) => n.id), ["S:X", "S:L：Y"]);
    statements.unshift({ kind: "lane", line: 1, column: 1, alias: "L", name: "Stock" });
    assert.deepStrictEqual(contentOf({ statements, comments: [] }).result.nodes.map((n) => n.id), ["S:X", "L:Y"]);
  });

  it("tells a fault in the words of the language", () => {
    const written = { statements: [{ kind: "fault", line: 3, fault: { code: "invalidSyntax", args: ["end"], hint: { code: "end", args: [] }, line: 3, column: 2, details: { line: "end" } } }], comments: [] };
    const told = (locale) => {
      try {
        contentOf(written, { locale });
      } catch (error) {
        assert.ok(error instanceof SwimlaneProcessingError);
        assert.deepStrictEqual([error.type, error.line, error.column, error.details], ["ParseError", 3, 2, { line: "end" }]);
        return error.message;
      }
      return assert.fail("it reads");
    };
    assert.match(told("en"), /^Invalid syntax: 'end' \('end' closes a subgraph/);
    assert.match(told("ja"), /^書き方が正しくありません：「end」（「end」は/);
  });

  it("gives the reader's own result from a copy of the statements as text, for every sample and for damaged texts", () => {
    const outcome = (read) => {
      try {
        return read();
      } catch (error) {
        assert.ok(error instanceof SwimlaneProcessingError, String(error?.stack));
        return error.toJSON();
      }
    };
    for (const text of [...SAMPLES.map(([, sample]) => sample), ...damaged(300)]) {
      const copy = JSON.parse(JSON.stringify(statementsOf(text)));
      assert.deepStrictEqual(outcome(() => contentOf(copy)), outcome(() => readSource(text)), text);
    }
  });
});
