# Function 7 — Policy Reference Test Suite

**Date:** 7 December 2026 | **Baseline:** M6 `5075994` | **Target:** F1, F2, G, H, I

Independent expected-result reference, not executable tests or a new specification. Use with Resolution V2 and the M6 handoff. Do not reopen agreed decisions, create another evaluator, or implement external producers to satisfy this suite.

## 1. Sources and conventions

- **Guide:** `docs/assets/training-score-policy.md`, §§1–10 (supplied transcription, not independently authenticated university rulings).
- **Seed:** `src/supabase/migrations/20261205180400_training_policy_sections.sql`, policy `hcmus-1028-2020-v1`, all 74 seeded rule keys. Keys below identify the existing seed, not a requirement that a new interpretation must use identical keys.
- **V2:** `src/specs/001-participation-training-scores/function7-resolution-progress-report-v2.md`, Q01–Q13, P01–P08. P decisions are project interpretations.
- **M5:** `m5-source-handoff.md`, verified source gaps and migration differences. **M6:** Implementation Progress and Resolution Handoff, 7 December 2026, §§6–10; supersedes V2's candidate faculty-table proposal. Q08 is consumer-only, no producer tables.

Each row is an independently reset synthetic scenario unless steps are explicitly sequential. Assume authorized actor, applicable approved historical policy and valid eligibility/provenance unless the case tests their absence. Use controlled providers in isolated tests; never treat them as production authority. Other contributions are zero **for arithmetic fixtures only**: this does not assert a real missing assessment is confirmed zero. `raw` means signed eligible contributions before category clamps (and before occurrence limits when stated); `effective` means the currently countable amount. Pending/rejected/revoked rows and superseded events do not contribute. Exact error/status names, API shape, physical schema and choice of which capped occurrence is displayed as excluded are implementation decisions. Reject conflicting new writes or withhold affected authoritative results for conflicting stored data; do not silently choose a winner. Tests marked **OPEN** are diagnostic/owner gates, not mandatory numerical expectations or blockers to independent local implementation.

## 2. F1 — Rule-value oracle (all 74 seeded rules)

For each rule in the table, verify the listed signed point amount under its eligibility. For fixed rules, a mismatched supplied integer must not be accepted. The expected values below are transcribed independently from Guide §§2–7; rule keys are matched to Seed. For a family written `prefix.{a,b}`, expand the suffixes in order. Test individual rules in isolation or with a valid prerequisite, not as an instruction to sum a family. No raw GPA or uploaded evidence is mandatory for UC-22 under Q09. Eligibility conditions still apply; Manager attestation replaces automated collection, not the policy itself.

