# DD-115: Standard Output as `--out -`, and Drawings That Would Land in One File

**Status**: Current. Found by a review.

**Question**: `suiren flow.swim -o -` wrote a file named `-`, although `-` already
stands for standard input; the only way to get the SVG of a file on standard output was
`cat flow.swim | suiren -`. And `suiren a/x.swim b/x.swim -o out` wrote `out/x.svg`
twice, the second drawing silently replacing the first.

**Decision**:

- **`-` is standard output wherever one output exists**: `--out -` of a render of one
  input (a file or `-`), and of `diff` (the SVG, or with `--json` the changes, as
  without `--out`). `suiren flow.swim -o - | rsvg-convert` works as other tools do.
- **Where several outputs would be, `-` is wrong usage** (exit 2, a line of reason and
  a line naming the help, DD-102): `--out -` with several inputs (several SVG documents
  on one stream are no SVG; a folder is the way), and `markdown --dir -` (one SVG per
  block, and the document changes too). The other commands (`check`, `scenarios`,
  `policy`, `guide`) take no `--out`: they already write to standard output.
- **`--check` needs a file**: with the drawing going to standard output (`-o -`, or `-`
  as the input without `--out`) there is nothing to compare, and `--check` is wrong
  usage. `- --check` printed the drawing and passed; it now says so.
- **Two inputs whose drawings would be written to one file** are refused before
  anything is written, naming both: `a/x.swim and b/x.swim would both be written to
  out/x.svg; render them into different folders, or one at a time` (exit 2). This holds
  for a folder given with `--out`, for drawings next to their inputs (`x.swim` and
  `x.txt` in one folder), and for standard input in a folder (`stdin.svg`). The same
  file given twice is no clash.

**Rejected**: naming clashing outputs apart (`x.svg`, `x-2.svg`): the names would depend
on the order of the arguments, and links to them would break silently. Writing several
drawings to standard output one after another: no reader takes that as SVG.

**Note, 2026-12-27**: the commands `scenarios` and `policy` were removed ([DD-135](DD-135-rules-and-scenarios-leave.md)).
