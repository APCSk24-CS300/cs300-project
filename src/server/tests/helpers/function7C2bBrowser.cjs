const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const { Pool } = require('pg');

const web = 'http://127.0.0.1:3008';
const backend = 'http://127.0.0.1:8088/api/v1';
const debuggerUrl = 'http://127.0.0.1:55384/json';
const apiPath = '/manager/attendance-result/activities/F7-ACT';
const pagePath = '/manager/attendance-result/F7-ACT';
const url = new URL(process.env.FUNCTION7_TEST_DATABASE_URL);
const schema = process.env.FUNCTION7_C2B_SCHEMA;
assert.equal(url.hostname, '127.0.0.1');
assert.match(url.pathname, /^\/function7_test(?:_[a-z0-9_]+)?$/);
assert.match(schema ?? '', /^f7_[a-f0-9]{32}$/);
const db = new Pool({ connectionString: url.href, options: `-c search_path=${schema},public` });

async function main() {
  async function api(path, method = 'GET', token, data, etag) {
    const response = await fetch(backend + path, { method, headers: { 'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }), ...(etag && { 'If-Match': etag }) },
      body: data === undefined ? undefined : JSON.stringify(data) });
    return { status: response.status, body: await response.json(), etag: response.headers.get('ETag') };
  }
  const credentials = { email: 'f7-manager@example.invalid', password: 'function7-demo' };
  const login = await api('/auth/login', 'POST', undefined, credentials);
  assert.equal(login.status, 200);
  const token = login.body.data.token;
  const save = async (session, operation, registrationIds) => {
    const draft = await api(`${apiPath}/sessions/${session}/previews`, 'POST', token, { operation, registrationIds });
    assert.equal(draft.status, 201);
    const written = await api(`/manager/attendance-result/previews/${draft.body.data.previewId}/confirm`, 'POST', token,
      { confirmed: true, acknowledgeDestructive: true, reason: 'Isolated browser acceptance' }, draft.etag);
    assert.equal(written.status, 200, JSON.stringify(written.body));
  };
  const state = async () => (await db.query(`SELECT (SELECT count(*)::int FROM "ParticipationListVersion") AS versions,
    ARRAY(SELECT to_jsonb(t) FROM "TrainingScore" t ORDER BY score_id) AS scores,
    ARRAY(SELECT to_jsonb(c) FROM "ActivityScoreAwardClaim" c ORDER BY student_id) AS claims`)).rows[0];
  assert.equal((await state()).versions, 0);
  await save(1, 'create', ['1']);
  await save(2, 'create', []);

  const tab = await (await fetch(`${debuggerUrl}/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const pending = new Map();
  const writes = new Map();
  let sequence = 0;
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    const { method, params } = message;
    if (method === 'Network.requestWillBeSent' && params.request.method === 'POST'
      && params.request.url === `${web}/api/backend${apiPath}/versions`) {
      writes.set(params.requestId, { headers: params.request.headers, body: params.request.postData });
    }
    if (method === 'Network.responseReceived' && writes.has(params.requestId)) {
      writes.get(params.requestId).status = params.response.status;
    }
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result.value;
  async function until(expression) {
    for (let attempt = 0; attempt < 120; attempt++) {
      try { if (await evaluate(`Boolean(${expression})`)) return; }
      catch (error) { if (!/context|navigat|target/i.test(error.message)) throw error; }
      await wait(250);
    }
    assert.fail(`Missing browser state ${expression}\n${await evaluate('document.body?.innerText')}`);
  }
  const text = value => `document.body?.innerText.includes(${JSON.stringify(value)})`;
  const button = label => `[...document.querySelectorAll('button')].find(b => !b.disabled && b.innerText.trim() === ${JSON.stringify(label)})`;
  const click = async label => { await until(button(label)); await evaluate(`(${button(label)}).click()`); };
  const navigate = path => send('Page.navigate', { url: web + path });
  const fill = (selector, value) => evaluate(`(() => { const input = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});
    input.dispatchEvent(new Event('input',{bubbles:true})); })()`);

  try {
    await send('Network.enable');
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Network.clearBrowserCookies');
    await send('Storage.clearDataForOrigin', { origin: web, storageTypes: 'local_storage,session_storage' });
    await navigate('/login');
    await until("document.querySelector('input[type=password]')");
    await wait(1000);
    await fill('input[type=email]', credentials.email);
    await fill('input[type=password]', credentials.password);
    await evaluate("document.querySelector('button[type=submit]').click()");
    await until("!location.pathname.startsWith('/login')");
    await navigate(`${pagePath}?lang=en`);
    await click('Confirm participation');
    // Change equal-sized evidence while the review dialog holds the old ETag.
    await save(1, 'replace', ['2']);
    await click('Publish official result');
    await until(text('The reviewed evidence changed.'));
    assert.equal((await state()).versions, 0);
    await click('Confirm participation');
    await click('Publish official result');
    await until(text('Confirmed version 1'));
    await until(text('Official version 1'));
    const first = await state();
    assert.equal(first.versions, 1);
    assert.deepEqual(first.claims.map(row => row.student_id), ['f7-s2']);
    await save(1, 'replace', ['1', '2']);
    await navigate(`${pagePath}?lang=vi`);
    await until(text('Phiên bản chính thức 1'));
    await click('Xác nhận lại kết quả tham gia');
    await click('Công bố kết quả chính thức');
    await until(text('Đã xác nhận phiên bản 2'));
    const second = await state();
    assert.equal(second.versions, 2);
    assert.deepEqual(second.claims.map(row => row.student_id), ['f7-s1', 'f7-s2']);
    assert.deepEqual(second.scores[0], first.scores[0]);
    assert.deepEqual([...writes.values()].map(entry => entry.status), [412, 200, 200]);
    for (const entry of writes.values()) {
      const header = Object.keys(entry.headers).find(key => key.toLowerCase() === 'if-match');
      assert.match(entry.headers[header], /^"[A-Za-z0-9_-]{43}"$/);
      assert.deepEqual(JSON.parse(entry.body), { confirmed: true });
    }
    console.log('Chromium and real Next proxy: stale review 412, English Version 1, Vietnamese Version 2, stable credit identity.');
  } finally {
    socket.close();
    await fetch(`${debuggerUrl}/close/${tab.id}`);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.end());
