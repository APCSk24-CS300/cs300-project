# Quickstart: Training policy RAG

1. Apply the migration on your Docker database: `cd src && docker compose up -d db`, then `sh db/migrate.sh` with the usual `PG*` variables (or rebuild the volume).
2. Set `GEMINI_API_KEY` (and optionally backup keys `GEMINI_BACKUP_API_KEY_0`, `_1`, ..., `GEMINI_EMBEDDING_MODEL`, default `gemini-embedding-001`) and `AI_DB_PASSWORD` in `src/server/.env`.
3. Start the server. It indexes the policy in the background (`[AI] knowledge index: 29 embedded, 0 unchanged`). Restarts reuse the stored embeddings. `AI_INDEX_ON_START=false` turns this off; `npm run ai:index` in `src/server` runs it once by hand.
4. Sign in as a manager, open Manage Activities → Create activity, type a description of 20 characters or more, press **Suggest sections with AI**, choose one, save the draft.
5. As a student, ask the chat "How many points for donating blood?"; the answer cites section 4.1.

Tests (Gemini is mocked): `cd src/server && npm test`; `cd src/client && npm run test`.
