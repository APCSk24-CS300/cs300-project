// Tool-choice evaluation of the student assistant (specs/003, single-purpose tools, prompt v14):
// `npx tsx scripts/toolChoiceEval.ts` in src/server. Sends tests/ai-eval/tool-choice.jsonl through the real gateway
// with the real Gemini chat model and checks which tools the model calls. All data is in memory and made up, so the
// run needs no database and no migration. Nothing is written anywhere.
//
// A case passes when the model's tool calls include one of `expect` (all of them when `all` is true). For every case
// it also reports the number of cards and whether the reply announces a list (a last line ending with a colon) while
// no card is shown.
//
// Options (environment): EVAL_DELAY_MS (pause between cases, default 8000, so under 8 requests a minute),
// EVAL_MAX_QUOTA_ERRORS (stop after this many quota or unavailable errors in a row, default 3), EVAL_LIMIT (first N
// cases), EVAL_ONLY (comma-separated case ids), EVAL_OUT (write the results as Markdown to this file), EVAL_TRACE=1
// (print, for every model call, the input tokens Gemini counted and the size in characters of the system prompt, the
// tool declarations, the conversation and the tool results sent).
import { readFileSync, writeFileSync } from 'node:fs';
import { AIGateway } from '../src/ai/AIGateway.ts';
import { AISettings } from '../src/ai/settings/AISettings.ts';
import { UsageLogger } from '../src/ai/logging/UsageLogger.ts';
import { ToolRegistry } from '../src/ai/tools/ToolRegistry.ts';
import { DecisionClassifier } from '../src/ai/guards/TopicClassifier.ts';
import { GeminiClient } from '../src/clients/GeminiClient.ts';
import config from '../src/config/config.ts';
import type { ActivityByIdRow, ActivityRow, ToolDataStore } from '../src/repositories/AiToolViewsRepository.ts';
import type { RequestLogRow, RequestLogStore } from '../src/repositories/AiRequestLogRepository.ts';

interface Case { id: string, lang: string, message: string, expect: string[], all?: boolean }

const cases: Case[] = readFileSync(new URL('../tests/ai-eval/tool-choice.jsonl', import.meta.url), 'utf8')
	.split('\n').filter(l => l.trim()).map(l => JSON.parse(l));
const only = (process.env.EVAL_ONLY ?? '').split(',').map(s => s.trim()).filter(Boolean);
const selected = (only.length ? cases.filter(c => only.includes(c.id)) : cases).slice(0, Number(process.env.EVAL_LIMIT ?? cases.length));
const delayMs = Number(process.env.EVAL_DELAY_MS ?? 8000);
const maxQuotaErrors = Number(process.env.EVAL_MAX_QUOTA_ERRORS ?? 3);

