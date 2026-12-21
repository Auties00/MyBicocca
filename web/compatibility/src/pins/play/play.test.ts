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
import { parseCookie, parseDelivery, parseDetails, parseDetailsTrack } from './fdfe.ts';
import type { PlayNetwork } from './network.ts';
import { Play } from './release.ts';

function varint(value: number | bigint): Buffer {
	let v = BigInt(value);
	if (v < 0n) v = BigInt.asUintN(64, v);
	const out: number[] = [];
	do {
		let byte = Number(v & 0x7fn);
		v >>= 7n;
		if (v !== 0n) byte |= 0x80;
		out.push(byte);
	} while (v !== 0n);
	return Buffer.from(out);
}

/** Protobuf encoders: a length-delimited field (bytes, string or message) and a varint field. */
const pb = {
	bytes(field: number, value: Buffer | string): Buffer {
		const data = typeof value === 'string' ? Buffer.from(value, 'utf8') : value;
		return Buffer.concat([varint((field << 3) | 2), varint(data.length), data]);
	},
	varint(field: number, value: number | bigint): Buffer {
		return Buffer.concat([varint(field << 3), varint(value)]);
	},
	message(...fields: Buffer[]): Buffer {
		return Buffer.concat(fields);
	},
	raw: varint
};

const wrap = (payloadField: number, response: Buffer) => pb.message(pb.bytes(1, pb.message(pb.bytes(payloadField, response))));
const details = (...appDetails: Buffer[]) =>
	wrap(2, pb.message(pb.bytes(4, pb.message(pb.bytes(13, pb.message(...appDetails.map((a) => pb.bytes(1, a))))))));

interface Answer {
	status: number;
	body: Buffer | string;
}

/** A `/fdfe/details` answer: the version, the testing-program flags of the account (`null`: no such message), the dependencies. */
function detailsAnswer(versionCode: number, versionName: string, beta: boolean | null = null, dependencies: string[] = []): Answer {
	const program = beta === null ? [] : [pb.bytes(35, pb.message(pb.varint(2, beta ? 1 : 0), pb.varint(3, beta ? 1 : 0), pb.bytes(5, 'x')))];
	const deps = dependencies.length
		? [pb.bytes(34, pb.message(pb.varint(2, 7), ...dependencies.map((d) => pb.bytes(3, pb.message(pb.bytes(1, d), pb.varint(2, 42), pb.varint(6, 1))))))]
		: [];
	return { status: 200, body: details(pb.message(pb.varint(3, versionCode), pb.bytes(4, versionName), ...deps, ...program)) };
}

test('fdfe details: versionCode and versionName under payload.2.docV2(4).docDetails(13).appDetails(1)', () => {
	const body = details(pb.message(pb.varint(3, 815410708), pb.bytes(4, '159.0.8154.107'), pb.bytes(9, 'ignored')));
	assert.deepEqual(parseDetails(body, 'com.android.chrome'), { code: 815410708, name: '159.0.8154.107' });
	assert.throws(() => parseDetails(wrap(2, Buffer.alloc(0)), 'x'), /missing AppDetails/);
	assert.throws(() => parseDetails(wrap(2, pb.bytes(4, pb.bytes(13, pb.bytes(1, pb.bytes(4, '2.0'))))), 'x'), /missing versionCode/);
	assert.throws(() => parseDetails(Buffer.from([0x0a, 0x09]), 'x'), /Failed to decode details/);
});

test("fdfe details: the dependencies Google Play installs first (field 34's field 3)", () => {
	const track = parseDetailsTrack(detailsAnswer(1, 'a', false, ['com.google.android.gms', 'com.google.android.trichromelibrary_815410708']).body as Buffer, 'x');
	assert.deepEqual(track.dependencies, [
		{ package: 'com.google.android.gms', versionCode: 42 },
		{ package: 'com.google.android.trichromelibrary_815410708', versionCode: 42 }
	]);
	assert.deepEqual(parseDetailsTrack(detailsAnswer(1, 'a').body as Buffer, 'x').dependencies, []);
	const nameless = details(pb.message(pb.varint(3, 1), pb.bytes(34, pb.bytes(3, pb.varint(2, 5)))));
	assert.deepEqual(parseDetailsTrack(nameless, 'x').dependencies, []);
});

test('fdfe delivery: base URL, splits (unnamed ones numbered, URL-less ones dropped) and cookies (OBB entries skipped)', () => {
	const cookie = (name: string, value: string) => pb.message(pb.bytes(1, name), pb.bytes(2, value));
	const obb = pb.message(pb.varint(1, 0), pb.bytes(4, 'https://obb'));
	const data = pb.message(
		pb.bytes(3, 'https://cdn/base'),
		pb.bytes(4, cookie('AuthToken', 'one')),
		pb.bytes(4, obb),
		pb.bytes(4, cookie('AuthToken', 'two')),
		pb.bytes(4, cookie('Other', 'x')),
		pb.bytes(15, pb.message(pb.bytes(1, 'config.x86_64'), pb.bytes(5, 'https://cdn/x86_64'))),
		pb.bytes(15, pb.message(pb.bytes(1, 'config.en'))),
		pb.bytes(15, pb.message(pb.bytes(5, 'https://cdn/unnamed')))
	);
	const delivery = parseDelivery(wrap(21, pb.bytes(2, data)), 'x');
	assert.equal(delivery.baseUrl, 'https://cdn/base');
	assert.deepEqual(delivery.splits, [
		{ name: 'config.x86_64', url: 'https://cdn/x86_64' },
		{ name: 'split-1', url: 'https://cdn/unnamed' }
	]);
	assert.deepEqual([...delivery.cookies], [
		['AuthToken', 'one'],
		['Other', 'x']
	]);
	assert.equal(cookieHeader(delivery.cookies), 'AuthToken=one; Other=x');
	assert.equal(cookieHeader(new Map()), null);
	assert.throws(() => parseDelivery(wrap(21, pb.bytes(2, pb.bytes(15, Buffer.alloc(0)))), 'x'), /No download URL/);
	assert.equal(parseCookie(Buffer.from([0x0a, 0x7f])), null);
});

