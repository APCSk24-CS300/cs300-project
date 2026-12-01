# Activity Discovery API contract (planned combined state)

Base path: `/api/v1`. Responses use the server's `ServiceResponse` envelope. All reads require a valid bearer token and `activity.discovery.read`, granted to Student and Activity Manager by an additive permission seed. Follow reads/writes also require a Student identity; registration writes continue to require `registration.create`. Invalid filters return 400 with field-specific details; inaccessible/unknown activity returns 404; unavailable storage returns 503.

| Method | Path | Owner and response |
|---|---|---|
| GET | `/activities` | Discovery catalog of currently visible activities with active filter metadata and items. |
| GET | `/activities/{activityId}` | One shared handler: Registration detail fields plus Discovery additions below. |
| GET | `/activities/me/followed` | Discovery list for the current Student only. |
| POST | `/activities/{activityId}/follow` | Discovery idempotent Follow; `{ activityId, isFollowed: true }`. No registration or seat change. |
| DELETE | `/activities/{activityId}/follow` | Discovery idempotent Unfollow; `{ activityId, isFollowed: false }`. |
| GET | `/activities/open` | Activity Registration only; its existing meaning and response stay intact. |
| POST | `/activities/{activityId}/registrations` | Activity Registration only. |

## Catalog query

`q` searches title and organizer without regard to case or Vietnamese diacritics. `facultyId`, `date` (`YYYY-MM-DD`), `location`, `topic` (`A`, `B`, `neither`), `scoreCriterionId`, and `registrationStatus` (`upcoming`, `open`, `full`, `closed`) are optional and combine with AND. Unknown IDs/enums and invalid dates return a field error for the offending filter. Clearing all parameters returns the unfiltered visible catalog. The response data is `{ items, filters }`, where `filters` echoes the accepted active query. The items include activity cards with title, organization, schedule, location/access summary, capacity or unlimited indicator, registration deadline, score value when present, status, and the student's own Follow state (manager receives no private student state).

## Shared detail additions

Preserve every field in Activity Registration's `ActivityRegistrationDetail`, including sessions, capacity, eligibility, `registrationState`, `myRegistration`, waiting list, registration/cancellation deadlines, and session selection metadata. Add:

```ts
{
  semester: { id: number; name: string; startsAt: string; endsAt: string };
  topic: 'A' | 'B' | 'neither';
  eligibilityYears: { from: number | null; through: number | null };
  score: { basePoints: number; criterionId: string; criterion: string } | null;
  announcements: { id: string; title: string; body: string; publishedAt: string }[];
  isFollowed: boolean | null; // null for Activity Manager
  sessions: Array<ActivityRegistrationDetail['sessions'][number] & {
    format: 'online' | 'offline' | 'hybrid'; campus: string | null;
    room: string | null; onlineAccessUrl: string | null;
  }>;
}
```

One route and one mock GET detail must return this union. In the client, extend the existing `ActivityRegistrationView` detail content and retain its `RegisterPanel` and interaction behavior. Catalog may replace the registration branch's limited open-list page while `/activities/open` remains available to its other flows.

## Follow and UC-17 handoff

A new Follow succeeds only for an accessible published activity whose registration has not closed. Existing Follow may be removed after closing. Repeated POST does not duplicate the `ActivityFollow` row; repeated DELETE is safe. Membership in `ActivityFollow` at the time of a relevant activity change, announcement, or deadline is the UC-17 recipient source. The owning event producer calls `ActivityDiscoveryService.followerIds(activityId)` and creates at most one notification intent for each returned student for that event. UC-17 owns notification creation, delivery retries and inbox presentation; Discovery does not expose a duplicate notification endpoint. A follow request itself creates no registration, seat reservation, or notification.

UC-17 event producers call `ActivityDiscoveryService.publishFollowerUpdate(event, publisher)` for `activity.changed`, `activity.announcement`, and `activity.deadline` events. The service reads current follower IDs, deduplicates recipients within the event batch, and sends intents to the injected UC-17 publisher. The publisher remains responsible for durable notification creation, event-level idempotency, delivery retries, and inbox state.
