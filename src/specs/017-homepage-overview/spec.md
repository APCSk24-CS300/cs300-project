# Feature Specification: Personalized Homepage and Overview

**Feature Branch**: `010-homepage-overview`
#
**Created**: 2026-12-06

**Status**: Reviewed

**Input**: User description: "Implement functional group 13: homepage and overview. Use UC-32 as main reference and respect current project layout/architecture."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See my role's overview (Priority: P1)

After signing in, a user sees a homepage with summaries relevant to their single assigned role and links to permitted features.

**Why this priority**: The homepage is the entry point to daily work.

**Independent Test**: Sign in as each role and verify the summaries and destinations differ appropriately.

**Acceptance Scenarios**:

1. **Given** a student with registrations, **When** they open Home, **Then** only their registration statuses and upcoming confirmed sessions are summarized.
2. **Given** an activity manager, **When** they open Home, **Then** only activities within their management scope contribute to activity and registration summaries.
3. **Given** an administrator permitted to view reports, **When** they open Home, **Then** system-wide activity, registration, verified participation, and training-score summaries are shown.

---

### User Story 2 - Understand missing information (Priority: P2)

Users can distinguish a genuine zero from unavailable data and retry a failed section.

**Why this priority**: Misleading dashboard numbers can cause wrong decisions.

**Independent Test**: Use empty and failing data sources independently and inspect each section.

**Acceptance Scenarios**:

1. **Given** no applicable records, **When** the overview loads, **Then** it displays zero or an explanatory empty state.
2. **Given** one source fails, **When** the overview loads, **Then** that section is identified as unavailable with a retry action while other sections remain usable.

---

### User Story 3 - Change reporting period and navigate (Priority: P3)

Users select an applicable reporting period and open a related permitted feature from a summary.

**Why this priority**: Users need context for totals and a way to act on them.

**Independent Test**: Change the period, verify values update, then follow a summary link.

**Acceptance Scenarios**:

1. **Given** records in different periods, **When** the period changes, **Then** applicable figures are recalculated for the selected period.
2. **Given** a permitted destination, **When** its summary link is selected, **Then** the corresponding feature opens.

### Edge Cases

- Cancelled registrations never count as confirmed or upcoming attendance.
- Unverified participation never contributes to awarded score.
- A removed linked record yields the destination's unavailable feedback.
- An unauthorized destination remains protected even when reached by direct navigation.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The homepage MUST identify the authenticated user's assigned role and show only role-authorized information.
- **FR-002**: Student summaries MUST include own upcoming confirmed sessions and registration statuses; score and request summaries MUST only show verified, authorized information when available.
- **FR-003**: Manager summaries MUST use only activities in the manager's scope and include activity, registration, upcoming, and verification information when available.
- **FR-004**: Administrator summaries MUST present authorized system-wide activities, registration states, verified participation, and training-score information.
- **FR-005**: Every displayed total MUST represent current underlying records and distinguish confirmed, waitlisted, cancelled, and unverified states.
- **FR-006**: Applicable summaries MUST update when the reporting period changes.
- **FR-007**: Empty data MUST have a meaningful zero or empty state; a failed section MUST have an unavailable state and retry.
- **FR-008**: Summary links MUST lead only to permitted features; destination authorization MUST remain enforced.

### Key Entities *(include if feature involves data)*

- **Account**: Authenticated user and their assigned role and scope.
- **Activity**: Scheduled event with status, ownership, and reporting period.
- **Registration**: Student's enrollment state and selected sessions.
- **Participation and training score**: Verification and awarded points associated with a student and period.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: All three roles can reach their own homepage in one navigation after sign-in.
- **SC-002**: In sample cases with cancelled registrations, confirmed and upcoming counts are correct in 100% of cases.
- **SC-003**: In sample cases with an unavailable source, 100% of affected sections show a retry action without a fabricated figure.
- **SC-004**: Users can reach an available related feature from its summary in one selection.

## Assumptions

- Existing authentication, role routing, and feature authorization remain authoritative.
- Existing scoped registration and report sources provide the dashboard's current data; a metric without an authoritative source is labeled unavailable.
- Reporting period means the current calendar year or all available records until a dedicated semester selector is available.
