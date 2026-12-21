import type { ReferenceResource, ReferenceStore } from '../types/AdminReferenceData.ts';

export class AdminReferenceService {
	constructor(private readonly store: ReferenceStore) {}
	list(resource: ReferenceResource, parentId?: string) { return this.store.list(resource, parentId); }
	create(resource: ReferenceResource, body: Record<string, unknown>, actor: string) { return this.store.create(resource, body, actor); }
	update(resource: ReferenceResource, id: string, body: Record<string, unknown>, version: number, actor: string) { return this.store.update(resource, id, body, version, actor); }
	remove(resource: ReferenceResource, id: string, version: number, actor: string) { return this.store.remove(resource, id, version, actor); }
}
