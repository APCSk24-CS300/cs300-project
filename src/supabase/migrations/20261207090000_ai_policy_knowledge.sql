-- Retrieval (RAG) over the training policy for the AI assistant (src/specs/010-rag-section-suggestions).
-- 1. TrainingPolicySectionText: a title, a short summary and Vietnamese keywords for each of the 29 policy sections, paraphrased
--    from docs/assets/training-score-policy.md (which keeps authority). TrainingPolicySection itself is immutable, so the text
--    lives beside it. The activity form lists sections with these titles; the AI index embeds them.
-- 2. ai_training_section_v: the only way the ai_gateway role reads the policy (section, text and rule descriptions; no evidence).
-- 3. ai_gateway may now write AiKnowledgeChunk (an Ai* table, design 6.4) so the server can index the sections itself.
-- Idempotent: safe on an empty database and on one that already ran it. Re-running db/ai_schema.sql revokes the ai_gateway grants
-- below; run this migration again afterwards (it is skipped by migrate.sh once recorded, so use psql -f directly).
BEGIN;

CREATE TABLE IF NOT EXISTS "TrainingPolicySectionText" (
 policy_key text NOT NULL,
 section_key text NOT NULL,
 title text NOT NULL CHECK (btrim(title) <> ''),
 summary text NOT NULL CHECK (btrim(summary) <> ''),
 keywords text NOT NULL DEFAULT '',
 PRIMARY KEY (policy_key, section_key),
 FOREIGN KEY (policy_key, section_key) REFERENCES "TrainingPolicySection"(policy_key, section_key)
);

