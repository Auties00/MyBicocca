import type { Audience, VersionName } from './audience.ts';
import type { Area, Rights } from './rights.ts';

export type { Audience, VersionName } from './audience.ts';
export type { Area, Level, Rights } from './rights.ts';

/**
 * What the Lab server and its clients (the web Lab, the Lab phones and labtools) say to each other.
 * PROTOCOL.md explains it; `test/examples.json` holds one of each message.
 */

/** Positions are metres in the building's plan frame; floors are plan floor names ("1i", "T", "1"). */
export interface ItemFields {
	/** The drawing's extent and the floor's place in the stack; its id is the floor's name. */
	floor: { level: number; bounds: [number, number, number, number] };
	line: { floor: string; layer: LineLayer; points: number[] };
	/** Overrides the walkable areas worked out from the lines; later areas win over earlier ones. */
	area: { floor: string; use: AreaUse; points: number[]; order: number };
	room: { floor: string; number: string; name?: string | null; use: string; x: number; y: number };
	beacon: {
		label: string;
		code?: string | null;
		/** The ID it broadcasts (`ed:…`, `ib:…`). Two beacons can share one by mistake. */
		broadcastId?: string | null;
		otherIds?: string[] | null;
		mac?: string | null;
		building?: string | null;
		floor?: string | null;
		x?: number | null;
		y?: number | null;
		z?: number | null;
		wall?: string | null;
		place?: string | null;
		status: BeaconStatus;
		txPower?: number | null;
		intervalMs?: number | null;
		slots?: string[] | null;
		frames?: string[] | null;
		photo?: string | null;
		batteryResetAtMs?: number | null;
		createdAtMs?: number | null;
	};
	checkpoint: {
		name: string;
		floor: string;
		x: number;
		y: number;
		description?: string | null;
		temporary?: boolean | null;
		measured?: boolean | null;
	};
	/** `checkpoints` are checkpoint item ids, in walking order. */
	route: { name: string; checkpoints: string[] };
	phone: {
		name: string;
		model?: string | null;
		osVersion?: string | null;
		hasBaro?: boolean | null;
		hasGyro?: boolean | null;
		rtt?: boolean | null;
		notes?: string | null;
	};
}

export type Kind = keyof ItemFields;
export type LineLayer = 'walls' | 'openings' | 'stairs';
export type AreaUse = 'corridor' | 'room' | 'stairs' | 'lift' | 'blocked';
export type BeaconStatus = 'mounted' | 'spare' | 'missing' | 'broken' | 'excluded';

export interface Item<K extends Kind = Kind> {
	kind: K;
	id: string;
	/** The revision that last changed it. */
	rev: number;
	deleted?: true;
	fields: ItemFields[K];
}

export type AnyItem = { [K in Kind]: Item<K> }[Kind];

export type Edit =
	| { op: 'set'; kind: Kind; id: string; fields: Record<string, unknown> }
	| { op: 'delete'; kind: Kind; id: string };

/** Edits applied together or not at all. Sending the same `id` again changes nothing. */
export interface Batch {
	id: string;
	/** The newest revision the client had when it made the edits. */
	base: number;
	edits: Edit[];
}

/** One item before and after a batch. `before` is null if it didn't exist, `after` if it was deleted. */
export interface Change {
	rev: number;
	atMs: number;
	by: string;
	kind: Kind;
	id: string;
	before: Record<string, unknown> | null;
	after: Record<string, unknown> | null;
}

/** An edit that replaced a value someone else had set meanwhile. */
export interface Clash {
	n: number;
	rev: number;
	atMs: number;
	kind: Kind;
	id: string;
	/** Null when one side deleted the item. */
	field: string | null;
	lostValue: unknown;
	lostBy: string;
	keptValue: unknown;
	keptBy: string;
}

export interface Snapshot {
	building: string;
	rev: number;
	/** Deleted items appear only in a snapshot asked for with `since`. */
	items: AnyItem[];
}

