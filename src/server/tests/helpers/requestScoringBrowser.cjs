const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const site = 'http://127.0.0.1:13008';
const debuggerUrl = 'http://127.0.0.1:55387';
const policyKey = 'hcmus-1028-2020-v1';
const research = '1.3.1.participation';
const ordinary = '1.3.2.participation';
const survey = '2.4.survey';
const ownerPath = id => '/requests/' + id;
const staffPath = id => '/manager/appeals/' + id;

async function connect(url) {
	const socket = new WebSocket(url);
	await new Promise((resolve, reject) => {
		socket.addEventListener('open', resolve, { once: true });
		socket.addEventListener('error', reject, { once: true });
	});
	let sequence = 0;
	const pending = new Map();
	socket.addEventListener('message', event => {
		const reply = JSON.parse(event.data);
		const job = pending.get(reply.id);
		if (!job) return;
		pending.delete(reply.id);
		clearTimeout(job.timer);
		if (reply.error) job.reject(new Error(reply.error.message));
		else job.resolve(reply.result);
	});
	const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
		const id = ++sequence;
		const timer = setTimeout(() => {
			pending.delete(id);
			reject(new Error('Chromium timed out on ' + method));
		}, 20_000);
		pending.set(id, { resolve, reject, timer });
		socket.send(JSON.stringify({ id, method, params, sessionId }));
	});
	return { send, close: () => socket.close() };
}

async function actor(send, username) {
	const { browserContextId } = await send('Target.createBrowserContext');
	const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
	const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
	const command = (method, params) => send(method, params, sessionId);
	await command('Runtime.enable');
	const evaluate = async (fn, ...args) => {
		const response = await command('Runtime.evaluate', {
			expression: '(' + fn.toString() + ')(...' + JSON.stringify(args) + ')',
			awaitPromise: true, returnByValue: true,
		});
		if (response.exceptionDetails) throw new Error(response.result.description);
		return response.result.value;
	};
	const until = async (fn, ...args) => {
		for (let attempt = 0; attempt < 120; attempt++) {
			try {
				const value = await evaluate(fn, ...args);
				if (value) return value;
			} catch (error) {
				if (!/context|navigation/i.test(error.message)) throw error;
			}
			await delay(125);
		}
		throw new Error('Browser condition timed out: ' + JSON.stringify(args) + '\n' +
			await evaluate(() => location.pathname + '\n' + document.body?.innerText.slice(0, 750)));
	};
	const navigate = async path => {
		await command('Page.navigate', { url: site + path });
		await until(path => location.pathname === path && document.readyState === 'complete', path.split('?')[0]);
	};
	const show = text => until(text => document.body?.innerText.includes(text), text);
	const click = text => {
		const find = (label, press) => {
			const button = Array.from(document.querySelectorAll('button,a')).find(element =>
				element.textContent.trim() === label && !element.disabled);
			if (press) button?.click();
			return !!button;
		};
		return until(find, text, true);
	};
	const api = async (path, status = 200, options = {}) => {
		const result = await evaluate(async ({ path, options }) => {
			const headers = new Headers({ Authorization: 'Bearer ' + localStorage.getItem('myhcmus:token') });
			if (options.etag) headers.set('If-Match', options.etag);
			if (options.key) headers.set('Idempotency-Key', options.key);
			let body;
			if (options.upload) {
				body = new FormData();
				body.set('operation', 'create');
				body.set('draftKey', options.upload);
				body.set('file', new Blob(['%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'],
					{ type: 'application/pdf' }), 'controlled-approval.pdf');
			} else if (options.body) {
				headers.set('Content-Type', 'application/json');
				body = JSON.stringify(options.body);
			}
			const response = await fetch('/api/backend' + path, { method: options.method || 'GET', headers, body });
			return { status: response.status, etag: response.headers.get('etag'), envelope: await response.json() };
		}, { path, options });
		assert.equal(result.status, status, path + ' ' + JSON.stringify(result.envelope));
		return { data: result.envelope.data, etag: result.etag };
	};

	await navigate('/login');
	await until(() => document.querySelector('input[type=password]') !== null);
	await delay(550);
	await evaluate(email => {
		for (const [type, value] of [['email', email], ['password', 'recognition-demo']]) {
			const input = document.querySelector('input[type=' + type + ']');
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
			input.dispatchEvent(new Event('input', { bubbles: true }));
		}
		document.querySelector('button[type=submit]').click();
	}, username + '@example.invalid');
	await until(() => location.pathname !== '/login' && !!localStorage.getItem('myhcmus:token'));
	console.log('Signed in as ' + username);
	return { api, navigate, evaluate, until, show, click, command, dispose: () =>
		send('Target.disposeBrowserContext', { browserContextId }) };
}

