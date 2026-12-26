# DD-134: What the Entrance Offers Before 1.0

**Status**: Current. It takes back the exports of DD-108 (item 11) and of the helpers of DD-055,
and the classic look that DD-026 kept. The functions for scenarios and rules (item 1)
left with DD-135.

**Question**: `src/index.ts` is what the package promises: each name in it can be removed only
with a new second number of the version, and is one more to keep, to test, and to read past. It
had grown to offer inner helpers that no document describes: the width of a text in three
measures, the wrapping of a name, the escaping of a text, the arithmetic of the previews'
scrolling. It also kept a whole second look, two palettes with a flag of their own. Which names
belong there?

**Decision**:
1. **The entrance holds what a person or a program asks the tool**: read a text (`parse`), lay it
   out (`layout`), draw it (`render`, `renderLayout`, `renderScrollable`), find where a step is
   written and drawn (`locate`, `lineAnchors`), check and mend (`checkDiagram`, `checkFixes`,
   `suggestLaneSwap`, `writeIds`, `applyEdits`), go through its scenarios and rules, compare two
   versions, and put diagrams into Markdown.
2. **Inner arithmetic is not offered.** Eleven released functions leave the entrance:
   `getTextWidth`, `getTextUnits`, `getTextEm`, `isFullWidth`, `wrapText`, `escapeXml`,
   `rowStarts`, `increasingAnchors`, `lineMap`, `positionOfLine`, `lineOfPosition`; and
   `hasIdForm`, which was never released (`writeIds(source, form) === source` says the same). The
   types `Extent`, `LinePoint`, and `LineMap`, which only these used, leave with them.
3. **What nothing inside uses is deleted**: `getTextWidth`, `getTextUnits`, `hasIdForm`, and the
   two wrappers of `getTextEm` and `wrapText` that only checked their options argument. The others
   stay in `utils.ts`, `wrap.ts`, and `anchors.ts`, where the layout, the renderer, and the
   previews of the VS Code extension use them. The tests reach them there.
4. **The classic look goes**: `--classic`, `CLASSIC_COLORS`, and `CLASSIC_DARK_COLORS`. The options
   `colors` and `darkColors` give it, with seven and eight values. The command line has nothing
   instead: it chooses among themes, and colors of one's own are a matter of code.
5. **The changelog says what to write instead**, in a few lines each, with the classic values.

**Found on the way**: `rowStarts` never returned for an extent without an `end`: its center is no
number, so its row never began. It skips such an extent now (its start is `NaN`), and `lineMap`
drops a place without a position, as it did before.

**Alternatives considered**:
- Keep them all → a promise without a reader: each name binds the inside of the layout and of the
  previews, and whoever looks for `render` reads past them
- Hide them by a doc tag only (`@internal`) → they can still be imported, so removing them later
  breaks the same callers, and the list of exports stays as long
