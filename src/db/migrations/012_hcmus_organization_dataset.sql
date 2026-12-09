-- HCMUS faculties and administrative departments from official university directories;
-- club names are transcribed from the user-provided image. IDs/codes are internal.
BEGIN;
DO $dataset$
DECLARE item jsonb;
BEGIN
  FOR item IN SELECT value FROM jsonb_array_elements($fac$[{"faculty_id":"SEED-FAC-MCS","code":"MCS","name":"Khoa Toán – Tin học"},{"faculty_id":"SEED-FAC-IT","code":"IT","name":"Khoa Công nghệ Thông tin"},{"faculty_id":"HCMUS-FAC-PHYS","code":"PHYS","name":"Khoa Vật lý – Vật lý kỹ thuật"},{"faculty_id":"HCMUS-FAC-CHEM","code":"CHEM","name":"Khoa Hóa học"},{"faculty_id":"HCMUS-FAC-BIO","code":"BIO","name":"Khoa Sinh học – Công nghệ Sinh học"},{"faculty_id":"HCMUS-FAC-ENV","code":"ENV","name":"Khoa Môi trường"},{"faculty_id":"HCMUS-FAC-GEO","code":"GEO","name":"Khoa Địa chất"},{"faculty_id":"HCMUS-FAC-MAT","code":"MAT","name":"Khoa Khoa học và Công nghệ Vật liệu"},{"faculty_id":"HCMUS-FAC-ELT","code":"ELT","name":"Khoa Điện tử – Viễn thông"},{"faculty_id":"HCMUS-FAC-INT","code":"INT","name":"Khoa Khoa học Liên ngành"}]$fac$::jsonb) LOOP
    IF EXISTS (SELECT 1 FROM "Faculty" WHERE (code=item->>'code' OR name=item->>'name') AND faculty_id<>item->>'faculty_id') THEN
      RAISE EXCEPTION 'Faculty code/name already belongs to another ID: %', item->>'name';
    END IF;
    INSERT INTO "Faculty"(faculty_id,code,name)
    VALUES(item->>'faculty_id',item->>'code',item->>'name')
    ON CONFLICT (faculty_id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements($dep$[{"department_id":"HCMUS-DEP-EDU","code":"EDU","name":"Phòng Đào tạo"},{"department_id":"SEED-DEP-AFFAIRS","code":"AFFAIRS","name":"Phòng Công tác Sinh viên"},{"department_id":"HCMUS-DEP-HR","code":"HR","name":"Phòng Tổ chức – Hành chính"},{"department_id":"HCMUS-DEP-GRAD","code":"GRAD","name":"Phòng Đào tạo sau Đại học"},{"department_id":"HCMUS-DEP-LEGAL","code":"LEGAL","name":"Phòng Thanh tra – Pháp chế"},{"department_id":"HCMUS-DEP-QA","code":"QA","name":"Phòng Khảo thí và Đảm bảo chất lượng"},{"department_id":"HCMUS-DEP-SCI","code":"SCI","name":"Phòng Khoa học – Công nghệ"},{"department_id":"HCMUS-DEP-IR","code":"IR","name":"Phòng Quan hệ Đối ngoại"},{"department_id":"HCMUS-DEP-FIN","code":"FIN","name":"Phòng Kế hoạch – Tài chính"},{"department_id":"HCMUS-DEP-COMMS","code":"COMMS","name":"Phòng Thông tin – Truyền thông"},{"department_id":"HCMUS-DEP-FACILITY","code":"FACILITY","name":"Phòng Quản trị thiết bị"}]$dep$::jsonb) LOOP
    IF EXISTS (SELECT 1 FROM "Department" WHERE (code=item->>'code' OR name=item->>'name') AND department_id<>item->>'department_id') THEN
      RAISE EXCEPTION 'Department code/name already belongs to another ID: %', item->>'name';
    END IF;
    INSERT INTO "Department"(department_id,code,name)
    VALUES(item->>'department_id',item->>'code',item->>'name')
    ON CONFLICT (department_id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements($club$[{"club_id":"SEED-CLUB-5","code":"CLUB-5","name":"English Speaking Club"},{"club_id":"SEED-CLUB-2","code":"CLUB-2","name":"Arts and Culture Club"},{"club_id":"SEED-CLUB-11","code":"CLUB-11","name":"Student Union"},{"club_id":"SEED-CLUB-9","code":"CLUB-9","name":"Photography Club"},{"club_id":"SEED-CLUB-10","code":"CLUB-10","name":"Robotics and AI Club"},{"club_id":"SEED-CLUB-4","code":"CLUB-4","name":"Computer Science Club"},{"club_id":"SEED-CLUB-8","code":"CLUB-8","name":"International Student Club"},{"club_id":"SEED-CLUB-7","code":"CLUB-7","name":"Green Campus Club"},{"club_id":"SEED-CLUB-6","code":"CLUB-6","name":"Environmental Research Group"},{"club_id":"HCMUS-CLUB-YOUTH","code":"YOUTH","name":"HCMUS Youth Union"},{"club_id":"SEED-CLUB-12","code":"CLUB-12","name":"Student Volunteer Network"},{"club_id":"SEED-CLUB-3","code":"CLUB-3","name":"Business and Economics Club"},{"club_id":"SEED-CLUB-1","code":"CLUB-1","name":"Academic Skills Club"},{"club_id":"SEED-CLUB-13","code":"CLUB-13","name":"University Sports Club"}]$club$::jsonb) LOOP
    IF EXISTS (SELECT 1 FROM "Club" WHERE name=item->>'name' AND club_id<>item->>'club_id') THEN
      CONTINUE; -- preserve an existing club row with the same name and its references
    END IF;
    IF EXISTS (SELECT 1 FROM "Club" WHERE code=item->>'code' AND club_id<>item->>'club_id') THEN
      RAISE EXCEPTION 'Club code already belongs to another ID: %', item->>'code';
    END IF;
    INSERT INTO "Club"(club_id,code,name)
    VALUES(item->>'club_id',item->>'code',item->>'name')
    ON CONFLICT (club_id) DO UPDATE SET code=EXCLUDED.code,name=EXCLUDED.name;
  END LOOP;
END $dataset$;
INSERT INTO schema_migrations(name) VALUES ('012_hcmus_organization_dataset') ON CONFLICT DO NOTHING;
COMMIT;
