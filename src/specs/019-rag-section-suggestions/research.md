# Research: Training policy RAG

## R1. Embeddings

`gemini-embedding-001` through Google's official SDK `@google/genai` (`ai.models.embedContent`; several texts in one call are sent as one `batchEmbedContents` request) with `outputDimensionality: 768` to match `AiKnowledgeChunk.embedding vector(768)` (design 3.3). Documents use `taskType: RETRIEVAL_DOCUMENT` and queries `RETRIEVAL_QUERY`. Smaller dimensions are not normalized by the API, but cosine distance (`<=>`) ignores length, so no normalization is needed. One batch request carries all 29 section texts, so a full index costs one request.

## R2. Free-tier limits

The free tier allows roughly 10 requests per minute for these models (it changes; see the Gemini rate-limit page). Measures: index at start-up only when a content hash changed; cache query embeddings and whole suggestion results for 10 minutes by SHA-256 of the text; 5 suggestions per user per minute; a provider 429 maps to `AI_QUOTA_EXCEEDED` with the `RetryInfo.retryDelay` Google sends, else 30 s; the backup key of `GeminiClient` is reused for embeddings.

## R3. Chunking

One chunk per policy section: title, category, summary, Vietnamese keywords and the rule lines (description, points, unit). Sections are short (under 1,500 characters), so splitting would only lose context. `source_id = <policy_key>:<section_key>`, `chunk_index = 0`, `audience = public`, `trust = official`.

## R4. Re-ranking

Vector search alone confuses neighbours such as 3.3 (education activities) and 4.4 (faculty social activities). The model re-ranks the at most 6 candidates and writes the reasons; because it can only return candidate keys, a wrong answer is at worst a different retrieved section. If the call fails the retrieval order is kept.

## R5. Libraries (the team prefers reusing built libraries)

| Need | Library | Why |
|---|---|---|
| Embeddings | `@google/genai` 3.7.0 (Google, official) | Same provider and key as the chat; batching, typed errors (`ApiError.status`), timeouts. Node >= 22, matching the `node:22` Docker image. |
| Vector values in SQL | `pgvector` 0.3.1 (pgvector-node, official) | Serializes vectors for `$n::vector` parameters; no hand-written format. |
| Vector store, search | pgvector extension (already in the image) | Filters and distance in one SQL query as the `ai_gateway` role (design 6.3, 6.4). |

Rejected: LangChain.js `PGVectorStore` and LlamaIndex. They create and query their own tables with their own SQL, so retrieval would no longer go through `AiKnowledgeChunk`, the `ai_gateway` grants, the audience/trust filters inside the query, or the `AiRequestLog` accounting; they also pull in many dependencies for one chunk per section. The chat model client (`GeminiClient`, spec 003) is unchanged.

## R6. Other alternatives rejected

- Keyword search only: Vietnamese descriptions versus English policy text match poorly.
- Asking the model with all 29 sections in the prompt: works, but costs more tokens on every click, gives no distance, and does not reuse for the chat.
