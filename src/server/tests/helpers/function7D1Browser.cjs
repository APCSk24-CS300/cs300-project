const assert = require('node:assert/strict');
const { mkdir, readFile } = require('node:fs/promises');
const { resolve } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { Pool } = require('pg');

const web = 'http://127.0.0.1:3008';
const backend = `${web}/api/backend`;
const debuggerUrl = 'http://127.0.0.1:55384/json';
const apiPath = '/manager/attendance-result/activities/F7-ACT';
const pagePath = '/manager/attendance-result/F7-ACT';
const url = new URL(process.env.FUNCTION7_TEST_DATABASE_URL);
const schema = process.env.FUNCTION7_C2B_SCHEMA;
const pdfEvidence = process.env.FUNCTION7_PDF_EVIDENCE_DIR && resolve(process.env.FUNCTION7_PDF_EVIDENCE_DIR);
const e2 = process.env.FUNCTION7_E2_BROWSER === '1';
const firstName = pdfEvidence ? 'Nguyễn Thị Ánh Dương Phạm Trần Đỗ Hồ Huỳnh Võ Lê Hoàng Vũ Đặng' : 'Student One';
assert.equal(url.hostname, '127.0.0.1');
assert.match(url.pathname, /^\/function7_test(?:_[a-z0-9_]+)?$/);
assert.match(schema ?? '', /^f7_[a-f0-9]{32}$/);
const db = new Pool({ connectionString: url.href, options: `-c search_path=${schema},public` });

async function api(path, method = 'GET', token, data, etag) {
  const response = await fetch(backend + path, { method, headers: { 'Content-Type': 'application/json',
    ...(token && { Authorization: `Bearer ${token}` }), ...(etag && { 'If-Match': etag }) },
    body: data === undefined ? undefined : JSON.stringify(data) });
  return { status: response.status, body: await response.json(), etag: response.headers.get('ETag') };
}

async function authenticate(email) {
  const response = await api('/auth/login', 'POST', undefined, { email, password: 'function7-demo' });
  assert.equal(response.status, 200);
  return response.body.data.token;
}

async function officialState() {
  return (await db.query(`SELECT
    ARRAY(SELECT to_jsonb(v) FROM "ParticipationListVersion" v ORDER BY version) AS versions,
    ARRAY(SELECT to_jsonb(p) FROM "Participation" p ORDER BY participation_id) AS participation,
    ARRAY(SELECT to_jsonb(t) FROM "TrainingScore" t ORDER BY score_id) AS scores,
    ARRAY(SELECT to_jsonb(c) FROM "ActivityScoreAwardClaim" c ORDER BY student_id) AS claims,
    ARRAY(SELECT to_jsonb(a) FROM "AuditLog" a ORDER BY audit_id) AS audit`)).rows[0];
}

