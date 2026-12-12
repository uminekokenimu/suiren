# DD-024: Links Between Diagrams

**Decision**: A line `link ALIAS: Name = target` makes a node point to another diagram or page. The target is the last whitespace-free token of the line (so node names may contain `=`). Relative paths, fragments, `http(s):`, and `mailto:` are accepted; any other scheme (such as `javascript:`) is a parse error. A node has at most one target. The renderer wraps a linked node in `<a class="suiren-link" href="...">` with a `<title>` tooltip and draws its label in the `link` color, underlined.

**Alternatives considered**:
- One large diagram per business area → The cross-department samples (DD-023) showed that 30 nodes across 9 lanes are hard to read; real process maps split work into an overview and detail diagrams that point to each other
- Link syntax inside flow lines (for example `A: [[Repair]](repair.svg)`) → Mixes two concerns in one line and makes long flow lines longer; a separate line keeps diffs clean (DSL principle 3)
- A `click` keyword like Mermaid's → `link` says what it does; the keyword cannot clash with node lines because those need `ALIAS:`, and a lane named `link` still works

**Rationale**: Subprocess nodes already stand for "another diagram" (DD-020); links make that navigable. Links work when the SVG is opened directly, inlined in HTML, or embedded with `<object>`. They do not work where the SVG is shown as an image, including GitHub Markdown (`<img>`), so Markdown pages should also list the related diagrams as text links.