| ID | Seed rule key(s) | Expected points in order | Eligibility / counting semantics | Guide |
|---|---|---|---|---|
| R01 | `1.1.compliance`, `1.1.violation` | +5, −10 | No breach vs each recorded breach; no compliance bonus with a breach | §2/1.1 |
| R02 | `1.2.gpa-{pass,good,excellent}` | 5, 7, 10 | One semester GPA outcome; bands [5,6.5), [6.5,8), [8,10] | §2/1.2 |
| R03 | `1.2.improvement-{0,1,2,3,4}` | 2, 4, 6, 8, 10 | Separate semester outcome; (0,.2), [.2,.4), [.4,.6), [.6,.8), ≥.8 | §2/1.2 |
| R04 | `1.3.1.{participation,first,second,third,consolation,higher-prize}` | 5, 10, 9, 8, 7, 15 | Eligible research program; participation separate from one prize outcome (P02) | §2/1.3.1 |
| R05 | `1.3.2.{participation,first,second,third,consolation,higher-prize,organizer,collaborator}` | 5, 10, 9, 8, 7, 15, 10, 5 | Qualifying-round contestant, prize tiers, competent organizer, collaborator; one contestant outcome and one independently additive organizing role in v2.2 | §2/1.3.2 |
| R06 | `1.3.3.club` | 5 | Regular academic club/lab involvement, per semester | §2/1.3.3 |
| R07 | `1.3.4.seminar` | 5 | Eligible university-unit activity, max 2 per semester | §2/1.3.4 |
| R08 | `1.3.5.paper` | 10 | Each eligible peer-reviewed proceedings or journal paper | §2/1.3.5 |
| R09 | `2.1.{compliance,reprimand,warning}` | 15, −5, −15 | No violation; reprimand per occurrence; repeated/warning-level or higher per occurrence | §3/2.1 |
| R10 | `2.2.{promotion,award}` | 5, additional 5 | Eligible compliance/environment/property/resource promotion and award for it | §3/2.2 |
| R11 | `2.3.{security,security-award,team,leader}` | 5, additional 10, 5, additional 10 | Campus safety; related award; effective team participation; leader with commendation | §3/2.3 |
| R12 | `2.4.survey` | Integer 0–10 | Reviewed semester value; no invented per-survey rate | §3/2.4; P05–06 |
| R13 | `2.5.absence` | Override category 2 to 0 | Mandatory orientation non-completion; not an ordinary zero-point row | §3/2.5; P08 |
| R14 | `3.1.{participation,semifinal,first,second,third,consolation,organizer,collaborator}` | 3, 5, 10, 9, 8, 7, 5, 3 | Qualifying/preliminary, semifinal, prize tiers, competent organizer, collaborator; one contestant outcome and one independently additive organizing role in v2.2; required multi-session attendance | §4/3.1 |
| R15 | `3.2.healthy` | 3 | Each Healthy Youth certification | §4/3.2 |
| R16 | `3.3.education` | 5 | Eligible organizer/activity, max 2 per semester | §4/3.3 |
| R17 | `3.4.{participation,leader,distinguished}` | 7, 10, 9 | Effective major volunteer campaign participation; qualifying leader title/commendation; distinguished volunteer title; separate effects P03 | §4/3.4 |
| R18 | `3.5.mobilization` | 3 | Faculty-level or higher organized activity, max 4 per semester | §4/3.5 |
| R19 | `3.6.club` | 5 | Hobby/interest club membership per semester | §4/3.6 |
| R20 | `4.1.blood` | 5 | Each voluntary donation | §5/4.1 |
| R21 | `4.2.{volunteer,organizer}` | 5, 2 | Volunteer participation and active organizing committee role, each occurrence; both effects independently additive when valid in v2.2 | §5/4.2 |
| R22 | `4.3.{community,recognition}` | 5, 5 | Lawful local/social organization activity and qualifying commendation; both effects independently additive when valid in v2.2 | §5/4.3 |
| R23 | `4.4.community` | 5 | Faculty/Union/Association eligible activity, max 2 per semester | §5/4.4 |
| R24 | `4.5.{security,award}` | 5, additional 10 | Residential safety and related award | §5/4.5 |
| R25 | `4.6.{compliance,violation}` | 10, −15 | Semester law-conduct outcome; do not invent per-violation multiplier | §5/4.6; P04 |
| R26 | `5.1.{outstanding,good,satisfactory,failure}` | 5, 4, 2, −2 | Single officer performance assessment; outstanding with commendation | §6/5.1 |
| R27 | `5.2.{attendance,contribution,peer}` | 5, 5, 1 | All class/branch activities; active contributor excluding 5.1 officers; peer assistance; reviewed voting outcome | §6/5.2 |
| R28 | `6.1.{university,higher}` | 5, 10 | Exceptional achievement commendation at respective level; no duplicate same award | §7/6.1 |
| R29 | `6.2.orphan`, `6.3.hardship` | 20, 20 | Respective certified eligibility per semester; category 6 maximum 20 | §7/6.2–6.3 |

**Explicit zero additions (not existing seed keys):** GPA permits {0,5,7,10}; improvement permits {0,2,4,6,8,10}. Zero is a confirmed assessment, not absence of a record. `1.2.improvement-0` is a +2 rule, not the zero assessment. Do not fabricate a new seed key in tests before F0/F1 selects its representation.

## 3. F1/G — Numeric and policy interaction scenarios