INSERT INTO "TrainingPolicySectionText" (policy_key, section_key, title, summary, keywords) VALUES
 ('hcmus-1028-2020-v1','1.1','Academic regulations','Complying with the rules on study, assessments and examinations (+5); a recorded academic breach is a deduction (-10 per violation). Not an activity type: it is assessed per semester.','quy chế học tập, thi cử, vi phạm học thuật'),
 ('hcmus-1028-2020-v1','1.2','Academic performance (GPA)','Points from the semester GPA band (+5, +7, +10) and from a positive GPA increase over the previous semester (+2 to +10). Assessed from grades, not from activities.','điểm trung bình, GPA, kết quả học tập'),
 ('hcmus-1028-2020-v1','1.3.1','Student research, S-Ideas and comparable programs','Taking part in student scientific research programs such as S-Ideas, Euréka or similar research contests (+5 per program) and prizes at university level (+7 to +10) or city/VNU-HCM level and above (+15).','nghiên cứu khoa học sinh viên, S-Ideas, Euréka, đề tài nghiên cứu, ý tưởng sáng tạo'),
 ('hcmus-1028-2020-v1','1.3.2','Academic competitions','Academic or subject competitions organized by Youth Union units or equivalent organizers, e.g. Olympiad, programming contest, coding challenge, hackathon: qualifying-round participation (+5), prizes (+7 to +15), organizing committee member (+10) or collaborator (+5).','cuộc thi học thuật, Olympic, thi lập trình, coding challenge, hackathon, ban tổ chức'),
 ('hcmus-1028-2020-v1','1.3.3','Academic clubs and laboratories','Regular involvement in an academic club, study group or research laboratory (+5 per semester).','câu lạc bộ học thuật, phòng thí nghiệm, nhóm học tập'),
 ('hcmus-1028-2020-v1','1.3.4','Research meetings, seminars and specialist sessions','Attending or organizing a university-unit academic seminar, workshop, scientific talk, journal club or specialist session (+5 per activity, at most 2 per semester).','hội thảo khoa học, seminar, workshop học thuật, sinh hoạt chuyên đề, báo cáo chuyên môn'),
 ('hcmus-1028-2020-v1','1.3.5','Scientific publications','Authoring a scientific paper in peer-reviewed conference proceedings or a domestic or international journal (+10 per paper).','bài báo khoa học, công bố, hội nghị, tạp chí'),
 ('hcmus-1028-2020-v1','2.1','Compliance with university rules','No violation of university regulations (+15); reprimand (-5) or warning-level discipline (-15). Assessed per semester, not an activity type.','nội quy, quy chế nhà trường, kỷ luật, khiển trách, cảnh cáo'),
 ('hcmus-1028-2020-v1','2.2','Promoting rules, environment and resource conservation','Activities that promote regulatory compliance, a clean campus environment, protection of public property or saving resources, e.g. campus clean-up, green campus or energy-saving campaigns (+5 per occurrence, +5 more with an award). Certificate from the organizer.','tuyên truyền nội quy, môi trường, vệ sinh khuôn viên, tiết kiệm, bảo vệ tài sản'),
 ('hcmus-1028-2020-v1','2.3','Campus security, order and safety','Contributing to campus security, public order or safety, e.g. fire safety and rescue training, first-aid or safety teams, the campus civility team or Youth Route self-management team (+5, more with an award or leader commendation).','an ninh trật tự, phòng cháy chữa cháy, cứu nạn cứu hộ, an toàn, đội văn minh học đường'),
 ('hcmus-1028-2020-v1','2.4','Student feedback surveys','Taking part in student feedback surveys about courses or programs (up to +10 per semester, entered as a reviewed total).','khảo sát, lấy ý kiến sinh viên, đánh giá môn học'),
 ('hcmus-1028-2020-v1','2.5','Mandatory civic orientation sessions','Missing the required start-of-year, start-of-program or end-of-program civic orientation sessions (Sinh hoạt công dân) sets category 2 to zero. Activities for topic A/B credit are tracked separately and give no points by themselves.','sinh hoạt công dân, tuần sinh hoạt công dân, chuyên đề A, chuyên đề B'),
 ('hcmus-1028-2020-v1','3.1','University-level and higher competitions (non-academic)','Political, cultural, artistic, sports or social competitions at university level or above, e.g. football or sports tournaments, singing, debate, quizzes on rules or law: participation (+3), semifinal (+5), prizes (+7 to +10), organizing committee (+5) or collaborator (+3). All required sessions must be attended.','cuộc thi văn nghệ, thể thao, giải bóng đá, hội thao, tìm hiểu pháp luật, rung chuông vàng'),
 ('hcmus-1028-2020-v1','3.2','Healthy Youth certification','Obtaining the Healthy Youth (Thanh niên khỏe) certification (+3 per occurrence).','thanh niên khỏe, rèn luyện thể chất, chạy bộ'),
 ('hcmus-1028-2020-v1','3.3','Political, social, cultural and sports education activities','Attending political, social, cultural, artistic or sports educational activities organized by the university, a faculty, the dormitory or the Youth Union / Student Association, e.g. soft-skill or career workshops, talks, exhibitions, cultural events (+5 per occurrence, at most 2 per semester).','hoạt động chính trị xã hội, văn hóa nghệ thuật, kỹ năng mềm, workshop kỹ năng, tọa đàm, hướng nghiệp, sự kiện văn hóa'),
 ('hcmus-1028-2020-v1','3.4','Major volunteer campaigns','Effective participation in a major volunteer campaign such as Green Summer (Mùa hè xanh), Exam Support (Tiếp sức mùa thi) or Spring Volunteer (+7 per activity; +9 or +10 for outstanding volunteer or team-leader titles).','chiến dịch tình nguyện, Mùa hè xanh, Tiếp sức mùa thi, Xuân tình nguyện'),
 ('hcmus-1028-2020-v1','3.5','Faculty-level and higher activities and mobilizations','Joining activities or organized mobilizations at faculty level or above, e.g. ceremonies, audience mobilization, opening or award events (+3 per occurrence, at most 4 per semester).','hoạt động cấp khoa, lễ, tuyên dương, cổ vũ, huy động lực lượng'),
 ('hcmus-1028-2020-v1','3.6','Hobby and interest clubs','Being a member of a hobby or interest club, e.g. music, sports, art or language clubs (+5 per semester).','câu lạc bộ sở thích, CLB văn nghệ, CLB thể thao, đội nhóm'),
 ('hcmus-1028-2020-v1','4.1','Voluntary blood donation','Donating blood voluntarily (+5 per donation).','hiến máu tình nguyện, ngày hội hiến máu'),
 ('hcmus-1028-2020-v1','4.2','Volunteer activities during the semester','Taking part in volunteer activities during the semester, e.g. charity, community service, teaching children, environmental volunteering (+5 per occurrence); active member of a volunteer organizing committee (+2).','tình nguyện, thiện nguyện, công tác xã hội, từ thiện, đội sinh viên tình nguyện'),
 ('hcmus-1028-2020-v1','4.3','Lawful community activities run locally or by social organizations','Lawful community activities organized by the local authority or social organizations outside the university (+5 per occurrence with a participation certificate, +5 more with a commendation).','hoạt động cộng đồng địa phương, tổ chức xã hội, phường xã'),
 ('hcmus-1028-2020-v1','4.4','Social and community activities of the faculty, Youth Union or Student Association','Social or community activities organized by the faculty, the Youth Union, the Student Association or their faculty-level units, e.g. legal-awareness or labor-law outreach, community talks (+5 per occurrence, at most 2 per semester).','hoạt động xã hội cấp khoa, Đoàn, Hội sinh viên, tuyên truyền pháp luật, tư vấn'),
 ('hcmus-1028-2020-v1','4.5','Security and safety in the residential community','Helping maintain security, public order or social safety where the student lives (+5, +10 more with an award).','an ninh khu dân cư, trật tự địa phương'),
 ('hcmus-1028-2020-v1','4.6','Compliance with the law','No violation of Party guidelines, state policies or laws (+10); a violation is a deduction (-15). Assessed per semester, not an activity type.','chấp hành pháp luật, vi phạm pháp luật'),
 ('hcmus-1028-2020-v1','5.1','Class, Youth Union and Student Association officers','Performance of class officers and Youth Union / Student Association officers, decided by class vote (+2 to +5, -2 for failing duties).','ban cán sự lớp, cán bộ Đoàn, cán bộ Hội'),
 ('hcmus-1028-2020-v1','5.2','Class contributions by all students','Attending all class, Youth Union branch and Student Association branch activities (+5), being an active class contributor (+5) or helping peers (+1), decided by class vote.','sinh hoạt lớp, chi đoàn, chi hội, hỗ trợ bạn học'),
 ('hcmus-1028-2020-v1','6.1','Commendations for exceptional achievements','Commendation for exceptional academic or personal-development achievements at university level (+5) or at city, VNU-HCM or higher level (+10), e.g. Sinh viên 5 tốt awardees.','khen thưởng, tuyên dương, Sinh viên 5 tốt, thành tích xuất sắc'),
 ('hcmus-1028-2020-v1','6.2','Students who have lost both parents','Additional incentive for a student who has lost both parents, with certification (+20 per semester). Not an activity type.','mồ côi, hoàn cảnh đặc biệt'),
 ('hcmus-1028-2020-v1','6.3','Students in exceptional financial hardship','Additional incentive for a student from a certified poor or near-poor household (+20 per semester). Not an activity type.','hộ nghèo, cận nghèo, khó khăn tài chính')
