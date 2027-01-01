import { generateKeyPairSync } from 'node:crypto';
import { jwtVerify } from 'jose';
import { Response, type Request } from 'miniflare';
import { Telemetry, type Entry } from './telemetry.ts';

const PROJECT = 'demo-project';
const APP = '1:1234567890:android:0123456789abcdef';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export interface Crash {
	id: string;
	title: string;
	subtitle: string;
	type: 'FATAL' | 'ANR' | 'NON_FATAL';
	events: number;
	installs: number;
	signals?: string[];
	/** The support codes of those who had it. */
	codes?: string[];
}

export type Service = 'usage' | 'token' | 'crashes' | 'settings';

const HOSTS: Record<string, Service | undefined> = {
	'api.cloudflare.com': 'usage',
	'oauth2.googleapis.com': 'token',
	'firebasecrashlytics.googleapis.com': 'crashes',
	'firebaseremoteconfig.googleapis.com': 'settings'
};

/**
 * Stands in for Cloudflare's and Google's interfaces, for the tests and the server on a developer's
 * computer: neither has a key, and neither may change what students see.
 */
export class Elsewhere {
	readonly #keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
	readonly #usage: Telemetry;
	readonly #crashes: readonly Crash[];
	/** What a service answers instead of what was asked for. */
	readonly broken = new Map<Service, Response>();
	/** Firebase's settings, and how often they were changed. */
	settings: Record<string, unknown> = {
		conditions: [{ name: 'half', expression: 'percent <= 50' }],
		parameters: { min_version: { defaultValue: { value: '3' }, valueType: 'NUMBER' } }
	};
	changes = 41;
	/** Every address that was asked. */
	readonly asked: string[] = [];

	constructor(entries: readonly Entry[], crashes: readonly Crash[]) {
		this.#usage = new Telemetry(entries);
		this.#crashes = crashes;
	}

	/** What makes the server ask them. */
	readonly bindings = {
		CLOUDFLARE_ACCOUNT_ID: 'demo-account',
		CLOUDFLARE_ANALYTICS_TOKEN: 'demo-token',
		FIREBASE_APPS: APP,
		FIREBASE_KEY: JSON.stringify({
			project_id: PROJECT,
			client_email: 'admin@demo-project.example.com',
			private_key: this.#keys.privateKey.export({ type: 'pkcs8', format: 'pem' })
		})
	};

	/** Null for an address that isn't theirs. */
	async answer(request: Request): Promise<Response | null> {
		const url = new URL(request.url);
		const service = HOSTS[url.hostname];
		if (!service) return null;
		this.asked.push(`${request.method} ${url.href}`);
		const broken = this.broken.get(service);
		if (broken) return broken.clone();
		const key = request.headers.get('Authorization');
		switch (service) {
			case 'usage':
				if (key !== 'Bearer demo-token') return new Response('bad token', { status: 401 });
				return Response.json(this.#usage.answer(await request.text()));
			case 'token':
				return this.#token(await request.text());
			case 'crashes':
				if (key !== 'Bearer google-token') return new Response('bad token', { status: 401 });
				return this.#crashReports(url);
			case 'settings':
				if (key !== 'Bearer google-token') return new Response('bad token', { status: 401 });
				return this.#change(request, url);
		}
	}

	async #token(form: string): Promise<Response> {
		const assertion = new URLSearchParams(form).get('assertion') ?? '';
		try {
			await jwtVerify(assertion, this.#keys.publicKey, {
				issuer: 'admin@demo-project.example.com',
				audience: 'https://oauth2.googleapis.com/token'
			});
			return Response.json({ access_token: 'google-token', expires_in: 3599 });
		} catch {
			return Response.json({ error: 'invalid_grant' }, { status: 400 });
		}
	}

	#crashReports({ pathname, searchParams }: URL): Response {
		const path = `/v1alpha/projects/1234567890/apps/${APP}`;
		const issue = (c: Crash) => ({
			id: c.id,
			title: c.title,
			subtitle: c.subtitle,
			errorType: c.type,
			firstSeenVersion: '1.0.2',
			lastSeenVersion: '1.1.0',
			lastSeenTime: new Date(Date.now() - c.events * MINUTE).toISOString(),
			signals: (c.signals ?? []).map((signal) => ({ signal })),
			uri: `https://console.firebase.google.com/project/${PROJECT}/crashlytics/app/android/issues/${c.id}`
		});
		switch (decodeURIComponent(pathname)) {
			case `${path}/reports/appSummary`:
				return Response.json({
					groups: [
						{ metrics: [{ crashFreeUsersPercentage: 99.21, crashFreeSessionsPercentage: 99.84 }] }
					]
				});
			case `${path}/reports/topIssues`: {
				const types = searchParams.getAll('filter.issue.errorTypes');
				return Response.json({
					groups: this.#crashes
						.filter((c) => types.includes(c.type))
						.slice(0, Number(searchParams.get('pageSize')))
						.map((c) => ({
							issue: issue(c),
							metrics: [{ eventsCount: String(c.events), impactedUsersCount: String(c.installs) }]
						}))
				});
			}
			case `${path}/events`: {
				const code = /^custom_keys\.support_code = "([^"]+)"$/.exec(
					searchParams.get('filterExpression') ?? ''
				)?.[1];
				return Response.json({
					events: this.#crashes
						.filter((c) => code && c.codes?.includes(code))
						.map((c) => ({
							eventTime: new Date(Date.now() - 7 * MINUTE).toISOString(),
							issue: issue(c),
							issueTitle: c.title,
							issueSubtitle: c.subtitle,
							version: { displayName: '1.1.0 (1100)' },
							device: { displayName: 'Google (Pixel 9)', marketingName: 'Pixel 9' },
							operatingSystem: { displayName: 'Android (16)' }
						}))
				});
			}
			default:
				return Response.json({ error: { message: 'no such report' } }, { status: 404 });
		}
	}

	async #change(request: Request, url: URL): Promise<Response> {
		if (url.pathname !== `/v1/projects/${PROJECT}/remoteConfig`)
			return new Response('nothing here', { status: 404 });
		const answer = () =>
			Response.json(
				{ ...this.settings, version: { versionNumber: String(this.changes) } },
				// Like the real one, which forgets it otherwise.
				request.headers.get('Accept-Encoding') === 'gzip'
					? { headers: { ETag: `etag-${this.changes}` } }
					: {}
			);
		if (request.method === 'GET') return answer();
		if (request.headers.get('If-Match') !== `etag-${this.changes}`)
			return Response.json({ error: { status: 'ABORTED' } }, { status: 409 });
		const settings = (await request.json()) as Record<string, unknown>;
		if (url.searchParams.get('validateOnly') === 'true') return Response.json(settings);
		this.settings = settings;
		this.changes++;
		return answer();
	}
}

