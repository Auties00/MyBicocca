import {
	API,
	type Announced,
	type AnnouncementChange,
	type AnnouncementImage,
	type AppCrashes,
	type Arrangement,
	type Batch,
	type BatchResult,
	type Change,
	type Clash,
	type Deed,
	type Device,
	type Edited,
	type ErrorBody,
	type Grid,
	type Kind,
	type Known,
	type Link,
	type Me,
	type Person,
	type Platform,
	type Present,
	type Profile,
	type PullPage,
	type Reading,
	type Recording,
	type ServiceReport,
	type Snapshot,
	type Tag,
	type Trail,
	type Usage,
	type UsedVersion,
	type WebError
} from '@mybicocca/lab-server/protocol';
import { tags } from '#lib/pulls/github.ts';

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
	/** Names and pictures: everyone's, or only one's own for those who see neither map nor people. */
	profiles: () => get<Known[]>('profiles'),
	pictureUrl: (sha: string) => `${API}/pictures/${sha}`,
	tags: () => get<Tag[]>('tags'),
	/** Makes a tag, or changes the one with its id for everyone who has it. */
	saveTag: ({ id, name, hue, rights }: Tag) => send('PUT', `tags/${id}`, { name, hue, rights }),
	deleteTag: (id: string) => send('DELETE', `tags/${id}`),
	/** Changes the order and the given people's tags together, or nothing. */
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

/** What other services know about the apps. */
export const app = {
	services: () => get<ServiceReport[]>('insights/services'),
	crashes: () => get<AppCrashes[]>('insights/crashes'),
	webErrors: () => get<WebError[]>('insights/web-errors'),
	/** Null for all platforms together. */
	usage: (platform: Platform | null) =>
		get<Usage>(`insights/usage${platform ? `?platform=${platform}` : ''}`),
	/** The code isn't in the address, where it could end up in logs and the history. */
	trail: (code: string) => send<Trail>('POST', 'support', { code }),
	announced: () => get<Announced>('announcements'),
	announce: (change: AnnouncementChange) => send<Announced>('PUT', 'announcements', change),
	/** Send an image before the text that shows it. */
	sendImage: async (image: Blob) =>
		(
			await call('POST', 'announcement-images', image, image.type)
		).json() as Promise<AnnouncementImage>,
	/** Of the Android app, the most used first. */
	usedVersions: () => get<UsedVersion[]>('announcement-versions'),
	/** Of the Android app, and some tags that aren't one. */
	builtVersions: tags
};

export type AppApi = typeof app;

/** What people did here, the newest first, as far as this person may hear of it. */
export const deeds = () => get<Deed[]>('deeds');

/** Where a pull request can be tried out, and what the CI found of its commit. */
export const pullPage = (pull: number, commit: string) =>
	get<PullPage>(`pulls/${pull}?commit=${commit}`);

/** Everything about one building. */
export function buildingApi(building: string) {
	const at = (path: string) => `${building}/${path}`;
	return {
		profiles: account.profiles,
		/** Who has the Lab open, and which phones are connected. */
		here: () => get<Present[]>(at('here')),
		/** Only the items of some kinds, without following later changes. */
		some: (...kinds: Kind[]) => get<Snapshot>(at(`snapshot?kinds=${kinds.join()}`)),
		/** Only the walls, for a small drawing: all lines together are four times as much. */
		walls: () => get<Snapshot>(at('snapshot?kinds=line&layer=walls')),
		snapshot: (since = 0) => get<Snapshot>(at(`snapshot?since=${since}`)),
		change: (batch: Batch) => send<BatchResult>('POST', at('changes'), batch),
		/** Newest first, up to `limit`, from before revision `before` on. */
		history: (of: { kind?: Kind; id?: string; before?: number; limit: number }) => {
			const query = Object.entries(of).map(([k, v]) => [k, String(v)]);
			return get<Change[]>(at(`history?${new URLSearchParams(query)}`));
		},
		/** Who changed how much, by day; the newest first. */
		edited: () => get<Edited[]>(at('edited')),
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
