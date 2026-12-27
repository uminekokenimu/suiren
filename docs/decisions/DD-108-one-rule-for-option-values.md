# DD-108: One Rule for Option Values, and Bounds for Sizes

**Status**: Current, except item 11: the package no longer exports `getTextEm` and `wrapText`,
and the two functions that read their options argument are gone (DD-134). Found by a review.
Extends DD-073 (`limits`) and the option checks of DD-035, DD-046,
DD-049, and DD-079.

**Problem**: Some options refused a wrong value with a clear `RangeError` (`mode`,
`orientation`, `packedGroups`, `textMetrics`, `numbered`, `locale`, the sizes,
`limits.lanes`), others took it without a word: `theme: "drak"` and `"Dark"` drew the
light colors, `laneOrder: "Auto"`, `part: "heder"`, `uniform: "no"`, and `evenRows: 1`
were ignored, `staircase: "false"` and `interactive: "yes"` were taken as true, and
`limits: { steps: -1 }` lifted no limit. The checks lived where each option was read,
so a wrong drawing option was found only after the layout, and a Markdown document
without a diagram checked nothing. The sizes had no upper bound: `fontSize`,
`lanePadding`, `rowHeight`, or `textWidthScale` at 1e6 overflowed the stack in
`corridorTracks`, and at 1e9 some ran for seconds first.

**Decision**:

