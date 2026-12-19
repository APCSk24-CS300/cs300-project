import bcrypt from 'bcrypt';
import { randomBytes } from 'node:crypto';
import type { FieldError } from '../helper/adminResponses.ts';
import type {
	AdminImportStore, ImportCredential, ImportResource, ImportRow, ImportSession, PreparedImport
} from '../types/AdminImport.ts';
import { IMPORT_RESOURCES } from '../types/AdminImport.ts';
import type { AdminUserStore, ChangeContext, RoleCode } from '../types/AdminUser.ts';
import type { AdminConfigStore, ConfigImportLookups, PreparedCategoryRow, PreparedCriterionRow } from '../types/AdminConfig.ts';
import { validateCategoryRows, validateCriteriaRows } from './import/validators/configValidators.ts';
import type { ParseLimits, ParsedRecord } from './import/parsers.ts';
import { parseUpload } from './import/parsers.ts';
import { generateTemporaryPassword, type RandomDigits, cryptoDigits } from './import/temporaryPassword.ts';
import { validateUserRoleRows, validateUsersRows, type UserImportContext } from './import/validators/userValidators.ts';
import type { PasswordHasher } from './AdminUserService.ts';

export interface ImportOptions {
	limits: ParseLimits,
	ttlMinutes: number,
	saltRounds?: number,
	hasher?: PasswordHasher,
	random?: RandomDigits,
	now?: () => number
}

export type ValidateOutcome =
	| { kind: 'ok', session: ImportSession }
	| { kind: 'unsupported', message: string }
	| { kind: 'invalid', errors: FieldError[] };

export type ConfirmResult =
	| { kind: 'ok', session: ImportSession }
	| { kind: 'not_found' }
	| { kind: 'expired', message: string }
	| { kind: 'changed', message: string };

/** The resources this build can import: accounts and roles (UC-29), categories and criteria (UC-30). */
const AVAILABLE: readonly ImportResource[] = ['users', 'user-role', 'activity-categories', 'score-criteria'];

const isResource = (value: string): value is ImportResource => (IMPORT_RESOURCES as readonly string[]).includes(value);

/** Rebuilds the parsed record of a validated row from its normalized values, for the re-check at confirm time. */
function recordOf(resource: ImportResource, row: ImportRow): ParsedRecord {
	const p = row.proposedValues;
	const text = (v: unknown) => (v === null || v === undefined ? '' : String(v));
	if (resource === 'activity-categories') return { name: text(p.name), description: text(p.description), isactive: text(p.isActive) };
	if (resource === 'score-criteria') {
		const q = (p.policy ?? {}) as Record<string, unknown>;
		return {
			code: text(p.code), name: text(p.name), description: text(p.description), semesterid: text(q.semesterId), activationat: text(q.activationAt),
			weight: text(q.weight), minpoints: text(q.minPoints), maxpoints: text(q.maxPoints), semestercap: text(q.semesterCap)
		};
	}
	return resource === 'users'
		? { email: text(p.email), fullname: text(p.fullName), role: text(p.role), studentnumber: text(p.studentNumber), facultyid: text(p.facultyId), phonenumber: text(p.phoneNumber) }
		: { email: text(p.email), role: text(p.role) };
}

/**
 * UC-29 two-step import: <code>validate</code> reads and checks a CSV or XLSX file and stores a session without writing
 * anything else; <code>confirm</code> applies the valid rows in one transaction, once (repeating it returns the stored
 * result without the passwords); <code>cancel</code> discards the session. Accounts created by an import get a temporary
 * password by the create-account wizard's rule, shown once in the confirm response and stored only as a hash.
 */
export class AdminImportService {
	private readonly users: AdminUserStore;
	private readonly imports: AdminImportStore;
	private readonly options: ImportOptions;
	private readonly hasher: PasswordHasher;
	private readonly config: AdminConfigStore | null;

	constructor(users: AdminUserStore, imports: AdminImportStore, options: ImportOptions, config: AdminConfigStore | null = null) {
		this.users = users;
		this.imports = imports;
		this.config = config;
		this.options = options;
		this.hasher = options.hasher ?? bcrypt;
	}

	private async context(resource: ImportResource, records: ParsedRecord[], actorId: string): Promise<UserImportContext> {
		const emails = records.map(r => (r.email ?? '').trim()).filter(Boolean);
		const ids = resource === 'users' ? records.map(r => (r.studentnumber ?? '').trim()).filter(Boolean) : [];
		const [{ users, activeAdministrators, administratorsManage }, faculties] = await Promise.all([this.users.findForImport(emails, ids, actorId), this.users.listFaculties()]);
		return { facultyIds: new Set(faculties.map(f => f.id)), existing: users, activeAdministrators, actorId, administratorsManage };
	}

