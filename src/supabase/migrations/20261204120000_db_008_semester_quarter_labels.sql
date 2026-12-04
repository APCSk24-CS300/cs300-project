-- Migration 008: replace ALL activities and dependent database records with 20 mock activities,
-- and update quarter labels. DESTRUCTIVE: intended for the shared demo database only.
-- Existing accounts, lookup IDs, schema, and unrelated records are retained.
-- File bytes outside PostgreSQL are not deleted; only their database records are removed.
-- The 14 policy examples are adapted demos, plus six original mock activities.
-- Dates, capacities and registration windows below are synthetic for interactive demos.
-- No official numeric training-score awards or A/B credit are asserted.
-- Keeps the Semester table, its primary key, and all foreign keys unchanged. The quarter is
-- derived from the calendar month in starts_at; values like Q32026 render as Q3/2026.

BEGIN;

DO $$
BEGIN
    IF to_regclass('"Semester"') IS NULL THEN
        RAISE EXCEPTION 'Run schema.sql first: "Semester" does not exist';
    END IF;
END $$;


-- Follow the actual database FK definitions, including composite keys and optional
-- RegistrationSession/attachment tables, without altering constraints or using TRUNCATE.
CREATE FUNCTION pg_temp.delete_activity_tree(target regclass, target_tid tid, ancestors text[] DEFAULT '{}')
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE
    fk record;
    child record;
    join_sql text;
    found_row boolean;
    row_key text := target::oid::text || ':' || target_tid::text;
BEGIN
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE ctid = $1)', target)
        INTO found_row USING target_tid;
    IF NOT found_row THEN RETURN; END IF;
    IF row_key = ANY(ancestors) THEN
        RAISE EXCEPTION 'Cyclic activity dependency at %; transaction rolled back', target;
    END IF;
    FOR fk IN SELECT * FROM pg_constraint WHERE contype = 'f' AND confrelid = target LOOP
        SELECT string_agg(format('c.%I = p.%I', ca.attname, pa.attname), ' AND ' ORDER BY k.n)
          INTO join_sql
          FROM unnest(fk.conkey, fk.confkey) WITH ORDINALITY AS k(child_key, parent_key, n)
          JOIN pg_attribute ca ON ca.attrelid = fk.conrelid AND ca.attnum = k.child_key
          JOIN pg_attribute pa ON pa.attrelid = fk.confrelid AND pa.attnum = k.parent_key;
        FOR child IN EXECUTE format('SELECT c.ctid AS row_tid FROM %s c JOIN %s p ON %s WHERE p.ctid = $1',
                                    fk.conrelid::regclass, target, join_sql) USING target_tid LOOP
            PERFORM pg_temp.delete_activity_tree(fk.conrelid::regclass, child.row_tid, ancestors || row_key);
        END LOOP;
    END LOOP;
    EXECUTE format('DELETE FROM %s WHERE ctid = $1', target) USING target_tid;
END $fn$;

