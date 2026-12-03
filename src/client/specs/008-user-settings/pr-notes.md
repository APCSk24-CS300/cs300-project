# PR notes: Personal Settings (008)

## Branch

Work is on `feat/settings` (already a settings branch, so no new branch). At the start the only uncommitted files were this spec folder. The branch is 20 commits ahead of `origin/dev` and 1 behind it (`772478a add training score policy`, not merged here). **Merging this branch also merges the UI v2 redesign** (D-009).

## PROVISIONAL, confirm with user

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
