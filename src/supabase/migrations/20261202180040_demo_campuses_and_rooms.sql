-- HCMUS has campuses at 227 Nguyen Van Cu and Linh Trung. Give hosted demo
-- activities a specific campus and room instead of the generic placeholder.
WITH demo_schedule AS (
  SELECT s.schedule_id, row_number() OVER (ORDER BY s.activity_id, s.schedule_id) AS n
  FROM "ActivitySchedule" s
  WHERE s.location = 'HCMUS Campus'
    AND (s.activity_id ~ '^ACT[0-9]{3}$' OR s.activity_id LIKE 'ACT-M%' OR s.activity_id LIKE 'act-%')
)
UPDATE "ActivitySchedule" s
SET location = CASE WHEN d.n % 2 = 0
  THEN 'Nguyen Van Cu campus, Room ' || chr(65 + (d.n % 7)::int) || lpad((d.n % 96)::text, 2, '0')
  ELSE 'Linh Trung campus, Room ' || chr(65 + (d.n % 7)::int) || lpad((d.n % 96)::text, 2, '0') END
FROM demo_schedule d WHERE s.schedule_id = d.schedule_id;