	private rows(resource: ImportResource, records: ParsedRecord[], ctx: UserImportContext): ImportRow[] {
		return resource === 'users' ? validateUsersRows(records, ctx) : validateUserRoleRows(records, ctx);
	}

	async validate(resourceName: string, fileName: string, buffer: Buffer, actor: ChangeContext): Promise<ValidateOutcome> {
		if (!isResource(resourceName)) {
			return { kind: 'invalid', errors: [{ field: 'resource', code: 'INVALID_VALUE', message: `Use one of: ${IMPORT_RESOURCES.join(', ')}` }] };
		}
		if (!AVAILABLE.includes(resourceName)) {
			return { kind: 'invalid', errors: [{ field: 'resource', code: 'NOT_AVAILABLE', message: 'Imports of this resource are not available yet' }] };
		}
		const parsed = await parseUpload(fileName, buffer, this.options.limits);
		if (parsed.kind === 'unsupported') return parsed;
		const REQUIRED: Record<ImportResource, string[]> = { users: ['email', 'fullname', 'role'], 'user-role': ['email', 'role'], 'activity-categories': ['name'], 'score-criteria': ['code', 'name'] };
		const required = REQUIRED[resourceName];
		const missing = required.filter(h => !parsed.headers.includes(h));
		if (missing.length > 0) return { kind: 'unsupported', message: `The file needs these columns: ${required.join(', ')}` };

		let rows: ImportRow[];
		let impact: { affectedSemesters: string[], affectedRecords: number };
		if (resourceName === 'users' || resourceName === 'user-role') {
			const ctx = await this.context(resourceName, parsed.records, actor.actorUserId);
			rows = this.rows(resourceName, parsed.records, ctx);
			impact = { affectedSemesters: [], affectedRecords: rows.filter(r => r.status === 'valid' && r.action !== 'none').length };
		} else {
			if (!this.config) return { kind: 'invalid', errors: [{ field: 'resource', code: 'NOT_AVAILABLE', message: 'Imports of this resource are not available' }] };
			const lookups = await this.config.importLookups();
			rows = this.configRows(resourceName, parsed.records, lookups);
			impact = this.impactOf(resourceName, rows, lookups);
		}
		const now = (this.options.now ?? Date.now)();
		const session = await this.imports.create({
			resource: resourceName, fileName, rows, impact,
			createdByUserId: actor.actorUserId,
			expiresAt: new Date(now + this.options.ttlMinutes * 60_000)
		});
		return { kind: 'ok', session };
	}

	private configRows(resource: ImportResource, records: ParsedRecord[], lookups: ConfigImportLookups): ImportRow[] {
		return resource === 'activity-categories' ? validateCategoryRows(records, lookups) : validateCriteriaRows(records, lookups);
	}

	/** What a configuration import touches, shown before confirming (UC-30 step 5): affected semesters and existing records. */
	private impactOf(resource: ImportResource, rows: ImportRow[], lookups: ConfigImportLookups) {
		const valid = rows.filter(r => r.status === 'valid' && r.action !== 'none');
		if (resource === 'activity-categories') {
			const byName = new Map(lookups.categories.map(c => [c.name.trim().toLowerCase(), c]));
			return { affectedSemesters: [] as string[], affectedRecords: valid.reduce((n, r) => n + (byName.get(String(r.proposedValues.name).toLowerCase())?.activityCount ?? 0), 0) };
		}
		const byCode = new Map(lookups.criteria.map(c => [c.code.toLowerCase(), c]));
		const semesters = new Set<string>();
		let records = 0;
		for (const r of valid) {
			const policy = r.proposedValues.policy as { semesterId?: string } | null;
			if (policy?.semesterId) semesters.add(policy.semesterId);
			records += byCode.get(String(r.proposedValues.code).toLowerCase())?.awardCount ?? 0;
		}
		return { affectedSemesters: [...semesters].sort(), affectedRecords: records };
	}

	get(id: string) {
		return this.imports.get(id);
	}

	cancel(id: string) {
		return this.imports.cancel(id);
	}