async function run() {
	const version = await fetch(debuggerUrl + '/json/version').then(response => response.json());
	const browser = await connect(version.webSocketDebuggerUrl);
	const actors = [];
	const signIn = async name => {
		const page = await actor(browser.send, name);
		actors.push(page);
		return page;
	};
	try {
		const student = await signIn('f7-s1');
		const manager = await signIn('f7-manager');
		const admin = await signIn('fixture-admin');
		const file = async (type, query, fields, description) => {
			const { data: options } = await student.api('/requests/filing-options?type=' + type + query);
			const draftKey = randomUUID();
			const { data: staged } = await student.api('/requests/evidence-uploads', 201,
				{ method: 'POST', key: randomUUID(), upload: draftKey });
			const { data: receipt } = await student.api('/requests', 201, { method: 'POST', key: randomUUID(),
				body: { type, draftKey, contextToken: options.contextToken, description,
					uploadHandles: [staged.original.handle], ...fields,
					...(options.selectedRecord?.ref && { disputedResultRef: options.selectedRecord.ref }) },
			});
			return { id: receipt.original.requestId, type, description };
		};
		const activity = label => file('activity_score_appeal', '&activityId=F7-ACT', { activityId: 'F7-ACT' }, label);
		const evidence = (claim, label) => file('non_activity_score_appeal', '&semesterId=1&policySubjectRef=verified-survey',
			{ semesterId: '1', policySubjectRef: 'verified-survey', claim }, label);
		const decision = async (request, fields, pageOpen = false) => {
			const path = staffPath(request.id);
			if (pageOpen) {
				await manager.navigate(path + '?lang=en');
				await manager.click('Open for review');
				await manager.show(request.description);
			}
			const { etag: openVersion } = await manager.api(path + '/review-context?view=open');
			const { data: opened } = await manager.api(path + '/open', 200,
				{ method: 'POST', key: randomUUID(), etag: openVersion, body: { open: true } });
			const { data: context, etag } = await manager.api(path + '/review-context');
			assert(context.decisionToken);
			const options = { method: 'POST', etag, key: randomUUID(),
				body: { action: 'approve', type: request.type, decisionToken: context.decisionToken,
					evidenceIds: [opened.detail.revisions[0].evidence[0].evidenceId],
					verificationBasis: 'Verified controlled supporting evidence',
					...(fields.disposition && { relatedResultRef: context.relatedResultRef }), ...fields },
			};
			const recorded = (await manager.api(path + '/actions', 200, options)).data;
			const replay = (await manager.api(path + '/actions', 200, options)).data;
			assert.deepEqual(replay.original, recorded.original);
			assert.equal(recorded.current.status, fields.disposition ? 'rejected' : 'approved');
			return recorded;
		};
		const view = async (request, status) => {
			await student.navigate('/student' + ownerPath(request.id) + '?lang=en');
			await student.show(request.description);
			const origin = await student.evaluate(() => performance.timeOrigin);
			await student.command('Page.reload', { ignoreCache: true });
			await student.until(origin => performance.timeOrigin !== origin, origin);
			await student.show(request.description);
			await student.show(status);
			return (await student.api(ownerPath(request.id))).data.decision;
		};
		const change = (operation, requestedPoints) => ({ recordChange: { operation,
			value: { kind: 'rule', rule: { policyKey, ruleKey: survey }, requestedPoints } } });
		const readScores = async total => {
			const { data: summary } = await student.api('/training-scores/me/policy-summary?semesterId=1');
			assert.equal(summary.total, total);
			return (await student.api('/training-scores/me/policy-contributions?semesterId=1')).data.items;
		};
		const showScoreDetail = async (total, categories) => {
			await student.navigate('/student/training-scores?lang=en');
			await student.until(() => {
				const select = document.querySelector('#training-scores-title')?.parentElement.querySelector('select');
				if (!select?.querySelector('option[value="1"]')) return false;
				select.value = '1';
				select.dispatchEvent(new Event('change', { bubbles: true }));
				return true;
			});
			await student.show(total + ' / 100');
			for (const { index, rules } of categories) {
				await student.until(index => {
					const button = document.querySelectorAll('section[aria-labelledby="training-scores-title"] button[aria-expanded]')[index];
					if (button?.getAttribute('aria-expanded') === 'false') button.click();
					return !!button;
				}, index);
				await student.until(rules => {
					const detail = document.querySelector('section[aria-labelledby="training-scores-title"] button[aria-expanded="true"]');
					const rows = document.getElementById(detail?.getAttribute('aria-controls'))?.querySelectorAll('tr') ?? [];
					return rules.every(([rule, points, source]) => Array.from(rows).some(row =>
						row.cells[0]?.textContent.includes(rule) &&
						source.some(label => row.cells[0]?.textContent.includes(label)) &&
						row.cells[3]?.textContent.trim() === points));
				}, rules);
			}
		};
		const appealSources = ['Approved appeal', 'Khiếu nại được duyệt'];
		const researchSources = ['Approved recognition', 'Công nhận được duyệt'];
		const academic = { index: 0, rules: [[research, '5', researchSources], [ordinary, '5', appealSources]] };
		const surveyCategory = points => ({ index: 1, rules: [[survey, points, appealSources]] });

		const recognition = await file('external_recognition', '&categoryCode=academic',
			{ categoryCode: 'academic', subject: 'Controlled external research' }, 'UC-25 evidence verified');
		const base = await activity('UC-26 missing ordinary base');
		const duplicate = await activity('UC-26 existing ordinary base');
		const missing = await evidence('missing', 'UC-33 missing assessment');
		await student.navigate('/student/requests?lang=en');
		await student.show('Controlled external research');
		await manager.navigate('/manager/appeals?lang=en');
		await manager.show('Controlled external research');
		await manager.navigate('/manager/appeals/windows?lang=en');
		await manager.show('Faculty of the local fixture');
		await admin.navigate('/admin/request-assignments/' + base.id + '?lang=en');
		await admin.api('/admin/request-assignments/' + base.id);
		await manager.api('/admin/request-assignments/' + base.id, 403);
		for (const selected of [recognition, base, missing]) await manager.api(ownerPath(selected.id), 403);

		await decision(recognition, { rule: { policyKey, ruleKey: research }, entitlementBasis: 'One verified research entitlement',
			ruleSelectionBasis: 'Verified historical rule from issuer evidence',
			occurrenceVerification: { occurredAt: '2026-09-10T09:00:00+07:00', verificationBasis: 'Verified exact issuer reference' },
		}, true);
		await decision(base, {});
		await decision(missing, change('record_missing', 5));
		const details = await readScores(15);
		for (const [request, rule, source] of [[recognition, research, 'approved_recognition'],
			[base, ordinary, 'approved_appeal'], [missing, survey, 'approved_appeal']]) {
			const approved = await view(request, 'Approved');
			assert.equal(approved.outcome, 'approved');
			const items = details.filter(item => item.ruleKey === rule);
			assert.equal(items.length, 1);
			assert.deepEqual([items[0].contributionId, items[0].source, items[0].effectivePoints],
				[approved.relatedResultRef, source, '5']);
		}
		await showScoreDetail(15, [academic, surveyCategory('5')]);

		await decision(duplicate, { action: 'reject', disposition: 'already_reflected', reason: 'Verified existing award' });
		assert.equal((await view(duplicate, 'Rejected')).disposition, 'already_reflected');
		assert.deepEqual(await readScores(15), details);

		const correction = await evidence('incorrect', 'UC-33 corrected assessment');
		await decision(correction, change('correct', 8));
		const corrected = (await readScores(18)).filter(item => item.ruleKey === survey);
		assert.equal(corrected.length, 1);
		assert.equal(corrected[0].effectivePoints, '8');
		assert.equal((await view(correction, 'Approved')).relatedResultRef, corrected[0].contributionId);
		await showScoreDetail(18, [surveyCategory('8')]);

		const revoked = await evidence('revoke', 'UC-33 revoked assessment');
		await decision(revoked, { recordChange: { operation: 'revoke' } });
		assert.equal((await view(revoked, 'Approved')).relatedResultRef, corrected[0].contributionId);
		assert(!(await readScores(10)).some(item => item.ruleKey === survey));

		await showScoreDetail(10, [academic]);
		console.log(version.Browser + ': all three approvals, exact replay, persisted reload and score parity passed.');
		console.log('Already reflected held at 15. UC-33 correction and revocation moved 15 to 18 to 10.');
		console.log('Student list, score detail, Manager queue/open/windows and Administrator context passed.');
	} finally {
		await Promise.all(actors.map(page => page.dispose()));
		browser.close();
	}
}

run().catch(error => { console.error(error); process.exitCode = 1; });