/** The same numbers every time, from 0 to 1. */
function chance(seed: number): () => number {
	return () => {
		seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
		return seed / 2_147_483_648;
	};
}

const SERVICES: [name: string, share: number, ms: number][] = [
	['esse3', 0.34, 420],
	['moodle', 0.3, 260],
	['easystaff', 0.12, 610],
	['affluences', 0.08, 180],
	['moodle_web', 0.06, 700],
	['mensa', 0.05, 340],
	['planning', 0.03, 520],
	['kaltura', 0.02, 390]
];
const ACTIONS: [name: string, share: number, ms: number, fails: number][] = [
	['exam_book', 0.3, 900, 0.03],
	['presence_mark', 0.24, 700, 0.09],
	['library_book', 0.2, 650, 0.05],
	['assignment_submit', 0.12, 2400, 0.02],
	['mensa_order', 0.08, 1100, 0.18],
	['appointment_book', 0.06, 1300, 0.04]
];
const SCREENS = ['calendar', 'registry', 'exams', 'transcript', 'library', 'mensa', 'courses'];
/** The invented install to look up. */
export const DEMO_CODE = 'DEM0C-0DE42';

/** A month of an invented app: EasyStaff has trouble right now, and mensa orders often fail. */
export function demoUsage(now = Date.now()): Entry[] {
	const next = chance(7);
	const pick = <T extends readonly [string, number, ...unknown[]]>(all: readonly T[]): T => {
		let left = next();
		return all.find(([, share]) => (left -= share) < 0) ?? all[0];
	};
	const entries: Entry[] = [];
	const installs = Array.from({ length: 70 }, (_, i) => {
		const platform = i % 7 === 6 ? 'ios' : i % 3 === 2 ? 'web' : 'android';
		return {
			id: i === 0 ? DEMO_CODE.replace('-', '') : `DEM0${String(i).padStart(6, '0')}`,
			platform,
			app:
				platform === 'android'
					? ['1.0.2', '1.1.0', '1.1.0', '1.2.0-nightly.7'][i % 4]
					: platform === 'ios'
						? '0.4.0'
						: '1.6.1',
			since: 30 - (i % 30) * 0.8,
			often: 0.35 + next() * 0.6
		};
	});
	for (let day = 30; day >= 0; day--)
		for (const { id, platform, app, since, often } of installs) {
			if (day > since || next() > often) continue;
			let atMs = now - day * DAY - next() * (day === 0 ? 3 * 60 * MINUTE : 14 * 60 * MINUTE);
			const add = (type: string, name: string, value: number, about: Partial<Entry> = {}) => {
				atMs = Math.min(now - 1000, atMs + 400 + next() * 20_000);
				entries.push({ atMs, id, type, name, platform, app, value: Math.round(value), ...about });
			};
			add('journey', 'app_start', 600 + next() * 900, { source: 'cache', outcome: 'ok' });
			for (let n = 0; n < 3 + next() * 6; n++) {
				const screen = SCREENS[Math.floor(next() * next() * SCREENS.length)];
				add('event', 'screen_view', 0, { screen });
				for (let r = 0; r < 3; r++) {
					const [service, , ms] = pick(SERVICES);
					const troubled = service === 'easystaff' && now - atMs < 90 * MINUTE;
					const outcome =
						next() < (troubled ? 0.7 : 0.015) ? (next() < 0.7 ? 'unavailable' : 'timeout') : 'ok';
					const took = ms * (0.6 + next()) * (outcome === 'timeout' ? 30 : 1);
					if (platform === 'web')
						add('journey', 'data_load', took, {
							feature: `${service === 'moodle_web' ? 'moodle' : service}.demo.load`,
							source: 'network',
							outcome
						});
					else add('journey', 'request', took, { service, outcome });
				}
				add('journey', 'screen_content', 200 + next() * 700, {
					screen,
					source: 'network',
					outcome: 'ok'
				});
			}
			if (next() < 0.3) {
				const [name, , ms, fails] = pick(ACTIONS);
				const outcome = next() < fails ? 'rejected' : next() < 0.04 ? 'cancelled' : 'ok';
				add('journey', name, ms * (0.7 + next()), { outcome });
				if (outcome === 'rejected')
					add('event', 'handled_error', 0, { outcome, service: 'mensa', screen: 'mensa' });
			}
			if (platform === 'web' && next() < 0.05)
				add('event', 'uncaught_error', 0, {
					error_name: 'TypeError',
					screen: 'exams',
					stack: '/_app/immutable/chunks/demo.js:1:20'
				});
		}
	return entries;
}

