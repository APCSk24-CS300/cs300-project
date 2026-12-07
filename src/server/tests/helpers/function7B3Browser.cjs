const assert = require("node:assert/strict");
const { existsSync, mkdtempSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const { Pool } = require("pg");

const host = "http://127.0.0.1:3000";
const root = "/manager/attendance-result";
const activity = root + "/F7-ACT";
const session = activity + "/sessions/1";
const api = root + "/activities/F7-ACT";
const targets = process.env.FUNCTION7_BROWSER_DEBUGGER ?? "http://127.0.0.1:55382/json";
const manager = "f7-manager@example.invalid";
const password = "function7-demo";
const q = JSON.stringify;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const dbUrl = new URL(process.env.FUNCTION7_TEST_DATABASE_URL);
const schema = process.env.FUNCTION7_B3_SCHEMA;
assert.equal(dbUrl.hostname, "127.0.0.1");
assert.match(dbUrl.pathname, /^\/function7_test(?:_[a-z0-9_]+)?$/);
assert.match(schema ?? "", /^f7_[a-f0-9]{32}$/);
const db = new Pool({ connectionString: dbUrl.href, options: "-c search_path=" + schema + ",public" });

async function apiRequest(path, method = "GET", headers = {}, data) {
  const res = await fetch(host + "/api/backend" + path, {
    method, headers: { "Content-Type": "application/json", ...headers }, body: data ? JSON.stringify(data) : undefined,
  });
  return { status: res.status, data: (await res.json()).data, etag: res.headers.get("etag") };
}
async function login(email) {
  const res = await apiRequest("/auth/login", "POST", {}, { email, password });
  assert.equal(res.status, 200);
  return { Authorization: "Bearer " + res.data.token };
}
const official = async () => (await db.query(`SELECT
  (SELECT jsonb_agg(p ORDER BY participation_id) FROM "Participation" p) AS participation,
  (SELECT jsonb_agg(s ORDER BY score_id) FROM "TrainingScore" s) AS credits`)).rows[0];
const members = async () => (await db.query(`SELECT student_id FROM "AttendanceListMember"
  WHERE activity_id='F7-ACT' AND schedule_id=1 ORDER BY student_id`)).rows.map(row => row.student_id);
const listCount = async () => (await db.query(`SELECT count(*)::int AS n FROM "AttendanceList"
  WHERE activity_id='F7-ACT' AND schedule_id=1 AND is_saved`)).rows[0].n;
const auditCount = async () => (await db.query(`SELECT count(*)::int AS n FROM "AuditLog"
  WHERE entity_type='AttendanceList' AND entity_id='F7-ACT' AND action='attendance.list.change'`)).rows[0].n;

async function main() {
  const { attendanceB2: copy } = await import("../../../client/src/features/manager-participation/attendance-b2-messages.ts");
  // A separate disposable directory retains the files actually downloaded by Chrome.
  const files = mkdtempSync(join(__dirname, "../../node_modules/f7-b3-"));
  const writeCsv = (name, ...rows) => {
    const file = join(files, name + ".csv");
    writeFileSync(file, ["studentNumber", ...rows].join("\r\n") + "\r\n");
    return file;
  };
  const target = await (await fetch(targets + "/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  const pending = new Map();
  const responses = [];
  let sequence = 0;
  ws.addEventListener("message", event => {
    const msg = JSON.parse(event.data);
    if (msg.method === "Network.responseReceived") {
      const { url, status } = msg.params.response;
      if (url.startsWith(host + "/api/backend/")) responses.push({ path: new URL(url).pathname, status });
    }
    const ticket = pending.get(msg.id);
    if (!ticket) return;
    pending.delete(msg.id);
    if (msg.error) ticket.reject(new Error(msg.error.message));
    else ticket.resolve(msg.result);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "Browser evaluation failed");
    return r.result.value;
  };
  async function wait(expression) {
    for (let elapsed = 0; elapsed < 40_000; elapsed += 250) {
      try { if (await evaluate("Boolean(" + expression + ")")) return; }
      catch (error) { if (!/context|navigat|target|document/i.test(error.message)) throw error; }
      await delay(250);
    }
    throw new Error("Browser condition failed: " + expression + "\n" + String(await evaluate("document.body?.innerText")).slice(0, 2500));
  }
  const el = selector => "document.querySelector(" + q(selector) + ")";
  const text = value => "document.body?.innerText.includes(" + q(value) + ")";
  const button = (label, scope = "document") => "Array.from((" + scope + ")?.querySelectorAll('button')??[])"
    + ".find(b=>!b.disabled&&(b.textContent.trim()===" + q(label) + "||b.getAttribute('aria-label')===" + q(label) + "))";
  const click = async expression => {
    await wait(expression);
    try { await evaluate("(" + expression + ").click()"); }
    catch (error) { if (!/context|navigat/i.test(error.message)) throw error; }
  };
  const enter = (selector, value) => evaluate("(()=>{const input=" + el(selector) + ";"
    + "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input," + q(value)
    + ");input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  const assertCount = (label, value) => wait("Array.from(document.querySelectorAll('dt')).some(d=>d.textContent.trim()==="
    + q(label) + "&&d.nextElementSibling?.textContent.trim()===" + q(String(value)) + ")");
  const dialog = el("dialog[open]");
  async function upload(file, m) {
    await click(button(m.import));
    await wait(el("dialog[open] input[type=file]"));
    const { root: tree } = await send("DOM.getDocument");
    const { nodeId } = await send("DOM.querySelector", { nodeId: tree.nodeId, selector: "dialog[open] input[type=file]" });
    await send("DOM.setFileInputFiles", { nodeId, files: [file] });
    await click(button(m.uploadAction, dialog));
    await wait(text(m.chooseOperation));
  }
  async function select(m, operation) {
    const label = m.operations[operation];
    await click(button(label));
    await wait(button(label) + "?.getAttribute('aria-pressed')==='true'");
    await wait(el("main table"));
  }
  async function confirm(m, reason, result = m.saved) {
    await click(button(m.final));
    if (reason) {
      await click("Array.from(document.querySelectorAll('label')).find(l=>l.textContent.trim()==="
        + q(m.acknowledge) + ")?.querySelector('input[type=checkbox]')");
      await enter('main input[maxlength="500"]', reason);
    }
    await click(button(m.confirm));
    await wait(text(result));
  }

  try {
    const before = await official();
    assert.ok(before.participation?.length && before.credits?.length);
    assert.equal(await listCount(), 0);
    await send("Page.enable");
    await send("Network.enable");
    await send("Network.setBypassServiceWorker", { bypass: true });
    await send("Network.clearBrowserCookies");
    await send("Storage.clearDataForOrigin", { origin: host, storageTypes: "local_storage,session_storage" });
    await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: files });
    await send("Page.navigate", { url: host + "/login" });
    await wait(el('input[type="password"]'));
    await delay(1400);
    await enter('input[type="email"]', manager);
    await enter('input[type="password"]', password);
    await evaluate("document.querySelector('form').requestSubmit()");
    await click(el('a[href="' + root + '"]'));
    await wait(text(copy.vi.title));
    await click(el('main a[href="' + activity + '"]'));
    await wait("document.querySelector('main progress')?.value===0");
    await click(el('main a[href="' + session + '"]'));
    await wait(text(copy.vi.missingDetail));
    await click(el("main details summary"));
    const downloaded = {};
    for (const format of ["csv", "xlsx"]) {
      const name = "attendance-import-template." + format;
      await click(el('a[download][href="/templates/' + name + '"]'));
      downloaded[format] = join(files, name);
      for (let attempt = 0; attempt < 80 && !existsSync(downloaded[format]); attempt++) await delay(250);
      assert.ok(existsSync(downloaded[format]), "Browser did not download " + name);
    }
    assert.equal(readFileSync(downloaded.csv, "utf8"), "studentNumber\r\n00127001\r\n");
    assert.equal(readFileSync(downloaded.xlsx).subarray(0, 2).toString(), "PK");

    await upload(downloaded.xlsx, copy.vi);
    assert.equal(await listCount(), 0);
    await wait(text("00127001"));
    await select(copy.vi, "create");
    await confirm(copy.vi);
    assert.deepEqual(await members(), ["00127001"]);

    const m = copy.en;
    await click(el('main a[lang="en"]'));
    await wait(text(m.state));
    await upload(downloaded.csv, m);
    await select(m, "add");
    await assertCount(m.existingRows, 1);
    await confirm(m, null, m.noChanges);
    assert.equal(await auditCount(), 1);

    await upload(writeCsv("add", "00127001", "f7-s1", "f7-s1", "wrong", "f7-s3"), m);
    await select(m, "add");
    await assertCount(m.duplicateRows, 1);
    await assertCount(m.invalidRows, 2);
    await wait(el('main input[maxlength="128"]'));
    await enter('main input[maxlength="128"]', "f7-s2");
    await click(button(m.repair));
    await assertCount(m.invalidRows, 1);
    await click(button(m.exclude));
    await assertCount(m.excludedRows, 1);
    await confirm(m);
    assert.deepEqual(await members(), ["00127001", "f7-s1", "f7-s2"]);

    await upload(writeCsv("remove", "f7-s2"), m);
    await select(m, "remove");
    await confirm(m, "Attendance removal confirmed");
    assert.deepEqual(await members(), ["00127001", "f7-s1"]);

    await upload(downloaded.xlsx, m);
    await select(m, "replace");
    await wait(text(m.replaceWarning));
    await click(button(m.removed));
    await wait("Array.from(document.querySelectorAll('main td')).some(td=>td.textContent==='f7-s1')");
    await confirm(m, "Attendance replacement reviewed");
    assert.deepEqual(await members(), ["00127001"]);

    const addFile = writeCsv("concurrent", "f7-s2");
    await upload(addFile, m);
    await click(button(m.cancel));
    await wait(text(m.cancelled));
    assert.equal(await auditCount(), 4);
    assert.deepEqual(await members(), ["00127001"]);

    await upload(addFile, m);
    await select(m, "add");
    const auth = await login(manager);
    const other = await apiRequest(api + "/sessions/1/previews", "POST", auth, { operation: "add", registrationIds: ["1"] });
    assert.equal(other.status, 201);
    assert.equal((await apiRequest(root + "/previews/" + other.data.previewId + "/confirm", "POST",
      { ...auth, "If-Match": other.etag }, { confirmed: true })).status, 200);
    await confirm(m, null, m.stale);
    assert.deepEqual(await members(), ["00127001", "f7-s1"]);
    await click(button(m.refreshReview));
    await wait(text(m.refreshed));
    await upload(addFile, m);
    await select(m, "add");
    await confirm(m);
    assert.deepEqual(await members(), ["00127001", "f7-s1", "f7-s2"]);
    assert.equal(await auditCount(), 6);

    await click(el('main a[href^="' + activity + '?"]'));
    await wait("location.pathname===" + q(activity));
    await send("Page.reload");
    await wait("document.querySelector('main progress')?.value===1");
    await click(button(m.history));
    await wait(text("Attendance replacement reviewed"));
    await click("Array.from(document.querySelectorAll('summary')).find(s=>s.textContent.trim()===" + q(m.historyDetails) + ")");
    await wait(text(m.addedReferences));
    const denied = await login("f7-other@example.invalid");
    const scoped = await evaluate("fetch(" + q("/api/backend" + api + "/history") + ",{headers:" + q(denied) + "}).then(r=>r.status)");
    assert.equal(scoped, 404);
    assert.deepEqual(await official(), before);
    assert.ok(responses.some(r => r.status === 409 && r.path.endsWith("/confirm")));
    assert.ok(responses.every(r => !/\/attendance-previews\/|\/attendance\/previews/.test(r.path)));
    if (process.env.FUNCTION7_E2_BROWSER === "1") {
      const settled = await apiRequest(api + "/sessions/2/previews", "POST", auth, { operation: "create", registrationIds: [] });
      assert.equal(settled.status, 201);
      const saved = await apiRequest(root + "/previews/" + settled.data.previewId + "/confirm", "POST",
        { ...auth, "If-Match": settled.etag }, { confirmed: true });
      assert.equal(saved.status, 200);
      const proposal = await apiRequest(api + "/proposal", "GET", auth);
      assert.equal(proposal.data.hasProposal, true);
      assert.equal(proposal.data.canConfirm, false);
      assert.equal((await apiRequest(api + "/versions", "POST", { ...auth, "If-Match": proposal.etag }, { confirmed: true })).status, 405);
      const old = await fetch(`${host}/api/backend/manager/activities/F7-ACT/participation-review/verify`, {
        method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: "{}",
      });
      assert.equal(old.status, 404);
      const nonActivity = await apiRequest("/manager/non-activity-scores/previews", "POST", auth,
        { facultyId: "F7", semesterId: "1", rows: [] });
      assert.equal(nonActivity.status, 404);
      assert.equal((await apiRequest(api + "/export?language=en", "GET", auth)).status, 409);
      assert.deepEqual((await apiRequest(api + "/versions", "GET", auth)).data.items, []);
      assert.deepEqual(await official(), before);
      console.log("PASS normal confirmation gate. Complete proposal, disabled confirmation, deprecated writer and real UC-22 preview absent, no official versions or award changes.");
    }
    console.log("PASS B3 Chrome through the Next proxy, B1 API and PostgreSQL. Both templates downloaded and imported. Vietnamese Create and English Add, Remove, Replace, repair, exclusion, cancellation, stale review, history, reload and progress verified.");
    console.log("PASS PostgreSQL. Exact leading zeros, expected persisted members, six scoped audit deltas and unchanged Participation and TrainingScore rows. Captured "
      + responses.filter(r => r.path.startsWith("/api/backend" + root)).length + " revised proxy responses.");
  } finally {
    ws.close();
    await fetch(targets + "/close/" + target.id).catch(() => {});
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.end());
