import { Pool } from 'pg';
import config from '../config/config.ts';

class DbConnection {
    pool: Pool;

    constructor() {
        this.pool = new Pool({
            host: config.db.dbHost,
            user: config.db.dbUser,
            password: config.db.dbPassword,
            port: Number(config.db.dbPort ?? 5432),
            database: config.db.dbName,
            ssl: config.db.ssl
        });
        // An idle client that loses its connection (database stopped or restarted) emits 'error' on the pool; without a listener Node
        // ends the whole process. Log it and let the next query open a new connection (spec 007, T070).
        this.pool.on('error', error => console.error('Database pool error:', error.message));
    }
}

export default new DbConnection();