const day = 86_400_000;
const iso = (offsetDays: number, hourUtc = 1) => new Date(Math.floor(Date.now() / day) * day + offsetDays * day + hourUtc * 3_600_000).toISOString();
function activity(id: string, title: string, category: string, section: string | null, startDay: number): ActivityRow {
	return { activity_id: id, title, category, organization: 'Youth Union', description: `${title} for students.`,
		registration_opens_at: iso(-3), registration_closes_at: iso(startDay - 1), seats_left: 20,
		schedule: [{ starts_at: iso(startDay), ends_at: iso(startDay, 4), location: 'Campus 1' }] as any,
		category_id: 1, training_section_key: section };
}
const ACTIVITIES = [
	activity('ACT-SPORT-1', 'Faculty Football Cup', 'Sports and Recreation', '3.2', 6),
	activity('ACT-COMM-1', 'Campus Clean-Up Day', 'Community Service', '4.1', 7),
	activity('ACT-TECH-1', 'AI Workshop', 'Technology and Innovation', null, 9),
	activity('ACT-CULT-1', 'Lunar New Year Fair', 'Cultural Event', '3.5', 12)
];
class MemoryLog implements RequestLogStore {
	async insert(_row: RequestLogRow) {}
}
function toolData(): ToolDataStore {
	const byId = (id: string): ActivityByIdRow | null => {
		const a = ACTIVITIES.find(x => x.activity_id === id);
		return a ? { ...a, faculty_ids: null, eligibility_notes: null } : null;
	};
	return {
		async searchActivities(s) {
			const q = (s.query ?? '').toLowerCase(), c = (s.category ?? '').toLowerCase();
			return ACTIVITIES.filter(a => (!q || `${a.title} ${a.description}`.toLowerCase().includes(q)) && (!c || a.category.toLowerCase().includes(c)));
		},
		async myBookedSessions() { return []; },
		async myRegistrations() {
			return [{ activity_title: 'Blood Donation Day', status: 'confirmed', registered_at: iso(-10), confirmed_at: iso(-9), sessions_attended: 0, sessions_total: 1 }] as any;
		},
		async myInterestCategoryIds() { return [1]; },
		async myTrainingScore() { return { semester_id: '20261', status: 'available', total: 62 }; },
		async activityById(id) { return byId(id); },
		async myRegistrationStatus() { return null; },
		async mySchedule() {
			return [{ activity_id: 'ACT-BLOOD', activity_title: 'Blood Donation Day', category: 'Health and Wellbeing', starts_at: new Date(iso(3)), ends_at: new Date(iso(3, 4)), location: 'Hall B' }];
		},
		async myParticipations() {
			return [{ activity_id: 'ACT-OLD', activity_title: 'Green Summer 2026', category: 'Community Service', result: 'verified', verified_at: new Date(iso(-60)), invalidated_at: null }];
		},
		async myRequests() {
			return [{ kind: 'activity_score_appeal', status: 'under_review', semester_id: '20261', activity_title: 'Green Summer 2026', submitted_at: new Date(iso(-5)), withdrawn_at: null }];
		},
		async myScoreBySection() {
			return { semester_id: '20261', status: 'available', categories: [
				{ category: 1, label: 'Study', maximum: '20', points: '15', missing: '5', sections: [] },
				{ category: 2, label: 'Regulations', maximum: '25', points: '10', missing: '15', sections: [{ section_key: '2.1', points: '10' }] }] };
		},
		async policySection(key) {
			return [{ policy_key: 'hcmus-1028-2020-handbook-v1', section_key: `${key}.1`, category: Number(key[0]), category_title: 'Section',
				title: `Section ${key}.1`, summary: 'Points for following university regulations.', rules: [] }];
		},
		async serviceLinks() {
			return [{ name: 'Tuition Payment', url: 'https://hocphi.hcmus.edu.vn/' }, { name: 'Course Registration Portal', url: 'https://new-portal4.hcmus.edu.vn/Login.aspx' }];
		},
		async activityCategories() {
			return ['Community Service', 'Cultural Event', 'Sports and Recreation', 'Technology and Innovation'];
		}
	};
}
const policy = {
	async searchPolicy() {
		return [{ policy_key: 'hcmus-1028-2020-handbook-v1', section_key: '4.1', trust: 'official' as const, distance: 0.2, content: 'Voluntary blood donation: +5 points.' }];
	},
	async searchHandbook() {
		return [{ source: 'stsv-2025:042#0', trust: 'official' as const, distance: 0.2, content: 'Article 12. Postponing an exam: apply to the Training Office before the exam.' }];
	}
};

if (!config.gemini.apiKey) {
	console.error('GEMINI_API_KEY is not set; nothing was run.');
	process.exit(1);
}
const student = { userId: 'eval-student', roles: ['student' as const], facultyId: 'IT' };
const gemini = new GeminiClient(config.gemini);
const trace = process.env.EVAL_TRACE === '1';
const tokensByCase: number[] = [];
const llm: typeof gemini = Object.assign(Object.create(Object.getPrototypeOf(gemini)), gemini, {
	async generate(...a: Parameters<GeminiClient['generate']>) {
		const [turns, system, offer] = a;
		const r = await gemini.generate(...a);
		const input = r.usage?.inputTokens ?? 0, output = r.usage?.outputTokens ?? 0;
		tokensByCase[tokensByCase.length - 1] = (tokensByCase.at(-1) ?? 0) + input + output;
		if (trace) {
			const chars = (v: unknown) => JSON.stringify(v ?? '').length;
			console.log(`  call: in=${input} out=${output} system=${system.length} tools=${chars(offer?.declarations ?? [])}`
				+ ` (${offer?.declarations.length ?? 0}) turns=${chars(turns)} results=${chars(offer?.exchanges.map(e => e.results) ?? [])}`);
		}
		return r;
	}
});
const classifier = config.ai.classifierModel && config.ai.classifierModel !== 'off'
	? new DecisionClassifier({ apiKey: config.gemini.apiKey, backupApiKeys: config.gemini.backupApiKeys, model: config.ai.classifierModel })
	: undefined;

