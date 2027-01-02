// The R2 mirror of the Android pins the jobs cannot download themselves (src/cli/mirror.ts runs this): each
// file is stored under its SHA-256, written once, and the public address must then serve it at its size.
import { basename } from 'node:path';
import { mirrorKey, mirrorUrl } from '../config/pins.ts';
import { realNet, request } from './net.ts';

/** A file to store on the mirror, under its SHA-256. */
export interface Upload {
	path: string;
	sha256: string;
	size: number;
}

/** Fetch's HEAD, for the tests to replace. */
export type Head = (url: string) => Promise<{ status: number; size?: number }>;

export const head: Head = async (url) => {
	const response = await request(realNet, url, { method: 'HEAD' }, { timeoutMs: 60_000 });
	const length = response.headers.get('content-length');
	return { status: response.status, ...(length !== null && /^\d+$/.test(length) ? { size: Number(length) } : {}) };
};

/** Fails unless the mirror serves every file at its size. */
export async function verify(publicUrl: string, files: readonly Upload[], ask: Head = head): Promise<void> {
	const wrong: string[] = [];
	for (const file of files) {
		const url = mirrorUrl(publicUrl, file.sha256);
		const answer = await ask(url);
		if (answer.status !== 200 || answer.size !== file.size)
			wrong.push(`${url} answers ${answer.status} with ${answer.size ?? 'no'} bytes, not ${file.size}`);
	}
	if (wrong.length) throw Error(`The mirror does not serve what was stored:\n${wrong.join('\n')}`);
}

/** The mirror's storage (publish/store.ts `R2Store`): `upload` answers whether it stored the file, or found it there. */
export interface Bucket {
	readonly publicUrl: string;
	upload(key: string, file: string): Promise<boolean>;
}

/** Uploads each file in parts, written once, then checks the public address. */
export async function store(to: Bucket, files: readonly Upload[], log: (line: string) => void, ask: Head = head): Promise<void> {
	for (const file of files) {
		const stored = await to.upload(mirrorKey(file.sha256), file.path);
		log(`${stored ? 'stored' : 'already there'}: ${basename(file.path)} → ${mirrorUrl(to.publicUrl, file.sha256)}`);
	}
	await verify(to.publicUrl, files, ask);
}
