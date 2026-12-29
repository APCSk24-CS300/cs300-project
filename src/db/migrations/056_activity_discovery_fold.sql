BEGIN;
SET LOCAL search_path = pg_catalog, public;
CREATE OR REPLACE FUNCTION public.discovery_fold(value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT translate(lower(value), 'àáâãäåèéêëìíîïòóôõöùúûüýÿāăąđēĕėęěĩīĭįōŏőũūŭůűųŷơưǎǐǒǔǖǘǚǜǟǡǫǭǻȁȃȅȇȉȋȍȏȕȗȧȩȫȭȯȱȳḁḕḗḙḛḝḭḯṍṏṑṓṳṵṷṹṻẏẙạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ', 'aaaaaaeeeeiiiiooooouuuuyyaaadeeeeeiiiiooouuuuuuyouaiouuuuuaaooaaaeeiioouuaeooooyaeeeeeiioooouuuuuyyaaaaaaaaaaaaeeeeeeeeiioooooooooooouuuuuuuyyyy')
$$;
DO $grants$
BEGIN
  IF to_regrole('app_runtime') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.discovery_fold(text) TO app_runtime;
  END IF;
END
$grants$;
INSERT INTO public.schema_migrations(name) VALUES ('056_activity_discovery_fold') ON CONFLICT (name) DO NOTHING;
COMMIT;
