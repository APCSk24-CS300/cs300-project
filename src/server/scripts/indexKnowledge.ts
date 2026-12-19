// Builds or refreshes the AI knowledge index of the training policy and the student handbook (spec 010): `npm run ai:index`
// in src/server. Unchanged chunks are skipped by content hash, so running it again costs no Gemini quota.
import { runPolicyIndex } from '../src/ai/knowledge/runIndex.ts';
import { closeAiPool } from '../src/connections/aiDb.ts';

const report = await runPolicyIndex();
await closeAiPool();
process.exit(report ? 0 : 1);
