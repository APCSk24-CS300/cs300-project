import { Router, type Request } from 'express';
import type { AdminAccess } from '../middleware/RequireAdminAccess.ts';
import { function7Handler, invalid, pagination } from '../controllers/ManagerAttendanceController.ts';
import { ok } from '../helper/adminResponses.ts';
import { missing } from '../services/Function7Access.ts';
import { validNumericId } from '../services/AttendanceService.ts';
import type { OwnedTrainingPolicyScoreService } from '../services/OwnedTrainingPolicyScore.ts';
import type { PolicyTextStore } from '../repositories/TrainingPolicyTextRepository.ts';
import { privateFunction7Response } from './ManagerAttendanceRoute.ts';

function semester(req: Request, optional: readonly string[] = []) {
	const id = req.query.semesterId;
	if (!validNumericId(id) || Number(id) > 2147483647 ||
		Object.keys(req.query).some(key => key !== 'semesterId' && !optional.includes(key))) return invalid();
	return id;
}

export function createStudentTrainingPolicyScoreRoute(service: OwnedTrainingPolicyScoreService, access: AdminAccess, texts: PolicyTextStore) {
	const router = Router();
	const read = [privateFunction7Response, access.method(['GET']), ...access.authenticated];
	async function present(summary: NonNullable<Awaited<ReturnType<OwnedTrainingPolicyScoreService['current']>>>) {
		if (!summary.policyKey || summary.resultStage === 'final') return summary;
		const text = await texts.load(summary.policyKey);
		return { ...summary, categories:summary.categories.map(category => ({
			...category, display:'display' in category ? category.display : text.display('category',String(category.category)),
			sections:category.sections.map(section => ({
				...section, display:'display' in section ? section.display : text.display('section',section.sectionKey),
				rules:section.rules.map(rule => ({ ...rule, display:'display' in rule ? rule.display : text.display('rule',rule.ruleKey) })),
			})),
		})) };
	}
	router.all('/training-scores/me/current-policy-summary', ...read, function7Handler(async (req,res,actor) => {
		if (Object.keys(req.query).length) return invalid();
		const summary = await service.current(actor);
		if (!summary) return missing();
		ok(res,await present(summary));
	}));
	router.all('/training-scores/me/policy-summary', ...read, function7Handler(async (req,res,actor) => {
		const include = req.query.includeFinalAggregates;
		if (include !== undefined && include !== 'true') return invalid();
		const score = await service.read(actor,semester(req,['includeFinalAggregates']),include === 'true');
		const summary = await present(score.summary);
		ok(res,'finalAggregates' in score ? { ...summary,finalAggregates:score.finalAggregates } : summary);
	}));
	router.all('/training-scores/me/policy-contributions', ...read, function7Handler(async (req,res,actor) => {
		const semesterId = semester(req,['category','sectionKey','ruleKey','page','limit']);
		const { page,limit } = pagination(req);
		const { category,sectionKey,ruleKey } = req.query;
		const policyKey = /^[a-z0-9]+(?:[._-][a-z0-9]+)*$/;
		if ((category !== undefined && (typeof category !== 'string' || !/^[1-9]\d{0,4}$/.test(category) || Number(category) > 32767)) ||
			(sectionKey !== undefined && (typeof sectionKey !== 'string' || sectionKey.length > 100 || !/^[\w.-]+$/.test(sectionKey))) ||
			(ruleKey !== undefined && (typeof ruleKey !== 'string' || !/^[\w.-]{1,100}$/.test(ruleKey)))) return invalid();
		const { summary,items,ruleKeys,profile } = await service.contributions(actor,semesterId);
		if (profile === 'legacy' && (category && Number(category) > 6 || sectionKey && !/^[1-6](?:\.\d+){1,2}$/.test(sectionKey))) return invalid();
		if (profile === 'declarative' && (sectionKey && !policyKey.test(sectionKey) || ruleKey && !policyKey.test(ruleKey))) return invalid();
		if (ruleKey && ruleKeys && !ruleKeys.has(ruleKey)) return missing();
		const filtered = items.filter(item => (!category || item.category === Number(category)) &&
			(!sectionKey || item.sectionKey === sectionKey) && (!ruleKey || item.ruleKey === ruleKey));
		const text = profile === 'legacy' && summary.policyKey ? await texts.load(summary.policyKey) : undefined;
		const pageItems = filtered.slice((page-1)*limit,page*limit).map(item => ({
			...item,
			display:('display' in item ? item.display : undefined) ?? (item.ruleKey ? text?.display('rule',item.ruleKey) : undefined) ??
				(item.groupKey ? text?.display('scoring_group',item.groupKey) : undefined) ??
				text?.display('section',item.sectionKey),
		}));
		ok(res,{ semesterId,policyKey:summary.policyKey,interpretationRevision:summary.interpretationRevision,
			resultStage:summary.resultStage,status:summary.status,reasonCodes:summary.reasonCodes,items:pageItems,
			pagination:{ page,limit,totalItems:filtered.length,totalPages:Math.ceil(filtered.length/limit) } });
	}));
	return router;
}
