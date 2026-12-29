# Research: Personalized Homepage and Overview

## Source and architecture

- **Decision**: Extend `client/src/features/dashboard` with existing registration and admin-report services.
- **Rationale**: UC-32 in `../docs/requirements/use-case-specifications.md` requires role-scoped read-only summaries. The frontend architecture specifies feature modules and a centralized API client. The backend component diagram notes that some reporting capabilities are not yet implemented server-side, while the client already has mock-capable services.
- **Alternatives considered**: A new aggregation endpoint would duplicate existing contracts and require an unavailable backend capability. A separate app would diverge from the feature-first architecture.

## Role and authorization

- **Decision**: Use authenticated `DashboardUser.role` and available links from role navigation. Treat each source response as the authoritative scoped set; retain backend and route authorization.
- **Rationale**: `listMyRegistrations()` is caller-specific, `listManagedActivities()` is manager-scoped, and admin reports require permission. Client filtering cannot grant access.
- **Alternatives considered**: Fetching global records and filtering in browser would expose unauthorized data. Hard-coded links could drift from navigation status.

## Metrics and period

- **Decision**: Support current calendar year and all records. Student registration status uses `registeredAt`; upcoming uses selected session `startsAt` with confirmed status and non-cancelled activity. Manager activities use `startsAt`; admin reports receive `from`/`to` date filters. Explain the date basis in the UI.
- **Rationale**: These fields exist in current domain types. A shared semester selector has no authoritative source across all three roles. Cancelled, waitlisted, and unverified states must stay distinct.
- **Alternatives considered**: Inferring semester from year or treating all statuses as confirmed would produce misleading figures.

## Source limitations

- **Decision**: Show an unavailable explanation without a number for student verified score/requests and manager pending verification until scoped endpoints exist. Use admin report fields for verified participation and score; show a zero-student report as empty.
- **Rationale**: Registration records do not contain verification or awarded-score state. A fabricated zero violates FR-005/FR-007.
- **Alternatives considered**: Deriving points from registration or attendance would include unverified records. Hiding the section would obscure its limitation.

## Fetch and failure

- **Decision**: Fetch once per independent source and use `useAsyncResource` retry state. Share the activities report between activity and verified-participation cards. A period switch must hide stale values while new data loads.
- **Rationale**: The hook keys results by dependencies and attempt. Independent resources keep unaffected sections usable.
- **Alternatives considered**: A single `Promise.all` would lose all cards on one failure. Duplicate report requests waste work and may produce inconsistent snapshots.
