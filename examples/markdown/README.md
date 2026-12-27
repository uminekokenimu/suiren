# Swimlane diagrams in Markdown

This page is maintained by the `suiren` command line (DD-032). Each diagram is written
as a ` ```swimlane ` code block; `suiren markdown README.md` renders it to an SVG file
in `diagrams/` and keeps an image link right after the block. Edit a block, run the
command again, and the image follows.

GitHub cannot run custom renderers, so the SVG files are committed next to the page.
They use the auto theme and follow the reader's light or dark preference.

## Visible source

The source stays readable as text, right above the picture.

```swimlane order-flow
# Order handling
C = 顧客
S = 営業
W = 倉庫
C: (注文) --> S: 受注登録 --> S: <在庫あり?>
S: <在庫あり?> --あり--> W: 出荷 --> C: ((受領))
S: <在庫あり?> --なし--> C: 入荷待ちの連絡
```

<!-- suiren:begin order-flow -->
![Order handling](diagrams/order-flow.svg)
<!-- suiren:end -->

## Folded source

Wrap the block in `<details>` to show only the picture until the reader asks for the
source, and move the generated image region above it: an existing region is updated
wherever it is. Keep a blank line after `<summary>` and before `</details>`.

<!-- suiren:begin support -->
![Support request](diagrams/support.svg)
<!-- suiren:end -->

<details>
<summary>Source</summary>

```swimlane support
# Support request
U = User
H = Help desk
E = Engineering
U: (Report problem) --> H: Triage --> H: <Known issue?>
H: <Known issue?> --yes--> U: ((Workaround sent))
H: <Known issue?> --no--> E: Investigate --> E: Fix --> U: ((Fixed))
```

</details>

## Keeping diagrams up to date

Run it locally:

```sh
git ls-files -z -- '*.md' | xargs -0 -r npx https://github.com/uminekokenimu/suiren/releases/download/v0.3.2/suiren-0.3.2.tgz markdown
```

or let CI check that nobody forgot (`--check` writes nothing and fails when a diagram is
out of date), or update the files on every push with the workflow in
[`update-diagrams.yml`](update-diagrams.yml).
