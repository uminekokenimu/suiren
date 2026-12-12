# DD-118: Bold CJK Text Keeps Its Width

**Status**: Current. Amends DD-029 ("bold text is 10% wider") for CJK characters.
Found by a review.

**Problem**: `getTextEm` multiplied the whole width of bold text by 1.1, CJK characters
included, so `お客様` in bold counted 3.3 em. Lane titles, phase names, group names, and
the title are bold. Chromium drew the bold Japanese of a business diagram at 0.91 to 0.92
of the estimate, while its regular names drew at 0.98 to 1.02. Japanese headers wrapped
early, and Japanese lanes were wider than their names needed.

**Measured** (Chromium, the default stack, 100 px, with and without `lang="ja"`):
25 lane-like names in kanji, kana, full-width brackets and digits, and half-width kana
drew exactly as wide in bold as in regular (bold / regular = 1.000 for every one).
CJK fonts give every character one advance in every weight; synthetic bold does not
widen the advance either. Latin bold drew 1.033 to 1.049 times its regular width (8
names). Symbols that the Latin fonts of the stack draw grew in bold: `※` 1.27, `“` 1.23,
`…` 1.16.

**Decision**: full-width characters (`isFullWidth`: CJK, kana, Hangul, full-width forms)
and half-width katakana take no bold factor. Everything else keeps it: Latin, Greek,
Cyrillic, the measured bold tables of wide fonts (DD-046), and the East Asian ambiguous
symbols (`※`, `→`, `“`), which the Latin fonts at the head of the stack draw wider in
bold. Latin bold is unchanged.

**Result**: on the samples, 6 drawings with Japanese lane or phase names get narrower
(ringi 2526 → 2520 px, subcontracting 2120 → 2106, expense 1370 → 1358, moving-in
2287 → 2277, the service overview 1488 → 1484, `stress/step-text-horizontal` 1556 →
1554). No line of any name wraps differently, and the visual check finds no text
outside its box.

**Alternatives considered**:
- A smaller factor for all bold text: Latin needs its margin (up to 1.05 measured, plus
  the font differences that DD-029 covers), and CJK needs none.
- Taking the factor off the ambiguous symbols too: they draw wider in bold, and
  counting them as 1 em is a margin that is already used up in some cases (`①` draws
  wider than 1 em in this fallback).

**Rationale**: an estimate that is too generous costs room in every Japanese header,
and this one had no font behind it.
