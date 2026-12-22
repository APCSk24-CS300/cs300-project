# myHCMUS — Business Rules Catalog 

### 2.1 Accounts, profiles, roles, and permissions

| ID | Business rule | Origin | Source |
| --- | --- | --- | --- |
| BR-ACC-01 | A user must have an authenticated, active account to access protected operations. Disabled accounts must not be allowed to perform them. | E | BR Semantic constraints; UC-01 A3; V NFR-SEC-02/03 |
| BR-ACC-02 | An authenticated user may perform an operation only when the user's assigned permissions authorize that operation. Authorization must be enforced on the server. | R | BR Semantic constraints; V NFR-SEC-03; UC-01/29 |
| BR-ACC-03 | Permission to perform a staff operation must also be restricted by its resource scope (for example, an assigned activity, organizational unit, or request). A role alone does not grant access to every record. | R | BR `ActivityOrganizer`; UC-14/18/20/28; V NFR-SEC-03/04 |
| BR-ACC-04 | Students may view only their own profiles, registrations, participation histories, scores, and requests, except where an explicitly authorized staff workflow permits access. | E | BR Semantic constraints; V NFR-SEC-04; UC-03/12/23/24/27 |
| BR-ACC-05 | University Administrators may manage user accounts, roles, and permissions; invalid or unauthorized changes must be rejected. | R | BR Semantic constraints; UC-29; V Feature 10 |
| BR-ACC-06 | A change to a user's permissions must be enforced on subsequent protected requests, including when that user has an existing session. | N | UC-29 A10 |
| BR-ACC-07 | Users may change their own phone number, password, and avatar within the supported validation rules. | N | UC-03; V Feature 2 |
| BR-ACC-08 | Full name, ID, and faculty are read-only in the user's self-service profile; users must not update another person's profile. | N | UC-03 A6 |
| BR-ACC-09 | Passwords must be stored as salted hashes; password changes require valid current-password verification and a new password of at least eight characters (current `AuthService.ts` implementation enforces a 6-character Unicode minimum pending alignment). | R | BR `User.password_hash`; V NFR-SEC-02; UC-03 A2/A7 |
| BR-ACC-10 | Profile avatar uploads must be JPG or PNG images not exceeding 10 MB; invalid uploads must not replace the current avatar. | N | UC-03 A3/A8/A9 |

### 2.2 Activity ownership, management, discovery, and following

