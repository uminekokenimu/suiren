/**
 * Unit tests for wrap.ts: line breaking of names (DD-034, DD-064)
 */

import { describe, it } from "node:test";
import assert from "node:assert";
import { wrapText } from "../dist/wrap.js";
import { getTextEm } from "../dist/utils.js";
import { rng } from "./generators.js";
import { wrapProblems } from "./generators.js";

/** Wraps and joins the lines with "|", so that a test reads like the drawing */
const wrap = (text, em) => wrapText(text, em).join("|");

describe("wrapText keeps words whole (DD-034)", () => {
  it("balances lines without breaking a word that fits", () => {
    assert.deepStrictEqual(wrapText("Request token", 6), ["Request", "token"]);
    assert.deepStrictEqual(wrapText("Release v2.1", 5), ["Release", "v2.1"]);
    assert.deepStrictEqual(wrapText("Production Planning", 5), ["Production", "Planning"]);
  });

  it("keeps a word up to twice the width on its own line, and breaks longer ones", () => {
    assert.deepStrictEqual(wrapText("Manufacturing", 5), ["Manufacturing"]);
    const url = wrapText("https://example.com/a/very/long/path/to/a/page", 5);
    assert.ok(url.length > 2 && url.join("") === "https://example.com/a/very/long/path/to/a/page");
  });

  it("returns the text as it is when it fits or the width is no width", () => {
    assert.deepStrictEqual(wrapText("受注を確認", 5), ["受注を確認"]);
    assert.deepStrictEqual(wrapText("Request token", 0), ["Request token"]);
    assert.deepStrictEqual(wrapText("", 5), [""]);
  });
});

