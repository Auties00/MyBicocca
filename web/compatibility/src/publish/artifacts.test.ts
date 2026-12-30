import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { downloadReports, reportArtifacts } from './artifacts.ts';
import { gitHub } from './github.ts';

const fixtures = fileURLToPath(new URL('./fixtures/run', import.meta.url));

/** GitHub with these artifacts, whose "archive" is their name; `broken` ones answer 500. */
const github = (artifacts: { id: number; name: string; created_at?: string; expired?: boolean; size_in_bytes?: number }[], broken: number[] = []) => {
	const fetcher = (async (input: string | URL | Request) => {
		const url = new URL(String(input));
		const id = /artifacts\/(\d+)\/zip$/.exec(url.pathname)?.[1];
		if (id) return broken.includes(Number(id)) ? new Response('', { status: 500 }) : new Response(artifacts.find((a) => a.id === Number(id))!.name);
		const page = Number(url.searchParams.get('page'));
		return Response.json({ artifacts: artifacts.slice((page - 1) * 50, page * 50) });
	}) as typeof fetch;
	return gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, fetcher, [])!;
};
/** Stands in for unzip: the archive names the fixture it holds. */
const unpack = async (archive: string, into: string) => {
	const name = readFileSync(archive, 'utf8');
	assert.equal(basename(into), name);
	cpSync(join(fixtures, name), into, { recursive: true });
};
const files = (root: string) => readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);

