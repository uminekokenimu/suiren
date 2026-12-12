# DD-051: PDF Export

**Status**: Current.

**Question**: Documents for print or for sending as a file want a PDF, not a PNG. Can the
browser tooling of DD-025 export one?

**Decision**:
- `tools/png.mjs --format pdf` (`npm run pdf -- file.swim`) writes one PDF page per
  diagram, the size of the drawing (no paper size, no margins), with `printBackground` so
  the dark theme keeps its background. Chromium keeps the SVG as vectors and the text as
  text with the font embedded, so the PDF zooms without blur and its text (Japanese too)
  can be searched and copied.
- The page is printed with the screen media type and the chosen color scheme, so it looks
  like the SVG on screen, not like a print style.
- The tool also takes `--mode` (DD-049) for `.swim` input, as it takes `--theme` and
  `--lane-order`.
- The visual check exports a Japanese diagram in light and dark and checks the file: one
  page, the page size equal to the drawing, and an embedded font (the text was not turned
  into pixels).

**Alternatives considered**:
- PDF from the library → would need a PDF writer and font embedding; a runtime dependency
  (DD-001) for what a browser does well
- A fixed paper size (A4, Letter) with the diagram scaled to fit → large diagrams become
  unreadably small; a page the size of the drawing lets the PDF viewer or the printer
  scale it
- A separate `tools/pdf.mjs` → the same options and the same loop as the PNG export; one
  tool with `--format` keeps them together

**Rationale**: PDFs are what people attach and print; vector output keeps every line and
label sharp at any zoom, which a PNG of a large diagram cannot.
