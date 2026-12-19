# HCMUS Student Training Score (Điểm rèn luyện) — Official Policy Implementation Reference

**Status:** Project reference derived from the official student handbook; supersedes the numerical framework in sections 1–9 of the previous `training-score-policy.md` for new implementation work. This document is not a new institutional decision or a database activation record.

**Primary source:** `STSV 2024-ONLINE.pdf`, pp. 116–135 (PDF pages 1–20), *Quy chế đánh giá kết quả rèn luyện sinh viên hệ chính quy Trường Đại học Khoa học Tự nhiên, ĐHQG-HCM*, issued with Decision **1028/QĐ-KHTN-CTSV, 04 September 2020**. SHA-256: `6779a5f072e719c33dd373cab965270630f9ba6bef88f081b1ec486bdea2023f`.

**Implementation scope:** Standard full-time program (**chương trình đại trà**) only. The regulation itself also covers full-time university/college students and project-based programs. The three-semester calendar for chương trình đào tạo theo đề án is explicitly out of scope for this release. No change to an existing published policy or historical score is authorized by replacing this Markdown file.

Sections 1–9 summarize the regulation and appendix. Sections 10–11 retain supplementary operational material from the previous guide (not independent authority for numerical awards). Section 12 records the institutional assessment process; sections 13–15 specify project implementation boundaries, unresolved interpretations and reference tests. Official appendix numbers are source identifiers, not aliases for old rule IDs.

## 1. Scoring framework

Source: Articles 1–5, pp. 116–119; appendix pp. 126–135.

| Category | Official Vietnamese label | Maximum contribution |
|---|---|---:|
| 1 | Tham gia học tập và nghiên cứu khoa học | +30 |
| 2 | Chấp hành nội quy, quy chế và các quy định được áp dụng trong Nhà trường | +20 |
| 3 | Tham gia các hoạt động chính trị - xã hội, văn hóa - văn nghệ, thể dục - thể thao; phòng chống tội phạm và các tệ nạn xã hội | +25 |
| 4 | Hành động hướng đến xây dựng và phát triển cộng đồng | +25 |
| 5 | Các nội dung khuyến khích | +30 |
| 6 | Điểm trừ | No deduction limit specified |

The five positive categories have a combined maximum of 130. Article 4 sets the semester maximum at 100 and leaves category 6 deductions uncapped. The project applies a semester floor of 0 under D01. Cap each positive category, add all eligible signed deductions, then clamp the final total to [0, 100]. Preserve the signed deduction amounts in the breakdown.

```text
C[i] = min(sum(eligible positive contributions for category i), cap[i])
cap = [30, 20, 25, 25, 30]
D = sum(eligible category-6 signed contributions)   # D <= 0
raw = sum(C[1..5]) + D
semester = max(0, min(100, raw))                   # before special-case decisions
```

This expression combines Article 4 and the approved project floor. Article 8 exceptions are handled separately. Positive compliance awards require verified compliance evidence. Missing evidence, verified zero, pending review, and not assessed are distinct.

### 1.1 Assessment period (standard program only)

Article 4.5(a): each assessment corresponds to one official semester, from the beginning of that semester to the beginning of the following semester, **excluding the summer-semester period**. Use the authoritative academic calendar and standard-program enrollment; the release targets the ordinary two-main-semester academic year. A boundary instant belongs to the new applicable interval, not both. The source does not state how a summer achievement is reassigned; do not automatically carry it to an adjacent semester. Article 4.5(b)'s three-semester program is out of scope.

### 1.2 Reading the rule tables

- `Per semester`, `per activity`, `per project`, `per competition`, `per award`, `per round/campaign` and similar units follow the stated source. When the source says `Unspecified`, the project permits one reviewed assessment per student, criterion group and semester (D06).
- An outcome table describes alternative bands or variants of one criterion where the source defines them. Apply the configured highest-outcome and exclusion rules. Hold other overlapping claims for the same achievement for review (D10).
- Evidence suggestions in section 13 are implementation safeguards. A certificate or confirmation expressly required by the appendix is identified in the tables.

## 2. Category 1 — Academic engagement and research (maximum 30)

Source: appendix pp. 126–127.

### Criterion 1 — Academic and examination regulations

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 1.1 | No violation of training regulations or the regulations on responsibilities of staff and learners in university examinations | +15 | Per semester |

### Criterion 2 — Academic results and progress

| Ref. | Cumulative GPA in the semester (10-point scale) | Points |
|---|---|---:|
| 1.2 | 5.0 to below 6.5 | +5 |
| 1.2 | 6.5 to below 8.0 | +7 |
| 1.2 | 8.0 to below 9.0 | +10 |
| 1.2 | 9.0 through 10.0 | +15 |

| Ref. | Eligibility | Points |
|---|---|---:|
| 1.3 | Maintain Excellent classification (Xuất sắc) compared with the preceding semester | +5 |

| Ref. | Increase in cumulative GPA compared with the preceding semester | Points |
|---|---|---:|
| 1.4 | 0.1 to below 0.2 | +2 |
| 1.4 | 0.2 to below 0.4 | +4 |
| 1.4 | 0.4 to below 0.6 | +6 |
| 1.4 | 0.6 to below 0.8 | +8 |
| 1.4 | 0.8 or greater | +10 |

The source provides no award band below GPA 5.0 or below an improvement of 0.1. With verified measurements, those facts produce no award; unavailable measurements are not verified zero. Use cumulative GPA, not a substituted semester-only GPA. The applicable meaning of Excellent in 1.3 and interaction of 1.3 with 1.4 require review if academic data does not make them unambiguous (D05). The assessment context for 1.2–1.4 is the semester.

### Criterion 3 — Research and extracurricular academic participation

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 1.5 | Author of a research project (graduation thesis/essay, research program or research competition at faculty level or above, as described in the appendix) | +15 | Per project |
| 1.6 | Participate in an academic competition at faculty level or above and complete its first round | +5 | Per competition |
| 1.7 | Organizing committee member of an academic competition at faculty level or above; certified by the standing organizing committee | +10 | Per activity |
| 1.7 | Collaborator of such an academic competition; same confirmation requirement | +5 | Per activity |
| 1.8 | Regular participation in academic clubs, laboratories or libraries, at least three times per month, confirmed by the relevant units | +5 | Per semester |
| 1.9 | Participate in or organize academic, skills, research or career-guidance meetings/seminars | +5 | Per activity |

No separate two-activity limit for 1.9 appears in this appendix. The overall category cap still applies. Do not infer a distinct 1.9 award for each role in the same activity from the wording "participate in or organize".

## 3. Category 2 — University regulations (maximum 20)

Source: appendix pp. 127–128. Criterion 4: compliance with university rules and regulations.

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 2.1 | No violation of university rules and regulations, excluding matters already covered by 1.1 | +15 | Unspecified |
| 2.2 | Evaluate more than 50% of courses registered in the assessed semester (all students) and evaluate the program/course of study where applicable (final-year students) | +5 | Unspecified; tied to assessed semester |
| 2.3 | Participate in social surveys or investigations, excluding 2.2 | +5 | Per round |

Exactly 50% does not satisfy the explicit `over 50%` requirement. Do not substitute the old reviewed survey total of up to 10 points. Required civic-orientation failures are deductions under 6.4, not automatic zeroing of category 2.

## 4. Category 3 — Political, social, cultural, sporting and prevention activities (maximum 25)

Source: appendix pp. 128–130. Criteria 5 and 6 cover active participation and prevention of crime/social evils; criterion 7 covers building, contributing to and promoting HCMUS and VNU-HCM.

### Criteria 5 and 6

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 3.1 | Political science, Marxism-Leninism, Ho Chi Minh thought, history, arts/culture or sporting competition; complete first round; university level or above | +10 | Per competition |
| 3.1 | Same competition type and first-round requirement; faculty level | +5 | Per competition |
| 3.2 | Receive a physical-health title certificate in sporting events (running races, health challenges, Thanh niên khỏe, etc.) | +5 | Unspecified |
| 3.3 | Participate in university- or faculty-level mobilization activities | +5 | Per activity |
| 3.4 | Active, regular member of a hobby club at faculty level or above, or assigned team/group member maintaining security, order and compliance awareness at university; management confirmation required | +5 | Unspecified |
| 3.5 | Participate in class-level activities, certified by class officers or the Youth Union/Student Association branch executive committee | +5 | Per activity |
| 3.6 | Member of a university-level or higher representative team in a competition/program with at least four teams participating | +15 | Unspecified |
| 3.7 | No involvement in or concealment of social evils | +10 | Unspecified |

