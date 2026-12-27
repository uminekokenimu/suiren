/** Faulty texts that the reading refuses, and texts beside them that it reads. */

import { describe, it } from "node:test";
import assert from "node:assert";
import { locate, parse, SwimlaneProcessingError } from "../dist/index.js";
import { readSource } from "../dist/parser.js";
import { unseenAsCodes } from "../dist/helpers.js";

const LANES = "A = Sales\nB = Stock\n";

/** The error of a text that is refused */
function refused(source, options) {
  try {
    parse(source, options);
  } catch (error) {
    assert.ok(error instanceof SwimlaneProcessingError, String(error));
    return error;
  }
  assert.fail(`read: ${JSON.stringify(source)}`);
}

const labels = (source) => parse(source).nodes.map((node) => node.label);

describe("an arrow to a lane and no step", () => {
  /** The lines below the lanes, and the place of the reference */
  const cases = {
    "at the end": ["A: Offer --> B:", 3, 14, "B:"],
    "with the colon in full width": ["A: Offer --> B：", 3, 14, "B："],
    "across lanes": ["A: Offer --> A+B:", 3, 14, "A+B:"],
    "in the middle": ["A: Offer --> B: --> Pack", 3, 14, "B:"],
    "at the start": ["A: --> B: x", 3, 1, "A:"],
    "on the line that goes on": ["A: Offer -->\n  B:", 4, 3, "B:"],
    "as a member of a list": ["A: Offer --> {\n  B:\n}", 4, 3, "B:"],
    "behind a list": ["A: Offer --> {\n  B: x\n} --> B:", 5, 7, "B:"],
  };
  for (const [name, [body, line, column, text]] of Object.entries(cases)) {
    it(`is refused ${name}`, () => {
      const error = refused(LANES + body);
      assert.deepStrictEqual(
        [error.message, error.line, error.column],
        [`Invalid node reference '${text}' (expected 'LANE: Node Name')`, line, column],
      );
    });
  }

  it("leaves a name that ends in a colon, and a word that is no lane", () => {
    assert.deepStrictEqual(labels(`${LANES}A: Offer --> B: Note:`), ["Offer", "Note:"]);
    assert.deepStrictEqual(labels(`${LANES}A: Offer --> Note:`), ["Offer", "Note:"]);
    assert.deepStrictEqual(labels(`${LANES}A: Offer --> C:`), ["Offer", "C:"]);
    assert.deepStrictEqual(labels(`${LANES}A: Offer --> A+C:`), ["Offer", "A+C:"]);
  });
});

describe("one line with very many arrows", () => {
  /** More than a call takes as arguments */
  const MANY = 150_000;
  const line = `A = Sales\nA: x${" --> A: y".repeat(MANY)}`;

  it("is read", () => {
    assert.deepStrictEqual(labels(line), ["x", "y"]);
  });

  it("is read as a list member and behind a list", () => {
    const chain = `A: x${" --> A: y".repeat(MANY)}`;
    assert.deepStrictEqual(labels(`A = Sales\nA: a --> {\n${chain}\n} --> ${chain}`), ["a", "x", "y"]);
  });
});

describe("a source that is no text", () => {
  for (const [name, read] of Object.entries({ parse, locate, readSource })) {
    it(`is refused by ${name}`, () => {
      for (const source of [5, Buffer.from(LANES), undefined, null, ["A = Sales"]]) {
        assert.throws(() => read(source), { name: "RangeError", message: /^Argument 'source' must be a text, got / });
      }
    });
  }
});

describe("a name that shows nothing", () => {
  /** A zero-width space, a joiner, a variation selector, a Hangul filler, and two of them around a blank */
  const NOTHING = ["\u200B", "\u200D", "\uFE0F", "\u3164", "\u200B \u2060"];

  const said = (source) => {
    const { message, line, column } = refused(source);
    return { message, line, column };
  };

  for (const [k, nothing] of NOTHING.entries()) {
    it(`is no name of a step (${k})`, () => {
      // What is written, and how the same text reads with the name missing
      const pairs = [
        [`A: Offer --> B: ${nothing}`, "A: Offer --> B:"],
        [`A: ${nothing}`, "A:"],
        [`A: (Start) --> ${nothing}`, "A: (Start) --> "],
        [`${nothing} --> A: x`, `${" ".repeat(nothing.length)} --> A: x`],
        [`A: x -->${nothing}--> A: y`, `A: x -->${" ".repeat(nothing.length)}--> A: y`],
        [`ids\nA@5: ${nothing}`, "ids\nA@5:"],
        [`ids\n@5: ${nothing}`, "ids\n@5:"],
      ];
      for (const [written, missing] of pairs) {
        const [got, want] = [said(LANES + written), said(LANES + missing)];
        assert.deepStrictEqual(
          // The message quotes the text as written, the character that shows nothing as its code
          { ...got, message: got.message.replaceAll(unseenAsCodes(nothing), "").replace(/([AB0-9]): (?=')/g, "$1:") },
          { ...want, message: want.message },
          JSON.stringify(written),
        );
      }
    });

    it(`is no name of a lane, a phase or a group (${k})`, () => {
      assert.match(refused(`A = ${nothing}\nA: x`).message, /^Invalid syntax: /);
      assert.match(refused(`${LANES}phase ${nothing}\nA: x`).message, /^Expected a name after 'phase'/);
      assert.match(refused(`${LANES}group A, B = ${nothing}\nA: x`).message, /^Expected the name of the group/);
      assert.match(refused(`${LANES}mark ${nothing}`).message, /^Expected a step after 'mark'/);
    });
  }

  it("is none in a shape either, whose marks are then the name", () => {
    assert.deepStrictEqual(parse(`${LANES}A: (\u200B)`).nodes.map(({ label, type }) => [label, type]), [["(\u200B)", "normal"]]);
  });

  it("is read where something shows beside it, the character kept", () => {
    const names = ["Re\u200Bview", "\u200Bx", "\u{1F468}\u200D\u{1F469}", "\u2764\uFE0F"];
    for (const name of names) {
      assert.deepStrictEqual(labels(`${LANES}A: ${name} --> B: ${name}`), [name, name]);
      const { lanes, phases, groups } = parse(`A = ${name}\nphase ${name}\ngroup A = ${name}\nA: x`);
      assert.deepStrictEqual([lanes[0].displayName, phases[0].name, groups[0].name], [name, name, name]);
    }
  });
});

describe("a link, a note and a mark of a lane and no step", () => {
  /** What follows the lanes' alias in each statement: a mark takes no "=", which would be part of its step's name */
  const statements = { link: ["", " = https://x.example"], note: ["", " = x"], mark: ["", ""] };

  for (const reference of ["B:", "B：", "A+B:", "Z:"]) {
    it(`say the same of '${reference}', in both languages`, () => {
      for (const [word, [, rest]] of Object.entries(statements)) {
        const written = `${LANES}A: x\n${word} ${reference}${rest}`;
        const { message, line, column } = refused(written);
        assert.deepStrictEqual([message, line, column], [`Invalid node reference '${reference}' (expected 'LANE: Node Name')`, 4, 6], written);
        assert.strictEqual(refused(written, { locale: "ja" }).message, refused(`${LANES}A: x\nmark ${reference}`, { locale: "ja" }).message, written);
      }
    });
  }

  it("leaves a line below an arrow the step it was", () => {
    assert.deepStrictEqual(labels(`${LANES}A: x -->\n  link B: = y`), ["x", "link B: = y"]);
  });
});
