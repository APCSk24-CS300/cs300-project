# PR notes: Personal Settings (008)

## Branch

Work is on `feat/settings` (already a settings branch, so no new branch). At the start the only uncommitted files were this spec folder. The branch is 20 commits ahead of `origin/dev` and 1 behind it (`772478a add training score policy`, not merged here). **Merging this branch also merges the UI v2 redesign** (D-009).

## PROVISIONAL, confirm with user

- D-027: phases are committed although the full test run is not always clean; see Phase gates.
- D-023: the 25% extra rows of Compact density is measured on rows of text and badges; rows with buttons keep button sizes.

## Needs team agreement

- UI v2 merges with Settings (D-009).
- NFR-LOC-04 wording before date and time format choices can be built (D-013).
- No use case covers appearance preferences (D-005).

## Analysis rounds

| Round | Critical | High | Medium | Low | Result |
|-------|----------|------|--------|-----|--------|
| 1 | 0 | 2 (SC-006 "all screens" not checkable; SC-008 unclear for rows with buttons) | 2 (rich-text colors not in a task; SC-003 had no measurable point) | 1 (expired session has no task: existing behavior, unchanged) | fixed: spec.md, tasks.md, D-023, D-024 |
| 2 | 0 | 0 | 0 | 1 (the same expired-session note) | pass |

## Baseline gates (before any code change, commit 14b15fe)

| Gate | Result |
|------|--------|
| eslint | pass |
| tsc --noEmit | pass |
| build | pass |
| tests (`vitest run --maxWorkers=6`, D-022) | 1009 of 1010; `UniversityLinks` "an administrator sees the links first..." failed with the table still loading, and passed 6 of 6 when its file ran alone |

The planning commits (specify and clarify, plan, tasks, analyze) change documents only, so they rest on this run; no separate run was made for each.

## Phase gates

| Phase | eslint | tsc | build | tests | Notes |
|-------|--------|-----|-------|-------|-------|
| A (theme) | pass | pass | pass | 1051 of 1052 | `RichTextEditor` "lists toggle from the Lists menu..." did not find the opened menu. Its file imports nothing this feature changed; alone it passed 5 of 5 as a single test, and the whole file passed 2 of 3 runs. A first run of this phase also failed on a type error and on the raw-HTML guard; both were fixed (D-025) |
| B (text size, motion, density) | pass | pass | pass | 1062 of 1062 | 43 component files touched only to write pixel font sizes as rem (D-021) |
| C (date and time, security, restore, planned) | pass | pass | pass | 1068 of 1069 | the `RichTextEditor` list-menu test again (D-027). Its file then failed once alone (28 of 29) and passed 6 of 6 further runs alone |

### About the intermittent `RichTextEditor` test

"lists toggle from the Lists menu, and the + menu adds a rule and a line break" fails now and then because the menu is not found after "Insert more". At the phase A run every file it imports was identical to the starting commit (`14b15fe`), so the intermittence is older than this feature. Since phase B three of those files differ from `14b15fe` only in font size units. The likely cause, not proven, is the editor's delayed `focus("end")` taking focus just after the menu opens. Worth a separate fix by its owner.
