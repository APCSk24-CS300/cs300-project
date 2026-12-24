# Contract: AI Assistant endpoints (students and managers)

**Feature**: `003-ai-assistant-safety` | **Date**: 2026-11-18

All endpoints use the existing `ServiceResponse` format (`success`, `statusCode`, `payload.message`, `payload.data`) and require `Authorization: Bearer <access token>`. Shared checks, in order: method (`405`), access token (`401`), permission `ai.chat` (`403`), content type for POST (`415`), per-IP limit (`429`), body size 16 KB (`413`).

## POST /api/ai/chat

`POST /api/ai/prompt` stays as an alias with the same contract until the client has moved; then it is removed.

### Request

```json
{
  "message": "Which volunteer activities can I still join this semester?",
  "history": [
    { "role": "user", "text": "Hi" },
    { "role": "assistant", "text": "Hello! I can help with...", "signature": "b64url..." }
  ]
}
```

Validation (`400`, `data.details` lists problems), extending `002`:

- `message`: required string, 1–2,000 characters after trimming.
- `history`: optional array, at most 20 turns; `role` is `user` or `assistant`; `text` 1–2,000 characters.
- Every `assistant` turn must have a `signature` that matches (R6), otherwise `history[i].signature is invalid`. An assistant turn signed with `activity_ids` must be sent back with the same `activity_ids`, in the same order.
- Every 400 has `payload.data.reason`: `stale_history` when a signature does not match (the client offers a new chat), `too_long` when the only problems are lengths (the client asks for a shorter message), otherwise `invalid`.

### Processing order

The first step that fails sends the response (design 3.2).

| # | Check | Response | Outcome logged |
|---|---|---|---|
| 1 | 10 per minute per user | `429`, `Retry-After` | not logged (phase 1 limiter) |
| 2 | One request in flight | `429`, `data.reason = "in_flight"` | not logged |
| 3 | Body validation incl. signatures | `400` | not logged |
| 4 | Notice accepted | `428`, `data.notice_version` | `notice_required` |
| 5 | `ai.enabled` | `200`, `blocked: true`, unavailable reply | `disabled` |
| 6 | User paused (`ai_disabled`, `cooldown_until`, or 3 flagged questions within one hour in the last 24 h: paused until the third flag + 24 h) | `429`, `data.reason = "paused"`, `data.resumes_at` (null for `ai_disabled`) | `cooldown` |
| 7 | Monthly budget | `200`, unavailable reply | `budget_exceeded` |
| 8 | Usage bars (both; implemented) | `429`, `data.reason = "quota"`, `data.bar = "5h" \| "week"`, `data.limit`, `data.used`, `data.resets_at` | `quota_exceeded` |
| 9 | Project limits and concurrency | `503`, `Retry-After`, busy message | `busy` |
| 10 | Repeat within 2 min | `200`, cached reply | `answered` (0 units) |
| 11 | Rule filter + classifier | `200`, `blocked: true`, refusal | `refused_off_topic` or `blocked_input` |
| 12 | Retrieval + generation + tools | `200` or `503` | `answered` or `error` |
| 13 | Output guard | `200`, `blocked: true`, refusal | `blocked_output` |

### 200 response

```json
{
  "success": true,
  "statusCode": 200,
  "payload": {
    "message": "Prompt answered (OK)",
    "data": {
      "reply": "You can still register for two activities: ...",
      "blocked": false,
      "flagged": false,
      "sources": [
        { "kind": "policy", "policy_key": "DRL-2025", "section_key": "1.1", "label": "Training policy, section 1.1" },
        { "kind": "handbook", "ref": "stsv-2025", "label": "Student handbook: Chương 2 > Điều 5" }
      ],
      "activities": [
        { "activity_id": "ACT-2026-014", "title": "Green Summer 2026", "category": "Volunteering",
          "organization": "Youth Union", "seats_left": 12, "registration_closes_at": "2026-12-05T01:00:00.000Z",
          "starts_at": "2026-12-06T01:00:00.000Z", "location": "Main Hall",
          "sessions": [{ "starts_at": "2026-12-06T01:00:00.000Z", "ends_at": "2026-12-06T04:00:00.000Z" }] }
      ],
      "request_id": "6f1c…",
      "signature": "b64url…"
    }
  }
}
```

