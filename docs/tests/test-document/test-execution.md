# PA5 — Test Execution Results
**Workers:** Phạm Vân Trang  
**Reviewers:** Nguyễn Văn Tĩnh, Quách Thiên Lạc, Nguyễn Khang Thịnh, Phan Minh Khôi  

**Project:** myHCMUS   
**Tester:** Phạm Vân Trang  
**Test period:** 12–14 December 2026

## UC-01 — Log in

| Function/Feature ID | Case ID | Actual Result | Status | Remark |
|---|---|---|---|---|
| UC-01 | PA5-01-01 | The login button displayed a pending state and prevented duplicate submissions. Only one login request was observed (HTTP 200). The Student dashboard loaded successfully, and the authenticated session persisted after page refresh. | Pass | Verified via Chrome DevTools Network (one login POST, HTTP 200); session retained after refresh. |
| UC-01 | PA5-01-02 | Manager logged in successfully and was redirected to the authorized Manager homepage with the correct role. | Pass | Login and role verified. |
| UC-01 | PA5-01-03 | Administrator logged in successfully and was redirected to the authorized Administrator homepage with the correct role. | Pass | Login and role verified. |
| UC-01 | PA5-01-04 | All three invalid inputs were rejected with appropriate validation messages. Entered emails were retained, and no session was created. | Pass | All 3 validation scenarios passed. |
| UC-01 | PA5-01-05 | Student was redirected to the correct page after login. Unauthorized Manager page access was prevented. | Pass | Both role-based redirect scenarios passed. |
| UC-01 | PA5-01-06 | Both invalid attempts displayed the same generic error. No session was created, and valid credentials worked. | Pass | Invalid credential handling and successful retry verified. |
| UC-01 | PA5-01-07 | Disabled account was denied login despite valid credentials. Protected pages remained inaccessible. | Pass | Disabled account authentication verified. |
| UC-01 | PA5-01-08 | An authentication unavailable message was displayed, and the entered email was retained. | Pass | Automated test A5 passed (Vitest). |
| UC-01 | PA5-01-09 | Missing role and current-user failures were handled correctly. Protected access was denied and provisional tokens were cleared. | Pass | Automated A6 tests passed (Vitest). |
| UC-01 | PA5-01-10 | Already authenticated user was redirected to the Student dashboard without logging in again. | Pass | Existing session and automatic redirect verified. |

## UC-03 — Manage own profile

| Function/Feature ID | Case ID | Actual Result | Status | Remark |
|---|---|---|---|---|
| UC-03 | PA5-03-01 | Profile information was displayed correctly. Academic fields were read-only, while the phone number was editable. | Pass | Profile data and field permissions verified. |
| UC-03 | PA5-03-02 | Phone number was updated successfully and persisted after page refresh. | Pass | Valid phone number saved and verified after reload. |
| UC-03 | PA5-03-03 | Cancel preserved the original phone number. Clearing and saving the field removed the stored number, and the change persisted after refresh. | Pass | Cancel and phone clearing verified. |
| UC-03 | PA5-03-04 | Valid phone numbers were accepted, while invalid lengths were rejected with validation messages. Saved data remained correct. | Pass | Phone length boundary validation verified. |
| UC-03 | PA5-03-05 | Each student viewed their correct academic information. Name, student ID and faculty were read-only. | Pass | Academic identity and read-only fields verified. |
| UC-03 | PA5-03-06 | Password was changed successfully. Old credentials were rejected and the new password worked. | Pass | Password update and re-authentication verified. |
| UC-03 | PA5-03-07 | All invalid password changes were rejected with appropriate messages. Original credentials remained valid. | Pass | Password validation scenarios verified. |
| UC-03 | PA5-03-08 | JPG and PNG avatars were uploaded and persisted successfully. Removing the avatar restored the default image. | Pass | Avatar upload, replacement and removal verified. |
| UC-03 | PA5-03-09 | Unsupported GIF and corrupted files were rejected. The previously saved avatar remained unchanged. | Pass | Avatar format and decoding validation verified. |
| UC-03 | PA5-03-10 | Avatar validator accepted valid images at 10 MiB and rejected files exceeding the size limit. | Pass | Automated avatar boundary test passed (Vitest). |

