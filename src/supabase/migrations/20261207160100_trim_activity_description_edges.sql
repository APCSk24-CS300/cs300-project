-- Remove leading/trailing blank lines left after stripping the demo prefix.
BEGIN;

DO $trim$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public."Activity"
    WHERE description ~ '^[[:space:]]' OR description ~ '[[:space:]]+$'
  ) THEN
    RAISE NOTICE 'Activity descriptions are already trimmed; skipping';
    RETURN;
  END IF;

  UPDATE public."Activity"
  SET description = regexp_replace(description, '^[[:space:]]+|[[:space:]]+$', '', 'g')
  WHERE description ~ '^[[:space:]]' OR description ~ '[[:space:]]+$';
END $trim$;

COMMIT;
