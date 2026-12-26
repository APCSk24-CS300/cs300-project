# Registered activity reminder email

Students can enable **Activity reminders → Email** in Notification Preferences. A confirmed registration becomes eligible when the activity starts within 72 hours. The app verifies the registration, account status, event timing and preferences again before contacting the sender. The same notification is used for email retries.

Set `RESEND_API_KEY` and `ACTIVITY_REMINDER_EMAIL_FROM` in the backend environment. Use a sender authorized in Resend. The Resend test domain can send to the email address associated with that Resend account. For rehearsals, use an isolated database and set `ACTIVITY_REMINDER_EMAIL_TEST_RECIPIENT` to the rehearsal mailbox to limit email delivery to that address.

Set `ACTIVITY_REMINDER_APP_URL` to the HTTPS frontend URL to enable the **View My Registrations** link in the HTML and plain-text versions.

For Supabase deployments, apply the [notification preference runtime migration](../../src/supabase/migrations/20261225070000_notification_preference_runtime_access.sql) with the migration owner. It gives the backend access to read and save Notification Preferences under row-level security.

## Live demo

1. Sign in with the demo student account and enable **Activity reminders → Email** before registering.
2. Sign up for the demo activity and show its **Confirmed** status in My Registrations. Set the first session within the next 72 hours and keep registration open for the demonstration.
3. Show the reminder in the app and the matching subject in the recipient inbox. The production reminder sweep runs every ten minutes, followed by delivery on the next worker poll. For a demo environment, set `ACTIVITY_REMINDER_SWEEP_INTERVAL_MS=5000` so the worker can pick up the reminder within about 35 seconds.
4. Match the notification ID to the provider message ID in the backend log entry `Registered reminder accepted`. Provider acceptance and actual inbox receipt are separate evidence. Check the inbox or the provider delivery event to confirm receipt.

## Local rehearsal

The local rehearsal on 24 December 2026 exercised the running API and worker against a disposable PostgreSQL database with a test mail receiver in place of Resend:

| Evidence | Result |
|---|---|
| Student provisioning | Admin API created the demo student. The student signed in, changed their temporary password, and enabled reminder email. |
| Activity and registration | The manager published `ACT-40C248A7`. The student registered through the API. Registration `5` was Confirmed. |
| Reminder | Notification `5` reached the test receiver at 16:42:02 UTC on the first attempt. The receiver verified the destination address, activity title and Vietnam-time start. |
| Repeat sweep | One captured reminder for the demo registration. |

The test receiver verifies the application’s outbound request.

## Live sender rehearsal

On 25 December 2026, the local app confirmed registration `7` for activity `ACT-9963448B` with reminder email enabled. The scheduled worker submitted notification `9` to Resend on its first attempt. The app recorded `sent` at **08:15:44 Vietnam time** after Resend returned a message ID.

- **Subject** — `myHCMUS reminder: DEMO · Registered activity email reminder · 011520`
- **Delivery verification** — The sending-only key could submit the reminder. Confirm its final delivery event in the Resend dashboard or open the matching message in the recipient inbox.
