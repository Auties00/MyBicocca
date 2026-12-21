// From Cobalt's tools/lib/src/bundles (play.test.ts), MIT, © Alessandro Autiero: the FDFE decoding
// and the dispenser's answers, without the network; then the suite's own use of them (Play) against
// a local server standing in for the dispenser, Google Play and its CDN.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEVICE_PROFILES, StableTrackError, buildFdfeHeaders, cookieHeader, fetchStableVersion, parseDispenserResponse } from './client.ts';
import { create, toBinary, type MessageInitShape } from '@bufbuild/protobuf';
import { parseDelivery, parseDetails, parseDetailsTrack, sha256Hex } from './fdfe.ts';
import { AndroidAppDeliveryDataSchema, AppDetailsSchema, ResponseWrapperSchema } from './gen/googleplay_pb.ts';
import type { PlayNetwork } from './network.ts';
import { Play } from './release.ts';

/** FDFE answers, encoded with the generated messages. */
const details = (app: MessageInitShape<typeof AppDetailsSchema>) =>
	Buffer.from(toBinary(ResponseWrapperSchema, create(ResponseWrapperSchema, { payload: { detailsResponse: { docV2: { details: { appDetails: app } } } } })));
const delivery = (data: MessageInitShape<typeof AndroidAppDeliveryDataSchema>) =>
	Buffer.from(toBinary(ResponseWrapperSchema, create(ResponseWrapperSchema, { payload: { deliveryResponse: { appDeliveryData: data } } })));

interface Answer {
	status: number;
	body: Buffer | string;
}

/** A `/fdfe/details` answer: the version, the testing-program flags of the account (`null`: no such message), the dependencies. */
function detailsAnswer(versionCode: number, versionName: string, beta: boolean | null = null, dependencies: string[] = []): Answer {
	return {
		status: 200,
		body: details({
			versionCode,
			versionString: versionName,
			...(dependencies.length && { dependencies: { dependency: dependencies.map((packageName) => ({ packageName, version: 42 })) } }),
			...(beta !== null && { testingProgramInfo: { subscribed: beta, subscribed1: beta } })
		})
	};
}

test('fdfe details: the version, and what is missing or malformed', () => {
	assert.deepEqual(parseDetails(details({ versionCode: 815410708, versionString: '159.0.8154.107' }), 'com.android.chrome'), {
		code: 815410708,
		name: '159.0.8154.107'
	});
	assert.throws(() => parseDetails(Buffer.from(toBinary(ResponseWrapperSchema, create(ResponseWrapperSchema, { payload: {} }))), 'x'), /missing AppDetails/);
	assert.throws(() => parseDetails(details({ versionString: '2.0' }), 'x'), /missing versionCode/);
	assert.throws(() => parseDetails(Buffer.from([0x0a, 0x09]), 'x'), /Failed to decode details/);
});

test('fdfe details: the dependencies Google Play installs first, and the beta flags', () => {
	const track = parseDetailsTrack(detailsAnswer(1, 'a', false, ['com.google.android.gms', 'com.google.android.trichromelibrary']).body as Buffer, 'x');
	assert.deepEqual(track.dependencies, [
		{ package: 'com.google.android.gms', versionCode: 42 },
		{ package: 'com.google.android.trichromelibrary', versionCode: 42 }
	]);
	assert.deepEqual(parseDetailsTrack(details({ versionCode: 1, dependencies: { dependency: [{ version: 5 }] } }), 'x').dependencies, []);
	const beta = (answer: Answer) => parseDetailsTrack(answer.body as Buffer, 'x').beta;
	assert.equal(beta(detailsAnswer(1, 'a', true)), true);
	assert.equal(beta(detailsAnswer(1, 'a', false)), false);
	assert.equal(beta(detailsAnswer(1, 'a', null)), null);
});

