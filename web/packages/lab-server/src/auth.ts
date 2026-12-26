import { createRemoteJWKSet, jwtVerify } from 'jose';
import { editors, registryStub, type Env } from './env.ts';
import type { Actor } from './protocol.ts';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

type Keys = ReturnType<typeof createRemoteJWKSet>;
const keysByTeam = new Map<string, Keys>();

/** Which door the request came through; null for a host this Worker doesn't serve. */
export function doorOf(url: URL, env: Env): 'admin' | 'api' | 'local' | null {
	if (url.hostname === env.ADMIN_HOST) return 'admin';
	if (url.hostname === env.API_HOST) return 'api';
	if (LOCAL_HOSTS.includes(url.hostname) && env.LAB_DEV_USER) return 'local';
	return null;
}

function person(email: string, env: Env): Actor {
	const id = email.toLowerCase();
	return { kind: 'person', id, name: id, role: editors(env).includes(id) ? 'editor' : 'viewer' };
}

/** Access already keeps strangers out; checking its signature here covers a mistake in its settings. */
async function fromAccess(request: Request, env: Env): Promise<Actor | null> {
	const token = request.headers.get('Cf-Access-Jwt-Assertion');
	const team = env.ACCESS_TEAM_DOMAIN;
	if (!token || !team || !env.ACCESS_AUD) return null;
	let keys = keysByTeam.get(team);
	if (!keys) {
		keys = createRemoteJWKSet(new URL(`${team}/cdn-cgi/access/certs`));
		keysByTeam.set(team, keys);
	}
	try {
		const { payload } = await jwtVerify(token, keys, { issuer: team, audience: env.ACCESS_AUD });
		return typeof payload.email === 'string' && payload.email ? person(payload.email, env) : null;
	} catch {
		return null;
	}
}

async function fromToken(request: Request, env: Env): Promise<Actor | null> {
	const token = /^Bearer (\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
	if (!token) return null;
	const device = await registryStub(env).deviceFor(token);
	return device && { kind: 'device', id: device.id, name: device.name, role: 'editor' };
}

export async function actorOf(request: Request, url: URL, env: Env): Promise<Actor | null> {
	switch (doorOf(url, env)) {
		case 'admin':
			return fromAccess(request, env);
		case 'api':
			return fromToken(request, env);
		case 'local':
			return request.headers.has('Authorization')
				? fromToken(request, env)
				: person(env.LAB_DEV_USER!, env);
		default:
			return null;
	}
}

/** A person's browser sends its sign-in cookie to any page that asks, so changes must come from ours. */
export function fromOwnPage(request: Request, url: URL, actor: Actor): boolean {
	if (actor.kind === 'device') return true;
	const upgrade = request.headers.get('Upgrade')?.toLowerCase() === 'websocket';
	if ((request.method === 'GET' || request.method === 'HEAD') && !upgrade) return true;
	return request.headers.get('Origin') === url.origin;
}