async function main() {
  const manager = 'f7-manager@example.invalid';
  const token = await authenticate(manager);
  const save = async (session, operation, registrationIds) => {
    const draft = await api(`${apiPath}/sessions/${session}/previews`, 'POST', token, { operation, registrationIds });
    assert.equal(draft.status, 201, JSON.stringify(draft.body));
    const written = await api(`/manager/attendance-result/previews/${draft.body.data.previewId}/confirm`, 'POST', token,
      { confirmed: true, acknowledgeDestructive: true, reason: 'Isolated D1 browser acceptance' }, draft.etag);
    assert.equal(written.status, 200, JSON.stringify(written.body));
  };
  assert.equal((await officialState()).versions.length, 0);
  let independent;
  if (e2) {
    const { fixtureAppealAward } = await import('./function7C2bFixture.ts');
    independent = await fixtureAppealAward(db, '2');
    assert.equal(independent.kind, 'claimed');
  }
  if (pdfEvidence) {
    await db.query(`UPDATE "User" SET full_name=$1 WHERE user_id='f7-s1'`, [firstName]);
    await db.query(`UPDATE "Activity" SET title=$1 WHERE activity_id='F7-ACT'`, ['Hoạt động tình nguyện mùa hè']);
  }
  await save(1, 'create', ['1']);
  const incomplete = e2 && await api(`${apiPath}/proposal`, 'GET', token);
  if (incomplete) assert.equal(incomplete.body.data.hasProposal, false);
  await save(2, 'create', []);
  const reviewed = e2 && await api(`${apiPath}/proposal`, 'GET', token);
  if (reviewed) {
    assert.equal(reviewed.body.data.participantCount, 1);
    const stale = await api(`${apiPath}/versions`, 'POST', token, { confirmed: true }, incomplete.etag);
    assert.equal(stale.status, 412);
  }

  const tab = await (await fetch(`${debuggerUrl}/new?about:blank`, { method: 'PUT' })).json();
  const socket = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const pending = new Map();
  const requests = new Map();
  const exports = new Map();
  let sequence = 0;
  socket.addEventListener('message', event => {
    const { id, error, result, method, params } = JSON.parse(event.data);
    if (method === 'Network.requestWillBeSent' && params.request.url.startsWith(`${web}/api/backend${apiPath}/versions`)) {
      requests.set(params.requestId, { method: params.request.method });
    }
    if (method === 'Network.responseReceived' && requests.has(params.requestId)) requests.get(params.requestId).status = params.response.status;
    if (method === 'Network.responseReceived' && params.response.url.startsWith(`${web}/api/backend${apiPath}/export`)) {
      exports.set(params.response.url, { status: params.response.status,
        headers: Object.fromEntries(Object.entries(params.response.headers).map(([key, value]) => [key.toLowerCase(), value])) });
    }
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error.message));
    else request.resolve(result);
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
    assert.fail(`Missing state ${expression}\n${await evaluate('document.body?.innerText')}`);
  }
  const text = value => `document.body?.innerText.includes(${JSON.stringify(value)})`;
  const popup = value => `document.querySelector('dialog[open]')?.innerText.includes(${JSON.stringify(value)})`;
  const button = label => `[...document.querySelectorAll('button')].find(b => !b.disabled && b.innerText.trim() === ${JSON.stringify(label)})`;
  const click = async label => { await until(button(label)); await evaluate(`(${button(label)}).click()`); };
  const navigate = path => send('Page.navigate', { url: web + path });
  const fill = (selector, value) => evaluate(`(() => { const input = document.querySelector(${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});
    input.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  const proxiedExportError = async (bearer, status, code) => {
    const result = await send('Runtime.evaluate', { awaitPromise: true, returnByValue: true, expression:
      `fetch(${JSON.stringify(`/api/backend${apiPath}/export`)}, {headers: {Authorization: ${JSON.stringify(`Bearer ${bearer}`)}}})
        .then(async response => [response.status, (await response.json()).code])` });
    assert.deepEqual(result.result.value, [status, code]);
  };
  const download = async (label, language, version, expected, absent) => {
    if (!pdfEvidence) return;
    const directory = resolve(pdfEvidence, label);
    await mkdir(directory, { recursive: true });
    await send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: directory });
    const filename = `participation-list-F7-ACT-v${version}.pdf`;
    const requestUrl = `${web}/api/backend${apiPath}/export?language=${language}`;
    exports.delete(requestUrl);
    await click(language === 'vi' ? 'Xuất phiên bản xác nhận mới nhất (PDF)' : 'Export latest confirmed version (PDF)');
    await until(popup(language === 'vi' ? 'Đã bắt đầu tải tệp PDF.' : 'PDF download started.'));
    let bytes;
    for (let attempt = 0; attempt < 100 && !bytes; attempt++) {
      bytes = await readFile(resolve(directory, filename)).catch(error => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (!bytes) await wait(100);
    }
    assert.ok(bytes, `Chromium did not save ${filename}`);
    const { status, headers } = exports.get(requestUrl) ?? {};
    assert.equal(status, 200);
    assert.equal(headers['content-type'], 'application/pdf');
    assert.equal(headers['content-language'], language);
    assert.equal(headers['content-disposition'], `attachment; filename="${filename}"`);
    assert.equal(headers['cache-control'], 'no-store');
    assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
    const { pdfSquashed } = await import('./pdfText.ts');
    const content = pdfSquashed(bytes);
    for (const item of expected) assert.ok(content.includes(item.replace(/\s+/g, '')), `PDF lacks ${item}`);
    if (absent) assert.ok(!content.includes(absent.replace(/\s+/g, '')), `PDF contains ${absent}`);
    console.log(`Downloaded ${label}/${filename} through Chromium and verified its headers and text.`);
  };

  try {
    await send('Network.enable');
    await send('Network.setBypassServiceWorker', { bypass: true });
    await send('Network.clearBrowserCookies');
    await send('Storage.clearDataForOrigin', { origin: web, storageTypes: 'local_storage,session_storage' });
    await navigate('/login');
    await until("document.querySelector('input[type=password]')");
    await wait(1000);
    await fill('input[type=email]', manager);
    await fill('input[type=password]', 'function7-demo');
    await evaluate("document.querySelector('button[type=submit]').click()");
    await until("!location.pathname.startsWith('/login')");
    if (e2) {
      await navigate('/manager/attendance-result?lang=en');
      await until(`document.querySelector('a[href^="${pagePath}?"]')`);
      console.log(`Completed queue ready in ${Math.round(await evaluate('performance.now()'))} ms (Chromium navigation).`);
    }
    await navigate(`${pagePath}?lang=en`);
    await until(text('No confirmed Participation List yet.'));
    assert.equal(await evaluate(`Boolean(${button('View Participation List')})`), false);
    if (pdfEvidence) await proxiedExportError(token, 409, 'INVALID_STATE');
    await click('Confirm participation');
    await click('Publish official result');
    await until(text('Confirmed version 1'));
    const first = await officialState();
    if (reviewed) {
      const replay = await api(`${apiPath}/versions`, 'POST', token, { confirmed: true }, reviewed.etag);
      assert.equal(replay.status, 200);
      assert.equal(replay.body.data.summary.version, 1);
      assert.equal(replay.body.data.awardedCredits, 1);
      assert.deepEqual(await officialState(), first);
      assert.equal(first.claims.length, 2);
      const current = await api(`${apiPath}/proposal`, 'GET', token);
      const noOp = await api(`${apiPath}/versions`, 'POST', token, { confirmed: true }, current.etag);
      assert.equal(noOp.status, 200);
      assert.equal(noOp.body.data.summary.version, 1);
      assert.equal(noOp.body.data.awardedCredits, 0);
      assert.equal(noOp.body.data.unchangedParticipants, 1);
      assert.deepEqual(await officialState(), first);
    }
    await click('View Participation List');
    await until(popup('Latest confirmed version'));
    await until(popup(firstName));
    await until(popup('Scoped manager'));
    await download('version-1-en', 'en', 1, ['Official Participation List', 'Version: 1', firstName]);
    await click('Close');
    if (pdfEvidence) {
      await navigate(`${pagePath}?lang=vi`);
      await click('Xem danh sách tham gia');
      await until(popup(firstName));
      await download('version-1-vi', 'vi', 1, ['Danh sách tham gia chính thức', 'Phiên bản: 1', firstName]);
      await click('Đóng');
    }
    assert.deepEqual(await officialState(), first);

    await save(1, 'replace', ['2']);
    await navigate(`${pagePath}?lang=en`);
    await until(text('Pending reconfirmation'));
    const pending = await officialState();
    assert.deepEqual(pending.versions, first.versions);
    assert.deepEqual(pending.scores, first.scores);
    await click('View Participation List');
    await until(popup(firstName));
    assert.equal(await evaluate(`Boolean(${popup('Student Two')})`), false);
    await download('pending-reconfirmation', 'en', 1, ['Version: 1', firstName], 'Student Two');
    await click('Close');
    assert.deepEqual(await officialState(), pending);

    await navigate(`${pagePath}?lang=vi`);
    await click('Xác nhận lại kết quả tham gia');
    await click('Công bố kết quả chính thức');
    await until(text('Đã xác nhận phiên bản 2'));
    await click('Xem danh sách tham gia');
    await until(popup('Phiên bản xác nhận mới nhất'));
    await until(popup('Student Two'));
    const second = await officialState();
    assert.equal(second.versions.length, 2);
    if (e2) {
      assert.ok(second.participation.find(row => row.registration_id === 1).invalidated_at);
      assert.deepEqual(second.scores, first.scores);
    }
    await evaluate("(()=>{const select=document.querySelector('dialog[open] select');select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await until(popup('Phiên bản lịch sử'));
    await until(popup(firstName));
    await fill("dialog[open] input[type=search]", 'Student Two');
    await until(popup('Không tìm thấy sinh viên phù hợp trên trang này.'));
    await download('from-historical-view', 'vi', 2, ['Phiên bản: 2', 'Student Two'], firstName);
    await until(popup('Phiên bản lịch sử'));
    await until(popup('Không tìm thấy sinh viên phù hợp trên trang này.'));
    await click('Về phiên bản mới nhất');
    await until(popup('Student Two'));
    await click('Đóng');
    assert.deepEqual(await officialState(), second);

    const session = await api(`${apiPath}/sessions/2`, 'GET', token);
    const removal = await api(`${apiPath}/sessions/2/delete-list`, 'POST', token,
      { confirmed: true, reason: 'Isolated D1 deletion' }, session.etag);
    assert.equal(removal.status, 200);
    await navigate(`${pagePath}?lang=en`);
    await until(text('Pending reconfirmation'));
    const deleted = await officialState();
    assert.deepEqual(deleted.versions, second.versions);
    await click('View Participation List');
    await until(popup('Student Two'));
    await download('after-deletion', 'en', 2, ['Version: 2', 'Student Two'], firstName);
    await click('Close');
    assert.deepEqual(await officialState(), deleted);

    await save(2, 'create', []);
    await save(1, 'replace', []);
    await navigate(`${pagePath}?lang=en`);
    await click('Reconfirm participation');
    await click('Publish official result');
    await until(text('Confirmed version 3'));
    const empty = await officialState();
    await click('View Participation List');
    await until(popup('This confirmed version has no participants.'));
    await download('confirmed-empty', 'en', 3, ['Version: 3', 'This confirmed version has no participants.']);
    assert.equal(await evaluate(`Boolean(${popup('No confirmed Participation List yet.')})`), false);
    await click('Close');
    assert.deepEqual(await officialState(), empty);

    if (e2) {
      await save(1, 'replace', ['1']);
      await navigate(`${pagePath}?lang=en`);
      await click('Reconfirm participation');
      await click('Publish official result');
      await until(text('Confirmed version 4'));
      const restored = await officialState();
      assert.deepEqual(restored.scores, first.scores);
      assert.deepEqual(restored.claims, first.claims);
      assert.deepEqual(restored.versions.slice(0, 3), empty.versions);
      assert.equal(restored.participation.find(row => row.registration_id === 1).invalidated_at, null);
      assert.ok(restored.scores.some(row => String(row.score_id) === independent.scoreId));
    }

    const outside = await authenticate('f7-other@example.invalid');
    const student = await authenticate('f7-s1@example.invalid');
    if (e2) {
      assert.equal((await api('/participation/me/1', 'GET', student)).body.data.outcome, 'verified');
      assert.equal((await api('/participation/me/2', 'GET', student)).status, 404);

      await send('Network.clearBrowserCookies');
      await send('Storage.clearDataForOrigin', { origin: web, storageTypes: 'local_storage,session_storage' });
      await navigate('/login');
      await until("document.querySelector('input[type=password]')");
      await wait(1000);
      await fill('input[type=email]', 'f7-s1@example.invalid');
      await fill('input[type=password]', 'function7-demo');
      await evaluate("document.querySelector('button[type=submit]').click()");
      await until("!location.pathname.startsWith('/login')");
      const { historyMessages } = await import('../../../client/src/features/student-participation/messages.ts');
      const history = historyMessages.vi;
      await navigate('/student/participation-history');
      await until(text(history.title));
      await until(`document.querySelector('main select option[value="1"]')`);
      await evaluate("(()=>{const select=document.querySelector('main select');select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await fill('main input[maxlength="64"]', 'F7-ACT');
      await click(history.apply);
      const ownedRow = "Array.from(document.querySelectorAll('main tbody tr')).find(row => row.innerText.includes('F7-ACT'))";
      await until(`${ownedRow}?.innerText.includes(${JSON.stringify(history.corrected)})`);
      await evaluate(`${ownedRow}.querySelector('button').click()`);
      await until(popup(history.verified));
      await until(popup(history.corrected));
      await until(popup(history.attendance));
      console.log('Student browser history shows the filtered, corrected official result and owned attendance detail.');
    }
    assert.equal((await api(`${apiPath}/versions`, 'GET', outside)).status, 404);
    assert.equal((await api(`${apiPath}/versions/1`, 'GET', outside)).status, 404);
    assert.equal((await api(`${apiPath}/versions/1`, 'GET', student)).status, 403);
    assert.equal((await api(`${apiPath}/versions/99`, 'GET', token)).status, 404);
    if (pdfEvidence) {
      await proxiedExportError(outside, 404, 'NOT_FOUND');
      await proxiedExportError(student, 403, 'FORBIDDEN');
    }
    const reads = [...requests.values()].filter(request => request.method === 'GET');
    assert.ok(reads.length >= 12);
    assert.ok(reads.every(request => request.status === 200));
    const confirmations = e2 ? 4 : 3;
    assert.deepEqual([...requests.values()].filter(request => request.method !== 'GET'), Array(confirmations).fill({ method: 'POST', status: 200 }));
    console.log(`Browser acceptance passed. ${reads.length} proxied GETs, ${confirmations} confirmations, bilingual popup, 404/403 scope and unchanged official rows across reads.`);
  } finally {
    socket.close();
    await fetch(`${debuggerUrl}/close/${tab.id}`);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.end());