| ID | Synthetic input / operation | Expected result | Basis |
|---|---|---|---|
| A01 | Category totals after rule limits = [28,23,18,30,8,15] | Clamped [20,23,18,25,8,15]; sum 109 → semester 100; source amounts intact | P01 |
| A02 | Subtotals [10,15,5,10,5,10] | Semester 55 (includes category 6); no normalization to 100 | P01 |
| A03 | Subtotals [−10,15,−3,0,−2,0] | [0,15,0,0,0,0], total 15; penalties never spill into other categories | P01 |
| A04 | Two academic breaches, distinct IDs; no positive conduct assessment | −20 raw, category 1 contribution floors at 0; no automatic +5 | 1.1, Q04/Q09 |
| A05 | Valid +10 GPA, +10 paper, one −10 academic breach | Category 1 = 10, not 20; apply signed sum before clamp | 1.1–1.3, P01 |
| A06 | Previously confirmed +5 no-breach assessment, corrected to one breach −10 | +5 ceases to count; raw −10; not −5; preserve old history | 1.1, Q04 |
| A07 | Two distinct reprimands and one distinct warning-level violation | Raw −25; category floor 0 absent other points; no +15 compliance bonus | 2.1 |
| A08 | Research program X participation +5 and first prize +10 | Raw 15, category 1 = 15 | P02 |
| A09 | Research X second prize +9 corrected to first +10; participation +5 remains | Raw 15, not 24; only current prize outcome | P02/Q04 |
| A10 | Academic competition X qualifying +5 then confirmed first prize +10 | Effective 10, not 15 | 1.3.2, Q11 |
| A11 | Sports contest X preliminary +3 → semifinal +5 → second +9 | One current outcome 9, not 17 | 3.1 |
| A12 | Four distinct eligible seminars (+5 each) | All occurrences retained; counted rule amount 10 (max 2) | 1.3.4 |
| A13 | Three distinct eligible 3.3 activities (+5 each) | Counted rule amount 10, not 15 | 3.3 |
| A14 | Five distinct 3.5 activities (+3 each) | Counted rule amount 12, not 15 | 3.5 |
| A15 | Three distinct 4.4 activities (+5 each) | Counted rule amount 10, not 15 | 4.4 |
| A16 | Six eligible blood donations (+5 each) | Raw 30; category 4 = 25, no invented donation count limit | 4.1/P04 |
| A17 | Two valid papers (+10 each), same semester | Raw 20; category 1 = 20 | 1.3.5 |
| A18 | Two confirmations of same student's academic club semester assessment | Effective +5, not +10 | 1.3.3/Q04 |
| A19 | Same hobby-club assessment in semester S and T | Each semester contributes 5 independently | 3.6/Q03 |
| A20 | Promotion +5 and linked award +5 for eligible occurrence | Raw 10 | 2.2 |
| A21 | Campus security +5 and related award +10 | Raw 15 | 2.3 |
| A22 | Campus team +5 and qualifying leader commendation +10 | Raw 15; title alone not enough | 2.3 |
| A23 | Major volunteer campaign eligible participation +7, leader +10, distinguished +9 | Raw 26, category 3 = 20 | P03 |
| A24 | Residential security +5 and related award +10 | Raw 15 | 4.5 |
| A25 | Any of A20–A22/A24 award without required matching qualifying base evidence | Do not count unsupported supplementary award; validation or integrity state; do not fabricate base | explicit prerequisites/Seed `requires` |
| A26 | Officer good +4 corrected to failure −2 | Raw −2; category 5 floors 0 absent others; not +2 | 5.1/Q04 |
| A27 | Confirmed 5.1 officer +4 and same-semester 5.2 active contributor +5 | Cannot count excluded contributor rule; officer +4 remains when valid | 5.2 exclusion |
| A28 | Eligible non-officer all-class attendance +5, active contribution +5, peer assistance +1 | Raw 11, category 5 = 10 | 5.2/P01 |
| A29 | Confirmed law-conduct compliance +10 corrected to violation −15 | Only −15 raw; no multiplier from unverified incident count | 4.6/P04 |
| A30 | Eligible orphan +20 and hardship +20 assessments | Raw 40, category 6 = 20 | 6.2–6.3 |
| A31 | Survey 0, 7, 10 separately | Each valid when attested; −1, 11, 7.5 rejected; no raw survey count required | P05/P06/Q09 |
| A32 | Survey 4 corrected to 7 for same semester | Current 7, not 11; audit retains 4 | Q04/P05 |
| A33 | GPA 0,5,7,10; improvement 0,2,4,6,8,10 (parameterized) | All valid; GPA 6 and improvement 7 invalid; separate assessment families | Q09 |
| A34 | GPA 0 confirmed vs no GPA assessment | Same numeric contribution (0 known vs none recorded), distinct assessment state; do not fabricate a confirmed zero | Q02/Q09 |
| A35 | Category 2 subtotal 23; orientation Completed → mandatory Not Completed → Completed | 23 → 0 → 23; underlying 23 preserved throughout | P08 |
| A36 | Category 2 subtotal 23; orientation unknown | Unknown/pending visibly distinct; no automatic failure or automatic completed state; no final authoritative completion assertion | P08 |
| A37 | A/B label or topic-credit row only; no approved numeric binding | No numeric credit inferred; no extra 10/20 deduction from label | Guide §10/P08/Q01 |
| A38 | Same fixed rule in semester S and T; controlled policy bindings give different valid values | Resolve each by designated semester; delayed S award/correction still uses S version; no current-policy rewrite | Q03 |
| A39 | Missing semester binding or ambiguous rule mapping | No authoritative total or new affected write based on guessed policy; expose unresolved state | Q03/Q06/Q13 |
| A40 | New submission with decimal 5.5 or fixed donation amount 6 | Reject invalid value, no rounding; existing historical decimals preserved for review | P06/Q09 |

