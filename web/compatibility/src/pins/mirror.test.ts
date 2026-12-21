import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PLAY_RELEASES, playFile, type PlayRelease } from '../devices/android/pins.ts';
import {
	BEGIN,
	END,
	MIRROR_WORKFLOW,
	decide,
	directRoute,
	githubRoute,
	nextReleases,
	renderReleases,
	verify,
	wanted,
	withReleases,
	withSamsungCurrent,
	type Head
} from './mirror.ts';
import type { Published } from './play/release.ts';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

const release = (app: PlayRelease['app'], versionCode: number, versionName: string, files = [{ name: 'base', sha256: A, size: 3 }]): PlayRelease => ({
	app,
	versionCode,
	versionName,
	minSdk: 29,
	files: files.map((f) => ({ ...f, file: playFile(app, versionName, f.name) }))
});
const published = (code: number, name: string, dependencies: string[] = []): Published => ({
	version: { code, name },
	dependencies: dependencies.map((d) => ({ package: d, versionCode: 1 }))
});

test('decide: a newer versionCode is an update; the pinned one or an older answer keeps the pin', () => {
	const chrome = release('chrome', 815410708, '159.0.8154.107');
	assert.deepEqual(decide('chrome', published(815411208, '159.0.8154.112'), [chrome]), { kind: 'newer', replaces: chrome });
	assert.deepEqual(decide('chrome', published(815410708, '159.0.8154.107'), [chrome]), { kind: 'current', release: chrome });
	// Another account may see an older rollout: the pin stays.
	assert.deepEqual(decide('chrome', published(815410600, '159.0.8154.106'), [chrome]), { kind: 'current', release: chrome });
	assert.deepEqual(decide('edge', published(1, '1.0'), [chrome]), { kind: 'newer' });
});

test('decide: the WebView is compared within its major; a new major is added', () => {
	const w159 = release('webview', 815410708, '159.0.8154.107');
	assert.deepEqual(decide('webview', published(816000000, '160.0.1.1'), [w159]), { kind: 'newer' });
	assert.deepEqual(decide('webview', published(815411208, '159.0.8154.112'), [w159]), { kind: 'newer', replaces: w159 });
});

test('decide: a nameless version or a Trichrome dependency is refused', () => {
	assert.throws(() => decide('chrome', published(1, ''), []), /names no version/);
	assert.doesNotThrow(() => decide('chrome', published(1, '1', ['com.google.android.gms']), []));
	assert.throws(() => decide('chrome', published(1, '1', ['com.google.android.trichromelibrary']), []), /pin that library as its `needs`/);
});

test("wanted: an app pinned at a build variant is asked for the same release's build of that variant", () => {
	assert.equal(wanted('edge', published(440205623, '159.0.4402.56')).version.code, 440205605);
	assert.equal(wanted('chrome', published(815410708, '159.0.8154.107')).version.code, 815410708);
});

test('nextReleases: one release per app, the WebView by major from the lowest the matrix asks, in order', () => {
	const chrome = release('chrome', 1, '159.0.1.1');
	const w158 = release('webview', 1, '158.0.1.1');
	const w159 = release('webview', 2, '159.0.1.1');
	const edge = release('edge', 1, '159.0.2.1');
	const next = nextReleases([edge, chrome, w158], [release('chrome', 2, '159.0.1.2'), w159], { webview: ['158'] });
	assert.deepEqual(
		next.map((r) => `${r.app} ${r.versionName}`),
		['chrome 159.0.1.2', 'webview 158.0.1.1', 'webview 159.0.1.1', 'edge 159.0.2.1']
	);
	// Once the matrix asks for 159, 158 goes.
	assert.deepEqual(
		nextReleases([w158, w159], [release('webview', 3, '160.0.1.1')], { webview: ['159'] }).map((r) => r.versionName),
		['159.0.1.1', '160.0.1.1']
	);
});

