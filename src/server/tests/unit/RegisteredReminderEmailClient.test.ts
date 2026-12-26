import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { RegisteredReminderEmailClient } from '../../src/clients/RegisteredReminderEmailClient.ts';
import { registrationConfirmationEmailContent } from '../../src/clients/registeredReminderEmailContent.ts';

const recipient = {
	email: 'student@example.test',
	title: 'Campus volunteering',
	startsAt: new Date('2026-12-25T02:00:00Z'),
	queuedAt: new Date('2026-12-24T00:00:00Z')
};

function setEnvironment(t: TestContext, values: Record<string, string | undefined>) {
	for (const [key, value] of Object.entries(values)) {
		const old = process.env[key];
		if (value === undefined) delete process.env[key];
		else process.env[key] = value;
		t.after(() => {
			if (old === undefined) delete process.env[key];
			else process.env[key] = old;
		});
	}
}

test('the registered reminder sends to the resolved account with Vietnam time and a stable delivery key', async t => {
	setEnvironment(t, {
		RESEND_API_KEY: 'test-key', ACTIVITY_REMINDER_EMAIL_FROM: 'Demo <reminder@example.test>',
		ACTIVITY_REMINDER_APP_URL: 'https://myhcmus.example.test',
		ACTIVITY_REMINDER_EMAIL_TEST_RECIPIENT: undefined
	});
	const keys: string[] = [];
	const client = new RegisteredReminderEmailClient(async (url, request) => {
		assert.equal(url, 'https://api.resend.com/emails');
		assert.equal(request?.method, 'POST');
		const headers = new Headers(request?.headers);
		assert.equal(headers.get('authorization'), 'Bearer test-key');
		keys.push(headers.get('idempotency-key')!);
		const body = JSON.parse(request?.body as string);
		assert.equal(body.from, 'Do not reply to this email <reminder@example.test>');
		assert.deepEqual(body.to, [recipient.email]);
		assert.equal(body.subject, 'myHCMUS reminder: Campus volunteering');
		assert.match(body.text, /09:00 \(Vietnam time\)/);
		assert.match(body.text, /confirmed registration/);
		assert.match(body.text, /https:\/\/myhcmus\.example\.test\/student\/registrations/);
		assert.match(body.text, /https:\/\/myhcmus\.example\.test\/settings#notifications/);
		assert.match(body.html, /<h1[^>]*>Campus volunteering<\/h1>/);
		assert.match(body.html, /09:00 Vietnam time/);
		assert.match(body.html, /href="https:\/\/myhcmus\.example\.test\/student\/registrations"/);
		assert.match(body.html, /href="https:\/\/myhcmus\.example\.test\/settings#notifications"/);
		return Response.json({ id: 'test-message' });
	});
	assert.deepEqual(await client.send('42', recipient), { sent: true });
	assert.deepEqual(await client.send('42', recipient), { sent: true });
	assert.equal(keys.length, 2);
	assert.match(keys[0]!, /registered-reminder\//);
	assert.equal(keys[0], keys[1]);
});

test('the HTML escapes the activity title and omits the button for an unsuitable app URL', async t => {
	setEnvironment(t, {
		RESEND_API_KEY: 'test-key', ACTIVITY_REMINDER_EMAIL_FROM: 'reminder@example.test',
		ACTIVITY_REMINDER_APP_URL: 'javascript:alert(1)', ACTIVITY_REMINDER_EMAIL_TEST_RECIPIENT: undefined
	});
	const title = 'First aid & <img src=x onerror="alert(1)">';
	const client = new RegisteredReminderEmailClient(async (_url, request) => {
		const body = JSON.parse(request?.body as string);
		assert.match(body.html, /First aid &amp; &lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
		assert.doesNotMatch(body.html, /<img\b|href=/);
		assert.ok(body.text.includes(title));
		assert.match(body.text, /Open My Registrations in myHCMUS/);
		return Response.json({ id: 'test-message' });
	});
	assert.deepEqual(await client.send('42', { ...recipient, title }), { sent: true });
});

test('the demo recipient restriction stops out-of-scope messages before provider contact', async t => {
	setEnvironment(t, {
		RESEND_API_KEY: 'test-key', ACTIVITY_REMINDER_EMAIL_FROM: 'reminder@example.test',
		ACTIVITY_REMINDER_EMAIL_TEST_RECIPIENT: 'someone-else@example.test'
	});
	const client = new RegisteredReminderEmailClient(async () => assert.fail('provider was contacted'));
	assert.deepEqual(await client.send('42', recipient), {
		sent: false, error: 'Recipient outside the reminder email test scope', retryable: false
	});
});

test('provider failure is reported without exposing its response body', async t => {
	setEnvironment(t, {
		RESEND_API_KEY: 'test-key', ACTIVITY_REMINDER_EMAIL_FROM: 'reminder@example.test',
		ACTIVITY_REMINDER_EMAIL_TEST_RECIPIENT: undefined
	});
	const client = new RegisteredReminderEmailClient(async () => new Response('Upstream details', { status: 429 }));
	assert.deepEqual(await client.send('42', recipient), {
		sent: false, error: 'Activity email provider returned HTTP 429'
	});
});

test('the confirmation content bolds the activity title and links to registrations and settings', () => {
	const content = registrationConfirmationEmailContent('Campus volunteering', 'https://myhcmus.example.test');
	assert.equal(content.subject, 'myHCMUS registration confirmed: Campus volunteering');
	assert.match(content.text, /Your registration is confirmed/);
	assert.match(content.text, /https:\/\/myhcmus\.example\.test\/student\/registrations/);
	assert.match(content.text, /https:\/\/myhcmus\.example\.test\/settings#notifications/);
	assert.match(content.html, /<strong>Campus volunteering<\/strong>/);
	assert.match(content.html, /href="https:\/\/myhcmus\.example\.test\/student\/registrations"/);
	assert.match(content.html, /href="https:\/\/myhcmus\.example\.test\/settings#notifications"/);
});

test('the confirmation uses a separate delivery key and links to the registration list', async t => {
	setEnvironment(t, {
		RESEND_API_KEY: 'test-key', ACTIVITY_REMINDER_EMAIL_FROM: 'reminder@example.test',
		ACTIVITY_REMINDER_APP_URL: 'https://myhcmus.example.test',
		ACTIVITY_REMINDER_EMAIL_TEST_RECIPIENT: undefined
	});
	const client = new RegisteredReminderEmailClient(async (_url, request) => {
		const headers = new Headers(request?.headers);
		assert.equal(headers.get('idempotency-key'), 'registration-confirmation/2026-12-24T00:00:00.000Z/42');
		const body = JSON.parse(request?.body as string);
		assert.deepEqual(body.to, [recipient.email]);
		assert.equal(body.subject, 'myHCMUS registration confirmed: Campus volunteering');
		assert.match(body.text, /Your registration is confirmed/);
		assert.match(body.text, /https:\/\/myhcmus\.example\.test\/student\/registrations/);
		assert.match(body.text, /https:\/\/myhcmus\.example\.test\/settings#notifications/);
		assert.match(body.html, /<strong>Campus volunteering<\/strong>/);
		assert.match(body.html, /href="https:\/\/myhcmus\.example\.test\/settings#notifications"/);
		return Response.json({ id: 'test-confirmation' });
	});
	assert.deepEqual(await client.sendConfirmation('42', recipient), { sent: true });
});
