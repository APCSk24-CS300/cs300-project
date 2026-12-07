// Builds or refreshes the AI knowledge index of the training policy (spec 010): `npm run ai:index` in src/server.
// Unchanged sections are skipped by content hash, so running it again costs no Gemini quota.
import { runPolicyIndex } from '../src/ai/knowledge/runIndex.ts';
import { closeAiPool } from '../src/connections/aiDb.ts';

const report = await runPolicyIndex();
await closeAiPool();
process.exit(report ? 0 : 1);
