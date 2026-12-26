const vietnamTime = { timeZone: 'Asia/Ho_Chi_Minh' };
const activityDate = new Intl.DateTimeFormat('en-GB', { ...vietnamTime, dateStyle: 'full' });
const activityTime = new Intl.DateTimeFormat('en-GB', { ...vietnamTime, timeStyle: 'short' });
const activityStart = new Intl.DateTimeFormat('en-GB', { ...vietnamTime, dateStyle: 'full', timeStyle: 'short' });

function escapeHtml(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function appPageUrl(appUrl: string | undefined, path: string): string | null {
	try {
		const url = new URL(appUrl?.trim() ?? '');
		if (url.protocol === 'https:' && !url.username && !url.password) {
			return new URL(path, url.origin).href;
		}
	} catch {
		// The email also works without an app URL.
	}
	return null;
}

function registrationsUrl(appUrl?: string): string | null {
	return appPageUrl(appUrl, '/student/registrations');
}

function settingsUrl(appUrl?: string): string | null {
	return appPageUrl(appUrl, '/settings#notifications');
}

export function registeredReminderEmailContent(title: string, startsAt: Date, appUrl?: string) {
	const subject = 'myHCMUS reminder: ' + title.replace(/[\r\n]+/g, ' ').slice(0, 160);
	const intro = 'You have a confirmed registration for this upcoming activity.';
	const instructions = 'Open My Registrations in myHCMUS to review the activity and its sessions.';
	const url = registrationsUrl(appUrl);
	const preferencesUrl = settingsUrl(appUrl);
	const text = [
		intro,
		title,
		`Starts: ${activityStart.format(startsAt)} (Vietnam time)`,
		url ? `View My Registrations: ${url}` : instructions,
		preferencesUrl
			? `To change your email preferences, visit Settings: ${preferencesUrl}`
			: 'To change your email preferences, open Settings in myHCMUS.'
	].join('\n\n');

	const action = url
		? `<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
			<td bgcolor="#1f4fa3" style="border-radius:8px;background-color:#1f4fa3;">
				<a href="${escapeHtml(url)}" style="display:inline-block;padding:13px 20px;border:1px solid #1f4fa3;border-radius:8px;background-color:#1f4fa3;color:#ffffff;font-size:15px;line-height:20px;font-weight:bold;text-decoration:none;">View My Registrations</a>
			</td>
		</tr></table>`
		: `<p style="margin:0;font-size:15px;line-height:23px;color:#4d586b;">${instructions}</p>`;

	const preferencesFooter = preferencesUrl
		? `<p style="margin:18px 0 0;color:#64748b;font-size:12px;line-height:18px;">To change your email preferences, visit <a href="${escapeHtml(preferencesUrl)}" style="color:#1f4fa3;">myHCMUS Settings</a>.</p>`
		: `<p style="margin:18px 0 0;color:#64748b;font-size:12px;line-height:18px;">To change your email preferences, open Settings in myHCMUS.</p>`;

	const html = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width,initial-scale=1">
	<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;background-color:#edf2fa;color:#131a2b;font-family:Arial,Helvetica,sans-serif;">
	<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#edf2fa" style="width:100%;background-color:#edf2fa;">
		<tr><td align="center" style="padding:24px 12px;">
			<div style="max-width:580px;margin:0 auto;text-align:left;">
			<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;">
				<tr><td bgcolor="#0f2557" style="padding:22px 26px;border-top:4px solid #f2b31b;border-radius:12px 12px 0 0;background-color:#0f2557;color:#ffffff;">
					<p style="margin:0;font-size:20px;line-height:26px;font-weight:bold;">myHCMUS</p>
					<p style="margin:2px 0 0;color:#c5d9fc;font-size:13px;line-height:20px;">Activity reminder</p>
				</td></tr>
				<tr><td bgcolor="#ffffff" style="padding:26px;border:1px solid #dae3f2;border-top:0;border-radius:0 0 12px 12px;background-color:#ffffff;">
					<h1 style="margin:0 0 12px;color:#0f2557;font-size:26px;line-height:32px;overflow-wrap:anywhere;">${escapeHtml(title)}</h1>
					<p style="margin:0 0 22px;color:#4d586b;font-size:15px;line-height:23px;">${intro}</p>
					<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#eef4ff" style="width:100%;border-radius:8px;background-color:#eef4ff;">
						<tr><td style="padding:15px 17px;border-left:3px solid #3b72d9;border-radius:8px;">
							<p style="margin:0 0 4px;color:#1f4fa3;font-size:13px;line-height:18px;font-weight:bold;">Starts</p>
							<p style="margin:0;color:#0f2557;font-size:17px;line-height:24px;font-weight:bold;">${activityDate.format(startsAt)}</p>
							<p style="margin:2px 0 0;color:#4d586b;font-size:14px;line-height:21px;">${activityTime.format(startsAt)} Vietnam time</p>
						</td></tr>
					</table>
					<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
						<tr><td style="padding-top:22px;">${action}${preferencesFooter}</td></tr>
					</table>
				</td></tr>
			</table>
			</div>
		</td></tr>
	</table>
</body>
</html>`;

	return { subject, text, html };
}

export function registrationConfirmationEmailContent(title: string, appUrl?: string) {
	const subject = 'myHCMUS registration confirmed: ' + title.replace(/[\r\n]+/g, ' ').slice(0, 160);
	const url = registrationsUrl(appUrl);
	const preferencesUrl = settingsUrl(appUrl);
	const text = [
		'Your registration is confirmed.',
		title,
		url ? `View My Registrations: ${url}` : 'Open My Registrations in myHCMUS to review your activity.',
		preferencesUrl
			? `To change your email preferences, visit Settings: ${preferencesUrl}`
			: 'To change your email preferences, open Settings in myHCMUS.'
	].join('\n\n');

	const registrationsLine = url
		? `<p style="margin:0 0 18px;font-size:14px;line-height:22px;color:#131a2b;">View My Registrations: <a href="${escapeHtml(url)}" style="color:#1f4fa3;">${escapeHtml(url)}</a></p>`
		: `<p style="margin:0 0 18px;font-size:14px;line-height:22px;color:#131a2b;">Open My Registrations in myHCMUS to review your activity.</p>`;

	const preferencesLine = preferencesUrl
		? `<p style="margin:0;font-size:12px;line-height:18px;color:#64748b;">To change your email preferences, visit <a href="${escapeHtml(preferencesUrl)}" style="color:#1f4fa3;">myHCMUS Settings</a>.</p>`
		: `<p style="margin:0;font-size:12px;line-height:18px;color:#64748b;">To change your email preferences, open Settings in myHCMUS.</p>`;

	const html = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width,initial-scale=1">
	<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:16px;color:#131a2b;font-family:Arial,Helvetica,sans-serif;">
	<p style="margin:0 0 14px;font-size:14px;line-height:22px;color:#131a2b;">Your registration is confirmed.</p>
	<p style="margin:0 0 14px;font-size:15px;line-height:22px;color:#131a2b;"><strong>${escapeHtml(title)}</strong></p>
	${registrationsLine}
	${preferencesLine}
</body>
</html>`;

	return { subject, text, html };
}
