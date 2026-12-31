import { createRemoteJWKSet, jwtVerify } from 'jose';
import { registryStub, type Env } from './env.ts';
import { MAX_NAME, type Actor } from './protocol.ts';
import { DEVICE_RIGHTS } from './rights.ts';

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

async function person(email: string | null, env: Env): Promise<Actor | null> {
	if (!email) return null;
	const login = email.toLowerCase();
	return { kind: 'person', name: login, ...(await registryStub(env).visit(login)) };
}

/** Access already keeps strangers out; checking its signature here covers a mistake in its settings. */
async function accessEmail(request: Request, env: Env): Promise<string | null> {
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
		return typeof payload.email === 'string' && payload.email ? payload.email : null;
	} catch {
		return null;
	}
}

/** Phones and computers say what they are with every request, so an update of theirs shows up here. */
export function modelOf(request: Request): string | null {
	const model = request.headers.get('X-Lab-Model')?.trim();
	return model && model.length <= MAX_NAME ? model : null;
}

async function fromToken(request: Request, env: Env): Promise<Actor | null> {
	const token = /^Bearer (\S+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];
	if (!token) return null;
	const device = await registryStub(env).deviceFor(token, modelOf(request));
	return device && { kind: 'device', id: device.id, name: device.name, rights: DEVICE_RIGHTS };
}

/** Enough for the web Lab's own files, which are the same for everyone who may come in. */
export async function isSignedIn(request: Request, url: URL, env: Env): Promise<boolean> {
	const door = doorOf(url, env);
	return door === 'local' || (door === 'admin' && (await accessEmail(request, env)) !== null);
}

export async function actorOf(request: Request, url: URL, env: Env): Promise<Actor | null> {
	switch (doorOf(url, env)) {
		case 'admin':
			return person(await accessEmail(request, env), env);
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
