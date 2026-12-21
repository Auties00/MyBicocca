// Mirrors APKMirror's pinned APKs into the R2 bucket, from a machine APKMirror lets through: it
// answers GitHub's runners with a Cloudflare challenge, so the Android jobs ask the mirror first
// (devices/android/download.ts, MYBICOCCA_APK_MIRROR). Run from web/compatibility, by a person, when
// an APKMirror pin is added or changed:
//
//   R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=… R2_PUBLIC_URL=… \
//     node src/cli/mirror.ts
//
// Each pin is downloaded (or found in MYBICOCCA_CACHE) and its SHA-256 checked before it is stored,
// under its hash, written once; the public address must then serve it whole.
import { statSync } from 'node:fs';
import { Env } from '../config/env.ts';
import { fetchPinned, mirrorKey } from '../devices/android/download.ts';
import { allPins } from '../devices/android/pins.ts';
import { messageOf } from '../errors.ts';
import { R2Store, r2Env } from '../publish/store.ts';

async function mirror() {
	const r2 = r2Env(process.env);
	if (!r2.ok) throw Error(`R2 is not configured: ${r2.missing.join(', ')}`);
	const store = R2Store.fromEnv(r2.env);
	const { MYBICOCCA_CACHE: cache } = Env.pick({ MYBICOCCA_CACHE: true }).parse(process.env);
	const pins = [...new Map(allPins().filter((p) => p.source.kind === 'apkmirror').map((p) => [p.sha256, p])).values()];
	let failed = 0;
	for (const pin of pins) {
		const key = mirrorKey(pin.sha256);
		try {
			// From APKMirror itself (no mirror), hash checked.
			const file = await fetchPinned(pin, cache, () => {}, undefined);
			const stored = await store.upload(key, file);
			// What the jobs will ask: the public address serves it whole (the jobs check its hash on every download).
			const head = await fetch(store.url(key), { method: 'HEAD' });
			const size = statSync(file).size;
			if (!head.ok || Number(head.headers.get('content-length')) !== size)
				throw Error(`${store.url(key)} answers ${head.status} with ${head.headers.get('content-length')} bytes, not ${size}`);
			console.log(`${stored ? 'stored' : 'already there'}: ${pin.file} → ${store.url(key)}`);
		} catch (error) {
			failed++;
			console.error(`FAILED ${pin.file}: ${messageOf(error)}`);
		}
	}
	console.log(`${pins.length - failed} of ${pins.length} APKMirror pins mirrored`);
	if (failed) process.exitCode = 1;
}

if (import.meta.main) await mirror();
