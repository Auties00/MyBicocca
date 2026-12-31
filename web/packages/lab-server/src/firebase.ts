import { SignJWT, importPKCS8 } from 'jose';
import { imageUrl, listed, type Env } from './env.ts';
import {
	imageAt,
	readHtml,
	readText,
	whyNot,
	writeHtml,
	writeText,
	type Block,
	type ImageAddress
} from './html.ts';
import {
	MAX_ANNOUNCEMENT_TITLE,
	type Announced,
	type Announcement,
	type AnnouncementChange,
	type AppCrashes,
	type CrashIssue,
	type CrashReport,
	type Platform
} from './protocol.ts';
import { isRecord } from './schema.ts';
import { NOT_CONNECTED, SourceError, ask, keep } from './source.ts';

const MINUTE = 60_000;
const TOKENS = 'https://oauth2.googleapis.com/token';
const CRASHLYTICS = 'https://firebasecrashlytics.googleapis.com/v1alpha';
const REMOTE_CONFIG = 'https://firebaseremoteconfig.googleapis.com/v1';
/** Where the Android app looks for its announcement (AdminMessageRepositoryImpl.kt). */
const PARAMETER = 'admin_announcement';
const MAX_ISSUES = 25;
const MAX_ERRORS = 10;
const MAX_REPORTS = 20;
/** Reports are kept for 90 days, and asking for more is an error. */
const REPORT_DAYS = 89;
const MAX_TEXT = 300;

type Rec = Record<string, unknown>;
const record = (v: unknown): Rec => (isRecord(v) ? v : {});
const records = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord) : []);
const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
const number = (v: unknown) => Number(v) || 0;
const time = (v: unknown) => (typeof v === 'string' ? Date.parse(v) || null : null);

function keyOf(env: Env): { email: string; key: string; project: string } {
	if (!env.FIREBASE_KEY) throw new SourceError('Firebase is not connected yet', NOT_CONNECTED);
	let file: unknown;
	try {
		file = JSON.parse(env.FIREBASE_KEY);
	} catch {
		file = null;
	}
	const { client_email: email, private_key: key, project_id: project } = record(file);
	if (typeof email !== 'string' || typeof key !== 'string' || typeof project !== 'string')
		throw new SourceError("FIREBASE_KEY on the server isn't the file that Google gives");
	return { email, key, project };
}

/** Google trades a statement signed with the key for a token that is good for an hour. */
const token = (env: Env): Promise<string> => {
	const { email, key } = keyOf(env);
	return keep(`google ${email}`, 50 * MINUTE, async () => {
		let signed: string;
		try {
			signed = await new SignJWT({ scope: 'https://www.googleapis.com/auth/cloud-platform' })
				.setProtectedHeader({ alg: 'RS256' })
				.setIssuer(email)
				.setAudience(TOKENS)
				.setIssuedAt()
				.setExpirationTime('10m')
				.sign(await importPKCS8(key, 'RS256'));
		} catch {
			throw new SourceError("FIREBASE_KEY on the server isn't the file that Google gives");
		}
		const response = await ask(
			'Google',
			TOKENS,
			{
				method: 'POST',
				body: new URLSearchParams({
					grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
					assertion: signed
				})
			},
			{ 400: "Google doesn't accept the key on the server" }
		);
		const found = record(await response.json().catch(() => null)).access_token;
		if (typeof found !== 'string') throw new SourceError("Google's answer can't be read");
		return found;
	});
};

async function firebase(
	env: Env,
	url: string,
	init: RequestInit = {},
	refusals?: Partial<Record<number, string>>
): Promise<Response> {
	// Remote Config leaves out its ETag for whoever doesn't ask for compression.
	const headers = {
		Authorization: `Bearer ${await token(env)}`,
		'Accept-Encoding': 'gzip',
		...init.headers
	};
	const role = { 403: 'the key on the server lacks a role in Firebase' };
	return ask('Firebase', url, { ...init, headers }, { ...role, ...refusals });
}

/** An app's id is like "1:<number of the project>:android:<hash>". */
function appsOf(env: Env): { path: string; platform: Platform }[] {
	const apps = listed(env.FIREBASE_APPS).flatMap((id) => {
		const [, project, platform] = /^1:(\d+):(android|ios|web):[0-9a-f]+$/.exec(id) ?? [];
		return project
			? [{ path: `projects/${project}/apps/${id}`, platform: platform as Platform }]
			: [];
	});
	if (apps.length === 0) throw new SourceError('no app of Firebase is chosen yet', NOT_CONNECTED);
	return apps;
}

async function crashlytics(env: Env, path: string, query: [string, string][]): Promise<Rec> {
	const response = await firebase(env, `${CRASHLYTICS}/${path}?${new URLSearchParams(query)}`);
	const body: unknown = await response.json().catch(() => null);
	if (!isRecord(body)) throw new SourceError("Firebase's answer can't be read");
	return body;
}

