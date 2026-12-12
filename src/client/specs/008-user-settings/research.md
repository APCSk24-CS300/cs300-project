# Research: Personal Settings

## R1. Applying the theme before the first paint
- **Decision**: a blocking script in `<head>` reading browser storage, with `suppressHydrationWarning` on `<html>`; served as a static file because the project forbids inline raw HTML (D-025).
- **Rationale**: the approach in Next's guide `preventing-flash-before-hydration.md` ("Themes"); pages stay statically prerendered.
- **Rejected**: a cookie read on the server (makes every page dynamic); applying in an effect (visible flash).

## R2. Dark theme mechanism
- **Decision**: override the existing color tokens under `:root[data-theme="dark"]`, with separate text tokens for blue and red.
- **Rationale**: components already use tokens, so no component needs its own dark classes. White text sits on blue and red fills, which therefore cannot become light.
- **Rejected**: `dark:` classes on each component (large, easy to miss); flipping `on-primary` to dark (breaks text over the dark brand panels and footer).

## R3. Text size
- **Decision**: change the root font size and express pixel font sizes in rem.
- **Rationale**: everything sized in rem follows, and Default renders exactly as before.
- **Rejected**: CSS `zoom` (scales layout without informing width breakpoints, so narrow screens can overflow).

## R4. Motion
- **Decision**: duplicate the reduced-motion rules under `data-motion="reduce"`; "Follow system" adds nothing.
- **Rejected**: a "force motion on" choice (not requested; would override an accessibility setting).

## R5. Density
- **Decision**: one global rule on table cells.
- **Rationale**: covers the shared DataTable and the hand-written tables (criteria, reports) without editing them.
- **Rejected**: a prop on each table (misses tables, touches other groups' code).

## R6. Storage
- **Decision**: one JSON record under one versioned key; each field validated on its own; memory fallback.
- **Rejected**: one key per setting (more places to corrupt); a server field (out of scope).
