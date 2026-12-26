-- Migration 058: the floor of a room (UI-019). Optional: the activity room picker groups rooms Building → Floor → Room
-- only when an administrator has entered the floor, and never derives it from the room code. Additive and idempotent.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

ALTER TABLE public."Room" ADD COLUMN IF NOT EXISTS floor TEXT NULL
    CONSTRAINT room_floor_text CHECK (floor IS NULL OR (btrim(floor) = floor AND floor <> '' AND char_length(floor) <= 20));

INSERT INTO public.schema_migrations(name) VALUES ('058_room_floor') ON CONFLICT (name) DO NOTHING;
COMMIT;
