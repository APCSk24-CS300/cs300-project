const vietnamDateTime = new Intl.DateTimeFormat('en-GB', {
	timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
	hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function verificationTime(instant: Date) {
	const parts = vietnamDateTime.formatToParts(instant);
	const value = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
	return `${value('day')}/${value('month')}/${value('year')} ${value('hour')}:${value('minute')} (UTC+7)`;
}
const initialVerificationHours = 120;
export const verificationDeadlineInterval = `interval '${initialVerificationHours} hours'`;
export const verificationDeadline = (completedAt: Date | null) =>
	completedAt ? new Date(completedAt.getTime() + initialVerificationHours * 3_600_000) : null;
