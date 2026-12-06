# Implementation Plan: Personal Settings

**Branch**: `feat/settings` | **Date**: 2026-12-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `src/client/specs/008-user-settings/spec.md`

## Change Log

| Date | Change | Decision IDs | Sections touched | Commit |
|------|--------|--------------|------------------|--------|
| 2026-12-04 | First plan. | D-014 to D-022 | all | a11e981 |
| 2026-12-04 | Analysis round 1: no design change; success criteria tightened in spec.md and tasks.md. | D-023, D-024 | Change Log only | a11e981 |
| 2026-12-04 | Phase A: the before-paint script became a static file; test gate uses 4 workers. | D-025 to D-027 | Design 2, Source Code | c4e4db4 |
| 2026-12-04 | Phase D: fixes from the browser checks (small tables in compact, dark footer shade, page titles, sign-in logo plate). | D-028, D-029 | none | fb8aea4 |
| 2026-12-04 | Side navigation entry and gear icon. | D-030 | Design 8 | 6d1c209 |
| 2026-12-04 | Two pastel themes as further token sets. | D-031 | Design 3 | 6d1c209 |
| 2026-12-04 | UI refinement batch, client only. | D-032 to D-036 | none | pending |

## Summary

A frontend-only Settings page at `/settings` for all three roles. Seven preferences are described by the spec; five are selectable now (theme, text size, motion, density, first day of week), and date and time format show "Coming soon" (D-013). Preferences live in browser storage, are applied as attributes on the `<html>` element, and CSS does the rest. A small inline script in the document head applies them before the first paint.

## Technical Context

**Language/Version**: TypeScript, React 19.3, Next 16.4 App Router
**Primary Dependencies**: none new
**Storage**: browser `localStorage`, one key (see [contracts/preferences.md](contracts/preferences.md)); no server, database or migration
**Testing**: Vitest, Testing Library, axe-core (existing)
**Target Platform**: current Chrome, Edge and Firefox; 360 px to 1920 px (NFR-POR-01, NFR-POR-03)
**Project Type**: web application, client only
**Performance Goals**: a change is visible within 1 second (SC-002); the head script stays under 2 KB
**Constraints**: no theme flash on any page; no change to API contracts, server or database
**Scale/Scope**: one new page; theming touches global tokens and therefore every screen

## Constitution Check

| Principle | Check |
|-----------|-------|
| Root I, scoped ownership | Only `src/client` changes. Pass. |
| Root II, traceability | UC-03 and UC-08 cited; missing use case recorded (D-005). API gaps: none. Pass with a recorded gap. |
| Root III, single role | Content is identical for all roles; the role is shown from the single role value. Pass. |
| Root IV, server enforcement | No protected data; the route guard change is cosmetic like the others. Pass. |
| Root V, screen states | Loading (placeholder until storage is read), empty (defaults), error (storage unavailable). Pass. |
| Root VI, consistency | Reuses PageHeader, SurfaceCard, SectionHeader, RadioGroup, ConfirmDialog, ComingSoonBadge, Alert, page skeletons. Pass. |
| Root VII, VIII | No database or backend change. Not applicable. |
| Client I, II | App Router route, feature folder `src/features/settings`. Pass. |
| Client III, IV, V | No HTTP, so no service contract or mapper is involved. Browser storage is wrapped in one module. Pass. |
| Client VI, tokens | Dark theme is token overrides only; no component gets its own colors. Pass. |
| Client VII, VIII | Explicit states; keyboard, labels and axe tests. Pass. |

Re-checked after design: no violation, so Complexity Tracking is empty.

## Design

See [research.md](research.md) for the choices and [data-model.md](data-model.md) for the record.

1. **Preference core** (`src/features/settings/`): types and defaults, a tolerant parser, a store with `useSyncExternalStore` (cross-tab `storage` event, in-memory fallback), and `applyPreferences` which sets the `<html>` attributes.
2. **Before first paint**: `public/settings-boot.js` repeats the preference rules (D-025); `app/layout.tsx` loads it as a blocking script in `<head>` and marks `<html suppressHydrationWarning>`. `PreferencesSync`, mounted once in the root layout, keeps attributes current (system theme changes, other tabs).
3. **Themes** (Blossom and Mint override the same tokens, D-031). **Dark theme**: `:root[data-theme="dark"]` overrides the color tokens in `globals.css`. Blue and red are both fills (under white text) and text; text utilities get their own tokens (`--text-color-primary`, `--text-color-primary-dark`, `--text-color-danger`) so fills stay dark enough and text light enough. Border utilities for blue follow the text shade.
4. **Text size**: root font size 93.75% or 112.5%. Pixel font sizes (`text-[15px]`) become the same value in rem, so they follow it; nothing changes at Default.
5. **Motion**: `data-motion="reduce"` gets the same rules as the system's reduced-motion block; the `motion-reduce:` variant, `useReducedMotion` and `libs/scroll.ts` honor it too.
6. **Density**: one CSS rule on `data-density="compact"` tightens the cells of every table.
7. **Page**: `/settings` with `loading.tsx`; side section links from the `lg` breakpoint, stacked sections below it.
8. **Entry and access**: account menu item; last item of each role's side navigation (D-030); `/settings` added to the shared protected paths; My profile scrolls to its password section when asked by the address.

## Project Structure

### Documentation (this feature)

```text
specs/008-user-settings/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/preferences.md
├── decisions.md, docs-changes.md, pr-notes.md
└── checklists/requirements.md
```

### Source Code (`src/client/src`)

```text
app/layout.tsx                         # head script, PreferencesSync
app/globals.css                        # dark tokens, text size, motion, density
app/(protected)/settings/{page,loading}.tsx
features/settings/
├── preferences.ts                     # types, defaults, parse
├── store.ts                           # storage, subscription, apply
├── (../../../public/settings-boot.js) # before-paint script, D-025
├── hooks/usePreferences.ts
└── components/                        # PreferencesSync, SettingsPage and sections
components/layout/AccountMenu.tsx      # "Settings" item
components/ui/RadioGroup.tsx           # optional prop to hide the Required/Optional note
features/profile/components/ProfilePage.tsx  # scroll to the password section
libs/route-access.ts, libs/scroll.ts, hooks/useReducedMotion.ts
```

**Structure Decision**: feature-first, next to the existing features. Tests live beside the code.

## Phases

| Phase | Content | Stories |
|-------|---------|---------|
| A | Preference core, before-paint script, dark theme, menu item, route, page with Theme | US1 |
| B | Text size, motion, density | US2 |
| C | Date and time, Security, Restore defaults, planned items | US3, US4, US5 |
| D | Browser checks that can be automated, notes for the manual ones | all |

## Risks

- A color written outside the tokens would stay light in dark mode. Mitigation: search for literal colors, and an automated contrast scan of every screen in both themes.
- Changing global tokens affects every group's screens. Mitigation: light values are unchanged, so Default looks as before; the existing tests must pass unchanged.

## Complexity Tracking

None.
