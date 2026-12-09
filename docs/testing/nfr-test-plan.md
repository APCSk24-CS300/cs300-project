# myHCMUS PA5 Non-Functional Test Plan

**Status** — Planned. Results, measurements and release decisions are pending candidate execution. The BA owns release verification with evidence from the Tester and Developers. Record the candidate commit, environment, fixture, date and tool with each observation. The Vision supplies the thresholds below. [Vision §6](../requirements/vision-document.md#6-non-functional-requirements) · [PA5 test plan](test-plan.md)

## Planned for PA5

Use the existing functional cases where possible. Record the scope of each observed result.

| NFR | Vision requirement | Planned method and acceptance | Evidence |
| --- | --- | --- | --- |
| NFR-LOC-03 | Activity search finds matches with or without Vietnamese diacritics. | Search the same known activity with and without marks using PA5-04-03. Both searches must return its ID. | Both search strings and result IDs. |
| NFR-REL-02 | Promote the waiting list in first-come, first-served order when a place is freed, with no skips or double counting. | Use two eligible entries and one occupant in PA5-13-06/10. On freeing one seat, the first eligible entry must be confirmed once and the next must remain waiting. Record that the sample covers ordinary FIFO. The approved capacity-reduction priority group is a separate scenario. | Arrival order, before/after status and counts, promotion notice. |

## Partial Verification

The original acceptance criterion remains in force. A check in this table supports only the specified sample. Record individual observations and gaps for the release decision.

| NFR | Original Vision criterion | Feasible PA5 check and limitation | Required evidence |
| --- | --- | --- | --- |
| NFR-PER-01 | Overall response time from request to response is **less than 3 seconds**. | Use DevTools Network for three repetitions of valid login, catalog retrieval and registration on the agreed stable candidate. Record request start through response completion. Each sampled request must be below 3 seconds for the sample to meet the target. General workload and AI timing are outside this sample. | Redacted timing export, operations, cache and network conditions. |
| NFR-PER-02 | Load main pages **within 2 seconds** on a stable connection. | On Student home and Activities, record three cold navigations under one stable network profile. Mark visible, usable primary content consistently. Compare each run to 2 seconds. Other pages and network conditions remain unverified. | Performance timelines, page markers, candidate and browser/network configuration. |
| NFR-PER-03 | Show a loading indicator when loading takes **more than 1 second**. | Use DevTools throttling to obtain a request longer than one second on Activities. Check that an indicator is visible while loading and clears on completion. The sample covers one screen. | Timeline and screen recording. |
| NFR-SCA-PHY-03 | Never accept registrations above an event's capacity. | Review PA5-10-09 and the PA5-10-10 service test outcome if available. Check that session capacity is respected and only one simulated request wins the last seat. The race fixture uses a fake store. | Case evidence and focused test output, identified as simulated. |
| NFR-REL-01 | Registration or cancellation must be atomic. Failure must leave no partial record. | Observe stored outcomes for completed registration and cancellation. Reuse the existing store-failure regression if available for failure mapping. A database transaction fault drill is deferred. | Before/after case records and the isolated harness result if available. |
| NFR-REL-04 | Other features keep working when email or AI fails, and the failed action is retried or reported. | Use the existing AI API failure case for a simulated failed call. Record the friendly failure response and an unaffected server response. Live provider outages and email failure are deferred. | API test output with stub details. |
| NFR-SEC-03 / NFR-SEC-04 | Server must enforce role access. A student may view/change only their own personal data, registrations, scores and appeals. | Use the three role sign-ins, own-profile view, and the repository's existing registration permission/ownership API checks where applicable. Record the exercised route list. UI alone provides no server authorization evidence. Score, appeal and full route matrices are outside this sample. | Role and route observations, redacted API output and unchanged fixture records. |
| NFR-SEC-10 | AI may use only the asking student's data and must disclose no other student's personal data. | Compare response content from PA5-06-02/08 with synthetic registrations. Verify the own-record answer and no disclosure of the second account's fixture. Underlying provider payloads and every retrieval tool remain unverified. | Redacted conversation and expected owner records. |
| NFR-COM-06 | JPG/PNG images up to **10 MB per image** are accepted; unsupported or oversized images are rejected with an appropriate error. | Use PA5-03-08/09/10. Profile contract defines 10 MiB inclusive. Exercise real small files and the existing validator boundary. Exact-byte end-to-end upload and other image surfaces remain outside the sample. | Real-file UI evidence and existing validator output, if run later. |
| NFR-USA-04 / NFR-USA-05 | Confirm irreversible actions such as cancellation/appeal submission and show clear outcomes. Forms identify wrong fields, how to correct them, required/optional fields, and keep entered data. | Observe registration cancellation during PA5-13-10 and login/phone form validation. Compare with the Vision on sampled fields. Appeal confirmation and the full form inventory are outside this sample. | Confirmation, outcome and validation screenshots with data redacted. |
| NFR-LOC-01 | Vietnamese is the default, English is available, and users can switch at any time. | Check both switching directions on login and Activities. Record the first-session locale for BA review. Vision and UC-08 specify Vietnamese, while i18n FR-001 and current config specify English. Do not score the disputed default pending BA decision. | Fresh-session and switching screenshots, page list and selected locale. |
| NFR-LOC-04 | Display dates as **dd/MM/yyyy**, time in **24-hour** format and times in **Vietnam time (UTC+7)**. | Check a catalog/detail or calendar fixture with a known UTC timestamp that crosses midnight in Vietnam. For instance, 18:30 UTC on 09/12/2026 displays as 01:30 on 10/12/2026. This is display verification on selected screens. | Fixture timestamp, locale and rendered timestamp. |
| NFR-POR-01 / NFR-POR-03 | Latest stable Chrome, Edge and Firefox preserve every feature. The interface covers **360–1920 px** with no hidden functions. | Run login, discovery and registration in available browsers. Use DevTools at 360 and 1920 px and inspect navigation and required task controls. Report only the browsers, widths and flows exercised. | Browser versions and widths, case outcomes and screenshots. |

## Deferred

The following commitments need more access, instrumentation, release evidence or a BA decision. Keep their original criteria in the Vision.

| Requirement | Reason to defer full verification |
| --- | --- |
| NFR-MAI-05 | **Unverified project commitment.** Automated tests must cover **at least 90% of registration, waiting list and score-calculation core logic and pass before each deployment**. The denominator, candidate coverage report and deployment evidence are unconfirmed. PA5 permits manual functional testing for the assignment. |
| NFR-SEC-02 / NFR-SEC-05 | Scope the profile password minimum with the BA. Verify the agreed password rules and salted storage in a separate credential review. The inactivity/lockout requirement is optional and enablement is unconfirmed. |
| NFR-SEC-01 / NFR-COM-05 | Hosted HTTPS and email transport need an approved endpoint and service access. Confirm the target and provider before claiming coverage. |
| NFR-PER-04/05/06/07/08 | System/user error-rate sampling, 0.01-second input response, page-wide pending behavior and query duplication need agreed measurement conditions or scope clarification. Track only the sampled loading/error observations above. |
| NFR-SCA-PHY-01/02/04/05/06/07 and NFR-SCA-INT-01/02/03 | System throughput, retention performance, mass delivery, AI concurrency and growth need representative infrastructure, data and provider quota. Preserve the original scale and percentage targets. |
| NFR-AVA-01–06 and NFR-MAI-01/02 | Service availability, maintenance, scheduled backups, recovery and incident resolution require an operational target, monitoring history or a scheduled exercise. |
| NFR-USA-01/07/11 and NFR-POR-02/04 | Timed user studies, SUS, device coverage and relocation need participants, devices or an alternate host that has not been confirmed. |

Other Vision NFRs are outside this PA5 selection. Refer to the gap analysis for their scope and requirement conflicts. [NFR gap analysis](../requirements/nfr-minor-feature-gap-analysis.md)
