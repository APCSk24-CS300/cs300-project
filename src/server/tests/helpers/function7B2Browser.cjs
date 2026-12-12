const assert = require("node:assert/strict");
const { Pool } = require("pg");
const host = "http://127.0.0.1:3000";
const root = "/api/backend/manager/attendance-result";
const activity = "/manager/attendance-result/F7-ACT";
const session = activity + "/sessions/1";
const endpoint = root + "/activities/F7-ACT/sessions/1";
const loginEmail = "f7-manager@example.invalid";
const password = "function7-demo";
const connectionString = process.env.FUNCTION7_TEST_DATABASE_URL;
const schema = process.env.FUNCTION7_B2_SCHEMA;
const url = new URL(connectionString ?? "http://invalid");
assert.equal(url.hostname, "127.0.0.1");
assert.match(url.pathname, /^\/function7_test(?:_[a-z0-9_]+)?$/);
assert.match(schema ?? "", /^f7_[a-f0-9]{32}$/);
const db = new Pool({ connectionString, options: "-c search_path=" + schema + ",public" });
const quote = JSON.stringify;
const waitMs = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const targets = "http://127.0.0.1:55382/json";
  const target = await (await fetch(targets + "/new?about:blank", { method: "PUT" })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  const responses = [];
  ws.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.method === "Network.responseReceived" && message.params.response.url.startsWith(host + root)) {
      const res = message.params.response;
      responses.push([new URL(res.url).pathname, res.status]);
    }
    if (message.id && pending.has(message.id)) {
      const [resolve, reject] = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    }
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, [resolve, reject]);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evalInBrowser = async expression => {
    const response = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? "Browser evaluation failed");
    return response.result.value;
  };
  async function wait(expression) {
    for (let attempt = 0; attempt < 160; attempt++) {
      try { if (await evalInBrowser("Boolean(" + expression + ")")) return; }
      catch (error) { if (!/context|navigated|target|document/i.test(error.message)) throw error; }
      await waitMs(250);
    }
    throw new Error("Browser condition unavailable: " + expression + "\n" + String(await evalInBrowser("document.body?.innerText")).slice(0, 1800));
  }
  const element = selector => "document.querySelector(" + quote(selector) + ")";
  const text = value => "document.body?.innerText.includes(" + quote(value) + ")";
  const button = (label, scope = "document") => "Array.from((" + scope + ")?.querySelectorAll('button') ?? []).find(b=>!b.disabled&&(b.getAttribute('aria-label')=== " + quote(label) + "||b.innerText.trim()===" + quote(label) + "))";
  const click = async expression => {
    await wait("Boolean(" + expression + ")");
    try { await evalInBrowser("(" + expression + ").click()"); }
    catch (error) { if (!/context|navigated/i.test(error.message)) throw error; }
  };
  const enter = (selector, value) => evalInBrowser("(()=>{const input=" + element(selector) + ";Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input," + quote(value) + ");input.dispatchEvent(new Event('input',{bubbles:true}));})()");
  const checkByLabel = value => click("Array.from(document.querySelectorAll('label')).find(x=>x.innerText.includes(" + quote(value) + "))?.querySelector('input[type=checkbox]')");
  const request = async (path, options = {}) => {
    const result = await fetch("http://127.0.0.1:8080/api/v1" + path, options);
    return { status: result.status, data: (await result.json()).data, etag: result.headers.get("etag") };
  };
  const directLogin = async email => {
    const result = await request("/auth/login", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }),
    });
    assert.equal(result.status, 200);
    return { Authorization: "Bearer " + result.data.token, "Content-Type": "application/json" };
  };
  const official = async () => (await db.query(`SELECT
    (SELECT jsonb_agg(p ORDER BY p.participation_id) FROM "Participation" p) AS participation,
    (SELECT jsonb_agg(s ORDER BY s.score_id) FROM "TrainingScore" s) AS credits`)).rows[0];
  const checkList = async (saved, ids) => {
    const result = await db.query(`SELECT l.is_saved, ARRAY(SELECT registration_id::text FROM "AttendanceListMember" m
      WHERE m.schedule_id=l.schedule_id ORDER BY registration_id) AS members
      FROM "AttendanceList" l WHERE l.activity_id='F7-ACT' AND l.schedule_id=1`);
    assert.deepEqual(result.rows[0], { is_saved: saved, members: ids });
  };
  async function save(remove = false) {
    await click(button("Review changes"));
    await wait(text("Review attendance changes"));
    if (remove) {
      await checkByLabel("I confirm the removals");
      await enter('main input[maxlength="500"]', "B2 fixture correction after verification");
    }
    await click(button("Confirm and save"));
    await wait(text("Attendance saved"));
  }

  try {
    const before = await official();
    assert.ok(before.participation?.length > 0 && before.credits?.length > 0);
    await send("Page.enable");
    await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Network.setBypassServiceWorker", { bypass: true });
    await send("Network.clearBrowserCookies");
    await send("Storage.clearDataForOrigin", { origin: host, storageTypes: "local_storage,session_storage" });
    await send("Page.navigate", { url: host + "/login" });
    await wait("Boolean(" + element("input[type=email]") + " && " + element("input[type=password]") + ")");
    await waitMs(1400);
    await enter("input[type=email]", loginEmail);
    await enter("input[type=password]", password);
    await wait("document.querySelector('form')?.checkValidity()");
    await evalInBrowser("document.querySelector('form').requestSubmit()");
    await click(element('a[href="/manager/attendance-result"]'));
    await wait("document.querySelector('main[lang=vi]')?.querySelector('h1')");
    await click(element('main a[lang="en"]'));
    await wait(text("Completed activities"));
    await click(element('main a[href^="' + activity + '?"]'));
    await wait(text("Attendance fixture"));
    await wait("document.querySelectorAll('main h3').length===2 && document.querySelector('main progress')?.value===0");
    await click(element('main a[href^="' + session + '?"]'));
    await wait(text("No attendance list has been saved for this session."));
    await click(button("Add Student One"));
    await save();
    await checkList(true, ["1"]);
    await click(button("Add Student Two"));
    await save();
    await checkList(true, ["1", "2"]);
    await click(button("Remove Student Two"));
    await save(true);
    await checkList(true, ["1"]);
    await click(button("Add Student Two"));
    await save();
    await click(element('input[aria-label="Select all attendees on this page"]'));
    await click(button("Remove selected"));
    await save(true);
    await wait(text("Saved empty"));
    await checkList(true, []);
    await click(element('main a[href^="' + activity + '?"]'));
    await wait("document.querySelector('main progress')?.value===1");
    await click(element('main a[href^="' + session + '?"]'));
    await wait("location.pathname===" + quote(session));
    await send("Page.reload");
    await wait(text("Saved empty"));

    const headers = await directLogin(loginEmail);
    const direct = endpoint.replace("/api/backend", "");
    await click(button("Add Student One"));
    await click(button("Review changes"));
    await wait(text("Review attendance changes"));
    const other = await request(direct + "/previews", {
      method: "POST", headers, body: JSON.stringify({ operation: "add", registrationIds: ["2"] }),
    });
    assert.equal(other.status, 201);
    const confirmation = await request("/manager/attendance-result/previews/" + other.data.previewId + "/confirm", {
      method: "POST", headers: { ...headers, "If-Match": other.etag }, body: JSON.stringify({ confirmed: true }),
    });
    assert.equal(confirmation.status, 200);
    await click(button("Confirm and save"));
    await wait(text("Attendance changed since your review."));
    await checkList(true, ["2"]);
    await click(button("Refresh saved list"));
    await wait(text("Saved attendance refreshed."));
    await save();
    await checkList(true, ["1", "2"]);

    await click(button("Delete entire list"));
    await click(button("Delete entire list", "document.querySelector('dialog[open]')"));
    await wait(text("A reason is required."));
    await enter('dialog[open] input', "B2 fixture attendance correction");
    await click(button("Delete entire list", "document.querySelector('dialog[open]')"));
    await wait(text("Attendance list deleted"));
    await checkList(false, []);
    await send("Page.reload");
    await wait(text("No attendance list has been saved for this session."));
    await click(element('main a[href^="' + activity + '?"]'));
    await wait("document.querySelector('main progress')?.value===0");

    const unauthorized = await directLogin("f7-other@example.invalid");
    const scoped = await evalInBrowser(`fetch(${quote(endpoint)}, { headers: ${quote(unauthorized)} }).then(r=>r.status)`);
    assert.ok([403, 404].includes(scoped), "Out-of-scope response was " + scoped);
    assert.deepEqual(await official(), before);
    assert.ok(responses.some(([, status]) => status === 409));
    assert.ok(responses.some(([, status]) => status === 422));
    assert.equal(responses.filter(([path]) => path.endsWith("/confirm")).length, 7);
    console.log("PASS B2 Chrome through Next proxy and B1 API: sign-in, queue, two sessions, manual create/add/remove/bulk removal, empty/delete, progress, reload, stale conflict/review, reason, and out-of-scope rejection.");
    console.log("PASS PostgreSQL: saved memberships, saved-empty and deleted states, preserved official participation and credit; captured " + responses.length + " revised proxy responses.");
  } finally {
    ws.close();
    await fetch(targets + "/close/" + target.id).catch(() => {});
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => db.end());