test("fdfe delivery: the base and splits with Play's sizes and hashes, unnamed splits numbered, URL-less ones dropped, the cookies", () => {
	const hash = createHash('sha256').update('base').digest();
	const answer = parseDelivery(
		delivery({
			downloadUrl: 'https://cdn/base',
			downloadSize: 1234n,
			sha256: hash.toString('base64url'),
			downloadAuthCookie: [
				{ name: 'AuthToken', value: 'one' },
				{ name: 'AuthToken', value: 'two' },
				{ name: 'Other', value: 'x' }
			],
			splitDeliveryData: [
				{ name: 'config.x86_64', downloadUrl: 'https://cdn/x86_64', downloadSize: 10n },
				{ name: 'config.en' },
				{ downloadUrl: 'https://cdn/unnamed' }
			]
		}),
		'x'
	);
	assert.deepEqual(answer.base, { url: 'https://cdn/base', size: 1234, sha256: hash.toString('hex') });
	assert.deepEqual(answer.splits, [
		{ name: 'config.x86_64', url: 'https://cdn/x86_64', size: 10, sha256: null },
		{ name: 'split-1', url: 'https://cdn/unnamed', size: null, sha256: null }
	]);
	assert.equal(cookieHeader(answer.cookies), 'AuthToken=one; Other=x');
	assert.equal(cookieHeader(new Map()), null);
	assert.throws(() => parseDelivery(delivery({ splitDeliveryData: [{ name: 'config.en' }] }), 'x'), /No download URL/);
	assert.throws(() => parseDelivery(Buffer.from([0x0a, 0x09]), 'x'), /Failed to decode delivery/);
	// Play's hash is 32 bytes of base64url; anything else is no hash.
	assert.equal(sha256Hex(''), null);
	assert.equal(sha256Hex('AAAA'), null);
});