export interface BatchResult {
	rev: number;
	/** True if this batch had been applied before. */
	repeated: boolean;
	changes: Change[];
	items: AnyItem[];
	clashes: Clash[];
}

/** What a phone last heard from a beacon. Kept out of the history. */
export interface Reading {
	beacon: string;
	battMv?: number | null;
	tempC?: number | null;
	rssi?: number | null;
	seenAtMs: number;
}

/** Walkable areas of one floor, worked out by the web Lab from the plan as of `planRev`. */
export interface Grid {
	floor: string;
	planRev: number;
	/** True once the plan has changed since. */
	stale: boolean;
	grid: { floor: number; x0: number; y0: number; cell: number; width: number; rows: string[] };
}

/** A recorded walk; its zip is kept beside it. */
export interface Recording {
	id: string;
	/** The session folder's name on the phone. */
	name: string;
	/** The revision of the building's data the walk was recorded with; null if unknown. */
	venueRev: number | null;
	size: number;
	/** Of the zip, in hex. */
	sha256: string;
	uploadedAtMs: number;
	uploadedBy: string;
	/** From its first sensor reading to its last; null if manifest.json doesn't tell. */
	durationMs: number | null;
	/** How many readings there are of each kind, by the names manifest.json has for them. */
	rows: Record<string, number>;
	/** From manifest.json: what was recorded, on which phone and when. */
	setup: Record<string, unknown>;
	phone: Record<string, unknown>;
	clock: Record<string, unknown>;
}

/** Sent after the zip, and again whenever the recording's details are edited on the phone. */
export interface RecordingInfo {
	name: string;
	venueRev: number | null;
	sha256: string;
	/** manifest.json as it is on the phone; newer than the one in the zip after an edit. */
	manifest: string;
}

export interface Actor {
	kind: 'person' | 'device';
	/** A person's main email, whichever they signed in with, or a device's id. */
	id: string;
	/** The email they signed in with, or a device's name. */
	name: string;
	rights: Rights;
}

/** A named set of rights to give to people, who may do whatever any of their tags allows. */
export interface Tag {
	/** Made by whoever creates it. */
	id: string;
	name: string;
	/** Of its colour, in degrees. */
	hue: number;
	rights: Rights;
}

/** The tag that everyone new gets, which therefore can't be deleted. */
export const NEW_PEOPLE_TAG = 'viewer';

/** How someone is shown to the others; the email stands in for a missing name. */
export interface Profile {
	/** Their main one. */
	email: string;
	name: string | null;
	/** The SHA-256 of their picture, a small square image. */
	picture: string | null;
}

export interface Known extends Profile {
	/** Every email they sign in with, the main one first. */
	logins: string[];
}

/** Someone who has signed in at least once. */
export interface Person extends Known {
	/** The ids of their tags, in the order of the tags. */
	tags: string[];
	/** What the tags allow together. */
	rights: Rights;
	/** They may do everything, also what comes later, and choose the other admins. */
	admin: boolean;
	/** One of their logins is in LAB_EDITORS, so they are an admin whatever anyone chooses here. */
	fixed: boolean;
	/** Null for someone who came before this was noted. */
	cameAtMs: number | null;
	seenAtMs: number;
}

/** Who is asking. A device has nothing but its rights. */
export interface Me extends Actor {
	buildings: string[];
	person?: Person;
	/** Those of `person`. */
	tags?: Tag[];
}

/** Puts people in the given order and changes what some may do, all or nothing. */
export interface Arrangement {
	/** Emails; anyone left out comes after these. Empty to leave the order as it is. */
	order: string[];
	/** All the tags that someone has from now on. Only admins send `admin`, which stays without it. */
	tags: { email: string; tags: string[]; admin?: boolean }[];
}