describe("Japanese text breaks between phrases and words (DD-064)", () => {
  it("breaks after a particle, not before it", () => {
    assert.strictEqual(wrap("委託在庫の見直し", 5), "委託在庫の|見直し");
    assert.strictEqual(wrap("受注データを基幹システムに登録", 9), "受注データを|基幹システムに登録");
    assert.strictEqual(wrap("サーバーにログインする", 6), "サーバーに|ログインする");
    assert.strictEqual(wrap("取引先へFAXで送信", 5), "取引先へ|FAXで|送信");
  });

  it("breaks after the hiragana ending of a verb", () => {
    assert.strictEqual(wrap("受け付けて処理する", 5), "受け付けて|処理する");
    assert.strictEqual(wrap("終わり次第連絡する", 5), "終わり次第|連絡する");
    assert.strictEqual(wrap("まとめて箱に入れる", 5), "まとめて|箱に入れる");
  });

  it("breaks after punctuation and before an opening bracket", () => {
    assert.strictEqual(wrap("見積書を作成し、承認を得る", 7), "見積書を|作成し、|承認を得る");
    assert.strictEqual(wrap("潤滑・空圧配管", 5), "潤滑・|空圧配管");
    assert.strictEqual(wrap("駆動部（鋳物）を検査", 5), "駆動部|（鋳物）を|検査");
    assert.strictEqual(wrap("治工具準備：圧着工具", 6), "治工具準備：|圧着工具");
  });

  it("never breaks inside a run of katakana: the word keeps its line and the box grows", () => {
    assert.strictEqual(wrap("オンボーディング完了", 6), "オンボーディング|完了");
    assert.strictEqual(wrap("初日オリエンテーション", 6), "初日|オリエンテーション");
    assert.strictEqual(wrap("データベースサーバーを再起動する", 6), "データベースサーバーを|再起動する");
    assert.deepStrictEqual(wrapText("アプリケーションサーバー", 6), ["アプリケーションサーバー"]);
  });

  it("keeps the okurigana of a compound with its kanji, and breaks after the word", () => {
    assert.strictEqual(wrap("差し戻し理由を入力", 5), "差し戻し|理由を入力");
    assert.strictEqual(wrap("取り消し受け付け完了", 6), "取り消し|受け付け完了");
    assert.strictEqual(wrap("繰り返し読み込み処理", 6), "繰り返し|読み込み処理");
    // One word wider than the line: whole, like a long Latin word
    assert.deepStrictEqual(wrapText("お問い合わせ", 4), ["お問い合わせ"]);
  });

  it("starts a word with its honorific prefix", () => {
    assert.strictEqual(wrap("顧客にお知らせを送付する", 6), "顧客に|お知らせを|送付する");
    assert.strictEqual(wrap("内容のご確認をお願いする", 6), "内容の|ご確認を|お願いする");
  });

  it("keeps one kanji with the word it ends or begins", () => {
    // Suffixes after the ending of a word
    assert.strictEqual(wrap("申し込み書を確認", 5), "申し込み書を|確認");
    assert.strictEqual(wrap("立ち上げ時の点検", 5), "立ち上げ時の|点検");
    assert.strictEqual(wrap("見直し案を作成する", 5), "見直し案を|作成する");
    assert.strictEqual(wrap("確認の上、承認する", 5), "確認の上、|承認する");
    // A prefix or a suffix beside katakana
    assert.strictEqual(wrap("顧客の新システムを導入", 6), "顧客の|新システムを|導入");
    assert.strictEqual(wrap("新システム導入計画", 5), "新システム|導入計画");
    assert.strictEqual(wrap("新システムを導入", 4), "新システムを|導入");
    assert.strictEqual(wrap("データ量を確認", 4), "データ量を|確認");
    assert.strictEqual(wrap("各PCの設定を確認する", 4), "各PCの|設定を|確認する");
    // A noun of its own after a particle
    assert.strictEqual(wrap("部品の数を確認する", 4), "部品の|数を|確認する");
  });

  it("keeps a number with what it counts and what it numbers", () => {
    assert.strictEqual(wrap("3日以内に出荷する", 5), "3日以内に|出荷する");
    assert.strictEqual(wrap("3ヶ月ごとに見直す", 5), "3ヶ月ごとに|見直す");
    assert.strictEqual(wrap("第2倉庫へ移動する", 5), "第2倉庫へ|移動する");
    assert.strictEqual(wrap("１０個以上の場合は承認が必要", 7), "１０個以上の|場合は承認が|必要");
    assert.strictEqual(wrap("DR1-014 六角穴付ボルト M4×12 ×4", 12), "DR1-014 六角穴付ボルト|M4×12 ×4");
    // Also where the phrase is wider than the line and has to be cut
    assert.strictEqual(wrap("第12倉庫事務所で受け取る", 6), "第12倉庫|事務所で|受け取る");
  });

  it("breaks between words, where the script changes, when phrases would take more lines", () => {
    // Phrases: 3 lines; words: 2
    assert.strictEqual(wrap("社内研修実施（オンライン会議・アンケート回収）", 12), "社内研修実施（オンライン|会議・アンケート回収）");
    assert.strictEqual(wrap("注文IDを発行", 4), "注文|IDを|発行");
    assert.strictEqual(wrap("在庫品ピッキング指示", 6), "在庫品|ピッキング|指示");
  });

  it("cuts a run of kanji wider than a line after an even number of them", () => {
    assert.strictEqual(wrap("品質管理部門担当者", 6), "品質管理|部門担当者");
    assert.strictEqual(wrap("単体供給動作試験", 5), "単体供給|動作試験");
    // Never leaving one kanji alone
    assert.strictEqual(wrap("中文的流程图自动排版测试", 5), "中文的流|程图自动|排版测试");
  });

  it("cuts what is wider than two lines wherever kinsoku allows", () => {
    const lines = wrapText("よろしくおねがいいたしますっ、", 5);
    assert.ok(lines.length >= 3, lines.join("|"));
    for (const line of lines) {
      assert.ok(getTextEm(line) <= 5, line);
      assert.ok(!"っ、。ー".includes(line[0]), line);
    }
    // A particle starts a line last of all: the numbers part first
    assert.strictEqual(wrap("2026年11月18日までに回答", 4), "2026年|11月18|日までに|回答");
  });

  it("starts no line with a space, and ends none with one", () => {
    for (const [text, em] of [["DR2-006 平座金 50 枚組 ×1", 8], ["全角　空白の　名前を　折り返す", 5], ["導通・絶縁抵抗 合格?", 6]]) {
      for (const line of wrapText(text, em)) assert.strictEqual(line, line.trim(), `${text}: "${line}"`);
    }
    assert.strictEqual(wrap("DR2-006 平座金 50 枚組 ×1", 8), "DR2-006 平座金|50 枚組 ×1");
  });

  it("breaks Korean between words", () => {
    assert.strictEqual(wrap("고객에게 알림을 보냅니다", 5), "고객에게|알림을|보냅니다");
  });

  it("loses no character and starts no line with a particle, whatever the name and the width", () => {
    const names = [
      "受注内容を確認して出荷指示を作成", "在庫引当後に出荷指示書を作成", "承認者は部長・本部長のいずれかですか？", "ｶﾀｶﾅ半角とＡＢＣ全角英字",
      "駆動ユニットセル 治工具準備：圧入治具・トルクレンチ・組立治具・ゲージ類", "第1工程（3月12日）ベース据付・水平出し（水準器 2台・ボルト 6本）",
      "Check 在庫 and 出荷 status", "※注文①→②の確認（全角）", "API連携の設定を確認", "人々の意見をまとめる", "2026年11月18日までに回答",
      "なお必要に応じて見直す", "チェックリストを確認する", "すもももももももものうち", "「至急」と「通常」を分ける",
    ];
    for (const name of names) {
      for (let em = 2; em <= 14; em += 0.5) {
        const lines = wrapText(name, em);
        assert.strictEqual(lines.join("").replace(/\s/g, ""), name.replace(/\s/g, ""), `${name} at ${em} em`);
        for (const [k, line] of lines.entries()) {
          assert.ok(line.length > 0, `${name} at ${em} em: an empty line`);
          // Kinsoku holds everywhere; a particle starts a line only inside a word wider than two lines
          assert.ok(!"、。，．）」』】！？ー・っゃゅょッャュョ".includes(line[0]), `${name} at ${em} em: line "${line}"`);
          assert.ok(!"（「『【".includes(line[line.length - 1]), `${name} at ${em} em: line "${line}"`);
          if (k > 0 && em >= 4) assert.ok(!"をにはがへ".includes(line[0]), `${name} at ${em} em: line "${line}" starts with a particle`);
          assert.ok(getTextEm(line) <= em * 2 + 1e-9, `${name} at ${em} em: line "${line}" is wider than two lines`);
        }
      }
    }
  });

  it("leaves text with spaces between all its words as it was", () => {
    // The same lines as before DD-064, from the balanced filling of DD-034
    assert.deepStrictEqual(wrapText("Was the Warehouse Manager's Approval Received?", 10), ["Was the Warehouse", "Manager's Approval", "Received?"]);
    assert.deepStrictEqual(wrapText("Überprüfung — Ålesund café", 8), ["Überprüfung —", "Ålesund café"]);
    assert.deepStrictEqual(wrapText("Проверка документов", 8), ["Проверка", "документов"]);
  });
});

