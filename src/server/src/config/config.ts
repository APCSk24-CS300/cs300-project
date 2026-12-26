import 'dotenv/config';
import { readBackupKeys } from '../clients/apiKeyPool.ts';

/** A positive whole number from an environment value, or the fallback when it is missing or invalid. */
function positiveInt(value: string | undefined, fallback: number): number {
	const n = Number(value);
	return Number.isInteger(n) && n > 0 ? n : fallback;
}
// Add SSL for hosting
const ssl = (prefix: string) => {
  if (process.env[`${prefix}_SSL`] !== 'true') return false;

  return {
    rejectUnauthorized: true,
    ...(process.env[`${prefix}_SSL_CA`]
      ? { ca: process.env[`${prefix}_SSL_CA`] }
      : {})
  };
};

const dbHost = process.env.DB_HOST || (process.env.NODE_ENV === 'production' ? '' : 'db');
if (!dbHost) throw new Error('DB_HOST is required in production');
const dbPort = Number(process.env.DB_PORT || 5432);
const dbName = process.env.DB_NAME || process.env.POSTGRES_DB;

const config: any = {
	client: {},
	server: {
		port: Number(process.env.PORT || process.env.BACKEND_PORT || 8080)
	},
	notifications: {
		reminderSweepMs: positiveInt(process.env.ACTIVITY_REMINDER_SWEEP_INTERVAL_MS, 10 * 60_000)
	},
	thirdparty: {},
	gemini: {
		apiKey: process.env.GEMINI_API_KEY,
		backupApiKeys: readBackupKeys(process.env),   // GEMINI_BACKUP_API_KEY_0, _1, ...: tried in order when the keys before them are rate limited
		model: process.env.GEMINI_MODEL || process.env.GEMINI_BACKUP_MODEL,
		timeoutMs: 20000
	},
	// db: {
	// 	dbHost: process.env.LOCAL_DB_HOST,
	// 	dbUser: process.env.LOCAL_DB_USER,
	// 	dbPassword: process.env.LOCAL_DB_PASSWORD,
	// 	dbName: process.env.LOCAL_DB_NAME,
	// 	dbPort: process.env.LOCAL_DB_PORT
	// },
	db: {
		dbHost: dbHost,
		dbUser: process.env.DB_USER || process.env.POSTGRES_USER,
		dbPassword: process.env.DB_PASSWORD || process.env.POSTGRES_PASSWORD,
		dbName: dbName || process.env.POSTGRES_DB,
		dbPort: dbPort,
		ssl: ssl('DB')
	},
	// AI module (specs/003-ai-assistant-safety). Runtime limits and switches live in
	// SystemSetting (ai.*), not here; these are secrets and connection details only.
	ai: {
		historySecret: process.env.AI_HISTORY_SECRET,
		db: {
			dbHost: process.env.AI_DB_HOST || dbHost,
			dbUser: process.env.AI_DB_USER || 'ai_gateway',
			dbPassword: process.env.AI_DB_PASSWORD,
			dbName: process.env.AI_DB_NAME || dbName,
			dbPort: Number(process.env.AI_DB_PORT || dbPort),
			ssl: ssl('AI_DB')
		},
		// Input classifier on the Gemini Decisions API (design 4.2). Empty or "off" turns the check off.
		classifierModel: process.env.GEMINI_DECISION_MODEL ?? 'gemini-decision-1',
		embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
		// Requests per minute per client address on /api/ai (design 7.5 layer A). Raise it when many users share one
		// address (for example a campus network behind NAT).
		ipLimitPerMinute: Math.max(1, Number(process.env.AI_IP_LIMIT_PER_MINUTE) || 30),
		// Public proxies between the client and this server (1 when the Next.js forwarder is hosted on a public address).
		trustedProxyHops: Math.min(5, Math.max(0, Math.trunc(Number(process.env.AI_TRUSTED_PROXY_HOPS) || 0)))
	},
	jwt: {
		secret: process.env.JWT_SECRET
	},
	// Attachments of activities (specs/007-activity-management D-050): files live outside PostgreSQL, in this directory.
	attachments: {
		directory: process.env.ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY || 'data/activity-attachments'
	},
	// System Administration imports (specs/006-system-admin). Optional; invalid values fall back to the defaults.
	admin: {
		import: {
			maxBytes: positiveInt(process.env.ADMIN_IMPORT_MAX_BYTES, 2_097_152),
			maxRows: positiveInt(process.env.ADMIN_IMPORT_MAX_ROWS, 5_000),
			ttlMinutes: positiveInt(process.env.ADMIN_IMPORT_TTL_MINUTES, 60)
		}
	}
};

export default config;
