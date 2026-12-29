import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { OUTSIDE_PATH, OUTSIDE_PICTURES, POLICY_PATH } from '../page/options.ts';
import type { Site } from './contract.ts';
import { picture, stopped } from './outside.ts';
import { makeBuilds } from './sampleBuilds.ts';
import { serveWith } from './server.ts';

const builds = makeBuilds();
let site: Site;
before(async () => {
	site = await serveWith({}, { builds, bundle: () => Promise.resolve('') });
});
after(async () => {
	await site.close();
	builds.remove();
});

const ask = (route: string, init?: RequestInit) => fetch(site.url('demo', route), init);
const say = (report: object) => ask(POLICY_PATH, { method: 'POST', body: JSON.stringify({ 'csp-report': report }) });

describe('the policy', () => {
	it('comes with every answer, a page, a script, a worker and a refusal alike', async () => {
		for (const route of ['', '__ci/blank', 'service-worker.js', '_app/immutable/entry/app.js', 'no/such.js']) {
			const policy = (await ask(route)).headers.get('content-security-policy') ?? '';
			assert.match(policy, /^default-src 'self' /, route);
			assert.match(policy, new RegExp(`connect-src 'self' ws://127\\.0\\.0\\.1:${site.demo} `), route);
			assert.match(policy, new RegExp(`report-uri http://127\\.0\\.0\\.1:${site.demo}${POLICY_PATH}$`), route);
			assert.doesNotMatch(policy.replace(/report-uri .*/, ''), /https?:|\*/, route);
		}
	});

	it('fails the scenario with what it stopped, once per address', async () => {
		site.reset();
		const report = { 'document-uri': site.url('demo', 'services/library'), 'blocked-uri': 'https://a.invalid/x.png' };
		assert.equal((await say({ ...report, 'effective-directive': 'img-src' })).status, 204);
		await say({ ...report, 'effective-directive': 'img-src' });
		await say({ ...report, 'blocked-uri': 'https://a.invalid/y.png', 'violated-directive': 'img-src' });
		assert.deepEqual(
			site.errors.map((error) => error.replace(/^#\d+ /, '')),
			['x', 'y'].map((name) => `asked another host, stopped: https://a.invalid/${name}.png (${report['document-uri']}, img-src)`)
		);
		site.reset();
		assert.deepEqual(site.errors, []);
	});

	it('takes nothing else for a report', async () => {
		assert.equal((await ask(POLICY_PATH, { method: 'POST', body: 'x' })).status, 400);
		assert.equal(stopped('{"csp-report":{}}'), undefined);
	});
});

describe('the pictures of other hosts', () => {
	const known = (address: string) => OUTSIDE_PICTURES.some((one) => one.test(address));

	it('are those the data and the app name, and no page or service there', () => {
		assert.ok(known('https://static.affluences.media/reservation/types/carrel.png'));
		assert.ok(known('https://unibicocca.compasscloud.it/public/storage/images/app/1.png'));
		assert.ok(known('https://github.com/someone.png?size=80'));
		assert.ok(known('https://cdnapisec.kaltura.com/p/2351962/thumbnail/entry_id/1_a/width/640'));
		for (const other of [
			'https://unibicocca.compasscloud.it/privacy',
			'https://github.com/someone',
			'https://github.com/someone/some.png',
			'https://cdnapisec.kaltura.com/p/2351962/sp/235196200/playManifest/entryId/1_a/a.m3u8',
			'https://elearning.unimib.it/pluginfile.php/1/a.png'
		])
			assert.ok(!known(other), other);
	});

	it('are drawn here, each in its own colour, and cut off with the network', async () => {
		site.reset();
		const answer = await ask(`${OUTSIDE_PATH}static.affluences.media/a.jpeg`);
		assert.equal(answer.headers.get('content-type'), 'image/svg+xml');
		assert.match(await answer.text(), /^<svg .* width="1200" height="800"/);
		assert.notEqual(picture(`${OUTSIDE_PATH}github.com/a.png`), picture(`${OUTSIDE_PATH}github.com/b.png`));
		site.network = 'offline';
		await assert.rejects(ask(`${OUTSIDE_PATH}github.com/a.png`));
		site.reset();
	});
});
