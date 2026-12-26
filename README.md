# suiren

Swimlane diagrams from text. You write who does what, in which order; suiren draws it
as an SVG.

日本語: [README.ja.md](README.ja.md)

**Try it in the browser**, nothing to install: <https://uminekokenimu.github.io/suiren/>
(the playground; it sends nothing anywhere).

```swimlane readme-order
# An order, from the customer to the warehouse and back
C = Customer
S = Sales
W = Warehouse

C: (Order) --> S: Receive order --> S: <In stock?>
S: <In stock?> --yes--> W: Ship --> C: ((Received))
S: <In stock?> --no--> C: Backorder notice --> C: ((Received))
```

<!-- suiren:begin readme-order -->
![An order, from the customer to the warehouse and back](docs/diagrams/readme-order.svg)
<!-- suiren:end -->

## Why

- **The text is the source.** One line per connection, so a change is a readable diff,
  and a diagram lives beside the code or the procedure it describes.
- **Lanes, not just boxes.** Who does a step is as visible as the step: a handoff is
  an arrow that crosses the line between two lanes, loops back are dashed, arrows into
  one step merge.
- **No color needed.** Shapes and line weights carry the meaning, so a diagram reads the
  same in print, in grayscale, and in a dark theme (a picture made by the command follows the
  reader's; `render()` draws light unless asked).
- **Japanese works.** Names in any script; Japanese wraps between words and phrases, and
  syntax typed with the input method left on (`ーー＞`) is read as typed. With
  `--locale ja` the findings, errors, and results are in Japanese, and so is the VS Code
  extension when VS Code is.
- **Nothing to install around it.** No runtime dependencies, no font engine, no browser:
  Node.js 22 or later, or any page that loads an ES module.
- **It scales.** Thirty steps or a machine of a thousand parts; `suiren check` finds the
  name that was written two ways.

Mermaid draws swimlanes too: [the same flow in both, and what each has](docs/COMPARISON.md).

## Quick start

**One diagram, from the command line** (no installation):

```sh
# writes flow.svg next to it
npx https://github.com/uminekokenimu/suiren/releases/download/v0.3.0/suiren-0.3.0.tgz flow.swim
```

This runs a [release](https://github.com/uminekokenimu/suiren/releases), already built.
`npx github:uminekokenimu/suiren#v0.3.0 flow.swim` runs the same version from its source,
a larger download that is built on your machine first; without `#v0.3.0` it is the latest
`main`.

**The command `suiren`**, installed once from the same file:

```sh
npm install --global https://github.com/uminekokenimu/suiren/releases/download/v0.3.0/suiren-0.3.0.tgz
suiren flow.swim --watch    # again whenever the file changes
suiren check flow.swim      # likely mistakes that still draw
suiren diff old.swim flow.swim > changes.svg  # what changed, as one picture
```

**In a Markdown file**: write the diagram as a ```` ```swimlane ```` code block and run
`suiren markdown README.md`. The command writes the SVG and keeps an image link after the
block, which is what GitHub shows
([guide](docs/GUIDE.md#writing-diagrams-inside-markdown)).

**In code**:

```js
import { render } from "suiren";

const svg = render(source, { theme: "auto" });   // an SVG string; throws SwimlaneProcessingError with line and column
```

**In VS Code**: the extension in [`vscode/`](vscode/README.md) previews `.swim` files as
you type, completes lanes and steps, renames, goes to definitions and references, shows
problems with quick fixes, draws the changes since the last commit, and draws the blocks
in the Markdown preview.

## The language at a glance

| To draw | Write |
|---------|-------|
| A lane | `S = Sales` |
| A step, and an arrow to the next | `C: Order --> S: Receive order` |
| A label on the arrow | `S: <In stock?> --yes--> W: Ship` |
| A decision, a start, an end | `S: <In stock?>`, `C: (Order)`, `C: ((Received))` |
| The same step again (branches merge, loops close) | repeat its lane and name |
| A step in the lane of the one before | `S: Receive order --> <In stock?>` |
| Parallel work | `S: [= Split =] --> W: Pick` … `--> S: [= Join =]` |
| A subprocess, a data store, a document | `S: [[ Credit check ]]`, `S: [(CRM)]`, `S: [/Invoice/]` |
| Other kinds of lines | `..>` dotted, `==>` thick, `---` no head, `<-->` both ways |
| A note under a step's name | `note S: Receive order = Within 3 days` |
| Emphasis, numbered steps | `mark S: Receive order`, `swimlane numbered` |
| A title drawn at the top | `title Order processing` |
| A comment | `# to the end of the line` |

The whole syntax, with phases (bands across all lanes for the stages of a flow), groups
of lanes (the departments of one company under its name), steps across lanes, ids of
steps, lists, statements over several lines, links between diagrams, timers, messages,
legends, and horizontal lanes, is in
[docs/DSL.md](docs/DSL.md). Patterns that come up again and again (an approval with
rework, parallel work, an escalation after a deadline, a record of what was done, a
flow in stages, lanes that belong together, what to bring, a procedure cited by
number, the steps that changed, a picture that says what it shows) are in the [cookbook](docs/COOKBOOK.md).

## Gallery

<table>
<tr>
<td width="50%"><a href="examples/README.md#business-processes"><img src="examples/business/onboarding.svg" alt="Onboarding of a new employee: parallel preparation by three departments"></a><br>Business processes: onboarding, with parallel work</td>
<td width="50%"><a href="examples/README.md#horizontal-lanes"><img src="examples/horizontal/release.svg" alt="A software release with parallel checks, lanes as rows"></a><br>Horizontal lanes: a software release</td>
</tr>
<tr>
<td><a href="examples/README.md#beyond-business-processes"><img src="examples/technical/oauth-pkce.svg" alt="The OAuth authorization code flow with PKCE between browser, app, and servers"></a><br>Beyond business processes: a protocol</td>
<td><a href="examples/README.md#manufacturing"><img src="examples/manufacturing/assembly.svg" alt="An assembly process from parts to shipping"></a><br>Manufacturing: kits of parts, up to a machine of 1000</td>
</tr>
</table>

Every sample, with its source, is in the [gallery](examples/README.md).

## Where to go next

| You want to | Read |
|-------------|------|
| Set sizes, colors, themes, modes; use the API, the command line, Markdown, plugins | [docs/GUIDE.md](docs/GUIDE.md) |
| Write a diagram: every construct of the language | [docs/DSL.md](docs/DSL.md) |
| Start from a pattern | [docs/COOKBOOK.md](docs/COOKBOOK.md) |
| Have a language model write diagrams: one page to paste into a prompt (also in the package, `docs/llms.txt`, and printed by `suiren guide`) | [docs/llms.txt](docs/llms.txt) |
| Work in VS Code | [vscode/README.md](vscode/README.md) |
| See what changed | [CHANGELOG.md](CHANGELOG.md) |
| Change suiren itself | [CONTRIBUTING.md](CONTRIBUTING.md), then [docs/README.md](docs/README.md) |

## Development

```
npm install
npm test                # builds, then runs the fast tests (about 30 s on four cores)
npm run examples        # regenerates the sample SVGs and the diagrams in the documents
```

The other commands (the heavy test tier, the visual check in Chromium, PNG and PDF
export, packaging the VS Code extension) are in [CONTRIBUTING.md](CONTRIBUTING.md) and in the scripts of
`package.json`.
Open `examples/browser-example.html` through a local web server (`npx serve .`) for a
live editor in the browser; it is the page of the
[playground](https://uminekokenimu.github.io/suiren/) (DD-122).

## License

MIT
