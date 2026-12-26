# Documentation

Read only what the task needs. Every file is meant to stay short; when one grows past a
few hundred lines, split it.

| File | Read it when | Size |
|------|--------------|------|
| [TODO.md](TODO.md) | Picking or planning work: open tasks only | short |
| [SPEC.md](SPEC.md) | Scope, policies, and risks of the project | short |
| [GUIDE.md](GUIDE.md) | Using suiren: options, themes, modes, checking, differences, Markdown, plugins, languages, VS Code, the command line | medium |
| [COOKBOOK.md](COOKBOOK.md) | Starting a diagram from a pattern (approval, parallel work, escalation, …, a plan an agent draws for approval) | medium |
| [COMPARISON.md](COMPARISON.md) | Choosing between suiren and Mermaid's swimlanes: one flow in both, what each has, how to repeat it | short |
| [DSL.md](DSL.md) | Writing or parsing diagrams: the full syntax | medium |
| [llms.txt](llms.txt) | A language model writes diagrams: grammar, rules, common mistakes, examples, and the loop of `suiren check --json` on one page (shipped in the package) | short |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Changing code: modules, data flow, algorithms | medium |
| [DECISIONS.md](DECISIONS.md) | Index of design decisions; open single files in [decisions/](decisions/) | short |
| [../CONTRIBUTING.md](../CONTRIBUTING.md) | How changes are made, drawn as a swimlane diagram; how a release is made | short |
| [../README.ja.md](../README.ja.md) | Readers of Japanese: the README in Japanese; follows `../README.md` | short |
| [ja/GETTING-STARTED.md](ja/GETTING-STARTED.md) | Readers of Japanese: a first diagram, the basics of the notation, a table of its forms | short |
| [../examples/README.md](../examples/README.md) | Seeing every sample diagram on GitHub | gallery |
| [../CHANGELOG.md](../CHANGELOG.md) | User-facing changes | medium |

Rules for keeping documents current:

- A change that alters behavior updates the affected document in the same pull request: syntax in
  `DSL.md`, structure in `ARCHITECTURE.md`, a new decision file plus its index row.
- Finished tasks are deleted from `TODO.md`; `TODO.md` holds open work only.
- Code is the source of truth for exact numbers and types; documents describe rules and
  point to the code instead of copying it. Where a document does repeat the code (the
  option tables and flags in `GUIDE.md`, the pictures of the README and the cookbook),
  `test/docs.test.js` compares the two (DD-072): after such a change, update the table
  or run `npm run examples`.
- A change of `../README.md` is made in `../README.ja.md` too; `test/readme-ja.test.js`
  compares their headings, commands, and links, and draws every example of
  `ja/GETTING-STARTED.md`.