test('the pins file: its Play block is the one the updater writes, and a rewrite changes only the block', () => {
	const file = fileURLToPath(new URL('../devices/android/pins.ts', import.meta.url));
	const source = readFileSync(file, 'utf8');
	const block = source.slice(source.indexOf(BEGIN), source.indexOf(END) + END.length);
	assert.equal(block, `${BEGIN}\n${renderReleases(PLAY_RELEASES)}\n${END}`, 'pins.ts holds the block as the updater writes it');
	const releases = [release('chrome', 815410708, '159.0.8154.107', [
		{ name: 'base', sha256: A, size: 3 },
		{ name: 'config.en', sha256: B, size: 4 }
	])];
	const rewritten = withReleases(source, releases);
	assert.equal(rewritten.slice(0, source.indexOf(BEGIN)), source.slice(0, source.indexOf(BEGIN)));
	assert.equal(rewritten.slice(rewritten.indexOf(END)), source.slice(source.indexOf(END)));
	assert.match(rewritten, /\t\tfiles: \[\n\t\t\t\{\n\t\t\t\tname: 'base',\n\t\t\t\tsha256: 'a{64}',\n\t\t\t\tsize: 3,\n\t\t\t\tfile: 'chrome-159\.0\.8154\.107-base\.apk'\n\t\t\t\},/);
	assert.equal(withReleases(rewritten, PLAY_RELEASES), source);
	assert.throws(() => withReleases('no block', []), /one Play block/);
	assert.throws(() => withReleases(`${BEGIN}\n${BEGIN}\n${END}`, []), /one Play block/);
});

test('SAMSUNG_CURRENT is rewritten in place', () => {
	const config = "/** The current Samsung Internet major. */\nexport const SAMSUNG_CURRENT = '31';\n";
	assert.equal(withSamsungCurrent(config, '32'), "/** The current Samsung Internet major. */\nexport const SAMSUNG_CURRENT = '32';\n");
	assert.throws(() => withSamsungCurrent('', '32'), /no SAMSUNG_CURRENT/);
});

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

test('the direct route uploads each file under its hash, then checks the public address', async () => {
	const uploaded: Array<[string, string]> = [];
	const store = {
		publicUrl: 'https://m',
		upload: async (key: string, file: string) => {
			uploaded.push([key, file]);
			return true;
		}
	};
	const route = directRoute(store, mirror(new Map([[A, 3]])).head);
	await route.store([{ path: 'x.apk', sha256: A, size: 3 }], () => {});
	assert.deepEqual(uploaded, [[`android-apks/${A}.apk`, 'x.apk']]);
});

/** gh as GitHub would answer it: `fail` names the commands that fail. */
function fakeGh(fail: (args: string[]) => boolean = () => false, conclusion = 'success') {
	const calls: string[][] = [];
	const run = async (args: string[]) => {
		calls.push(args);
		if (fail(args)) throw Error(`gh ${args[0]} failed`);
		if (args[0] === 'repo' && args.includes('nameWithOwner')) return 'owner/repo\n';
		if (args[0] === 'repo') return 'main\n';
		if (args[0] === 'variable') return args[2] === 'ANDROID_PREVIEW_PUBLIC_URL' ? 'https://m\n' : '';
		if (args[0] === 'run' && args[1] === 'list') return JSON.stringify([{ databaseId: 7, displayTitle: 'APK mirror apk-mirror-test' }]);
		if (args[0] === 'run' && args[1] === 'view') return JSON.stringify({ status: 'completed', conclusion });
		return '';
	};
	return { run, calls };
}

test('the GitHub route: a draft release, the workflow on the default branch, the check, the draft deleted', async () => {
	const { run, calls } = fakeGh((args) => args[0] === 'variable' && args[2] === 'R2_PUBLIC_URL');
	const route = await githubRoute({ tag: 'apk-mirror-test', pollMs: 1, ask: mirror(new Map([[A, 3]])).head }, run);
	assert.equal(route.publicUrl, 'https://m');
	await route.store([{ path: '/tmp/edge-base.apk', sha256: A, size: 3 }], () => {});
	const verbs = calls.map((c) => c.slice(0, 2).join(' '));
	assert.deepEqual(verbs, [
		'repo view',
		'repo view',
		`api repos/owner/repo/actions/workflows/${MIRROR_WORKFLOW}`,
		'variable get',
		'variable get',
		'release create',
		'workflow run',
		'run list',
		'run view',
		'release delete'
	]);
	const create = calls.find((c) => c[0] === 'release' && c[1] === 'create')!;
	assert.ok(create.includes('--draft') && create.includes('/tmp/edge-base.apk') && create.includes('apk-mirror-test'));
	assert.deepEqual(calls.find((c) => c[0] === 'workflow'), ['workflow', 'run', MIRROR_WORKFLOW, '--repo', 'owner/repo', '--ref', 'main', '-f', 'tag=apk-mirror-test']);
});

test('the GitHub route fails before uploading when the default branch has no workflow, and deletes the draft when the run fails', async () => {
	const missing = fakeGh((args) => args[0] === 'api');
	await assert.rejects(githubRoute({ ref: 'feat/x' }, missing.run), /its default branch holds the file\): set R2_ACCOUNT_ID/);
	assert.ok(!missing.calls.some((c) => c[0] === 'release'));

	const failing = fakeGh(() => false, 'failure');
	const route = await githubRoute({ tag: 'apk-mirror-test', pollMs: 1, ref: 'feat/x', ask: mirror(new Map()).head }, failing.run);
	await assert.rejects(route.store([{ path: 'a.apk', sha256: A, size: 3 }], () => {}), /actions\/runs\/7 ended: failure/);
	assert.deepEqual(failing.calls.at(-1)?.slice(0, 3), ['release', 'delete', 'apk-mirror-test']);
	assert.ok(failing.calls.some((c) => c[0] === 'workflow' && c.includes('feat/x')));
});