const TYPES: Record<string, CrashIssue['type']> = { FATAL: 'crash', ANR: 'freeze' };
const typeOf = (v: unknown): CrashIssue['type'] => TYPES[text(v)] ?? 'error';
const SIGNALS: Record<string, CrashIssue['signals'][number]> = {
	SIGNAL_FRESH: 'new',
	SIGNAL_REGRESSED: 'back',
	SIGNAL_EARLY: 'early',
	SIGNAL_REPETITIVE: 'often'
};

function consoleUrl(v: unknown): string | null {
	const url = typeof v === 'string' ? URL.parse(v) : null;
	return url?.protocol === 'https:' && url.hostname === 'console.firebase.google.com'
		? url.href
		: null;
}

function toIssue(group: Rec): CrashIssue {
	const issue = record(group.issue);
	const [metrics] = records(group.metrics);
	return {
		id: text(issue.id),
		title: text(issue.title),
		subtitle: text(issue.subtitle),
		type: typeOf(issue.errorType),
		events: number(metrics?.eventsCount),
		installs: number(metrics?.impactedUsersCount),
		firstVersion: text(issue.firstSeenVersion),
		lastVersion: text(issue.lastSeenVersion),
		lastSeenAtMs: time(issue.lastSeenTime),
		signals: records(issue.signals).flatMap((s) => SIGNALS[text(s.signal)] ?? []),
		url: consoleUrl(issue.uri)
	};
}

/** What crashed in the last seven days, and what the apps reported though they went on. */
export const crashes = (env: Env): Promise<AppCrashes[]> =>
	keep('crashes', 5 * MINUTE, () => {
		keyOf(env);
		return Promise.all(
			appsOf(env).map(async ({ path, platform }): Promise<AppCrashes> => {
				const top = async (most: number, ...types: string[]) => {
					const report = await crashlytics(env, `${path}/reports/topIssues`, [
						['pageSize', String(most)],
						...types.map((t): [string, string] => ['filter.issue.errorTypes', t])
					]);
					return records(report.groups).map(toIssue);
				};
				const summary = async () => {
					const report = await crashlytics(env, `${path}/reports/appSummary`, []);
					const [metrics] = records(records(report.groups)[0]?.metrics);
					const { crashFreeUsersPercentage: installs, crashFreeSessionsPercentage: sessions } =
						metrics ?? {};
					return typeof installs === 'number' && typeof sessions === 'number'
						? { installs, sessions }
						: null;
				};
				const [crashFree, fatal, errors] = await Promise.all([
					// The list is worth showing without it.
					summary().catch((e: unknown) => {
						if (e instanceof SourceError) return null;
						throw e;
					}),
					top(MAX_ISSUES, 'FATAL', 'ANR'),
					top(MAX_ERRORS, 'NON_FATAL')
				]);
				return { platform, crashFree, issues: [...fatal, ...errors] };
			})
		);
	});

/** The crashes and errors that the install with this support code reported, the newest first. */
export async function reportsOf(env: Env, code: string): Promise<CrashReport[]> {
	keyOf(env);
	const found = await Promise.all(
		appsOf(env).map(async ({ path }) => {
			const { events } = await crashlytics(env, `${path}/events`, [
				['pageSize', String(MAX_REPORTS)],
				['filterExpression', `custom_keys.support_code = "${code}"`],
				[
					'filter.interval.startTime',
					new Date(Date.now() - REPORT_DAYS * 24 * 60 * MINUTE).toISOString()
				],
				['filter.interval.endTime', new Date().toISOString()],
				// Whatever else a report holds stays in Firebase.
				['readMask', 'eventTime,issue,issueTitle,issueSubtitle,version,device,operatingSystem']
			]);
			return records(events).map((e): CrashReport => {
				const [issue, device] = [record(e.issue), record(e.device)];
				return {
					atMs: time(e.eventTime) ?? 0,
					title: text(e.issueTitle) || text(issue.title),
					subtitle: text(e.issueSubtitle) || text(issue.subtitle),
					type: typeOf(issue.errorType),
					app: text(record(e.version).displayName),
					device: text(device.marketingName) || text(device.displayName),
					system: text(record(e.operatingSystem).displayName),
					url: consoleUrl(issue.uri)
				};
			});
		})
	);
	return found.flat().sort((a, b) => b.atMs - a.atMs);
}

/** The setting that holds the announcement, wherever it is among the others; and how to change it. */
function parameterIn(template: Rec): Rec | null {
	const groups = Object.values(record(template.parameterGroups)).map(record);
	const all = [template, ...groups].map((one) => record(one.parameters));
	const found = all.find((parameters) => isRecord(parameters[PARAMETER]));
	return found ? record(found[PARAMETER]) : null;
}

/** Only images of ours, or whoever has another site would see who reads the announcement. */
const ours =
	(env: Env): ImageAddress =>
	(src) => {
		const sha = imageAt(src);
		return sha && imageUrl(env, sha);
	};