| ID | Business rule | Origin | Source |
| --- | --- | --- | --- |
| BR-ACT-01 | Activities are managed within an authorized organizational unit; a manager cannot create or modify activities belonging to another unit without authorization. | R | BR `ActivityOrganizer`; UC-18; V NFR-SCA-INT-01 |
| BR-ACT-02 | Each activity must provide valid description, schedule,  associated semester, location (campus and room/online platform), category, capacity, registration period, cancellation deadline, waiting list availability, participation requirements (student's year and faculty), specialized topic (A, B, or Neither), and applicable score criteria before publication. | R | BR `Activity`/publish constraint; UC-18; V Feature 5 |
| BR-ACT-03 | An activity's schedule must contain valid time intervals, with each session's start time preceding its end time. | E | BR Explicit constraints; UC-18 |
| BR-ACT-04 | An activity's registration opening time must precede its closing time. | E | BR Explicit constraints; UC-10/18 |
| BR-ACT-05 | An activity may have either limited or unlimited capacity. If a limit is specified, it must be positive and comply with applicable university policies. | E | BR Explicit constraints; UC-10/18 |
| BR-ACT-06 | Activities must follow these valid status transitions: Draft → Published → Ongoing → Completed, with cancellation allowed from Draft, Published, or Ongoing. Completed and Cancelled are terminal states. All other transitions, such as Draft → Ongoing, Published → Completed, or Ongoing → Published, are prohibited.| R | BR `Activity.status`; V NFR-USA-12; UC-18 A7 |
| BR-ACT-07 | Only activities currently visible to the student may appear as available discovery results; hidden, cancelled, or unavailable activities must not be presented as registrable. | N | UC-04 A6; UC-10 A2 |
| BR-ACT-08 | Discovery must support filtering by faculty, date, location (campus), specialized topic (A, B), training-score criteria, and registration status, with current activity details shown to the student. | N | V Feature 3; UC-04 |
| BR-ACT-09 | A student may follow an accessible activity without registering for it; following an activity must not reserve capacity or create a registration. | N | V Feature 3/Workflow 1; UC-05 A6 |
| BR-ACT-10 | A student may unfollow a previously followed activity; the system must not create duplicate active follow relationships. | N | UC-05 A1/A2 |
| BR-ACT-11 | An assigned Activity Manager may publish announcements only for activities within their management scope. | R | BR `ActivityAnnouncement`; UC-19 |
| BR-ACT-12 | Relevant updates and announcements to published activities must trigger notification handling for affected followers and registrants. | N | UC-18 A9; UC-19; UC-17 |
| BR-ACT-13 | When an activity's capacity is reduced below its confirmed participant count, the excess most-recently registered confirmed participants must be moved to the front of the waiting list (if enabled) and notified. | N | UC-18 A8 |
| BR-ACT-14 | For activity with multiple sessions, Activity Managers must define the schedule, capacity, location of each session and the minimum number of sessions students must attend to qualify for training scores. Individual sessions may also be marked mandatory (`ActivitySchedule.is_mandatory`), requiring attendance in addition to the minimum count. The total number of sessions is determined by the scheduled sessions, and the minimum required sessions must be between 1 and the total. If the number of sessions changes, the minimum attendance requirement must be revalidated and adjusted if necessary. |  |  |
| BR-ACT-15 | All published activity announcements must be displayed on the corresponding activity's detail page. | N | V Feature 5; UC-19 |
| BR-ACT-16 | An activity may span a maximum of two consecutive semesters, but its training scores must be awarded in only one designated semester. | N | Proposed |
| BR-ACT-17 | Activities may take place within a single day or span multiple days. |  |  |
| BR-ACT-18 | Each scheduled session must specify whether it is online, offline, or hybrid. Online sessions must provide an access link, offline sessions must provide a physical location, and hybrid sessions must provide both. |  |  |
| BR-ACT-19 | A session can only have one location, schedule, capacity. |  |  |
| BR-ACT-23 | Activities with flexible participation windows must specify their start time, end time, participation requirements, and applicable location or online access information. |  |  |
| BR-ACT-24 | An approved historical binding determines required base credit, participation-only or deferred outcomes. Required base uses the designated scoring semester and approved activity rule. | | |

### 2.3 Registration, cancellation, and waiting lists

| ID | Business rule | Origin | Source |
| --- | --- | --- | --- |
| BR-REG-01 | Only an authorized student may submit a registration for an activity that currently allows registration. | E | BR Semantic constraints; UC-10 |
| BR-REG-02 | Registration must be disabled before the permitted registration window opens, after its closing deadline, when required eligibility is not met, the activity has reached full capacity, or when the activity's status is Cancelled. | R | BR Semantic constraints; UC-10 A2/A3 |
| BR-REG-03 | A student must not have more than one active registration or waiting-list entry for the same activity; the storage model may preserve earlier closed attempts. | R | BR registration uniqueness; UC-10 A4; UC-13 A4 |
| BR-REG-05 | A confirmed registration must not be recorded if doing so would exceed the activity's available capacity, including under concurrent requests. | E | BR capacity/serialization constraints; V NFR-SCA-PHY-03; UC-10 A8 |
| BR-REG-07 | Waiting-list entries must be unique for each student and activity and processed in strict first-in, first-out (FIFO) order, without skipping or double promotion. | R | BR waiting-list assumption; V NFR-REL-02; UC-13/14 |
| BR-REG-08 | When a reserved place is released, the system must process applicable waiting-list promotion automatically, revalidating eligibility and preserving strict FIFO among eligible waiting entries. | R | BR serialized promotion; V Workflow 1; UC-11 A7; UC-13 |
| BR-REG-09 | Students register for an activity as a whole rather than individual sessions. For activities with selectable sessions, their selected sessions must be associated with the activity registration.|  |  |
| BR-REG-10 | A manager may inspect waiting-list entries but must not bypass FIFO order unless the team approves an explicit override policy. | N | UC-14 A9; V NFR-REL-02 |
| BR-REG-11 | Students may cancel a registration only while cancellation is permitted and only for their own registration. | E | BR cancellation constraints; UC-11 |
| BR-REG-12 | Cancelling a confirmed registration must release its capacity and initiate waiting-list handling without leaving an inconsistent registration or seat count. | R | BR transaction constraints; UC-11; V NFR-REL-01/02 |
| BR-REG-13 | A student may leave a waiting list without affecting confirmed participants or unrelated queue entries. | N | UC-13 A7 |
| BR-REG-14 | Schedule conflicts must produce a warning before registration is finalized; the student may proceed or cancel rather than being automatically rejected. | R | BR schedule-conflict constraint; V Workflow 1; UC-10 A6 |
| BR-REG-15 | Cancellation, capacity changes, and waiting-list promotion must preserve seat counts and queue consistency under concurrent operations. | R | BR serialized updates; V NFR-REL-01/02; UC-10/11/14/18 |
| BR-REG-16 | Students must be able to view their current registration state. | N | UC-12 |
| BR-REG-17 | Confirmed activities must appear in the student's personal calendar, displaying their selected sessions or flexible participation windows as applicable. Waitlisted and followed activities may also appear but must be clearly distinguished from confirmed activities. | N | UC-10/15 |
| BR-REG-18 | The waiting list feature is enabled only when the Activity Manager explicitly allows it for an activity. |  |  |
| BR-REG-19 | The default registration cancellation deadline is 72 hours before the activity starts. Activity Managers may configure this deadline, but it must not be later than the activity's start time. If the activity's start time changes, the cancellation deadline must be recalculated accordingly. |  |  |
| BR-REG-20 | A registration can have three statuses: Confirmed, Waitlisted, or Cancelled. Waitlisted registrations become Confirmed when a spot becomes available, while Confirmed registrations may return to Waitlisted when capacity is reduced or become Cancelled when the student cancels. Leaving the waiting list simply removes the entry without creating a Cancelled status. |  |  |
| BR-REG-21 | When registering for an activity with multiple selectable sessions, students must select at least one session. The system must warn them if the number of selected sessions is below the minimum required to qualify for training scores. |  |  |
| BR-REG-22 | Students must register individually for activities involving team participation. Team formation and membership management are handled by Activity Managers outside the system using external tools. |  |  |
| BR-REG-24 | When a session has a separate capacity limit, the system must prevent confirmed selections from exceeding that limit and inform students of available alternatives. |  |  |
| BR-REG-25 | Authorized Activity Managers may modify the registration lists of activities within their management scope. All changes must comply with applicable registration, eligibility, capacity, and waiting-list rules, be recorded in an audit history, and trigger notifications to affected students. |  |  |
| BR-REG-26 | Waiting lists are only available for activities with exactly one scheduled session. Activities with multiple sessions is not eligible for waiting lists. |  |  |

### 2.4 Attendance and verified participation

| ID | Business rule | Origin | Source |
| --- | --- | --- | --- |
| BR-PAR-01 | Only an Activity Manager with live attendance authority in the activity's management scope may access UC-21 data and actions. The queue shows scoped Completed activities ordered by actual completion before pagination. | R | UC-21 |
| BR-PAR-02 | Each Attendance List belongs to one configured session. Its attendees must have a Confirmed registration linked to that session and activity. Validate live scope and links on save. Apply the same rule to all scheduling types. | E | UC-21 |
| BR-PAR-03 | A session without a saved list is Missing. A draft cannot change it. A saved list may contain zero attendees. Legacy attendance rows alone do not establish a saved list. | N | UC-21 |
| BR-PAR-04 | CSV and XLSX uploads use student numbers for reviewed Create, Add, Remove and Replace. Show duplicate, invalid and inapplicable rows. Empty or invalid-only files cannot clear attendance. | N | UC-21 |
| BR-PAR-05 | Record attendance only after Completed. Managers can edit attendee-only drafts and explicitly confirm destructive changes. Deleting an entire list is manual. Removing attendance preserves registration. | N | UC-21 |
| BR-PAR-06 | Only successfully confirmed participation may authorize participation-derived training credit. Attendance saves leave official results and credit in force. | E | UC-21 |
| BR-PAR-07 | Internal verified Participation belongs to a Confirmed registration for the same student and activity. UC-21 eligibility uses the configured minimum of distinct valid attended sessions. | R | UC-21 |
| BR-PAR-08 | Post-verification attendance edits leave official results and credit in force until reconfirmation. Require a reason for destructive changes affecting verified results. Audit committed attendance deltas and result/credit reconciliation through shared AuditLog. | N | UC-21 |
| BR-PAR-09 | Students may view their own history by semester and activity. Once a confirmed version exists, its official outcome and evidence govern student history until a newer result is confirmed. | N | UC-23 |
| BR-PAR-10 | All configured sessions need a saved list, including valid empty lists, before a new result may be proposed or confirmed. Unavailable session or qualifying-registration evidence blocks generation. | N | UC-21 |
| BR-PAR-11 | Explicit confirmation and reconfirmation publish immutable versions and reconcile Participation and required base credit atomically. Preserve prior versions, valid independent credit and compatible adjustments. Exact retries and unchanged evidence add zero effects. Additional Awards have independent reviewed revisions. | N | UC-21 |
| BR-PAR-12 | Initial verification is due 120 elapsed hours after the actual Completed transition, inclusive. Allow and audit late initial confirmation. Reconfirmation creates no new deadline or notices. | N | UC-21 |
| BR-PAR-13 | Export only the latest official version as PDF. Export stays available during Pending Reconfirmation, including after deletion of a saved list. | N | UC-21 |

### 2.5 Training scores, historical rules, and adjustments

| ID | Business rule | Origin | Source |
| --- | --- | --- | --- |
| BR-SCO-01 | Ordinary internal base credit requires verified participation and an approved activity rule. Separate activity awards require qualifying rule evidence. Independently approved internal Appeal credit requires the Function 10 contract. | E | BR `TrainingScore` constraints; UC-22 |
| BR-SCO-02 | Recognition-based score credit may be awarded only following approval of the corresponding recognition request. | E | BR `Recognition`/`TrainingScore`; UC-25/28 |
| BR-SCO-03 | An award identifies its source, scoring semester and approved policy rule. Status or zero without a published rule identifies the logical assessment group. | E | BR `TrainingScore`; UC-22/24 |
| BR-SCO-04 | Internal awards use the designated activity semester and approved policy binding. Recognition retains its owner-approved target semester and criterion. | E | BR `TrainingScore` semantic constraints; UC-24/28 |
| BR-SCO-05 | Preserve one Student + Activity base claim. Block duplicate effective awards using policy-defined entitlements and owner-approved cross-source identity. | E | BR training-score uniqueness constraints; V NFR-REL-03 |
| BR-SCO-06 | Use operation-specific authority for activity credit and faculty-scoped non-activity entries. The Requests owner governs Appeal resolutions. | R | BR score-adjustment authorization; UC-22/28 |
| BR-SCO-07 | Apply the historical policy, interpretation, ranges and limits. New numeric entries use integers. | R | BR criterion/max-point constraints; UC-22 A4/A6; UC-30 |
| BR-SCO-08 | UC-24 includes authorized effective credit, deductions and compatible approved adjustments once. Pending or unverified input confers no credit. Withhold affected totals for unresolved integrity. | N | V NFR-REL-03; UC-24 |
| BR-SCO-09 | Approved appeals must be reflected in the appropriate participation/score records and the recalculated totals without granting the same credit twice. | R | BR score/recognition model; UC-22 A8; UC-24 A3; UC-28 |
| BR-SCO-10 | Every score adjustment must preserve its actor, reason, change time, and before/after values in an audit record. | E | BR `ScoreChange`; V NFR-SEC-06; UC-22 |
| BR-SCO-11 | A previously missing score may be created upon an authorized request decision; the system must not require an existing `TrainingScore` record to resolve a missing-score case. | N | UC-26 A1; UC-28 A9; UC-24 A3 |
| BR-SCO-12 | Earlier semesters retain their approved policy and interpretation and historical result provenance across prospective changes. | R | BR criterion immutability; V NFR-SCA-INT-05; UC-22 A6; UC-24 A4; UC-30 |
| BR-SCO-13 | Configuration changes must identify their affected/effective semesters and preserve historical scoring rules; weights and score ranges must be supported where the policy defines them. | N | V NFR-MAI-07; UC-30 Basic Flow/A5/A10 |
| BR-SCO-14 | Changes to criteria, weights, or score ranges must be applicable to the selected semesters within one day, while preserving rules for unaffected historical semesters. | N | V NFR-MAI-07; UC-30 |
| BR-SCO-15 | Credit for a prior activity granted through recognition must not duplicate credit already issued to the same student for that same activity and criterion. | E | BR recognition anti-duplication constraint; V NFR-REL-03 |
| BR-SCO-16 | Only authorized Student Affairs Office Managers may issue UC-22 deductions in their assigned faculty scope. Record the rule, points and responsible Manager with audit provenance. |  |  |
| BR-SCO-17 | Only authorized Student Affairs Office Managers may issue UC-22 awards in their assigned faculty scope. Record a stable occurrence or logical assessment, applicable rule or status and submission provenance. |  |  |
| BR-SCO-18 | Under the active handbook policy (`hcmus-1028-2020-handbook-v1`, Decision 1028/QĐ-KHTN-CTSV), bound five positive categories at 0 and 30, 20, 25, 25, and 30 respectively, add uncapped signed Category 6 deductions (including rule 6.4: `-20` incomplete civic orientation attendance, `-10` missing/failed assessment), and clamp the final semester total to `[0, 100]`. Legacy `hcmus-1028-2020-v1` (caps `20, 25, 20, 25, 10, 20`) applies only to historical bindings. Classify separately. |  |  |
| BR-SCO-19 | Approved activity configuration distinguishes required base credit, participation without numeric credit and deferred outcomes. Fixed amounts follow the historical rule. Responsible Managers choose integers where a rule permits a reviewed value. |  |  |
| BR-SCO-20 | Preserve valid signed source values. Apply eligibility, exclusivity, supplementary groups, policy limits, category bounds and orientation override at evaluation. Keep immutable correction and revocation history. |  |  |
| BR-SCO-21 | New scoring policies must take effect no earlier than the start of the next semester. They must not be applied retroactively or alter scores calculated under previous policies. |  |  |

### 2.6 Recognition requests and appeals

| ID | Business rule | Origin | Source |
| --- | --- | --- | --- |
| BR-REQ-01 | Students may request recognition of qualifying participation in activities held inside or outside the university, supported by evidence. | R | BR `Appeal`/`Recognition`; V Feature 9; UC-25 |
| BR-REQ-02 | A recognition submission must include the activity's description, its internal/external classification, category, and supporting evidence; a proposed scoring criterion may be optional at submission. | N | UC-25 Basic Flow step 3 |
| BR-REQ-03 | Recognition requests must be assigned to an authorized Activity Manager in the Student Affairs Office; if none is available, the request must remain pending assignment. | R | BR reviewer model; V Workflow 2 note; UC-25 A5; UC-28 |
| BR-REQ-04 | Appeals about a specific activity's participation or training score must be assigned to the Activity Manager responsible for that activity; an appeal without an available responsible manager must remain pending assignment. | R | BR reviewer model; V Workflow 2 note; UC-26 A7; UC-28 |
| BR-REQ-05 | A student may appeal an incorrect or missing participation record or training score for an identifiable activity. A missing record must not require a nonexistent record ID. | R | BR `Appeal` FK constraints; UC-26 A1 |
| BR-REQ-06 | Students may submit appeals only within the applicable appeal submission period and only for their own relevant activity/records. | R | BR ownership; UC-26 A3/A5; V NFR-USA-06 |
| BR-REQ-07 | Recognition requests and appeals must have valid supporting evidence. Uploaded evidence must be PDF, JPG, or PNG and respect the specified 10 MB limit. | R | BR `AppealEvidence`; V NFR-SEC-07; UC-25/26 |
| BR-REQ-08 | Evidence must be accessible only to the submitting student and staff specifically authorized to handle the request. | N | V NFR-SEC-07; UC-27/28 |
| BR-REQ-09 | The request lifecycle must support **Pending Assignment**, **Pending Review**, **Under Review**, **Additional Information Required**, **Approved**, **Rejected**, and **Withdrawn**. | R | BR `Appeal.status`; UC-27 A2; UC-28 |
| BR-REQ-10 | Students may view the status, evidence, and staff responses for their own requests; they may edit or withdraw an unresolved request, with recorded change history. | N | UC-27 A7/A9; UC-25/26 postconditions |
| BR-REQ-11 | Students must not edit or withdraw requests that are Approved, Rejected, or Withdrawn. | N | UC-27 A10 |
| BR-REQ-12 | When a manager requests additional information, the student must be able to update and resubmit the existing request rather than needing a new request. | N | UC-27 A8; UC-28 alternative information flow |
| BR-REQ-13 | Only the manager assigned to and authorized for a request may review evidence and approve or reject it. | R | BR appeal-review permission; V Workflow 2 note; UC-28 A2/A8 |
| BR-REQ-14 | A manager must not approve a request when evidence, references, scoring rules, assignment, or permission validation fails. | N | UC-28 A6–A8 |
| BR-REQ-15 | Approved recognition requests must create the appropriate verified recognition and score result; approved corrections must create or update the appropriate participation/score records. Rejected requests must not add score credit. | R | BR `Recognition`/`ScoreChange`; UC-28 Basic Flow/A4 |
| BR-REQ-16 | A final request decision must record the reviewer, decision, time, and response/reason where required, with an audit history of changes. | R | BR resolved-appeal constraints; V NFR-SEC-06; UC-27/28 |
| BR-REQ-17 | Finalizing a request and applying all associated participation, recognition, score, and required audit changes must succeed or fail together. A request must never be Approved while its mandatory score/record updates are incomplete. | N | UC-28 A9; V NFR-REL-01/03 |
| BR-REQ-18 | A potentially duplicate recognition request may be accepted for review, but an identified duplicate must be rejected rather than granting duplicate credit. | N | UC-25 A4; V NFR-REL-03 |
| BR-REQ-19 | An approved recognition must be credited to the student who submitted the underlying recognition request, not to another student. | E | BR `Recognition` identity constraint; UC-25/28; V NFR-SEC-04 |
| BR-REQ-20 | An appeal submission must identify the related activity and the disputed participation record or training score (if available), issue's description, and include supporting evidence. |  |  |

### 2.7 Notifications and external services

| ID | Business rule | Origin | Source |
| --- | --- | --- | --- |
| BR-NOT-01 | Students with Confirmed registrations must receive notifications about upcoming activities (3 days before the start time), activity changes, cancellation deadlines, and activity announcements. Eligible unregistered students also receive a 72-hour closing-soon reminder for published/ongoing activities with mandatory sessions. | R | BR `Notification`; V Feature 8; UC-17/19 |
| BR-NOT-02 | Notification recipients must be selected using the relevant follow, registration, waiting-list, or request relationship; unrelated students must not receive private updates. | N | UC-17 A1/A2; V NFR-SEC-04 |
| BR-NOT-03 | Students and managers must be able to read in-app notifications and have their read/unread state maintained. | R | BR `Notification`; UC-17 Basic Flow |
| BR-NOT-04 | When an applicable notification is sent by email, delivery must be handled through an external email service in addition to the in-app notification. | N | V NFR-COM-05; UC-17 |
| BR-NOT-05 | Email delivery failure must not roll back a completed registration, request decision, or other successful business transaction; failed deliveries must be retried or reported separately. | N | V NFR-REL-04; UC-10 A10; UC-17 A3; UC-28 A10 |
| BR-NOT-06 | The University Services Hub must expose configured external university links, not synchronize student records or transactions with those platforms. | E | BR `ServiceLink`/working assumptions; V §4.1/Feature 11; UC-07 |
| BR-NOT-07 | The AI Student Assistant may use only information that the requesting student is authorized to access; its responses and recommendations must not change registrations, participation records, or scores. | R | BR AI working assumption; V NFR-SEC-10; UC-06 |
| BR-NOT-08 | Students on the Waiting List must receive notifications about waiting-list promotions. | R | V Feature 8; UC-13/17/19 |
| BR-NOT-09 | Activity Managers must receive notifications when recognition requests or appeals are assigned to them. | N | UC-25/26/28 |
| BR-NOT-10 | Activity Managers must receive notifications when assigned requests are updated, resubmitted, or withdrawn by students. | N | UC-27/28 |
| BR-NOT-11 | Send the responsible Manager a deduplicated reminder 24 hours before the initial UC-21 verification deadline while the obligation is open. | N | UC-17/21 |
| BR-NOT-12 | Students must receive notifications when their recognition requests or appeals are submitted, approved, rejected, or require additional information. | N | UC-25/26/27/28 |
| BR-NOT-13 | Send the responsible Manager a deduplicated overdue notice strictly after the initial UC-21 deadline while the obligation is open. The first official confirmation ends the obligation. | N | UC-17/21 |

### 2.8 Calendar
| BR-CAL-01 | Each selected session must be displayed according to its actual start and end times, including sessions spanning multiple days. Separate sessions must not be represented as one continuous event. |  |  |
| BR-CAL-02 | Calendar entries must display the activity title, schedule and applicable physical location or online access information. |  |  |
| BR-CAL-03 | When a registered session is rescheduled, relocated, or cancelled, the student's in-app calendar must be updated accordingly. |  |  |
| BR-CAL-04 | Calendar exports must contain the latest eligible session information at the time of export. |  |  |

### 2.9 Administration, data exchange, reports, and record integrity

| ID | Business rule | Origin | Source |
| --- | --- | --- | --- |
| BR-ADM-01 | Only authorized administrators may configure system-wide settings, including training-score criteria, scoring policies, activity categories, academic information, organizations, roles and permissions, and university service links. (see appendix for more information) | E | BR administrative constraints; UC-30; V Feature 10 |
| BR-ADM-02 | Criteria/category changes must be validated against active records and historical results; changes that would overwrite historical scoring rules or delete categories used by activities must be rejected. | N | UC-30 A5/A6 |
| BR-ADM-03 | Administrative role/permission and configuration changes must be recorded with who changed what, when, and before/after values. | N | V NFR-SEC-06; UC-29/30 |
| BR-ADM-04 | CSV/XLSX imports for supported student/account, activity, attendance, and configuration workflows must validate input and report rejected or unmatched rows with reasons; invalid rows must not silently corrupt stored records. | N | V NFR-COM-04; UC-18/21/29/30 |
| BR-ADM-05 | Activity Managers may view activity/department reports only within their authorized scope; University Administrators may view authorized system-wide activity, registration, and score statistics. | R | BR actor permissions; UC-20/31 |
| BR-ADM-06 | Students must be able to export eligible personal calendar entries as an `.ics` file; this does not modify external calendar systems. | N | V NFR-COM-03; UC-16 |
| BR-ADM-07 | Supported activity/participation reports must be exportable as PDF documents. | N | V NFR-COM-02; UC-20/21 |
| BR-ADM-08 | Historical registration, attendance, participation, training-score, request, and score-change records must not be lost through unintended deletion of related records. | E | BR Explicit constraints; V NFR-SCA-PHY-04 |
| BR-ADM-09 | Every score adjustment, request decision, and system-setting modification must have an audit record protected from modification by ordinary users. | R | BR `ScoreChange`; V NFR-SEC-06 |
| BR-ADM-10 | All registration, cancellation, and request-resolution operations must preserve consistency: an operation either commits all required related records or none of them. | R | BR transactional constraints; V NFR-REL-01; UC-11/28 |
| BR-ADM-11 | Administrators must assign Student Affairs Office Managers to specific faculties. Each Manager may be responsible for one or more faculties. Activity recognition requests must be assigned to an authorized Manager responsible for the submitting student's faculty. If no eligible Manager is available, the request remains Pending Assignment. |  |  |
| BR-ADM-12 | A user may have only one role per account. Users who need multiple roles, such as Student, Activity Manager, or University Administrator, must use separate accounts for each role. Each account must be assigned its role by an authorized Administrator and grant only the permissions associated with that role. |  |  |

### 2.10 Dashboard
| ID | Business Rule | Action |
|---|---|---|
| BR-OVR-01 | The dashboard must display information relevant to the user's assigned roles and permissions.|  |  |
| BR-OVR-02 | Students may view summaries of their upcoming registered activities, registration statuses, training scores, and submitted requests. All displayed information must belong to the authenticated student. |  |  |
| BR-OVR-03 | Activity Managers may view summaries of activities within their management scope, including registration statistics, upcoming activities, and pending or overdue participation verifications. |  |  |
| BR-OVR-04 | University Administrators may view system-wide summaries of activities, registrations, participation, and training scores, subject to their assigned permissions. |  |  |
| BR-OVR-05 | Dashboard statistics must accurately reflect the underlying records and their current statuses. Cancelled registrations must not be counted as confirmed participants, and unverified participation must not contribute to awarded training scores. |  |  |
| BR-OVR-06 | Dashboard information must reflect the selected semester or reporting period, where applicable. |  |  |

## Appendix 
### System Administration Configuration
| Configuration | Description | Reference |
|---|---|---|
| **Training-Score Criteria** | Manage evaluation criteria, maximum scores, weights, and score ranges where applicable. | UC-30; Vision Feature 10 |
| **Scoring Policies** | Manage scoring rule versions and their applicable semesters while preserving historical scoring rules. | UC-30; NFR-SCA-INT-05 |
| **Activity Categories** | Manage the categories used to classify extracurricular activities. | UC-30 |
| **Academic Information** | Manage faculties, semesters, and academic years. | Business Requirements v1.2.0 |
| **Organizations** | Manage clubs, faculties, departments, and other activity-organizing units. | Business Requirements v1.2.0 |
| **Roles & Permissions** | Manage user roles, access permissions, and role assignments. | UC-29 |
| **University Service Links** | Manage external links to university services such as Moodle, Student Portal, and the university library. | Vision Feature 11 |
| **Specialized Topics** | Manage specialized topic classifications, such as Topic A and Topic B. | Proposed |
| **System-wide Policies** | Configure default policies, such as registration cancellation deadlines, participation verification deadlines, and notification schedules. | Proposed |

### Activity Categories
| ID | Category | Description | Example Activities |
|---|---|---|---|
| CAT-01 | Academic & Research | Activities related to academic learning, research, and knowledge development. | Academic competitions, research seminars, workshops |
| CAT-02 | Career & Professional Development | Activities that support career exploration and professional preparation. | Career fairs, company visits, internship workshops |
| CAT-03 | Volunteering & Community Service | Activities that contribute to the community and promote social responsibility. | Charity events, blood donation, environmental campaigns |
| CAT-04 | Culture & Arts | Activities that promote cultural awareness, creativity, and artistic expression. | Music performances, cultural festivals, art exhibitions |
| CAT-05 | Sports & Wellness | Activities that encourage physical fitness, health, and well-being. | Sports tournaments, fitness events, wellness workshops |
| CAT-06 | Leadership & Soft Skills | Activities that develop leadership, communication, teamwork, and interpersonal skills. | Leadership training, public speaking, teamwork workshops |
| CAT-07 | Clubs & Student Engagement | Activities that promote student participation, networking, and campus engagement. | Club recruitment, student networking events, club gatherings |
| CAT-08 | Civic & Social Awareness | Activities that raise awareness of civic responsibilities, social issues, and university values. | Legal awareness workshops, civic education events |