### Classification (Guide §9, P07)

Use confirmed complete synthetic semester inputs and integer total. Parameterize the boundaries:

| ID | Total(s) | Context | Expected classification / status |
|---|---|---|---|
| C01 | 0, 34 | Ordinary | Poor (Kém) |
| C02 | 35, 49 | Ordinary | Weak (Yếu) |
| C03 | 50, 64 | Ordinary | Average (Trung bình) |
| C04 | 65, 79 | Ordinary | Fairly good (Khá) |
| C05 | 80, 89 | Ordinary | Good (Tốt) |
| C06 | 90, 100 | Ordinary | Excellent (Xuất sắc) |
| C07 | 95; 40 | Reprimand | Fairly good; Weak respectively; both numeric totals unchanged |
| C08 | 95; 30 | Warning | Average; Poor respectively; numeric totals unchanged |
| C09 | 45; 95 | Disability | Fairly good; Excellent respectively; totals unchanged |
| C10 | 95; 45 | Warning + disability | Requires Review, no invented precedence or change to numeric score |
| C11 | 95; 45 | Reprimand + disability | Fairly good (compatible ceiling/floor); totals unchanged |
| C12 | 90 | Suspended during relevant assessment period or expelled | Not assessed; do not publish a final assessed classification or substitute 0 |
| C13 | 80 | Late graduation, still eligible for assessment | Good; no exclusion merely due to delayed graduation |
| C14 | 85 | Required context missing | Explicit unknown/incomplete context, not fabricated ordinary status; finality contract to be defined in F0 |

If academic-year/degree aggregation is in the actual accepted scope: confirmed semester totals 80 and 90 yield arithmetic mean 85; 80 and 81 yield exact mathematical mean 80.5, not a new decimal point entry. Guide §8 does not specify rounding, fractional classification or full missing-semester handling. Do not extend UC-24 just to implement program-wide aggregation or invent a rounding rule. See OPEN cases below.

## 4. F2 — UC-22 input, identity and lifecycle

Use a Manager with controlled valid `score.submit` and faculty assignment, a student in that faculty in the selected semester, and an approved policy binding, except in negative cases. Test domain behavior through unit and integration layers; a small representative UI/HTTP subset suffices rather than repeating every arithmetic case.

