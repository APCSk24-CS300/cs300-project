# Implementation Plan: Training policy RAG and AI section suggestions

**Branch**: `feat/rag` | **Spec**: [spec.md](spec.md) | **Base**: `fix/update-schema-with-policy` (PR #148)

## Summary

A hand-written RAG pipeline inside the AI module (design 3.3): an indexer embeds the 29 training policy sections into `AiKnowledgeChunk`, a retriever embeds a query and runs a filtered pgvector search, and a section suggester re-ranks the candidates with Gemini and returns the top 3 with reasons. The manager activity form gains a section picker and a "Suggest sections with AI" button. The chat gains a `search_policy` tool.

## Technical Context

- Server: Node 22, Express 5, ESM TypeScript run by `tsx`, `node:test`. Embeddings through `@google/genai`; vectors serialized with `pgvector` (research R5). The existing chat client stays as it is.
- Database: PostgreSQL 18 + pgvector (`<=>` cosine distance, HNSW index of spec 003).
- Client: Next.js 16, React 19, react-hook-form + zod, Vitest + Testing Library + MSW.
- New runtime dependencies: `@google/genai` 3.7.0 and `pgvector` 0.3.1 in `src/server` (justified in research R5).

## Structure

```
src/db/migrations/012_ai_policy_knowledge.sql                 (+ supabase copy)
src/server/src/clients/EmbeddingClient.ts                     Gemini embeddings via @google/genai, 429 → retry-after
src/server/src/ai/knowledge/policyDocuments.ts                section rows → chunk text + hash
src/server/src/ai/knowledge/KnowledgeIndexer.ts               hash-skip, one batch embed, upsert, deactivate
src/server/src/ai/retrieval/Retriever.ts                      query embedding cache + vector search + threshold
src/server/src/ai/suggest/SectionSuggester.ts                 kill switch, retrieve, re-rank, fallback, log, cache
src/server/src/ai/prompt/escapeTags.ts                        content-is-data helper (design 5.1)
src/server/src/ai/prompt/sectionPrompt.ts                     versioned suggestion prompt
src/server/src/repositories/AiKnowledgeRepository.ts          ai_gateway: view, chunks, search
src/server/src/repositories/TrainingSectionRepository.ts      main pool: section list, existence check
src/server/src/controllers/TrainingSectionController.ts
src/server/src/routes/ManagerTrainingSectionsRoute.ts
src/server/scripts/indexKnowledge.ts                          npm run ai:index
src/server/src/ai/tools/ToolRegistry.ts                       + search_policy
src/server/src/{types,helper,services,repositories}/...       + trainingSection on activities
src/client/src/features/manager-activities/...                section field, suggestions panel, service, mapper
src/client/src/libs/backend-path.ts                           allow the two paths, 25 s for suggestions
src/client/src/mocks/handlers/...                             MSW handlers for both operations
```

## Request flow (suggestions)

1. Route: method, token, active account, `activity.manage`, `ai.chat.manager_tools`, JSON, 5/min/user limiter.
2. Controller validates `{ title?, description }` (400 with field errors).
3. `SectionSuggester.suggest(identity, input)`: settings snapshot (503 if unreadable), kill switch (503), result cache, `Retriever.search(query, 6)` (embedding 429 → 429, other failure → 503; empty index → `index_not_ready`), candidates grouped by section, model re-rank with `responseMimeType: application/json` and candidate-only validation, fallback to retrieval order on any model failure, one `AiRequestLog` row.
4. Response `{ success, data: { requestId, status, grounded, suggestions[≤3], notice } }`.

## Constitution Check

| Principle | Status |
|---|---|
| I Scoped ownership | Changes in `src/client`, `src/server`, `src/db`, `docs/api`, plus this spec. The AI module (owner: Khôi) and Activity Management (manager form, repository) are touched only where the feature needs it; listed in the PR. `docs/requirements` and the design docs are not edited. |
| II OpenAPI first | `openapi.yaml` 1.10.0 and `openapi-changes.md` updated before code; client types regenerated (`npm run gen:api`). UC-18 and UC-06 cited. |
| III Single role | Role checks use permissions; no new role names. |
| IV Server enforcement | Both permissions checked server-side from the database per request; the UI only shows the button. The Gemini key stays on the server. |
| V States | Loading, empty (`no_match`, `index_not_ready`, no policy) and error (503, 429 countdown, list load failure) specified and tested. |
| VI Consistency | Shared `Select`, `Button`, `Alert`, `FormField`; API through `api` client; zod form schema extended. |
| VII Migrations | New numbered, idempotent migration 012 that records itself; no edit to `ai_schema.sql` or earlier migrations. Applying 012 to Supabase is a team action (announce, record in `pr-notes.md`). |
| VIII Contract tests | Unit tests for every new class; integration test of both routes validated with `assertMatchesContract`; MSW handlers follow the contract. Gemini is never called in tests. |

## Complexity Tracking

| Item | Why |
|---|---|
| `ai_gateway` gets `INSERT, UPDATE` on `AiKnowledgeChunk` | The indexer runs inside the server as the AI role, so the main role never touches AI tables. Allowed by design 6.4 (the role writes only `Ai*` tables). |
| Separate `TrainingPolicySectionText` table | `TrainingPolicySection` rows are immutable (trigger), so titles cannot be added in place. |
