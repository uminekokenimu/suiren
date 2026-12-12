# DD-058: Review of the Project and the Plan from Here

**Status**: Current. A review and a plan; the library did not change. The plan's items
are in [TODO.md](../TODO.md), in the recommended order.

**Question**: After the fuzz campaign (DD-057), where does the project stand, and what
is worth improving, in which order?

**Method** (2026-11-18, Node 22.23): the whole suite as a
baseline, then probes the suite does not have:
- 18,000 layouts of fresh random diagrams (`richDiagram` seeds 1 to 3000, six option
  sets each) with timings; hubs, long chains, the older generator's diagrams, and
  diagrams of 60 to 120 steps
- 4,800 mutated sources (characters and tokens deleted, inserted, and swapped; lines
  dropped and duplicated) for the parser's errors
- hostile text in every place where a name or an option reaches the output, and the
  resulting SVG files opened in Chromium as XML documents and as images
- 960 random diagrams drawn in Chromium in four fonts and five sizes (does the text fit?)
- real text widths per script against the estimate
- bends, crossings, detours, and label positions of the samples; a look at the pictures
- a CPU profile of the slowest layout and a count of its routing passes
- the suite on Node 20, 24, and 26; dependencies, the package's contents, CI logs, and
  the documents against the code

**State**:

| Area | Result |
|------|--------|
| Suite | 787 tests pass in 8 s, also on Node 20.20, 24.22, and 26.13; heavy tier 45 pass; coverage 98.5% lines, 96.3% branches; samples and Markdown diagrams up to date; visual check 0 errors, 0 warnings; the extension packages |
| GitHub | `main` and the weekly heavy run green; no tag and no release |
| Random diagrams, usual options (default, horizontal, a mode) | 9,000 layouts, 14 with a fault (0.16%): finding 2 |
| Random diagrams, mixed stress options | 9,000 layouts, 58 with a fault (0.6%): 39 with a label over a step (text widths doubled, font size 24, widths fitted to 300 px), 18 with shared stretches, 1 label overlap |
| Hubs, long chains | 2,500 layouts, no fault |
| The older generator (`randomDiagram`, seeds 1 to 1500; the suite runs 1 to 400) | 6,000 layouts, 9 with shared stretches (seeds 444, 734, 985): finding 2 |
| Diagrams of 60 to 120 steps with about two arrows per step | 180 layouts under the usual options, 1 with a shared stretch; slow: finding 5 |
| Mutated sources | 2,211 rejected, each with a `ParseError`, a line, and a column inside the source; no other exception; `locate()` agrees with `parse()` |
| Injection | Names, labels, legends, titles, id prefixes, fonts, colors, and Markdown errors are escaped; links take only relative paths, `http(s)`, and `mailto`, in any letter case; Markdown block names cannot leave the image folder |
| Text in Chromium | 960 drawings, no text outside its shape |
| Lines of the samples | About one bend per arrow (0.2 to 1.6), under 0.65 crossings per arrow, detours under 10% (the packed manufacturing samples apart) |
| Speed | Median 14 ms per random diagram of 2 to 40 steps; 27 of the 31 samples are routed once; the 1000-part sample takes 7 s in CI |

**Findings** (what the plan answers):

