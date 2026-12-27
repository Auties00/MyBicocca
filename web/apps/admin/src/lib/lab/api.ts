import {
	API,
	type Actor,
	type Arrangement,
	type Batch,
	type BatchResult,
	type Change,
	type Clash,
	type Device,
	type ErrorBody,
	type Grid,
	type Kind,
	type Known,
	type Link,
	type Person,
	type Profile,
	type Reading,
	type Recording,
	type Snapshot
} from '@mybicocca/lab-server/protocol';

export type Me = Actor & { buildings: string[] };

/** The server said no, in words that end a sentence. `status` 0 means it couldn't be reached. */
export class ApiError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.status = status;
	}
}

async function call(method: string, path: string, body?: BodyInit, type?: string) {
	let response: Response;
	try {
		response = await fetch(`${API}/${path}`, {
			method,
			body,
			headers: type ? { 'Content-Type': type } : {},
			// An expired sign-in answers with a redirect to Access, which fetch can't follow.
			redirect: 'manual'
		});
	} catch {
		throw new ApiError(0, "the server can't be reached");
	}
	if (response.type === 'opaqueredirect')
		throw new ApiError(401, 'your sign-in has expired, so reload the page');
	if (!response.ok) {
		const problem = (await response.json().catch(() => null)) as ErrorBody | null;
		throw new ApiError(response.status, problem?.error ?? `the server answered ${response.status}`);
	}
	return response;
}

async function get<T>(path: string): Promise<T> {
	return (await call('GET', path)).json() as Promise<T>;
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
	const json = body === undefined ? undefined : JSON.stringify(body);
	return (await call(method, path, json, json && 'application/json')).json() as Promise<T>;
}

export const me = () => get<Me>('me');

/** The people and devices, which all buildings share. */
export const account = {
	devices: () => get<Device[]>('devices'),
	removeDevice: (id: string) => send('DELETE', `devices/${id}`),
	people: () => get<Person[]>('people'),
	/** Changes the order and the given roles together, or nothing. */
	arrange: (arrangement: Arrangement) => send('PUT', 'people', arrangement),
	saveProfile: (profile: Profile) => send('PUT', 'profiles', profile),
	/** Makes a login someone's, or with null a person of its own again. */
	link: (email: string, person: string | null) =>
		send('PUT', 'logins', { email, person } satisfies Link),
	/** Send a picture before the profile that names it. */
	putPicture: (sha: string, picture: Blob) =>
		call('PUT', `pictures/${sha}`, picture, picture.type).then((): void => undefined),
	/** A picture from another site, brought by the server. */
	linkedPicture: async (url: string) =>
		(await call('POST', 'linked-picture', JSON.stringify({ url }), 'application/json')).blob(),
	pairingCode: () => send<{ code: string; endsAtMs: number }>('POST', 'codes')
};

export type AccountApi = typeof account;

/** Everything about one building. */
export function buildingApi(building: string) {
	const at = (path: string) => `${building}/${path}`;
	return {
		profiles: () => get<Known[]>('profiles'),
		pictureUrl: (sha: string) => `${API}/pictures/${sha}`,
		snapshot: (since = 0) => get<Snapshot>(at(`snapshot?since=${since}`)),
		change: (batch: Batch) => send<BatchResult>('POST', at('changes'), batch),
		/** Newest first, up to `limit`, from before revision `before` on. */
		history: (of: { kind?: Kind; id?: string; before?: number; limit: number }) => {
			const query = Object.entries(of).map(([k, v]) => [k, String(v)]);
			return get<Change[]>(at(`history?${new URLSearchParams(query)}`));
		},
		clashes: () => get<Clash[]>(at('clashes')),
		settleClash: (n: number) => send('DELETE', at(`clashes/${n}`)),
		readings: () => get<Reading[]>(at('readings')),
		grids: () => get<Grid[]>(at('grids')),
		saveGrid: (floor: string, planRev: number, grid: Grid['grid']) =>
			send('PUT', at(`grids/${encodeURIComponent(floor)}`), { planRev, grid }),
		recordings: () => get<Recording[]>(at('recordings')),
		removeRecording: (id: string) => send('DELETE', at(`recordings/${id}`)),
		recordingUrl: (id: string) => `${API}/${at(`recordings/${id}/zip`)}`,
		photoUrl: (sha: string) => `${API}/${at(`photos/${sha}`)}`,
		putPhoto: (sha: string, photo: Blob) =>
			call('PUT', at(`photos/${sha}`), photo, photo.type).then((): void => undefined),
		live: () => {
			const url = new URL(`${API}/${at('live')}`, location.href);
			url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
			return new WebSocket(url);
		}
	};
}

export type BuildingApi = ReturnType<typeof buildingApi>;
