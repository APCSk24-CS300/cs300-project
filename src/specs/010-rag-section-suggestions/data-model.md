# Data model: Training policy RAG

Migration `src/db/migrations/012_ai_policy_knowledge.sql` (Supabase copy `20261207090000_ai_policy_knowledge.sql`).

## TrainingPolicySectionText (new)

| Column | Type | Rule |
|---|---|---|
| policy_key, section_key | text | PK, FK to `TrainingPolicySection` |
| title | text | not blank |
| summary | text | not blank; paraphrase of `docs/assets/training-score-policy.md` |
| keywords | text | Vietnamese search words, may be empty |

The migration stops if a section has no text.

## ai_training_section_v (new view)

`policy_key, section_key, category, title, summary, keywords, rules jsonb[{rule_key, description, points, unit}]`. Granted `SELECT` to `ai_gateway`. No evidence, no person.

## AiKnowledgeChunk (existing, spec 003)

Policy chunks: `source_type = 'scoring_policy'`, `source_id = '<policy>:<section>'`, `chunk_index = 0`, `audience = 'public'`, `trust = 'official'`, `content_hash = sha256(content)`. `ai_gateway` gains `INSERT, UPDATE` (Ai* table, design 6.4) and RLS policies where RLS is on.

## Activity (existing columns of migration 010)

`training_policy_key`, `training_section_key`, `section_classification` (`unclassified | proposed | confirmed`), `section_classification_reason`. A manager's choice writes `proposed` and the reason; clearing writes NULLs and `unclassified` (the table check requires both together).
