# DD-065: Syntax Typed in Full Width Is Read; Other Notations Are Warned About

**Status**: Current. Chooses option A1 of DD-054 (hints for mistakes), and goes one
step further for the forms that cannot mean anything else.

**Problem** (DD-058, finding 5): with a Japanese input method left on, the keys of
`-->` give `ーー＞`. The line `A: 受付 ーー＞ A: 確認` parsed, as one step named with
the whole rest of the line, and drew: nothing said that an arrow was meant. The same
happened with `->` and `→` from other notations, with Mermaid's `-->|yes|` (a step
named `|yes| …`), and with shapes in full-width brackets (`（開始）` is a plain box).
`A：受付` and a Japanese lane alias were errors without a way out. The check reported
only the loose ends that followed from all this.

**Decision**, per form:

1. **Read as typed** (`halfWidthSyntax()` and the patterns in `statements.ts`), where a
   name cannot be meant:
   - arrows: `ーー＞`, `－－＞`, `＝＝＞`, `。。＞` (`．．＞`), with `＜` in front, the
     line without a head `ーーー` between spaces, and the labeled forms
     `ーーはいーー＞`, `＝＝Label＝＝＞`, `。。Label。。＞`;
   - the colon after the alias of a defined lane (`A：受付`); after anything else it
     is part of a name (`注意：高温`);
   - `＝` in a lane, a legend, and a link line; `＃` where `#` starts a comment; `｛`
     ending a line and `｝` starting one.
   Every replacement is one character for one, so lines and columns stay right.
   Two limits keep names whole: `ーー＞` right after kana is not an arrow
   (`サーバーーー＞` could end `サーバー` or `サーバ`; an arrow is written between
   spaces), and an opening in full width takes a closing in full width (`手順 ーー 補足
   --> Next` is a name with a dash). Only the two dashes a keyboard gives count (`ー`,
   `－`); `――`, the Japanese dash, is text.
2. **Warned about** (`check.ts`, four kinds of warnings), where a name may be meant
   and only its surroundings give the mistake away:
   - `looks-like-arrow`: `->`, `=>`, `→`, `⇒`, or a full-width arrow after kana,
     followed by the alias of a defined lane and a colon;
   - `looks-like-label`: a name that begins with `|text|`;
   - `looks-like-shape`: a whole name wrapped in the full-width or corner-bracket
     form of a shape marker (`＜確認＞`, `（開始）`, `「「サブ」」`); the parser itself
     decides whether the half-width form would be a shape, and the message gives it;
   - `looks-like-lane`: a name that begins with a defined lane's alias in full width
     (`Ａ: 受付`).
3. **Errors say what to write**: a lane whose alias is not in half-width letters
   (`営業 = 営業部`: "write 'S = 営業部' and then 'S: Node Name'"), and a first node
   whose alias is in full width.
4. **The command line prints the warnings when it draws** (`suiren file.swim`,
   `suiren markdown`), as `file:line:column: warning: …` on standard error, with the
   exit code unchanged. A mistake that draws is seen where the drawing is made; notes
   (loose ends) stay with `suiren check`.

The editor grammar marks the full-width forms as the parser reads them. A random
diagram parses to the same result and the same positions with every arrow typed in
full width (40 seeds, 600 arrows).

**What is left**: shape brackets in full width are not read as shapes (names are full
of them); a lane's alias in Japanese is not allowed (it would have to be told from a
name in every reference); `ーー＞` right after kana needs its space.

**Alternatives considered**:
- Only warnings and hints (DD-054 A1 as proposed) → the commonest mistake of all,
  `ーー＞` with the input method on, would still draw wrong for everyone who does not
  run the check, and "switch the input method and type it again" is a chore the tool
  can spare
- Errors instead of warnings for `->` and `→` before a lane → a name may hold them
  (`CSV -> DB: 取込` with a lane `DB`), and a diagram that drew yesterday must draw
  today
- Reading shape brackets in full width → `（仮）` and `「重要」` are names
- Normalizing whole lines (NFKC) before parsing → changes names, which are the
  author's text, and moves columns
- Accepting every dash (`――＞`, `−−＞`) → `――` is punctuation in Japanese names

**Rationale**: The project's first rule after "no dependencies" is that Japanese is
first class, and the most Japanese mistake there is, typing the syntax with the input
method on, used to give a wrong drawing without a word. Each form is read where it
cannot be a name and warned about where it can; nothing that parsed before parses
differently unless it held one of the arrow forms between spaces.
