# Changelog

All notable changes to this project will be documented in this file.

Format follows [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Added
- A playground on GitHub Pages, <https://uminekokenimu.github.io/suiren/>: an editor beside the drawing that runs in the browser, with samples in English and Japanese, errors with their line and column, and a layout for narrow screens; its page allows no connection, so nothing typed there leaves the browser (DD-122)

## [0.1.0] - 2026-12-12

### Added
- A text language for swimlane diagrams (`.swim`): lanes and groups of lanes, steps of many shapes (starts, ends, decisions, parallel bars, data stores, documents), labeled arrows, phases, notes, marks, step numbers, links, and a title; Japanese text and syntax typed with a Japanese input method are read as written
- `render()` draws a diagram as one SVG string, with orthogonal arrows routed around the steps, light, dark, and automatic themes, a classic colored look, and optional hover highlighting and path tracing (`interactive`)
- Layout modes for where a diagram is read: `document`, `screen`, and `overview`; vertical or horizontal lanes; a suggested lane order (`suggestLaneOrder()`); `limits` for drawing text that nobody has checked
- The command line `suiren`: renders files or standard input, and has the commands `check` (likely mistakes, with fixes as JSON), `scenarios` (every way through a diagram), `policy` (rules kept beside the diagrams), `diff` (what changed between two versions, as one drawing), `markdown` (```swimlane blocks in Markdown to SVG files and image links, with `--check` for CI), and `guide` (the guide to writing diagrams, for language models and people); `--watch` runs again on every change
- The same in code: `checkDiagram()` and `checkFixes()`, `listScenarios()`, `checkPolicy()`, `diffDiagrams()` and `renderDiff()`, `parse()`, `layout()`, and `locate()` for editors
- Markdown: `renderMarkdown()` draws ```swimlane blocks inline, `syncMarkdownImages()` keeps SVG files and image links in step with the blocks between `<!-- suiren:begin NAME -->` and `<!-- suiren:end -->`, and the plugins `suiren/markdown-it` (`markdownItSuiren`) and `suiren/remark` (`remarkSuiren`) draw the blocks of a document
- In the browser: `renderScrollable()`, a scroll box that keeps the lane names in view, and `suiren/interactive` (`attachInteractions()`), clicks and keyboard navigation over the steps
- A VS Code extension: highlighting of `.swim` files, a live preview with zoom, problems and quick fixes, completion and rename, scenarios and the changes since the last commit, export to SVG and PNG, and diagrams in the Markdown preview
- Messages, the generated text, and the VS Code extension in English and Japanese
- Accessibility: a title, a summary, and a description of every step for screen readers, keyboard navigation, emphasis without color, and the system's colors for a reader with forced colors
- A guide for language models (`docs/llms.txt`), a user guide, and a cookbook of patterns with their pictures
- No runtime dependencies; the same code runs in Node.js 22 and later and in the browser

[Unreleased]: https://github.com/uminekokenimu/suiren/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/uminekokenimu/suiren/releases/tag/v0.1.0
