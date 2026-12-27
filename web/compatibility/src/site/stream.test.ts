import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { serve, serveWith } from './server.ts';
import { Recording } from './stream.ts';
import { bundles, makeBuilds } from './sampleBuilds.ts';

const folder = mkdtempSync(join(tmpdir(), 'stream-test-'));
// A short recording, made here: the real one is the demo's ten minutes.
const recording = new Recording(join(folder, 'recording'), 13);
after(() => rmSync(folder, { recursive: true, force: true }));

describe('the recorded stream', () => {
	it('answers every playlist with the one made here, and its segments', async () => {
		const playlist = await recording.answer('/__ci/stream/x36xhzz.m3u8');
		assert.equal(playlist?.headers.get('content-type'), 'application/vnd.apple.mpegurl');
		const text = await playlist!.text();
		assert.match(text, /#EXTM3U/);
		assert.match(text, /000\.ts/);
		const quality = await recording.answer('/__ci/stream/url_0/193039199_mp4_h264_aac_hd_7.m3u8');
		assert.equal(await quality?.text(), text);
		const segment = await recording.answer('/__ci/stream/url_462/000.ts');
		assert.equal(segment?.headers.get('content-type'), 'video/mp2t');
		assert.ok((await segment!.arrayBuffer()).byteLength > 1000);
		assert.equal((await recording.answer('/__ci/stream/999.ts'))?.status, 404);
		assert.equal(await recording.answer('/__ci/stream/../secret.ts'), undefined);
		assert.equal(await recording.answer('/elsewhere.m3u8'), undefined);
	});

	it('is made once: a second recording finds the first', async () => {
		const again = new Recording(recording.folder, 13);
		const files = () => readdirSync(recording.folder).map((name) => `${name} ${statSync(join(recording.folder, name)).mtimeMs}`);
		const before = files();
		await again.ready();
		assert.deepEqual(files(), before, 'nothing written again');
	});

	it('makes again a folder left without its playlist', async () => {
		const broken = join(folder, 'broken');
		mkdirSync(broken, { recursive: true });
		writeFileSync(join(broken, '000.ts'), 'half');
		const again = new Recording(broken, 7);
		const playlist = await again.answer('/__ci/stream/x.m3u8');
		assert.match(await playlist!.text(), /#EXTM3U/);
	});

	it('stops ffmpeg when asked, and can start again', async () => {
		const stopped = new Recording(join(folder, 'stopped'), 600);
		const making = stopped.ready();
		setTimeout(() => stopped.stop(), 100);
		await assert.rejects(making);
		const again = new Recording(join(folder, 'stopped'), 7);
		await again.ready();
	});

	it('is being made as soon as a run has its site, before anyone asks for it', async () => {
		const builds = makeBuilds();
		const temp = join(folder, 'temp');
		mkdirSync(temp);
		const own = { TMPDIR: temp, TEMP: temp, TMP: temp, MYBICOCCA_PROD_BUILD: builds.prod, MYBICOCCA_DEMO_BUILD: builds.demo };
		const before = Object.keys(own).map((name) => [name, process.env[name]] as const);
		Object.assign(process.env, own);
		try {
			const site = await serve();
			try {
				const begun = () => readdirSync(temp).some((name) => name.startsWith('mybicocca-stream-') && existsSync(join(temp, name, '000.ts')));
				for (let i = 0; i < 900 && !begun(); i++) await delay(100);
				assert.ok(begun(), readdirSync(temp).join(', '));
			} finally {
				await site.close();
			}
		} finally {
			for (const [name, value] of before)
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			builds.remove();
		}
	});

	it('is served by the site, through the scenario’s network', async () => {
		const builds = makeBuilds();
		const site = await serveWith({}, { builds, bundle: await bundles(), recording });
		try {
			const answer = await fetch(site.url('demo', '__ci/stream/x36xhzz.m3u8'));
			assert.equal(answer.status, 200);
			assert.match(await answer.text(), /#EXTM3U/);
			site.network = 'offline';
			await assert.rejects(fetch(site.url('demo', '__ci/stream/000.ts')));
		} finally {
			await site.close();
			builds.remove();
		}
	});
});