/** Anything can have been typed in Firebase, so it isn't trusted either. */
function readAnnouncement(env: Env, value: unknown): Announcement | null {
	let stored: unknown;
	try {
		stored = JSON.parse(typeof value === 'string' ? value : '');
	} catch {
		return null;
	}
	const { id, title, message, html, show } = record(stored);
	if (typeof title !== 'string' || typeof message !== 'string') return null;
	// The app takes "true" for true as well, and shows nothing that has no id.
	const shown = String(show) === 'true' && (typeof id === 'string' || typeof id === 'number');
	const rich = typeof html === 'string' ? readHtml(html, ours(env)) : [];
	const blocks = rich.length > 0 ? rich : readText(message);
	return { id: String(id ?? ''), title, html: writeHtml(blocks), message, shown };
}

/** Values by condition, or one that an experiment or a rollout picks. */
const isSplit = (parameter: Rec | null) =>
	Object.keys(record(parameter?.conditionalValues)).length > 0 ||
	Object.keys(record(parameter?.defaultValue)).some(
		(k) => !['value', 'useInAppDefault'].includes(k)
	);

async function settings(env: Env): Promise<{ template: Rec; etag: string; url: string }> {
	const url = `${REMOTE_CONFIG}/projects/${encodeURIComponent(keyOf(env).project)}/remoteConfig`;
	const response = await firebase(env, url);
	const template: unknown = await response.json().catch(() => null);
	const etag = response.headers.get('ETag');
	if (!isRecord(template) || !etag) throw new SourceError("Firebase's answer can't be read");
	return { template, etag, url };
}

function announcedIn(env: Env, template: Rec, etag: string): Announced {
	const parameter = parameterIn(template);
	return {
		announcement: readAnnouncement(env, record(parameter?.defaultValue).value),
		version: etag,
		split: isSplit(parameter)
	};
}

export async function announced(env: Env): Promise<Announced> {
	const { template, etag } = await settings(env);
	return announcedIn(env, template, etag);
}

/** An AnnouncementChange that was read. */
export type Wanted =
	| { version: string; shown: true; title: string; blocks: Block[]; again: boolean }
	| Extract<AnnouncementChange, { shown: false }>;

const CHANGED = 'someone changed the settings in Firebase meanwhile';

/**
 * Changes only the announcement: all settings are sent back as they were, and Firebase refuses them if
 * they aren't the ones that this was made from.
 */
export async function announce(
	env: Env,
	change: Wanted
): Promise<{ before: Announcement | null; now: Announced }> {
	const { template, etag, url } = await settings(env);
	if (etag !== change.version) throw new SourceError(CHANGED, 409);
	const parameter = parameterIn(template);
	if (isSplit(parameter))
		throw new SourceError('Firebase has other texts for some students, so change it there', 409);
	const stored = record(parameter?.defaultValue).value;
	const before = readAnnouncement(env, stored);
	if (!change.shown && !before) throw new SourceError('there is no announcement to stop', 409);
	const next = change.shown
		? {
				show: true,
				id: change.again || !before?.id ? crypto.randomUUID() : before.id,
				title: change.title,
				// Released versions of the Android app read only this, and newer ones what comes after it.
				message: writeText(change.blocks),
				html: writeHtml(change.blocks)
			}
		: { ...record(JSON.parse(String(stored))), show: false };
	const value = { value: JSON.stringify(next) };
	if (parameter) parameter.defaultValue = value;
	else
		template.parameters = {
			...record(template.parameters),
			[PARAMETER]: { defaultValue: value, valueType: 'JSON' }
		};
	delete template.version;
	const put = (query: string) =>
		firebase(
			env,
			url + query,
			{
				method: 'PUT',
				headers: { 'Content-Type': 'application/json; charset=utf-8', 'If-Match': etag },
				body: JSON.stringify(template)
			},
			{ 400: 'Firebase refuses these settings', 409: CHANGED, 412: CHANGED }
		);
	await put('?validateOnly=true');
	const response = await put('');
	const after: unknown = await response.json().catch(() => null);
	const version = response.headers.get('ETag');
	// It is done, even if what it says about it can't be read.
	const now = isRecord(after) && version ? announcedIn(env, after, version) : await announced(env);
	return { before, now };
}

/** What is wrong with it, if it isn't one. */
export function parseChange(env: Env, v: unknown): Wanted | string {
	const missing = 'a title and a text are needed';
	if (!isRecord(v) || typeof v.version !== 'string' || !v.version) return missing;
	const { version, shown, again, html } = v;
	if (shown === false) return { version, shown };
	if (shown !== true || typeof again !== 'boolean') return missing;
	if (typeof v.title !== 'string' || typeof html !== 'string') return missing;
	const title = v.title.trim();
	if (!title) return missing;
	if (title.length > MAX_ANNOUNCEMENT_TITLE)
		return `the title has more than ${MAX_ANNOUNCEMENT_TITLE} letters`;
	const blocks = readHtml(html, ours(env));
	return whyNot(blocks) ?? { version, shown, title, blocks, again };
}