	async confirm(id: string, actor: ChangeContext): Promise<ConfirmResult> {
		const found = await this.imports.get(id);
		if (!found) return { kind: 'not_found' };
		if (found.status === 'confirmed') return { kind: 'ok', session: found };
		if (found.status === 'cancelled') return { kind: 'expired', message: 'This import was cancelled. Upload the file again' };
		if (found.status === 'expired') return { kind: 'expired', message: 'This import expired. Upload the file again' };

		// Re-check every valid row against the data as it is now: it may have changed since validation (UC-29 A8).
		const valid = found.rows.filter(r => r.status === 'valid');
		const records = valid.map(r => recordOf(found.resource, r));
		const again = found.resource === 'users' || found.resource === 'user-role'
			? this.rows(found.resource, records, await this.context(found.resource, records, actor.actorUserId))
			: this.configRows(found.resource, records, await this.config!.importLookups());
		const changed = again.map((r, i) => ({ r, row: valid[i] })).filter(x => x.r.status !== 'valid').map(x => x.row.rowNumber);
		if (changed.length > 0) return { kind: 'changed', message: `The data changed since validation (rows ${changed.join(', ')}). Upload the file again` };

		const credentials: ImportCredential[] = [];
		let prepared: PreparedImport;
		if (found.resource === 'users') {
			const creates = [];
			for (const row of valid) {
				const p = row.proposedValues;
				const role = p.role as RoleCode;
				const studentNumber = typeof p.studentNumber === 'string' ? p.studentNumber : null;
				const fullName = String(p.fullName);
				const userId = role === 'student' ? studentNumber! : `STF-${randomBytes(5).toString('hex').toUpperCase()}`;
				const temporaryPassword = generateTemporaryPassword({ fullName, role, studentNumber }, this.options.random ?? cryptoDigits);
				credentials.push({ rowNumber: row.rowNumber, userId, email: String(p.email), temporaryPassword });
				creates.push({
					rowNumber: row.rowNumber,
					input: {
						id: userId, email: String(p.email), fullName, role, studentNumber,
						facultyId: typeof p.facultyId === 'string' ? p.facultyId : null,
						phoneNumber: typeof p.phoneNumber === 'string' ? p.phoneNumber : null,
						passwordHash: await this.hasher.hash(temporaryPassword, this.options.saltRounds ?? 10)
					}
				});
			}
			prepared = { kind: 'users', creates };
		} else if (found.resource === 'activity-categories') {
			prepared = {
				kind: 'activity-categories',
				rows: valid.map((r): PreparedCategoryRow => ({
					rowNumber: r.rowNumber, name: String(r.proposedValues.name),
					description: typeof r.proposedValues.description === 'string' ? r.proposedValues.description : null, isActive: r.proposedValues.isActive !== false
				}))
			};
		} else if (found.resource === 'score-criteria') {
			prepared = {
				kind: 'score-criteria',
				rows: valid.map((r): PreparedCriterionRow => {
					const q = r.proposedValues.policy as { semesterId: string, activationAt: string, weight: number, minPoints: number, maxPoints: number, semesterCap: number } | null;
					return {
						rowNumber: r.rowNumber, code: String(r.proposedValues.code), name: String(r.proposedValues.name),
						description: typeof r.proposedValues.description === 'string' ? r.proposedValues.description : null,
						policy: q ? { semesterId: q.semesterId, activationAt: new Date(q.activationAt), weight: q.weight, minPoints: q.minPoints, maxPoints: q.maxPoints, semesterCap: q.semesterCap } : null
					};
				})
			};
		} else {
			prepared = {
				kind: 'user-role',
				changes: valid.filter(r => r.action === 'update').map(r => ({ rowNumber: r.rowNumber, userId: String(r.proposedValues.userId), role: r.proposedValues.role as RoleCode }))
			};
		}

		const outcome = await this.imports.confirm(id, prepared, actor);
		switch (outcome.kind) {
			case 'not_found': return { kind: 'not_found' };
			case 'cancelled': return { kind: 'expired', message: 'This import was cancelled. Upload the file again' };
			case 'expired': return { kind: 'expired', message: 'This import expired. Upload the file again' };
			case 'changed': return { kind: 'changed', message: `The data changed since validation (rows ${outcome.rowNumbers.join(', ')}). Upload the file again` };
			case 'ok': {
				if (!outcome.applied || credentials.length === 0) return { kind: 'ok', session: outcome.session };
				return { kind: 'ok', session: { ...outcome.session, result: { ...outcome.session.result!, credentials } } };
			}
		}
	}
}
