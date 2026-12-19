# Research: Activity Discovery

## R1. Deploy migration baseline and merge

- **Decision**: Keep the deploy branch's four migrations first; append activity migrations in timestamp order after `20261201000000_app_runtime_access.sql`.
- **Rationale**: The initial migration owns core tables, service hub and AI have separate dependencies, and runtime grants/policies precede feature tables. Hosted migration history confirms these four versions are already applied.
- **Alternatives considered**: Reorder or rename deployed migrations — rejected because applied history must not be rewritten.

## R2. Canonical shared Activity schema

- **Decision**: Use Group 11's `topic` values `a`, `b`, `neither`; `ActivityEligibleYear`; nullable activity/session capacity; `ActivitySchedule.access_mode`, `access_link`, and nullable `location`; `Activity.min_attended_sessions`; and primary/second/scoring semester references.
- **Rationale**: This is the shared model that Activity Management owns. Discovery-only duplicates would create conflicting sources of truth.
- **Alternatives considered**: Keep `eligible_year_from/through`, `format/campus/room/online_access_url`, or uppercase topics — rejected because they conflict with the shared schema.

## R3. Existing Discovery data conversion

- **Decision**: Convert bounded, valid legacy year ranges into discrete `ActivityEligibleYear` rows; normalize legacy uppercase topics; copy schedule access and minimum attendance values before removing duplicate columns. Abort on open-ended ranges or conflicting canonical/legacy values.
- **Rationale**: Discrete years cannot exactly represent an open-ended range, and silently choosing between conflicting values can change registration eligibility.
- **Alternatives considered**: Approximate open ranges or overwrite canonical values — rejected as data loss.

## R4. Runtime grants after deploy

- **Decision**: Add a follow-up migration granting `app_runtime` CRUD access and a matching RLS policy for `ActivityEligibleYear`.
- **Rationale**: Deploy's runtime migration grants only tables that exist at that point, before the Discovery migration creates this table.
- **Alternatives considered**: Modify the already-applied deploy migration — rejected because deployed migrations are immutable.

## R5. Public detail and cancellation

- **Decision**: Permit anonymous reads without returning caller-specific state. Include a cancelled activity only when its audit history proves it was published; keep registration and new Follow guards unchanged; preserve existing Follow rows for Unfollow.
- **Rationale**: Matches the clarification and avoids exposing drafts or cancelled-before-publication records.
- **Alternatives considered**: Expose every cancelled record — rejected because drafts could contain unpublished content.

## R6. Real activity details

- **Decision**: Do not seed homepage activity records until authoritative descriptions, schedule, eligibility, and registration facts are available.
- **Rationale**: The homepage fixtures lack complete detail data, and the configured database contains no activity rows.
- **Alternatives considered**: Synthesize database values from card labels — rejected because it would publish inaccurate event information.

## R7. Design and tests

- **Decision**: Reuse current Activity Registration components and established UI; add regression tests at API, persistence, and UI boundaries.
- **Rationale**: This preserves the existing user experience and tests the shared schema boundary directly.
