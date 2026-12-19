export const completedAt = new Date('2026-12-01T03:00:00.000Z');
export const deadline = new Date(completedAt.getTime() + 120 * 3600_000);
export const evidence = {
	completedAt, sessionCount: 3,
	rows: [
		{ registrationId: '1', studentNumber: '101', studentName: 'Student 1', associated: 2, attended: 2, verified: false, mandatoryMet: true },
		{ registrationId: '2', studentNumber: '102', studentName: 'Student 2', associated: 2, attended: 1, verified: false, mandatoryMet: true },
		{ registrationId: '3', studentNumber: '103', studentName: 'Student 3', associated: 0, attended: 0, verified: false, mandatoryMet: true },
		{ registrationId: '4', studentNumber: '104', studentName: 'Student 4', associated: 2, attended: 2, verified: true, mandatoryMet: true },
	],
};
