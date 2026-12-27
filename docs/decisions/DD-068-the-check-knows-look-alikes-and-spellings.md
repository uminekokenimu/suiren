# DD-068: The Check Knows Names That Look the Same and Names Spelled Two Ways

**Status**: Current. Extends DD-047.

**Problem** (DD-058, finding 8): the same name written twice is the same step, so a
second spelling quietly becomes a second step. The check knew three ways to differ
without showing (character width, spaces, case). It did not know the others: a
zero-width space or a soft hyphen that came along with pasted text, an en dash for a
hyphen, `ー` typed for `-` with the input method on (`SPー1`), a Cyrillic `С` in
`CPU`, `カ` for `力`. And it knew nothing of spellings: `サーバー` and `サーバ`,
`受け付け` and `受付`. Such a step was found only when it happened to be a loose end.

**Decision** (`check.ts`):
1. **`similar-names` (warning) also holds names that differ only in what nobody
   sees**: invisible characters (format characters, variation selectors), dashes
   (U+2010 to U+2015, the minus sign, and the long vowel mark where it follows no
   kana), and letters of another script that look the same: Cyrillic and Greek
   capitals and a few small letters like Latin ones, katakana ヘ ベ ペ like the
   hiragana, and the kanji 力 口 二 八 工 夕 卜 like the katakana they resemble. The
   message says which of the two it is (width, spaces, case; or characters that look
   the same).
2. **`variant-names` (note) holds one name spelled two ways**:
   - the long vowel mark at the end of a katakana word of four characters or more
     (`サーバー`/`サーバ`, as JIS Z 8301 leaves it out; not `キー`/`キ`);
   - okurigana: one or two hiragana after a kanji that are no particle
     (`受け付け`/`受付け`/`受付`, `見積もり`/`見積り`; not `部品の検査`/`部品検査`);
   - voicing marks in a name of five characters or more (`バックアップ`/`パックアップ`;
     not `パス`/`バス`);
   - a doubled letter (`Shipping`/`Shiping`);
   - two neighbors that changed places in a name of six characters or more
     (`Recieve`/`Receive`; not `form`/`from`).
   A note, not a warning: `suiren check` exits 1 on warnings, and of these some pair
   somewhere is two steps on purpose.
3. Both compare names within one lane, as before: the same name in two lanes is two
   steps on purpose.

No sample has such a finding, the 1000-part machine included (34 files,
1,835 steps), so the rules cost real diagrams nothing.

**What is left**: names one kanji apart that sound alike (`加工指示` and `加工支持`),
the commonest slip of a Japanese input method. Telling it from `入庫検査` and
`出庫検査` takes the readings of the kanji, a table of two thousand entries; without
it the check would note every such pair of a large diagram. A slip of this kind that
leaves a loose end is still found by the notes of DD-047.

**Alternatives considered**:
- Unicode's whole table of confusable characters → 6,000 entries for a handful that
  occur between a Japanese or Cyrillic keyboard and Latin text
- Edit distance 1 for every script → `Step 1` and `Step 2`, `入庫` and `出庫`,
  `Pack items` and `Pick items`: the list of exceptions would be the rule
- Warnings for spellings too → would fail `suiren check` in CI for `確認する` and
  `確認`, which may well be two steps
- Reading `SPー1` as `SP-1` in the parser (as DD-065 reads arrows) → a name is the
  author's text; the check tells, the parser does not rewrite

**Rationale**: The check exists because a diagram cannot show that two boxes were
meant to be one. Every rule here names a difference that a reader of the drawing, or
of the source, cannot see or would not look at; each was tried against names that are
two names, and none fires on the samples.

**Note, 2026-12-27**: which characters show nothing is said once for the whole tool (`withoutUnseen` in
helpers.ts), and the key of look-alike names uses it. The set is the characters that Unicode has a renderer
ignore, and the other format characters but for the few that are drawn (signs that stand before a number in
Arabic, Syriac and Kaithi). Against the set this decision began with (format characters and variation
selectors), names that differ only in a Hangul filler or a grapheme joiner now look the same, and names that
differ in one of the drawn signs no longer do.

**Note, 2026-12-27**: a finding quotes a name with every character that shows nothing written as its code, as
in `Review<U+200B>` (DD-152), so that the two names of a finding can be told apart. `similar-names` compares
the names of steps without their blanks (DD-047), but for a blank between two digits; `variant-names` leaves
such pairs to it.

**Note, 2026-12-27**: where such a character is part of what is seen (an emoji, a form of an ideograph, a
joined script), a finding quotes it as written (DD-152).
