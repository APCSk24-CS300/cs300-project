-- Remove demo-only copy from activity descriptions and eligibility notes.
-- Keep each activity's substantive description; clear the placeholder eligibility
-- note because its claimed scope has not been verified as a real policy.
BEGIN;

DO $verify$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."Activity"
    WHERE description ILIKE '%Synthetic demo schedule and capacity; no official A/B credit or automatic score award%'
       OR eligibility_notes ILIKE '%Demo activity: open to all enrolled students%'
  ) THEN
    RAISE NOTICE 'Activity demo boilerplate is already removed; skipping';
    RETURN;
  END IF;

  UPDATE public."Activity"
  SET description = btrim(regexp_replace(
        description,
        'Synthetic demo schedule and capacity; no official A/B credit or automatic score award\.?',
        '',
        'gi'
      )),
      eligibility_notes = nullif(btrim(regexp_replace(
        eligibility_notes,
        'Demo activity: open to all enrolled students\.?',
        '',
        'gi'
      )), '')
  WHERE description ILIKE '%Synthetic demo schedule and capacity; no official A/B credit or automatic score award%'
     OR eligibility_notes ILIKE '%Demo activity: open to all enrolled students%';

  IF EXISTS (
    SELECT 1 FROM public."Activity"
    WHERE description ILIKE '%Synthetic demo schedule and capacity; no official A/B credit or automatic score award%'
       OR eligibility_notes ILIKE '%Demo activity: open to all enrolled students%'
  ) THEN
    RAISE EXCEPTION 'Activity demo boilerplate remains after cleanup';
  END IF;
END $verify$;

COMMIT;
