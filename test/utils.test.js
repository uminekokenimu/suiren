/**
 * Unit tests for utils.ts
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { applyEdits, isFullWidth, getTextWidth, getTextUnits, escapeXml, commentText, getTextEm, sourceLines } from "../dist/utils.js";

describe("isFullWidth", () => {
  it("returns false for ASCII characters", () => {
    assert.strictEqual(isFullWidth("a"), false);
    assert.strictEqual(isFullWidth("Z"), false);
    assert.strictEqual(isFullWidth("0"), false);
    assert.strictEqual(isFullWidth(" "), false);
    assert.strictEqual(isFullWidth("!"), false);
  });

  it("returns true for CJK characters", () => {
    assert.strictEqual(isFullWidth("日"), true);
    assert.strictEqual(isFullWidth("本"), true);
    assert.strictEqual(isFullWidth("語"), true);
    assert.strictEqual(isFullWidth("中"), true);
    assert.strictEqual(isFullWidth("文"), true);
  });

  it("returns true for Korean characters", () => {
    assert.strictEqual(isFullWidth("한"), true);
    assert.strictEqual(isFullWidth("글"), true);
  });

  it("returns true for fullwidth ASCII variants", () => {
    assert.strictEqual(isFullWidth("Ａ"), true); // Fullwidth A
    assert.strictEqual(isFullWidth("１"), true); // Fullwidth 1
  });

  it("handles empty string", () => {
    assert.strictEqual(isFullWidth(""), false);
  });
});

describe("getTextUnits", () => {
  it("counts ASCII characters as 1 unit each", () => {
    assert.strictEqual(getTextUnits("Hello"), 5);
    assert.strictEqual(getTextUnits("Test123"), 7);
  });

  it("counts CJK characters as 2 units each", () => {
    assert.strictEqual(getTextUnits("日本語"), 6);
    assert.strictEqual(getTextUnits("中文"), 4);
  });

  it("handles mixed ASCII and CJK", () => {
    assert.strictEqual(getTextUnits("Hello日本語"), 11); // 5 + 6
    assert.strictEqual(getTextUnits("Test中文Test"), 12); // 4 + 4 + 4
  });

  it("handles empty string", () => {
    assert.strictEqual(getTextUnits(""), 0);
  });
});

describe("getTextWidth", () => {
  it("calculates width with default unit width", () => {
    assert.strictEqual(getTextWidth("Hi", 10), 20); // 2 units * 10
    assert.strictEqual(getTextWidth("日本", 10), 40); // 4 units * 10
  });

  it("calculates width with custom unit width", () => {
    assert.strictEqual(getTextWidth("Hi", 5), 10);
    assert.strictEqual(getTextWidth("日本", 5), 20);
  });
});

describe("escapeXml", () => {
  it("escapes ampersand", () => {
    assert.strictEqual(escapeXml("A & B"), "A &amp; B");
  });

  it("escapes less than", () => {
    assert.strictEqual(escapeXml("<tag>"), "&lt;tag&gt;");
  });

  it("escapes greater than", () => {
    assert.strictEqual(escapeXml("a > b"), "a &gt; b");
  });

  it("escapes double quotes", () => {
    assert.strictEqual(escapeXml('say "hello"'), "say &quot;hello&quot;");
  });

  it("escapes single quotes", () => {
    assert.strictEqual(escapeXml("it's"), "it&#39;s");
  });

  it("handles multiple special characters", () => {
    assert.strictEqual(
      escapeXml('<a href="test">A & B</a>'),
      "&lt;a href=&quot;test&quot;&gt;A &amp; B&lt;/a&gt;"
    );
  });

  it("preserves normal text", () => {
    assert.strictEqual(escapeXml("Hello World 日本語"), "Hello World 日本語");
  });
});

describe("escapeXml and comments stay well-formed (DD-059)", () => {
  it("leaves out the characters XML does not allow", () => {
    assert.strictEqual(escapeXml("a\u0000b\u0001c\u0008d\u000Be\u000Cf\u001Fg\uFFFEh\uFFFFi"), "abcdefghi");
  });

  it("keeps tab, line feed, carriage return, and every other character", () => {
    assert.strictEqual(escapeXml("a\tb\nc\rd"), "a\tb\nc\rd");
    assert.strictEqual(escapeXml("𠮷田 👍 e\u0301 \u00A0\u200B\u3000"), "𠮷田 👍 e\u0301 \u00A0\u200B\u3000");
  });

  it("turns half a surrogate pair into U+FFFD and keeps whole pairs", () => {
    assert.strictEqual(escapeXml("a\uD83Db"), "a\uFFFDb");
    assert.strictEqual(escapeXml("a\uDC4Db"), "a\uFFFDb");
    assert.strictEqual(escapeXml("\uD83D\uDC4D"), "👍");
  });

  it("writes no double hyphen into a comment", () => {
    assert.strictEqual(commentText("Sales -- East"), "Sales - - East");
    assert.strictEqual(commentText("a---b"), "a- - -b");
    assert.strictEqual(commentText("a-b - c"), "a-b - c");
    assert.strictEqual(commentText("<a> & --"), "&lt;a&gt; &amp; - -");
  });
});

describe("getTextEm (DD-029)", () => {
  it("counts full-width characters as one em", () => {
    assert.strictEqual(getTextEm("日本語"), 3);
    assert.strictEqual(getTextEm("ＡＢＣ"), 3);
  });

  it("counts Japanese-width symbols as one em", () => {
    for (const char of ["※", "→", "①", "○", "…", "×", "°", "︰", "﹅"]) {
      assert.strictEqual(getTextEm(char), 1, char);
    }
  });

  it("gives wide Latin letters more room than narrow ones", () => {
    assert.ok(getTextEm("WWWW") > 4 * 0.94);
    assert.ok(getTextEm("iiii") < 4 * 0.3);
    assert.ok(getTextEm("W") > getTextEm("M") && getTextEm("M") > getTextEm("a"));
    // Helvetica widths plus a 10% margin
    assert.ok(Math.abs(getTextEm("a") - 0.556 * 1.1) < 1e-9);
  });

  it("estimates other half-width characters with an average", () => {
    for (const char of ["ก", "ع", "ש", "क", "ʃ"]) assert.strictEqual(getTextEm(char), 0.65, char);
    assert.strictEqual(getTextEm("ก", { wide: true }), 0.75);
  });

  it("keeps CJK characters one em wide in bold, as CJK fonts draw them (DD-118)", () => {
    assert.ok(Math.abs(getTextEm("お客様", { bold: true }) - 3) < 1e-9);
    assert.ok(Math.abs(getTextEm("ｼｽﾃﾑ", { bold: true }) - getTextEm("ｼｽﾃﾑ")) < 1e-9);
    // Latin in the same text still takes the bold factor, and so do symbols that Latin fonts draw
    assert.ok(Math.abs(getTextEm("営業Sales", { bold: true }) - (2 + getTextEm("Sales") * 1.1)) < 1e-9);
    assert.ok(Math.abs(getTextEm("※", { bold: true }) - 1.1) < 1e-9);
  });

  it("makes bold text wider", () => {
    assert.ok(Math.abs(getTextEm("Sales", { bold: true }) - getTextEm("Sales") * 1.1) < 1e-9);
  });

  it("uses 0.6 em per half-width character for monospace fonts", () => {
    assert.ok(Math.abs(getTextEm("iiWW", { monospace: true }) - 2.4) < 1e-9);
    assert.strictEqual(getTextEm("日本", { monospace: true }), 2);
  });

  it("measures wide fonts with their own widths, narrow letters above all (DD-046)", () => {
    // The wider of Verdana and DejaVu Sans, plus a 5% margin
    assert.ok(Math.abs(getTextEm("i", { wide: true }) - 0.278 * 1.05) < 1e-9); // DejaVu Sans
    assert.ok(Math.abs(getTextEm("I", { wide: true }) - 0.421 * 1.05) < 1e-9); // Verdana, with serifs
    assert.ok(Math.abs(getTextEm("W", { wide: true }) - 0.989 * 1.05) < 1e-9);
    // Narrow letters grow far more than wide ones
    const growth = (text) => getTextEm(text, { wide: true }) / getTextEm(text);
    assert.ok(growth("illicit") > 1.15 && growth("WWW") < 1.05, `${growth("illicit")} ${growth("WWW")}`);
    assert.strictEqual(getTextEm("日本", { wide: true }), 2);
    // Monospace wins over wide
    assert.ok(Math.abs(getTextEm("iiWW", { monospace: true, wide: true }) - 2.4) < 1e-9);
  });

  it("uses measured bold widths for wide fonts instead of a factor", () => {
    // S, a, l, e, s: the wider of Verdana Bold and DejaVu Sans Bold
    const bold = ((720 + 675 + 343 + 678 + 595) / 1000) * 1.05;
    assert.ok(Math.abs(getTextEm("Sales", { wide: true, bold: true }) - bold) < 1e-9);
    // Full-width characters keep one em in bold (DD-118)
    assert.ok(Math.abs(getTextEm("営業", { wide: true, bold: true }) - 2) < 1e-9);
  });

  it("scales half-width characters only", () => {
    assert.ok(Math.abs(getTextEm("Sales", { scale: 1.25 }) - getTextEm("Sales") * 1.25) < 1e-9);
    assert.ok(Math.abs(getTextEm("il", { wide: true, scale: 2 }) - getTextEm("il", { wide: true }) * 2) < 1e-9);
    assert.ok(Math.abs(getTextEm("ab", { monospace: true, scale: 1.5 }) - 1.8) < 1e-9);
    assert.ok(Math.abs(getTextEm("ก", { scale: 2 }) - 1.3) < 1e-9);
    assert.ok(Math.abs(getTextEm("éЖω", { scale: 2 }) - getTextEm("éЖω") * 2) < 1e-9);
    assert.strictEqual(getTextEm("日本", { scale: 2 }), 2);
    assert.strictEqual(getTextEm("ｶﾞｲﾄﾞ", { scale: 2 }), getTextEm("ｶﾞｲﾄﾞ"));
  });

  it("returns 0 for empty text", () => {
    assert.strictEqual(getTextEm(""), 0);
  });
});

describe("text widths by script (DD-067)", () => {
  const near = (actual, expected, text) => assert.ok(Math.abs(actual - expected) < 1e-9, `${text}: ${actual} instead of ${expected}`);

  it("measures Greek and Cyrillic letter by letter, like Latin", () => {
    // Arial's widths (or Inter's, where it is wider beyond its usual tenth), plus the 10% margin
    near(getTextEm("Ж"), 0.923 * 1.1, "Ж");
    near(getTextEm("г"), 0.398 * 1.1, "г");
    near(getTextEm("Ω"), 0.748 * 1.1, "Ω");
    near(getTextEm("ι"), 0.251 * 1.1, "ι");
    assert.ok(getTextEm("ШШШ") > 2 * getTextEm("ггг"));
    // A Russian name takes what a Latin one of its length takes, not an em per letter
    const russian = getTextEm("Проверка документов");
    assert.ok(russian > 9.5 && russian < 11.5, String(russian));
    assert.ok(getTextEm("Έλεγχος παραγγελίας") < 12);
  });

  it("measures them in the wide and the monospace metrics too", () => {
    near(getTextEm("Ж", { wide: true }), 1.077 * 1.05, "Ж wide");
    near(getTextEm("Ж", { wide: true, bold: true }), 1.224 * 1.05, "Ж wide bold");
    near(getTextEm("ω", { wide: true }), 0.837 * 1.05, "ω wide");
    near(getTextEm("Жω", { monospace: true }), 1.2, "monospace");
    near(getTextEm("Жω", { bold: true }), getTextEm("Жω") * 1.1, "bold");
  });

  it("measures the letters and signs of Latin-1", () => {
    near(getTextEm("é"), getTextEm("e"), "é");
    near(getTextEm("Ü"), getTextEm("U"), "Ü");
    assert.ok(getTextEm("Æ") > getTextEm("A") * 1.3);
    near(getTextEm("ß"), 0.611 * 1.1, "ß");
    assert.ok(getTextEm("©") > 0.7 && getTextEm("½") > 0.7);
    // The signs that Japanese fonts draw an em wide stay an em
    for (const char of ["§", "°", "×", "÷"]) assert.strictEqual(getTextEm(char), 1, char);
  });

  it("counts a letter with a mark from further on as the letter under it", () => {
    near(getTextEm("ě"), getTextEm("e"), "ě");
    near(getTextEm("Kiểm tra đơn đặt hàng"), getTextEm("Kiem tra don dat hang"), "Vietnamese");
    near(getTextEm("ě", { wide: true }), getTextEm("e", { wide: true }), "ě wide");
    near(getTextEm("ě", { wide: true, bold: true }), getTextEm("e", { wide: true, bold: true }), "ě wide bold");
    // Letters that are no letter with a mark: at least the letters they look like
    near(getTextEm("Łódź"), getTextEm("Lodz"), "Łódź");
    near(getTextEm("cœur"), getTextEm("coeur"), "cœur");
    // Something else altogether keeps the average
    near(getTextEm("ʃ"), 0.65, "ʃ");
  });

  it("gives no room to marks on another character and to format characters", () => {
    near(getTextEm("e\u0301"), getTextEm("e"), "combining acute");
    // Thai: four of seventeen characters sit above or below another
    near(getTextEm("ตรวจสอบใบสั่งซื้อ"), 13 * 0.65, "Thai");
    // Devanagari: the signs that stand beside a letter have their width, those above have none
    near(getTextEm("की"), 2 * 0.65, "Devanagari, spacing sign");
    near(getTextEm("जाँच"), 3 * 0.65, "Devanagari, sign above");
    near(getTextEm("שָׁלוֹם"), 4 * 0.65, "Hebrew points");
    // A soft hyphen, a zero-width space, a joiner, a direction mark
    near(getTextEm("co\u00ADop\u200B\u200D\u200E"), getTextEm("coop"), "format characters");
    // The voiced mark that follows a kana as a character of its own
    assert.strictEqual(getTextEm("か\u3099"), 1);
  });

  it("gives an emoji more than an em, and a flag as much as one emoji", () => {
    for (const emoji of ["👍", "📦", "✅", "🚚", "⭐"]) near(getTextEm(emoji), 1.35, emoji);
    near(getTextEm("🇯🇵"), 1.35, "flag");
    near(getTextEm("👍🏽"), 1.35, "skin tone");
    // A symbol asked to show as an emoji
    near(getTextEm("✔\uFE0F"), 1.35, "✔ with a variation selector");
    assert.strictEqual(getTextEm("✔"), 1);
    // Other symbols of those blocks: an em
    assert.strictEqual(getTextEm("🄰"), 1);
    assert.strictEqual(getTextEm("👍", { monospace: true }), 1.35);
  });

  it("counts half-width katakana as half an em and a margin", () => {
    near(getTextEm("ｶﾞｲﾄﾞ"), 5 * 0.55, "ｶﾞｲﾄﾞ");
    near(getTextEm("ｶ", { wide: true }), 0.55, "wide");
    near(getTextEm("ｶ", { monospace: true }), 0.55, "monospace");
  });
});

describe("applyEdits (DD-070)", () => {
  const edit = (line, column, endLine, endColumn, text) => ({ line, column, endLine, endColumn, text });

  it("replaces, inserts, and deletes by line and column, in any order", () => {
    const source = "A = One\nA: Begin --> A: End\n";
    assert.strictEqual(applyEdits(source, [edit(2, 17, 2, 20, "((End))"), edit(2, 4, 2, 9, "(Begin)")]), "A = One\nA: (Begin) --> A: ((End))\n");
    assert.strictEqual(applyEdits(source, [edit(2, 10, 2, 10, "--yes")]), "A = One\nA: Begin --yes--> A: End\n");
    assert.strictEqual(applyEdits(source, []), source);
  });

  it("takes the line end with an edit that reaches the next line, and keeps CRLF", () => {
    const source = "A = One\r\nB = Two\r\nA: x\r\n";
    assert.strictEqual(applyEdits(source, [edit(2, 1, 3, 1, "")]), "A = One\r\nA: x\r\n");
    // A column past the end of a line is the end of the line, before its line end
    assert.strictEqual(applyEdits(source, [edit(1, 99, 1, 99, "!")]), "A = One!\r\nB = Two\r\nA: x\r\n");
    assert.strictEqual(applyEdits("A = One\nA: x", [edit(2, 1, 2, 99, "")]), "A = One\n");
    assert.strictEqual(applyEdits("A = One", [edit(9, 1, 9, 1, "\nA: x")]), "A = One\nA: x");
  });

  it("takes a carriage return alone for a line end, alone or among others (DD-073)", () => {
    const source = "A = One\rB = Two\rA: x\r";
    assert.strictEqual(applyEdits(source, [edit(2, 1, 3, 1, "")]), "A = One\rA: x\r");
    assert.strictEqual(applyEdits(source, [edit(1, 99, 1, 99, "!"), edit(3, 4, 3, 5, "y")]), "A = One!\rB = Two\rA: y\r");
    // Three kinds of line ends in one text; a carriage return before a line feed is one line end with it
    const mixed = "a\rb\r\nc\nd";
    assert.strictEqual(applyEdits(mixed, [1, 2, 3, 4].map((line) => edit(line, 1, line, 2, String(line)))), "1\r2\r\n3\n4");
    assert.deepStrictEqual(sourceLines(mixed), ["a", "b", "c", "d"]);
    assert.deepStrictEqual(sourceLines("a\n\r\r\nb\r"), ["a", "", "", "b", ""]);
    assert.deepStrictEqual(sourceLines(""), [""]);
  });

  it("takes a line before the first for the first", () => {
    assert.strictEqual(applyEdits("ab\ncd", [edit(0, 1, 0, 2, "x")]), "xb\ncd");
  });

  it("counts columns in UTF-16 code units, as editors do", () => {
    assert.strictEqual(applyEdits("A: 受付😀 --> A: 完了", [edit(1, 4, 1, 8, "窓口")]), "A: 窓口 --> A: 完了");
  });

  it("refuses edits that overlap", () => {
    assert.throws(() => applyEdits("abcdef", [edit(1, 1, 1, 4, "x"), edit(1, 3, 1, 5, "y")]), RangeError);
    assert.strictEqual(applyEdits("abcdef", [edit(1, 1, 1, 3, "x"), edit(1, 3, 1, 5, "y")]), "xyef");
  });
});