When `blocked` is `true`, `reply` is one of the fixed texts:

- Off-topic: "Sorry, I can only help with student activities, training points and university procedures. You could ask me, for example, …" (two suggested topics).
- Flagged: the off-topic text plus "This request was blocked and saved for review." and `flagged: true`.
- Unavailable: "The assistant is temporarily unavailable. Please try again later."

`sources` (implemented) lists, at most 6 and without duplicates, the policy sections `search_policy` returned and the handbook passages `search_handbook` returned for this question. It is empty unless the outcome is `answered` (refusals, flags, errors). The client shows them as "Sources:" under the answer. The reply does not carry the usage bars: the client reads `GET /api/ai/me/quota` after each answer.

`flagged` (implemented) is `true` only when the classifier blocked the question as an injection attempt or a request for another person's data and the server saved an `AiFlag` (redacted question, reply and up to 20 turns of history, kept 30 days). Admins with `ai.flags.review` get one in-app notification while they have none unread.

`proposal` (implemented) is present when the model called `propose_registrations`: `{ "kind": "registration", "activities": [ …same card shape… ] }`, otherwise `null`. Nothing is registered: the client shows a confirmation card, and only the student's click registers, through the normal registration endpoint with their own session. The model may only propose activities an activity tool returned for the same question, at most 5, with seats left; students only.

After confirming, the client sends the next question with `action_result`: `{ "kind": "registration", "results": [ { "activity_id", "title", "outcome": "confirmed" | "pending_approval" | "waitlisted" | "failed", "reason"? } ] }` (1 to 5 results, text up to 200 characters). The server adds the results to that question, marked as data, so the model can summarise them and suggest alternatives for failures.

Activity tools (implemented, prompt v14), one job each: `search_activities` (words, category or date; no ranking), `recommend_activities` (personal ranking with reasons; no search words), `find_activities_by_section` (only activities linked to a training-policy section key: "2" means 2 and its subsections, never 12 or 1.2; `no_activity_linked: true` when there are none), `get_activity` (one activity) and `check_registration` (can the student register, and if not the exact reason; never registers). They share one filter: published, eligible for the student's faculty, not already pending, confirmed or waitlisted, no session overlapping a booked one. Follow-ups (implemented): a 200 with cards or a proposal also returns `activity_ids` (proposal first, then cards), covered by the reply's `signature` (format v2). The client sends them back in that reply's history turn. On the next question the server looks each of the latest turn's ids up again with the registration rules and gives the model a numbered `previous_activities` list (available, or the reason it is not), so "register me for the first one" is proposed without a new search; ids or titles from the browser are never trusted as they are, and such a question is never replayed from the repeat cache. There is no separate display tool: each activity-tool result tells the model what will be shown under its reply (`display`), so a reply cannot announce a list that is not there. The student's own records have their own read-only tools (`get_my_registrations`, `get_my_schedule`, `get_my_participation_history`, `get_my_requests`, `get_my_training_score`, `get_my_score_by_section`), as do `get_policy_section`, `find_university_service` and `list_activity_categories`; none takes a user id, and a lookup whose view is missing answers "temporarily unavailable".

`activities` (implemented) are the rows the activity tools returned for the question, in tool order, without duplicates and at most 10; when the reply names some but not all of them by title, only those, in the order it names them. A title the model invents never becomes a link. When `find_activities_by_section` found nothing for a section, the other cards carry `not_counting_toward_section` with that key, decided from the activities' own sections. With no card, a last reply line ending with a colon is dropped. The activity tools leave out activities the student is registered for or whose sessions overlap their booked sessions (same overlap rule as registration); `sessions` lets the client stop the student ticking two activities that overlap each other. The client shows them, after any proposed activities, in one checklist with a View link per row; proposed activities start ticked, the others unticked, and the student registers the ticked ones with one confirm. It is empty for refusals, for proposals (the confirmation card shows those) and when no activity tool returned a row. Times are ISO 8601 UTC; the model itself is given Vietnam time. `signature` is present on every `200` so the client can send the turn back.