describe("Kinsoku for quotes and half-width kana, and numbers with their words (DD-119)", () => {
  it("never ends a line with an opening quote or starts one with a closing quote", () => {
    for (const em of [4, 5, 6, 7, 8.4]) {
      for (const text of ["契約書“最終版”を送付", "契約書“最終版”をお客様へメールで送付する", "資料‘案’を確認する", "〝至急〟の案件を処理する"]) {
        const lines = wrapText(text, em);
        assert.strictEqual(lines.join(""), text);
        for (const line of lines) {
          assert.ok(!/^[”’〟]/.test(line) && !/[“‘〝]$/.test(line), `${text} at ${em}: ${lines.join("|")}`);
        }
      }
    }
    // Before an opening quote is a place between phrases, as before 「
    assert.strictEqual(wrap("契約書“最終版”をお客様へメールで送付する", 8.4), "契約書|“最終版”を|お客様へメールで|送付する");
  });

  it("never starts a line with the half-width long vowel mark or a small half-width kana", () => {
    const lines = wrapText("ｼｽﾃﾑ登録ｰﾃｽﾄﾃﾞｰﾀを作成する", 6.6);
    assert.ok(lines.every((line) => !/^[ｰｧｨｩｪｫｬｭｮｯﾞﾟ]/.test(line)), lines.join("|"));
  });

  it("lets an amount begin a line after a word of kanji, not inside the word", () => {
    assert.strictEqual(wrap("請求金額1,234,567円を経理部長が確認する", 6.6), "請求金額|1,234,567円を|経理部長が|確認する");
    // A number stays with one kanji before it and with its counter
    assert.strictEqual(wrap("第2倉庫へ移動する", 4), "第2倉庫へ|移動する");
    assert.strictEqual(wrap("納期：3営業日以内", 6), "納期：|3営業日以内");
  });

  it("keeps No. with its number", () => {
    const lines = wrapText("ＳＡＰ伝票Ｎｏ．１２３４５６７８を登録して完了とする", 8.4);
    assert.ok(lines.some((line) => line.includes("Ｎｏ．１")), lines.join("|"));
  });
});