| ID | Input / sequence | Expected observable result | Basis |
|---|---|---|---|
| L01 | Manual donation D1 +5, then distinct D2 +5 | Two effective occurrences, 10 raw; separate identities and provenance | Q04 |
| L02 | Import D1 twice with identical intent (CSV/XLSX parameterized) | One effective occurrence; duplicate identified/no double credit | Q04/Q05 |
| L03 | Same logical occurrence in two rows with conflicting payload | Review identifies conflict; no silent overwrite or double credit; repair/exclude before confirmation | Q04 |
| L04 | Same GPA assessment corrected from 5 to 10 | One logical identity, current 10, old 5 in immutable history; no 15 | Q04/Q05 |
| L05 | Revoke confirmed D1 from L01 | D2 remains +5; D1 no longer counts, history retained | Q04/Q05 |
| L06 | Revoke −10 academic violation with no other conduct assessment | Deduction ceases; no automatically created +5 compliance | Q04/Q09 |
| L07 | Pending, rejected, revoked and superseded evidence/event rows | No effective contribution from these states; one current confirmed state only | Q05 |
| L08 | Direct eligible GPA 7 with no uploaded document or measurement | Accepted with rule/assessment identity and trusted internal submission, actor, scope, time and revision; no fake external certificate | Q09 |
| L09 | Same amount +5 could refer to donation, volunteer or club | Require applicable rule identity, do not infer by amount | Q02/Q06/Q09 |
| L10 | Confirm a valid selected subset of a reviewed batch with invalid rows excluded | Only selected valid rows written atomically; excluded rows no credit; audit/receipt consistent | Q04/Q05/V2 |
| L11 | Replay same confirmation with same actor and original intent | Same receipt/outcome, no extra event/credit; changed intent must not reuse receipt as success | Q05/E2 pattern |
| L12 | Preview at revision r; another write changes that assessment to r+1 | Old preview cannot overwrite new state; re-review/revalidation required | Q05 |
| L13 | Two concurrent confirmations for same logical occurrence | At most one effective entitlement; exact retry or explicit conflict, no lost updates | Q04/Q05 |
| L14 | Induce failure between source/current-state/event/audit writes | Entire selected transaction rolls back; no partial credit or success receipt | Q05 |
| L15 | Missing permission, missing assignment or student outside authorized faculty | Deny affected access/write; `score.submit` alone insufficient | Q08/M6 |
| L16 | Current-term student belongs to faculty A, prior-semester verified membership faculty B | Scope prior semester using B, not A; current uses authoritative current faculty | Q08 |
| L17 | Current faculty A but no prior-semester history | Prior-semester write cannot be authorized by fallback | Q08 |
| L18 | Valid preview, then Manager grant/assignment revoked or student membership changes | Revalidate in confirmation transaction; deny stale unauthorized write | Q08 |
| L19 | Normal runtime has no authoritative faculty provider or required write grant | Affected shared writes fail closed; controlled providers work only in isolated acceptance | M5/M6 |
| L20 | Same occurrence across manual and imported submission with stable identity | One effective contribution; distinct genuinely eligible occurrences still allowed | Q04 |
| L21 | Student A and B each have an eligible occurrence with same local reference | No cross-student merge; identity scoped to rightful student and applicable context | Q04 |
| L22 | Invalid integer or unknown rule in reviewed batch | Invalid row cannot be confirmed; no rounding or arbitrary fallback | Q09/P06 |

## 5. H — UC-21 scoring adaptation and Additional Awards

Preserve E2's official participation snapshots, base claim, audit, PDF and attendance revision behavior. In these controlled cases, official participation confirmation is already present unless the test is explicitly about initial confirmation. Activity Manager is authorized and attests applicable roles/outcomes. No UC-18 preconfigured allowed-award list is required; no unrestricted point entry or guessed eligibility.

