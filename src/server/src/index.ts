// libs
import { createApp } from './app.ts';
import config from './config/config.ts';
import { closeAiPool } from './connections/aiDb.ts';
import { runPolicyIndex } from './ai/knowledge/runIndex.ts';

// this will be added when i make the database
// import DbConnection from './connections/DbConnection.ts';

const app = createApp();


// port magic
const server = app.listen(config.server.port, () => {
	console.log(`Server is running at http://localhost:${config.server.port}`);
	// Index the training policy for the AI in the background (spec 010). Unchanged sections cost nothing; AI_INDEX_ON_START=false skips it.
	if (process.env.AI_INDEX_ON_START !== 'false') void runPolicyIndex();
});


// graceful shutdown
async function shutdown() {
	server.close(async (err) => {
		if (err) {
			console.log(`Graceful shutdown failed. The server is fucked`);
		}

		// await DbConnection.pool.end();
		await closeAiPool();
	});
}

process.on('SIGTERM', async () => {
	console.log('Server ending now. Good night');
	await shutdown();
});
process.on('SIGINT', async () => {
	console.log('Server ending now. Good night');
	await shutdown();
});