describe("Apostrophes belong to their words; half-width kana keep kinsoku (DD-119)", () => {
  /** The lines give the name back, but for spaces dropped where a line ends */
  const givesBack = (text, lines) => {
    let rest = text;
    for (const line of lines) {
      assert.ok(rest.startsWith(line), `${JSON.stringify(text)}: ${lines.join("|")}`);
      rest = rest.slice(line.length).replace(/^[ 　]+/, "");
    }
    assert.strictEqual(rest, "", `${JSON.stringify(text)}: ${lines.join("|")}`);
  };
  const names = [
    "Check the customer’s credit limit and payment terms",
    "Don’t ship the customer’s order before payment",
    "don’t stop",
    "it’s the customer’s order",
    "Update the customers’ records",
    "Music of the ‘90s and ’80s",
    "Bob’s 申請を確認する",
    "O’Brien approves the vendor’s invoice",
    "資料‘案’を確認する",
    "‘Draft’の内容を確認する",
  ];
  it("never breaks a word at its apostrophe, at any width", () => {
    for (const text of names) {
      for (let em = 2; em <= 16; em += 0.5) {
        const lines = wrapText(text, em);
        givesBack(text, lines);
        // A word with an apostrophe stays on one line, as every word up to twice the width does (DD-034)
        for (const word of text.match(/[A-Za-z0-9]*[’‘][A-Za-z0-9]+|[A-Za-z0-9]+[’‘][A-Za-z0-9]*/g) ?? []) {
          // (with a quote that may close it, one em more)
          if (getTextEm(word) + 1 > 2 * em) continue;
          assert.ok(lines.some((line) => line.includes(word)), `${word} cut in ${lines.join("|")} at ${em}`);
        }
        // Even a word cut by characters starts no line with its apostrophe;
        // only a word that begins with one may (’80s)
        lines.forEach((line, k) => {
          if (k > 0 && line.startsWith("’")) assert.ok(/ $/.test(text.slice(0, text.indexOf(line))), `${lines.join("|")} at ${em}`);
        });
      }
    }
    assert.strictEqual(wrap("don’t stop", 4), "don’t|stop");
    assert.strictEqual(wrap("Check the customer’s credit limit and payment terms", 12), "Check the|customer’s credit limit|and payment terms");
  });

  it("keeps a quote around Japanese text a quote", () => {
    for (let em = 2; em <= 8; em += 0.5) {
      for (const line of wrapText("資料‘案’を確認する", em)) assert.ok(!/^’/.test(line) && !/‘$/.test(line), line);
    }
  });

  it("never starts a line with a voiced mark or a closing bracket in a run of half-width kana", () => {
    const runs = ["ｼｽﾃﾑﾃｽﾄｶﾞｲﾄﾞﾗｲﾝﾁｪｯｸﾘｽﾄｰｱｯﾌﾟﾃﾞｰﾄｼｽﾃﾑﾃｽﾄｶﾞｲﾄﾞﾗｲﾝﾁｪｯｸﾘｽﾄ", "ｶﾀｶﾅｰﾃｽﾄ｢ﾃｽﾄ｣です", "ﾃﾞｰﾀﾍﾞｰｽ､ｻｰﾊﾞｰ｡ﾊﾞｯｸｱｯﾌﾟ"];
    for (const text of runs) {
      for (let em = 2; em <= 10; em += 0.5) {
        const lines = wrapText(text, em);
        givesBack(text, lines);
        for (const line of lines) assert.ok(!/^[ｰｧｨｩｪｫｬｭｮｯﾞﾟ｡､｣･]/.test(line) && !/｢$/.test(line), `${text} at ${em}: ${lines.join("|")}`);
      }
    }
  });
});