/** What the CI wrote for a pull request, next to its checks page. */
export interface PullPage {
	/** The page with every check and what they found; null if it has none. */
	page: string | null;
	/** Where it can be tried out. */
	links: {
		what: 'web' | 'web-demo' | 'android' | 'android-demo' | 'landing';
		url: string;
		/** Like "110 MiB", for files. */
		size?: string;
		/** The commit it was built from. */
		sha: string;
	}[];
	/** The rest is of the commit that was asked for. */
	parts: PullPart[];
	/** Null until all devices are done. */
	devices: {
		run: string;
		all: number;
		passed: number;
		failed: number;
		problems: { title: string; devices: number }[];
		/** Problems that are not in the list. */
		more: number;
	} | null;
	/** Screens without a screenshot yet. */
	missing: { android: string[]; web: string[] };
}

/** One part of the checks, once it is done. */
export interface PullPart {
	name: string;
	state: 'passed' | 'failed' | 'cancelled' | 'skipped';
	/** The page on GitHub of the workflow run it is a part of. */
	run: string;
	/** 0 if it has none or doesn't tell. */
	tests: number;
	failed: number;
	/** Why tests failed, the most common first; not all of them. */
	causes: { cause: string; count: number; test: string }[];
}

/** Makes a login one of someone's, along with any others linked to it, or a person of its own again. */
export interface Link {
	email: string;
	/** The main email of the person who gets it; null to unlink it. */
	person: string | null;
}

/** Where someone is on the map: the middle of what they see, and the key of the item they have open. */
export interface Spot {
	floor: string;
	x: number;
	y: number;
	/** Like "beacon b1". */
	item: string | null;
}

/** Someone with the Lab open, or a paired phone that is connected. */
export interface Present extends Pick<Actor, 'kind' | 'id' | 'name'> {
	/** Null while they aren't on the map; phones never say. */
	at: Spot | null;
}

/** What an open page tells the server about itself, whenever it changes. */
export interface PageMessage {
	type: 'at';
	at: Spot | null;
}

export interface Device {
	id: string;
	name: string;
	/** What it last said it is, such as "SM-G991B", or "computer"; null if it never said. */
	model: string | null;
	pairedBy: string;
	pairedAtMs: number;
	seenAtMs: number;
}

export type LiveMessage =
	/** `id` and `rights` are the listener's own, which may have changed while they were away. */
	| { type: 'hello'; rev: number; people: Present[]; id: string; rights: Rights }
	/** The same, whenever someone may have changed either. Without the map, the connection ends. */
	| { type: 'you'; id: string; rights: Rights }
	| { type: 'changes'; rev: number; batch: string; by: string; items: AnyItem[]; clashes: Clash[] }
	/** Too many items to send: ask for a snapshot since the last revision you have. */
	| { type: 'refresh'; rev: number }
	| { type: 'people'; people: Present[] }
	/** One person moved on the map. Only other people's pages hear it. */
	| { type: 'at'; id: string; at: Spot | null }
	/** Someone's name, picture, logins or place in the list changed. */
	| { type: 'profiles' }
	| { type: 'readings'; readings: Reading[] }
	| { type: 'grid'; floor: string }
	| { type: 'recordings' };

export interface ErrorBody {
	error: string;
	/** Which edit of the batch was refused. */
	edit?: number;
}

export interface Paired {
	token: string;
	device: Device;
}

export interface BackupFile {
	name: string;
	size: number;
	takenAtMs: number;
}

export const API = '/lab/api';
export const MAX_EDITS = 5000;
export const MAX_RECORDING_BYTES = 95 * 1024 * 1024;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PICTURE_BYTES = 200 * 1024;
export const MAX_NAME = 60;
export const MAX_TAG_NAME = 24;
export const MAX_TAGS = 40;

/** What a page shows of a source that may not answer: its answer, or why there is none. */
export type Answer<T> = { found: T } | { problem: string };

