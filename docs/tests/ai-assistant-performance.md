# AI assistant performance (NFR-SCA-PHY-06)

**Requirement:** The AI-based assistant shall handle at least 200 concurrent requests, each answered within 30 seconds.

**Date:** 21/12/2026 · **Branch:** `fix/ai-doc` · **Machine:** Intel Core i7-13650HX (14 cores, 20 threads), 15.7 GB RAM, Node v26.4.0, Windows

## 1. Server load test (fake model)

`src/server/tests/performance/ai-chat-performance.test.ts` starts the real API Server (`createApp`) with a fake model that answers after a fixed 2,000 ms. N students (one account each, so the 10-per-minute limit does not apply) send one question to `POST /api/v1/ai/chat` at the same time. The test passes when every request returns `200` in under 30 s. It measures the API Server and the AI Gateway (auth, validation, rate limit, settings, logging), not Google.

```
AI_BENCH=1 AI_BENCH_CONCURRENCY=50 AI_BENCH_LATENCY_MS=2000 node --import tsx --test tests/performance/ai-chat-performance.test.ts
```

| Concurrent | Runs | `200` responses | p50 | p95 | Max | Server overhead (p95 − 2,000 ms) |
| --- | --- | --- | --- | --- | --- | --- |
| 50 | 3 | 50 / 50 each | 2,076–2,144 ms | 2,081–2,151 ms | 2,151 ms | 81–151 ms |
| 100 | 1 | 100 / 100 | 2,103 ms | 2,110 ms | 2,112 ms | 110 ms |
| 200 | 1 | 200 / 200 | 2,150 ms | 2,166 ms | 2,173 ms | 166 ms |

**Result: pass.** At 200 concurrent requests the server adds at most 166 ms (p95) on top of the model's time.

## 2. Real Gemini answer time

A one-off local script (not committed to the repository) called the configured Gemini model (`gemini-3.5-flash-lite`, free tier) 10 times, one after another with a 2 s pause, using the production system prompt and no tools.

| Calls | Succeeded | Failed | Min | p50 | p95 / Max |
| --- | --- | --- | --- | --- | --- |
| 10 | 9 | 1 (`503` from Google, after 12.3 s) | 1,171 ms | 1,943 ms | 9,606 ms |

**Result: every call, including the failure, finished under 30 s.** The 503 was a Google overload, not a quota error, and the user gets the normal "temporarily unavailable, try again" message.

## 3. Conclusion and limits

- Our server meets the target: 200 concurrent requests, slowest answer 2.2 s with a 2 s model.
- With the real model, single answers take about 1–10 s, so 30 s holds with a wide margin when Google answers.
- 200 **real** concurrent requests cannot be tested on the Gemini free tier (about 10 requests per minute per key). At that load, requests beyond the quota get a fast "busy, try again" reply (`503` with `retryAfterSeconds`) instead of an answer. Meeting the target end to end needs a paid Gemini tier or enough keys in the key pool.
- The real-model sample is 10 calls; p95 is not reliable at that size.
- Found during the run: one call returned an empty reply with no error (likely the model asked for a tool when none was offered). Worth a look in `GeminiClient`.
