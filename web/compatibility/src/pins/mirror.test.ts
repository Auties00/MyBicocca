import assert from 'node:assert/strict';
import { test } from 'node:test';
import { store, verify, type Head } from './mirror.ts';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

/** A mirror serving `served` (hash → size); every address asked is recorded. */
function mirror(served: Map<string, number>) {
	const asked: string[] = [];
	const head: Head = async (url) => {
		asked.push(url);
		const hash = url.match(/android-apks\/([0-9a-f]{64})\.apk$/)?.[1] ?? '';
		const size = served.get(hash);
		return size === undefined ? { status: 404 } : { status: 200, size };
	};
	return { head, asked };
}

test('verify: every file at its address by hash, at its size', async () => {
	const files = [
		{ path: 'a.apk', sha256: A, size: 3 },
		{ path: 'b.apk', sha256: B, size: 4 }
	];
	const { head, asked } = mirror(new Map([[A, 3], [B, 4]]));
	await verify('https://m/', files, head);
	assert.deepEqual(asked, [`https://m/android-apks/${A}.apk`, `https://m/android-apks/${B}.apk`]);
	await assert.rejects(verify('https://m', files, mirror(new Map([[A, 3], [B, 5]])).head), /android-apks\/b{64}\.apk answers 200 with 5 bytes, not 4/);
});

test('each file is uploaded under its hash, then the public address is checked', async () => {
	const uploaded: Array<[string, string]> = [];
	const bucket = {
		publicUrl: 'https://m',
		upload: async (key: string, file: string) => {
			uploaded.push([key, file]);
			return true;
		}
	};
	const files = [{ path: 'x.apk', sha256: A, size: 3 }];
	await store(bucket, files, () => {}, mirror(new Map([[A, 3]])).head);
	assert.deepEqual(uploaded, [[`android-apks/${A}.apk`, 'x.apk']]);
	await assert.rejects(store(bucket, files, () => {}, mirror(new Map()).head), /answers 404/);
});
