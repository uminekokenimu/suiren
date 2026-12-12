# DD-064: Japanese Names Break Between Phrases and Words

**Status**: Current. Extends DD-034, whose "CJK between characters" it replaces.

**See also**: DD-119 adds kinsoku for curly quotes and half-width kana, lets a number
begin a line after a word of kanji, keeps `No.` with its number, and records why long
katakana compounds stay whole.

**Problem** (DD-058, finding 4): Japanese is written without spaces, and DD-034 broke
it between any two characters, balanced by width alone. Words were cut and particles
began lines: `委託在庫|の見直し`, `オンボーディ|ング完了`, `仕入先ク|レーム`,
`受入検|査合格?`, `DR1-018 六角穴付ボ|ルト M4×30 ×12`. In the samples drawn in all
three modes, 1,130 of the 2,371 wrapped Japanese names had a break inside a katakana
word or before hiragana. A Latin word, by the same decision, is never cut: it keeps a
line of its own and the box grows.

**Decision** (`src/wrap.ts`, moved out of `utils.ts`): where words and phrases end
shows in the classes of the characters, so every place between two characters is rated
from them, without a dictionary:

| Rating | Where | Examples |
|--------|-------|----------|
| Between phrases | After hiragana and before anything else (the particle or the ending of a verb closes a phrase); after punctuation, a middle dot, a space; before an opening bracket | `受注データを\|基幹システムに登録`, `確認して\|出荷`, `潤滑・\|空圧配管` |
| Between words | Where kanji meet katakana or Latin letters, with at least two kanji on that side | `在庫品\|ピッキング\|指示` |
| Inside a run of kanji | After an even number of them, at least two before the end (most kanji words have two characters) | `品質管理\|部門担当者` |
| Inside a word | Elsewhere; before hiragana last of all | |
| Never | Inside a run of katakana, or of letters without a space | `オンボーディング` |

Exceptions that keep words whole:
- One hiragana between two kanji that is no particle (は が を に へ と で も の や か)
  is the okurigana inside a compound: `受け付け`, `取り消し`. In a chain the second
  one ends the word: `差し戻し|理由`.
- お and ご before a kanji begin a word: `顧客に|お知らせ`.
- One kanji beside katakana or Latin letters is a prefix or a suffix (`新システム`,
  `データ量`); one kanji after the ending of a word, with only a particle or nothing
  after it, is a suffix (`申し込み書を`, `見直し案`).
- A number stays with what it counts and with what it numbers (`3日以内`, `第2倉庫`,
  `M4×12`).

Lines are chosen as for Latin text: **words stay whole**. The fewest lines are those
that breaking between words needs; phrases stay whole too where that takes no more
lines. A phrase wider than a line is split into its words, a run of kanji wider than a
line into pairs. What is still wider is a word: it keeps a line of its own up to twice
the width and the box grows, exactly like a long Latin word (DD-034); beyond that it is
cut where kinsoku allows. Balancing (the narrowest width with the same number of
lines) is unchanged, and text with spaces between all its words takes the same lines as
before, to the byte.

Result on the samples in all three modes: 57 of 2,600 wrapped names break before
hiragana, each before a word written in hiragana (`ばね座金`, `ばね押え`); none inside
katakana. 19 of 1,119 names take one line more at their widest, and two no longer wrap
(`ワイヤーハーネス`). In the default mode three sample SVGs change (the 1000-part
machine, its drive unit, `stress/text-widths`). Wrapping a name takes 0.03 ms as
before.

**What is left** without a dictionary: where a run of kanji divides (`出荷指示書作|成依頼`
when it must be cut; three-character words shift the pairs), a suffix kanji followed by
more kanji (`システム|化対応`), compounds of katakana words, which stay one word
(`アプリケーションサーバー` takes one line of 12 em), and names that look like
grammar (`丸の|内`).

**Alternatives considered**:
- `Intl.Segmenter` → its word data differs between Node versions and browsers, so the
  same source would draw differently from machine to machine (and the golden SVGs
  would depend on the Node version); it also knows words, not phrases
- A trained segmenter (BudouX and the like) → a model of tens of kB as data in a
  library that has no dependencies (DD-001), for a gain over the rules that shows
  only in the cases listed above
- The fewest lines whatever is cut, with the ratings only choosing among equal line
  counts → tried first: long names kept their word cuts (`誘|導加熱器`) because the
  minimum was reached only by cutting; Latin never trades a cut word for a line
- A penalty per break in a dynamic program → the same choices with weights to tune;
  the levels say the order outright

**Rationale**: A reader of Japanese takes a word cut in two as a mistake, the way a
reader of English takes "Manufac|turing". The character classes give most of what a
dictionary would, cost nothing at run time, and are the same everywhere; treating a
Japanese word like a Latin one makes the two halves of DD-034 one rule.
