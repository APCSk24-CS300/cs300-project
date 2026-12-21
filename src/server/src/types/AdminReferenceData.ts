export type ReferenceResource = 'programs' | 'academic-years' | 'term-calendars' | 'terms' | 'campuses' | 'buildings' | 'rooms' | 'organizations';

export interface ReferenceStore {
	list(resource: ReferenceResource, parentId?: string): Promise<unknown[]>;
	create(resource: ReferenceResource, body: Record<string, unknown>, actorUserId: string): Promise<unknown>;
	update(resource: ReferenceResource, id: string, body: Record<string, unknown>, expectedVersion: number, actorUserId: string): Promise<{ value: unknown, currentVersion: number }>;
	remove(resource: ReferenceResource, id: string, expectedVersion: number, actorUserId: string): Promise<{ value: unknown, currentVersion: number }>;
}
