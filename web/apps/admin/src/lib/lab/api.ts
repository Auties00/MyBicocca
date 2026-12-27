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
	type Person,
	type Profile,
	type Reading,
	type Recording,
	type Snapshot
} from '@mybicocca/lab-server/protocol';

export type Me = Actor & { buildings: string[] };

/** The server said no. `status` 0 means it couldn't be reached. */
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
		throw new ApiError(0, "Can't reach the server");
	}
	if (response.type === 'opaqueredirect') throw new ApiError(401, 'Your sign-in has expired');
	if (!response.ok) {
		const problem = (await response.json().catch(() => null)) as ErrorBody | null;
		throw new ApiError(response.status, problem?.error ?? `The server answered ${response.status}`);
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
export const devices = () => get<Device[]>('devices');
export const removeDevice = (id: string) => send('DELETE', `devices/${id}`);
export const people = () => get<Person[]>('people');
/** Changes the order and the given roles together, or nothing. */
export const arrange = (arrangement: Arrangement) => send('PUT', 'people', arrangement);
export const saveProfile = (profile: Profile) => send('PUT', 'profiles', profile);
/** Send a picture before the profile that names it. */
export const putPicture = (sha: string, picture: Blob) =>
	call('PUT', `pictures/${sha}`, picture, picture.type).then((): void => undefined);
/** A picture from another site, brought by the server. */
export const linkedPicture = async (url: string) =>
	(await call('POST', 'linked-picture', JSON.stringify({ url }), 'application/json')).blob();
export const pairingCode = () => send<{ code: string; endsAtMs: number }>('POST', 'codes');

/** Everything about one building. */
export function buildingApi(building: string) {
	const at = (path: string) => `${building}/${path}`;
	return {
		profiles: () => get<Profile[]>('profiles'),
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
