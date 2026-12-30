# Design Decisions

One file per decision in [`decisions/`](decisions/). Read the index, then only the
decisions you need. New decisions: add `decisions/DD-NNN-short-title.md` (sections
**Decision**, **Alternatives considered**, **Rationale**) and a row here; when a later
decision replaces an earlier one, update the earlier row's status.

| ID | Decision | Status |
|----|----------|--------|
| [DD-000](decisions/DD-000-typescript-over-javascript.md) | TypeScript Over JavaScript | Current |
| [DD-001](decisions/DD-001-zero-dependencies.md) | Zero Dependencies | Current |
| [DD-002](decisions/DD-002-fixed-width-font-only.md) | Fixed-Width Font Only | Superseded by [DD-029](decisions/DD-029-per-character-text-widths.md) |
| [DD-002a](decisions/DD-002a-unicode-east-asian-width-detection.md) | Unicode East Asian Width Detection | Current |
| [DD-003](decisions/DD-003-no-jump-goto-syntax.md) | No Jump/GOTO Syntax | Current |
| [DD-004](decisions/DD-004-no-config-file-import.md) | No Config File Import | Current |
| [DD-005](decisions/DD-005-alias-based-lane-references.md) | Alias-Based Lane References | Current |
| [DD-006](decisions/DD-006-for-decision-nodes.md) | `<...>` for Decision Nodes | Current |
| [DD-007](decisions/DD-007-stage-based-layout-over-graph-layout-libraries.md) | Stage-Based Layout Over Graph Layout Libraries | Current |
| [DD-008](decisions/DD-008-3-segment-arrow-routing.md) | 3-Segment Arrow Routing | Superseded by DD-010 |
| [DD-009](decisions/DD-009-lane-aware-rank-assignment.md) | Lane-Aware Rank Assignment | Current |
| [DD-010](decisions/DD-010-grid-based-orthogonal-edge-routing.md) | Grid-Based Orthogonal Edge Routing | Current; extended by DD-015, DD-018, DD-019, DD-033, DD-036; straight lines are routed first (DD-074) |
| [DD-011](decisions/DD-011-dsl-refinements-for-phase-1.md) | DSL Refinements for Phase 1 | Current; item 7 superseded by DD-020 |
| [DD-012](decisions/DD-012-render-options-for-font-size-and-spacing.md) | Render Options for Font Size and Spacing | Current |
| [DD-013](decisions/DD-013-accessible-embeddable-svg-output.md) | Accessible, Embeddable SVG Output | Current; interactive diagrams are figures (DD-045) |
| [DD-014](decisions/DD-014-loops-are-allowed-rework-and-retry-flows.md) | Loops Are Allowed (Rework and Retry Flows) | Current |
| [DD-015](decisions/DD-015-readability-rules-for-routing-and-labels.md) | Readability Rules for Routing and Labels | Current |
| [DD-016](decisions/DD-016-color-options-and-contrast.md) | Color Options and Contrast | Current |
| [DD-017](decisions/DD-017-same-row-handoffs-and-roomier-defaults.md) | Same-Row Handoffs and Roomier Defaults | Current; refined by DD-023 |
| [DD-018](decisions/DD-018-crossing-gaps-dashed-loops-and-protected-label-runs.md) | Crossing Gaps, Dashed Loops, and Protected Label Runs | Current |
| [DD-019](decisions/DD-019-merged-entries-and-visual-refinements.md) | Merged Entries and Visual Refinements | Current |
| [DD-020](decisions/DD-020-node-shapes-for-start-end-parallel-work-subprocesses-data-an.md) | Node Shapes for Start, End, Parallel Work, Subprocesses, Data, and Documents | Current; refined by DD-023, DD-030, DD-036 |
| [DD-021](decisions/DD-021-look-like-github-markdown-light-dark-and-auto-themes.md) | Look Like GitHub Markdown; Light, Dark, and Auto Themes | Current for fonts and themes; colors superseded by DD-026 |
| [DD-022](decisions/DD-022-opt-in-lane-order-suggestion.md) | Opt-In Lane Order Suggestion | Current |
| [DD-023](decisions/DD-023-refinements-found-with-large-cross-department-samples.md) | Refinements Found with Large Cross-Department Samples | Current |
| [DD-024](decisions/DD-024-links-between-diagrams.md) | Links Between Diagrams | Current |
| [DD-025](decisions/DD-025-browser-based-png-export-and-visual-check-tooling-only.md) | Browser-Based PNG Export and Visual Check (Tooling Only) | Current |
| [DD-026](decisions/DD-026-ink-style-meaning-without-color.md) | Ink Style — Meaning Without Color | Current |
| [DD-027](decisions/DD-027-interaction-css-hover-highlighting-and-a-separate-browser-mo.md) | Interaction — CSS Hover Highlighting and a Separate Browser Module | Current |
| [DD-028](decisions/DD-028-decision-branches-leave-from-the-lower-slanted-side-when-the.md) | Decision Branches Leave From the Lower Slanted Side When the Tips Are Taken | Current |
| [DD-029](decisions/DD-029-per-character-text-widths.md) | Per-Character Text Widths | Current; wide fonts have their own widths (DD-046) |
| [DD-030](decisions/DD-030-fork-join-bars-reach-every-branch.md) | Fork/Join Bars Reach Every Branch | Current; join merging refined by DD-033 |
| [DD-031](decisions/DD-031-path-tracing-on-focus.md) | Path Tracing on Focus | Current |
| [DD-032](decisions/DD-032-markdown-integration-code-blocks-image-sync-and-a-cli.md) | Markdown Integration — Code Blocks, Image Sync, and a CLI | Current |
| [DD-033](decisions/DD-033-scale-packed-siblings-bundles-and-a-faster-router.md) | Scale — Packed Siblings, Bundles, and a Faster Router | Current |
| [DD-034](decisions/DD-034-wrapping-long-labels.md) | Wrapping Long Labels | Current; Japanese breaks by DD-064 |
| [DD-035](decisions/DD-035-uniform-mode-width-fitting-and-horizontal-scrolling.md) | Uniform Mode, Width Fitting, and Horizontal Scrolling | Current |
| [DD-036](decisions/DD-036-arrows-may-cross-other-steps-fork-join-bars.md) | Arrows May Cross Other Steps' Fork/Join Bars | Current |
| [DD-037](decisions/DD-037-sticky-lane-names-while-scrolling.md) | Sticky Lane Names While Scrolling | Current |
| [DD-038](decisions/DD-038-packed-groups-side-by-side.md) | Packed Groups Side by Side | Current |
| [DD-039](decisions/DD-039-tree-routing-for-bundles-and-merges.md) | Tree Routing for Bundles and Merges | Current; an arrow that climbs to join looks further (DD-074) |
| [DD-040](decisions/DD-040-kits-and-balanced-packing.md) | Kits and Balanced Packing | Current |
| [DD-041](decisions/DD-041-fast-and-heavy-test-tiers.md) | Fast and Heavy Test Tiers | Current |
| [DD-042](decisions/DD-042-line-side-kits-and-routing-at-scale.md) | Line-Side Kits and Routing at Scale | Current |
| [DD-043](decisions/DD-043-horizontal-lanes.md) | Horizontal Lanes | Current |
| [DD-044](decisions/DD-044-aligned-comb-tracks-and-reserved-stub-ends.md) | Aligned Comb Tracks and Reserved Stub Ends | Current |
| [DD-045](decisions/DD-045-steps-for-screen-readers-and-keyboard-navigation.md) | Steps for Screen Readers and Keyboard Navigation | Current |
| [DD-046](decisions/DD-046-wide-font-metrics.md) | Wide Font Metrics | Current |
| [DD-047](decisions/DD-047-dsl-shorthands-for-large-diagrams.md) | DSL Shorthands and a Check for Large Diagrams | Current (lists, same-lane shorthand, check) |
| [DD-048](decisions/DD-048-line-kinds-directions-junctions-and-crossings.md) | Line Kinds, Directions, Junctions, and Crossings | Current; a step with a record stays on its lane's line (DD-074) |
| [DD-049](decisions/DD-049-screen-layout.md) | Modes for Where a Diagram Is Read (Screen Layout) | Current |
| [DD-050](decisions/DD-050-markdown-it-and-remark-plugins.md) | markdown-it and remark Plugins | Current |
| [DD-051](decisions/DD-051-pdf-export.md) | PDF Export | Current |
| [DD-052](decisions/DD-052-vscode-markdown-preview.md) | VS Code Markdown Preview | Current (theme corrected in DD-053) |
| [DD-053](decisions/DD-053-vscode-swim-files.md) | VS Code: .swim Files (Highlighting, Preview, Problems, Outline) | Current |
| [DD-054](decisions/DD-054-ai-collaboration-and-control.md) | Suiren for Development with AI and for Controlling AI | Mostly built; the rest decided by DD-096 |
| [DD-055](decisions/DD-055-scroll-sync-of-the-previews.md) | Keeping the Previews in Step with the Editor | Current |
| [DD-056](decisions/DD-056-zoom-in-the-swim-preview.md) | Zoom in the .swim Preview | Current |
| [DD-057](decisions/DD-057-fuzz-campaign-of-the-core.md) | A Fuzz Campaign over the Core | Current; its remaining case closed by DD-061 |
| [DD-058](decisions/DD-058-review-and-improvement-plan.md) | Review of the Project and the Plan from Here | Current |
| [DD-059](decisions/DD-059-well-formed-svg-whatever-the-text-is.md) | Well-Formed SVG Whatever the Text Is | Current |
| [DD-060](decisions/DD-060-supported-node-versions-and-upkeep.md) | Supported Node.js Versions and Upkeep of the Tools | Current |
| [DD-061](decisions/DD-061-trunks-own-their-stretch.md) | Trunks Own Their Stretch; a Shared Port Before a Line Through Steps | Current |
| [DD-062](decisions/DD-062-branch-labels-at-their-decision.md) | Branch Labels Sit at Their Decision | Current |
| [DD-063](decisions/DD-063-room-for-labels-on-straight-arrows.md) | Room for the Labels of Straight Arrows; a Free Spot for the Rest | Current |
| [DD-064](decisions/DD-064-japanese-names-break-between-phrases-and-words.md) | Japanese Names Break Between Phrases and Words | Current |
| [DD-065](decisions/DD-065-syntax-typed-in-full-width.md) | Syntax Typed in Full Width Is Read; Other Notations Are Warned About | Current |
| [DD-066](decisions/DD-066-retries-for-a-label-stop-when-the-drawing-has-cost-much.md) | Retries for a Label Stop When the Drawing Has Cost Much | Current |
| [DD-067](decisions/DD-067-text-widths-by-script.md) | Text Widths by Script | Current |
| [DD-068](decisions/DD-068-the-check-knows-look-alikes-and-spellings.md) | The Check Knows Names That Look the Same and Names Spelled Two Ways | Current |
| [DD-069](decisions/DD-069-pipes-json-and-watching.md) | Pipes, JSON, and Watching on the Command Line | Current |
| [DD-070](decisions/DD-070-writing-help-in-the-editor.md) | Help While Writing in VS Code: Completion, Rename, Fixes, Saving, and a Render Thread | Current |
| [DD-071](decisions/DD-071-the-layout-and-the-router-in-parts.md) | The Layout and the Router in Parts | Current |
| [DD-072](decisions/DD-072-documents-for-newcomers.md) | Documents for Newcomers: a Short README, a Guide, a Cookbook | Current |
| [DD-073](decisions/DD-073-limits-and-a-diagram-that-follows-its-reader.md) | Limits for Text Nobody Has Checked, and a Diagram That Follows Its Reader | Current |
| [DD-074](decisions/DD-074-new-kinds-of-samples-and-the-rules-they-changed.md) | New Kinds of Samples, and the Rules They Changed | Current |
| [DD-075](decisions/DD-075-phases-bands-across-all-lanes.md) | Phases, Bands Across All Lanes | Current |
| [DD-076](decisions/DD-076-groups-of-lanes.md) | Groups of Lanes | Current |
| [DD-077](decisions/DD-077-releases-by-tag.md) | Releases by Tag | Current |
| [DD-078](decisions/DD-078-notes-on-steps.md) | Notes on Steps | Current |
| [DD-079](decisions/DD-079-step-numbers.md) | Step Numbers | Current |
| [DD-080](decisions/DD-080-emphasis-without-color.md) | Emphasis Without Color | Current |
| [DD-081](decisions/DD-081-visible-title.md) | A Visible Title | Current |
| [DD-082](decisions/DD-082-guide-for-language-models.md) | A Guide for Language Models | Current |
| [DD-083](decisions/DD-083-hints-for-other-notations.md) | Hints for the Mistakes of Other Notations | Current |
| [DD-084](decisions/DD-084-lines-read-as-something-else.md) | Lines of Other Notations Read as Something Else | Current |
| [DD-085](decisions/DD-085-decision-with-one-way-out-and-closed-loop.md) | A Decision With One Way Out, and a Loop With No Way Out | Current |
| [DD-086](decisions/DD-086-fixes-in-the-json-of-check.md) | The Fixes in the JSON of `suiren check` | Current |
| [DD-087](decisions/DD-087-command-that-prints-the-guide.md) | A Command That Prints the Guide | Current |
| [DD-088](decisions/DD-088-scenarios-of-a-diagram.md) | The Scenarios of a Diagram | Superseded by DD-135 (removed) |
| [DD-089](decisions/DD-089-policy-checks.md) | Policy Checks on a Diagram | Superseded by DD-135 (removed) |
| [DD-090](decisions/DD-090-difference-between-versions.md) | The Difference Between Two Versions, as a Picture | Current |
| [DD-091](decisions/DD-091-a-faster-routing-pass-that-draws-the-same.md) | A Faster Routing Pass That Draws the Same | Current |
| [DD-092](decisions/DD-092-decision-with-only-lines-without-a-head.md) | A Decision Whose Only Lines Out Have No Head | Current |
| [DD-093](decisions/DD-093-columns-of-the-document-in-the-markdown-plugins.md) | Columns of the Document in the Markdown Plugins | Current |
| [DD-094](decisions/DD-094-zoom-in-the-markdown-preview.md) | Zoom in the Markdown Preview | Current |
| [DD-095](decisions/DD-095-second-search-of-a-stretch-that-wrongs-another-arrow.md) | A Second Search of the Stretch That Wrongs Another Arrow | Current |
| [DD-096](decisions/DD-096-what-suiren-covers-and-what-it-leaves.md) | What Suiren Covers, and What It Leaves to Other Tools | Current |
| [DD-097](decisions/DD-097-steps-aside-taken-out.md) | What Was Left of Lines That Cross Twice: Steps Aside Taken Out, the Rest Explained | Current |
| [DD-098](decisions/DD-098-releases-from-the-web-page.md) | Releases from GitHub's Web Page | Current |
| [DD-099](decisions/DD-099-heavy-tier-runs-for-all-source-changes.md) | The Heavy Tier Runs for Every Source Change | Current |
| [DD-100](decisions/DD-100-scenarios-and-changes-in-vscode.md) | Scenarios and the Changes Since the Last Commit in VS Code | Current for the changes; the scenarios removed (DD-135) |
| [DD-101](decisions/DD-101-no-spelling-that-empties-a-phase.md) | No Spelling That Empties a Phase | Current |
| [DD-102](decisions/DD-102-help-and-options-of-each-command.md) | The Help and the Options of Each Command | Current |
| [DD-103](decisions/DD-103-policy-over-several-diagrams.md) | Policy Rules over Several Diagrams | Superseded by DD-135 (removed) |
| [DD-104](decisions/DD-104-lanes-matched-by-name-when-the-alias-changed.md) | Lanes Matched by Name When Only the Alias Changed | Current |
| [DD-105](decisions/DD-105-the-package-as-others-load-it.md) | The Package as Others Load It | Current |
| [DD-106](decisions/DD-106-messages-in-japanese.md) | Findings, Errors, and Problems of Rules in Japanese | Current |
| [DD-107](decisions/DD-107-blocks-where-a-markdown-reader-finds-them.md) | Swimlane Blocks Where a Markdown Reader Finds Them | Current |
| [DD-109](decisions/DD-109-repeated-answer.md) | One Answer on Two Arrows of a Decision | Current |
| [DD-110](decisions/DD-110-seeded-cases-split-between-the-tiers.md) | Seeded Cases Split Between the Tiers | Current |
| [DD-108](decisions/DD-108-one-rule-for-option-values.md) | One Rule for Option Values, and Bounds for Sizes | Current; item 11 (the exported text measures) superseded by DD-134 |
| [DD-111](decisions/DD-111-the-extensions-own-texts.md) | The VS Code Extension's Own Texts in Japanese | Current |
| [DD-114](decisions/DD-114-a-printed-scroll-box.md) | A Printed Scroll Box Shows the Whole Diagram | Current |
| [DD-115](decisions/DD-115-standard-output-and-name-clashes.md) | Standard Output as `--out -`, and Drawings That Would Land in One File | Current |
| [DD-116](decisions/DD-116-lists-written-with-commas.md) | Lists Written With Commas | Current |
| [DD-113](decisions/DD-113-what-the-fresh-seeds-of-2026-12-07-showed.md) | What the Fresh Seeds of 2026-12-07 Showed | Current |
| [DD-112](decisions/DD-112-outline-and-navigation-in-vscode.md) | The Outline While a Line Is Unfinished, and Navigation in VS Code | Current |
| [DD-117](decisions/DD-117-the-language-of-a-diagrams-text-and-its-fonts.md) | The Language of a Diagram's Text, and Its Fonts | Current |
| [DD-118](decisions/DD-118-bold-cjk-keeps-its-width.md) | Bold CJK Text Keeps Its Width | Current |
| [DD-119](decisions/DD-119-kinsoku-for-quotes-and-numbers-with-their-words.md) | Kinsoku for Quotes and Half-Width Kana; Numbers With Their Words | Current |
| [DD-120](decisions/DD-120-one-voice-in-japanese.md) | One Voice in the Japanese Texts | Current |
| [DD-121](decisions/DD-121-slant-ports-of-a-full-decision.md) | Slant Ports of a Decision With More Arrows Than Ports | Current |
| [DD-122](decisions/DD-122-a-playground-on-github-pages.md) | A Playground on GitHub Pages | Current |
| [DD-123](decisions/DD-123-every-input-judged-before-anything-is-written.md) | Every Input Read and Judged Before Anything Is Written | Current |
| [DD-124](decisions/DD-124-steps-across-lanes.md) | Steps Across Lanes | Current |
| [DD-126](decisions/DD-126-overview-never-larger-than-document.md) | The Overview Mode Is Never Larger Than the Document Mode | Current |
| [DD-127](decisions/DD-127-two-arrows-in-the-other-order.md) | Two Arrows That Cross Twice, Routed in the Other Order | Taken back by DD-136, never released |
| [DD-128](decisions/DD-128-an-arrow-at-the-end-of-a-line.md) | An Arrow at the End of a Line Goes on With the Next | Current |
| [DD-129](decisions/DD-129-lines-balanced-about-a-lane-boundary.md) | Lines Balanced About a Lane's Boundary | Rules current; carried out by DD-136 |
| [DD-130](decisions/DD-130-ids-of-steps.md) | Ids of Steps: Numbers, Where a Text Asks for Them | Current |
| [DD-131](decisions/DD-131-a-bound-on-routing-again.md) | A Bound on Routing Again | Taken back by DD-136, never released |
| [DD-132](decisions/DD-132-a-swap-of-two-lanes.md) | A Swap of Two Neighbouring Lanes, Suggested | Current |
| [DD-133](decisions/DD-133-separate-flows-one-below-the-other.md) | Separate Flows One Below the Other | Current |
| [DD-134](decisions/DD-134-what-the-entrance-offers.md) | What the Entrance Offers Before 1.0 | Current |
| [DD-135](decisions/DD-135-rules-and-scenarios-leave.md) | The Policy Checks and the Scenarios Leave | Current |
| [DD-136](decisions/DD-136-lines-slid-not-routed-again.md) | Even Lines by Sliding the Finished Lines | Current |
| [DD-137](decisions/DD-137-the-measures-of-a-drawing.md) | The Measures of a Drawing | Current; the full evaluation stands with the tests (DD-147) |
| [DD-138](decisions/DD-138-the-parts-and-who-may-use-whom.md) | The Parts, and Who May Use Whom | Current |
| [DD-139](decisions/DD-139-reading-in-two-steps.md) | Reading in Two Steps | Current |
| [DD-140](decisions/DD-140-the-placed-diagram.md) | The Placed Diagram | Current; the plans are held by the run (DD-150) |
| [DD-141](decisions/DD-141-the-request-to-the-routing.md) | The Request to the Routing | Current; a request always names its lines (DD-147) |
| [DD-142](decisions/DD-142-labelling-as-one-part.md) | Labelling as One Part | Current |
| [DD-143](decisions/DD-143-the-integrating-part.md) | The Integrating Part | Current; the full evaluation is handed in where an order needs it (DD-147) |
| [DD-144](decisions/DD-144-the-check-as-a-list-of-rules.md) | The Check as a List of Rules | Current; the words stand in a file of their own (DD-149) |
| [DD-145](decisions/DD-145-the-router-reads-the-request.md) | The Router Reads the Request | Current; the check and the found lines (points 4 and 5) stand with the tests (DD-147) |
| [DD-146](decisions/DD-146-a-text-that-hides-its-line.md) | A Text That Hides Its Line | Current |
| [DD-147](decisions/DD-147-measured-and-checked-beside-the-product.md) | Measured and Checked Beside the Product | Current; a content from outside is checked where it comes in (DD-152) |
| [DD-148](decisions/DD-148-the-sizes-and-the-plan-of-the-rows.md) | The Sizes and the Plan of the Rows | Current |
| [DD-149](decisions/DD-149-the-words-in-files-of-their-own.md) | The Words in Files of Their Own | Current |
| [DD-150](decisions/DD-150-the-plans-of-a-drawing-are-held-by-its-run.md) | The Plans of a Drawing Are Held by Its Run | Current |
| [DD-151](decisions/DD-151-a-shared-number-is-defined-once.md) | A Number That Two Parts Must Agree On Is Defined Once | Current |
| [DD-152](decisions/DD-152-data-from-outside-is-checked-where-it-comes-in.md) | Data From Outside Is Checked Once, Where It Comes In | Current |
| [DD-153](decisions/DD-153-who-builds-and-who-publishes.md) | Who Builds, Who Publishes, and Where the Packer Comes From | Current |
| [DD-154](decisions/DD-154-room-only-where-lines-are-missing.md) | Room Only Where Lines Are Missing | Current |
| [DD-155](decisions/DD-155-a-long-word-in-the-box-of-a-step-across-lanes.md) | A Long Word in the Box of a Step Across Lanes | Current |
| [DD-156](decisions/DD-156-a-long-label-on-two-lines.md) | A Long Label on Two Lines | Current |
| [DD-157](decisions/DD-157-checks-in-pull-requests-as-a-sample-workflow.md) | Checks in Pull Requests as a Sample Workflow | Current |
| [DD-158](decisions/DD-158-a-text-for-an-ai-assistant.md) | A Text for an AI Assistant in the Playground | Current |
| [DD-159](decisions/DD-159-the-check-and-the-difference-in-the-playground.md) | The Check and the Difference in the Playground | Current |
| [DD-160](decisions/DD-160-a-link-that-holds-the-diagram.md) | A Link That Holds the Diagram | Current |
| [DD-161](decisions/DD-161-an-output-stays-inside-the-folder-where-it-is-named.md) | An Output Stays Inside the Folder Where It Is Named | Current |
| [DD-162](decisions/DD-162-a-block-named-like-a-device-is-unnamed.md) | A Block Named Like a Device Is Unnamed | Current |
| [DD-163](decisions/DD-163-a-diagram-from-outside-is-drawn-within-limits.md) | A Diagram From Outside Is Drawn Within Limits | Current |
| [DD-164](decisions/DD-164-the-preview-stops-a-drawing-and-opens-no-file-outside-the-workspace.md) | The Preview Stops a Drawing and Opens No File Outside the Workspace | Current |
| [DD-165](decisions/DD-165-labels-and-names-are-not-worked-out-twice.md) | Labels and Names Are Not Worked Out Twice | Current |
| [DD-166](decisions/DD-166-the-packer-matches-file-patterns-with-a-corrected-version.md) | The Packer Matches File Patterns With a Corrected Version | Current |
