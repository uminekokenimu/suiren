# DD-119: Kinsoku for Quotes and Half-Width Kana; Numbers With Their Words

**Status**: Current. Extends DD-064 (Japanese breaks between phrases and words).
Found by a review.

**Problem**:
- Curly quotes were outside the kinsoku sets. `契約書“最終版”をお客様へメールで送付する`
  wrapped at 8.4 em as `契約書“最終版 | ”をお客様へ | …`, and at 4–7 em as `契約書“ | 最終版 |
  ”を送付`: a line ended with an opening quote, and the next began with a closing one.
  Word processors and Japanese input methods write “” for quotations. Half-width `ｰ`
  and small half-width kana could begin a line (`ｼｽﾃﾑ登録 | ｰﾃｽﾄ…`).
- A number stayed with whatever stood before it (DD-064), so the run of kanji before an
  amount was cut to keep the number with it: `請求 | 金額1,234,567円を | …` at 6.6 em,
  a line wider than its box. `Ｎｏ．` was separated from its number, because the
  full-width full stop ends a phrase: `ＳＡＰ伝票 | Ｎｏ． | １２３４５６７８を`.

**Decision** (`src/wrap.ts`):
- `“ ‘ 〝 ｢` must not end a line, and `” ’ 〟` and half-width `ｰ ｧ–ｯ ﾞ ﾟ ｡ ､ ｣ ･` must not
  begin one, also inside a run of half-width kana. The closing quotes count as closing brackets, so a particle after them
  stays with what they enclose (`”を`). Before an opening quote is a place between
  phrases, as before `「`.
- A number after a word of two kanji or more may begin a line, at the level of a place
  inside a run of kanji: `請求金額 | 1,234,567円を | 経理部長が | 確認する`. After one
  kanji it stays (`第2倉庫`), and so does its counter (`3日`). Because the level is that
  of a run of kanji, an era name is divided from its year (`令和 | 6年度`) only where
  the run would have to be cut anyway.
- A full stop after a letter (`No.`, `Ｎｏ．`) stays with the number after it.
- **An apostrophe is part of its word, not a quote.** Word, macOS and Google Docs type
  `’` (U+2019) for the apostrophe, and counting it as a closing quote broke English
  words after it (`Check the customer’ | s credit limit`, `don’ | t stop`; found by a
  code review of this change). `’` is part of a Latin word after a Latin letter or digit
  (`don’t`, `customer’s`, `customers’`), and at the start of a word before one (`’80s`);
  `‘` before a Latin letter or digit at the start of a word (`‘90s`). There it breaks
  nowhere but where its word does, as a Latin word does (DD-034). Next to Japanese the two
  are quotes, under the kinsoku above (`資料‘案’を`). This also ends a break that came
  before the apostrophe earlier (`customer | ’s`).
- **Half-width kana break like full-width text**: each is a piece of its own, so a run of
  them is a word (never cut inside up to twice the width), the kinsoku sets apply, and a
  voiced mark stays with its kana (`ﾃﾞ`). Before, a run was one Latin-like word, and a cut
  of it could start a line with `ﾞ` or `｣`. Where a word wider than twice the line is cut
  by characters, the cut also keeps to the kinsoku sets, so it never starts a line with
  `ﾞ`, `ｰ`, `’` or `」`.
- **Kinsoku yields where it allows no place.** A word cut by characters breaks at the last
  place in the full line that kinsoku allows; where there is none (`確認ーーー…`, `……`,
  `((((`, `Wait.......`), the line breaks where it is full, as DD-034 cuts every word
  beyond twice the width. Before, such a run stayed on one line at any width (a step
  named `確認` with thirty `ー` was 474 px wide instead of 194). No line starts with a
  space: one at a break is dropped, as at the end of a line. A property holds every
  name to it: its lines give it back but for the spaces dropped at breaks, none is empty,
  none is wider than twice the width unless it is one character (from one em on; below it no
  line holds a Japanese character) (300 random names over
  the characters these rules treat apart, at 8 widths, in the fast tier; 4,000 in the
  heavy tier).

**Not done: long katakana compounds**. A compound such as
`カスタマーサクセスマネージャー` keeps a line of its own up to twice the width (DD-034),
and is cut anywhere beyond that. A rule was tried on 50 real compounds written down
with their joints before any rule was run (`カスタマー|サクセス|マネージャー`,
`サプライ|チェーン|マネジメント`, `ロード|バランサー`, …), taking the allowed place
nearest the middle:

| Rule: a break may follow | right | wrong | no place |
|--------------------------|-------|-------|----------|
| `ー` | 7 | 22 | 21 |
| `ー` or `ン` | 9 | 30 | 11 |
| `ー`, `ン`, `ト`, `ス`, `グ` | 12 | 30 | 8 |

Each rule is wrong more often than right, and a cut at the middle alone was right in 17
of the 50. Without a dictionary, katakana gives no sign of where its words join, so
compounds stay whole as DD-064 has them.

**Result**: no sample wraps differently. Tests hold every case above.

**Alternatives considered**:
- Treating a number as a word of its own everywhere: it would cut `第 | 2倉庫` and
  `3 | 日以内`.
- A list of era names: a small dictionary, and the level of a run of kanji already
  keeps them in all but the narrowest boxes.

**Rationale**: these are the cases where the wrapping broke rules that every Japanese
reader knows (kinsoku), or broke a compound noun that business names have all the time
(an amount, a slip number).
