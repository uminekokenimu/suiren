# DD-067: Text Widths by Script

**Status**: Current. Extends DD-029 and DD-046; replaces their "Greek and Cyrillic
count 1 em" and "other characters count 0.65 em".

**See also**: bold CJK characters keep their width, DD-118.

**Problem** (DD-058, finding 7): the estimate knew ASCII letter by letter and CJK as
one em, and everything else as two constants. Measured in Chromium against the text
as drawn (drawn width over estimate, 1 is exact, more than 1 runs out of the box):

| Text | Before | Now |
|------|--------|-----|
| Latin | 0.97 | 0.97 |
| Russian, lowercase | 0.59 | 0.96 |
| Greek, lowercase | 0.61 | 0.97 |
| Accented Latin, Vietnamese | 0.96, 0.94 | 0.97, 0.96 |
| Thai | 0.70 | 0.91 |
| Devanagari | 0.74 | 0.85 |
| Hebrew, Arabic | 0.85, 0.74 | 0.85, 0.74 |
| Half-width katakana | 0.78 | 0.91 |
| Emoji | **1.69** | 0.92 |
| A letter with a combining accent | 0.52 | 0.94 |

A Russian or Greek diagram had boxes two thirds wider than its text; an emoji ran
out of its box.

**Decision** (`getTextEm()` in `utils.ts`, tables in `glyphwidths.ts`):
1. **Greek and Cyrillic are letters.** They are East Asian "ambiguous" characters,
   and a Japanese font draws them an em wide; but every font at the front of the
   default stack (Segoe UI, the Apple system font, Noto Sans, Arial, Helvetica) has
   them as letters, so that is how they are drawn. They get per-character widths
   like ASCII (U+0386 to U+03CE, U+0400 to U+045F): "Ш" is three times as wide as
   "г", as "W" is as "i". The tables are read from the fonts by
   `tools/glyph-widths.mjs`: Liberation Sans (the metrics of Arial) for the default
   metrics, DejaVu Sans regular and bold for the wide ones. Beyond ASCII the default
   table holds the wider of Arial and Inter (which stands for the system fonts of
   Apple and Android), Inter less the tenth by which its lowercase is wider overall
   and which the 10% margin covers: Inter's Greek alone is 12% wider than Arial's.
2. **Latin-1 has its own table** (U+00A1 to U+00FF); the signs that Japanese fonts
   draw an em wide (§ ° × ÷) stay an em. **A letter with a mark from further on**
   (Latin Extended, Vietnamese) is as wide as the letter under it, found by Unicode
   decomposition; a few letters that are no letter with a mark count as the letters
   they resemble (đ, ł, œ, ı).
3. **Marks and format characters take no room**: the Unicode categories Mn and Me
   (accents, the vowel signs of Thai and Devanagari above and below, the points of
   Hebrew and Arabic) and Cf (joiners, direction marks, the soft hyphen).
4. **An emoji is 1.35 em** (1.25 in Noto Color Emoji; characters with the property
   Emoji_Presentation, and a symbol followed by the variation selector that asks for
   its emoji form); two regional indicators make one flag; a skin tone adds nothing.
   Other symbols of U+1F000 to U+1FAFF are an em.
5. **Half-width katakana is 0.55 em** (half an em in every Japanese font), and is not
   scaled by `textWidthScale`, which is for Latin fonts.
6. `isFullWidth()` also knows the CJK compatibility forms (U+FE30 to U+FE6F).

Three sample SVGs change (`stress/text-widths`, and the two with "φ40" in their part
names); a new sample, `stress/scripts`, holds Russian, Greek, Vietnamese, German,
Thai, Hindi, Arabic, Hebrew, and emoji, and the visual check draws it in the default
fonts and in DejaVu Sans. Narrowing the new widths to 80% on purpose made that check
fail with four texts out of their boxes.

**What is left**: Arabic stays roomy (0.74: its letters join and fonts differ widely);
circled numbers and some symbols are drawn up to 1.4 em wide by the fallback fonts of
Linux and an em by Japanese fonts, and stay an em; Verdana's Greek and
Cyrillic were not measured (the wide tables are DejaVu Sans with the 5% margin,
where the ASCII ones take the wider of the two); a font named first in `fontFamily`
that is Japanese only draws Greek and Cyrillic an em wide, for which
`textWidthScale` is the way out.

**Alternatives considered**:
- A constant per script (0.6 em for Cyrillic) → "ШШШ" would overflow as "WWW" did
  before DD-029, or the constant would have to be the widest letter and leave text
  as roomy as before
- Keeping an em for Greek and Cyrillic, for the sake of Japanese-only fonts → the
  fonts that draw them wide are not the ones the default stack reaches first; a
  Russian diagram should not pay for a font nobody chose
- Counting grapheme clusters with `Intl.Segmenter` for emoji sequences → the widths
  would depend on the Unicode version of the runtime; a family emoji is counted as
  its members, which is roomy and harmless
- Measuring with a canvas → DD-029: not available in Node, and the drawing would
  depend on the machine's fonts

**Rationale**: The rule of DD-029, as wide as common fonts draw it and not narrower,
holds for every script now, checked against real text; and where the estimate was
too narrow, it was the one case that shows: an emoji in a box.
