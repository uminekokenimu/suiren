# Guide

How to use suiren: from the command line, in code, in a page, in Markdown, and in an
editor. The language itself is in [DSL.md](DSL.md); patterns to start from are in the
[cookbook](COOKBOOK.md).

## Contents

- [Running it](#running-it): the playground in the browser, the command, pinning a
  release, `render()` in code
- [Options](#options): [layout](#layout), [drawing](#drawing), [the scroll box and
  Markdown](#scroll-box-and-markdown), and the bounds of their values
- The drawing: [text widths, fonts, and line breaks](#text-widths-and-fonts),
  [colors and themes](#colors-and-themes), [modes](#modes),
  [horizontal lanes](#horizontal-lanes), [large diagrams](#large-diagrams),
  [text nobody has checked](#text-nobody-has-checked), [interaction](#interaction)
- [Long diagrams in a page](#long-diagrams-in-a-page-sticky-lane-names): the scroll box,
  and [printing it](#printing)
- [Checking and comparing diagrams](#checking-and-comparing-diagrams):
  [checking](#checking-diagrams), [differences between versions](#differences-between-versions),
  [ids of steps](#ids-of-steps)
- [Diagrams in Markdown](#diagrams-in-markdown): [blocks and their images](#writing-diagrams-inside-markdown),
  [where a block is drawn](#where-a-block-is-drawn-and-what-to-rely-on),
  [pages that accept HTML](#pages-that-accept-html),
  [markdown-it and remark](#markdown-it-and-remark-plugins)
- [Languages](#languages): what follows the locale, and what stays English
- [VS Code](#vs-code)
- [Command line](#command-line): every command and flag, standard input and output
- [The package in code](#the-package-in-code): loading it, and
  [the steps, one by one](#the-steps-one-by-one)

## Running it

To try the language first, the [playground](https://uminekokenimu.github.io/suiren/) is
an editor beside the drawing that runs in the browser: pick a sample or type, and it
draws as you type, with the line and column of an error. Its page allows no connection
at all, so nothing typed there leaves the browser. It runs the latest `main` and names
its commit at the bottom; it is `examples/browser-example.html`, which a local web
server (`npx serve .`) also shows with the library built in the working tree (DD-122).
Without knowing the language, press **Copy for AI** there, paste the text into an AI
assistant, and write at its end what the diagram should show; tick **with my diagram** to
have the one in the editor changed. Paste the whole answer into the editor: the diagram in
it replaces the text, and undo brings the old text back (DD-158).
Under the editor the page lists what [`suiren check`](#checking-diagrams) finds in the text;
press a finding to go to its line. Turn the switch at the top to **Compare** to see the
[difference of two versions](#differences-between-versions), pasted or read from files,
also as a sample (DD-159).
**Share link** copies a link that holds the diagram itself, and whoever opens it sees the same
diagram; the site stores nothing. Anyone who has the link can read the diagram. A link may stop
opening after a later change of the page: keep the text you need. Some mail and
chat programs cut off long links; the page says when a link is longer than 2,000 characters (DD-160).
A diagram that comes by a link is drawn within limits (40 lanes, 300 steps, 300 arrows, and
400,000 steps of routing work; see [Text nobody has checked](#text-nobody-has-checked)), since a
short text can keep the tab busy for a long time. A larger one stands in the editor, not drawn,
beside a button **Draw it anyway**; after a press on it, after a change of the text, and for
whatever you type or paste, the page draws without limits (DD-163).

```sh
npx https://github.com/uminekokenimu/suiren/releases/download/v0.4.1/suiren-0.4.1.tgz flow.swim
```

This writes `flow.svg` next to the file. The address is the package file of a release: it
is already built, so nothing is built on your machine. The package is not on npm. In a
project, install the same file, and `npx suiren` runs it:

```sh
npm install --save-dev https://github.com/uminekokenimu/suiren/releases/download/v0.4.1/suiren-0.4.1.tgz
```

`npm install --global` and the same address put the command `suiren` on your path.

The second way takes the source from GitHub and builds it on your machine, a larger
download: `npx github:uminekokenimu/suiren#v0.4.1 flow.swim`, or in a project
`npm install --save-dev github:uminekokenimu/suiren#v0.4.1`. Without the tag that is the
latest `main`, which may change any day.

In this guide `suiren` stands for whichever you use:

```sh
suiren flow.swim               # flow.svg next to the file
suiren flow.swim -o out/       # into a folder
suiren - < flow.swim > flow.svg  # as a filter in a pipe
suiren flow.swim --watch       # again whenever the file changes
suiren check flow.swim         # likely mistakes that still draw
suiren markdown README.md      # the diagrams of a Markdown file
suiren diff old.swim flow.swim > changes.svg  # what changed, as one picture
suiren ids --write flow.swim    # ids for the steps, in the text only
suiren guide                   # the guide for writing diagrams, for a language model
```

Each release on [GitHub](https://github.com/uminekokenimu/suiren/releases) lists its
changes (the section of [CHANGELOG.md](../CHANGELOG.md)) and has the VS Code extension
(`.vsix`) attached.

In code, `render()` takes the source and returns the SVG as a string:

```js
import { render } from "suiren";

const svg = render(source, { theme: "auto", title: "Order flow" });

document.getElementById("diagram").innerHTML = svg;   // in a page
writeFileSync("diagram.svg", svg);                    // in Node.js
```

`render()` throws a `SwimlaneProcessingError` with `type` (`"ParseError"` or
`"LayoutError"`), `message`, and, for parse errors, `line` and `column`.

The package can also be loaded with `require`, and its steps called one by one: see
[The package in code](#the-package-in-code).

## Options

Every option is optional. The same options go to `render()`, `renderScrollable()`,
`renderMarkdown()`, and the plugins; the command line has a flag for most of them
([below](#command-line)).

A value of the wrong kind or outside what the tables allow is refused at once with a
`RangeError` that names the option, the value, and what it may be, such as
`Option 'theme' must be "light", "dark", or "auto", got "drak"`; options read from JSON
or YAML are checked as well as typed ones; `null` is an option not given, as is a `null`
options object. A number in place of the options object is no options either: it is the
index that `map` passes, so `sources.map(render)` draws every source; any other value
that is not an object (a text, `true`, a list, a function) is refused. A name that suiren does not know is ignored,
since one object often carries other settings too; inside `limits`, `colors`, and
`darkColors` it is an error, so that a misspelt limit does not quietly lift a bound.
In the functions for Markdown, anything but a text in the place of the text is refused the
same way, with the name of the argument: `Argument 'markdown' must be a text`.

### Layout

| Option | Default | Meaning |
|--------|---------|---------|
| `fontSize` | `14` | Text size in px, a number from 6 to 72. Shapes and distances scale with it; arrow labels are 2 px smaller |
| `lanePadding` | `50` | Free space on each side of the widest step of a lane, in px: a number above 0, at most 400 (less than the arrows need is raised) |
| `rowHeight` | `100` | Distance between rows in px, at font size 14 (the default scales with the font size): a number above 0, at most 600 |
| `wrapWidth` | `168` | Width in px at which the text of a step wraps: 12 em, so it scales with the font size. `0` never wraps: a number of 0 or more |
| `maxWidth` | none | Width in px to fit: the text wraps narrower until the drawing fits (or, where none that fits is as free of arrows over each other as the first, the narrowest that is), for places that shrink wide images (GitHub): a number above 0 |
| `mode` | `"document"` | Where the diagram is read: `"document"`, `"screen"`, or `"overview"`; see [Modes](#modes) |
| `defaultMode` | `"document"` | The mode where neither `mode` nor the first line of the source names one: for tools whose setting should not override a file |
| `orientation` | `"vertical"` | `"horizontal"` draws lanes as rows and the flow from left to right; a first line `swimlane horizontal` does the same |
| `numbered` | `false` | Number the steps of the work in the order they are first written (`1.` in bold before the name); a first line `swimlane numbered` does the same, and the option overrides it either way. See [Step numbers](DSL.md#step-numbers) |
| `staircase` | `false` | Every step one row below the one before, also across lanes (by default a handoff may stay on its row) |
| `evenRows` | `false` | Every row as tall as the tallest, so steps follow at equal distances (set by the screen mode) |
| `uniform` | `false` | One size for all boxes, one for all decisions, one width for all lanes: the diagram reads like a table |
| `laneOrder` | `"source"` | `"auto"` reorders the lanes so that lanes with many handoffs sit side by side; the lanes of a [group](DSL.md#groups-of-lanes) stay together, and so do the lanes of a step across lanes when they are written together (written apart, they may stay apart) |
| `packedGroups` | `"stack"` | `"side"` puts packed groups of one lane side by side: much shorter and wider, for very large diagrams |
| `textMetrics` | `"proportional"` | How text widths are estimated: `"proportional"`, `"wide"` (Verdana-like), or `"monospace"`. Chosen from `fontFamily` when not given |
| `textWidthScale` | `1` | Multiplies the estimated width of Latin text, for fonts wider or narrower than the metrics assume: a number from 0.1 to 5 |
| `fontFamily` | GitHub's Markdown font stack with Japanese fonts | The CSS font family of the SVG; its first name also chooses `textMetrics` |
| `limits` | none | The largest diagram and the most routing work to accept: `{ lanes, nodes, edges, work }`, each a whole number of 1 or more; see [Text nobody has checked](#text-nobody-has-checked) |

### Drawing

| Option | Default | Meaning |
|--------|---------|---------|
| `theme` | `"light"` | `"dark"`, or `"auto"`, which follows the reader's light or dark mode |
| `colors` | the theme's palette | Any subset of the colors; see [Colors](#colors-and-themes) |
| `darkColors` | the dark palette | The same for the dark colors of `"dark"` and `"auto"` |
| `interactive` | `false` | Pointing at a step highlights its arrows; focusing it traces its whole path. No script needed; see [Interaction](#interaction) |
| `title` | `"Swimlane diagram"` | The accessible name (`<title>`) of a diagram without a `title` line; a `title` line in the source is drawn and names the diagram instead (DD-081) |
| `description` | a generated summary | The accessible description (`<desc>`) |
| `locale` | English | `"ja"` writes the generated text and the parse errors in Japanese; a locale is also written as the SVG's `lang`. See [Languages](#languages) |
| `idPrefix` | a hash of the diagram | Prefix of the element IDs, so several diagrams can share a page |
| `part` | `"all"` | `"header"` or `"body"` draws only the band of lane names or what is below it (used by the scroll box) |

### Scroll box and Markdown

| Option | Default | Meaning |
|--------|---------|---------|
| `maxHeight` | `"80vh"` | `renderScrollable()`: the height at which the box starts to scroll: a number with a CSS unit such as `"80vh"`, `"600px"`, `"40em"`, or `"100%"`, `"0"`, or `"none"`; suiren checks the unit's form (1 to 5 letters, or `%`), not that CSS knows it (`"5none"` is taken, and a browser ignores a length it does not know); nothing else (no space, no `calc` or `var` expression, no `auto`) |
| `namePrefix` | `"diagram"` | Markdown: the name of unnamed blocks (`diagram-1`, `diagram-2`, …), and so of their image files: one or more of letters, digits, `_`, and `-`, as in a block's name |
| `imageDir` | `"diagrams"` | `syncMarkdownImages()`: the folder of the SVG files, relative to the Markdown file, as `/` paths (the command's `--dir`); in the link, spaces, parentheses, and angle brackets are percent-encoded |
| `lineAnchors` | `false` | Markdown, for editor previews: full-height diagrams with an anchor at each line that writes a step |
| `onError` | none | Plugins: called for every block that cannot be drawn, so a build can fail |

## Text widths and fonts

Boxes are sized from per-character text widths, without a font engine. The defaults fit
GitHub's fonts and Helvetica- or Arial-like fonts. A `fontFamily` that starts with
Verdana, DejaVu Sans, Bitstream Vera Sans, or Geneva switches to wider widths, a
monospace name to 0.6 em per character; for other unusual fonts set `textMetrics` or
`textWidthScale`. Latin, Greek, and Cyrillic are measured letter by letter, CJK
characters count an em, and marks that sit on another character take no room.

Long names wrap into balanced lines without cutting words: Japanese between phrases and
words, found from the kinds of characters; other languages between words. A step grows
with a word that is wider than a line, and only a word of more than two lines, such as a
long path, is broken; in the box of a step across lanes, which is as wide as its lanes
make it, a word is broken only when it is wider than the box. A diagram
whose text holds kana marks its texts as Japanese (`lang="ja"`), so that a browser draws
Han characters in their Japanese forms; the default fonts name `'Noto Sans CJK JP'` for
Android, ChromeOS, and Linux.

A writer steers where a Japanese name breaks with a space: a half-width or a full-width
(`　`, U+3000) space ranks with the best places for a break, those between phrases, and
above the places between words or inside a run of kanji; a space at the end of a line is
dropped, so it leaves no gap, and one inside a line is drawn. `受注データを基幹システムに登録して確認する`
takes three lines, `受注データを｜基幹システムに｜登録して確認する`; written
`受注データを基幹システム　に登録して確認する` it takes two,
`受注データを基幹システム｜に登録して確認する`. The lines are still balanced, so a space
is a preference, not a forced break; to keep a name on one line, raise `wrapWidth` (`0`
never wraps).

## Colors and themes

The default look is ink on paper: nothing depends on hue. `theme: "auto"` draws the
light colors and switches to the dark ones when the reader's system asks for a dark
color scheme, also in an image on GitHub. It also follows a reader who has forced
colors on (Windows high contrast): the diagram is then drawn in the system's own
colors. A theme that you chose stays as chosen.

`DEFAULT_COLORS` (ink on white), `DARK_COLORS` (ink on GitHub dark), and
`MONOCHROME_COLORS` (pure black and white) are exported. The color
keys: `laneFill`, `laneAltFill`, `headerFill`, `headerText`, `separator`, `nodeFill`,
`decisionFill`, `terminalFill`, `terminalText`, `nodeStroke`, `edgeStroke`, `text`,
`labelFill`, `link`, `shadow` (`"none"` removes the shadows), `spanTie` (the two thin lines
that tie the boxes of a [step across lanes](DSL.md#steps-across-lanes) over lanes in between).

```js
render(source, { colors: { decisionFill: "#cfe2ff" } });
render(source, { theme: "auto", colors: { decisionFill: "#fff8c5" }, darkColors: { decisionFill: "#2e2715" } });
```

Any CSS color does: a name, `#rgb`, a function of CSS, or a variable of the page. The dark
colors go into a style sheet inside the SVG under `"auto"`, so a value there is refused
when it holds a quote, a backslash, `;`, `{`, `}`, `<`, `>`, `/*`, an unclosed `(` or `[`, or a line
break: it could add rules of its own or swallow those behind it. The check is the same
under every theme, so a diagram that is drawn with `"dark"` is also drawn with `"auto"`.

The SVG has `suiren-*` classes (`suiren-node`, `suiren-decision`, `suiren-edge`,
`suiren-edge-label`, `suiren-lane`, …) for styling with CSS.

## Modes

A mode says where the diagram is read and chooses the layout defaults for it. Name it on
the first line (`swimlane screen`; with the orientation in any order, `swimlane
horizontal screen`), pass `mode: "screen"`, or use `--mode screen`. Explicit options
still win.

| Mode | For | Layout |
|------|-----|--------|
| `document` (default) | PDF, print, images on GitHub: the whole sheet at once | Handoffs stay on their row; rows grow one by one |
| `screen` | Pages read by scrolling: `renderScrollable()`, inline Markdown, interactive diagrams | Every step on its own row, rows the same distance apart, the width fitted to a screen (1240 px, as `maxWidth` fits a width). Arrows whose ends are more than a screen apart become connectors: a stub with a tag naming the other end, which a click follows in interactive diagrams |
| `overview` | Very large diagrams seen as a whole | Packed groups side by side, narrower text; the layout of `document` where that is smaller |

`overview` is tuned for diagrams of hundreds of parts, where it is clearly smaller than
`document`. It is never larger in area: where its groups side by side widen their lanes
while other lanes set the height, as on some small diagrams, it draws the layout of
`document`. Only with a `maxWidth` (a drawing that fits the width comes first) or a
`limits.work` that ends early may it be larger. With a `maxWidth` it takes up to twice as
long, since it makes both layouts to compare them.

## Horizontal lanes

Start the source with `swimlane horizontal` (or pass `orientation: "horizontal"`, or
`--horizontal`) to draw lanes as rows with their names at the left and the flow running
from left to right, as BPMN does. Everything else works the same; the names of
[phases](DSL.md#phases) then stand above their bands instead of at the left, and the
names of [groups of lanes](DSL.md#groups-of-lanes) at the left of the names of their
lanes instead of above them. See the [gallery](../examples/README.md#horizontal-lanes).

## Large diagrams

Steps with the same predecessors and successors in one lane, such as the parts of a
kit, are packed into a grid, and many arrows from or into one step share a trunk. A
1000-part assembly lays out in a few seconds; write such parts as
[lists](DSL.md#lists), generate the source from the data by a short script (as
`examples/manufacturing/machine.mjs` does), and run `suiren check`: among a
thousand steps nobody sees the one whose name was mistyped.

### The order of the lanes

Arrows cross mostly because lanes that hand work to each other stand far apart. The lanes
stand in the order in which they are written, and there are two ways to a better one:

- **A swap that you decide on**: `suiren check --lane-swap flow.swim` notes the one swap of
  two neighbouring lanes that leaves the fewest crossings of arrows, if one leaves fewer
  than now, with the crossings and the lanes that arrows pass, before and after (fewer
  crossings can cost longer arrows). Its fix exchanges the two lines in the text; check
  again after it, until nothing is noted. The first lane stays first;
  [groups](DSL.md#groups-of-lanes) and the lanes of a step across lanes stay together. Use
  it for a diagram that people write and read: the order stays in the text, where everybody
  sees it (DD-132).
- **An order that suiren chooses**: `laneOrder: "auto"` puts lanes with many handoffs side by
  side each time it draws, and leaves the text alone. It looks at the arrows between the
  lanes, not at a drawing, so it is quick, may move any lane, and may leave more crossings
  than there were. Use it for text that a program makes, where the order means nothing.

In code, `suggestLaneSwap(parse(source), layoutOptions)` returns the swap (`lanes`, the whole
`order`, `crossings` and `lanesPassed`, each `before` and `after`) or `null`, and
`checkDiagram(source, { laneSwap: true })` the finding; give the layout options in place of
`true` when the diagram is drawn with any. The swap is found by trial drawings, at most one
less than there are lanes, so for a very large diagram it takes that many times as long as a
drawing; `limits` hold for each of them. `suggestLaneOrder(parse(source))` returns the order
that `laneOrder: "auto"` would use, without applying it.

## Text nobody has checked

A service that draws what its visitors send decides how much one request may cost:

```js
if (source.length > 20_000) throw new Error("The diagram is too long");
const svg = render(source, { limits: { lanes: 20, nodes: 200, edges: 150, work: 300_000 } });
```

- **The length of the text** is yours to check, before the call. Reading takes time
  that grows with the length and nothing worse, whatever the text is, and so does the
  check (`checkDiagram()`).
- **`lanes`, `nodes` (steps), `edges` (arrows)**: a larger diagram is refused before
  any work is done, with a `LayoutError` whose `details` name the limit, such as
  `{ limit: "nodes", value: 512, max: 200 }`. Its message is English whatever the
  `locale` ([Languages](#languages)).
- **`work`** bounds the routing of the arrows. It is
  counted in steps of the router's search and not in seconds, so the same text is
  drawn or refused on every machine; a million steps take about a second. Samples of
  25 to 32 steps take from a thousand to twenty thousand, the 1000-part sample five
  million. A diagram that needs more for its first drawing is refused
  (`{ limit: "work", max }`). When the work runs out later, while a better drawing is
  looked for (the arrows drawn once more, more room for them, a narrower fit to
  `maxWidth`), the best one so far is returned. Placing the texts on the arrows is
  not counted in `work`; only `edges` and the length of the text bound it, so `edges`
  is the limit to keep low. With the limits above, the slowest text of at most 20,000
  characters found so far (150 arrows with texts between the same two steps,
  `mode: "screen"`) took 2 seconds of one core; with `edges: 400` and
  `work: 2_000_000` the same kind of text took 9 seconds. Measure with your own limits
  and on your own machine before you count on a number.

Every limit is optional, and without `limits` nothing is refused. `renderScrollable()`,
`renderMarkdown()`, and the plugins take the same option; in Markdown the limits hold
for each diagram. The SVG can go into a page as it is: every name is escaped, and a
link can only be a relative path, a fragment, or an address that begins with `http:`,
`https:`, or `mailto:`.

**Data made by hand** is checked too: `layout()`, `suggestLaneOrder()`, and
`suggestLaneSwap()` take what `parse()` gives, `renderLayout()`, `scrollableHtml()`, and
`lineAnchors()` what `layout()` gives, also after a round through JSON and with fields of
your own. When you changed it and something is wrong (an arrow to a step that is not there,
two steps with one id, a place that is no number, a link of another kind), a `RangeError`
names the field and what it must be:
`Argument 'content.edges[0].to' must be the id of a step of the content, got "S:Shp"`.

## Interaction

`interactive: true` alone, without any script, highlights a step's arrows when the
reader points at it or tabs to it, and traces its whole path on a click or tap; that
also works in a standalone SVG file. Screen readers get every step's name, kind, the
steps before and after it, and the length of its path. The highlight fades in and out,
except for a reader who asked the system for less motion.

With the script, a page gets events and keyboard walking:

```js
import { render } from "suiren";
import { attachInteractions } from "suiren/interactive";

container.innerHTML = render(source, { interactive: true });
const detach = attachInteractions(container, {
  onNodeClick: (node, event) => console.log(node.id, node.lane, node.label, node.link),
  onEdgeClick: (edge) => console.log(edge.from, "→", edge.to, edge.label),
});
```

The arrow keys walk the flow: forward, back, and to alternatives such as the other
branch of a decision. Every step is a `<g class="suiren-node-group"
data-id="ALIAS:Name">` (a step across lanes also has the class `suiren-span` and
`data-lanes`, which `node.lanes` reports) and every arrow a `<g class="suiren-edge-group">` with
`data-from` and `data-to`, so a page can find them. Where the SVG is shown as an image
(`<img>`, GitHub Markdown) nothing can be clicked.

## Long diagrams in a page: sticky lane names

```js
import { renderScrollable } from "suiren";

container.innerHTML = renderScrollable(source, { interactive: true, maxHeight: "70vh" });
```

`renderScrollable()` returns HTML instead of SVG: the diagram scrolls inside a box
(`<div class="suiren-scroll">`), the lane names stay at the top while scrolling down and
move with their lanes while scrolling sideways (plain CSS, no script). With horizontal
lanes the names stay at the left.

### Printing

Printed, or saved as PDF from the browser, the box shows the whole diagram: it does not
scroll, the lane names stand once above the drawing (beside it with horizontal lanes)
instead of over it, and a diagram wider than the page is scaled down to its width (never
up). The rules for this come with the box, in a `<style>` inside it that reaches only that
box, so they work wherever the HTML is pasted. A tall diagram runs on over several pages,
which may break it between rows; the lane names are not repeated on each page.

## Checking and comparing diagrams

`check` finds likely mistakes in a diagram, and `diff` shows what changed between two
versions. Each takes `.swim` files (`check` also Markdown files, block by block), `-` for
standard input, `--json` for programs, and `--locale ja` ([Languages](#languages)); each has
a function of the package behind it.

### Checking diagrams

`suiren check file.swim` (or a Markdown file) looks for likely mistakes that still draw:
one name written two ways (full-width and half-width, spaces, also one that is there in
one name alone, as in `部品 揃い` and `部品揃い`, case, an invisible character, a look-alike letter; `サーバー` and `サーバ`; in each lane a step across lanes
covers; a finding names a step across lanes with all its lanes, `in lane S+L`, and
writes a character that shows nothing as its code, `'Review<U+200B>'`), lanes and phases without steps (a lane that a step across lanes covers has one), a name that holds what was meant as syntax (`受付 -> B: 出荷`, `（開始）`, and the
shapes and arrows of Mermaid and PlantUML: `{Paid?}`, `[Start]`, `Check[x]`, `<--`, a
bare `--`; a list written as JSON writes it, a member `B: Pick,` that ends in a comma or
`;`, or `{ B: Pick, B: Pack }` on one line, with a fix that takes the comma off or
writes the list one member per line, DD-116), a line of another notation read as something else (`C => S: Order` defines a
lane, `--W: Pick-->` is a label that reads like a step, `C: (Order) --> S` a step named
`S`), a line that goes on with the one above and is not indented (`unindented-line`,
DD-128, with a fix that indents it), and, as notes, loose ends, a decision's arrow without a label, a decision with one
way out or with only lines without a head out (DD-092), a loop that no arrow leaves
(DD-085), and one answer on arrows to different steps, or written two ways (`yes` and
`Yes`; `repeated-answer`, DD-109, with a fix that writes it one way where the arrows
lead to one step), and a comment that hides an arrow: of `A: Ticket # 42 --> B: Fix`
only `Ticket` is drawn (`arrow-in-comment`, DD-084, with a fix that writes `#42` where
that gives the statement back; a line that is a comment from its start is never noted).
In a text with [ids](#ids-of-steps) it also notes the steps without one
(`missing-id`, one finding for all of them, with a fix that gives them the next free numbers), and a
number on the `ids` line that is lower than the highest id in the text (`low-ids-line`, with a
fix that raises it; DD-130). Asked for, it also suggests [a swap of two lanes](#the-order-of-the-lanes)
(`lane-swap`, DD-132). A line of
another notation that does not parse (`participant Billing`, `flowchart TD`, a code
fence) is an error that says what to write instead.
The last line for each file counts what was found, `flow.swim: 1 warning, 2 notes`, and
first the errors, where a block does not parse: `flow.swim: 1 error, 0 warnings, 0 notes`.
In Markdown a block that `suiren markdown` [refuses](#where-a-block-is-drawn-and-what-to-rely-on)
(a name used twice, no closing fence) is an error too.
A file that cannot be read stops the check before it checks any (exit 2, [Command
line](#command-line)).
Rendering prints the warnings too; `suiren check --json` prints the findings for a
program to read, each with `file`, `line`, `column`, `severity`, `kind`, `message`,
`nodes`, and `fixes` (DD-086): the ways to resolve it, as `checkFixes` gives them below,
each a `title`, `preferred` (`true` or `false`), and `edits` of the file (`line`,
`column`, `endLine`, `endColumn`, all from 1, the end not included, and the `text` that
replaces the range; in a Markdown file, positions of the document). Applying all edits
of one fix, from the last to the first, resolves its finding; check again after it.
A finding without a fix has `[]`; errors (`parse-error`) have neither
`nodes` nor `fixes`. A language model that writes diagrams gets the grammar, the common
mistakes, and this loop of checking and fixing on one page: [llms.txt](llms.txt),
which `suiren guide` prints (DD-087), so that an agent that runs suiren through `npx`
can read it without the package's files.

In code, `checkDiagram(source)` returns the findings and `checkFixes(source, finding)`
the ways to resolve one as edits of the source; `applyEdits(source, fix.edits)` gives
the corrected text. The playground lists the findings, in the words of the command, as you type.


The findings, the titles of their fixes, and the summaries can be in Japanese: see
[Languages](#languages).

### Differences between versions

When a person or a language model proposes a change to a process, `suiren diff
old.swim new.swim` draws what changed as one picture of the new version (DD-090):

![The purchase approval before and after its review](../examples/diff/purchase-approval.svg)

- **Added** lanes, steps, and arrows carry a badge with **+**.
- **Removed** ones are still drawn where they stood, plainly gone: a step hollow, with a
  dashed outline and no shadow, its name struck through; an arrow at half its width,
  its label struck through; a lane's rule hollow and dashed, its name struck through;
  each with a badge **−**.
- **Changed** steps (another shape, note, link, or emphasis, or a lane gained or lost by
  a step across lanes) and lanes (another name) carry a badge **~**, and are drawn as
  they are now. The words name a step across lanes with all its lanes (`S+L: Review`),
  and its data carries them (`lanes`, and `fromLanes` and `toLanes` of an arrow).

The marks are line and text alone, so they read in every theme, in print, and under
forced colors, and they are not the thick outline of a `mark` line (DD-080), which keeps
its meaning. A legend under the drawing names the marks that occur, and the accessible
text (the name, the description, and in an interactive drawing the description of each
step) says what was added, removed, and changed. Lanes are compared by alias, and a
lane whose alias alone changed (a rename of the alias, which the drawing does not show)
by its name, where one lane on each side has that name (DD-104); steps are compared by
lane and name, and arrows by their steps, label, and kind: a **renamed step**, or an
arrow with another label, is one removed and one added.

Where both versions have [ids](#ids-of-steps), a step of the same id is the same step
(DD-130). Renamed or put into another lane, or both, it is **one changed step**, and an
arrow that only follows it is no change:

```
2 changes: 2 steps changed.
flow.new.swim:12:55: changed step RC: Diagnose the fault (name: Diagnose → Diagnose the fault)
flow.new.swim:17:13: changed step PW: Order the part (lane: PU → PW)
```

It is drawn once, with its new name in its new lane and the badge **~**; the name before
is in the words, in the data (`oldName`; the lanes before and now are `oldLanes` and `lanes`), and in
the accessible text. An id given by hand to another step makes that one the same step,
and so do ids taken away and counted again after a step came between: write ids once, and keep
them. Steps that no id matches are compared by lane and name.

Changes of the title, the phases
(and of the phase a step is in), the groups of lanes, the legend, the first line, and
the alias of a lane are told in the summary and not drawn as changes. Without a difference the drawing is the new version's,
byte for byte.

The SVG goes to standard output (or `--out`, where `-` is standard output too), with the options of a render (`--theme`,
`--mode`, `--horizontal`, `--locale`, ...), and the changes in words to standard error,
each after its place in the version it is in:

```
$ suiren diff purchase-approval.old.swim purchase-approval.new.swim > changes.svg
9 changes: 1 lane added, 1 step added, 1 step removed, 1 step changed, 3 arrows added, 2 arrows removed.
purchase-approval.new.swim:6:1: added lane F (Finance)
purchase-approval.new.swim:9:23: changed step R: Write the request (note)
purchase-approval.old.swim:10:24: removed step P: Check the budget
purchase-approval.new.swim:11:24: added step F: Second approval?
...
```

`--json` prints the changes as data instead of the drawing: `old` and `new` (the
names of the inputs), `same` (no lane, step, or arrow changed), `lanes`, `steps`, and
`arrows`, each with its `change` (`added`, `removed`, `changed`) and `place`
(`version`, `line`, `column`), for a changed step also `aspects` (`name`, `shape`, `lanes`, `note`,
`link`, `mark`), and `other` (`topic`, `change`, and `name`, `old`,
`new` where they apply). One input may be `-`, for a version from git:
`git show HEAD~1:flow.swim | suiren diff - flow.swim > changes.svg`. The command exits
with 0 whether or not there are differences, 1 when an input does not parse (with the
file, line, and column of the error), and 2 on wrong usage, an input that cannot be
read, or an `--out` that cannot be written.

In code, `diffDiagrams(oldSource, newSource)` gives the difference as data,
`diffText(diff, { locale, oldName, newName })` the summary,
`renderDiff(oldSource, newSource, options)` the SVG, and
`unitedDiagram(oldSource, newSource)` the parse result that is drawn: the new version
with the removed parts where they stood, each part that differs with its `change`.
Without installing anything, **Compare** in the [playground](https://uminekokenimu.github.io/suiren/)
shows the same drawing and the same words for two texts.

### Ids of steps

A step is its lane and its name, so a renamed step is a new one to `suiren diff`. In a text with a line
`ids`, a step can have a number that stays, `S@5: Receive`, and `@5` alone stands for it
([DSL.md](DSL.md#ids-of-steps), DD-130). `suiren ids` writes such a text from one with
names, and back:

```sh
suiren ids flow.swim                  # prints the text, with an id beside every name
suiren ids --short --write flow.swim  # the name at a step's first place, @5 at the others
suiren ids --long --write flow.swim   # the id and the name at every place
suiren ids --remove --write flow.swim # names only again
suiren ids --remove --check *.swim    # exit 1 if a file has ids
```

- Only the references to steps and the `ids` line change. Comments, blank lines, line ends,
  spacing, and the order of the lines stay, and there and back gives the same characters.
  So `--short` keeps the name where a place writes the step in another way than its first
  one (without its lane, or without its shape).
- New numbers go on from the highest one given, which the line `ids 21` keeps. A step that
  has a number keeps it. `--remove` drops the numbers and says how many; `--add` after it
  counts from 1.
- In a Markdown file every swimlane block is turned in its place. An error in one
  file or block of the run writes no file at all (exit 1; DD-123), and `--check` still
  tells which of the others are in another form.
- `suiren check` notes the steps that have no id yet, and a number on the `ids` line that is
  behind ([Checking diagrams](#checking-diagrams)).
- One file is printed; several take `--write` or `--check`.
- The drawing is the same with and without ids.

Keep a file in names, or in the long form, where people read it: the short one needs a look at
another line for every number. In code, `writeIds(source, form)` gives the text, the
same one where it is in that form already; `form` is `"add"`, `"short"`, `"long"`, or
`"remove"`.

## Diagrams in Markdown

Diagrams use the fonts and grays of GitHub's Markdown renderer, so they look native in a
README or a wiki. Rendered with `theme: "auto"` (the command line's default) and shown
as an image, a diagram follows the reader's light or dark mode:

```md
![Order process](docs/order-process.svg)
```

### Writing diagrams inside Markdown

Write the diagram as a code block in the Markdown file. The word after `swimlane` names
the image file. A `title` line is drawn above the diagram and becomes the image's
title and alternative text; without one, the first comment line becomes them, and
nothing is drawn:

````md
```swimlane order-flow
title Order handling
C = Customer
S = Sales
C: (Order) --> S: <In stock?> --yes--> S: Ship --> C: ((Received))
S: <In stock?> --no--> C: ((Backordered))
```
````

GitHub cannot run custom renderers, so the command writes `diagrams/order-flow.svg` next
to the Markdown file and keeps an image link right after the block, between
`<!-- suiren:begin -->` and `<!-- suiren:end -->` markers. Move that region anywhere,
for example above a block folded into `<details>`, and it is updated there. Keep its three
lines together, with nothing else between the markers: where they stand in different list
items or quotes and putting them together would change how the lines after them are read,
or where a text or another picture stands between them, the command leaves the region as
it is, says so with its lines and what to do, and exits with 1 (also with `--check`).
Nothing else in the document changes, except line ends of mixed kinds.

A block is found where a Markdown reader finds it (DD-107): also in a quote (`> `), in a
list item at any depth (`- `, `10. `, nested), and in their mixes, and the link goes
inside the same quote or list item, with its marks (a region that already stands right
after that quote or item stays there where the lines after it need it). A file that begins with a byte order
mark keeps it. A line that looks like a swimlane block but is text to Markdown (it goes
on with the paragraph above it, or a fence of backticks has a backtick in its words) and a
block with a tab after a `>` that does not open its line (readers count its columns
differently), or one right after a link reference definition and a line of HTML (some
readers have it inside the HTML; a blank line before it helps), are errors with their places, in the command, the check, and the editor;
they are never skipped. So is a block where a tab, or 4 spaces or more before a mark such as `>`, leaves it unsure which
lines or which text are the block's; the error names the line where that stands. In a list item the spaces are counted
from the item's text, so a block in a quote inside an item whose text begins 4 columns in or more (after `10.`, or in a
list inside a list) is read. A line right below a list item's text that is less deep than that text, and that begins
a quote, a fence, a heading, a rule, or HTML behind 4 spaces or more, is such a line too: markdown-it ends the item
there and CommonMark reads the line as the item's text, so a block below it is not read. A tab elsewhere in a line of a block is
the diagram's text, as in a `.swim` file. Two blocks of one name, which would write one image, are refused
as well, also where the names differ only in case (`A` and `a`), in one document or in two whose images would be one file (two of one folder,
or `x/a.md y/a.md --dir ../img`), also under `--watch`: the command names both places and
what to do (a name of its own for one of them, or another folder), writes no document at
all, and exits with 1, as for any document that is not in order (also with `--check`).
Any error in a block of any document of the run writes nothing at all, no image and no
document, and exits with 1 (DD-123): fix it and run again. `markdown` takes Markdown
files (`.md`, `.markdown`); a `.swim` file is refused, with a word on how to draw it.
The other way round, `suiren README.md` reads the file as one diagram; where it cannot, the
error adds that `suiren markdown` draws the diagrams of a Markdown file.
Unnamed blocks are named after the document's file name in Latin letters, digits, `_`
and `-`, without a dash first; a name with none of them (`手順.md`) gives
`diagram-1.svg`.
A block in an
HTML comment (or a script) is hidden, as from a reader: commenting a diagram out stops
its check and its image; one inside `<details>` is found after a blank line, and is text
before one. A block without a closing fence is drawn, but gets no image link (the link
would be part of it): the command says so.

```sh
suiren markdown README.md docs/*.md          # update
suiren markdown --check README.md docs/*.md  # in CI: fail if out of date
```

This repository's own README and [cookbook](COOKBOOK.md) are written that way;
[examples/markdown/README.md](../examples/markdown/README.md) has a GitHub Actions
workflow that commits updated diagrams on every push. Checks in pull requests are a
workflow of a few lines too, and it needs only the right to read: copy
[check-diagrams.yml](../examples/markdown/check-diagrams.yml), which fails on likely
mistakes and on pictures out of date. Such a job reads files that others wrote and shows
what it finds in its log: an error or a finding quotes the text it is about, also from a
file that a symbolic link named `x.swim` leads to, so keep nothing on the job's disk that
the readers of its log may not see. GitHub itself compares the two versions of a
changed image, SVG files included, so a team that commits its pictures sees the old and
the new one in the pull request.

Links between diagrams (`link` lines) cannot be clicked where GitHub shows the SVG as
an image: add text links to the related diagrams next to it.

### Where a block is drawn, and what to rely on

"Refused" means that `suiren markdown` prints the place and the reason, writes nothing,
and exits with 1, also with `--check`. "Left" means that the text stays as it is, and "error"
that a message stands above the source. The page is what `renderMarkdown` gives; it leaves
a block without a word, and `findSwimlaneBlocks` tells the reason of a refusal (`problem`).

| Where the block stands | `suiren markdown` | In a page | What the command says |
|---|---|---|---|
| At the top, indented by 3 spaces at most, blank lines around it or not | drawn | drawn | |
| In a list item at any depth, also below the item's text | drawn | drawn | |
| In a quote, or a quote in a quote | drawn | drawn | |
| In a quote in a list item, or a list item in a quote | drawn | drawn | |
| Between HTML tags (`<details>`, `<td>`), after a blank line | drawn | drawn | |
| Between HTML tags, without a blank line before it | refused | left | "it stands in an HTML block" |
| In an HTML comment or a `<script>` | left | left | |
| Indented by 4 spaces or more after a blank line: code | left | left | |
| Indented by 4 spaces or more right below text | refused | left | "it goes on with the paragraph above it" |
| In a list item numbered other than 1, right below text | refused | left | "cannot interrupt the paragraph above it" |
| In another code block (a longer fence, or one of tildes) | left | left | |
| In a cell of a table written with bars | left | left | |
| In front matter (from a first line `---` to the next line `---` or `...`) | left | left | |
| With a first word other than `swimlane` (`Swimlane`, `swim`, `swimlane{a=b}`) | left | left | |
| With a backtick after a fence of backticks | refused | left | "may hold no backtick" |
| With a tab in the indentation that goes on with a list item | refused | error | "A tab in the indentation" |
| Without a closing fence | refused | drawn | "has no closing fence" |
| Two blocks of one name | refused | drawn | "both would be written to one image" |
| With an error in the diagram | refused | error | the error, with its line and column |

The markdown-it and remark plugins draw what their host reads as a code block, so they
also draw a block with such a tab, and one in HTML where the host shows HTML as text.

Front matter begins on the document's first line, so a document that opens with a rule
`---` and has another line `---` or `...` later loses the blocks between them: write that
rule as `***`. The markdown-it plugin leaves a block there as the code its host shows. The
remark plugin does so where it has the file's text, which `process` gives it; given a tree
alone it cannot know, and draws every block that its parser found.

Names that differ only in case (`A` and `a`) are one name to `suiren markdown`, since some
file systems keep one file for both; in a page they are two. `suiren check` tells every
block that `suiren markdown` refuses, but looks at each document by itself: two documents
that would write one image are told by `suiren markdown` alone.

What you can rely on in the images and links:

- The image is `NAME.svg` in the folder of `--dir`. A name has Latin letters, digits, `_`,
  and `-`, and begins with a letter or a digit; any other word counts as no name, and so
  does a name that Windows keeps for a device (`CON`, `PRN`, `AUX`, `NUL`, `COM1` to
  `COM9`, `LPT1` to `LPT9`, in any case), which no file can have there (DD-162). The
  number of an unnamed block is its place among the unnamed ones, so it changes when one
  is added above: give names.
- The link is three lines: `<!-- suiren:begin NAME -->`, `![TEXT](FOLDER/NAME.svg)`, and
  `<!-- suiren:end -->`. The text is the title, else the first comment, else the name; marks of Markdown in it are
  escaped, so a reader sees it as written.
- A second run changes nothing. A document that mixes kinds of line ends is written with
  one.
- When a block is deleted, its three lines and its image stay; so does the old image of a
  renamed block. Delete them by hand.

In a page, a diagram is a `<div class="suiren-diagram-block">` around a
`<div class="suiren-scroll">`, with the ids `suiren-NAME-box` (the box) and `suiren-NAME`
(the drawing), and a later block whose name is already used in the page, or whose ids an
earlier diagram has on a part of its own (`a-title`, after a block `a`), has `NAME-2`,
`NAME-3`, ... in its ids. An error is a
`<p class="suiren-error">` with the source below it. `renderMarkdown` writes line feeds as
line ends when it draws.

What may change between versions: the drawing itself (sizes, positions, the elements
inside the SVG), inline styles, ids and classes that this guide does not name, and the
words of the messages. After an update `--check` may therefore call images out of date:
run the command once.

### Pages that accept HTML

For static site generators or previews, `renderMarkdown(markdown)` replaces
every ```` ```swimlane ```` block with a scroll box with sticky lane names (a broken block
stays visible with its error); `syncMarkdownImages(markdown, { imageDir, namePrefix })`
is the image-file variant that the command uses: it returns the document with its image
links, the SVG files to write (paths under `imageDir`, `"diagrams"` by default), the
images of blocks that could not be drawn (`kept`: not written, their files and links left
as they were), and the errors. `findSwimlaneBlocks(markdown)` gives the blocks, each with the characters before
its lines in the document (`offsets`) or the `problem` that keeps it from being read.
`renderSwimlaneHtml(source, options)` renders a single block.

### markdown-it and remark plugins

Sites that render Markdown with markdown-it (VitePress, Eleventy) or unified/remark
(Astro, Gatsby, Next.js) can draw the blocks in their own pipeline. The plugins take
every [option](#options) and add no dependencies:

```js
import MarkdownIt from "markdown-it";
import { markdownItSuiren } from "suiren/markdown-it";

const md = new MarkdownIt().use(markdownItSuiren, { mode: "screen" });
```

```js
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import { remarkSuiren } from "suiren/remark";

const html = String(await unified()
  .use(remarkParse)
  .use(remarkSuiren)
  .use(remarkRehype, { allowDangerousHtml: true }) // the diagrams are raw HTML
  .use(rehypeRaw)
  .use(rehypeStringify)
  .process(markdown));
```

A broken block shows its error, with the line and the column in the document (also in
a list item or a quote; remark needs the file's text, which `process` gives it), and its
source;
`onError` lets a build collect the errors and fail, and the remark plugin also warns on
the file. Unnamed blocks are numbered per document; pass `idPrefix` when several
documents share one page. Options may be a function, read for every block (for example
from an editor's settings); attributes that other markdown-it plugins put on the block,
such as `data-line`, go on the diagram. With `lineAnchors: true` a preview that keeps
text and picture in step by `data-line`, as VS Code's Markdown preview does, can follow
the editor inside a diagram.

## Languages

suiren writes for a person in English (the default) or Japanese. The option `locale`
(`"en"` or `"ja"`), the command line's `--locale ja` (taken by a render and by `markdown`,
`check`, and `diff`), and in VS Code its display language choose the language of (DD-106):

- **The drawing's generated text**: the accessible name and description, the steps'
  descriptions, and the legend and accessible text of a difference; the locale is also
  written as the SVG's `lang`.
- **Parse errors with their hints**, wherever a source is parsed: `parse(source, { locale:
  "ja" })` and `locate()`, `render()`, `renderScrollable()`, `renderDiff()`,
  `diffDiagrams(old, new, { locale })`, `unitedDiagram()`, `renderMarkdown()`,
  `syncMarkdownImages()`, `renderSwimlaneHtml()`, and the two plugins with their `locale`,
  which also gives the heading of an error shown in a page.
- **The check**: its findings, the titles of their fixes, and its summaries:
  `checkDiagram(source, { locale: "ja" })`, `checkFixes(source, finding, { locale: "ja" })`.
- **Markdown**: the problems of blocks that Markdown reads otherwise or that have no
  closing fence, `findSwimlaneBlocks(markdown, { locale })`.
- **Differences**: the generated words of the summary (`diffText()`).

```
flow.swim:2:1: 警告：レーン B（「空」）にステップがありません
flow.swim: 警告 1 件、備考 0 件
```

Names and code from the diagram stay as written, but for a character that shows nothing, which is written as its code (`<U+200B>`). With `--json`, `message` and the fixes'
`title` follow the locale too, being text for a person; `severity`, `kind`, and the keys
do not, so a program reads the same report in either language. English is the default
and its words do not change. The help, usage errors, the lines about files (`wrote`,
`unchanged`, `out of date`), and layout errors (a diagram over its `limits`) stay English;
the `details` of a layout error name the limit, for a text of your own. The VS Code extension shows its problems, quick
fixes, preview errors, and its own commands, settings, and notices in Japanese
when VS Code's display language is (DD-111).

## VS Code

The extension in [`vscode/`](../vscode/README.md) colors `.swim` files
and ```` ```swimlane ```` blocks, previews `.swim` files beside the editor as you type,
shows parse errors and likely mistakes as problems with quick fixes, completes lanes
and steps, renames a step or a lane everywhere, and saves a diagram as SVG or PNG; all of
it, its commands and settings too, in Japanese when VS Code's display language is
([Languages](#languages)). In
VS Code's own Markdown preview the blocks are drawn as diagrams, each of which zooms by
itself (buttons above it, Ctrl+wheel over it) while the preview keeps following the
editor. Build it with
`npm run vscode` and install the `.vsix`, or install the `.vsix` attached to a
[release](https://github.com/uminekokenimu/suiren/releases).

The blocks of the Markdown preview are drawn in VS Code's extension host, which all extensions
share, each within the limits that the playground has for a link (40 lanes, 300 steps, 300
arrows, 400,000 steps of routing work): a larger block shows an error and its source (DD-163).
The preview of a `.swim` file has no such limits. It is drawn on a thread of its own; a drawing
is stopped when its preview is closed, and after 60 seconds, which the preview then says. A
link in a diagram opens web pages, mail addresses, and files inside the folders that are open in
VS Code; for a file anywhere else a message names the path that was not opened (DD-164).

**Suiren: Show Changes Since the Last Commit** draws `suiren diff` between the version of
the open `.swim` file in git HEAD (read through VS Code's Git) and the text in the editor
(DD-100).
Go to Definition and Find All References work on steps and lanes, and the outline keeps
what can be read while a line is half typed (DD-112).

In a text with [ids of steps](#ids-of-steps), pointing at `@5` shows the step's name, lane, and
shape, typing `@` offers the ids with their names, Go to Definition leads from an id to the
name, and Find All References lists the ids with the names (DD-130).

## Command line

`-` stands for standard input as an input and for standard output as `--out` (DD-115):
`suiren flow.swim -o - | rsvg-convert > flow.png`. Standard output holds one drawing,
so `-o -` with several inputs, `-o -` (or `-` without `--out`) with `--check`, and
`markdown --dir -` are wrong usage (exit 2). The folder of `--dir` is relative to each
document, since the link in it is that path; an absolute one (`/img`, `C:\img`) is wrong
usage too (DD-107). Two inputs whose drawings would be written
to one file (`a/x.swim b/x.swim -o out`, both `out/x.svg`) are refused before anything
is written, naming both.

**One rule for every command (DD-123).** Every input is read and judged before
anything is written, and a run that fails writes nothing:

- An input must be a file that is there and holds UTF-8 text (a byte order mark and
  CRLF line ends are fine). A file that is not there, a folder, a file that cannot be
  read, and text in another encoding (Shift_JIS) are told by name (and, for an encoding,
  the line of the first byte that is not UTF-8) before any file is read further.
- An output must not be an input of the run, however it is spelled (`./x/../a.swim`,
  a symbolic link): `suiren a.swim -o a.swim` is refused. A folder where a file is
  wanted (`-o .` for one drawing of `diff`), a file where a folder is wanted (`-o
  doc.md` for several inputs, `--dir img` when `img` is a file), a name the file system
  refuses (too long, a file in the middle of the path), and a place without permission
  to write are refused too, each in one line, never with a stack trace.
- An output is written only inside the folder where it is named (DD-161): for
  `markdown`, the folder of the document (or the folder above it that `--dir ../img`
  climbs to); for a render, `diff`, and `ids --write`, the folder of the output as the
  command line names it (the folder of the source, or the one that `--out` names).
  Symbolic links are followed first: one at the file, one at a folder on the way, a
  link to a link, and a link whose target is not there yet. When the real place lies
  outside the real folder, the output is refused with both (`diagrams/flow.svg: a link
  on disk leads to /home/me/.profile, outside /work/repo; an output is written only
  inside the folder where it is named`), the run writes nothing, and it exits with 2,
  also under `--check`. So the files of a repository cannot lead the command to a file
  beside the repository. What stands at an output's place must be a regular file: a
  device, a pipe, or a socket is refused before it is read, under `--check` too. The
  judging and the writing are two steps: a link that another program puts in place
  between them is followed.
- A diagram with an error stops the run: `suiren a.swim bad.swim` writes neither SVG;
  `suiren markdown a.md b.md` with a broken block in `b.md` writes no image and no
  document; `suiren ids --write` writes no file. `--check` still compares every output and names those out of date.
- What is written goes into place whole: each file is written beside its place under a
  temporary name (`.suiren-<process>-<n>.tmp`; a name that is taken is passed over, and
  the file that has it is left alone), and only when all are written are they
  renamed into place, images before the documents that link to them. A failure while
  they are written (a full disk, a name too long) leaves every file as it was, and
  removes the temporary files and the folders made for them. A rename replaces a file
  whole, so an interruption never leaves half a file; what files alone cannot give is
  one step for several files: if the system fails between two renames, or the process
  is killed then, the files renamed so far are new (each told by its `wrote` line) and
  the others old, and a kill while the temporary files are written can leave them
  behind. A file keeps its permissions. A symbolic link to an output that stays
  inside the output's folder is written through: the file it leads to gets the
  content, and a link to nothing is replaced by the file. A file with several hard
  links becomes a new file, and its other links keep the old content.
- `--out` and `--dir` are given once (a second one is wrong usage, not a silent
  replacement), and `--check` does not go with `--watch`.

The exit status is the same for every command:

| Status | Meaning |
|--------|---------|
| `0` | Success (`diff` with or without changes) |
| `1` | A problem found in what was read: an error in a diagram, a warning of `check` (with `--strict`, also a note), an output out of date under `--check`, two blocks that would write one image |
| `2` | The command could not do what it was asked: wrong usage, an input that is not there, is a folder, cannot be read, or is not UTF-8 text, and an output that cannot be written (nothing is drawn, checked, or written) |

Text in another encoding is `2`, not `1` and not a status of its own: the command never
read a diagram, so it found nothing in one; like a file that is not there, it is fixed
by what the command is given, and a script that tells "the diagram has a problem" from
"the command did not run" needs only the two (DD-123). The messages about the files of
a run, those it reads and those it would write, follow `--locale`; the lines `wrote`,
`unchanged`, and `out of date`, and the usage errors, stay English.

`suiren --help` lists the commands and every option; `suiren <command> --help` prints
one command's usage, the options it takes, and an example. Each command takes only the
options that apply to it: any other is wrong usage, as an unknown option or a missing
file is, and the command says in a line or two what is wrong and which help to read,
on standard error, with exit status 2 (DD-102). `--locale ja` writes the findings,
errors, summaries, and results in Japanese; the help and usage errors stay English
([Languages](#languages)).

```
suiren <file.swim>... [options]          render each file to SVG
suiren - [options]                       render standard input to standard output
suiren markdown <file.md>... [options]   render the swimlane blocks of Markdown files
suiren check <file.swim|file.md>...      look for likely mistakes
suiren diff <old.swim> <new.swim>        draw what changed between two versions
suiren ids <file.swim|file.md>...        give the steps ids, in the text only, and take them away
suiren guide                             print the guide for writing diagrams (docs/llms.txt)
```

| Flag | Meaning |
|------|---------|
| `--out`, `-o` | The output file (one input) or folder (several); `-` is standard output, for one drawing (DD-115) |
| `--dir` | Markdown: the image folder next to the Markdown file (default `diagrams`), relative to each document; an absolute one is refused |
| `--check` | Write nothing; exit 1 if an output is missing or out of date; `ids`: if a file is not in the form asked for |
| `--strict` | `check`: exit 1 on notes too, not only on warnings |
| `--json` | `check`: print the findings and their fixes as JSON; `diff`: the changes, instead of the drawing |
| `--lane-swap` | `check`: also note the swap of two neighbouring lanes that leaves the fewest crossings; see [The order of the lanes](#the-order-of-the-lanes) |
| `--add`, `--short`, `--long`, `--remove` | `ids`: the form of the text; one of them, `--add` without any |
| `--write` | `ids`: write the text back to its file instead of printing it |
| `--watch`, `-w` | Run again whenever an input file changes |
| `--theme` | `light`, `dark`, or `auto` (the default) |
| `--mode` | `document`, `screen`, or `overview` |
| `--horizontal` | Lanes as rows |
| `--numbered` | Number the steps |
| `--font-size`, `--font-family`, `--text-width-scale` | As the options `fontSize`, `fontFamily`, `textWidthScale` |
| `--wrap-width`, `--max-width` | As `wrapWidth`, `maxWidth` |
| `--staircase`, `--even-rows`, `--uniform` | As the options of the same names |
| `--lane-order` | `auto` reorders lanes to shorten handoffs |
| `--packed-groups` | `side` puts packed groups side by side |
| `--interactive` | Hover highlighting and path tracing in the SVG |
| `--locale` | `ja`: Japanese for what a person reads; see [Languages](#languages) |
| `--help`, `-h`; `--version`, `-v` | The help text; the version |

## The package in code

The package is ES modules only, with four entries: `suiren`, `suiren/interactive`,
`suiren/markdown-it`, and `suiren/remark` (and `suiren/package.json`). CommonJS code
(a `.cjs` config file, a VS Code extension, an older build script) can load each with
`require` on Node.js 22.12 or later, which loads an ES module that way; the plugins'
default export is `default` there, beside their names (DD-105):

```js
const { render } = require("suiren");
const { markdownItSuiren } = require("suiren/markdown-it");
```

Node.js 22.0 to 22.11 refuses such a `require` with the error ERR_REQUIRE_ESM (unless started
with `--experimental-require-module`); there, load the package with a dynamic `import`,
which every version takes: `const { render } = await import("suiren")`. TypeScript finds
the types under `nodenext` and `bundler` module resolution, for `import` and for
`require`; under `node16`, which stands for a Node.js without that ability, a CommonJS
file has to use a dynamic `import`. Bundlers may drop the modules that a page does not
use (`"sideEffects": false`: importing a module of suiren does nothing but define
things).

### The steps, one by one

For tools, the steps of `render()` are exported separately: `parse(source)` gives lanes,
steps, and arrows; `layout(parseResult, options)` places them and routes the arrows;
`renderLayout(layoutResult, options)` draws the SVG. `locate(source)` tells where each
lane and step is written (line and column, and where the name itself stands), for
editors that point from the drawing back to the text.