1. **The rule** is the one the clear checks already followed: a value of the wrong kind,
   or outside its set or its bounds, is a `RangeError` whose message names the option,
   what it may be, and the value: `Option 'theme' must be "light", "dark", or "auto",
   got "drak"`. Texts are shown in quotes, short lists and objects as JSON. Words are
   matched exactly (no folding of case: `"Dark"` is refused, so that what a file says is
   what is drawn, as with the DSL's own words).
2. **One module**, `src/options.ts`, holds the checks and the bounds; it knows the
   options only by their types, so every module may use it. Every public function checks
   its options first, before any work: `render`, `layout`, `renderLayout`,
   `renderScrollable`, `scrollableHtml`, `renderMarkdown`, `syncMarkdownImages`,
   `renderSwimlaneHtml`, the plugins (when added; settings given as a function, at each
   block), `renderDiff`, `diffDiagrams`, `unitedDiagram`, `diffText`, `listScenarios`,
   `scenarioText`, `checkPolicy`, `readPolicy`, `policyText`, and, for their `locale`
   (DD-106, DD-109), `parse`, `locate`, `checkDiagram`, and `checkFixes`. The values
   inside the options of the text measures (`getTextEm`, `wrapText`: `bold`,
   `monospace`, `wide`, `scale`) are not checked: the measures are called millions of
   times in a layout and take their options from it; their options argument comes
   under the rule at the public entry (item 11).

   `null` and `undefined` mean "not given", for every option of every one of these
   functions, inside `limits`, `colors`, and `darkColors`, and for the options object
   itself, as `null` options did before the checks: callers pass `null` from JSON and
   from forms. Each function reads its options through one helper (`stated`), which
   drops such entries before anything else, so a mode's default or Markdown's `"auto"`
   theme is kept where the option is `null`, and no function crashes on a `null`
   options object. Only a value of another kind (a text; a number until item 8) in place of
   the options object is refused. The helper reads each option by
   its name, as the functions did before, so an inherited value, a getter, a frozen
   object, and an entry that is not enumerable count as a plain entry does (inside
   `limits`, `colors`, and `darkColors` too, where the other own entries are kept so a
   misspelt name is still refused); names no function knows are left out, being ignored.
3. **Unknown names** are ignored at the top level, as before: one object often carries
   other settings too (the plugins pass theirs with the render options, VS Code passes
   `pngScale` and `lineAnchors` to every drawing, a site's configuration may hold
   anything), TypeScript already catches a misspelt name for typed callers, and refusing
   would break callers that do what the documents show. Inside `limits`, `colors`, and
   `darkColors`, which belong to suiren alone, an unknown name is an error: a misspelt
   limit would quietly lift a bound that a service relies on, and a misspelt color would
   quietly not be drawn. (`Option 'limits' takes lanes, nodes, edges, work, got
   "steps"`.)
4. **Bounds**, found by trying (every sample but the large ones at each bound and at
   all bounds together, checked with `test/invariants.js`; the routing work counted with
   `layoutWithEffort` on three samples and the 1000-part machine):

   | Option | Allowed | What was seen |
   |---|---|---|
   | `fontSize` | 6 to 72 | at 5 and below, text runs over the outlines of steps (13 to 43 problems a sample); the work grows with the size (×5 to ×20 at 100 on small samples, ×2.3 at 72 on the 1000-part machine) |
   | `lanePadding` | above 0, at most 400 | ×2.9 work on the 1000-part machine at 400; ×30 on small samples at 1000, and lanePadding and rowHeight 1000 together ran over 5 minutes there |
   | `rowHeight` | above 0, at most 600 | ×2.8 work on the 1000-part machine at 600 |
   | `textWidthScale` | 0.1 to 5 | works to 1000 (wrapping keeps steps narrow), but nothing is wider than 5 times the metrics; at 1e6 one letter is wider than a corridor can be split |
   | `wrapWidth` | 0 or more | any width: wrapping only narrows |
   | `maxWidth` | above 0 | any width: fitting only narrows |
   | `limits.*` | whole numbers of 1 or more | counts of lanes, steps, arrows, and work |

   The work grows with the room between rows and lanes because every 12 px of it is one
   more track of the router. Lane padding and row height below the room the arrows need
   are raised to it, as before, so they keep no lower bound but 0. The command line's
   number flags use the same bounds and keep their own messages
   (`--font-size must be a number from 6 to 72`, exit 2).
5. **The overflow** was no recursion: `corridorTracks` (and the gutters beside it) added a
   corridor's tracks with `push(...tracks)`, and a call takes about 120,000 arguments.
   Inside the bounds a tall note in even rows still made such a corridor (20,000 words
   at font size 72), so the tracks are appended one by one (`appendLines` in
   `asking.ts`); the drawings are the same byte for byte.

6. **`namePrefix`** may hold only what a block's name may: letters, digits, `_`, and
   `-` (the command line makes its prefix of the file's name in the same way). The names
   made of it are written as they are into the region markers of `syncMarkdownImages`
   (`<!-- suiren:begin NAME -->`) and its alt text, so a prefix with `-->` ended the
   comment and what followed was markup (found by `test/escaping.test.js`). The other
   texts of options were looked at: `title`, `description`, `fontFamily`, the colors, and
   `anchorClass` are escaped where they are written, `idPrefix` and the names in IDs are
   reduced to safe characters, `imageDir` goes through `encodeURI` in the link (a `)` in
   it can end the link early, but makes no markup), and `maxHeight` is escaped into a
   `style` attribute (it can add CSS declarations to the box, no markup). The locales of
   every module (DD-106, DD-109) are refused by the same rule (`inLanguage`).
7. **`maxHeight` and `imageDir`**, the two loose ends of item 6, are closed. `maxHeight`
   is a CSS length and nothing else: a number with `px`, `em`, `rem`, `%`, or a viewport
   unit (`vh`, `vw`, `dvh`, `svh`, `lvh`, `vmin`, `vmax`), `0`, or `"none"` (which the
   Markdown functions use for line anchors). No document uses a `calc` expression, and it would let
   a value hold any expression, so it is refused with the rest: a value could otherwise
   add declarations of its own to the box (`1px; position: fixed`). The target of the
   image link of `syncMarkdownImages` encodes `(` and `)` as `%28` and `%29` besides what
   `encodeURI` encodes (spaces, angle brackets), so a folder named `my (old) dir` is
   linked as `my%20%28old%29%20dir/...` and a `)` no longer ends the link; an ordinary
   folder is linked as before, and the regions are found again by their markers, so a
   second run changes nothing.

8. **The options argument** (found by a review of the public surface, which called
   each public function of the builds before and after the change with the same
   arguments): `render` and the functions that draw refused a number in place
   of the options object, while `parse`, `locate`, `checkDiagram`, `checkFixes`,
   `findSwimlaneBlocks`, `listScenarios`, `scenarioText`, `diffDiagrams`,
   `unitedDiagram`, `diffText`, `readPolicy`, `checkPolicy`, and `policyText` ignored a
   text or a list there, and `findSwimlaneBlocks`, which did not read its options
   through `stated`, crashed on `null` options and refused `{ locale: null }`. Now
   `stated` reads the argument of every public function under one rule: `undefined`,
   `null`, and a number are no options; any other value that is not an object (a text,
   a switch, a bigint, a symbol, a function, a list) is a `RangeError`,
   `Option 'options' must be an object, got "x"`. A number is taken because it is the
   index that `Array.prototype.map` passes as the second argument: `sources.map(render)`
   drew every source before the checks, and refusing it broke such code for nothing,
   since no number can mean options. The markdown-it plugin still takes its settings as
   a function, and reads what that function gives under the same rule. Inside the
   object nothing changes: `null` for any option is that option not given, now also in
   `findSwimlaneBlocks`. The text measures (`getTextEm`, `wrapText`) came under the rule
   later (item 11).
9. **`maxHeight`** takes a number with a unit, `"0"`, or `"none"`, where a unit is 1 to 5
   ASCII letters in either case, or `%`: suiren checks the unit's form, not that CSS
   knows it, so `"5none"` and `"1abcde"` are taken, and a browser ignores a length it
   does not know. The list of eleven units refused lengths that
   CSS has (`600pt`, `10cm`, `40ch`, `80VH`, since CSS units are not case-sensitive),
   and would refuse the units CSS gains later; what made the value safe in the `style`
   attribute was never the list but the shape: no space, bracket, semicolon, quote,
   slash, or line break can stand in it. Expressions (`calc()`, `min()`, `var()`),
   keywords (`auto`), the empty text, and a bare number other than zero stay refused:
   they are no lengths, or hold any expression. The message says "a number with a CSS
   unit such as "80vh", "600px", "40em", or "100%", or "0", or "none"".
10. **`namePrefix`** is unchanged, the empty text still refused (a name made of it would
    begin with `-`); its message and the guide say "one or more of letters, digits,
    `_`, and `-`", which is what the check always asked.
11. **The text measures** (found with item 8's change): `getTextEm` and
    `wrapText` are exported and take options last, but were outside the rule: `null`
    was a `TypeError`, and `"dark"`, `true`, and `[]` were taken without a word. The
    package now exports two small functions of the same signatures from `index.ts`,
    which read the argument through `optionsArgument` in `options.ts` (the first lines
    of `stated`, which uses it too, so the rule is written once) and call the inner
    measures of `utils.ts` and `wrap.ts`, unchanged, so no drawing moves and the
    layout's calls pay nothing. The object is passed on as it is, not filtered to the
    names of `stated`, since the text options are not among them. The argument is under
    the rule; the values inside it are not checked (item 2).

**Consequences**: A caller that passed junk gets an error now (said in the CHANGELOG).
`positiveOption` left `metrics.ts`; `resolveMetrics` reads options that the layout has
checked. `scenarioText` and `policyText` refused nothing before and wrote English for
any locale but `"ja"`. The guide's table gives the bounds, and a test holds them to
`NUMBER_BOUNDS`. Found on the way, not changed: `titleProblems` in `test/invariants.js`
measures the title without `textWidthScale`, so it reports a title wider than the
drawing for scales below 1 where the layout measured it narrower.

**Note, 2026-12-27**: the rule goes on to data that is no option, content and drawings made or changed by hand
(DD-152), whose messages begin with `Argument` in place of `Option`. A color of `darkColors` is checked for
more than being a text: under the theme `"auto"` it is written into a style sheet, so one that holds `;`, `{`,
`}`, `<`, `>`, a quote, a backslash, `/*`, a line break, or another control character is refused.

**Note, 2026-12-27**: a color of `darkColors` with a `(` that is not closed is refused too: in the style
sheet it would swallow the rules behind it.
