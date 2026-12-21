---
description: Pages and features available to students for discovering activities, managing participation, and tracking training scores.
role: Student
---

# Student Pages

## Dashboard

## Activities

## My Registrations

## DRS Management

## Calendar

## AI Student Assistant

Route: `/student/assistant` (students only; in the student navigation as **AI Student Assistant**). Use case: UC-06.

- Empty chat shows a welcome line and three suggested questions (earning training points, activities still open, appealing a score).
- The student types a question and presses Send (Enter also sends). A blank message is not sent. While waiting, a typing indicator shows and Send is disabled.
- Answers are shown as formatted text. When the answer names activities, they appear below it as a checklist, each with its recommendation reason, details and a **View** link.
- Registering from the chat: the student ticks activities (the assistant pre-ticks the ones the student named) and confirms. Full, closed or overlapping activities cannot be ticked. Each registration goes through the normal registration rules and its result (registered, waiting for approval, on the waiting list, not registered with the reason) is shown in the checklist. **Not now** closes the checklist without registering.
- **New chat** clears the conversation. The chat is kept only in this browser tab (sessionStorage) until the tab closes, a new chat starts or the user signs out; the server stores no chats.
- Two lines are always shown under the input box: a privacy line and an accuracy line (design 7.1).
- States: empty with suggestions; sending; error with **Try again** (other pages keep working); answered; refused (off-topic or blocked questions are labelled "Outside what I can help with").
- Data: `POST /api/v1/ai/chat` through the frontend's `/api/backend` forwarder; registrations use the registration endpoint (UC-10).
- Spec: `src/specs/002-ai-prompt-endpoint/`, `src/specs/003-ai-assistant-safety/`; design `docs/analysis-and-design/ai-chatbot/ai-chatbot-design.md`.

## University Services

Route: `/services` (every signed-in role; also linked from the role navigation and the landing page).

- Shows the active university service links (Moodle, Student Portal, Tuition Payment, ...) in the order administrators set, each with its name and description.
- Selecting a card opens the service in a new tab (`noopener noreferrer`); myHCMUS does not share data with it (BR-NOT-06).
- States: loading skeleton, empty state when no link is configured (UC-07 A1), retryable error when loading fails (UC-07 A4).
- Data: `GET /api/v1/hub/services` through the frontend's `/api/backend` forwarder. Administrators manage the links at `/admin/services`.
- Spec: `src/specs/004-university-service-hub/`.

