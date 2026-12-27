/**
 * A text of only characters that show nothing is a missing text, in the
 * statements that have one: the title, a note, a link, and the legend. And
 * a group without a name is told that its name is missing.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../dist/index.js";

const LANES = "A = Sales\nB = Shipping\nA: x --> B: y\n";

/** Nothing that shows: single characters, several, and with blanks around and between */
const UNSEEN = ["\u200b", "\u200d", "\ufe0f", "\u3164", "\u{e0100}", "\u200b\u200b", " \u200b \u200d "];

/** Where the line is read as a step of a list or a chain, its name keeps them, as names do */
const IN_A_NAME = /\s*[\u200b\u200d\ufe0f\u3164\u{e0100}]/gu;

/** What reading a source gives: what was read, or the error with its place, without the codes of unseen characters */
function read(source, locale) {
  try {
    const { title, nodes, legend, groups } = parse(source, { locale });
    return { title, legend, groups, steps: nodes.map(({ label, notes, link }) => [label.replace(IN_A_NAME, ""), notes, link]) };
  } catch (error) {
    return { line: error.line, column: error.column, message: error.message.replace(/\s*<U\+[0-9A-F]+>/g, "") };
  }
}

const STATEMENTS = [
  ["title", "title #"],
  ["title", "  title　#"],
  ["a note", "note A: x = #"],
  ["a note", "note A: x=#"],
  ["a note", "note A: x＝#"],
  ["a note whose step has a \"=\"", "note A: a=b = #"],
  ["a link", "link A: x = #"],
  ["a link", "link A: x =#"],
  ["the legend", "legend --> = #"],
  ["the legend", "legend -x-> = #"],
  ["a group", "group A, B = #"],
  ["a group", "group A, B=#"],
];

describe("a text of only characters that show nothing", () => {
  it("is refused alone, as a blank is", () => {
    for (const statement of ["title #", "note A: x = #", "link A: x = #", "legend --> = #", "group A, B = #"]) {
      assert.ok(read(`${LANES}${statement.replace("#", "\u200b")}\n`).message, statement);
    }
  });

  for (const [what, statement] of STATEMENTS) {
    it(`is a blank in ${what}: ${JSON.stringify(statement)}`, () => {
      // Alone, and as the line after an arrow at a line's end
      for (const source of [`${LANES}${statement}\n`, `${LANES}A: x -->\n${statement}\n`]) {
        const blank = read(source.replace("#", " "));
        for (const unseen of UNSEEN) assert.deepEqual(read(source.replace("#", unseen)), blank, JSON.stringify(unseen));
      }
    });
  }

  it("stays part of a text beside characters that show", () => {
    assert.equal(read(`title a\u200b\n${LANES}`).title, "a\u200b");
    assert.equal(read(`${LANES}note A: x = \u200ba\n`).steps[0][1][0], "\u200ba");
    assert.equal(read(`${LANES}link A: x = a.md\u200b\n`).steps[0][2], "a.md\u200b");
    assert.equal(read(`${LANES}legend --> = a\u200b\n`).legend[0].text, "a\u200b");
    assert.equal(read(`A = Sales\nB = Shipping\ngroup A, B = \u200ba\nA: x --> B: y\n`).groups[0].name, "\u200ba");
  });
});

describe("a group line without a name", () => {
  const SAYS = {
    en: "Expected the name of the group after '=' (group A, B = Name)",
    ja: "「=」の後にグループの名前を書いてください（「group A, B = 名前」）",
  };
  for (const [locale, message] of Object.entries(SAYS)) {
    it(`says that the name is missing (${locale})`, () => {
      for (const name of ["", " ", ...UNSEEN]) {
        assert.deepEqual(read(`${LANES}  group A, B = ${name}\n`, locale), { line: 4, column: 3, message }, JSON.stringify(name));
      }
    });
  }

  it("keeps the sentence on the aliases where those are missing", () => {
    for (const line of ["group 1x = G", "group 1x =", "group A, = G", "group A B ="]) {
      assert.match(read(`${LANES}${line}\n`).message ?? "", /^Expected the aliases of lanes/, line);
    }
  });
});