| ID | Input / sequence | Expected result | Basis |
|---|---|---|---|
| H01 | Ordinary eligible participant, approved fixed rule +5 and designated semester | Participation and base award commit atomically; one base claim | Q01/Q06 |
| H02 | Explicitly approved no-numeric-award or outcome-dependent mode | Official participation may commit with no numeric credit; later award separate; no fake zero `TrainingScore` required | Q01 |
| H03 | Mandatory base scoring unavailable, only proposed classification or A/B label | Confirmation does not bypass missing mandatory configuration; no guessed credit | Q01/Q07 |
| H04 | Research participant +5 base, qualifying first prize +10 additional | Effective 15; participation and prize identities distinct | P02 |
| H05 | Academic contest base +5, first prize +10 replacement | Effective 10; base history preserved; not 15 | Q11/1.3.2 |
| H06 | Replace contest second prize +9 with first +10 | Effective 10; one current exclusive outcome, no second base claim | Q11 |
| H07 | Revoke H05 replacement; base still eligible | Effective 5; if base no longer eligible it does not return; no automatic revival of an old superseded prize | Q11 |
| H08 | Eligible organizer under 1.3.2, no registration/participation, +10 | Additional contribution +10 with authorized attestation; no synthetic Registration, Participation or Recognition and no addition to official list | Q11 |
| H09 | Student not eligible for selected role, or actor not authorized for activity | Do not authorize award; no numeric contribution | Q07/Q11 |
| H10 | Add or correct role/prize after official participation confirmation | Award audit/revision changes; official participation version and its PDF unchanged by award-only edit | Q11 |
| H11 | Edit attendance draft after V1; removed student has base +5 | Pending Reconfirmation; V1 and existing effective credit remain until reconfirmation commits | E2/V2 |
| H12 | Reconfirm removal; attendance-dependent award loses prerequisite, independent achievement remains valid | Dependent credit excluded; independent credit retained; atomic version/award/audit update | Q11/E2 |
| H13 | Requalify removed participant in later official version | Existing base award identity reused; one effective base, no duplicate | E2 |
| H14 | Contest 3.1 requires all required sessions; a required session is not attended | No qualifying attendance-dependent contest credit on that evidence; do not fabricate attendance | Guide §4/3.1 |
| H15 | Base `TrainingScore` has approved rule link and associated evidence describing same entitlement | Count effective amount once; mapping is not an additional credit | Q06 |
| H16 | Delayed award for activity designated semester S, current semester T | S policy/version and identity preserved; no automatic T award | Q03/Q07 |
| H17 | Concurrent Additional Award submissions to same exclusive entitlement | One effective outcome; shared identity/lock protection; conflict/replay explicit | Q11 |
| H18 | Additional Award +10 with authorized `up-to` rule max 10 in controlled fixture; attempt 11 or 9.5 | 10 accepted, invalid values rejected; not a claim that seed contains an activity-specific up-to rule | P05/P06 |

## 6. G/I — Unified reading, integration and regression gates

| ID | Fixture / operation | Expected outcome | Disposition |
|---|---|---|---|
| U01 | Owned student S has valid base +5 and independent UC-22 donation +5, both mapped to their categories | Total 10, each source counted once; correct detail-to-summary trace | Local G |
| U02 | Summary/detail requested for another student's data | Deny unauthorized access or return only owned data; no cross-student contribution leakage | Local G |
| U03 | Controlled compatible approved adjustment: base 5, unique delta +1, verified effective amount 6 | Count 6 once, never 7; do not assume this fixture proves real Function 10 semantics | Local G / Q13 gate |
| U04 | Retained conflicting legacy shape: materialized 5, approved 5→6, +1 adjustment without verified effective contract | Preserve source, flag conflict, withhold affected authoritative total; no guessed 5/6/7 | Q13 OPEN |
| U05 | One mapped award has multiple mapping/evidence references | Do not multiply effective value; mapping allocation/cardinality must be verified before evaluating affected result | Q06/Q13 |
| U06 | Controlled approved Function 10 recognition mapped to same canonical occurrence as existing Function 7 award | No double credit; valid canonical identity/ownership required; real paired writer race/replay remains owner-gated | Q10/Q12/CHK028 OPEN |
| U07 | Conflicting same-entitlement records across semesters | Detect before filtering the selected semester; preserve evidence and withhold affected authoritative results, no guessed repair | V2/E2 reader integrity |
| U08 | Missing approved producer/mapping, or unknown adjustment provenance | Explicit unavailable/integrity state; not authoritative zero; unrelated supported contributions can be presented as partial only | Q06/Q13 |
| U09 | UC-24 summary plus contribution details with capped/overridden source values | Numeric totals consistent with same effective snapshot; preserve raw amounts and explain caps/override; no stale mixed revisions | P01/P08/G |
| U10 | Official list V1 exists, draft edited; fetch history/PDF and score data | Latest official list/PDF retained, Pending Reconfirmation visible, no draft credit changes | E2 regression |
| U11 | Report or AI consumer claims equivalent full training score | Only claim parity after approved integration and same normalized contribution semantics; operational/historical metrics not silently redefined | R06/R08 gate |
| U12 | Numbered PG vs hosted-style schema initialization and rerun | Required policy schema/interpretation available in both approved test paths, no duplicate seed/apply; least-privilege access and deny unauthorized writes | M5/R10 |