DO $replace$
DECLARE
    old_activity record;
    fixture jsonb;
    fixtures jsonb := $fixtures$[{"id": "MOCK-a_orientation_2026", "title": "Sinh hoạt Công dân – sinh viên đầu năm 2026–2027 (Chuyên đề A)", "description": "Chuyên đề A : gồm 5 nội dung STT Chuyên đề Hình thức học tập 1 Các vấn đề pháp luật và sở hữu trí tuệ dành cho sinh viên Trực tiếp (75 phút) 2 Cẩm nang sinh viên: Quy định, quy chế và chính sách hỗ trợ sinh viên Trực tiếp (75 phút) 3 Báo cáo thời sự chính trị - xã hội Trực tiếp (75 phút) 4 Học tập, thực hành tư tưởng, đạo đức, phương pháp, phong cách Hồ Chí Minh trong giai đoạn phát triển mới và các chủ trương, đường lối của Đảng và chính sách của Nhà nước đối với lĩnh vực giáo dục Trực tuyến trên hệ thống Moodle của Trường (sẽ có thông báo qua email sinh viên sau ngày 20/10/2026) 5 Một số kỹ năng học tập, phát triển bản thân và định hướng nghề nghiệp, sinh viên hoàn thành các nội dung dưới đây: 1. Kiến tạo hành trình đại học: Định hướng học tập và phát triển bản thân trong kỷ nguyên số. 2. Những kỹ năng cần thiết để học tập, thích nghi và phát triển. 3. Định hướng nghề nghiệp và xây dựng hồ sơ cá nhân. Hệ thống MOOC ĐHQG-HCM (theo kế hoạch của ĐHQG-HCM)", "organization": "Student Affairs Office", "category": "Leadership and Personal Development", "topic": "a", "source": "https://ctsv.hcmus.edu.vn/news/thong-bao-dang-ky-bo-sung-sinh-hoat-cong-dan-sinh-vien-dau-nam-chuyen-de-a-nam-hoc-2026-2027"}, {"id": "MOCK-academic_communication_2026", "title": "Workshop Kỹ năng giao tiếp học thuật & thuyết trình khoa học", "description": "Nội dung: đến với chương trình, báo cáo viên sẽ chia sẻ đến sinh viên một số nội dung: - Hiểu đúng về giao tiếp học thuật và cách giao tiếp hiệu quả trong môi trường đại học, nghiên cứu. - Biết cách truyền tải nội dung khoa học một cách rõ ràng, mạch lạc và dễ tiếp cận. - Nâng cao kỹ năng thuyết trình khoa học, từ xây dựng nội dung đến cách trình bày trước người nghe. - Tăng sự tự tin và khả năng thuyết phục khi trình bày ý tưởng, đề tài và kết quả nghiên cứu.", "organization": "Student Affairs Office", "category": "Academic Workshop", "topic": "b", "source": "https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-workshop-ky-nang-giao-tiep-hoc-thuat-va-thuyet-trinh-khoa-hoc"}, {"id": "MOCK-psychology_workshop_2026", "title": "Workshop “Bứt phá giới hạn – Chinh phục đam mê”", "description": "Nội dung chương trình - Nhận diện những rào cản tâm lý và giới hạn vô hình trong tiến trình phát triển ở sinh viên. - Xây dựng tư duy phát triển: Chuyển đổi trạng thái tâm lý từ \"mong muốn thụ động\" sang “chủ động kiến tạo” - Khám phá và nuôi dưỡng đam mê: Xác định đam mê của bản thân không phải là điều có sẵn mà là kết quả của quá trình dấn thân và tích lũy kinh nghiệm, dựa trên sự kết nối: Sở thích – năng lực bản thân – giá trị cá nhân & trải nghiệm thực tế. - Xây dựng động lực bền vững: Cung cấp phương pháp duy trì kỷ luật và sự kiên trì thay vì chỉ dựa vào cảm hứng.", "organization": "Student Affairs Office", "category": "Health and Wellbeing", "topic": "b", "source": "https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-chuong-trinh-workshop-but-pha-gioi-han-chinh-phuc-dam-me"}, {"id": "MOCK-fire_safety_2026", "title": "Tập huấn phòng cháy chữa cháy, cứu nạn, cứu hộ 2026", "description": "Nội dung chương trình: - Phổ biến kiến thức, nội quy và các biện pháp bảo đảm an toàn phòng cháy, chữa cháy trong khuôn viên Trường. - Hướng dẫn sinh viên nhận biết tín hiệu báo cháy, cách báo tin và xử lý ban đầu khi phát hiện sự cố. - Thực tập kỹ năng thoát nạn, di chuyển theo lối thoát hiểm và tập kết tại khu vực an toàn theo hướng dẫn. - Hướng dẫn sinh viên sử dụng phương tiện chữa cháy ban đầu và kỹ năng hỗ trợ người gặp nạn. - Tổ chức thực tập phương án chữa cháy, cứu nạn, cứu hộ theo tình huống giả định tại Trường, nâng cao ý thức và khả năng phối hợp của sinh viên khi xảy ra sự cố.", "organization": "Student Affairs Office", "category": "Health and Wellbeing", "topic": "b", "source": "https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-chuyen-de-tap-huan-kien-thuc-ky-nang-va-thuc-tap-phuong-an-phong-chay-chua-chay-cuu-nan-cuu-ho-nam-2026-tai-truong-dh-khoa-hoc-tu-nh"}, {"id": "MOCK-first_aid_2026", "title": "Workshop “Sơ cấp cứu: những kỹ năng cần thiết cho sinh viên”", "description": "Nội dung chương trình: Giới thiệu các nguyên tắc sơ cấp cứu cơ bản, cách nhận biết và đánh giá tình huống khẩn cấp. Hướng dẫn nguyên lý và cách xử lý ban đầu các tình huống thường gặp trong đời sống như ngất, chảy máu, té ngã, chấn thương, bỏng, hóc dị vật, điện giật, đuối nước. Giới thiệu, hướng dẫn thực hành một số kỹ năng sơ cấp cứu thiết yếu thông qua tình huống thực tế, giúp sinh viên hiểu và biết cách vận dụng khi gặp tình huống tương tự. Trao đổi, giải đáp thắc mắc về sơ cấp cứu và những lưu ý để hỗ trợ người gặp nạn an toàn, đúng cách.", "organization": "Student Affairs Office", "category": "Health and Wellbeing", "topic": "b", "source": "https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-workshop-so-cap-cuu-nhung-ky-nang-can-thiet-cho-sinh-vien"}, {"id": "MOCK-zero_plus_2026", "title": "Cuộc thi “KHTN ZERO+” năm 2026", "description": "3. Nội dung cuộc thi: - Kiến thức pháp luật về việc phòng, chống ma túy: Luật Phòng, chống ma túy (Luật số: 120/2025/QH15 ngày 12/10/2025), Nghị định quy định chi tiết và hướng dẫn thi hành một số điều của Luật Phòng, chống ma túy (Số: 163/2026/NĐ-CP ngày 15/5/2026), Nghị định quy định xử phạt vi phạm hành chính trong lĩnh vực an ninh, trật tự, an toàn xã hội; phòng, chống tệ nạn xã hội; phòng, chống bạo lực gia đình (Số: 282/2025/NĐ-CP ngày 30/10/2025), Thông tư số 40/2026/TT-BGDĐT ngày 15/5/2026 của Bộ Giáo dục & Đào tạo Quy định về công tác sinh viên, Nghị quyết số 02-NQ/TU ngày 12/12/2025 của Thành ủy TP. Hồ Chí Minh về nâng cao hiệu quả công tác phòng, chống tội phạm và tệ nạn ma túy; phấn đấu xây dựng Thành phố Hồ Chí Minh không ma túy vào năm 2030. - Nhận diện nguy cơ: Nhận biết các dạng ma túy phổ biến hiện nay; dấu hiệu của các tình huống có nguy cơ liên quan đến ma túy; các hình thức dụ dỗ, lôi kéo phổ biến; nguy cơ từ môi trường mạng; những tình huống thực tế. - Kỹ năng phòng ngừa: Cách từ chối khi bị rủ rê, cách xử lý khi phát hiện bạn bè có nguy cơ, cách tìm kiếm sự hỗ trợ, những việc không nên tự ý thực hiện. - Mô hình “Trường học không ma túy”: Mục tiêu, nguyên tắc của mô hình; bộ tiêu chuẩn đánh giá; trách nhiệm của sinh viên; vai trò của lớp học, khoa, đơn vị và nhà trường; xây dựng môi trường học tập an toàn.", "organization": "Student Affairs Office", "category": "Health and Wellbeing", "topic": "b", "source": "https://ctsv.hcmus.edu.vn/news/to-chuc-cuoc-thi-khtn-zero-nam-2026"}, {"id": "MOCK-labor_law_2026", "title": "Workshop “Tuyên truyền, phổ biến, tư vấn pháp luật lao động cho sinh viên”", "description": "Nội dung chương trình: Phổ biến quy định pháp luật lao động thiết thực: Tuyển dụng, thử việc; hợp đồng lao động; tiền lương; thời giờ làm việc, thời giờ nghỉ ngơi; bảo hiểm xã hội; nội quy, kỷ luật lao động; an toàn, vệ sinh lao động; phòng, chống quấy rối tình dục tại nơi làm việc; chấm dứt hợp đồng lao động; quyền, nghĩa vụ của người lao động và các rủi ro pháp lý thường gặp khi bắt đầu tham gia quan hệ lao động. Trao đổi, tư vấn & giải đáp: Trao đổi tình huống thực tế; hướng dẫn sinh viên nhận diện, phòng ngừa rủi ro và chủ động bảo vệ quyền, lợi ích hợp pháp khi tham gia thị trường lao động. Giới thiệu tổ chức Công đoàn: Tuyên truyền về vị trí, vai trò của tổ chức Công đoàn và các kênh tư vấn, hỗ trợ người lao động.", "organization": "Student Affairs Office", "category": "Leadership and Personal Development", "topic": "a", "source": "https://ctsv.hcmus.edu.vn/news/thong-bao-to-chuc-workshop-tuyen-truyen-pho-bien-tu-van-phap-luat-lao-dong-cho-sinh-vien"}, {"id": "MOCK-journal_hub_2026", "title": "Journal Hub 2026: The Health Era", "description": "Cuộc thi học thuật nghiên cứu khoa học Journal Hub 2026 với chủ đề “Sức khỏe và y tế con người” là sân chơi dành cho sinh viên yêu thích lĩnh vực khoa học sự sống. Cuộc thi bao gồm 3 vòng nhằm kiểm tra kiến thức chuyên môn, kỹ năng nghiên cứu, tư duy phản biện và làm việc nhóm.", "organization": "Student Union", "category": "Academic Workshop", "topic": "neither", "source": "https://doantn.hcmus.edu.vn/lch-sh-cnsh-cuoc-thi-hoc-thuat-journal-hub-2026-the-health-era-hk2-nh25-26/"}, {"id": "MOCK-coding_challenge_2026", "title": "Coding Challenge 2026", "description": "💻 Coding Challenge 2026 gọi tên những bạn yêu thích lập trình và thử sức cùng một hoạt động học thuật của Đoàn Khoa Công nghệ thông tin HCMUS! Cuộc thi kết hợp trực tuyến và trực tiếp, diễn ra từ 01/4 đến 05/6/2026 trong học kỳ 2 năm học 2025–2026.\n\n📌 Theo dõi danh sách sinh viên tham gia được Đoàn Trường niêm yết; người phụ trách hoạt động là Nguyễn Thị Diễm Thúy, Ủy viên Ban Thường vụ Đoàn Khoa. #HCMUS #CodingChallenge #HocThuat", "organization": "Student Union", "category": "Technology and Innovation", "topic": "neither", "source": "https://doantn.hcmus.edu.vn/dk-cntt-cuoc-thi-hoc-thuat-coding-challenge-2026-hk2-nh25-26/"}, {"id": "MOCK-it_volunteer_team_2026", "title": "Thành viên Đội Sinh viên Tình nguyện Khoa Công nghệ thông tin", "description": "💚 Cùng nhìn lại đội hình Sinh viên Tình nguyện Khoa Công nghệ thông tin HCMUS trong học kỳ 2 năm học 2025–2026! Hoạt động được niêm yết từ 12/01 đến 17/05/2026 tại Trường ĐH Khoa học tự nhiên, ĐHQG-HCM.\n\n📌 Danh sách thành viên do Liên chi Hội Khoa CNTT công bố ghi nhận Thái Gia Huy là Đội trưởng và người phụ trách hoạt động. Mời các bạn cùng theo dõi đội hình sinh viên tình nguyện của Khoa! #HCMUS #SinhVienTinhNguyen", "organization": "Student Volunteer Network", "category": "Community Service", "topic": "neither", "source": "https://doantn.hcmus.edu.vn/lch-cntt-thanh-vien-doi-sinh-vien-tinh-nguyen-hk2-nh25-26/"}, {"id": "MOCK-mua_he_xanh_2026", "title": "Chiến dịch tình nguyện Mùa hè xanh HCMUS 2026", "description": "Sáng 28/6, hơn 600 chiến sĩ Trường Đại học Khoa học tự nhiên, ĐHQG-HCM (HCMUS) chính thức lên đường tham gia Chiến dịch tình nguyện Mùa hè xanh lần thứ 33. Trên 12 mặt trận, đội hình và ban chức năng, sức trẻ HCMUS sẽ được tiếp nối bằng những công trình gắn với giáo dục khoa học, chuyển đổi số, bảo vệ môi trường và phục vụ cộng đồng.", "organization": "Student Union", "category": "Community Service", "topic": "neither", "source": "https://hcmus.edu.vn/dua-tri-thuc-khoa-hoc-tu-giang-duong-den-cong-dong-thong-qua-chien-dich-tinh-nguyen-mua-he-xanh/"}, {"id": "MOCK-hcmus_cup_2026", "title": "Giải Bóng đá sinh viên HCMUS Cup 2026", "description": "Tuyển chọn các sinh viên có năng khiếu, có chất lượng cao từ các khoa, bổ sung thành viên cho các đội tuyển thể thao tham dự Hội thao sinh viên ĐHQG-HCM năm 2026. Là sân chơi giao lưu, học hỏi, nâng cao thể chất tinh thần của sinh viên sau các giờ học tập tại Trường.", "organization": "Student Affairs Office", "category": "Sports and Recreation", "topic": "neither", "source": "https://ctsv.hcmus.edu.vn/news/thong-bao-giai-bong-da-sinh-vien-hcmus-cup-2026"}, {"id": "MOCK-student_5_good_awards_2026", "title": "Lễ tuyên dương danh hiệu Sinh viên 5 tốt HCMUS năm học 2024–2025", "description": "🏅 Chúc mừng những gương mặt được tuyên dương danh hiệu “Sinh viên 5 tốt” HCMUS năm học 2024–2025! Lễ tuyên dương diễn ra ngày 08/01/2026 tại cơ sở 227 Nguyễn Văn Cừ, trong học kỳ 1 năm học 2025–2026.\n\n📌 Hội Sinh viên Trường đã niêm yết danh sách ban tổ chức, người tham gia và sinh viên được khen thưởng. Cùng nhìn lại buổi lễ và chúc mừng các cá nhân có tên trong danh sách khen thưởng! #HCMUS #SinhVien5Tot", "organization": "Student Union", "category": "Cultural Event", "topic": "neither", "source": "https://doantn.hcmus.edu.vn/le-tuyen-duong-danh-hieu-sinh-vien-5-tot-truong-dai-hoc-khoa-hoc-tu-nhien-dhqg-hcm-nam-hoc-2024-2025/"}, {"id": "MOCK-unlock_rules_2026", "title": "Cuộc thi trực tuyến “HCMUS: Unlock the Rules” 2026", "description": "Nội dung: Bộ câu hỏi tập trung vào việc tìm hiểu các văn bản, quy định, quy chế hiện hành của Trường, Đại học Quốc gia TP. Hồ Chí Minh và Bộ Giáo dục & Đào tạo, bao gồm: Quy chế đào tạo trình độ đại học (theo Thông tư số 08/2021/TT-BGDĐT ngày 18/3/2021 của Bộ Giáo dục & Đào tạo); Quy chế công tác sinh viên đối với chương trình đào tạo đại học hệ chính quy (theo Thông tư số 10/2016/TT-BGDĐT ngày 05/4/2016 của Bộ Giáo dục & Đào tạo); Nội quy cơ quan, Trường ĐH Khoa học tự nhiên; Quy định về công tác khảo thí của Trường Đại học Khoa học tự nhiên, Đại học Quốc gia Thành phố Hồ Chí Minh (theo Quyết định số 2906/QĐ-KHTN ngày 16/10/2024 của Hiệu trưởng Trường Đại học Khoa học tự nhiên, ĐHQG-HCM); Quy định công tác khen thưởng, kỷ luật sinh viên (theo Quyết định số 2738/QĐ-KHTN ngày 12/12/2023 của Hiệu trưởng Trường Đại học Khoa học tự nhiên, ĐHQG-HCM); Quy chế Đánh giá kết quả rèn luyện sinh viên hệ chính quy (theo Quyết định số 1028/QĐ-KHTN ngày 04/9/2020 của Hiệu trưởng Trường Đại học Khoa học tự nhiên, ĐHQG-HCM).", "organization": "Student Affairs Office", "category": "Leadership and Personal Development", "topic": "b", "source": "https://ctsv.hcmus.edu.vn/news/thong-bao-cuoc-thi-truc-tuyen-hcmus-unlock-the-rules-2026"}, {"id": "MOCK-ADDITIONAL-01", "title": "Kỹ năng viết báo cáo nghiên cứu", "description": "Thực hành xác định câu hỏi nghiên cứu, xây dựng cấu trúc báo cáo và trình bày kết quả. Sinh viên làm việc theo nhóm, nhận phản hồi và hoàn thiện một bản tóm tắt khoa học.", "organization": "Student Affairs Office", "category": "Academic Workshop", "topic": "neither", "source": null}, {"id": "MOCK-ADDITIONAL-02", "title": "An toàn số và bảo vệ dữ liệu cá nhân", "description": "Nhận diện lừa đảo trực tuyến, thực hành bảo vệ tài khoản và xử lý tình huống rò rỉ dữ liệu. Mang theo máy tính để tham gia các bài tập tình huống.", "organization": "Student Affairs Office", "category": "Technology and Innovation", "topic": "neither", "source": null}, {"id": "MOCK-ADDITIONAL-03", "title": "Sơ cấp cứu trong môi trường học đường", "description": "Tìm hiểu cách đánh giá tình huống khẩn cấp, gọi hỗ trợ và thực hành kỹ năng sơ cấp cứu dưới sự hướng dẫn của người phụ trách.", "organization": "Student Affairs Office", "category": "Health and Wellbeing", "topic": "neither", "source": null}, {"id": "MOCK-ADDITIONAL-04", "title": "Ngày hội đổi sách vì cộng đồng", "description": "Tiếp nhận, phân loại và trao đổi sách học tập. Các nhóm sinh viên chuẩn bị sách quyên góp và cùng xây dựng các bộ sách dành cho không gian học tập cộng đồng.", "organization": "Student Affairs Office", "category": "Community Service", "topic": "neither", "source": null}, {"id": "MOCK-ADDITIONAL-05", "title": "Kỹ năng làm việc nhóm và giải quyết xung đột", "description": "Thực hành phân công nhiệm vụ, lắng nghe và đưa ra phản hồi qua các tình huống nhóm. Kết thúc buổi học, mỗi nhóm trình bày kế hoạch phối hợp cho một dự án sinh viên.", "organization": "Student Affairs Office", "category": "Leadership and Personal Development", "topic": "neither", "source": null}, {"id": "MOCK-ADDITIONAL-06", "title": "Ngày hội thể thao kết nối sinh viên", "description": "Tham gia các trò chơi vận động và thử thách đồng đội phù hợp với sinh viên. Người tham gia khởi động theo hướng dẫn, tuân thủ quy định an toàn và hỗ trợ các thành viên trong nhóm.", "organization": "Student Affairs Office", "category": "Sports and Recreation", "topic": "neither", "source": null}]$fixtures$::jsonb;
    manager_id text;
    owner_id bigint;
    category_key integer;
    semester_key integer;
    session_start timestamptz;
    session_end timestamptz;
    counter integer := 0;