test('dispenser: token required, the Finsky fallback user agent, optional device headers only when present', () => {
	assert.throws(() => parseDispenserResponse({ gsfId: '1' }), /no authToken/);
	const minimal = parseDispenserResponse({ authToken: 't' });
	assert.match(minimal.userAgent, /^Android-Finsky\//);
	const headers = buildFdfeHeaders(minimal);
	assert.equal(headers.Authorization, 'Bearer t');
	assert.equal(headers['X-DFE-Device-Id'], '');
	assert.equal('X-DFE-MCCMNC' in headers, false);
	const full = buildFdfeHeaders(
		parseDispenserResponse({
			authToken: 't',
			gsfId: 'abc',
			dfeCookie: 'c',
			deviceCheckInConsistencyToken: 'k',
			deviceConfigToken: 'd',
			deviceInfoProvider: { userAgentString: 'UA', mccMnc: '310260' }
		})
	);
	assert.equal(full['User-Agent'], 'UA');
	assert.equal(full['X-DFE-Device-Checkin-Consistency-Token'], 'k');
	assert.equal(full['X-DFE-Device-Config-Token'], 'd');
	assert.equal(full['X-DFE-MCCMNC'], '310260');
});

test('device profiles: JSON objects naming the ABI and Android release they are asked as', () => {
	for (const [abi, path] of Object.entries(DEVICE_PROFILES)) {
		const profile = JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>;
		assert.equal(profile.Platforms.split(',')[0], abi);
		assert.equal(profile['Build.VERSION.SDK_INT'], '33');
	}
});

/** What the fixture Google Play answers; an absent source answers 404. */
interface PlaySources {
	dispenser?: (call: number) => Answer;
	details?: (packageName: string, token: string) => Answer;
	delivery?: (packageName: string, versionCode: number) => Answer;
	cdn?: Record<string, Buffer>;
}

/** A local HTTP server standing in for the token dispenser, Google Play's FDFE API and its CDN; every request is recorded. */
async function startPlay(sources: (base: string) => PlaySources) {
	const requests: Array<{ path: string; cookie?: string }> = [];
	let dispenserCalls = 0;
	let base = '';
	const server = createServer((req, res) => {
		req.resume();
		req.on('end', () => {
			const url = new URL(req.url ?? '/', 'http://fixture');
			requests.push({ path: url.pathname + url.search, ...(req.headers.cookie ? { cookie: req.headers.cookie } : {}) });
			const token = /^Bearer (.*)$/.exec(req.headers.authorization ?? '')?.[1] ?? '';
			const s = sources(base);
			let answer: Answer | undefined;
			if (url.pathname === '/dispenser') answer = s.dispenser?.(++dispenserCalls);
			else if (url.pathname === '/fdfe/details') answer = s.details?.(url.searchParams.get('doc') ?? '', token);
			else if (url.pathname === '/fdfe/purchase') answer = { status: 200, body: '' };
			else if (url.pathname === '/fdfe/delivery') answer = s.delivery?.(url.searchParams.get('doc') ?? '', Number(url.searchParams.get('vc')));
			else if (url.pathname.startsWith('/cdn/')) {
				const data = s.cdn?.[url.pathname.slice(5)];
				answer = data ? { status: 200, body: data } : undefined;
			}
			const final = answer ?? { status: 404, body: 'not found' };
			res.writeHead(final.status);
			res.end(final.body);
		});
	});
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	const network: PlayNetwork = {
		endpoints: { dispenser: `${base}/dispenser`, fdfe: `${base}/fdfe` },
		timeoutMs: 5_000,
		dispenserRetryDelaysMs: [1, 1],
		stableAccountAttempts: 3
	};
	return { network, requests, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

/** A dispenser answer handing out account `t<call>`. */
const account = (call: number): Answer => ({
	status: 200,
	body: JSON.stringify({ authToken: `t${call}`, gsfId: 'g', dfeCookie: 'c', deviceInfoProvider: { userAgentString: 'UA', mccMnc: '310260' } })
});

test('play: the stable-track rule returns the first account not enrolled, with its headers', async () => {
	const fixture = await startPlay(() => ({
		details: (_pkg, token) => detailsAnswer(token === 't9' ? 2 : 1, token === 't9' ? 'stable' : 'beta', token !== 't9')
	}));
	try {
		const asked: string[] = [];
		const stable = await fetchStableVersion(
			'x',
			{ Authorization: 'Bearer t1' },
			async () => {
				asked.push('next');
				return { Authorization: `Bearer ${asked.length === 2 ? 't9' : 't2'}` };
			},
			() => {},
			fixture.network
		);
		assert.deepEqual(stable.details.version, { code: 2, name: 'stable' });
		assert.equal(stable.headers.Authorization, 'Bearer t9');
		assert.equal(stable.betaSeen.length, 2);
		await assert.rejects(fetchStableVersion('x', { Authorization: 'Bearer t1' }, async () => ({ Authorization: 'Bearer t1' }), () => {}, fixture.network), StableTrackError);
	} finally {
		await fixture.close();
	}
});

test("Play: one account per profile, the stable build or any build, and a release's files downloaded with the CDN's cookie and hashed", async () => {
	const base = Buffer.from('the base apk');
	const split = Buffer.from('the config.en split');
	const fixture = await startPlay((origin) => ({
		dispenser: account,
		// Account t1 is in the beta; t2 sees the stable build.
		details: (pkg, token) =>
			pkg === 'com.microsoft.emmx' ? detailsAnswer(440205623, '159.0.4402.56') : token === 't1' ? detailsAnswer(2, 'beta', true) : detailsAnswer(1, 'stable', false),
		delivery: (_pkg, vc) => {
			if (vc !== 815410708)
				return { status: 200, body: Buffer.from(toBinary(ResponseWrapperSchema, create(ResponseWrapperSchema, { payload: { deliveryResponse: {} } }))) };
			return {
				status: 200,
				body: delivery({
					downloadUrl: `${origin}/cdn/base.apk`,
					downloadAuthCookie: [{ name: 'AuthToken', value: 'cdn' }],
					splitDeliveryData: [{ name: 'config.en', downloadUrl: `${origin}/cdn/split.apk` }]
				})
			};
		},
		cdn: { 'base.apk': base, 'split.apk': split }
	}));
	const dir = await mkdtemp(join(tmpdir(), 'play-test-'));
	try {
		const lines: string[] = [];
		const play = new Play((line) => lines.push(line), fixture.network);
		assert.deepEqual((await play.latest('com.android.chrome', 'x86_64', 'stable')).version, { code: 1, name: 'stable' });
		assert.ok(lines.some((l) => /enrolled in the com\.android\.chrome beta/.test(l)), lines.join('\n'));
		// Edge sends no testing-program information: only `any` reads it.
		await assert.rejects(play.latest('com.microsoft.emmx', 'arm64-v8a', 'stable'), StableTrackError);
		assert.equal((await play.latest('com.microsoft.emmx', 'arm64-v8a', 'any')).version.code, 440205623);

		const files = await play.download('com.android.chrome', 'x86_64', 815410708, dir, (name) => `chrome-${name}.apk`);
		const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
		assert.deepEqual(
			files.map(({ name, size, sha256 }) => ({ name, size, sha256 })),
			[
				{ name: 'base', size: base.length, sha256: sha(base) },
				{ name: 'config.en', size: split.length, sha256: sha(split) }
			]
		);
		assert.deepEqual(await readFile(join(dir, 'chrome-config.en.apk')), split);
		assert.ok(fixture.requests.filter((r) => r.path.startsWith('/cdn/')).every((r) => r.cookie === 'AuthToken=cdn'));
		// The x86_64 profile's account that saw the stable build is the one asked for the delivery.
		assert.equal(fixture.requests.filter((r) => r.path === '/dispenser').length, 3);
		await assert.rejects(play.download('com.android.chrome', 'x86_64', 1, dir, (n) => n), /missing AppDeliveryData/);
	} finally {
		await fixture.close();
		await rm(dir, { recursive: true, force: true });
	}
});
