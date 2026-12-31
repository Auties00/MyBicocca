import type { webcrypto } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import {
	Miniflare,
	Response as MfResponse,
	convertV4MiniflareOptions,
	type Request as MfRequest
} from 'miniflare';
import { bundleWorker } from '../dev/bundle.ts';
import type { Elsewhere } from '../dev/elsewhere.ts';

export const TEAM = 'https://team.example.com';
export const AUD = 'test-audience';
export const ADMIN = 'https://admin.example.org';
export const PHONES = 'https://lab-api.example.org';
export const WEB = 'https://web.example.org';
export const EDITOR = 'editor@example.org';
export const OTHER_EDITOR = 'other@example.org';
export const VIEWER = 'viewer@example.org';
export const CI = 'https://ci.example.com/checks';
export const COMMIT = 'c0'.repeat(20);
export const RUNS = 'https://github.com/example/app/actions/runs';

const keys = await generateKeyPair('RS256', { extractable: true });
const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };

let script: Promise<string> | undefined;

/** The internet, as the server under test sees it. */
function elsewhere(url: string): MfResponse {
	const picture = (body: string, type: string) =>
		new MfResponse(body, { headers: { 'Content-Type': type } });
	switch (url) {
		case `${TEAM}/cdn-cgi/access/certs`:
			return MfResponse.json({ keys: [jwk] });
		case 'https://pictures.example.com/ada.png':
			return picture('a picture', 'image/png');
		case 'https://pictures.example.com/page':
			return picture('<h1>not a picture</h1>', 'text/html; charset=utf-8');
		case 'https://pictures.example.com/drawing.svg':
			return picture('<svg/>', 'image/svg+xml');
		case 'https://pictures.example.com/huge.jpg':
			return picture('x'.repeat(11 * 1024 * 1024), 'image/jpeg');
		case `${CI}/pr/7/links/head.json`:
			return MfResponse.json({ sha: 'b2', pr: 7 });
		case `${CI}/pr/7/links/web.json`:
			return MfResponse.json({
				live: 'https://pr-7.example.com',
				demo: 'javascript:alert(1)',
				sha: 'a1'
			});
		case `${CI}/pr/7/links/android.json`:
			return MfResponse.json({
				demo: { url: 'https://ci.example.com/demo.apk', size: '109MiB' },
				dev: { url: 'https://ci.example.com/dev.apk', size: '110MiB' },
				sha: 'b2'
			});
		case `${CI}/pr/7/links/web-screenshots.json`:
			return MfResponse.json({ missing: ['map', 'exams'], sha: COMMIT });
		case `${CI}/pr/7/links/android-screenshots.json`:
			return MfResponse.json({ missing: ['home'], sha: 'an older one' });
		case `${CI}/pr/7/checks.json`:
			return MfResponse.json({
				sections: [
					{ parts: [{ id: 'unit', label: 'Unit tests' }, { id: 'apks' }] },
					{
						parts: [
							{ id: '../head', label: 'Elsewhere' },
							{ id: 'bad' },
							{ id: 'waiting' },
							{ id: 'all', summary: true }
						]
					}
				]
			});
		case `${CI}/pr/7/results/${COMMIT}/unit.json`:
			return MfResponse.json({
				state: 'failed',
				run: `${RUNS}/1`,
				tests: 40,
				failed: 9,
				failures: Array.from({ length: 7 }, (_, i) => ({
					cause: `Cause ${i}`,
					count: 9 - i,
					tests: [{ name: `test ${i}` }, { name: 'another' }]
				}))
			});
		case `${CI}/pr/7/results/${COMMIT}/apks.json`:
			return MfResponse.json({ state: 'passed', run: `${RUNS}/1` });
		case `${CI}/pr/7/results/${COMMIT}/bad.json`:
			return MfResponse.json({ state: 'passed', run: 'https://elsewhere.example.com/1' });
		case `${CI}/pr/7/results/${COMMIT}/all.json`:
			return MfResponse.json({ state: 'failed', run: `${RUNS}/1` });
		case `${CI}/pr/7/latest.json`:
			return MfResponse.json({ sha: COMMIT, folder: '../../runs/12/1/' });
		case `${CI}/runs/12/1/report.json`:
			return MfResponse.json({
				state: 'done',
				run: { url: `${RUNS}/12` },
				totals: { devices: { passed: 5, failed: 2, 'not run': 1 }, exempt: 1 },
				problems: [
					{ title: 'A page is too wide', devices: 2, state: 'new' },
					{ title: 'Known since long', devices: 3, state: 'known' }
				],
				moreProblems: 4
			});
		case `${CI}/pr/10/links/head.json`:
			return MfResponse.json({ sha: COMMIT, pr: 10 });
		case `${CI}/pr/10/latest.json`:
			return MfResponse.json({ sha: COMMIT, folder: '../../runs/13/1/' });
		case `${CI}/runs/13/1/report.json`:
			return MfResponse.json({
				state: 'running',
				run: { url: `${RUNS}/13` },
				totals: { devices: { passed: 1, running: 400 } }
			});
		case `${CI}/pr/8/links/head.json`:
			return new MfResponse('<h1>not JSON</h1>');
		default:
			return new MfResponse('nothing here', { status: 404 });
	}
}