/** Requests of the apps to a service in an hour or a day. */
export interface Tally {
	/** When the hour started, in ms, or the day in Rome, like "2026-12-31". */
	at: number | string;
	all: number;
	/** Those that failed through no fault of whoever asked. */
	failed: number;
	/** How many installs sent them, and how many of these saw one fail. */
	installs: number;
	hit: number;
}

/** How one of the university's services has answered the apps. */
export interface ServiceReport {
	/** As the usage data names it, like "esse3". */
	service: string;
	/** Hours and days without requests are left out; the oldest first. */
	hours: Tally[];
	days: Tally[];
	/** Half of the answers of the last day took no longer; null if there were none. */
	medianMs: number | null;
	/** How requests failed in the last day, the most common first. */
	faults: { outcome: string; count: number }[];
}

export const PLATFORMS = ['android', 'ios', 'web'] as const;
export type Platform = (typeof PLATFORMS)[number];

/** How often something was done in seven days, and how it went. */
export interface Tried {
	times: number;
	ok: number;
	cancelled: number;
	/** Of those that worked: half took no longer, and three of four took no longer. */
	medianMs: number | null;
	slowMs: number | null;
}

/** What the installs that share usage data do; all but `days` and `installs` of the last seven days. */
export interface Usage {
	/** Installs that were used, by day in Rome; the oldest first. */
	days: ({ day: string } & Record<Platform, number>)[];
	/** Used in the last 24 hours, 7 days and 30 days. */
	installs: { day: number; week: number; month: number };
	versions: { platform: Platform; app: string; installs: number }[];
	journeys: ({ name: string } & Tried & {
			/** The same of the seven days before; null if nobody did it. */
			before: Tried | null;
			/** The most common way in which it failed. */
			fault: string | null;
		})[];
	screens: { screen: string; opened: number; installs: number }[];
}

export interface CrashIssue {
	id: string;
	title: string;
	subtitle: string;
	/** `error`: one that the app survived. */
	type: 'crash' | 'freeze' | 'error';
	events: number;
	installs: number;
	firstVersion: string;
	lastVersion: string;
	lastSeenAtMs: number | null;
	/** `new`: not seen before lately. `back`: it was closed. */
	signals: ('new' | 'back' | 'early' | 'often')[];
	/** Its page in Firebase; null if it gives none. */
	url: string | null;
}

/** The last seven days of one app, from Firebase. */
export interface AppCrashes {
	platform: Platform;
	/** How many of a hundred installs and sessions had no crash; null if Firebase doesn't tell. */
	crashFree: { installs: number; sessions: number } | null;
	issues: CrashIssue[];
}

/** An error in the web app that nothing caught, from the usage data. */
export interface WebError {
	name: string;
	/** Files, lines and columns only. */
	stack: string;
	times: number;
	installs: number;
	lastSeenAtMs: number;
}

/** The id behind a support code as someone may type it, or null: Crockford's base32 has no I, L, O, U. */
export function diagnosticId(code: string): string | null {
	const id = code
		.toUpperCase()
		.replaceAll(/[\s-]/g, '')
		.replaceAll('O', '0')
		.replaceAll(/[IL]/g, '1');
	return /^[0-9A-HJKMNP-TV-Z]{10}$/.test(id) ? id : null;
}

/** One thing that an install sent, by the names of the usage data. */
export interface Step {
	atMs: number;
	type: string;
	name: string;
	platform: string;
	app: string;
	/** A duration in ms, or a vital's value; 0 for an event. */
	value: number;
	/** Only what it carries: outcome, source, service, screen… */
	about: Record<string, string>;
}

export interface CrashReport {
	atMs: number;
	title: string;
	subtitle: string;
	type: CrashIssue['type'];
	app: string;
	device: string;
	system: string;
	url: string | null;
}

/** What the install with a support code sent, the newest first. */
export interface Trail {
	/** Like "ABCDE-12345". */
	code: string;
	steps: Answer<{ list: Step[]; more: boolean }>;
	crashes: Answer<CrashReport[]>;
}

