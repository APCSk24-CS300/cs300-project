
#### UC-25 - Submit activity recognition request

| **Use case: Submit activity recognition request** |
| :--- |
| **Use-case name and ID:**<br>Submit activity recognition request - UC-25 |
| **Actor(s):**<br>Student |
| **Description:**<br>Submit, edit, or withdraw requests for recognition of participation in activities held outside the university, with supporting evidence. |
| **Preconditions:**<br>Student is authenticated; Requests System is available; applicable submission requirements can be displayed. |
| **Basic flow (main success scenario):**<br>1. Student opens **Requests** and selects **Activity Recognition**.<br>2. System displays the recognition request form and evidence-upload requirements.<br>3. Student enters activity details (including subject and body), selects an activity category, optionally selects the applicable training-score criterion, and attaches supporting evidence.<br>4. Student reviews the submission and confirms.<br>5. System checks required information, evidence type/size, permission and any applicable submission window.<br>6. System creates the request and assigns it to an authorized Student Affairs Office Manager whose assigned faculties include the submitting student's faculty, or leaves it Pending Assignment if none is available.<br>7. System shows the submitted request and tracking status. |
| **Alternative flows:**<br>A1 - Step 3: Student cancels; no request is created.<br>A2 - Step 5: Required activity details or evidence are missing; system shows errors and preserves entries.<br>A3 - Step 5: Evidence exceeds 10 MB or is not PDF/JPG/PNG; system rejects the file and explains the issue.<br>A4 - Step 5: A potentially duplicate (same student, same category) request is submitted; system allows it for review. If confirmed as a duplicate, the Manager rejects the request and notifies the student.<br>A5 - Step 6: No authorized manager is available; the request remains pending assignment until an authorized Manager becomes available.<br>A6 - Step 6: Upload/database save fails; system prevents incomplete submissions and allows retry.<br>A7 - Step 7: Submission notification fails; system retains the request and retries notification independently.|
| **Postconditions:**<br>A recognition request is submitted, updated, or withdrawn according to the student's actions. All changes are recorded, and no incomplete request is created. |
| **Special requirements:**<br>Vision 5.9/Workflow 2/assignment note; NFR-SEC-07 (PDF/JPG/PNG, <=10 MB), SEC-04, SEC-06, USA-05. Request modifications and withdrawals must maintain audit history. |


#### UC-26 - Appeal participation record or score

| **Use case: Appeal participation record or score** |
| :--- |
| **Use-case name and ID:**<br>Appeal participation record or score - UC-26 |
| **Actor(s):**<br>Student |
| **Description:**<br>Submit, edit, or withdraw evidence-backed appeals concerning missing activity-based training scores. |
| **Preconditions:**<br>Student is authenticated; the relevant activity can be identified; the appeal period permits submission. |
| **Basic flow (main success scenario):**<br>1. Student opens **Requests** and selects **Score Appeal**.<br>2. System shows the student's registered activities for the selected semester.<br>3. Student selects the related activity for an activity-based appeal.<br>4. System identifies the responsible Activity Manager for activity-based appeals.<br>5. Student reviews and confirms submission.<br>6. System validates the appeal period, record ownership (if applicable), selected activity, required details, and supporting evidence.<br>7. System creates the appeal and assigns it to the responsible Activity Manager.<br>8. System shows submitted status and enables subsequent tracking. |
| **Alternative flows:**<br>A1 - Step 3: Student cancels; no appeal is created.<br>A2 - Step 6: Submission is outside the appeal period; system denies the request with an explanation.<br>A4 - Step 6: Missing explanation/evidence, unsupported file type or evidence exceeds 10 MB; system shows validation errors and preserves entered data.<br>A6 - Step 6: Identical appeal (same activity, score criterion, semester) is already pending or resolved; system shows the existing request or applies the agreed duplicate policy.<br>A7 - Step 7: No authorized Manager is available for the selected activity; system keeps the appeal pending assignment rather than assigning it to an unrelated Manager.<br>A8 - Step 7: Upload/save fails; system prevents incomplete submissions.<br>A9 - Step 8: Notification channel is unavailable; system retains the appeal and handles notification independently.<br> |
| **Postconditions:**<br>An appeal is submitted, updated, or withdrawn according to the student's actions. All changes are recorded, and no incomplete appeal is created. |
| **Special requirements:**<br>Vision 5.9/Workflow 2/assignment note; NFR-USA-04, USA-06, SEC-04, SEC-07, SEC-06. Appeal modifications and withdrawals must maintain audit history. |

