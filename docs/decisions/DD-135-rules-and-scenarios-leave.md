# DD-135: The Policy Checks and the Scenarios Leave

**Status**: Current; both are done. It takes back DD-089 and DD-103 (the policy checks), DD-088
(the scenarios), and of DD-100 the command that shows the scenarios in VS Code.

**Question**: suiren turns a text into a drawing and checks that text. Two parts do something
else with it: the policy checks held rules, kept in a file beside the diagram, against every way
through the process (`suiren policy`), and the scenarios listed those ways (`suiren scenarios`).
Do they belong in the tool before 1.0?

**Decision**:
1. **Both leave in 0.3.0.** Whether a process keeps its rules, and which courses of events it
   has, are questions about the process, not about the text or its drawing. That is a different
   job, with no known user, and it had a command, a file format, exported functions, messages in
   two languages, and documents of its own to keep. The tool is simpler without them, to learn
   and to change.
2. **First the policy checks**: the command `suiren policy`, the module `src/policy.ts`, the
   exports `checkPolicy`, `policyText`, `readPolicy`, and `PolicyError` with their types, and the
   two sample rule files. What only they used goes too (the option `rules` and the check of a
   list of numbers).
3. **Then the scenarios**, in a change of their own: the command `suiren scenarios` with
   `--cover`, the module `src/scenarios.ts`, the exports `listScenarios` and `scenarioText` with
   their types, and **Suiren: Show Scenarios** in the VS Code extension. The options only they
   had go too (`maxScenarios`, `maxWork`, `cover`).
4. **The notation and every drawing stay as they are.** So do the check of a text, the
   difference between versions, the ids, Markdown, and the VS Code extension's reading of a
   diagram. The diagrams of the two samples stay too, without their rules.
5. **0.3.0 is the version for it**: before 1.0 the second number is where something released may
   be removed, with a note in the changelog.

**Alternatives considered**:
- Keep them, marked as experimental → the same code, tests, and documents to keep, and a reader
  of the help still has to find out that they are not needed for a drawing
- Remove the commands and keep the exported functions → each name still binds the tool, for the
  same job
