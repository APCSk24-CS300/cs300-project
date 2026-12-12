-- Remove leading/trailing blank lines left after stripping the demo prefix.
BEGIN;

UPDATE public."Activity"
SET description = regexp_replace(description, '^[[:space:]]+|[[:space:]]+$', '', 'g')
WHERE description ~ '^[[:space:]]' OR description ~ '[[:space:]]$';

COMMIT;