/** What the apps show over everything else, once to everyone who hasn't closed it yet. */
export interface Announcement {
	/** The apps remember it once it is closed. */
	id: string;
	title: string;
	/** Only what `html.ts` knows. */
	html: string;
	/** The same as plain text: all that versions of the Android app without HTML can show. */
	message: string;
	shown: boolean;
}

/** What anyone may read at ANNOUNCEMENT, without signing in; null if nothing is shown now. */
export interface OpenAnnouncement {
	announcement: Pick<Announcement, 'id' | 'title' | 'html'> | null;
}

/** An image that was sent, for the `img` that shows it. */
export interface AnnouncementImage {
	src: string;
	width: number;
	height: number;
}

/** What some phones get. */
export interface Aimed {
	/** Null if a condition finds them that can only be changed in Firebase. */
	to: Audience | null;
	/** That condition, as Firebase names and writes it; null for everyone. */
	condition: { name: string; expression: string } | null;
	/** Null if there is none, or it can't be read. If it isn't shown, these phones see nothing at all. */
	announcement: Announcement | null;
	/** An experiment or a rollout picks what they get, so it can only be changed in Firebase. */
	picked: boolean;
	/** The name of a condition that comes first for all of these phones, so that none gets this. */
	behind: string | null;
}

export interface Announced {
	/** For whoever has nothing of their own below, and the only one that the web app shows. */
	everyone: Aimed;
	/** Only for some phones, instead of the one for everyone. If two fit, the first one counts. */
	others: Aimed[];
	/** What to send back with a change, so that it doesn't undo someone else's. */
	version: string;
}

/** A version of the Android app that was used lately. */
export interface UsedVersion {
	app: VersionName;
	installs: number;
}

export type AnnouncementChange =
	| {
			version: string;
			to: Audience;
			shown: true;
			title: string;
			html: string;
			/** Also to those who closed it before. */
			again: boolean;
	  }
	/** Stops showing it, whatever it says. Phones that had their own see the one for everyone again. */
	| { version: string; to: Audience; shown: false };

/** Something that someone did here, except on the map, which has its own history. */
export interface Deed {
	atMs: number;
	/** The login of whoever did it. */
	by: string;
	/** Only those who may see this area hear of it. */
	area: Area;
	what:
		| 'made-tag'
		| 'changed-tag'
		| 'deleted-tag'
		| 'gave-tags'
		| 'took-tags'
		| 'gave-admin'
		| 'took-admin'
		| 'linked'
		| 'unlinked'
		| 'paired'
		| 'removed-device'
		| 'deleted-recording'
		| 'announced'
		| 'changed-announcement'
		| 'ended-announcement'
		| 'looked-up';
	/** The name of the tag, device or recording, someone's email, or an announcement's title. */
	to: string;
	/**
	 * The names of the tags that were given or taken, the login that was linked, or the audience of an
	 * announcement; empty for everyone before there were others.
	 */
	detail: string;
}

/** What someone changed on the map in one day. */
export interface Edited {
	/** When they last did. */
	atMs: number;
	/** Their login, or a device's name. */
	by: string;
	kind: Kind;
	/** How many different things of that kind. */
	count: number;
}

export const MAX_ANNOUNCEMENT_TITLE = 80;
/** Letters that are read; links and what makes them bold don't count. */
export const MAX_ANNOUNCEMENT = 5000;
export const MAX_ANNOUNCEMENT_IMAGES = 10;
export const MAX_IMAGE_TEXT = 300;
export const MAX_IMAGE_BYTES = 1024 * 1024;
/** The longer side of an image. */
export const MAX_IMAGE_PX = 1600;

/** On the phones' host, open to everyone. */
export const ANNOUNCEMENT = '/announcement';
export const ANNOUNCEMENT_IMAGES = `${ANNOUNCEMENT}/images/`;
