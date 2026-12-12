-- Run as the local migration owner after 035. Supply the same independently
-- generated 32-byte hex key to the authenticated Express process.
\getenv scoring_key D3_SCORING_SCOPE_KEY
\if :{?scoring_key}
SELECT :'scoring_key' ~ '^[0-9a-fA-F]{64}$' AS valid_scope_key \gset
\if :valid_scope_key
INSERT INTO phase_d_scope.signing_key(singleton, secret) VALUES (true, decode(:'scoring_key','hex'))
  ON CONFLICT (singleton) DO UPDATE SET secret = EXCLUDED.secret;
\else
DO $$ BEGIN RAISE EXCEPTION 'The scoring scope key must encode 32 bytes in hexadecimal'; END $$;
\endif
\else
DO $$ BEGIN RAISE EXCEPTION 'D3_SCORING_SCOPE_KEY is required to provision private scoring'; END $$;
\endif
