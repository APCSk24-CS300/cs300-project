import { createApp } from './app.ts';
import config from './config/config.ts';
import { closeAiPool } from './connections/aiDb.ts';
import DbConnection from './connections/db.ts';
import { closePhaseCConnections, verifyRestrictedRuntime } from './connections/phaseC.ts';

const { db, ai, server } = config;
if (db.dbHost !== '127.0.0.1' || db.dbPort !== 15436 || db.dbName !== 'myHCMUS' ||
	db.dbUser !== 'app_runtime' || ai.db.dbHost !== db.dbHost || ai.db.dbPort !== db.dbPort ||
	ai.db.dbName !== db.dbName || server.port !== 18086) {
	throw new Error('The handbook demo requires its isolated loopback configuration');
}

// Exercise the normal HTTP routes on loopback without starting background delivery or indexing jobs.
const listener = createApp({ verifiedRestrictedRuntime: await verifyRestrictedRuntime() }).listen(server.port, '127.0.0.1', () => {
	console.log(`Handbook demo API listening on 127.0.0.1:${server.port}`);
});
const shutdown = () => listener.close(() => {
	void Promise.all([DbConnection.pool.end(), closeAiPool(), closePhaseCConnections()]);
});
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