describe("Every name gives itself back, whatever its characters (DD-119)", () => {
  it("keeps the property over 300 random names at 8 widths", () => {
    const problems = wrapProblems(1, 10, 30);
    assert.deepStrictEqual(problems.slice(0, 5), []);
  });

  it("does not stop at a space after one kanji (a fresh seed of 2026-12-10)", () => {
    assert.deepStrictEqual(wrapText("に続 き", 2), ["に続", "き"]);
  });

  it("cuts a run where every place is forbidden once nothing else is left (kinsoku yields)", () => {
    const lines = wrapText(`確認${"ー".repeat(30)}`, 6);
    assert.ok(lines.length > 1 && lines.every((line) => getTextEm(line) <= 6), lines.join("|"));
    for (const text of ["…".repeat(20), "(".repeat(30), "Wait" + ".".repeat(40)]) assert.ok(wrapText(text, 3).length > 1, text);
  });

  it("starts no line with a space", () => {
    assert.deepStrictEqual(wrapText("x ’ y", 1), ["x ’", "y"]);
  });
});

describe("Words are measured once for all the widths that balancing tries (DD-165)", () => {
  /** Words without a place to break inside: Latin, Cyrillic, kanji, katakana, hiragana */
  const WORDS = ["a", "order", "the", "review", "Übergröße", "iii", "WWW", "Щит", "承認", "確認", "受付", "東京都", "カタカナ", "システム", "ひらがな"];
  const OPTIONS = [{}, { bold: true }, { monospace: true }, { wide: true }, { wide: true, bold: true }, { scale: 1.13 }];
  /** How many narrower widths balancing tries after the full one */
  const HALVINGS = 12;
  /** A word is measured alone and with the space after it; the rest is for lines that come close to their limit */
  const MOST_PER_WORD = 6;

  /** The balanced lines of words that each fit a line, the plain way: every line is measured as a whole, at every width */
  function plainLines(words, em, options) {
    const fill = (limit) => {
      const lines = [];
      for (const word of words) {
        const longer = `${lines[lines.length - 1]} ${word}`;
        if (lines.length > 0 && getTextEm(longer, options) <= limit) lines[lines.length - 1] = longer;
        else lines.push(word);
      }
      return lines;
    };
    const full = fill(em);
    let [lo, hi, best] = [Math.max(...words.map((word) => getTextEm(word, options))), em, full];
    for (let step = 0; full.length > 1 && step < HALVINGS; step++) {
      const mid = (lo + hi) / 2;
      const lines = fill(mid);
      if (lines.length <= full.length) [best, hi] = [lines, mid];
      else lo = mid;
    }
    return best;
  }

  it("gives the lines of a plain filling, also at widths that some words fill exactly", () => {
    let [texts, exact] = [0, 0];
    for (const seed of [1, 2, 3]) {
      const r = rng(seed);
      const pick = (list) => list[Math.floor(r() * list.length)];
      for (let n = 0; n < 300; n++) {
        const words = Array.from({ length: 2 + Math.floor(r() * 39) }, () => pick(WORDS));
        const options = pick(OPTIONS);
        const widest = Math.max(...words.map((word) => getTextEm(word, options)));
        // The width of some words in a row, which fill a line to its limit; or any width from the widest word on
        const from = Math.floor(r() * words.length);
        const filled = getTextEm(words.slice(from, from + 1 + Math.floor(r() * 6)).join(" "), options);
        const em = r() < 0.5 && filled >= widest ? filled : widest + Math.floor(r() * 200) / 10;
        const lines = wrapText(words.join(" "), em, options);
        assert.deepStrictEqual(lines, plainLines(words, em, options), `seed ${seed}, text ${n}: ${words.join(" ")} at ${em} with ${JSON.stringify(options)}`);
        texts++;
        if (lines.length > 1 && lines.some((line) => getTextEm(line, options) === em)) exact++;
      }
    }
    assert.ok(texts === 900 && exact >= 50, `${exact} of ${texts} texts have a line that is exactly as wide as the limit`);
  });

  it("measures a text a few times for each word, however many widths are tried", () => {
    const words = Array.from({ length: 3000 }, (_, k) => ["a", "bcd", "ef"][k % 3]);
    let measured = 0;
    // Each measuring of a text reads the scale once
    const options = {
      get scale() {
        measured++;
        return undefined;
      },
    };
    const lines = wrapText(words.join(" "), 30, options);
    assert.deepStrictEqual(lines, plainLines(words, 30, {}));
    assert.ok(lines.length > 50 && measured > 0 && measured <= MOST_PER_WORD * words.length, `${measured} texts measured for ${words.length} words on ${lines.length} lines`);
  });
});