#### UC-33 - Appeal non-activity training score

| **Use case: Appeal non-activity training score** |
| :--- |
| **Use-case name and ID:**<br>Appeal non-activity training score - UC-33 |
| **Actor(s):**<br>Student |
| **Description:**<br>Submit, edit, or withdraw evidence-backed appeals concerning non-activity training scores. |
| **Preconditions:**<br>Student is authenticated; the relevant scoring criterion can be identified; the appeal period permits submission. |
| **Basic flow (main success scenario):**<br>1. Student opens **Requests** and selects **Score Appeal**.<br>2. System shows the available non-activity scoring criteria for the selected semester.<br>3. Student selects the relevant scoring criterion for a non-activity appeal.<br>4. System identifies the authorized Student Affairs Manager for non-activity appeals.<br>5. Student reviews and confirms submission.<br>6. System validates the appeal period, record ownership (if applicable), selected scoring criterion, required details, and supporting evidence.<br>7. System creates the appeal and assigns it to the authorized Student Affairs Manager.<br>8. System shows submitted status and enables subsequent tracking. |
| **Alternative flows:**<br>A1 - Step 3: Student cancels; no appeal is created.<br>A2 - Step 6: Submission is outside the appeal period; system denies the request with an explanation.<br>A4 - Step 6: Missing explanation/evidence, unsupported file type or evidence exceeds 10 MB; system shows validation errors and preserves entered data.<br>A6 - Step 6: Identical appeal (same score criterion, semester) is already pending or resolved; system shows the existing request or applies the agreed duplicate policy.<br>A7 - Step 7: No authorized Manager is available for the selected scoring criterion; system keeps the appeal pending assignment rather than assigning it to an unrelated Manager.<br>A8 - Step 7: Upload/save fails; system prevents incomplete submissions.<br>A9 - Step 8: Notification channel is unavailable; system retains the appeal and handles notification independently.<br> |
| **Postconditions:**<br>An appeal is submitted, updated, or withdrawn according to the student's actions. All changes are recorded, and no incomplete appeal is created. |
| **Special requirements:**<br>Vision 5.9/Workflow 2/assignment note; NFR-USA-04, USA-06, SEC-04, SEC-07, SEC-06. Appeal modifications and withdrawals must maintain audit history. |

#### UC-27 - Manage submitted requests and appeals