## 7. Approved v2.2 interpretations and unresolved cases

O01-O04 are approved project interpretations. Earlier semester bindings keep their original revision.

| ID | Scenario | Safe test assertion now / later resolution |
|---|---|---|
| O01 | Same event qualifies for both 4.2 participant +5 and organizer +2 | v2.2: total 7 when both entitlements are valid. Preserve the earlier interpretation on already bound semesters. |
| O02 | Same event qualifies for 4.3 participation +5 and recognition +5 | v2.2: total 10 when both entitlements are valid. Keep explicit prerequisites where the policy defines them. |
| O03 | The same student qualifies as a contestant and organizer/collaborator under 1.3.2 or 3.1 | v2.2: one applicable contestant outcome and one applicable organizing role may count together. Corrections preserve the identity of their group. |
| O04 | One underlying entitlement maps across rules or sources, or two distinct entitlements share an event | v2.2: flag duplicate equivalent entitlements using trusted identity. Distinct verified entitlements are additive unless explicitly restricted. The Manager selects the applicable rule; the evaluator never chooses the highest. Owner identity contracts remain gated. |
| O05 | Historic fractional score 89.75 or fractional mean | Preserve exact historical value; no new decimal entry, no automatic rounding or final fractional classification rule. Guide §8–9 does not resolve this. |
| O06 | 2026–27 orientation deduction of 10/20 mentioned in cohort notices | Manual P08 override implemented; no automatic additional deduction until applicable official assessment rule confirmed. |
| O07 | Missing historical faculty, Manager assignment, or authoritative publication | Q08 external producer and R01 authority remain gated; no new owner tables or fabricated bindings. |
| O08 | Independent Appeal remedy, external Recognition occurrence identity or conflicting approved adjustment | Function 10/legacy owner contract required; Q10/Q12/Q13/CHK028 remain open. Controlled compatible inputs are not release evidence. |
| O09 | Academic-year/degree mean with missing or unassessed semesters, dual program, transfer, temporary leave | Guide §8–9 gives general assessment rules; do not invent source history, rounding or expand UC-24 scope. Consume authoritative context if required. |
| O10 | Which optional assessments are mandatory for final semester publication, or which occurrence is displayed as excluded when capped | No new completeness checklist or tie-break adopted here. Preserve unknown/integrity status and deterministic numeric limit; use approved F0 contract for finality and presentation. |
| O11 | Guide 1.3.2 qualifying-round wording vs seed metadata if it implies all required sessions | Do not apply 3.1's explicit multi-session condition indiscriminately to 1.3.2. Verify actual relevant condition/binding; no new numeric award from generic attendance. |

## 8. Minimal execution plan (quota-aware)

- F1: parameterized R01–R29 (74 seed values) + explicit-zero/input checks + A01–A40 and C01–C14 in a pure evaluator/validation suite where applicable. Reuse existing compatible fixtures, no second production evaluator. Lifecycle-dependent arithmetic can use normalized inputs now and real writer later.
- F2: focused L cases with existing preview/import infrastructure, a small real PG transaction/concurrency suite, representative HTTP and UI wiring. Reuse the same expected results for manual, CSV and XLSX paths rather than duplicate all cases at every layer.
- G: U01–U05/U07–U09 and relevant classification/category cases through real owned reader; verify summary/detail parity. Can start once read/evaluator prerequisites exist, before entire F2 frontend is finished.
- H: H cases using existing E2 tests and shared lifecycle; do not rewrite accepted attendance/PDF tests. Include U10 in targeted regression.
- I: U06/U11/U12 and available owner contracts, paired integration tests and comprehensive regression. Leave unavailable owner gates open. No need to repeat M4 acceptance just to begin F0/F1.

Trace case IDs to test names or compact checkpoint notes. Report passed/failed/skipped/owner-gated separately. This suite is a reference oracle, not a required count of new test files or a reason to duplicate existing coverage. Implement safe independent cases first. Ask Resolution only for an OPEN case that materially blocks the current slice.

**Verification limitation:** this document was built from the supplied guide, seed SQL, V2, M5 and M6 handoffs; it does not execute application code or inspect a newer repository revision. No database changes, owner approvals, production grants, task completion or shared activation are implied.
