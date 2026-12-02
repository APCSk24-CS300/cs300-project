import 'dotenv/config';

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
	thirdparty: {},
	gemini: {
		apiKey: process.env.GEMINI_API_KEY,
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
		classifierModel: process.env.GEMINI_CLASSIFIER_MODEL || 'gemini-2.5-flash-lite',
		embeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001'
	},
	jwt: {
		secret: process.env.JWT_SECRET
	}
};

export default config;