export const DEMO_CRASHES: Crash[] = [
	{
		id: 'a1',
		title: 'CalendarViewModel.kt line 214',
		subtitle: 'java.lang.IllegalStateException - No lesson for this slot',
		type: 'FATAL',
		events: 41,
		installs: 17,
		signals: ['SIGNAL_FRESH'],
		codes: [DEMO_CODE]
	},
	{
		id: 'a2',
		title: 'libhwui.so',
		subtitle: 'Input dispatching timed out',
		type: 'ANR',
		events: 9,
		installs: 6,
		signals: ['SIGNAL_REGRESSED']
	},
	{
		id: 'a3',
		title: 'MensaRepositoryImpl.kt line 88',
		subtitle: 'HandledErrorException - decode at mensa',
		type: 'NON_FATAL',
		events: 120,
		installs: 31
	}
];

/** Made like the real ones: nothing for everyone, and one that is live for a single old nightly. */
function demoSettings(): Record<string, unknown> {
	const phones = (how: string) => `app.id == '${APP}' && app.version.${how}`;
	const text = (show: boolean, title: string, message: string) => ({
		value: JSON.stringify({ show, id: title, title, message })
	});
	return {
		conditions: [
			{ name: 'Nightly', expression: phones("contains(['nightly'])"), tagColor: 'INDIGO' },
			{ name: 'Release', expression: phones("notContains(['nightly'])"), tagColor: 'GREEN' },
			{ name: 'Stuck nightly', expression: phones("exactlyMatches(['1.0.0-nightly.12'])") }
		],
		parameters: { min_version: { defaultValue: { value: '3' }, valueType: 'NUMBER' } },
		parameterGroups: {
			Active: {
				parameters: {
					admin_announcement: {
						defaultValue: { useInAppDefault: true },
						conditionalValues: {
							'Stuck nightly': text(
								true,
								'Please update by hand',
								'This nightly can no longer update itself.\n\nDownload the newest one from our page.'
							)
						},
						valueType: 'JSON'
					}
				}
			},
			Archived: {
				parameters: {
					admin_announcement1: {
						defaultValue: { useInAppDefault: true },
						conditionalValues: { Nightly: text(true, 'Welcome', 'Thanks for trying nightlies.') },
						valueType: 'JSON'
					}
				}
			}
		}
	};
}

export function demoElsewhere(): Elsewhere {
	const elsewhere = new Elsewhere(demoUsage(), DEMO_CRASHES);
	elsewhere.settings = demoSettings();
	return elsewhere;
}
