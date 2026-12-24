import { randomUUID } from 'node:crypto';
import type { QueueNotificationInput } from '../../types/Notification.ts';

/**
 * Monthly budget (FR-027, design 7.4, contracts/ai-chat-api.md step 7, T049). The month's estimated cost is the sum
 * of AiRequestLog.cost_usd since the first day of the month in Asia/Saigon. When it reaches `ai.monthly_budget_usd`
 * every question gets the "temporarily unavailable" reply without a model call. When it reaches
 * `ai.budget_alert_percent` of the budget, the administrators who manage AI settings get one in-app notification,
 * once per month (`ai.budget_alert_sent_month` in SystemSetting holds the month that was announced).
 */

const SAIGON_OFFSET_MS = 7 * 3_600_000;   // Asia/Saigon is UTC+7 all year
const CACHE_MS = 30_000;

export const BUDGET_ALERT_NOTIFICATION_TYPE = 'ai_budget_alert';
export const BUDGET_ALERT_SETTING = 'ai.budget_alert_sent_month';

/** The month of an instant in Asia/Saigon, as `YYYY-MM`, and its first moment as a UTC instant. */
export function saigonMonth(nowMs: number): { key: string, start: Date } {
	const local = new Date(nowMs + SAIGON_OFFSET_MS);
	const y = local.getUTCFullYear(), m = local.getUTCMonth();
	return { key: `${y}-${String(m + 1).padStart(2, '0')}`, start: new Date(Date.UTC(y, m, 1) - SAIGON_OFFSET_MS) };
}

export interface MonthlyCostSource {
	costSince(since: Date): Promise<number>
}

export interface BudgetAlertStore {
	/** Records `month` as announced; true only for the one caller that changed it (an atomic claim). */
	claimAlertMonth(month: string): Promise<boolean>,
	/** Users who hold `ai.settings.manage`. */
	budgetRecipients(): Promise<string[]>
}

export interface BudgetState {
	exceeded: boolean,
	costUsd: number,
	budgetUsd: number,
	usedPercent: number
}

export class BudgetGuard {
	private readonly costs: MonthlyCostSource;
	private readonly alerts?: BudgetAlertStore;
	private readonly notifications?: { queueMany(inputs: QueueNotificationInput[]): Promise<number> };
	private readonly now: () => number;
	private readonly onError: (err: unknown) => void;
	private cached?: { at: number, month: string, cost: number };
	private alertedMonth: string | null = null;

	constructor(options: {
		costs: MonthlyCostSource,
		alerts?: BudgetAlertStore,
		notifications?: { queueMany(inputs: QueueNotificationInput[]): Promise<number> },
		now?: () => number,
		onError?: (err: unknown) => void
	}) {
		this.costs = options.costs;
		this.alerts = options.alerts;
		this.notifications = options.notifications;
		this.now = options.now ?? Date.now;
		this.onError = options.onError ?? (() => {});
	}

	/**
	 * The month's cost against the budget. The cost is read at most every 30 s; costs added with `add` count at once.
	 * A budget of 0 means no budget. When the log cannot be read and no earlier value exists the question is allowed:
	 * the per-user bars and the project limits still bound the cost.
	 */
	async check(budgetUsd: number, alertPercent: number): Promise<BudgetState> {
		const t = this.now();
		const month = saigonMonth(t);
		if (!this.cached || this.cached.month !== month.key || t - this.cached.at >= CACHE_MS) {
			try {
				this.cached = { at: t, month: month.key, cost: await this.costs.costSince(month.start) };
			} catch (err) {
				this.onError(err);
				if (!this.cached || this.cached.month !== month.key) this.cached = { at: t, month: month.key, cost: 0 };
			}
		}
		const cost = this.cached.cost;
		if (budgetUsd <= 0) return { exceeded: false, costUsd: cost, budgetUsd, usedPercent: 0 };
		const usedPercent = (cost / budgetUsd) * 100;
		if (alertPercent > 0 && usedPercent >= alertPercent) await this.alert(month.key, cost, budgetUsd, usedPercent);
		return { exceeded: cost >= budgetUsd, costUsd: cost, budgetUsd, usedPercent };
	}

	/** Counts the cost of a request just logged, so the stop does not wait for the next read. */
	add(costUsd: number): void {
		if (this.cached && costUsd > 0) this.cached.cost += costUsd;
	}

	private async alert(month: string, cost: number, budget: number, percent: number) {
		if (this.alertedMonth === month || !this.alerts || !this.notifications) return;
		try {
			if (!(await this.alerts.claimAlertMonth(month))) {
				this.alertedMonth = month;
				return;
			}
			this.alertedMonth = month;
			const recipients = await this.alerts.budgetRecipients();
			if (recipients.length === 0) return;
			const message = `The AI assistant has used ${Math.floor(percent)}% of this month's budget `
				+ `(about $${cost.toFixed(2)} of $${budget.toFixed(2)}). It stops answering when the budget is reached.`;
			const eventKey = `ai-budget:${month}:${randomUUID()}`;
			await this.notifications.queueMany(recipients.map(recipientUserId =>
				({ recipientUserId, eventKey, type: BUDGET_ALERT_NOTIFICATION_TYPE, message, emailEnabled: false })));
		} catch (err) {
			this.onError(err);
		}
	}
}