### Criterion 7

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 3.8 | Participate in admissions counseling or a career/job fair at faculty level or above | +5 | Per activity round |
| 3.9 | Participate in competitions/programs about the history and development of the university, its associations or VNU-HCM | +5 | Per activity |
| 3.10 | Contribute to consultations on legal or internal documents, or dialogue programs with leadership to develop HCMUS and VNU-HCM | +5 | Per round |
| 3.11 | Author/co-author of a communications product/project promoting HCMUS or VNU-HCM, published/shared on official university channels | +15 | Per project |
| 3.12 | Official delegate selected by HCMUS or VNU-HCM for regional/international cultural or academic exchange | +15 | Per activity |
| 3.13 | Delegate to an international cultural/academic exchange or scientific conference through individual application | +10 | Per activity |
| 3.14 | Organizing committee member of an activity under 3.1–3.13, university level or above | +10 | Per activity |
| 3.14 | Collaborator of such activity, university level or above | +5 | Per activity |
| 3.14 | Organizing committee member of such activity, class or faculty level | +5 | Per activity |
| 3.14 | Collaborator of such activity, faculty level | +3 | Per activity |

All 3.14 roles require confirmation from the standing organizing committee. The source lists faculty-level (not class-level) collaborators for the +3 variant. Do not carry forward the old competition semifinal/prize ladder or old activity-count limits into this policy.

## 5. Category 4 — Community development (maximum 25)

Source: appendix pp. 130–132.

### Criterion 8 — Legal compliance

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 4.1 | No violation of law | +10 | Unspecified |

### Criterion 9 — Volunteering and community contribution

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 4.2 | Voluntary blood donation with certificate | +10 | Unspecified |
| 4.3 | Eligible community volunteer activity with actual service time below 24 hours | +5 | Per activity |
| 4.3 | Same, actual service time from 24 hours to below one week | +10 | Per activity |
| 4.3 | Same, actual service time of one week or more | +15 | Per activity |
| 4.4 | Organizing committee member of volunteer activity at university level or above | +10 | Per activity |
| 4.4 | Collaborator of volunteer activity at university level or above | +5 | Per activity |
| 4.4 | Organizing committee member of volunteer activity at class or faculty level | +5 | Per activity |
| 4.4 | Collaborator of volunteer activity at faculty level | +3 | Per activity |
| 4.5 | Participate in donation drives launched by organizations/units inside or outside the university | +3 | Per round |

For 4.3, internal activities must be at class level or above; external activities must be organized by a legally recognized entity operating within the law. Service time means actual work with the beneficiary community, not the elapsed dates of a campaign or registration duration. Preserve the one-week boundary as stated until its precise measurement is approved (D06).

### Criterion 10 — Public education and related contributions

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 4.6 | Participate in competitions/programs promoting the Constitution and laws, preventing social evils or epidemics, at applicable levels or organized/launched by local authorities or associations | +10 | Per activity |
| 4.7 | Class officer assessed as having completed duties well or better during the academic year | +10 | In the assessment semester |
| 4.8 | Rated either an outstanding Youth Union member or a Party member completing duties well | +10 | In the assessment semester |

The 4.8 wording is one of two qualifying titles, not a separate +10 for each title automatically.

## 6. Category 5 — Additional incentives (maximum 30)

Source: appendix pp. 132–134. Incentives are included in the ordinary semester total under Article 4.

### Criterion 11 — Outstanding achievement

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 5.1 | Gold, silver or bronze medal in an international Olympic, academic or research competition | +20 | Per award occurrence |
| 5.1 | Gold, silver or bronze medal in a national Olympic, academic or research competition | +15 | Per award occurrence |
| 5.1 | Commendation (Bằng khen) from VNU Director or provincial/centrally governed city People's Committee Chair | +15 | Per award occurrence |
| 5.1 | Commendation (Bằng khen) from an association/union organization | +10 | Per award occurrence |
| 5.1 | Certificate of merit (Giấy khen) from university Rector | +10 | Per award occurrence |
| 5.1 | Certificate of merit from an association/union or local authority at commune level or above | +5 | Per award occurrence |
| 5.2 | Championship, special prize or first prize in competition/playground at faculty level or above | +5 | Per award occurrence |
| 5.2 | Second, third, consolation or supplementary prize in such competition | +3 | Per award occurrence |
| 5.3 | Member of an Olympic/academic competition team at city level or above; group member or individual winning an academic, research product, creative, applied or startup award at city level or above | +15 | Unspecified |
| 5.4 | Author/co-author of scientific paper published in reputable international journal or international scientific conference | +25 | Per paper, in publication semester |
| 5.5 | Author/co-author of scientific paper published in reputable domestic journal or national scientific conference | +15 | Per paper, in publication semester |
| 5.6 | Award from governmental, non-governmental or multinational organizations (licensed to operate in Vietnam) | +10 | Per award |

**Explicit exclusion:** 5.1 counts only the highest commendation form for the same commendation subject. 5.2 counts only the highest prize and does not apply to cases under 5.1. The implementation must identify the underlying achievement/competition, not simply count uploaded certificates or apply MAX over all unrelated achievements. Where rank or overlap across other criteria is uncertain, retain verified facts and request a reviewed determination.

### Criterion 12 — Overcoming difficulties

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 5.7 | Scholarship from a legally recognized organization awarded for overcoming difficulties in learning/life, or a non-scholarship case unanimously recommended by the faculty council | +10 | In the semester of scholarship award; timing of non-scholarship cases requires reviewed assignment |

### Criterion 13 — Special circumstances

| Ref. | Eligibility | Points | Frequency |
|---|---|---:|---|
| 5.8 | Both parents deceased | +20 | Per semester |
| 5.9 | Student with disability causing difficulty in mobility and daily activities | +10 | Per semester |
| 5.10 | Poor or near-poor household benefiting from the policy specified by the Ministry of Education and Training | +10 | Per semester |
| 5.11 | Tuition fee exemption/reduction, excluding the cases under 5.8–5.10 | +10 | Per semester |

Article 8.9 also provides priority, encouragement and additional points for eligible disabled students, students with one or both parents deceased, and students with locally certified exceptional family difficulty who cannot participate or meet general requirements. It does not specify a blanket classification floor or a numerical award for every such case. Use the appendix and an authorized special-case decision where necessary.

## 7. Category 6 — Deductions (no cap)

Source: appendix pp. 134–135.

| Ref. | Trigger | Signed points | Frequency |
|---|---|---:|---|
| 6.1 | Failure to participate in required university declarations/social investigations, or inaccurate information supplied | -5 | Per round |
| 6.2 | Failure to declare or confirm off-campus residence as required | -15 | Per semester |
| 6.3 | Failure to fulfill duties as class officer or Youth Union/Student Association officer at any level | -5 | Per occurrence |
| 6.4 | Required start-of-program, start-of-year or end-of-program civic orientation content not fully attended/completed as required | -20 | Per round |
| 6.4 | Full attendance but no submitted reflection/assessment, or unsuccessful reflection/assessment | -10 | Per round |
| 6.5 | Disciplinary reprimand (Khiển trách) | -10 | In semester of receipt of disciplinary decision |
| 6.6 | Disciplinary warning (Cảnh cáo) | -20 | In semester of receipt of disciplinary decision |

The 6.4 variants distinguish attendance failure from full attendance with assessment failure; do not sum both for the same orientation round. Apply disciplinary classification ceilings separately from the deductions, as Articles 8.1–2 and appendix 6.5–6.6 describe different effects. Do not invent deductions for other violations or infer them from missing/unverified records. Frequency for multiple disciplinary decisions within a semester requires an approved interpretation (D07).

## 8. Semester, academic-year and degree-program scores

Source: Article 6, p. 120; Articles 8.10–11, p. 122.

- Semester: ordinary formula in section 1, subject to special cases in section 9.
- Academic year: arithmetic mean of assessed official semester scores in that academic year.
- Entire degree program: arithmetic mean of assessed official semester scores across the program, subject to the two whole-program adjustments below.
- Do not include unassessed semesters as zero. If no assessed semesters exist, the mean is undefined/unavailable. No credit weighting is specified.
- Article 8.10: top graduating student of a major (thủ khoa đầu ra toàn khóa) receives +10 to the degree-program training score if no disciplinary violation throughout the program.
- Article 8.11: student winning an award in a national-level or higher competition receives +5 to the degree-program training score if no violation of rules/regulations or disciplinary action throughout the program.

The whole-program awards are applied at degree level. Preserve the precision of the assessed-semester mean under D03. Repeated degree awards, interaction between bonuses and any post-adjustment maximum remain under D08.

## 9. Classification and special cases

Source: Articles 7–8, pp. 120–122.

| Score stated in Article 7 | Classification | Vietnamese |
|---|---|---|
| 90–100 | Excellent | Xuất sắc |
| 80–89 | Good | Tốt |
| 65–79 | Fairly good | Khá |
| 50–64 | Average | Trung bình |
| 35–49 | Weak | Yếu |
| Below 35 | Poor | Kém |

For the handbook version, classify the unrounded value using continuous thresholds (D03). An eligible score in [90, 100] is Excellent, [80, 90) is Good, [65, 80) is Fairly good, [50, 65) is Average, [35, 50) is Weak and [0, 35) is Poor. Apply any verified classification ceiling after choosing the band.

