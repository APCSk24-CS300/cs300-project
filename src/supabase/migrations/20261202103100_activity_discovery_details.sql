BEGIN;
CREATE OR REPLACE FUNCTION discovery_fold(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT translate(lower(value), 'àáâãäåèéêëìíîïòóôõöùúûüýÿāăąđēĕėęěĩīĭįōŏőũūŭůűųŷơưǎǐǒǔǖǘǚǜǟǡǫǭǻȁȃȅȇȉȋȍȏȕȗȧȩȫȭȯȱȳḁḕḗḙḛḝḭḯṍṏṑṓṳṵṷṹṻẏẙạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ', 'aaaaaaeeeeiiiiooooouuuuyyaaadeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyy')
$$;
-- Additive UC-04/UC-05 fields. Apply after registration_schema.sql; safe to rerun.
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS topic TEXT NOT NULL DEFAULT 'neither';
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS eligible_year_from INT;
ALTER TABLE "Activity" ADD COLUMN IF NOT EXISTS eligible_year_through INT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_discovery_topic_check') THEN
    ALTER TABLE "Activity" ADD CONSTRAINT activity_discovery_topic_check CHECK (topic IN ('A','B','neither'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'activity_discovery_year_check') THEN
    ALTER TABLE "Activity" ADD CONSTRAINT activity_discovery_year_check CHECK (
      (eligible_year_from IS NULL OR eligible_year_from BETWEEN 1900 AND 2200) AND
      (eligible_year_through IS NULL OR eligible_year_through BETWEEN 1900 AND 2200) AND
      (eligible_year_from IS NULL OR eligible_year_through IS NULL OR eligible_year_from <= eligible_year_through));
  END IF;
END $$;

ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS format TEXT NOT NULL DEFAULT 'offline';
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS campus TEXT;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS room TEXT;
ALTER TABLE "ActivitySchedule" ADD COLUMN IF NOT EXISTS online_access_url TEXT;
ALTER TABLE "ActivitySchedule" DROP CONSTRAINT IF EXISTS activity_discovery_session_access_check;
ALTER TABLE "ActivitySchedule" ADD CONSTRAINT activity_discovery_session_access_check CHECK (
  format IN ('online','offline','hybrid') AND
  (format NOT IN ('online','hybrid') OR online_access_url IS NOT NULL) AND
  (format <> 'offline' OR online_access_url IS NULL) AND
  (online_access_url IS NULL OR online_access_url ~ '^https://') AND
  (campus IS NULL OR btrim(campus) <> '') AND (room IS NULL OR btrim(room) <> '')
);

INSERT INTO "Permission" (permission_id,code,description)
VALUES (920,'activity.discovery.read','Discover published activities')
ON CONFLICT (permission_id) DO UPDATE SET code=EXCLUDED.code,description=EXCLUDED.description;
INSERT INTO "RolePermission" (role_id,permission_id)
SELECT r.role_id,p.permission_id FROM "Role" r CROSS JOIN "Permission" p
WHERE r.code IN ('student','manager') AND p.code='activity.discovery.read'
ON CONFLICT DO NOTHING;

COMMIT;
