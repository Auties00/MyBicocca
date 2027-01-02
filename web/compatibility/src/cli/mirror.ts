// The R2 mirror of the Android pins GitHub's runners cannot download: APKMirror answers them with a
// Cloudflare challenge, so the Android jobs ask the mirror first (devices/android/download.ts,
// MYBICOCCA_APK_MIRROR). Run from web/compatibility:
//
//   node src/cli/mirror.ts
//     By a person, on a machine APKMirror lets through: every pinned APKMirror file the mirror lacks,
//     downloaded, its SHA-256 checked, and stored in R2 (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
//     R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_PUBLIC_URL).
//
//   node src/cli/mirror.ts store <dir>
//     The APK mirror workflow's step: every .apk in <dir> stored in R2 under its own SHA-256, written
//     once, and checked on the public address.
import { existsSync, statSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Env } from '../config/env.ts';
import { sha256Of } from '../download.ts';
import { mirrorUrl } from '../config/pins.ts';
import { fetchPinned } from '../devices/android/download.ts';
import { allPins } from '../devices/android/pins.ts';
import { messageOf } from '../errors.ts';
import { head, store, type Upload } from '../pins/mirror.ts';
import { R2Store, r2Env } from '../publish/store.ts';

const log = (line: string) => console.log(line);

/** The R2 store the environment has the keys of. */
function r2(): R2Store {
	const env = r2Env(process.env);
	if (!env.ok) throw Error(`R2 is not configured: ${env.missing.join(', ')}`);
	return R2Store.fromEnv(env.env);
}

const uploadOf = async (path: string): Promise<Upload> => ({ path, sha256: await sha256Of(path), size: statSync(path).size });

/** Every pinned APKMirror file the mirror lacks, stored in R2. */
async function mirrorMissing() {
	const bucket = r2();
	const { MYBICOCCA_CACHE: cache } = Env.pick({ MYBICOCCA_CACHE: true }).parse(process.env);
	const pins = allPins().filter((p) => p.source.kind === 'apkmirror');
	let failed = 0;
	for (const pin of pins) {
		try {
			// A pin's size is unknown until it is downloaded: any whole answer will do here.
			if ((await head(mirrorUrl(bucket.publicUrl, pin.sha256))).status === 200) log(`already there: ${pin.what}`);
			else await store(bucket, [await uploadOf(await fetchPinned(pin, cache, () => {}))], log);
		} catch (error) {
			failed++;
			console.error(`FAILED ${pin.what}: ${messageOf(error)}`);
		}
	}
	console.log(`${pins.length - failed} of ${pins.length} APKMirror pins mirrored`);
	if (failed) process.exitCode = 1;
}

/** The workflow's step: every APK of a folder, stored under its own hash. */
async function storeFolder(dir: string | undefined) {
	if (!dir || !existsSync(dir)) throw Error('Usage: node src/cli/mirror.ts store <dir>');
	const bucket = r2();
	const names = (await readdir(dir)).filter((f) => f.endsWith('.apk'));
	if (!names.length) throw Error(`${dir} holds no .apk`);
	const uploads = await Promise.all(names.map((name) => uploadOf(join(dir, name))));
	await store(bucket, uploads, log);
	log(`${uploads.length} files stored and served`);
}

if (import.meta.main) {
	const { positionals } = parseArgs({ allowPositionals: true });
	const [command, dir] = positionals;
	try {
		if (command === 'store') await storeFolder(dir);
		else if (command === undefined) await mirrorMissing();
		else {
			console.error('Usage: node src/cli/mirror.ts [store <dir>]');
			process.exitCode = 2;
		}
	} catch (error) {
		console.error(messageOf(error));
		process.exitCode = 1;
	}
}