ON CONFLICT (policy_key, section_key) DO UPDATE
 SET title = EXCLUDED.title, summary = EXCLUDED.summary, keywords = EXCLUDED.keywords;

-- Every published section has its text: a section added later without text would be invisible to the form and the index.
DO $$
DECLARE missing text;
BEGIN
 SELECT string_agg(s.policy_key || ' ' || s.section_key, ', ') INTO missing
 FROM "TrainingPolicySection" s
 LEFT JOIN "TrainingPolicySectionText" t USING (policy_key, section_key)
 WHERE t.section_key IS NULL;
 IF missing IS NOT NULL THEN RAISE EXCEPTION 'Training policy sections without text: %', missing; END IF;
END $$;

-- Read-only view for the AI module: public policy text only, never evidence or scores of a person.
CREATE OR REPLACE VIEW ai_training_section_v AS
SELECT s.policy_key, s.section_key, s.category, t.title, t.summary, t.keywords,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('rule_key', r.rule_key, 'description', r.metadata->>'description',
                                                     'points', r.metadata->'points', 'unit', r.metadata->>'unit')
                                  ORDER BY r.rule_key)
                 FROM "TrainingPolicyRule" r
                 WHERE r.policy_key = s.policy_key AND r.section_key = s.section_key), '[]'::jsonb) AS rules
FROM "TrainingPolicySection" s
JOIN "TrainingPolicySectionText" t USING (policy_key, section_key);

-- Grants. Each role is optional so the file also runs where a role does not exist (anon/authenticated exist only on Supabase).
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_gateway') THEN
  GRANT SELECT ON ai_training_section_v TO ai_gateway;
  GRANT SELECT, INSERT, UPDATE ON "AiKnowledgeChunk" TO ai_gateway;
  GRANT USAGE, SELECT ON SEQUENCE "AiKnowledgeChunk_chunk_id_seq" TO ai_gateway;
  -- Where row level security is on (Supabase), the grants need matching policies.
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'AiKnowledgeChunk' AND policyname = 'ai_gateway_insert_knowledge') THEN
   CREATE POLICY ai_gateway_insert_knowledge ON "AiKnowledgeChunk" FOR INSERT TO ai_gateway WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'AiKnowledgeChunk' AND policyname = 'ai_gateway_update_knowledge') THEN
   CREATE POLICY ai_gateway_update_knowledge ON "AiKnowledgeChunk" FOR UPDATE TO ai_gateway USING (true) WITH CHECK (true);
  END IF;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN
  ALTER TABLE "TrainingPolicySectionText" ENABLE ROW LEVEL SECURITY;
  GRANT SELECT ON "TrainingPolicySectionText" TO app_runtime;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename = 'TrainingPolicySectionText' AND policyname = 'app_runtime_read') THEN
   CREATE POLICY app_runtime_read ON "TrainingPolicySectionText" FOR SELECT TO app_runtime USING (true);
  END IF;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
  REVOKE ALL ON "TrainingPolicySectionText", ai_training_section_v FROM anon;
 END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
  REVOKE ALL ON "TrainingPolicySectionText", ai_training_section_v FROM authenticated;
 END IF;
END $$;

INSERT INTO schema_migrations (name) VALUES ('012_ai_policy_knowledge') ON CONFLICT DO NOTHING;
COMMIT;
