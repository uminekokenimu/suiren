# DD-021: Look Like GitHub Markdown; Light, Dark, and Auto Themes

**Status**: Fonts and themes current; the palettes below, last kept as `CLASSIC_COLORS` and
`CLASSIC_DARK_COLORS`, were removed (DD-134).

**See also**: `'Noto Sans CJK JP'` in the stack, and `lang="ja"` on the texts of a
diagram with kana, DD-117.

**Decision**:
- The default font is the system font stack GitHub uses for Markdown (`-apple-system, "Segoe UI", "Noto Sans", …`) with Japanese fonts added. Text widths are still estimated with the 1:2 half-width/full-width metrics of DD-002; those estimates are generous enough for proportional fonts (about 0.71 em per half-width character, 1.43 em per full-width character). `fontFamily` still accepts any font, including a monospace one.
- `DEFAULT_COLORS` follows GitHub's light Markdown palette (white and #f6f8fa lanes, #1f2328 text, #59636e lines, attention-yellow decisions, success-green start/end); `DARK_COLORS` follows the dark palette (#0d1117 and #151b23 lanes, #f0f6fc text, #9198a1 lines). *Superseded for the default look by DD-026; these palettes live on as `CLASSIC_COLORS` and `CLASSIC_DARK_COLORS`.*
- `theme`: `"light"` (default), `"dark"`, or `"auto"`. Auto writes the light colors as attributes and adds a `<style>` with a `prefers-color-scheme: dark` media query that switches to the dark colors. Every selector starts with the diagram's ID, so the style cannot affect the host page. `darkColors` overrides the dark palette. ID prefixes are restricted to letters, digits, `-` and `_`.

**Alternatives considered**:
- Keep the monospace default → Looks like code rather than part of a document
- Measure text with a font engine → Environment-specific and against the zero-dependency rule (DD-002)
- Two separate SVGs for light and dark only → Works with GitHub's `<picture>` element, but auto mode needs only one file; both are supported

**Rationale**: Diagrams are meant to sit inside Markdown documents (README, docs, wikis). Matching the font and colors of GitHub's renderer makes them look native in both color modes, and a single auto SVG follows the reader's preference.