| Source | Special case | Required result or treatment |
|---|---|---|
| Art. 8.1 | During reprimand | Classification cannot exceed Khá |
| Art. 8.2 | During warning | Classification cannot exceed Trung bình |
| Art. 8.3 | During academic suspension | Not assessed during suspension |
| Art. 8.4 | Expelled student | Not assessed |
| Art. 8.5 | Temporary leave, or still within training period but not registered for courses | 50 points, Trung bình for the semester |
| Art. 8.6 | Two simultaneous programs | First program's managing unit assesses, consulting second; after completion of first, second unit takes over |
| Art. 8.7 | Transfer approved by both rectors | Retain previous institution's results and continue assessment in subsequent semesters |
| Art. 8.8 | Delayed graduation | Exemption from deductions in delayed semester under stated condition; source wording needs clarification (D09) |
| Art. 8.8 | Completed program but not yet eligible for graduation | Not assessed |
| Art. 8.9 | Eligible disability, orphanhood or exceptional family circumstances | Priority, encouragement and additional points; see section 6; no automatic Khá floor stated |
| Art. 8.10–11 | Eligible top graduate or national/higher award | Degree-program adjustment; see section 8 |
| Art. 8.12 | Other exceptional cases | University assessment council reviews and decides |

A classification ceiling is not expressly a numeric score cap. Preserve numeric score and effective classification separately unless an approved interpretation requires another treatment. Preserve facts, dates and provenance; resolve overlapping exceptions before activation (D04).

## 10. Civic orientation topics A and B (2026–2027)

> Supplementary material retained from the previous project guide, assembled on 4 December 2026. The linked notices have not been independently rechecked in this revision. Verify applicability, current dates and institutional assessment before operational use. Numerical penalties are governed by official appendix 6.4 and applicable verified notices, never by the former category-2 zeroing rule.

The following requirements concern HCMUS **Sinh hoạt công dân – sinh viên**. A/B topic completion is separate from the training-score categories above. An activity credited toward a topic does not, by itself, establish a numeric training-score award. The 2026–2027 rules apply to the specified cohorts and program stage; do not use a topic letter without its cohort context.

### 10.1 Start-of-year program: cohorts 2024 and 2025

