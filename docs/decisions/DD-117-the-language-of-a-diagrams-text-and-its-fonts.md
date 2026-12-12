# DD-117: The Language of a Diagram's Text, and Its Fonts

**Status**: Current. Extends DD-021 (fonts) and DD-045 (`lang` of the generated text).
Found by a review.

**Problem**: an SVG carried `lang` only with the option `locale` (DD-045), and almost
nobody draws a Japanese diagram with `--locale ja`. The default font stack names the
Japanese fonts of macOS and Windows (`Hiragino Sans`, `Yu Gothic UI`, `Meiryo`) and
`Noto Sans JP` (the web font), but not `Noto Sans CJK JP`, the name the Japanese font
has on Android, ChromeOS, and most Linux systems. Where no font of the list is installed,
the browser picks a font by the language of the text, and an unmarked text may get
Chinese forms of Han characters: Chromium drew 角 and 骨 of the same stack in their
Chinese forms without `lang`, in their Japanese forms with `lang="ja"` on the `<text>`
(checked on Linux, whose fallback for `sans-serif` is WenQuanYi Zen Hei). A
Japanese reader takes those as wrong characters.

**Decision**:
- **When the text is Japanese**: when kana (hiragana, katakana, also in half width)
  appear anywhere in the diagram (names, lanes, labels, notes, title, phases, groups,
  legend). Only Japanese writes kana, so one kana makes the Han text beside it Japanese
  too: lane names in kanji alone (`経理部`) are marked when a step says `出荷する`. Han
  text without any kana is left unmarked: it may be Chinese, and a guess would give a
  Chinese reader the wrong forms instead. There is no new option: `locale: "ja"` already
  marks the whole drawing.
- **Where `lang` goes**: on every `<text>` (`lang="ja"` after `font-family`), not on the
  root. The root's `lang` is the language of the generated words for screen readers
  (DD-045): with the default locale the `<title>` and `<desc>` are English, and a root
  marked Japanese would have them read with a Japanese voice. A static diagram is one
  image (`role="img"`), so the marks on its texts reach no screen reader; they only
  choose glyphs. With `locale: "ja"` the root says it once and the texts carry nothing.
- **`'Noto Sans CJK JP'`** joins the default stack after `'Noto Sans JP'`. The stack's
  first name chooses the text metrics (DD-046), and that name is unchanged, so no width
  estimate moves: on the samples, every SVG without Japanese text is byte for byte the
  same once the font list is masked.

**Result**: 63 of the 64 SVG files in the repository change their `font-family` (the
remaining one is the extension's icon). The 24 with Japanese text also carry `lang="ja"` on their texts. 6 of
those 24 change geometry, from DD-118 alone.

**Alternatives considered**:
- `lang="ja"` on the root when kana appear: one attribute, but the English summary and
  step descriptions would then be read as Japanese. Marking them `lang="en"` in return
  does not help, because the accessible name is computed as a flat string.
- Detecting Japanese from Han characters alone (`経理`, `請求`): the same characters are
  Chinese, and the cost of a wrong guess is the same as the cost of no guess.
- Only adding the font name: it covers Android and Linux with Noto, but not a system
  with another CJK font, and it says nothing to a browser about the language.

**Rationale**: the project draws Japanese first. The forms of the characters are part of
reading them, and the language that picks them is known from the text itself.

**Addition (2026-12-12)**: where Noto Sans CJK is installed (CI), Chromium now draws every
character of a Japanese diagram with it, and its PDF holds that font as Type 3 fonts (the
outlines are CFF, which it does not embed as a file), each with the map back to the
characters, so the text is still text. The PDF check of the visual check asked for an
embedded font file and failed on the pull request that brought this decision; it now takes
either form, and calls an image in the PDF pixels (`tools/visual-media.mjs`).