describe('the run’s results, read target by target', () => {
	let root: string;
	beforeEach(() => (root = mkdtempSync(join(tmpdir(), 'artifacts-'))));
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	test('lists every page’s reports, of a job run again the newest', async () => {
		const many = Array.from({ length: 70 }, (_, i) => ({ id: i + 1, name: `report-t${i}`, created_at: '2026-12-26T10:00:00Z' }));
		const found = await reportArtifacts(
			github([...many, { id: 500, name: 'report-t3', created_at: '2026-12-26T12:00:00Z' }, { id: 501, name: 'web-builds' }, { id: 502, name: 'report-old', expired: true }]),
			'9'
		);
		assert.equal(found.length, 70);
		assert.equal(found.find((a) => a.name === 'report-t3')!.id, 500);
	});

	test('hands each over whole, then keeps only its reports; one that breaks is named', async () => {
		const names = ['report-ubuntu-24.04-chrome', 'report-android-35-chrome-phone', 'report-gone'];
		const seen: Record<string, boolean> = {};
		const { total, failed } = await downloadReports(
			github(names.map((name, i) => ({ id: i + 1, name })), [3]),
			'9',
			root,
			async (name) => {
				seen[name] = files(join(root, name)).some((f) => f.endsWith('.mp4'));
			},
			{ unpack, pauses: [0] }
		);
		assert.equal(total, 3);
		assert.equal(failed.length, 1);
		assert.match(failed[0], /^report-gone \(GitHub answered 500/);
		assert.deepEqual(seen, { 'report-ubuntu-24.04-chrome': true, 'report-android-35-chrome-phone': true });
		const kept = files(root);
		assert.ok(kept.every((f) => f === 'ctrf.json'), kept.join(', '));
		assert.ok(!existsSync(join(root, 'report-ubuntu-24.04-chrome/run/evidence/003-dialog.png')));
	});

	test('a download that breaks off, or an archive cut short, is tried again; one that never comes is named once', async () => {
		const names = ['report-ubuntu-24.04-chrome', 'report-android-35-chrome-phone', 'report-ios-18.5-iphone-16'];
		const asked = new Map<string, number>();
		const flaky = (async (input: string | URL | Request) => {
			const id = /artifacts\/(\d+)\/zip$/.exec(new URL(String(input)).pathname)?.[1];
			if (!id) return Response.json({ artifacts: names.map((name, i) => ({ id: i, name })) });
			const name = names[Number(id)];
			const time = (asked.get(name) ?? 0) + 1;
			asked.set(name, time);
			// The first breaks off once, the second's archive is cut short once, the third never comes.
			if (name === names[2] || (name === names[0] && time === 1)) return new Response('', { status: 500 });
			return new Response(name === names[1] && time === 1 ? 'cut short' : name);
		}) as typeof fetch;
		const taken: string[] = [];
		const { total, failed } = await downloadReports(gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, flaky, [])!, '9', root, async (name) => void taken.push(name), {
			pauses: [0, 0],
			unpack: async (archive, into) => {
				if (readFileSync(archive, 'utf8') === 'cut short') throw Error('End-of-central-directory signature not found');
				await unpack(archive, into);
			}
		});
		assert.equal(total, 3);
		assert.deepEqual(taken.sort(), [names[1], names[0]], 'each handed over once');
		assert.deepEqual(names.map((n) => asked.get(n)), [2, 2, 3], 'one try, then one for each pause');
		assert.equal(failed.length, 1);
		assert.match(failed[0], /^report-ios-18\.5-iphone-16 \(GitHub answered 500/);
	});

	test('leaves out an artifact made before its job ran again: the job made none this time', async () => {
		const names = ['report-ubuntu-24.04-chrome', 'report-android-35-chrome-phone'];
		const taken: string[] = [];
		const started: Record<string, string> = { 'report-ubuntu-24.04-chrome': '2026-12-26T11:00:00Z', 'report-android-35-chrome-phone': '2026-12-26T09:00:00Z' };
		const { total, older } = await downloadReports(
			github(names.map((name, i) => ({ id: i + 1, name, created_at: '2026-12-26T10:00:00Z' }))),
			'9',
			root,
			async (name) => {
				taken.push(name);
			},
			{ unpack, pauses: [0], startedAt: (name) => started[name] }
		);
		assert.deepEqual(older, ['report-ubuntu-24.04-chrome'], 'made at 10:00 by the first attempt; the job ran again at 11:00');
		assert.deepEqual(taken, ['report-android-35-chrome-phone']);
		assert.equal(total, 1);
	});

	test('leaves out the artifact of a job that never got a machine this time, whatever its times', async () => {
		const names = ['report-macos-15-safari', 'report-ubuntu-24.04-chrome'];
		const taken: string[] = [];
		// As GitHub lists such a job (run 52553481303, macOS / macos-15-safari): runner_name '', runner_id 0,
		// started_at its creation, no steps. publish (run.ts) gives it as null.
		const started: Record<string, string | null> = { 'report-macos-15-safari': null, 'report-ubuntu-24.04-chrome': '2026-12-26T09:00:00Z' };
		const { older } = await downloadReports(
			github(names.map((name, i) => ({ id: i + 1, name, created_at: '2026-12-26T10:00:00Z' }))),
			'9',
			root,
			async (name) => {
				taken.push(name);
			},
			{ unpack, pauses: [0], startedAt: (name) => started[name] }
		);
		assert.deepEqual(older, ['report-macos-15-safari']);
		assert.deepEqual(taken, ['report-ubuntu-24.04-chrome']);
	});

	test('reads the largest first, and only those asked for', async () => {
		const order: string[] = [];
		const all = [
			{ id: 1, name: 'report-ubuntu-24.04-chrome', size_in_bytes: 5 },
			{ id: 2, name: 'report-android-35-chrome-phone', size_in_bytes: 900 },
			{ id: 3, name: 'report-macos-26-safari', size_in_bytes: 70 }
		];
		const read = (only?: (name: string) => boolean) =>
			downloadReports(github(all), '9', root, async (name) => void order.push(name), { unpack: async () => {}, pauses: [], concurrency: 1, ...(only ? { only } : {}) });
		await read();
		assert.deepEqual(order.splice(0), ['report-android-35-chrome-phone', 'report-macos-26-safari', 'report-ubuntu-24.04-chrome']);
		assert.equal((await read((name) => name.includes('safari'))).total, 1);
		assert.deepEqual(order, ['report-macos-26-safari']);
	});
});
