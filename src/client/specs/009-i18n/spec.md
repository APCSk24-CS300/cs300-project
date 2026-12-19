# Feature Specification: Vietnamese and English Interface

**Feature Branch**: `feat/i18n`

**Created**: 2026-12-06

**Status**: Draft

**Input**: `docs/spec/i18n-speckit-prompts.md`, section 1.

**Use cases**: UC-08 (Change interface language). NFR-LOC-01, NFR-LOC-02, NFR-LOC-04, NFR-LOC-06, NFR-SCA-INT-06.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Switch language in Settings (Priority: P1)

A signed-in user of any role opens Settings, picks Tiếng Việt or English, and the whole app changes at once.

**Why this priority**: It is UC-08 for signed-in users and replaces the "Coming soon" item.

**Independent Test**: In Settings choose Tiếng Việt, check the text and the page language, reload, sign out, sign in.

**Acceptance Scenarios**:

1. **Given** Settings, **When** the user selects Tiếng Việt, **Then** the app text changes without a page load, the page language becomes `vi`, and a confirmation is announced.
2. **Given** a half-filled form elsewhere in the open app, **When** the language changes, **Then** the entered values are kept.
3. **Given** Vietnamese was chosen, **When** any page is loaded or the user signs out and in again, **Then** the first paint is already Vietnamese.

### User Story 2 - Guests switch language before signing in (Priority: P1)

A visitor on the landing, About or sign-in page uses a compact language switcher.

**Why this priority**: Guests cannot reach Settings.

**Independent Test**: On the landing page switch to Tiếng Việt, then sign in and confirm the choice carried over.

**Acceptance Scenarios**:

1. **Given** a guest on a public page, **When** they use the switcher by mouse or keyboard, **Then** the page changes language.
2. **Given** the choice was made as a guest, **When** they sign in, **Then** the app uses the same language.

### User Story 3 - Everything the app writes is translated (Priority: P2)

All interface text, including validation and failure messages, page titles and accessible labels, follows the language. Database content is shown as stored.

**Why this priority**: The switch is only useful when the screens follow it.

**Independent Test**: Walk every screen of the three roles in Vietnamese.

**Acceptance Scenarios**:

1. **Given** Vietnamese, **When** a form is submitted with mistakes, **Then** the field messages are Vietnamese.
2. **Given** Vietnamese, **When** a request fails with a known error code, **Then** the message is Vietnamese; an explanation written by the server is shown as returned.
3. **Given** Vietnamese, **When** a list shows activity titles or names, **Then** they appear exactly as stored.

### User Story 4 - Dates and numbers follow the language (Priority: P3)

Month and day names follow the language. Numeric dates stay dd/MM/yyyy with a 24-hour clock in Vietnam time (NFR-LOC-04).

**Why this priority**: Most dates are numeric already.

**Independent Test**: Compare a screen with a month name in both languages.

**Acceptance Scenarios**:

1. **Given** Vietnamese, **When** a date with a month name is shown, **Then** the month is written in Vietnamese.
2. **Given** either language, **When** a numeric date is shown, **Then** it is dd/MM/yyyy.

### Edge Cases

- The language cookie is missing or holds an unknown value: English is used.
- The browser refuses cookies: the switch has no lasting effect; nothing breaks.
- A Vietnamese entry is missing: the English text is shown.
- A message already on screen (for example a failure banner) when the language changes: it is re-translated.
- Another open tab keeps its language until its next navigation or reload.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The interface MUST be available in Tiếng Việt and English; the default is English.
- **FR-002**: Settings MUST offer a language choice in place of the "Language" planned item.
- **FR-003**: The public header (landing, About) and the sign-in screens MUST offer a compact, keyboard-operable language switcher.
- **FR-004**: A choice MUST apply to the open page without a page load and without losing the page or form input.
- **FR-005**: The choice MUST persist in this browser across reloads and sign-out/sign-in, and MUST apply to the first paint.
- **FR-006**: Addresses MUST NOT change with the language; existing links and redirects keep working.
- **FR-007**: All text the application writes MUST be translated: navigation, headers, buttons, labels, placeholders, helper text, validation messages, empty, error and loading states, dialogs, status confirmations, badges (including "Coming soon"), role names, status labels, page titles, accessible labels and hidden text, and messages for known API failures.
- **FR-008**: Content from the database (activity titles and descriptions, organization names, announcements, service names, people's names) MUST be shown as stored.
- **FR-009**: Text written by the server to explain a failure MUST be shown as returned; known error codes without such text MUST be translated.
- **FR-010**: Month and day names and number grouping MUST follow the language; numeric dates stay dd/MM/yyyy, 24-hour, Vietnam time, in both languages.
- **FR-011**: The page language attribute MUST match the selected language.
- **FR-012**: A missing translation MUST fall back to English, and missing keys MUST be detected by automated checks.
- **FR-013**: Vietnamese text MUST use full diacritics, a polite university tone addressing the reader as "bạn", and one term per concept (see the glossary).

### Key Entities

- **Language choice**: one value per browser, `vi` or `en`.

## Success Criteria *(mandatory)*

- **SC-001**: A user changes language in at most two actions from Settings or a public page, and sees the result within 2 seconds on a local run.
- **SC-002**: Both languages contain exactly the same set of messages.
- **SC-003**: No automated screen test reports a missing message.
- **SC-004**: No page load shows the other language first.
- **SC-005**: Every interface string found by the final source audit is either translated or listed with a reason.
- **SC-006**: The accessibility checks pass on the tested screens in Vietnamese.

## Assumptions

- Builds on spec 008 (Settings page). Its date and time format choices are still "Coming soon", so there is no chosen format to honor beyond the fixed dd/MM/yyyy and 24-hour format.
- The language is a browser preference; it is not stored on the account.
- "Restore defaults" covers the settings listed on the Settings page record from spec 008 and does not change the language.

## Out of Scope

Translating database content; server-side email or notification language; more than two languages; right-to-left layouts; storing the language on the user account; browser language detection.

## Clarifications

### Session 2026-12-06 (autonomous run; answered from the prompts file or decided without the user)

- Q: Which language is the default, and is the browser's language detected? → A: English; no detection. (prompts file)
- Q: How does a guest's choice relate to sign-in? → A: The switcher is in the public header and the choice carries over. (prompts file)
- Q: How are server error messages handled? → A: Known error codes are translated on the client; unknown messages are shown as returned. (prompts file)
- Q: What tone does the Vietnamese text use? → A: Full diacritics, natural and polite university tone, "bạn". (prompts file)
- Q: Do numeric dates change to month-first in English? → A: **Decided**: no; dd/MM/yyyy and 24-hour in both languages (NFR-LOC-04, current behavior).
- Q: Does "Restore defaults" reset the language? → A: **Decided**: no; the restore action keeps its current behavior.
- Q: Is the language synchronized live between open tabs? → A: **Decided**: no; another tab follows at its next navigation refresh or reload.