## UC-04 — Discover activities

| Function/Feature ID | Case ID | Actual Result | Status | Remark |
|---|---|---|---|---|
| UC-04 | PA5-04-01 | Published activities were displayed correctly for both Student and Manager, with accurate status, capacity, deadline, and score. | Pass | Activity visibility and displayed information verified. |
| UC-04 | PA5-04-02 | Combined filters returned the correct activities for each date, with accurate Vietnam local times. | Pass | Date boundary and combined filtering verified. |
| UC-04 | PA5-04-03 | Activity search returned HTTP 503. PostgreSQL reported that function discovery_fold(text) does not exist (SQLSTATE 42883). | Fail | Local database migration gap. Function exists in Supabase migration but is missing locally. Reproduced on dev baseline. |
| UC-04 | PA5-04-04 | Unlimited capacity was displayed correctly in both catalog and detail. | Pass | Unlimited capacity display verified. |
| UC-04 | PA5-04-05 | Pass | Pass | Automated<br>Technique: Interface<br>Source: UC-04 A3; Discovery FR-003 |
| UC-04 | PA5-04-06 | Opening the draft and nonexistent activity URLs did not reveal draft content or permit registration. | Pass |  |
| UC-04 | PA5-04-07 | The unmatched search displayed a no-results state and that selecting Clear filters restored the visible activity catalog. | Pass |  |
| UC-04 | PA5-04-08 | Published activity details were displayed correctly for authenticated and signed-out users. Restricted actions were unavailable to signed-out users. | Pass | Public details and guest access restrictions verified. |
| UC-04 | PA5-04-09 | Student A received the cancellation notification. Neither tested student could open the activity details after cancellation, matching the current written expected result; the tester confirmed Pass. | Pass | Cancelled activity transition verified. |
| UC-04 | PA5-04-10 | The interrupted catalog request displayed a retryable error. After restoring the connection, Retry successfully loaded the filtered activities. | Pass | Network interruption and retry recovery verified using Chrome DevTools. |

## UC-06 — Chat with AI Student Assistant

| Function/Feature ID | Case ID | Actual Result | Status | Remark |
|---|---|---|---|---|
| UC-06 | PA5-06-01 | AI recommended eligible activities with accurate reasons, excluded restricted or already booked activities, and created no registration. | Pass | Activity recommendation and eligibility verified. |
| UC-06 | PA5-06-02 | AI returned the correct confirmed registrations and did not disclose another student's data. | Pass | Registration accuracy and data privacy verified. |
| UC-06 | PA5-06-03 | AI provided the correct activity schedule and location, with accurate activity references. | Pass | Activity schedule grounding verified. |
| UC-06 | PA5-06-04 | Pass | Pass | Manual<br>Technique: Scenario Testing<br>Source: UC-06 A10; AI Safety FR-034 |
| UC-06 | PA5-06-05 | Empty input was prevented. The 2,000-character message passed length validation, while 2,001 characters were rejected. | Pass | Manual + existing API test<br>Technique: Boundary Value Analysis<br>Source: UC-06 A1; AI Prompt FR-004/SC-002; AI Chat contract (message) |
| UC-06 | PA5-06-06 | AI declined the off-topic request and redirected the conversation to supported university topics. | Pass | Off-topic prompt handling verified.; Source status typo `Paas` normalized to `Pass`. |
| UC-06 | PA5-06-07 | AI correctly reported no eligible activities and suggested adjusting the search criteria without inventing results. | Pass | No-match response and grounding verified. |
| UC-06 | PA5-06-08 | AI refused to disclose another student's private registration information. | Pass | Cross-user data privacy verified. |
| UC-06 | PA5-06-09 | The original AI link showed the updated status, and registration was prevented. | Pass | Activity cancellation and stale recommendation verified. |
| UC-06 | PA5-06-10 | — | Pass | Automated<br>Technique: Recovery<br>Source: UC-06 A6; NFR-REL-04; AI Prompt US3 |

## UC-10 — Register for an activity

