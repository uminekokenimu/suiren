/**
 * Tests for the plain helpers that say something about a text from outside
 * (helpers.ts): which characters show nothing, which link may be written
 * into a drawing; and for the check of a text that must be given (options.ts).
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { isSafeLink, unseenAsCodes, withoutUnseen } from "../dist/helpers.js";
import { argumentError, checkSource } from "../dist/options.js";
import { parse } from "../dist/index.js";

describe("characters that show nothing", () => {
  it("are taken out of a text: format characters, variation selectors, the Hangul fillers", () => {
    for (const unseen of ["\u200B", "\u200C", "\u200D", "\u2060", "\uFEFF", "\u00AD", "\uFE0F", "\u{E0101}", "\u3164", "\u115F", "\u034F"]) {
      assert.strictEqual(withoutUnseen(`a${unseen}b`), "ab", `U+${unseen.codePointAt(0).toString(16)}`);
      assert.strictEqual(withoutUnseen(unseen), "");
    }
  });

  it("leaves what a reader sees: letters, blanks, an emoji, and the format characters that are drawn", () => {
    for (const seen of ["Review", "入力 確認", "\u3000", "\u2800", "\u0600", "\u06DD", "\u{1F600}"]) {
      assert.strictEqual(withoutUnseen(seen), seen);
    }
    // A joiner and a selector go; the people of a family emoji stay
    assert.strictEqual(withoutUnseen("\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\uFE0F"), "\u{1F468}\u{1F469}\u{1F467}");
  });

  it("are written as their code points for a message, and nothing else changes", () => {
    assert.strictEqual(unseenAsCodes("Review\u200B"), "Review<U+200B>");
    assert.strictEqual(unseenAsCodes("\u200B"), "<U+200B>");
    assert.strictEqual(unseenAsCodes("a\u{E0101}b\uFEFF"), "a<U+E0101>b<U+FEFF>");
    assert.strictEqual(unseenAsCodes("入力 確認"), "入力 確認");
    // The same text twice: the pattern keeps no place between calls
    assert.strictEqual(unseenAsCodes("x\u200D"), "x<U+200D>");
    assert.strictEqual(unseenAsCodes("x\u200D"), "x<U+200D>");
  });

  it("stay as they are where they are part of what is seen: a form of a sign or an ideograph, an emoji of several, a joined script", () => {
    for (const seen of [
      // A selector behind a pictograph, the digit or sign of a key cap, an ideograph, a Mongolian letter
      "\u26A0\uFE0F", "\u2764\uFE0E", "1\uFE0F\u20E3", "#\uFE0F\u20E3", "*\uFE0F\u20E3", "\u845B\u{E0100}", "\u1820\u180B",
      // A joiner between pictographs, also behind a selector or a skin colour
      "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}", "\u{1F3F3}\uFE0F\u200D\u{1F308}", "\u{1F469}\u{1F3FD}\u200D\u{1F4BB}",
      // Joiners between letters or marks: Persian, also behind a vowel mark, Syriac, Mongolian, N'Ko, and scripts of India
      "\u0645\u06CC\u200C\u062E", "\u0650\u200C\u0647", "\u0712\u200D\u0713", "\u1820\u200C\u1821", "\u07CA\u200D\u07CB",
      "\u0915\u094D\u200D\u0937", "\u09B0\u200D\u09CD", "\u0A15\u200D\u0A16", "\u0A95\u200C\u0A96", "\u0B15\u200C\u0B16",
      "\u0B95\u200C\u0BB7", "\u0C15\u200C\u0C16", "\u0CB0\u200D\u0CCD", "\u0D4D\u200C\u0D15", "\u0DCA\u200D\u0DBB",
    ]) {
      assert.strictEqual(unseenAsCodes(seen), seen, [...seen].map((c) => c.codePointAt(0).toString(16)).join(" "));
    }
  });

  it("are written as codes wherever they are no part of what is seen", () => {
    for (const [text, shown] of [
      ["a\uFE0F", "a<U+FE0F>"],
      [" \uFE0F", " <U+FE0F>"],
      ["\uFE0F", "<U+FE0F>"],
      // A digit without the key cap behind the selector
      ["1\uFE0F", "1<U+FE0F>"],
      ["\u26A0\uFE0F\uFE0F", "\u26A0\uFE0F<U+FE0F>"],
      ["a\u200Db", "a<U+200D>b"],
      ["a\u200Cb", "a<U+200C>b"],
      ["\u{1F468}\u200C\u{1F469}", "\u{1F468}<U+200C>\u{1F469}"],
      ["\u{1F468}\u200Da", "\u{1F468}<U+200D>a"],
      ["\u0645\u200C", "\u0645<U+200C>"],
      ["\u0645\u200Ca", "\u0645<U+200C>a"],
      ["\u0645\u200C\u200C\u062E", "\u0645<U+200C><U+200C>\u062E"],
      // A digit of a joined script is no letter
      ["\u0967\u200D\u0968", "\u0967<U+200D>\u0968"],
      ["\u0645\u200B\u062E", "\u0645<U+200B>\u062E"],
    ]) assert.strictEqual(unseenAsCodes(text), shown);
  });
});

describe("a message of the reading that quotes a piece of the source", () => {
  const said = (line, options) => {
    try {
      parse(`A = L\nB = M\nA: X\n${line}`, options);
    } catch (e) {
      return e.message;
    }
    return assert.fail(`read: ${line}`);
  };

  it("writes a character that shows nothing as its code, in both languages", () => {
    assert.strictEqual(said("A: X --> B: \u200B"), "Invalid node reference 'B: <U+200B>' (expected 'LANE: Node Name')");
    assert.match(said("A: X --> B: \u200B", { locale: "ja" }), /「B: <U\+200B>」/);
    assert.strictEqual(said("B: \u00AD"), "Invalid syntax: 'B: <U+00AD>'");
  });

  it("quotes as written what is part of what is seen", () => {
    assert.strictEqual(said("\u26A0\uFE0F"), "Invalid syntax: '\u26A0\uFE0F'");
  });
});

describe("a link that may be written into a drawing", () => {
  it("is a relative path, a fragment, or an http(s) or mailto address", () => {
    for (const target of ["docs/order.md", "#step-3", "", "https://example.com/a?b=1", "HTTP://example.com", "mailto:someone@example.com"]) {
      assert.ok(isSafeLink(target), target);
    }
  });

  it("is no other scheme", () => {
    for (const target of ["javascript:alert(1)", "JavaScript:alert(1)", " javascript:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd", "docs/a:b"]) {
      assert.ok(!isSafeLink(target), target);
    }
  });
});

describe("a text that must be given", () => {
  it("passes when it is a text, an empty one too", () => {
    checkSource("source", "A = Sales");
    checkSource("source", "");
  });

  it("is refused when it is anything else, with its name and what was given", () => {
    for (const [value, shown] of [[5, "5"], [undefined, "undefined"], [null, "null"], [{}, "{}"], [["A = Sales"], '["A = Sales"]']]) {
      assert.throws(() => checkSource("source", value), { name: "RangeError", message: `Argument 'source' must be a text, got ${shown}` });
    }
    assert.throws(() => checkSource("markdown", Buffer.from("x")), /^RangeError: Argument 'markdown' must be a text, got /);
  });

  it("has the form of the error of an option, for an argument", () => {
    const error = argumentError("content.nodes[2].lane", "the alias of a lane", "X");
    assert.ok(error instanceof RangeError);
    assert.strictEqual(error.message, `Argument 'content.nodes[2].lane' must be the alias of a lane, got "X"`);
  });
});
