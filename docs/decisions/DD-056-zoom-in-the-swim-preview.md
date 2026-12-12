# DD-056: Zoom in the .swim Preview

**Status**: Current. The Markdown preview zooms too, each diagram by itself, with the
same limits, step, and words (DD-094).

**Question**: The previews draw a diagram at 100% only. A wide or tall diagram scrolls
in both directions, and there is no way to see all of it at once or to look closer.
How should the preview zoom, and what does zooming do to the scroll sync of DD-055?

**Findings**:
- **The `.swim` preview** draws the scroll box of DD-037: a header SVG (the lane names,
  sticky) and a body SVG, both with a `viewBox`. Setting their `width` and `height` to the
  view box times a scale zooms both alike, keeps lines and text sharp (they are vectors),
  and gives the box true scroll sizes, which a CSS `transform` would not.
- **Scroll sync** (DD-055) measures the steps' boxes on screen to build its map; after a
  zoom it only has to measure again. Measured with VS Code's top line on the IoT sample:
  the first step of the line in view 92% at 100%, 100% at 50% (the diagram nearly fits),
  85% at 200% (less of the diagram around a line left out of the map is in view); the
  step under the cursor 100% at every zoom.
- **Keys**: a webview passes its key presses to VS Code, so a key handled in the page
  would also zoom the whole window. Commands with keys bound only while the preview has
  focus (`activeWebviewPanelId`) take the keys from VS Code's own zoom there and leave it
  everywhere else.
- **The Markdown preview** places its line anchors in pixels from the layout (DD-055);
  zooming one diagram would need them placed again, and VS Code's Markdown preview has
  no zoom of its own for content. Left for later (done in DD-094: the anchors are moved
  with the drawing).

**Decision**:
1. **Zoom in the `.swim` preview**, from 10% to 400%: Ctrl+wheel (Cmd+wheel; a touchpad
   pinch sends the same) keeps the point under the pointer in place; buttons above the
   diagram: −, the current percentage (click for 100%), +, **Fit** (the whole diagram)
   and **Width** (its width); commands `suiren.preview.zoomIn`, `zoomOut`, `resetZoom`,
   `zoomToFit`, `zoomToWidth`, with Ctrl+= / Ctrl+- / Ctrl+0 (Cmd on macOS) while the
   preview has focus. Steps of the buttons and keys: ×1.25.
2. **Fit and Width are modes**, never above 100%: they follow the panel's size and every
   redraw. A number stays a number.
3. **The zoom is kept with the panel** (the webview's state), so it survives hiding the
   tab, a redraw after an edit, and a reload of the window; a new preview starts at 100%.
4. **Scroll sync measures again** after every zoom; the scrolling a zoom causes is not
   sent to the editor (the echo guard of DD-055).

**Results** (Chromium, the page as the extension builds it): the point under the pointer
moves less than 3 px; Fit leaves no scroll bars, also after the panel is resized; Width
leaves none sideways; the zoom survives a redraw and a reload; zooming sends nothing to
the editor; with the map made at 100% and the zoom changed to about 200%, the editor's top
line still brings its step into view. The visual check keeps these, and each was seen to
fail when broken on purpose (eight ways: the map not measured again, the point not kept,
lane names not zoomed, a redraw back at 100%, the zoom not kept, the zoom's scrolling sent
to the editor, Fit not following the panel, the command ignored).

**Alternatives considered**:
- CSS `transform: scale()` or `zoom` on the box → scroll sizes and the sticky lane names
  go wrong (transform) or depend on a non-standard property (zoom)
- Drawing again at another font size → slower and a different layout, not a zoom; the
  `overview` mode (DD-049) is the layout made for seeing much at once
- Keys handled in the page → VS Code would also zoom the window
- Zoom in the Markdown preview now → anchors to place again per diagram; no zoom in VS
  Code's preview to match; wait until there is a need (TODO; built in DD-094)
- A setting for the starting zoom → per panel memory covers the common case

**Rationale**: Zooming is looking, not drawing again: scale the drawn SVGs, keep the
reader's point still, remember the choice, and let scroll sync measure what is drawn.