BEGIN
    -- Direct reruns must never delete registrations created after the first application.
    IF EXISTS (SELECT 1 FROM schema_migrations WHERE name = '008_semester_quarter_labels') THEN
        RETURN;
    END IF;
    LOCK TABLE "Activity" IN ACCESS EXCLUSIVE MODE;
    SELECT user_id INTO manager_id FROM "Manager" ORDER BY (user_id = 'SEED-MANAGER') DESC, user_id LIMIT 1;
    IF manager_id IS NULL THEN RAISE EXCEPTION 'Seed a manager before replacing activities'; END IF;

    -- Resolve lookup names rather than assuming remote identity values match local IDs.
    FOR fixture IN SELECT value FROM jsonb_array_elements(fixtures) LOOP
        IF NOT EXISTS (SELECT 1 FROM "Organization" WHERE name = fixture->>'organization' AND is_active)
           OR NOT EXISTS (SELECT 1 FROM "ActivityCategory" WHERE name = fixture->>'category' AND is_active) THEN
            RAISE EXCEPTION 'Missing active lookup for %', fixture->>'id';
        END IF;
    END LOOP;

    FOR old_activity IN SELECT ctid AS row_tid FROM "Activity" LOOP
        PERFORM pg_temp.delete_activity_tree('"Activity"'::regclass, old_activity.row_tid);
    END LOOP;

    FOR fixture IN SELECT value FROM jsonb_array_elements(fixtures) LOOP
        counter := counter + 1;
        session_start := ((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                          + counter + 7 + TIME '14:00') AT TIME ZONE 'Asia/Ho_Chi_Minh';
        session_end := session_start + INTERVAL '2 hours';
        SELECT semester_id INTO semester_key FROM "Semester"
          WHERE starts_at <= (session_start AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
            AND ends_at >= (session_end AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
          ORDER BY starts_at DESC LIMIT 1;
        IF semester_key IS NULL THEN RAISE EXCEPTION 'No semester covers mock session %', session_start; END IF;
        SELECT organization_id INTO STRICT owner_id FROM "Organization" WHERE name = fixture->>'organization' AND is_active;
        SELECT category_id INTO STRICT category_key FROM "ActivityCategory" WHERE name = fixture->>'category' AND is_active;
        INSERT INTO "Activity" (activity_id, organization_id, title, description, eligibility_notes,
            category_id, semester_id, scoring_semester_id, capacity, registration_opens_at,
            registration_closes_at, status, created_by_user_id, topic, waitlist_enabled,
            min_attended_sessions, cancellation_deadline, attendance_rule)
        VALUES (fixture->>'id', owner_id, fixture->>'title',
            '[MOCK ACTIVITY] Dates, registration windows and capacity are demo fixtures. No official A/B credit or training-score points are promised.'
            || E'\n\n' || (fixture->>'description')
            || CASE WHEN fixture->>'source' IS NOT NULL THEN E'\n\nAdapted from: ' || (fixture->>'source') ELSE '' END,
            'Demo activity: open to all enrolled students.', category_key, semester_key, semester_key,
            100, CURRENT_TIMESTAMP - INTERVAL '1 day', session_start - INTERVAL '1 day',
            'published', manager_id, 'neither', true, 1, session_start - INTERVAL '72 hours',
            'Attend the scheduled session and have attendance verified by the activity manager.');
        INSERT INTO "ActivitySchedule" (activity_id, starts_at, ends_at, location, access_mode)
        VALUES (fixture->>'id', session_start, session_end,
            CASE WHEN counter % 2 = 0 THEN 'Room A01, HCMUS Nguyễn Văn Cừ Campus, 227 Nguyễn Văn Cừ'
                 ELSE 'Room B02, HCMUS Linh Trung Campus, Khu đô thị ĐHQG-HCM' END, 'offline');
        INSERT INTO "ActivityManage" (activity_id, user_id) VALUES (fixture->>'id', manager_id);
    END LOOP;
    IF (SELECT count(*) FROM "Activity") <> 20 THEN RAISE EXCEPTION 'Expected exactly 20 replacement activities'; END IF;

    UPDATE "Semester" SET quarter_academic_year =
      'Q' || (((EXTRACT(MONTH FROM starts_at)::INT - 1) / 3) + 1)::TEXT || TO_CHAR(starts_at, 'YYYY');
    INSERT INTO schema_migrations (name) VALUES ('008_semester_quarter_labels');
END $replace$;

DROP FUNCTION pg_temp.delete_activity_tree(regclass, tid, text[]);
COMMIT;