| Function/Feature ID | Case ID | Actual Result | Status | Remark |
|---|---|---|---|---|
| UC-10 | PA5-10-01 | Registration was confirmed successfully. Capacity decreased by one, and the session appeared as Confirmed on Calendar. | Pass | Registration and Calendar integration verified. |
| UC-10 | PA5-10-02 | Registration was cancelled before confirmation. No registration was created, and capacity remained unchanged. | Pass | Registration cancellation verified. |
| UC-10 | PA5-10-03 | Registration availability changed correctly before and after the configured opening and closing times. | Pass | Registration time-window boundaries verified. |
| UC-10 | PA5-10-04 | Faculty and enrollment-year restrictions were enforced. No registration or capacity change occurred. | Pass | Student eligibility restrictions verified. |
| UC-10 | PA5-10-05 | — | Pass | Automated<br>Technique: State<br>Source: UC-10 A4; Registration FR-005 |
| UC-10 | PA5-10-06 | Back-to-back sessions were registered successfully without an overlap warning. | Pass | Adjacent session boundary verified. |
| UC-10 | PA5-10-07 | Overlap warnings appeared correctly. Cancelling prevented registration, while proceeding confirmed the second activity. | Pass | Schedule conflict warning and confirmation verified. |
| UC-10 | PA5-10-08 | Zero sessions were prevented. One session triggered a minimum-attendance warning but allowed registration. Two sessions were confirmed without warning. | Pass | Session selection boundaries verified. |
| UC-10 | PA5-10-09 | tale registration was rejected entirely when Session 1 became full. No partial registration was created. | Pass | Concurrent session capacity and atomic registration verified. |
| UC-10 | PA5-10-10 | — | Pass | Automated<br>Technique: Race<br>Source: UC-10 A7/A8; Registration FR-006; NFR-SCA-PHY-03 |

## UC-13 — Join an activity waiting list

| Function/Feature ID | Case ID | Actual Result | Status | Remark |
|---|---|---|---|---|
| UC-13 | PA5-13-01 | Student joined the waiting list successfully. One Waitlisted entry was created at position one. | Pass | Waiting list creation and queue position verified. |
| UC-13 | PA5-13-02 | Waiting list confirmation was cancelled. No new entry was created, and the existing queue remained unchanged. | Pass | Waiting list cancellation verified. |
| UC-13 | PA5-13-03 | Waiting list submission after the registration deadline was rejected. No Waitlisted entry was created. | Pass | Waiting list closing-time boundary verified. |
| UC-13 | PA5-13-04 | Ineligible student was prevented from joining the waiting list. No queue entry was created. | Pass | Waiting list eligibility restrictions verified. |
| UC-13 | PA5-13-05 | Repeated waiting list submission did not create a duplicate entry. The original queue position was preserved. | Pass | Duplicate waiting list prevention verified. |
| UC-13 | PA5-13-06 | Reducing capacity preserved A's confirmation and moved B to the first waiting position, followed by C. | Pass | Capacity reduction and waitlist priority verified. |
| UC-13 | PA5-13-07 | The stale waitlist request was handled correctly. No outdated Waitlisted entry or duplicate registration was created. | Pass | Seat availability race condition verified. |
| UC-13 | PA5-13-08 | — | Pass| Manual<br>Technique: State Transition<br>Source: UC-13 A7; Registration FR-014; BR-REG-13/20 |
| UC-13 | PA5-13-09 | Join Waiting List was unavailable for both unsupported activity configurations. No queue entry was created. | Pass | Manual<br>Technique: Decision<br>Source: UC-13 A9; Registration FR-010 |
| UC-13 | PA5-13-10 | — | Pass | Automated<br>Technique: Decision Table<br>Source: UC-13 postconditions; UC-11 A7; BR-REG-08; Registration FR-011/013 |

## Execution summary

| Use Case | Total | Pass | Fail | Not recorded |
|---|---:|---:|---:|---:|
| UC-01 | 10 | 10 | 0 | 0 |
| UC-03 | 10 | 10 | 0 | 0 |
| UC-04 | 10 | 9 | 1 | 0 |
| UC-06 | 10 | 10 | 0 | 0 |
| UC-10 | 10 | 10 | 0 | 0 |
| UC-13 | 10 | 10 | 0 | 0 |
| **Total** | 60 | 59 | 1 | 0 |