1. **A name can make the SVG file unreadable.** Lane and step names are also written
   into XML comments, and `--` is not allowed there: `A = Sales -- East`, or a step
   written `A: Pre--check`, gives a file that Chromium refuses ("Unexpected token"), so
   the image stays empty in any `<img>`, which is how GitHub shows it. Control characters do the same
   (a vertical tab, which is PowerPoint's line break inside a paragraph and comes along
   with pasted text; NUL; U+FFFE): they are not XML characters at all. Inline in HTML both are forgiven, which is why the visual check
   (inline) and the fuzz campaign (names without `--`) did not see it. Of the 2,589
   mutated sources that still drew, 231 gave such a file (the mutations insert `--` and
   control characters on purpose). Around it: [DSL.md](../DSL.md) says a name cannot
   contain `--`, but the parser takes it where no arrow follows; U+2028 in a line gives
   a confusing error (the pattern's `.` stops there).
2. **The last routing faults, counted on fresh seeds.** Shared stretches along a
   fan-out trunk in 6 of 2,600 seeds under the usual options (425, 505, 1249,
   1252, 2041, 2484), and in 3 of 1,500 seeds of the older generator; `randomDiagram(444)`
   reduces to seven lines (a step with four arrows out, and another step that leads to
   one of their targets). One straight line through steps is left (seed 1217, horizontal):
   a decision with nine arrows runs out of ports and the router falls back to a direct
   line, the worst picture it can draw. Labels over a step under default options: one
   (seed 1059, horizontal).
3. **Branch labels drift from their decision.** Of the 182 labeled branches in the
   samples, 17 have their label more than 60 px from the diamond, and 4 are nearer to
   another decision: "不合格" of `書類通過?` sits 213 px away, 13 px from `一次評価`
   (`business/hiring`); "自社起因" sits 872 px away (`business/returns-claims`); "Yes"
   of `Paid on Time?` sits at the arrowhead (`business/order-to-cash`). In random
   diagrams 22% are more than 60 px away. This is the most visible weakness in the
   pictures.
4. **Japanese labels break inside words.** Lines are balanced by width only:
   "出荷指|示", "ヒ|アリング", "バック|アップ", "開|始", "回|答" (5 of 12 everyday labels).
5. **Rare, long layouts.** A dense diagram of 27 steps and 50 arrows
   (`richDiagram(1942)`) takes 5 s in the screen mode and 1 s by default, where a
   typical one takes 14 ms: 18 routing passes of about 0.3 s (three width fits, six
   attempts each), 95% of the time in the router's search. Where the first attempt
   leaves one label over a line, the five retries leave it too and change nothing;
   with a wrap width already at its minimum the same width fit runs four times
   (`richDiagram(1708)`: 24 of 30 passes). Stopping early is no simple cure: in a
   quarter of the retry loops the best attempt follows two that did not improve.
   Samples do not get there (27 of 31 route once), but a half-written diagram in a
   live preview can; 53 of the 18,000 random layouts took more than a second (run four
   at a time). It grows with size when the arrows are dense and unordered: of 180
   layouts of random diagrams with 60 to 120 steps and about two arrows per step, half
   took more than 2 s, 25 more than 10 s, and one 243 s (115 steps, 221 arrows, screen
   mode), while the 1000-part sample, with as many arrows per step but in bundles,
   takes 7 s. The VS Code extension lays out on the extension host's thread, and
   nothing stops a layout.
6. **The platform moved.** Node 20 reached its end of life on 2026-04-30 (22 until
   2027-04, 24 until 2028-04, 26 is the LTS since 2026-10). The workflows' actions
   target the Node 20 runtime and are "forced to run on Node.js 24" (warning in every
   run). `npm audit` reports markdown-it 15.0.2 (development only; fixed in 15.0.3).
   The pinned playwright-core (1.56) no longer finds a newer installed
   Chromium (`npm run test:visual` fails then without `CHROMIUM_PATH`). TypeScript 7
   is out (5.9 installed).
7. **Nothing is released.** No tag, a changelog with one "Unreleased"
   section of 150 lines. `npx github:uminekokenimu/suiren` follows `main`; nobody can
   pin a version. The package would carry 318 kB of source maps that point to sources
   it does not include (44% of its size).
8. **Smaller gaps.**
   - Mistakes that draw silently, and that a Japanese input method makes by itself:
     `A: 受付 －－＞ A: 確認` (also `ーー>`, `->`, `→`) is one step named with the whole
     line; `＜確認＞` and `（開始）` are plain boxes; Mermaid's `-->|yes|` makes a step
     named `|yes| …`; `A：受付` and a Japanese lane alias are errors without a hint.
     The check reports only loose ends (DD-054 A1 proposed hints).
   - `suiren check` misses names that differ by a zero-width space, a soft hyphen, a
     dash variant, or a look-alike letter, and Japanese variants (サーバー/サーバ,
     受け付け/受付).
   - Width estimates outside Latin and CJK: emoji and enclosed characters (①, ㈱, ㎡)
     are drawn 14% wider than estimated; Cyrillic and Greek are estimated 1.7 times
     too wide, Thai, Arabic, Devanagari, and half-width kana 1.3 times.
   - The command line reads and writes files only (no standard input or output, no
     watch mode).
   - The extension has no export, completion, or rename (a step's name is its identity).
   - A 32 kB line of unfinished arrows parses in 220 ms, growing with the square of
     its length; nothing bounds the size or time of a layout (servers).
   - The interactive style has no rules for forced colors or reduced motion.
   - Four functions are longer than 200 lines (`parseWithLocations`, `routeEdges` with
     about 100 branches, `assignRanks`, `searchRoute`); `layout.ts` (2,181 lines) holds
     ranks, packing, sizes, positions, labels, modes, and orientation.
   - Documents: the changelog lists `wrapText()`, which the package does not export;
     the README is 259 dense lines.
9. **What swimlane users will miss** (not faults; each needs a decision):
   phases (a titled band across all lanes), lane groups (a company with its
   departments, inside and outside), notes on steps (a deadline, a system, a form),
   step numbers for written procedures, emphasis that needs no color (the changed
   steps, the bottleneck), a visible title.

**Decision**: work in this order (numbers are the items of the task list of then):

| Order | Item | Finding | Size |
|-------|------|---------|------|
| 1 | 20: every name gives a well-formed SVG | 1 | S |
| 2 | 21: housekeeping: Node 22/24/26, actions, dependencies, tools, package, document drift | 6, 7, 8 | S |
| 3 | 22: the probes of this review become tests, with fresh seeds every week | 1, 2 | S–M |
| 4 | 19: the last routing faults; the last resort is never a line through steps | 2 | M |
| 5 | 23: branch labels at their decision | 3 | M |
| 6 | 24: Japanese wrapping at word boundaries | 4 | M |
| 7 | 25: mistakes that draw silently (full-width arrows and brackets, `->`) | 8 | S–M |
| 8 | 26: long layouts of dense diagrams; a speed guard in the suite | 5 | M |
| 9 | 27: releases by tag | 7 | S |
| 10 to 18 | 28 to 36: labels under stress, widths of other scripts, a wider check, command line, extension, splitting the two big modules, documents, limits and accessibility, new kinds of samples | 2, 5, 8 | S to L |
| Open | 37: swimlane features; 17: AI options (DD-054); 16 and 8: publishing; 18: Markdown zoom | 9 | — |

Bugs come first because they break the main use (an image on GitHub), then the
platform because it costs little and ages daily, then tests so the fixes stay fixed,
then what a reader or a writer meets in every Japanese business diagram (labels, line
breaks, full-width typing), then speed, then a release that makes all of it pinnable.

**Alternatives considered**:
- `Intl.Segmenter` for Japanese line breaks → its word boundaries come from the ICU
  data of each Node and browser version, so the same source would draw differently on
  two machines and `--check` would fail in CI; rules by character class are
  deterministic and need no data
- Splitting `layout.ts` and `router.ts` before anything else → delays fixes that
  readers see; instead each task first moves the part it touches into its own module,
  with the samples' SVGs unchanged as the proof
- A mutation-testing tool to grade the suite → the probes above found real faults
  faster; revisit if coverage stops telling anything
- A bundler and a minified browser build now → useful only once the package has a
  name on npm (not planned); the playground can load the modules as they are
- Keeping Node 20 until something breaks → nothing breaks today (all four versions
  pass), but security fixes ended in April; dropping it is free now

**Rationale**: The core holds: on fresh random diagrams 99.8% of the layouts under
usual options are clean, no mutated source escaped as anything but a parse error, and
real rendering fits the text. What the review found sits at the edges the earlier
campaigns did not reach: text that is hostile to XML rather than to the layout, the
positions of labels rather than their overlaps, the look of Japanese line breaks, and
the calendar. Each has a number here, so each fix can be checked against it.
