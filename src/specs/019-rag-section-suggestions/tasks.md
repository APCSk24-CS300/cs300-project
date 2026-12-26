# Tasks: Training policy RAG and AI section suggestions

## Phase 1: Contract and database

- [x] T001 Update `docs/api/openapi.yaml` to 1.10.0 and `docs/api/openapi-changes.md`
- [x] T002 Migration `012_ai_policy_knowledge.sql` and Supabase copy; `db/README.md` row
- [x] T003 Regenerate client types `src/client/src/types/openapi.gen.ts`

## Phase 2: RAG core (server, AI module)

- [x] T010 `clients/EmbeddingClient.ts` (embed query, batch embed documents, 429 with retry-after, backup key) + unit test
- [x] T011 `ai/prompt/escapeTags.ts` + unit test
- [x] T012 `ai/knowledge/policyDocuments.ts` + unit test
- [x] T013 `repositories/AiKnowledgeRepository.ts` (view read, hashes, upsert, deactivate, filtered vector search)
- [x] T014 `ai/knowledge/KnowledgeIndexer.ts` + unit test (hash skip, one batch, deactivate)
- [x] T015 `ai/retrieval/Retriever.ts` + unit test (cache, threshold, limit)
- [x] T016 `scripts/indexKnowledge.ts`, `npm run ai:index`, background index in `index.ts`

## Phase 3: User Story 1 and 2 (manager suggestions)

- [x] T020 `ai/prompt/sectionPrompt.ts`, `ai/suggest/SectionSuggester.ts` + unit test (candidate-only keys, fallback, kill switch, quota, cache, usage log)
- [x] T021 `repositories/TrainingSectionRepository.ts`, `controllers/TrainingSectionController.ts`, `routes/ManagerTrainingSectionsRoute.ts`, wiring in `app.ts`
- [x] T022 Integration test of both routes against the contract
- [x] T023 `trainingSection` on activity create/update/read (types, rules, service, repository, test fake)
- [x] T024 Unit tests for the `trainingSection` rules
- [x] T030 Client: types, `training-section.service.ts`, mapper fields
- [x] T031 Client: `TrainingSectionField` (select + suggest button + suggestions + states) in `ActivityForm`
- [x] T032 Client: forwarder paths and timeout; MSW handlers
- [x] T033 Client tests: component (success, empty, 503, 429), mapper, forwarder path

## Phase 4: User Story 3 (chat)

- [x] T040 `search_policy` tool in `ToolRegistry`, system prompt v7 + unit test

## Phase 5: Polish

- [x] T045 Student handbook as a second knowledge source: converter, `handbookDocuments`, batched indexing, `search_handbook` tool, prompt v9, topic guard wording + unit tests (FR-012)
- [ ] T050 QA run (Codex) and fixes
- [ ] T051 Apply 012 to Supabase (team action, announce first; record in `pr-notes.md`)
- [ ] T052 End-to-end check with `docker compose up --build` and a real key