Ranking (implemented, students only): `recommend_activities` ranks open activities for that student, whatever the question's wording. It returns exactly `limit` activities when that many match, all open for registration now with seats left, eligible, not registered and without a schedule clash, with no duplicates. The split adapts instead of being fixed:

1. About 70% (`GAP_SHARE`) from the score sections the student is missing points in this semester (maximum minus effective points per category of their own training score, the same figures as their score page). The semester is the student's most recent calendar term that has started, scored under its published policy. When that term has no published policy, nothing is ranked by missing points. Sections are shared in proportion to their missing points, so a bigger gap gets more activities. An activity's section is the first digit of its `training_section_key` in `ai_activity_public_v` (migrations 039 and 042): the section of the organizer's published scoring rule (`ActivityTrainingPolicy`), else the section Student Affairs confirmed, but only when it belongs to the policy published for the activity's semester. Activities with only a proposed section, or none, never count here.
2. The rest from the student's preferred categories: the ones they chose (`UserInterest`) plus the ones they have verified participation in at least `PREFERENCE_MIN_PARTICIPATIONS` (2) times (`ai_my_participated_category_v`, migration 027). Without interests: random open activities when the search has no `query` or `category`, otherwise the other matches in their usual order.
3. When either pool runs short (no missing points, no matching interests), the other fills the list: missing points, then interests, then the rest.

Each ranked card carries `recommendation`, which the client shows as a small line under the title (translated). Cards filled in plain order for a filtered search, managers' searches and `open_only: false` searches have none.

| `kind` | Extra field | `text` (English) |
|---|---|---|
| `missing_points` | `section`: 1 to 6 | `Based on your missing points in Section 2` |
| `preference` | | `Based on your preference` |
| `suggestion` | | `Suggested to try something new` |

The model sees the same line as `recommended_because` on each ranked row. Ranking needs `db/migrations/026_ai_activity_training_section.sql` (adds `category_id` and `training_section_key` to `ai_activity_public_v`); without it the search still works, unranked, and the server logs a reminder.

### 429 response (bar full)

```json
{
  "success": false,
  "statusCode": 429,
  "payload": {
    "message": "AI usage limit reached (TOO_MANY_REQUESTS)",
    "data": { "reason": "quota", "bar": "5h", "limit": 200000, "used": 200210, "resets_at": "2026-11-18T07:30:00Z" }
  }
}
```

The `Retry-After` header holds the seconds until `resets_at`. A paused user gets `"message": "The assistant is paused for your account (TOO_MANY_REQUESTS)"` and `"data": { "reason": "paused", "resumes_at": "…" | null }`, with `Retry-After` when `resumes_at` is set. Neither calls the model. Each answered or refused question charges `max(units, ai.min_units_per_request)` to both bars in one transaction; a provider error charges only the tokens it used.

### 428 response (notice not accepted)

```json
{
  "success": false,
  "statusCode": 428,
  "payload": {
    "message": "AI notice must be accepted (PRECONDITION_REQUIRED)",
    "data": { "notice_version": "1" }
  }
}
```

## GET /api/ai/me/quota

Returns both bars and any pause. Does not use units.

```json
{
  "success": true,
  "statusCode": 200,
  "payload": {
    "message": "AI usage (OK)",
    "data": {
      "5h":   { "used": 0, "limit": 200000, "resets_at": null },
      "week": { "used": 120500, "limit": 1000000, "resets_at": "2026-11-22T17:00:00Z" },
      "paused_until": null,
      "enabled": true
    }
  }
}
```

`5h.resets_at` is `null` when no 5-hour window is active (the next question starts one).

## GET /api/ai/notice

```json
{ "...": "...", "data": { "version": "1", "accepted": false, "text_md": "**Before you use the AI Student Assistant** ..." } }
```

## POST /api/ai/notice/accept

Request `{ "version": "1" }`. `204` on success; `409` if `version` is not the current one.