test('fdfe: unknown groups and fixed-width fields are skipped, the last scalar wins, malformed input throws', () => {
	const group = Buffer.concat([pb.raw((20 << 3) | 3), pb.varint(1, 5), pb.raw((20 << 3) | 4)]);
	const fixed = Buffer.concat([pb.raw((21 << 3) | 5), Buffer.alloc(4), pb.raw((22 << 3) | 1), Buffer.alloc(8)]);
	const appDetails = Buffer.concat([pb.varint(3, 7), group, fixed, pb.varint(3, 440205623), pb.bytes(4, '159.0.4402.56')]);
	assert.deepEqual(parseDetailsTrack(details(appDetails), 'x'), {
		version: { code: 440205623, name: '159.0.4402.56' },
		beta: null,
		dependencies: []
	});
	assert.equal(parseDetails(details(pb.varint(3, -1)), 'x').code, -1);
	assert.throws(() => parseDetails(Buffer.from([0x0a, 0x05, 0x01]), 'x'), /Failed to decode details/);
	assert.throws(() => parseDetails(Buffer.from([0x0f]), 'x'), /Failed to decode details/);
	assert.throws(() => parseDelivery(Buffer.from([0x0a, 0x09]), 'x'), /Failed to decode delivery/);
});

test('fdfe: a singular message sent twice merges both occurrences, as protobuf parses it', () => {
	const flagsThenEmpty = pb.message(pb.varint(3, 1), pb.bytes(35, pb.message(pb.varint(2, 1))), pb.bytes(35, Buffer.alloc(0)));
	assert.equal(parseDetailsTrack(details(flagsThenEmpty), 'x').beta, true);
	assert.deepEqual(parseDetails(details(pb.varint(3, 264307038), pb.bytes(4, '2.26.43.70')), 'x'), { code: 264307038, name: '2.26.43.70' });
	const data = pb.message(pb.bytes(3, 'https://cdn/base'));
	const twice = pb.message(pb.bytes(1, pb.message(pb.bytes(21, pb.bytes(2, data)))), pb.bytes(1, pb.message(pb.varint(99, 1))));
	assert.equal(parseDelivery(twice, 'x').baseUrl, 'https://cdn/base');
});

test('fdfe: a declared field sent with another wire type is malformed, not misread', () => {
	assert.throws(() => parseDetails(details(pb.message(pb.varint(3, 1), pb.varint(4, 72))), 'x'), /Failed to decode details.*versionName/);
	assert.throws(() => parseDetails(details(pb.message(pb.bytes(3, '1'))), 'x'), /Failed to decode details.*versionCode/);
	assert.throws(() => parseDetails(details(pb.message(pb.varint(3, 1), pb.varint(34, 1))), 'x'), /Failed to decode details.*dependencies/);
	const split = pb.message(pb.bytes(3, 'https://cdn/base'), pb.bytes(15, pb.message(pb.bytes(1, 'config.x86_64'), pb.varint(5, 1))));
	assert.throws(() => parseDelivery(wrap(21, pb.bytes(2, split)), 'x'), /Failed to decode delivery.*downloadUrl/);
	assert.equal(parseCookie(pb.message(pb.bytes(1, 'c'), pb.varint(2, 1))), null);
	const mismatchedGroup = Buffer.concat([pb.raw((20 << 3) | 3), pb.raw((21 << 3) | 4)]);
	assert.throws(() => parseDetails(details(Buffer.concat([pb.varint(3, 1), mismatchedGroup])), 'x'), /mismatched end-group/);
});

test('fdfe details: the testing-program flags say whether the account is in the beta; their absence leaves it unknown', () => {
	const track = (answer: Answer) => parseDetailsTrack(answer.body as Buffer, 'x');
	assert.equal(track(detailsAnswer(1, 'a', true)).beta, true);
	assert.equal(track(detailsAnswer(1, 'a', false)).beta, false);
	assert.equal(track(detailsAnswer(1, 'a', null)).beta, null);
	assert.equal(parseDetailsTrack(details(pb.message(pb.varint(3, 1), pb.bytes(35, pb.message(pb.varint(3, 1))))), 'x').beta, true);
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
			if (vc !== 815410708) return { status: 200, body: wrap(21, Buffer.alloc(0)) };
			const data = pb.message(
				pb.bytes(3, `${origin}/cdn/base.apk`),
				pb.bytes(4, pb.message(pb.bytes(1, 'AuthToken'), pb.bytes(2, 'cdn'))),
				pb.bytes(15, pb.message(pb.bytes(1, 'config.en'), pb.bytes(5, `${origin}/cdn/split.apk`)))
			);
			return { status: 200, body: wrap(21, pb.bytes(2, data)) };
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
