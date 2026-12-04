import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

/** Where the bytes of an attachment live. The record in PostgreSQL holds the key; the files stay outside the database and the web root. */
export interface AttachmentFileStorage {
	/** Stores the bytes under a new random key and returns it. */
	save(bytes: Buffer): Promise<string>,
	/** The bytes, or null when the key is not a key of this storage or the file is gone. */
	read(storageKey: string): Promise<Buffer | null>,
	remove(storageKey: string): Promise<void>
}

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEFAULT_DIRECTORY = resolve(process.cwd(), 'data/activity-attachments');

/**
 * Attachment files on disk, on the pattern of <code>AvatarFileStorage</code>: a random UUID as the file name (the original name is only kept in
 * the database for display), the directory created with mode 0700 and each file with mode 0600, a key is checked before it touches the path.
 * Set <code>ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY</code> and mount a persistent volume there (spec 007 D-050).
 *
 * @example <caption>Usage</caption>
 * const storage = new ActivityAttachmentStorage();
 * const key = await storage.save(Buffer.from('%PDF-1.7 ...'));
 */
export class ActivityAttachmentStorage implements AttachmentFileStorage {
	private readonly directory: string;

	constructor(directory = process.env.ACTIVITY_ATTACHMENT_STORAGE_DIRECTORY || DEFAULT_DIRECTORY) {
		this.directory = resolve(directory);
	}

	async save(bytes: Buffer): Promise<string> {
		await mkdir(this.directory, { recursive: true, mode: 0o700 });
		// a directory that already exists (a mounted volume starts as 755) is tightened too; a platform without modes ignores it
		await chmod(this.directory, 0o700).catch(() => undefined);
		const key = randomUUID();
		await writeFile(join(this.directory, key), bytes, { flag: 'wx', mode: 0o600 });
		return key;
	}

	async read(storageKey: string): Promise<Buffer | null> {
		if (!KEY_PATTERN.test(storageKey)) return null;
		try {
			return await readFile(join(this.directory, storageKey));
		} catch (error) {
			if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT') return null;
			throw error;
		}
	}

	async remove(storageKey: string): Promise<void> {
		if (!KEY_PATTERN.test(storageKey)) return;
		await rm(join(this.directory, storageKey), { force: true });
	}
}
