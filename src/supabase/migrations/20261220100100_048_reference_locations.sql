-- Migration 048: campuses, buildings and rooms, and the room of an activity session (specs/011-admin-reference-data).
-- Additive: "ActivitySchedule".location stays required and keeps being written as the composed display label
-- (room · building · campus), so the ICS export, the calendar and the AI tool registry keep working (decision D-9).
-- room_id is optional: online sessions and legacy free text have none. Seed data is in migration 050.
BEGIN;
SET LOCAL search_path = pg_catalog, public;

CREATE TABLE public."Campus" (
    campus_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code TEXT NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{1,20}$'),
    name_vi TEXT NOT NULL CHECK (btrim(name_vi) <> ''),
    name_en TEXT NOT NULL CHECK (btrim(name_en) <> ''),
    address TEXT NULL,
    map_url TEXT NULL CHECK (map_url IS NULL OR map_url ~ '^https://'),
    latitude NUMERIC(9, 6) NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude NUMERIC(9, 6) NULL CHECK (longitude BETWEEN -180 AND 180),
    -- Legacy names found in free-text locations ("cs1", "Quận 5", …): used by the backfill and by later imports.
    aliases TEXT[] NOT NULL DEFAULT '{}',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL,
    CONSTRAINT campus_coordinates_pair CHECK ((latitude IS NULL) = (longitude IS NULL)),
    CONSTRAINT campus_aliases_clean CHECK (array_position(aliases, NULL) IS NULL AND array_position(aliases, '') IS NULL)
);

CREATE TABLE public."Building" (
    building_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    campus_id INT NOT NULL REFERENCES public."Campus"(campus_id),
    code TEXT NOT NULL CHECK (code ~ '^[A-Za-z0-9_-]{1,20}$'),
    name_vi TEXT NOT NULL CHECK (btrim(name_vi) <> ''),
    name_en TEXT NOT NULL CHECK (btrim(name_en) <> ''),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL,
    CONSTRAINT building_code_per_campus UNIQUE (campus_id, code)
);

CREATE TABLE public."Room" (
    room_id INT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    building_id INT NOT NULL REFERENCES public."Building"(building_id),
    code TEXT NOT NULL CHECK (code ~ '^[A-Za-z0-9._-]{1,20}$'),
    name_vi TEXT NOT NULL CHECK (btrim(name_vi) <> ''),
    name_en TEXT NOT NULL CHECK (btrim(name_en) <> ''),
    type TEXT NOT NULL CHECK (type IN ('hall', 'classroom', 'lab', 'office', 'outdoor', 'other')),
    capacity INT NULL CHECK (capacity IS NULL OR capacity > 0),
    accessible BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    version INT NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_by TEXT NULL REFERENCES public."User"(user_id) ON DELETE SET NULL,
    CONSTRAINT room_code_per_building UNIQUE (building_id, code)
);

-- The room of a session. Online sessions keep access_mode/access_link and have no room.
ALTER TABLE public."ActivitySchedule" ADD COLUMN room_id INT NULL REFERENCES public."Room"(room_id);
CREATE INDEX activity_schedule_room ON public."ActivitySchedule" (room_id) WHERE room_id IS NOT NULL;

DO $runtime$
DECLARE relation TEXT;
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime') THEN RETURN; END IF;
    FOREACH relation IN ARRAY ARRAY['Campus', 'Building', 'Room'] LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO app_runtime', relation);
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', relation);
        EXECUTE format('CREATE POLICY app_runtime_full_access ON public.%I FOR ALL TO app_runtime USING (true) WITH CHECK (true)', relation);
    END LOOP;
    -- The manager form writes the room of a session (PR d); the existing INSERT/UPDATE grant covers new columns only
    -- where it is table-wide, so name the column explicitly.
    GRANT INSERT (room_id), UPDATE (room_id) ON public."ActivitySchedule" TO app_runtime;
    GRANT USAGE ON SEQUENCE public."Campus_campus_id_seq", public."Building_building_id_seq", public."Room_room_id_seq" TO app_runtime;
END;
$runtime$;

-- Supabase: the browser roles get default privileges on new objects. They never reach reference data directly.
DO $browser_roles$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') AND EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public."Campus", public."Building", public."Room" FROM anon, authenticated;
    END IF;
END;
$browser_roles$;

INSERT INTO public.schema_migrations (name) VALUES ('048_reference_locations');
COMMIT;
