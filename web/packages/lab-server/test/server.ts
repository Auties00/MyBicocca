import type { webcrypto } from 'node:crypto';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { Miniflare, Response as MfResponse, convertV4MiniflareOptions } from 'miniflare';
import { bundleWorker } from '../dev/bundle.ts';

export const TEAM = 'https://team.example.com';
export const AUD = 'test-audience';
export const ADMIN = 'https://admin.example.org';
export const PHONES = 'https://lab-api.example.org';
export const EDITOR = 'editor@example.org';
export const OTHER_EDITOR = 'other@example.org';
export const VIEWER = 'viewer@example.org';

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
	static async start(bindings: Record<string, string> = {}, persistTo?: string): Promise<Server> {
		return new Server(
			new Miniflare(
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
						LAB_BUILDINGS: 'U14,U7',
						ACCESS_TEAM_DOMAIN: TEAM,
						ACCESS_AUD: AUD,
						LAB_EDITORS: `${EDITOR}, ${OTHER_EDITOR.toUpperCase()}`,
						...bindings
					},
					outboundService: (request: Request) => elsewhere(request.url)
				})
			)
		);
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