- **Topic A:** Register for one assigned HCMUS class. The program includes three 75-minute in-person groups (law and intellectual property; student handbook, rules and support; political and social affairs), Moodle material on Hồ Chí Minh thought and education policy, and three named VNU-HCM MOOC components on learning, development and careers. Both the start and end attendance records must be present; attendance in another class does not count. Complete the subsequent online survey/written assignment. The [19 October 2026 supplemental notice](https://ctsv.hcmus.edu.vn/news/thong-bao-dang-ky-bo-sung-sinh-hoat-cong-dan-sinh-vien-dau-nam-chuyen-de-a-nam-hoc-2026-2027) tentatively schedules the submission for **23–30 November 2026**, pending a further notice, and states a **70% completion** threshold.
- **Topic B:** Register for and complete **two** explicitly eligible HCMUS or faculty activities, such as a seminar, training session, workshop or competition. Check that each activity notice grants start-of-year B credit to cohorts 2024/2025; a matching activity type alone is insufficient. The accumulation window runs from **January 2026 through 5 January 2027**. The 21 January B notice gave 13 December 2026, but the [8 October notice](https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-sinh-hoat-cong-dan-sinh-vien-dau-nam-nam-hoc-2026-2027) and later [19 October supplemental notice](https://ctsv.hcmus.edu.vn/news/thong-bao-dang-ky-bo-sung-sinh-hoat-cong-dan-sinh-vien-dau-nam-chuyen-de-a-nam-hoc-2026-2027) give 5 January 2027. This guide follows the later notices for the same cohort and program.
- **Evidence and completion:** The [B accumulation notice](https://ctsv.hcmus.edu.vn/news/tb-ve-viec-tich-luy-hoat-dong-cho-chuyen-de-b-trong-dot-sinh-hoat-cong-dan-sinh-vien-dau-nam-hoc-nam-hoc-2026-2027) describes a Student Affairs participation lookup, results after five days, and complaints to the organizer within 12 days of publication. Both topics and the post-A submission are required for program completion. The [15 October attendance/results notice](https://ctsv.hcmus.edu.vn/news/thong-bao-ket-qua-dang-ky-lich-sinh-hoat-cong-dan-sinh-vien-dau-nam-nam-hoc-2026-2027-chuyen-de-a) says incomplete participation leads to a semester I/2026–2027 training-score deduction. The earlier B notice specifies **20 points** if A is missing and fewer than two B activities are completed, or **10 points** if one part or the post-A submission is missing. The later A notice does not restate those amounts; verify the applicable official assessment before applying a deduction.

### 10.2 Final-year program: cohort 2023

- **Topic A:** Accumulate at least **two** activities organized by HCMUS through Student Affairs from **September 2026 through July 2027**. The activity announcement must explicitly grant final-year A credit. Eligible formats include seminars, training, workshops and competitions across civic and legal education, ethics, culture, social skills, careers, research and student health. Workshops and training must last at least 90 minutes; competitions require at least 70% completion.
- **Topic B:** Attend the faculty-organized learning activity in semester II/2026–2027 according to the faculty notice. The university notice does not provide a faculty-specific timetable.
- **Completion:** Both topics and a later survey/written assignment are required. Activity participation is considered for training score in the semester of study, without a stated numeric award in this notice. See the [21 September 2026 final-year notice](https://ctsv.hcmus.edu.vn/news/thong-bao-ve-viec-tich-luy-cac-hoat-dong-chuyen-de-a-dot-sinh-hoat-cong-dan-sinh-vien-cuoi-khoa-nam-hoc-2026-2027).

### 10.3 Implementation boundaries

- Store topic credit with the applicable cohort and orientation stage. A single `Activity.topic` value cannot express, for example, B credit for cohorts 2024/2025 and final-year A credit for cohort 2023 on the same workshop.
- Keep topic completion, participation evidence, and training-score points distinct. Do not derive `ActivityScore.base_points` from an A/B label, a competition quiz score, or a proposed category mapping.
- The Topic A and B information was assembled on **4 December 2026** from the dated notices linked above; when notices conflict, use the later notice for the same cohort and program.

## 11. Documented HCMUS activity examples

> Retained as operational examples, not as policy seeds or approved scoring assignments. Local IDs, inferred mappings, date availability, and eligibility must be verified against the current database and notice.

The [source JSON](hcmus-training-score-policy.json) contains 14 activity records. This section carries their descriptions and operational details into the guide. The `id` values are example keys rather than HCMUS activity IDs. A/B topic credit and numeric training-score points are separate facts; a proposed criterion mapping does not establish a point award.

### 11.1 Activity records

#### 11.1.1 Sinh hoạt Công dân – sinh viên đầu năm 2026–2027 (Chuyên đề A) (`a_orientation_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Chuyên đề A : gồm 5 nội dung STT Chuyên đề Hình thức học tập 1 Các vấn đề pháp luật và sở hữu trí tuệ dành cho sinh viên Trực tiếp (75 phút) 2 Cẩm nang sinh viên: Quy định, quy chế và chính sách hỗ trợ sinh viên Trực tiếp (75 phút) 3 Báo cáo thời sự chính trị - xã hội Trực tiếp (75 phút) 4 Học tập, thực hành tư tưởng, đạo đức, phương pháp, phong cách Hồ Chí Minh trong giai đoạn phát triển mới và các chủ trương, đường lối của Đảng và chính sách của Nhà nước đối với lĩnh vực giáo dục Trực tuyến trên hệ thống Moodle của Trường (sẽ có thông báo qua email sinh viên sau ngày 20/10/2026) 5 Một số kỹ năng học tập, phát triển bản thân và định hướng nghề nghiệp, sinh viên hoàn thành các nội dung dưới đây: 1. Kiến tạo hành trình đại học: Định hướng học tập và phát triển bản thân trong kỷ nguyên số. 2. Những kỹ năng cần thiết để học tập, thích nghi và phát triển. 3. Định hướng nghề nghiệp và xây dựng hồ sơ cá nhân. Hệ thống MOOC ĐHQG-HCM (theo kế hoạch của ĐHQG-HCM)

- **Organizer:** Student Affairs Office. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Leadership and Personal Development (local category ID 8; proposed mapping).
- **Schedule:** 2026-10-31 at 07:30–11:30 (class code: ĐNA_32BS); 2026-10-31 at 13:00–17:00 (class code: ĐNA_33BS / ĐNA_34BS); 2026-11-01 at 13:00–17:00 (class code: ĐNA_41BS / ĐNA_42BS). **Location:** HCMUS cơ sở Khu đô thị ĐHQG-HCM, Phường Đông Hòa.
- **Registration:** opens 2026-10-20T14:00:00+07:00; closes Not published in the cited notice; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years 2024, 2025; topic `a`. Documented Chuyên đề A for start-of-year cohorts 2024/2025.
- **Semester lookup:** `semester_id=20261`, `scoring_semester_id=20261`.
- **Proposed criterion group 2 (inferred):** Civic orientation and school-rule learning plausibly relate to compliance, but the notice does not assign a numeric criterion award.
- **Source:** [2026-10-19 notice or listing](https://ctsv.hcmus.edu.vn/news/thong-bao-dang-ky-bo-sung-sinh-hoat-cong-dan-sinh-vien-dau-nam-chuyen-de-a-nam-hoc-2026-2027), I.1–5; II.2; III.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual formatting decoded; wording is unchanged. Source section: I.1, Chuyên đề A: gồm 5 nội dung.

#### 11.1.2 Workshop Kỹ năng giao tiếp học thuật & thuyết trình khoa học (`academic_communication_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Nội dung: đến với chương trình, báo cáo viên sẽ chia sẻ đến sinh viên một số nội dung: - Hiểu đúng về giao tiếp học thuật và cách giao tiếp hiệu quả trong môi trường đại học, nghiên cứu. - Biết cách truyền tải nội dung khoa học một cách rõ ràng, mạch lạc và dễ tiếp cận. - Nâng cao kỹ năng thuyết trình khoa học, từ xây dựng nội dung đến cách trình bày trước người nghe. - Tăng sự tự tin và khả năng thuyết phục khi trình bày ý tưởng, đề tài và kết quả nghiên cứu.

- **Organizer:** Student Affairs Office. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Academic Workshop (local category ID 1; proposed mapping).
- **Schedule:** 2026-10-02 at 18:00. **Location:** Giảng đường 1, cơ sở Nguyễn Văn Cừ.
- **Registration:** opens 2026-09-26T10:00:00+07:00; closes Not published in the cited notice; capacity 300. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years 2024, 2025; topic `b`. Documented B for cohorts 2024/2025; the same event is documented as final-year A for cohort 2023, which a single Activity.topic cannot encode simultaneously.
- **Semester lookup:** `semester_id=20261`, `scoring_semester_id=20261`.
- **Proposed criterion group 1 (inferred):** The published agenda develops academic communication and research-presentation skills; no criterion code or point amount is published.
- **Source:** [2026-09-25 notice or listing](https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-workshop-ky-nang-giao-tiep-hoc-thuat-va-thuyet-trinh-khoa-hoc), Thông tin chi tiết; Nội dung; Quyền lợi tham gia.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Nội dung.

#### 11.1.3 Workshop “Bứt phá giới hạn – Chinh phục đam mê” (`psychology_workshop_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Nội dung chương trình - Nhận diện những rào cản tâm lý và giới hạn vô hình trong tiến trình phát triển ở sinh viên. - Xây dựng tư duy phát triển: Chuyển đổi trạng thái tâm lý từ "mong muốn thụ động" sang “chủ động kiến tạo” - Khám phá và nuôi dưỡng đam mê: Xác định đam mê của bản thân không phải là điều có sẵn mà là kết quả của quá trình dấn thân và tích lũy kinh nghiệm, dựa trên sự kết nối: Sở thích – năng lực bản thân – giá trị cá nhân & trải nghiệm thực tế. - Xây dựng động lực bền vững: Cung cấp phương pháp duy trì kỷ luật và sự kiên trì thay vì chỉ dựa vào cảm hứng.

- **Organizer:** Student Affairs Office. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Health and Wellbeing (local category ID 7; proposed mapping).
- **Schedule:** 2026-10-11 at 14:30. **Location:** Hội trường B, cơ sở Khu đô thị ĐHQG-HCM.
- **Registration:** opens 2026-10-03T09:00:00+07:00; closes Not published in the cited notice; capacity 400. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years 2024, 2025; topic `b`. Documented B for cohorts 2024/2025.
- **Semester lookup:** `semester_id=20261`, `scoring_semester_id=20261`.
- **Proposed criterion group:** None asserted; no numeric training-score award supplied.
- **Source:** [2026-10-02 notice or listing](https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-chuong-trinh-workshop-but-pha-gioi-han-chinh-phuc-dam-me), Mục 1–7.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Mục 6. Nội dung chương trình.

#### 11.1.4 Tập huấn phòng cháy chữa cháy, cứu nạn, cứu hộ 2026 (`fire_safety_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Nội dung chương trình: - Phổ biến kiến thức, nội quy và các biện pháp bảo đảm an toàn phòng cháy, chữa cháy trong khuôn viên Trường. - Hướng dẫn sinh viên nhận biết tín hiệu báo cháy, cách báo tin và xử lý ban đầu khi phát hiện sự cố. - Thực tập kỹ năng thoát nạn, di chuyển theo lối thoát hiểm và tập kết tại khu vực an toàn theo hướng dẫn. - Hướng dẫn sinh viên sử dụng phương tiện chữa cháy ban đầu và kỹ năng hỗ trợ người gặp nạn. - Tổ chức thực tập phương án chữa cháy, cứu nạn, cứu hộ theo tình huống giả định tại Trường, nâng cao ý thức và khả năng phối hợp của sinh viên khi xảy ra sự cố.

- **Organizer:** Student Affairs Office. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Health and Wellbeing (local category ID 7; proposed mapping).
- **Schedule:** 2026-10-30 at 14:00. **Location:** Giảng đường 1, 227 Nguyễn Văn Cừ.
- **Registration:** opens 2026-10-24T20:00:00+07:00; closes Not published in the cited notice; capacity 350. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years 2024, 2025; topic `b`. Documented B for cohorts 2024/2025 and final-year A for cohort 2023; the example uses B.
- **Semester lookup:** `semester_id=20261`, `scoring_semester_id=20261`.
- **Proposed criterion group 3 (inferred):** School safety and prevention training plausibly relates to the political/social and prevention criterion; no point assignment is published.
- **Source:** [2026-10-24 notice or listing](https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-chuyen-de-tap-huan-kien-thuc-ky-nang-va-thuc-tap-phuong-an-phong-chay-chua-chay-cuu-nan-cuu-ho-nam-2026-tai-truong-dh-khoa-hoc-tu-nh), Mục 1–7.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Mục 7. Nội dung chương trình.

#### 11.1.5 Workshop “Sơ cấp cứu: những kỹ năng cần thiết cho sinh viên” (`first_aid_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Nội dung chương trình: Giới thiệu các nguyên tắc sơ cấp cứu cơ bản, cách nhận biết và đánh giá tình huống khẩn cấp. Hướng dẫn nguyên lý và cách xử lý ban đầu các tình huống thường gặp trong đời sống như ngất, chảy máu, té ngã, chấn thương, bỏng, hóc dị vật, điện giật, đuối nước. Giới thiệu, hướng dẫn thực hành một số kỹ năng sơ cấp cứu thiết yếu thông qua tình huống thực tế, giúp sinh viên hiểu và biết cách vận dụng khi gặp tình huống tương tự. Trao đổi, giải đáp thắc mắc về sơ cấp cứu và những lưu ý để hỗ trợ người gặp nạn an toàn, đúng cách.

- **Organizer:** Student Affairs Office. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Health and Wellbeing (local category ID 7; proposed mapping).
- **Schedule:** 2026-10-31 at 14:00. **Location:** Giảng đường 1, 227 Nguyễn Văn Cừ.
- **Registration:** opens 2026-10-26T20:00:00+07:00; closes Not published in the cited notice; capacity 350. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years 2024, 2025; topic `b`. Documented B for cohorts 2024/2025.
- **Semester lookup:** `semester_id=20261`, `scoring_semester_id=20261`.
- **Proposed criterion group:** None asserted; no numeric training-score award supplied.
- **Source:** [2026-10-26 notice or listing](https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-workshop-so-cap-cuu-nhung-ky-nang-can-thiet-cho-sinh-vien), Mục 1–7.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Mục 7. Nội dung chương trình.

#### 11.1.6 Cuộc thi “KHTN ZERO+” năm 2026 (`zero_plus_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> 3. Nội dung cuộc thi: - Kiến thức pháp luật về việc phòng, chống ma túy: Luật Phòng, chống ma túy (Luật số: 120/2025/QH15 ngày 12/10/2025), Nghị định quy định chi tiết và hướng dẫn thi hành một số điều của Luật Phòng, chống ma túy (Số: 163/2026/NĐ-CP ngày 15/5/2026), Nghị định quy định xử phạt vi phạm hành chính trong lĩnh vực an ninh, trật tự, an toàn xã hội; phòng, chống tệ nạn xã hội; phòng, chống bạo lực gia đình (Số: 282/2025/NĐ-CP ngày 30/10/2025), Thông tư số 40/2026/TT-BGDĐT ngày 15/5/2026 của Bộ Giáo dục & Đào tạo Quy định về công tác sinh viên, Nghị quyết số 02-NQ/TU ngày 12/12/2025 của Thành ủy TP. Hồ Chí Minh về nâng cao hiệu quả công tác phòng, chống tội phạm và tệ nạn ma túy; phấn đấu xây dựng Thành phố Hồ Chí Minh không ma túy vào năm 2030. - Nhận diện nguy cơ: Nhận biết các dạng ma túy phổ biến hiện nay; dấu hiệu của các tình huống có nguy cơ liên quan đến ma túy; các hình thức dụ dỗ, lôi kéo phổ biến; nguy cơ từ môi trường mạng; những tình huống thực tế. - Kỹ năng phòng ngừa: Cách từ chối khi bị rủ rê, cách xử lý khi phát hiện bạn bè có nguy cơ, cách tìm kiếm sự hỗ trợ, những việc không nên tự ý thực hiện. - Mô hình “Trường học không ma túy”: Mục tiêu, nguyên tắc của mô hình; bộ tiêu chuẩn đánh giá; trách nhiệm của sinh viên; vai trò của lớp học, khoa, đơn vị và nhà trường; xây dựng môi trường học tập an toàn.

- **Organizer:** Student Affairs Office. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Health and Wellbeing (local category ID 7; proposed mapping).
- **Schedule:** 2026-10-17 (part: team round 1); 2026-10-19 to 2026-10-23 (part: individual quiz); 2026-11-01 (part: team round 2). **Location:** Moodle HCMUS for online rounds; live final venue not stated.
- **Registration:** opens Not published in the cited notice; closes Not published in the cited notice; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years 2024, 2025; topic `b`. Documented B for cohorts 2024/2025 and final-year A for cohort 2023 on 70% quiz completion; this example uses B.
- **Semester lookup:** `semester_id=20261`, `scoring_semester_id=20261`.
- **Proposed criterion group 3 (inferred):** Anti-drug education plausibly matches social and crime-prevention participation.
- **Proposed criterion group 5 (inferred):** Only a documented prize winner could plausibly match the achievement criterion; ordinary participation does not.
- **Source:** [2026-10-09 notice or listing](https://ctsv.hcmus.edu.vn/news/to-chuc-cuoc-thi-khtn-zero-nam-2026), Mục 1–4.2.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Mục 3. Nội dung cuộc thi.

#### 11.1.7 Workshop “Tuyên truyền, phổ biến, tư vấn pháp luật lao động cho sinh viên” (`labor_law_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Nội dung chương trình: Phổ biến quy định pháp luật lao động thiết thực: Tuyển dụng, thử việc; hợp đồng lao động; tiền lương; thời giờ làm việc, thời giờ nghỉ ngơi; bảo hiểm xã hội; nội quy, kỷ luật lao động; an toàn, vệ sinh lao động; phòng, chống quấy rối tình dục tại nơi làm việc; chấm dứt hợp đồng lao động; quyền, nghĩa vụ của người lao động và các rủi ro pháp lý thường gặp khi bắt đầu tham gia quan hệ lao động. Trao đổi, tư vấn & giải đáp: Trao đổi tình huống thực tế; hướng dẫn sinh viên nhận diện, phòng ngừa rủi ro và chủ động bảo vệ quyền, lợi ích hợp pháp khi tham gia thị trường lao động. Giới thiệu tổ chức Công đoàn: Tuyên truyền về vị trí, vai trò của tổ chức Công đoàn và các kênh tư vấn, hỗ trợ người lao động.

- **Organizer:** Student Affairs Office. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Leadership and Personal Development (local category ID 8; proposed mapping).
- **Schedule:** 2026-11-08 at 13:30. **Location:** Giảng đường 1, 227 Nguyễn Văn Cừ.
- **Registration:** opens 2026-11-04T14:00:00+07:00; closes Not published in the cited notice; capacity 350. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years 2023; topic `a`. Documented final-year A for cohort 2023 only; no B credit is claimed.
- **Semester lookup:** `semester_id=20261`, `scoring_semester_id=20261`.
- **Proposed criterion group 2 (inferred):** The workshop teaches legal rights and compliance, though it does not specify a training-score criterion or points.
- **Source:** [2026-11-03 notice or listing](https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-workshop-tuyen-truyen-pho-bien-tu-van-phap-luat-lao-dong-cho-sinh-vien), Mục 1–7.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Mục 7. Nội dung chương trình.

#### 11.1.8 Journal Hub 2026: The Health Era (`journal_hub_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Cuộc thi học thuật nghiên cứu khoa học Journal Hub 2026 với chủ đề “Sức khỏe và y tế con người” là sân chơi dành cho sinh viên yêu thích lĩnh vực khoa học sự sống. Cuộc thi bao gồm 3 vòng nhằm kiểm tra kiến thức chuyên môn, kỹ năng nghiên cứu, tư duy phản biện và làm việc nhóm.

- **Organizer:** Liên chi Hội Khoa Sinh học – Công nghệ Sinh học. Local organization ID 14 (Student Union) is a proposed lookup match.
- **Catalog category:** Academic Workshop (local category ID 1; proposed mapping).
- **Schedule:** HK2/2025–2026 (round count: 3). **Location:** Not published in the cited notice.
- **Registration:** opens Not published in the cited notice; closes Not published in the cited notice; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years not specified; topic `neither`. No A/B topic credit documented.
- **Semester lookup:** `semester_id=null`, `scoring_semester_id=null`.
- **Proposed criterion group 1 (inferred):** An academic research competition plausibly matches learning and research; no training-score criterion or points are documented.
- **Source:** [2026-05-10 notice or listing](https://doantn.hcmus.edu.vn/lch-sh-cnsh-cuoc-thi-hoc-thuat-journal-hub-2026-the-health-era-hk2-nh25-26/), Activity listing and linked student list.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Đoạn giới thiệu cuộc thi.

#### 11.1.9 Coding Challenge 2026 (`coding_challenge_2026`)

**Description (Original Vietnamese introduction based on the linked source, as labelled by the JSON):**

> 💻 Coding Challenge 2026 gọi tên những bạn yêu thích lập trình và thử sức cùng một hoạt động học thuật của Đoàn Khoa Công nghệ thông tin HCMUS! Cuộc thi kết hợp trực tuyến và trực tiếp, diễn ra từ 01/4 đến 05/6/2026 trong học kỳ 2 năm học 2025–2026.
>
> 📌 Theo dõi danh sách sinh viên tham gia được Đoàn Trường niêm yết; người phụ trách hoạt động là Nguyễn Thị Diễm Thúy, Ủy viên Ban Thường vụ Đoàn Khoa. #HCMUS #CodingChallenge #HocThuat

- **Organizer:** Đoàn Khoa Công nghệ thông tin. Local organization ID 14 (Student Union) is a proposed lookup match.
- **Catalog category:** Technology and Innovation (local category ID 10; proposed mapping).
- **Schedule:** 2026-04-01 to 2026-06-05 (access mode: hybrid). **Location:** Online and in person; exact venues not stated.
- **Registration:** opens Not published in the cited notice; closes Not published in the cited notice; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years not specified; topic `neither`. No A/B topic credit documented.
- **Semester lookup:** `semester_id=null`, `scoring_semester_id=null`.
- **Proposed criterion group 1 (inferred):** The source explicitly calls it an academic coding competition; a training-score award is not stated.
- **Source:** [2026-07-13 notice or listing](https://doantn.hcmus.edu.vn/dk-cntt-cuoc-thi-hoc-thuat-coding-challenge-2026-hk2-nh25-26/), Activity listing, items 1–5.
- **Description provenance:** Original Vietnamese social-media-style introduction based only on facts in the linked official source; not a quotation.

#### 11.1.10 Thành viên Đội Sinh viên Tình nguyện Khoa Công nghệ thông tin (`it_volunteer_team_2026`)

**Description (Original Vietnamese introduction based on the linked source, as labelled by the JSON):**

> 💚 Cùng nhìn lại đội hình Sinh viên Tình nguyện Khoa Công nghệ thông tin HCMUS trong học kỳ 2 năm học 2025–2026! Hoạt động được niêm yết từ 12/01 đến 17/05/2026 tại Trường ĐH Khoa học tự nhiên, ĐHQG-HCM.
>
> 📌 Danh sách thành viên do Liên chi Hội Khoa CNTT công bố ghi nhận Thái Gia Huy là Đội trưởng và người phụ trách hoạt động. Mời các bạn cùng theo dõi đội hình sinh viên tình nguyện của Khoa! #HCMUS #SinhVienTinhNguyen

- **Organizer:** Đội Sinh viên Tình nguyện / Liên chi Hội Khoa Công nghệ thông tin. Local organization ID 15 (Student Volunteer Network) is a proposed lookup match.
- **Catalog category:** Community Service (local category ID 4; proposed mapping).
- **Schedule:** 2026-01-12 to 2026-05-17. **Location:** HCMUS; campus not specified.
- **Registration:** opens Not published in the cited notice; closes Not published in the cited notice; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years not specified; topic `neither`. No A/B topic credit documented.
- **Semester lookup:** `semester_id=null`, `scoring_semester_id=null`.
- **Proposed criterion group 4 (inferred):** Volunteer-team membership suggests community service, but this source does not detail a specific service action or award.
- **Source:** [2026-06-04 notice or listing](https://doantn.hcmus.edu.vn/lch-cntt-thanh-vien-doi-sinh-vien-tinh-nguyen-hk2-nh25-26/), Activity listing, items 1–5.
- **Description provenance:** Original Vietnamese social-media-style introduction based only on facts in the linked official source; not a quotation.

#### 11.1.11 Chiến dịch tình nguyện Mùa hè xanh HCMUS 2026 (`mua_he_xanh_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Sáng 28/6, hơn 600 chiến sĩ Trường Đại học Khoa học tự nhiên, ĐHQG-HCM (HCMUS) chính thức lên đường tham gia Chiến dịch tình nguyện Mùa hè xanh lần thứ 33. Trên 12 mặt trận, đội hình và ban chức năng, sức trẻ HCMUS sẽ được tiếp nối bằng những công trình gắn với giáo dục khoa học, chuyển đổi số, bảo vệ môi trường và phục vụ cộng đồng.

- **Organizer:** HCMUS / Hội Sinh viên Trường. Local organization ID 14 (Student Union) is a proposed lookup match.
- **Catalog category:** Community Service (local category ID 4; proposed mapping).
- **Schedule:** 2026-06-28 (period note: Campaign work June–August 2026). **Location:** TP. Hồ Chí Minh, Đồng Tháp, Vĩnh Long.
- **Registration:** opens Not published in the cited notice; closes Not published in the cited notice; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years not specified; topic `neither`. No A/B topic credit documented.
- **Semester lookup:** `semester_id=null`, `scoring_semester_id=null`.
- **Proposed criterion group 4 (inferred):** The official university report describes concrete community education, digital access, environmental and social-support actions.
- **Source:** [2026-06-28 notice or listing](https://hcmus.edu.vn/dua-tri-thuc-khoa-hoc-tu-giang-duong-den-cong-dong-thong-qua-chien-dich-tinh-nguyen-mua-he-xanh/), Opening; “Các đội hình gắn với nhiều nhu cầu của cộng đồng”; “Từ giáo dục khoa học đến chuyển đổi số và an sinh xã hội”.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Đoạn mở đầu bài viết.

#### 11.1.12 Giải Bóng đá sinh viên HCMUS Cup 2026 (`hcmus_cup_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Tuyển chọn các sinh viên có năng khiếu, có chất lượng cao từ các khoa, bổ sung thành viên cho các đội tuyển thể thao tham dự Hội thao sinh viên ĐHQG-HCM năm 2026. Là sân chơi giao lưu, học hỏi, nâng cao thể chất tinh thần của sinh viên sau các giờ học tập tại Trường.

- **Organizer:** HCMUS / Phòng Công tác Sinh viên; CLB Bóng đá đăng cai. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Sports and Recreation (local category ID 9; proposed mapping).
- **Schedule:** 2026-04-13 to 2026-04-23. **Location:** Nhà tập luyện Thể dục thể thao, cơ sở Đông Hòa.
- **Registration:** opens Not published in the cited notice; closes 2026-04-03T17:00:00+07:00; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years not specified; topic `neither`. No A/B topic credit documented.
- **Semester lookup:** `semester_id=null`, `scoring_semester_id=null`.
- **Proposed criterion group 3 (inferred):** The official notice identifies a sport and confirms score credit but does not specify the criterion or individual points.
- **Team limits:** 12 men's teams, 8 women's teams, 8–12 players per team. These are team limits, not an individual capacity.
- **Source:** [2026-03-24 notice or listing](https://ctsv.hcmus.edu.vn/news/thong-bao-giai-bong-da-sinh-vien-hcmus-cup-2026), Purpose; time, venue and eligibility; registration; participant benefits.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: Mục đích, yêu cầu.

#### 11.1.13 Lễ tuyên dương danh hiệu Sinh viên 5 tốt HCMUS năm học 2024–2025 (`student_5_good_awards_2026`)

**Description (Original Vietnamese introduction based on the linked source, as labelled by the JSON):**

> 🏅 Chúc mừng những gương mặt được tuyên dương danh hiệu “Sinh viên 5 tốt” HCMUS năm học 2024–2025! Lễ tuyên dương diễn ra ngày 08/01/2026 tại cơ sở 227 Nguyễn Văn Cừ, trong học kỳ 1 năm học 2025–2026.
>
> 📌 Hội Sinh viên Trường đã niêm yết danh sách ban tổ chức, người tham gia và sinh viên được khen thưởng. Cùng nhìn lại buổi lễ và chúc mừng các cá nhân có tên trong danh sách khen thưởng! #HCMUS #SinhVien5Tot

- **Organizer:** Hội Sinh viên Trường. Local organization ID 14 (Student Union) is a proposed lookup match.
- **Catalog category:** Cultural Event (local category ID 5; proposed mapping).
- **Schedule:** 2026-01-08. **Location:** 227 Nguyễn Văn Cừ, Phường Chợ Quán.
- **Registration:** opens Not published in the cited notice; closes Not published in the cited notice; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years not specified; topic `neither`. No A/B topic credit documented.
- **Semester lookup:** `semester_id=null`, `scoring_semester_id=null`.
- **Proposed criterion group 5 (inferred):** Only a documented awardee plausibly satisfies the achievement criterion; ceremony attendance alone does not.
- **Source:** [2026-01-19 notice or listing](https://doantn.hcmus.edu.vn/le-tuyen-duong-danh-hieu-sinh-vien-5-tot-truong-dai-hoc-khoa-hoc-tu-nhien-dhqg-hcm-nam-hoc-2024-2025/), Activity listing, items 1–5.
- **Description provenance:** Original Vietnamese social-media-style introduction based only on facts in the linked official source; not a quotation.

#### 11.1.14 Cuộc thi trực tuyến “HCMUS: Unlock the Rules” 2026 (`unlock_rules_2026`)

**Description (Official Vietnamese excerpt, as labelled by the JSON):**

> Nội dung: Bộ câu hỏi tập trung vào việc tìm hiểu các văn bản, quy định, quy chế hiện hành của Trường, Đại học Quốc gia TP. Hồ Chí Minh và Bộ Giáo dục & Đào tạo, bao gồm: Quy chế đào tạo trình độ đại học (theo Thông tư số 08/2021/TT-BGDĐT ngày 18/3/2021 của Bộ Giáo dục & Đào tạo); Quy chế công tác sinh viên đối với chương trình đào tạo đại học hệ chính quy (theo Thông tư số 10/2016/TT-BGDĐT ngày 05/4/2016 của Bộ Giáo dục & Đào tạo); Nội quy cơ quan, Trường ĐH Khoa học tự nhiên; Quy định về công tác khảo thí của Trường Đại học Khoa học tự nhiên, Đại học Quốc gia Thành phố Hồ Chí Minh (theo Quyết định số 2906/QĐ-KHTN ngày 16/10/2024 của Hiệu trưởng Trường Đại học Khoa học tự nhiên, ĐHQG-HCM); Quy định công tác khen thưởng, kỷ luật sinh viên (theo Quyết định số 2738/QĐ-KHTN ngày 12/12/2023 của Hiệu trưởng Trường Đại học Khoa học tự nhiên, ĐHQG-HCM); Quy chế Đánh giá kết quả rèn luyện sinh viên hệ chính quy (theo Quyết định số 1028/QĐ-KHTN ngày 04/9/2020 của Hiệu trưởng Trường Đại học Khoa học tự nhiên, ĐHQG-HCM).

- **Organizer:** HCMUS / Phòng Công tác Sinh viên. Local organization ID 13 (Student Affairs Office) is a proposed lookup match.
- **Catalog category:** Leadership and Personal Development (local category ID 8; proposed mapping).
- **Schedule:** 2026-03-15 to 2026-03-18 (access mode: online). **Location:** Microsoft Forms online quiz.
- **Registration:** opens Not published in the cited notice; closes Not published in the cited notice; capacity Not published in the cited notice. Times with offsets are retained from the JSON.
- **Eligibility and topic:** enrollment years 2024, 2025; topic `b`. Documented Chuyên đề B credit for cohorts 2024/2025 if the individual answer exceeds 28/40 correctly.
- **Semester lookup:** `semester_id=null`, `scoring_semester_id=null`.
- **Proposed criterion group 2 (inferred):** The quiz tests school regulations, but its notice does not state a score criterion or numeric award.
- **Source:** [2026-03-14 notice or listing](https://ctsv.hcmus.edu.vn/news/thong-bao-cuoc-thi-truc-tuyen-hcmus-unlock-the-rules-2026), Time and audience; II. Content and format; participation recognition.
- **Description provenance:** Copied from the linked official Vietnamese source, with HTML entities and visual Markdown markers decoded; wording is unchanged. Source section: II. Nội dung và hình thức.

### 11.2 Interpretation and import limits

- JSON criterion groups are inferred example groupings: 1 = academic/research, 2 = rules/compliance, 3 = social/cultural/sport/prevention, 4 = community, and 5 = achievements/incentives. They are not official activity assignments or point awards. Under the handbook framework, group 5 corresponds broadly to additional incentives; group 6 is deductions. All proposed mappings must be reviewed against the new appendix numbers and eligibility requirements; do not reuse former rule IDs or treat these group suggestions as approved awards.
- Local organization ID 13 denotes Student Affairs Office. IDs 14 (Student Union) and 15 (Student Volunteer Network) are broader umbrella lookups for named association or volunteer units; verify ownership before import. All activity-to-category and organizer mappings are proposed, not IDs from the notices.
- The seven 2025–2026 examples have `null` semester and scoring-semester IDs because the previous guide did not have a matching seeded semester at the time. They cannot be imported as published activities until that lookup exists. Among these seven, only `unlock_rules_2026` has documented B credit for cohorts 2024/2025.
- One `Activity.topic` value cannot represent B credit for cohorts 2024/2025 and final-year A credit for cohort 2023 on the same event. Preserve the cohort-specific evidence in addition to the example topic field.
- A missing event end time, registration closing clock time, venue, capacity, or eligibility is left as unknown. Do not invent agendas, attendance requirements, registration windows, or numeric points from sparse listings.
- Scoreable achievement requires person-level evidence. ZERO+ incentives concern documented prize winners; the Sinh viên 5 tốt example concerns named awardees rather than everyone at the ceremony. Volunteer-team membership alone does not prove a specific scoreable service action.

## 12. Institutional assessment, publication and appeals

Source: Articles 1–3 and 9–12, pp. 116–117, 122–125. Assessment supports ethics, lifestyle, knowledge, skills, attitudes and social responsibility. It must be objective, accurate, fair, transparent, equitable and student-centered; protect student rights, support development planning, use information technology and coordinate responsible units.

### 12.1 Assessment lifecycle (Article 9)

1. At the beginning of the academic year, Student Affairs (Phòng Công tác Sinh viên) develops and communicates the assessment plan to faculties, Youth Union and Student Association.
2. Students self-assess each semester using the appendix criteria.
3. At the end of each month and semester, faculties and student organizations update student achievements and participation lists for their activities according to the agreed Student Affairs method.
4. Student Affairs publishes provisional semester results by student email, receives feedback, supplementary evidence and correction requests for **15 days from publication**, and sends before/after adjustment results to the faculty assessment council.
5. Student Affairs corrects and supplements results under the regulation and submits them to the university assessment council for consideration and agreement.
6. Student Affairs publishes official results by student email and records them in student-management records and the training-score tracking system.

### 12.2 Assessment authority (Article 10)

- University council: chaired by the Rector or authorized Vice Rector; standing member is the Head of Student Affairs; other members include faculty-council representatives, training-office leadership and standing representatives of the university Youth Union and Student Association. It advises the Rector on recognition of results, considers faculty proposals, and recommends recognition.
- Faculty council: chaired by the Dean or authorized Vice Dean; includes student assistants, academic advisers/class teachers, faculty Youth Union and Student Association representatives and class officer representatives. It ensures fair assessment, agrees on faculty results, recommends provisional-score changes and authorizes a representative to present the faculty's recommendations at university council.

### 12.3 Use of results and appeal (Articles 11–12)

- Store semester and academic-year results in the student record. The university uses them for quality assurance/accreditation, scholarship and commendation decisions, discipline, continuation of study, residence, student employment, fee/service concessions and other priorities.
- Record the degree-program result in the graduation academic record and student file. Excellent results may lead to university commendation and recommendation for VNU Director commendation.
- Article 11.4 states that weak/poor ratings for two consecutive main semesters for the first occurrence lead to consideration of a warning; a second occurrence of two consecutive weak-rated main semesters leads to expulsion. Preserve the source wording; disciplinary workflow and interpretation of the second condition are outside scoring automation. Do not issue sanctions solely from calculated scores.
- Students may appeal according to applicable law and university appeal procedure. For academic-year/degree-score discrepancies caused by semester results being recorded differently from officially published scores, students contact Student Affairs directly or by email for checking and correction.

**Project scope boundary:** The regulation is recorded in full at the level of substantive requirements. F7/F10 currently manage participation, evidence, authorized decisions and score calculation; these are not themselves institutional publication or council approval of final semester scores. Full self-assessment/council/final-publication workflow, degree-wide adjustments and disciplinary enforcement require an explicit project scope decision before implementation. A computed authoritative-for-system result must not be described as institutionally final without that provenance. If the product implements Article 9 feedback windows, anchor them to provisional publication; existing per-request windows or organizer-specific complaint periods are separate controls, not automatic substitutes for the 15-day period.

## 13. Implementation contract (project design, not additional institutional rules)

### 13.1 Policy identity and configuration

Use a new immutable policy identity for this handbook-based catalogue; proposed key `hcmus-1028-2020-handbook-v1`. The key is an internal version label, not a new Decision number or official effective date. Keep the previous `hcmus-1028-2020-v1` data and interpretation available for existing references and reconciliation. Do not reuse its section/rule keys by numerical resemblance, alter the old seed/migrations, or silently recompute historical results.

Retain the `TrainingPolicy` / `TrainingPolicySection` / `TrainingPolicyRule` versioned catalogue, `SemesterTrainingPolicy` publication and approved historical bindings. Store structured, validated configuration in existing JSONB fields or a minimal compatible extension. A configuration is executable only when validated against a supported evaluator version and an approved interpretation. A published policy is immutable; new policy parameters use a new version. Exact catalogue and interpretation fingerprint must be verified. A local testing binding is not institutional approval for hosted deployment.

The desired configuration model describes the following without hardcoding each appendix rule in application code:

| Configuration aspect | Required information |
|---|---|
| Policy | Source, immutable version, supported evaluator revision, applicability, publication/approval, official semester rule |
| Category | Stable identity, label, polarity (award/deduction), optional cap, order |
| Rule | Policy-scoped ID, official appendix reference, description, contribution type, amount/outcome/band, eligibility and evidence requirements |
| Frequency | Versioned frequency and group determine whether the identity is a semester assessment or a repeatable occurrence. Unspecified frequency uses one reviewed assessment per semester. |
| Eligibility | Verified inputs and predicates (role, level, first round, attendance, certification, academic facts, duration) |
| Entitlement | Stable verified occurrence/achievement identity; independence/exclusion, outcome selection and explicit limits |
| Assessment | Total floor and cap, continuous classification thresholds, special-case predicates, classification ceilings, not-assessed outcomes and permitted overrides |
| Aggregation | Assessed semester population, arithmetic mean, applicable degree adjustments |

Use a bounded set of typed operations (fixed, ranges, deltas, reviewed outcomes, role/level selection, signed contribution, explicit maximum/exclusion and override). Do not execute arbitrary code from policy JSON. Reject unsupported configuration, invalid bands, unresolved required inputs and inconsistent policy references. Adding a criterion within existing supported operations should require only versioned configuration; new operations may still require code and schema support.

### 13.2 Evidence, awards and historical integrity

- Preserve existing evidence review, revisions, revocations, actor/faculty scope, audit, transaction atomicity, idempotency, and entitlement comparison across UC-21/22/25/26/33. Distinguish a real occurrence from an internal readable occurrence code. Repeated imports and retries must not mint additional credit. An approved correction preserves the identity and changes the effective revision only.
- Derive occurrence scope, entitlement grouping and repeatability from the bound policy configuration. Managers supply the verified issuer or achievement reference for repeatable entries. The evidence workflow generates the canonical reference and display code and reuses that identity for corrections and revocations.
- Authorized Managers may enter verified non-activity facts and outcomes through the existing review workflow. The handbook release uses this workflow for academic and administrative inputs without an academic-system integration (D14).
- Ordinary activity base awards remain nonnegative; deductions are signed policy contributions backed by reviewed evidence, not negative Participation awards or arbitrary negative Recognition entries. Verify existing writer/reader constraints and add a dedicated typed representation only if the existing evidence model cannot express it safely.
- A source fact can be verified zero, verified positive/negative, unknown, pending, revoked or not applicable. Keep assessment result status separate from amount; absence of a row does not prove compliance, non-compliance, or zero.
- Activity categories and orientation A/B credit are classification/eligibility information only. An organizer must select a compatible approved rule and scoring mode. A proposed topic or catalogue mapping is not award authority. The historical policy and designated semester govern actual scoring.
- Preserve official Participation snapshots and confirmation eligibility. An ordinary rule can depend on completion of the first round (1.6, 3.1); do not automatically reinterpret this as every session for every criterion. Keep the existing activity-level minimum/mandatory-session checks and establish any additional policy-specific eligibility with appropriate evidence.
- For UC-22 and UC-33, accept only verified term/occurrence facts and approved correction authority. For UC-25, validate the reviewed external occurrence, legal/organizational qualifications and compatible rule. UC-26 missing-base-award remedy remains attached to eligible existing Participation; do not fabricate attendance or change award identity to accommodate the new policy.
- For any already-bound semester, obtain a reviewed transition/correction strategy before replacing an erroneous binding. Preserve prior policy/evidence lineage, never bypass immutability triggers, and never bulk-rebind existing records solely by new source numbering. Existing local demo data may be superseded only through a deliberately approved test-data procedure. Historical institutional data require their own approved provenance.

### 13.3 Cross-function contracts and migration

Use one authoritative scoring engine for UC-24, Dashboard, Reports and the AI owned-score tool. Expose the correct versioned category labels, signed deductions, assessment status, total and effective classification. Do not reinterpret legacy category 6 as deductions for old-policy results. Keep separate populations and measures in Reports. AI policy search should retrieve the applicable version of the official handbook-derived content; embeddings or retrieved text cannot authorize a numerical award.

Check all consumers for nonnegative-only amount validation, fixed category caps/labels, assumptions that all six categories are positive, hardcoded rule keys/groups, and immutable interpretation fingerprints. Keep Activity classification distinct from awarding. Prefer backward-compatible response extensions; version any incompatible response. Review Admin publication and role restrictions, including the hosted RLS model.

Add new forward-only migrations as needed, using the existing pinned numbered migration plans and separate hosted migration reconciliation. Existing migrations 033–036 and history must remain unchanged. Do not reset the persistent database or deploy hosted changes as part of documentation replacement. Prove fresh, F7/F10-origin and dev-origin compatibility for impacted schema changes; do not repeat unrelated regression suites solely because this document changed.

## 14. Interpretation register — approved project decisions and open gates

These are deliberate gaps in the source or decisions about project scope, not missing transcriptions. No row below is an assertion that the university has adopted a particular interpretation. Implement the unambiguous cases first. Gate affected authoritative results until the applicable decision or source fact is established; do not silently apply the old guide to fill gaps.

| ID | Issue | Source and project treatment |
|---|---|---|
| D01 | Semester lower bound | Approved project decision. Clamp the final total to [0, 100] after category caps and signed deductions. Article 4 supplies the ceiling and uncapped deductions. |
| D02 | Summer occurrence attribution | Art. 4.5(a) excludes summer-semester time for standard programs. Do not assign to an adjacent official semester without authoritative guidance. |
| D03 | Fractions and rounding | Approved project decision. Apply the continuous thresholds 90, 80, 65, 50 and 35 to the unrounded score. Preserve the precision of assessed-semester means. |
| D04 | Multiple special cases | Art. 8 gives ceilings, exact 50 and non-assessment but not precedence for every overlap. Do not invent a numeric ceiling from a classification ceiling; review conflicting statuses. |
| D05 | Academic bands | 1.3 says maintain Excellent classification; confirm the academic metric and interaction with 1.4. Do not assume previous training-score classification is the academic metric. |
| D06 | Frequency and duration | Approved project default for unspecified frequency is one reviewed assessment per criterion group per semester, including 4.2. For 4.3, the measurement and proof of one week of actual service still require review. |
| D07 | Disciplinary events | 6.5–6.6 specify semester of receipt; establish treatment of multiple decisions, changed sanctions, overlapping disciplinary periods and retractions. |
| D08 | Degree awards | Arts. 8.10–11 give +10/+5; confirm combination, repeated awards and final cap after these adjustments, as well as full-program proof. Degree workflow can be out of MVP scope. |
| D09 | Delayed graduation | Art. 8.8 literally says `nếu không vi phạm pháp luật và bị kỷ luật`; the relationship between absence of legal violation and disciplinary status is textually ambiguous. Do not silently insert a missing negation or implement automatic deduction exemption without clarification. |
| D10 | Cross-criterion stacking | Approved project decision. Claims for the same achievement never stack automatically. Apply the explicit highest-outcome and exclusion rules for 5.1, 5.2, 5.11 and 2.3. Hold other overlaps, such as participant and organizer on the same activity, for a reviewed determination. |
| D11 | Institutional finality | Art. 9 official publication requires council workflow and Student Affairs publication. Determine what is in the project scope; distinguish calculated results from institutionally published results. |
| D12 | Policy transition | Decide authority, applicable semesters and handling of prior local/demo bindings and real historical scores. A source correction is not itself permission to mutate a published binding. |
| D13 | Additional special circumstances | Art. 8.9 includes one-parent orphanhood and exceptional family circumstances more broadly than the explicit appendix amounts. Obtain authorized special-case decisions rather than inventing additional values. |
| D14 | Evaluation inputs | Approved project decision. Use authorized Manager-reviewed evidence for non-activity inputs, including academic, feedback and disciplinary facts. Academic-system integration is outside the scope of this release. |
| D15 | Provisional feedback dates | Art. 9 specifies 15 days from publication. Confirm exact time-of-day, inclusive/exclusive closing boundary, extensions and how this interacts with current request windows and routing. |

## 15. Reference verification cases

These cases test the handbook rules and ordinary arithmetic, not completeness of a real student's assessment. Unless explicitly stated, assume verified inputs, applicable policy, no competing entitlement or exceptional context, and authorized eligibility. Do not treat illustrative contributions as institutional test approvals.

| Test | Input | Expected |
|---|---|---|
| T01 | GPA 5.0, 6.5, 8.0, 9.0 and 10.0, evaluated independently | 5, 7, 10, 15 and 15 points |
| T02 | GPA improvements 0.05, 0.1, 0.2, 0.4, 0.6 and 0.8 | 0, 2, 4, 6, 8 and 10 points |
| T03 | 1.1 +15, GPA 9.2 +15, one eligible 1.9 seminar +5 | Raw 35; category 1 contribution 30 |
| T04 | Capped category contributions [30, 20, 25, 25, 30], deductions -25 | Raw 105; semester 100, not 75 |
| T05 | Capped category contributions [30, 20, 25, 25, 20], deductions -45 | Semester 75; deduction is not limited to 20 |
| T06 | Course-feedback ratio exactly 50%; then >50% with other applicable 2.2 facts satisfied | No award at 50%; +5 when eligible |
| T07 | 4.3 verified actual service 23 hours; then 24 hours below one week | +5; +10 respectively |
| T08 | 6.4 incomplete required attendance; full attendance with failed/missing assessment, independently | -20; -10 respectively; never both for the same round |
| T09 | 5.1 eligible international medal and lower national medal for same commendation subject | Highest form only, +20; 5.2 cannot also award same case |
| T10 | Two distinct independently verified eligible 5.4 papers in publication semester | Raw 50, category 5 capped at 30 |
| T11 | Two verified eligible blood donation certificates in the same semester | A single reviewed 4.2 assessment awards +10 |
| T12 | Numeric ordinary result 92 during reprimand | Effective classification no higher than Khá; separate -10 if 6.5 applies in that semester; do not subtract twice or invent a numeric ceiling |
| T13 | Temporary leave/no course registration per Art. 8.5, no conflicting special case | 50, Trung bình |
| T14 | Suspended semester or expelled student | Not assessed, not numeric zero |
| T15 | Assessed main semesters 80 and 90, one unassessed semester | Mean 85; exclude unassessed semester |
| T16 | Repeat exact manual/import/request operation with same verified occurrence | Same effective entitlement, no additional award |
| T17 | Unknown compliance or missing input | Incomplete/unavailable affected result, not an assumed +15 or penalty |
| T18 | 20261 bound to legacy policy; new term bound to new handbook policy | Each uses its own immutable rules and category meanings; no reinterpretation of old history |
| T19 | A/B topic credit only, no approved numeric rule/evidence | Topic credit only; no inferred numerical award |
| T20 | Standard-program occurrence during summer or at calendar boundary | Summer attribution review-gated; boundary resolves at most one applicable official interval |
| T21 | Capped category total 15 and signed deductions -25 | Semester total 0, with -25 preserved in the deduction category |
| T22 | Verified scores 89.99 and 90, without disciplinary ceilings | Good and Excellent respectively |
| T23 | Two otherwise eligible role claims for the same achievement without configured precedence | Hold for review before scoring either claim |

## Source handling and change control

This handbook-derived document is the source reference for the next policy implementation, not an instruction to activate an unverified rule. Retain source page/appendix references when translating the tables to machine-readable configuration. Keep the historical Markdown and policy metadata available through Git for provenance. The retained 2026–2027 notices and examples in sections 10–11 do not replace the official numerical framework in sections 1–9. Any decision resolving section 14 must record who approved it, supporting source, applicability and effective interpretation version, with corresponding tests. No deployment or data migration was performed in preparing this file.
