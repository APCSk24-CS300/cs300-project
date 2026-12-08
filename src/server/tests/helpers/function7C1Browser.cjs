const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { Pool } = require('pg');

const client = 'http://127.0.0.1:3000';
const backend = 'http://127.0.0.1:8080/api/v1';
const debuggerUrl = 'http://127.0.0.1:55382/json';
const manager = 'f7-manager@example.invalid';
const password = 'function7-demo';
const view = '/manager/attendance-result/F7-ACT';
const activity = '/manager/attendance-result/activities/F7-ACT';
const databaseUrl = new URL(process.env.FUNCTION7_TEST_DATABASE_URL);
const schema = process.env.FUNCTION7_C1_SCHEMA;
assert.equal(databaseUrl.hostname, '127.0.0.1');
assert.match(databaseUrl.pathname, /^\/function7_test(?:_[a-z0-9_]+)?$/);
assert.match(schema ?? '', /^f7_[a-f0-9]{32}$/);
const db = new Pool({ connectionString: databaseUrl.href, options: `-c search_path=${schema},public` });

async function main() {
  async function api(path, method = 'GET', { token, etag, data } = {}) {
    const response = await fetch(backend + path, { method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...(etag && { 'If-Match': etag }) },
      body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json(), etag: response.headers.get('ETag') };
  }
  const auth = await api('/auth/login', 'POST', { data: { email: manager, password } });
  assert.equal(auth.status, 200);
  const token = auth.body.data.token;
  const result = async (page = 1) => {
    const response = await api(`${activity}/proposal?page=${page}&limit=1`, 'GET', { token });
    assert.equal(response.status, 200);
    return { etag: response.etag, data: response.body.data };
  };
  const draft = async (session, operation, registrationIds) => {
    const response = await api(`${activity}/sessions/${session}/previews`, 'POST', { token, data: { operation, registrationIds } });
    assert.equal(response.status, 201);
    return response;
  };
  const save = async review => {
    const response = await api(`/manager/attendance-result/previews/${review.body.data.previewId}/confirm`, 'POST',
      { token, etag: review.etag, data: { confirmed: true, acknowledgeDestructive: true, reason: 'C1 isolated browser acceptance' } });
    assert.equal(response.status, 200);
    return response.body.data;
  };
  const official = async () => (await db.query(`SELECT
    (SELECT jsonb_agg(p ORDER BY participation_id) FROM "Participation" p) AS participation,
    (SELECT jsonb_agg(s ORDER BY score_id) FROM "TrainingScore" s) AS credits,
    (SELECT count(*)::int FROM "ParticipationListVersion") AS versions`)).rows[0];
  const baseline = await official();
  assert.ok(baseline.participation?.length && baseline.credits?.length);
  assert.equal(baseline.versions, 0);
  const { rows: [student] } = await db.query(`SELECT registration_id::text FROM "Registration" WHERE activity_id='F7-ACT' AND user_id='00127001'`);

  const page = await (await fetch(debuggerUrl + '/new?about:blank', { method: 'PUT' })).json();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  const pending = new Map();
  const responses = [];
  let requestId = 0;
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Network.responseReceived' && message.params.response.url.startsWith(`${client}/api/backend${activity}/proposal`)) {
      responses.push(message.params.response.status);
    }
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve, { once: true }); ws.addEventListener('error', reject, { once: true }); });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++requestId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  const quote = JSON.stringify;
  async function waitFor(expression) {
    for (let attempt = 0; attempt < 160; attempt++) {
      try { if (await evaluate(`Boolean(${expression})`)) return; }
      catch (error) { if (!/context|navigat|target/i.test(error.message)) throw error; }
      await delay(250);
    }
    throw new Error(`Missing browser state ${expression}\n${await evaluate('document.body?.innerText')}`);
  }
  const selector = value => `document.querySelector(${quote(value)})`;
  const contains = value => `document.body?.innerText.includes(${quote(value)})`;
  const navigate = path => send('Page.navigate', { url: client + path });
  const click = async target => {
    await waitFor(target);
    await evaluate(`(${target}).click()`);
  };
  const fill = (query, value) => evaluate(`(()=>{ const input=${selector(query)};
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${quote(value)});
    input.dispatchEvent(new Event('input',{bubbles:true})); })()`);

  try {
    await send('Network.enable');
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Network.clearBrowserCookies');
    await send('Storage.clearDataForOrigin', { origin: client, storageTypes: 'local_storage,session_storage' });
    await navigate('/login');
    await waitFor(selector('input[type=password]'));
    await delay(1200);
    await fill('input[type=email]', manager);
    await fill('input[type=password]', password);
    await evaluate("document.querySelector('form').requestSubmit()");
    await click(selector('a[href="/manager/attendance-result"]'));
    await click(selector(`main a[href="${view}"]`));
    await waitFor(contains('Chưa có đề xuất tham gia'));
    assert.equal(await evaluate(`${selector('main progress')}.value`), 0);

    const initial = await result();
    assert.equal(initial.data.hasProposal, false);
    await save(await draft(1, 'create', [student.registration_id, '1']));
    const partial = await result();
    assert.equal(partial.data.hasProposal, false);
    assert.deepEqual(partial.data.activity.progress, { savedSessions: 1, totalSessions: 2 });
    const unsaved = await draft(2, 'create', []);
    assert.equal((await result()).etag, partial.etag);
    assert.equal((await save(unsaved)).listState, 'saved_empty');

    await navigate(view + '?lang=en');
    await waitFor(contains('Unconfirmed participation proposal'));
    await waitFor("Array.from(document.querySelectorAll('table tr')).some(tr=>tr.innerText.includes('Student Two')&&tr.innerText.includes('Not eligible'))");
    await waitFor("Array.from(document.querySelectorAll('table tr')).some(tr=>tr.innerText.includes('Student One')&&tr.innerText.includes('Eligible'))");
    await waitFor(contains('Initial verification deadline'));
    await waitFor(contains('Confirmation requires the shared activity award integration.'));
    assert.equal(await evaluate(`${selector('main progress')}.value`), 2);
    assert.equal(await evaluate("Array.from(document.querySelectorAll('section[aria-label=\"Participation Results\"] button')).some(b=>/^(Confirm|Reconfirm)/.test(b.textContent))"), false);

    const before = await result();
    assert.equal((await result(2)).etag, before.etag);
    assert.equal(before.data.participantCount, 2);
    assert.equal(before.data.canConfirm, false);
    await save(await draft(1, 'replace', [student.registration_id, '2']));
    const after = await result();
    assert.equal(after.data.participantCount, before.data.participantCount);
    assert.deepEqual(after.data.items, before.data.items);
    assert.notEqual(after.etag, before.etag);
    assert.equal((await result()).etag, after.etag);
    await navigate(view + '?lang=en');
    await waitFor("Array.from(document.querySelectorAll('table tr')).some(tr=>tr.innerText.includes('Student Two')&&tr.innerText.includes('Eligible'))");

    const saved = await api(activity + '/sessions/2', 'GET', { token });
    assert.equal((await api(activity + '/sessions/2/delete-list', 'POST', { token, etag: saved.etag,
      data: { confirmed: true, reason: 'C1 isolated browser acceptance' } })).status, 200);
    const deleted = await result();
    assert.equal(deleted.data.hasProposal, false);
    assert.equal(deleted.data.participantCount, null);
    assert.ok(deleted.data.blockers.includes('INCOMPLETE_ATTENDANCE'));
    await navigate(view + '?lang=en');
    await waitFor(contains('Participation proposal unavailable'));
    await waitFor(contains('Save an attendance list for every configured session.'));
    assert.equal(await evaluate(`${selector('main progress')}.value`), 1);
    assert.equal((await api(activity + '/versions', 'POST', { token, etag: after.etag, data: { confirmed: true } })).status, 405);
    assert.deepEqual(await official(), baseline);
    assert.ok(responses.length >= 4 && responses.every(status => status === 200));
    console.log(JSON.stringify({ proposalProxyStatuses: responses, progress: ['0/2', '1/2', '2/2', '1/2'],
      unchangedParticipantCount: after.data.participantCount, officialVersions: baseline.versions,
      preservedParticipationRows: baseline.participation.length, preservedCreditRows: baseline.credits.length,
      before: before.etag, after: after.etag }));
  } finally {
    ws.close();
    await fetch(`${debuggerUrl}/close/${page.id}`);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.end());
