# DD-047: DSL Shorthands and a Check for Large Diagrams

**Status**: 1, 3, and 4 implemented; 2 (continuation lines) not adopted for now. Every
file written in the earlier syntax keeps its meaning.

**Findings** (all 22 samples; a prototype expander rewrote each sample with the
shorthands below and the real parser read back the same nodes and arrows, in the same
order, so the layout cannot change):
- **Parsing is not the bottleneck**: the 1000-part machine (1198 lines, 1110 steps, 2121
  arrows) parses in 6 ms; its layout takes about 4.5 s.
- **Writing is**: 46% of the 1000-part source repeats node names already written, mostly
  the step each part comes from and the kit it goes to. A BOM line costs 66 characters
  for a part name of about 23.
- **Hand-written diagrams are already compact**: their repetition is the lane alias of
  the next step in the same lane and the step a line starts from.
- **Name-based identity makes typos silent**: a full-width space in one kit name or a
  wrong kanji in one source step ("加工支持" for "加工指示") adds a stray bar or step to the
  drawing. Nobody finds it among 1000 steps, and nothing reports it today.

**Decision** (1, 3, and 4 chosen):
1. **Lane carry-over**: a node written without `ALIAS:` is in the lane of the node written
   just before it (in the same line, the line it continues, or the list). The first
   node of a line keeps its alias. A name that starts like `Word:` still reads as a lane
   reference, as today.
2. **Continuation lines** (not adopted for now): a line that starts with an arrow continues from the last node
   of the flow line above it, so a long chain is one step per line without repeating
   the step it starts from.
3. **Lists**: `X --> {`, one member per line, then `} --> Y` connects X to every member
   and every member to Y. Either end may be left out (fan-out, fan-in), a member may be
   a short chain, and a label on an arrow applies to every member. Lists do not nest.
   A column copied from a BOM spreadsheet becomes the member lines.
4. **A check for large diagrams** (`suiren check`, and a function for the API) that
   needs no syntax: names in one lane that differ only in character width, spaces, or
   case (NFKC); lanes without steps; and steps without a way in or out, listed for
   review (some are intended: 4 in the 17 samples that mark their starts and ends).
   Both typos above are found: the first as two spellings of one name, the second as a
   step that nothing leads to.

All three syntax additions use forms that are errors today (a node without an alias, a
line that starts with an arrow, `{` and `}` in place of a node), so every valid file
keeps its meaning. They expand in the parser; layout and rendering do not change.

Before and after, from the 1000-part machine and the returns sample:

```
MC: 加工指示 --> MC: DR1-001 駆動出力軸 ×1 --> C1: [= DR1 部品揃い =]
MC: 加工指示 --> MC: DR1-002 軸受ハウジング ×1 --> C1: [= DR1 部品揃い =]
PU: 購入品発注 --> RI: DR1-009 深溝玉軸受（出力側・前）×2 --> C1: [= DR1 部品揃い =]
PU: 購入品発注 --> RI: DR1-010 円すいころ軸受 反出力側 ×2 --> C1: [= DR1 部品揃い =]
C1: [= DR1 部品揃い =] --> C1: DR1 部品洗浄・寸法確認（マイクロメータ）
C1: DR1 部品洗浄・寸法確認（マイクロメータ） --> C1: DR1 軸受圧入（圧入治具・油圧プレス）
CS: <保証期間内?> --期間内--> CS: 返品受注登録 --> CU: 製品返送 --> WH: 返品入庫 --> QA: 受入検査 --> QA: <瑕疵あり?>
```

```
MC: 加工指示 --> {
  DR1-001 駆動出力軸 ×1
  DR1-002 軸受ハウジング ×1
} --> C1: [= DR1 部品揃い =]
PU: 購入品発注 --> {
  RI: DR1-009 深溝玉軸受（出力側・前）×2
  DR1-010 円すいころ軸受 反出力側 ×2
} --> C1: [= DR1 部品揃い =]
  --> DR1 部品洗浄・寸法確認（マイクロメータ）
  --> DR1 軸受圧入（圧入治具・油圧プレス）
CS: <保証期間内?> --期間内--> 返品受注登録
  --> CU: 製品返送
  --> WH: 返品入庫
  --> QA: 受入検査
  --> <瑕疵あり?>
```

Measured size (characters without comments):

| Samples | Today | 1 | 1, 2 | 1, 2, 3 |
|---------|------:|--:|-----:|--------:|
| Hand-written (17 diagrams, 13,034 characters) | 100% | 96% | 88% | 87% |
| Generated (drive unit and machine, 82,126 characters) | 100% | 95% | 92% | 44% |

In the 1000-part machine with 1, 2, and 3, a BOM line costs 23 characters instead of
66, repeated names fall from 46% to 11% of the source, and the longest line from 374
to 300 characters (one station per line would remove the rest).

**Alternatives considered**:
- Mermaid-style `A --> B & C` → `&` is part of real names ("Résumé & Naïve Document" in
  the samples, "R&D", "Pick & Pack"), and 50 parts on one line make unreadable lines
  and noisy diffs
- Node IDs (`@k1 = C1: [= DR1 部品揃い =]`, then `@k1`) → after 1 to 3 only 11% of the
  large source repeats names; a second naming layer turns every reference into a lookup
- Lane sections (`lane C1:` setting the lane of the lines below) → a line's meaning would
  depend on where it stands; moving or copying a line would silently change its lane
- Putting the whole chain on one line, as today's syntax allows → saves as much as
  continuation lines, but the machine's cell chains become lines of 14 steps
- Loops, templates, or variables → would turn the DSL into a programming language;
  generators in JavaScript (`examples/manufacturing/machine.mjs`) or
  spreadsheets already do this, and lists make their output short
- Includes or CSV import → still excluded (DD-004); split huge processes into linked
  diagrams (DD-024) or several ```` ```swimlane ```` blocks in one Markdown file
- Merging names that differ only in width or spaces (NFKC) into one node → would hide the
  inconsistency (which spelling is drawn?) and change the identity rule; the check names
  both spellings instead

**Rationale**: Large diagrams are long because every BOM line repeats where the part
comes from and where it goes, and they are risky because a misspelled name quietly
becomes a new step. Lists remove most of the repetition, and the check catches the
typos; carry-over and continuation lines are small conveniences that also help everyday
diagrams. Each shorthand is one rule, keeps one definition per line for clean diffs,
and gives way on design principle 2 (one way to write each construct) only where
principle 4 (not verbose) matters at scale; the long forms stay valid for generators
and existing files.

**Implementation**: the parser expands lists member by member, as if each member were its
own line, so nodes and arrows come out in the order the long form gives; the real parser
reads all 22 samples rewritten with 1 and 3 into identical results. The machine
generator now writes one list per kit and source: `examples/large/machine.swim`
went from 118,891 to 56,488 bytes with the same drawing. `suiren check` and
`checkDiagram()` live in `src/check.ts`; findings carry the line where the step is first
written, and warnings (not notes) make the command exit 1 (`--strict`: notes too).

**Note, 2026-12-27**: point 4 says that the check holds names that differ only in "spaces". It compared the
kind and the number of blanks alone, so `部品 揃い` beside `部品揃い`, or `Check order` beside `Checkorder`,
were not told. `similar-names` compares the names without their blanks now, with the same message and the same
fix. A blank between two digits still counts, since it parts two numbers (`Lot 1 2`, `Lot 12`). The names of
phases and the answers of a decision are compared as before.