export interface SignIn {
	issuer?: string;
	audience?: string;
	key?: webcrypto.CryptoKey;
	expires?: string;
}

/** What Cloudflare Access adds to a signed-in person's requests. */
export function accessToken(email: string, options: SignIn = {}): Promise<string> {
	return new SignJWT({ email })
		.setProtectedHeader({ alg: 'RS256', kid: 'k1' })
		.setIssuer(options.issuer ?? TEAM)
		.setAudience(options.audience ?? AUD)
		.setIssuedAt()
		.setExpirationTime(options.expires ?? '1h')
		.sign(options.key ?? keys.privateKey);
}

export class Server {
	readonly mf: Miniflare;

	private constructor(mf: Miniflare) {
		this.mf = mf;
	}

	/** Its data is gone once stopped, unless kept in `persistTo`. */
	static async start(
		bindings: Record<string, string> = {},
		persistTo?: string,
		others?: Elsewhere
	): Promise<Server> {
		const mf = new Miniflare(
			convertV4MiniflareOptions({
				modules: true,
				script: await (script ??= bundleWorker()),
				compatibilityDate: '2026-10-01',
				durableObjects: {
					BUILDINGS: { className: 'LabBuilding', useSQLite: true },
					REGISTRY: { className: 'LabRegistry', useSQLite: true }
				},
				r2Buckets: ['FILES'],
				...(persistTo ? { resourcePersistencePath: persistTo } : {}),
				serviceBindings: { ASSETS: () => new MfResponse('<h1>web Lab</h1>') },
				bindings: {
					ADMIN_HOST: 'admin.example.org',
					API_HOST: 'lab-api.example.org',
					WEB_ORIGIN: WEB,
					LAB_BUILDINGS: 'U14,U7',
					ACCESS_TEAM_DOMAIN: TEAM,
					ACCESS_AUD: AUD,
					CI_PAGES: CI,
					LAB_EDITORS: `${EDITOR}, ${OTHER_EDITOR.toUpperCase()}`,
					...bindings
				},
				outboundService: async (request: MfRequest) =>
					(await others?.answer(request)) ?? elsewhere(request.url)
			})
		);
		// Or the first test would wait for it, and may run out of time.
		await mf.ready;
		return new Server(mf);
	}

	raw(url: string, init: Record<string, unknown> = {}) {
		return this.mf.dispatchFetch(url, init);
	}

	/** A request from a signed-in person's own web Lab page. */
	async as(email: string, method: string, path: string, body?: unknown) {
		return this.raw(ADMIN + path, {
			method,
			headers: { 'Cf-Access-Jwt-Assertion': await accessToken(email), Origin: ADMIN },
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		});
	}

	phone(token: string, method: string, path: string, body?: unknown, model?: string) {
		return this.raw(PHONES + path, {
			method,
			headers: { Authorization: `Bearer ${token}`, ...(model ? { 'X-Lab-Model': model } : {}) },
			...(body === undefined ? {} : { body: JSON.stringify(body) })
		});
	}

	async pairPhone(name = 'Phone A1'): Promise<{ token: string; id: string }> {
		const made = await this.as(EDITOR, 'POST', '/lab/api/codes');
		const { code } = (await made.json()) as { code: string };
		const response = await this.raw(`${PHONES}/lab/api/pair`, {
			method: 'POST',
			body: JSON.stringify({ code, name })
		});
		const paired = (await response.json()) as { token: string; device: { id: string } };
		return { token: paired.token, id: paired.device.id };
	}

	stop(): Promise<void> {
		return this.mf.dispose();
	}
}
