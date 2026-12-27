# DD-157: Checks in Pull Requests as a Sample Workflow

**Status**: Current (2026-12-27)

**Context**: A workflow of a few lines runs `suiren check` and `suiren markdown --check` on
every pull request with the right to read alone, and fails when a reviewer should look. The
site that hosts the repository compares the two versions of a changed image by itself, so
pictures that are committed (DD-032) can be compared without the tool. An action of the
tool's own would add one line of setup in the place of a few, findings shown at their
lines, and a drawing of the difference (`suiren diff`). It would cost a built copy and a
tag of its own with every release, the right to write for anything shown in the
conversation of a pull request, and the care for a thing that runs in other repositories.

**Decision**: **A sample workflow to copy, and no action.** The sample only reads: it writes
nothing to the repository, posts no comment and uploads nothing. It installs a released
version by the address of its file, once, so that a team raises the version in one place.

**Alternatives considered**:
- An action → its cost above comes with every release, for what a few lines mostly give
- The checks inside `update-diagrams.yml` → that one has to write; a check does not

**Looked at again**: when users ask for an action.

**Implementation**: `examples/markdown/check-diagrams.yml`; its commands and rights are held
by `test/exampleworkflow.test.js`, its version by `test/release.test.js`.