| **Use case: Track submitted requests** |
| :--- |
| **Use-case name and ID:**<br>Track submitted requests - UC-27 |
| **Actor(s):**<br>Student |
| **Description:**<br>View, track, edit, or withdraw submitted recognition requests and appeals, including their statuses and staff responses. |
| **Preconditions:**<br>Student is authenticated and owns the relevant requests. |
| **Basic flow (main success scenario):**<br>1. Student opens **My Requests and Appeals**.<br>2. System retrieves the student's recognition requests and appeals.<br>3. System lists request type, semester, related activity and/or criterion, submission date, and current status.<br>4. Student selects a request.<br>5. System displays request/appeal details, supporting evidence, current status, staff responses, and available actions (**Edit** or **Withdraw**) based on request/appeal status. |
| **Alternative flows:**<br>A1 - Step 2: Student has no requests; system displays an empty state.<br>A2 - Step 3: Request is Pending Assignment, Pending Review, Under Review, Additional Information Required, Approved, Rejected, or Withdrawn; system displays its recorded status.<br>A3 - Step 5: No staff response is available; system displays the current status without a decision or reason.<br>A4 - Step 5: Uploaded evidence cannot be previewed; system displays file metadata and an appropriate error.<br>A5 - Step 2: Retrieval fails; system displays an error and allows retry.<br>A6 - Step 4: Student attempts to access another user's request/appeal; system denies access.<br>A7 - Step 5: Student selects **Edit** for an unresolved request/appeal; system allows editing and resubmission, validates changes, maintains edit history, and notifies the assigned Manager.<br>A8 - Step 5: Request requires additional information; system displays the Manager's note and allows the student to update and resubmit the existing request/appeal.<br>A9 - Step 5: Student selects **Withdraw** for an unresolved request/appeal; system requests confirmation, marks the request/appeal as **Withdrawn**, and notifies the assigned Manager.<br>A10 - Step 5: Student attempts to edit or withdraw an Approved, Rejected, or Withdrawn request/appeal; system disables these actions.<br>A11 - Step 5: Edit or withdrawal fails; system preserves the previous request/appeal state and allows retry. |
| **Postconditions:**<br>Student can view their requests and recorded statuses. Requests may be updated or withdrawn when permitted, with changes recorded in the audit history. |
| **Special requirements:**<br>Vision 5.9; NFR-SEC-04, NFR-SEC-07, NFR-SEC-06. Only request owners may view, edit, or withdraw their requests. Modifications and withdrawals must maintain audit history. |


#### UC-28 - Review and resolve requests

| **Use case: Review and resolve requests** |
| :--- |
| **Use-case name and ID:**<br>Review and resolve requests - UC-28 |
| **Actor(s):**<br>Activity Manager (assigned/authorized) |
| **Description:**<br>Review evidence, decide recognition or appeal requests, respond to the student and apply approved participation/score changes where authorized. |
| **Preconditions:**<br>Manager is authenticated; a request is assigned; Manager has permission for student's request faculty/activity. |
| **Basic flow (main success scenario):**<br>1. Manager opens **Assigned Requests**.<br>2. System displays requests within the Manager’s authorized assignment scope.<br>3. Manager selects a pending request and reviews its details, evidence and reported issue.<br>4. System exposes the relevant existing participation or score information where authorized.<br>5. Manager verifies the evidence, adds optional notes, and chooses Approve.<br>6. System checks decision rights, request status and affected record consistency.<br>7. System records approval and updates the related participation and score record or approved adjustment where applicable.<br>8. System records the decision, updates the request status, and notifies the student. |
| **Alternative flows:**<br>A1 - Step 2: No assigned requests; show an empty state.<br>A2 - Step 2: A recognition request or a non-activity appeal must be assigned to an authorized Student Affairs Office Manager for the submitting student's faculty; an activity appeal must be assigned to the responsible Activity Manager. Deny decisions outside the relevant authorization scope.<br>A3 - Step 3: Submitted evidence is insufficient; Manager requests additional information with a note. System notifies the student and allows them to edit and resubmit the existing request for review.<br>A4 - Step 5: Manager selects **Reject**; record rejection/reason without adding participation or score credit, and notify student.<br>A5 - Step 5: Manager exits without decision; request remains pending.<br>A6 - Step 6: Request has already been processed; prevent duplicate decision and show the current result.<br>A7 - Step 6: Invalid referenced activity/student, unverified evidence, or score rule conflict; block approval and explain.<br>A8 - Step 6: Manager lacks required permission or request assignment has changed; deny write action.<br>A9 - Step 7: Database update fails; transaction must not leave the request Approved while related score/record changes are incomplete.<br>A10 - Step 8: Email delivery fails; preserve the decision and in-app status, retry/report the notification separately. |
| **Postconditions:**<br>Request has an authorized recorded decision and, on approval, consistent related data; on rejection, no unintended score change. |
| **Special requirements:**<br>Vision 5.9 and Workflow 2 note; NFR-SEC-03, SEC-06 (audit), SEC-07, REL-03, REL-01 (transactional consistency), COM-05. |