type Row = { c: Case, verdict: 'pass' | 'fail' | 'error', tools: string[], cards: number, announcesMissingList: boolean, note: string };
const results: Row[] = [];
let quotaErrors = 0;
let stoppedEarly = false;

for (const c of selected) {
	const registry = new ToolRegistry(toolData(), Date.now, policy);
	const calls: string[] = [];
	const run = registry.run.bind(registry);
	registry.run = async (identity, call, session) => { calls.push(call.name); return run(identity, call, session); };
	const gateway = new AIGateway({ llm, settings: new AISettings({ async loadAiSettings() { return {}; } }),
		logger: new UsageLogger(new MemoryLog()), tools: registry, classifier });
	tokensByCase.push(0);
	const r = await gateway.chat(student, { message: c.message, history: [] });
	if (r.statusCode !== 200) {
		quotaErrors++;
		results.push({ c, verdict: 'error', tools: calls, cards: 0, announcesMissingList: false, note: `${r.statusCode} ${r.outcome} ${r.message ?? ''}` });
		if (quotaErrors >= maxQuotaErrors) { stoppedEarly = true; console.error(`Stopped after ${quotaErrors} errors in a row.`); break; }
	} else {
		quotaErrors = 0;
		const ok = c.all ? c.expect.every(t => calls.includes(t)) : c.expect.some(t => calls.includes(t));
		const cards = r.activities?.length ?? 0;
		const announcesMissingList = cards === 0 && !r.proposal && /[:：]\s*$/.test((r.reply ?? '').trim());
		results.push({ c, verdict: ok ? 'pass' : 'fail', tools: calls, cards, announcesMissingList,
			note: ok ? '' : (r.reply ?? '').slice(0, 140).replace(/\s+/g, ' ') });
	}
	const last = results.at(-1)!;
	console.log(`${c.id}: ${last.verdict} tools=[${last.tools.join(',')}] cards=${last.cards} tokens=${tokensByCase.at(-1)}${last.announcesMissingList ? ' LIST-WITHOUT-CARDS' : ''}`);
	await new Promise(res => setTimeout(res, delayMs));
}

const run = results.filter(r => r.verdict !== 'error');
const passed = run.filter(r => r.verdict === 'pass').length;
const lines = [
	`# Tool-choice evaluation (${new Date().toISOString()})`, '',
	`Model: ${config.gemini.model ?? 'default'}; classifier: ${classifier ? config.ai.classifierModel : 'off'}.`,
	`Cases answered: ${run.length} of ${selected.length}${stoppedEarly ? ' (stopped early: quota or unavailable errors)' : ''}; errors: ${results.length - run.length}.`,
	`Accuracy: ${passed}/${run.length}${run.length ? ` (${Math.round(100 * passed / run.length)}%)` : ''}.`,
	`Replies announcing a list without cards: ${results.filter(r => r.announcesMissingList).length}.`,
	`Model tokens per answered question: mean ${run.length ? Math.round(results.map((r, i) => (r.verdict === 'error' ? 0 : tokensByCase[i] ?? 0)).reduce((a, b) => a + b, 0) / run.length) : 0}.`, '',
	'| Case | Question | Expected | Called | Cards | Result |', '| --- | --- | --- | --- | --- | --- |',
	...results.map(r => `| ${r.c.id} | ${r.c.message} | ${r.c.expect.join(r.c.all ? ' + ' : ' or ')} | ${r.tools.join(', ') || '(none)'} | ${r.cards} | ${r.verdict}${r.note ? `: ${r.note}` : ''} |`)
];
console.log(lines.join('\n'));
if (process.env.EVAL_OUT) writeFileSync(process.env.EVAL_OUT, `${lines.join('\n')}\n`);
process.exit(0);
