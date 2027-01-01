import { readHtml, writeHtml, writeText } from '@mybicocca/lab-server/html';
import type {
	Aimed,
	Announced,
	Announcement,
	Audience,
	AppCrashes,
	Deed,
	Platform,
	ServiceReport,
	Step,
	Tally,
	Trail,
	Usage,
	WebError
} from '@mybicocca/lab-server/protocol';
import { inEditor } from '#lib/announcements/picture.ts';
import { ApiError, type AppApi } from '#lib/api.ts';
import { lastDays } from './health.ts';
import { insightsFrom, type Insights } from './source.svelte.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * `calm`: nothing is wrong; `quiet`: nobody used the apps today; `empty`: nobody uses them;
 * `closed`: no key; `broken`: no answer.
 */
export type DemoState = 'calm' | 'quiet' | 'empty' | 'closed' | 'broken';

/** Up and down the same way every time. */
const wave = (i: number, seed: number) => 0.5 + 0.5 * Math.sin(i * 1.7 + seed * 2.3);

function service(name: string, seed: number, share: number, ms: number, bad: boolean) {
	const hour = Math.floor(Date.now() / HOUR) * HOUR;
	const tally = (at: Tally['at'], size: number, i: number, failing: number): Tally => {
		const all = Math.round(size * share * (0.4 + wave(i, seed)));
		const failed = Math.round(all * failing);
		return { at, all, failed, installs: Math.ceil(all / 9), hit: Math.ceil(failed / 12) };
	};
	return {
		service: name,
		hours: Array.from({ length: 48 }, (_, i) =>
			tally(hour - (47 - i) * HOUR, 420, i, bad && i > 44 ? 0.62 : i % 13 === seed ? 0.09 : 0.004)
		),
		days: lastDays(30).map((day, i) =>
			tally(day, 6200, i, bad && i === 29 ? 0.12 : i % 9 === seed ? 0.06 : 0.006)
		),
		medianMs: ms,
		faults: bad
			? [
					{ outcome: 'unavailable', count: 212 },
					{ outcome: 'timeout', count: 68 }
				]
			: [{ outcome: 'timeout', count: 9 }]
	} satisfies ServiceReport;
}

const services = (calm: boolean): ServiceReport[] => [
	service('affluences', 2, 0.2, 180, false),
	service('easystaff', 4, 0.5, 610, !calm),
	service('esse3', 1, 1, 420, false),
	{ ...service('kaltura', 5, 0.05, 390, false), hours: [], medianMs: null, faults: [] },
	service('moodle', 3, 0.9, 260, false)
];

const crashes = (calm: boolean, free = calm ? 100 : 99.21): AppCrashes[] => [
	{
		platform: 'android',
		crashFree: { installs: free, sessions: free + (100 - free) * 0.8 },
		issues: calm
			? []
			: [
					{
						id: 'a1',
						title: 'CalendarViewModel.kt line 214',
						subtitle: 'java.lang.IllegalStateException - No lesson for this slot',
						type: 'crash',
						events: 41,
						installs: 17,
						firstVersion: '1.1.0 (1100)',
						lastVersion: '1.1.0 (1100)',
						lastSeenAtMs: Date.now() - 41 * MINUTE,
						signals: ['new', 'early'],
						url: null
					},
					{
						id: 'a2',
						title: 'libhwui.so',
						subtitle: 'Input dispatching timed out',
						type: 'freeze',
						events: 9,
						installs: 6,
						firstVersion: '1.0.2 (1020)',
						lastVersion: '1.1.0 (1100)',
						lastSeenAtMs: Date.now() - 9 * HOUR,
						signals: ['back'],
						url: null
					},
					{
						id: 'a3',
						title: 'MensaRepositoryImpl.kt line 88',
						subtitle: 'HandledErrorException - decode at mensa',
						type: 'error',
						events: 1204,
						installs: 31,
						firstVersion: '1.0.2 (1020)',
						lastVersion: '1.1.0 (1100)',
						lastSeenAtMs: Date.now() - 3 * MINUTE,
						signals: ['often'],
						url: null
					}
				]
	}
];

const webErrors = (calm: boolean): WebError[] =>
	calm
		? []
		: [
				{
					name: 'TypeError',
					stack: '/_app/immutable/chunks/exams.js:1:2045\n/_app/immutable/entry/app.js:4:120',
					times: 12,
					installs: 4,
					lastSeenAtMs: Date.now() - 2 * HOUR
				}
			];

function usage(only: Platform | null): Usage {
	const sizes = { android: 61, ios: 9, web: 27 };
	const part = only ? sizes[only] / 97 : 1;
	const journeys = (
		[
			['app_start', 1840, 0.997, 910, null, 0.996],
			['exam_book', 96, 0.93, 940, 'rejected', 0.99],
			['library_book', 71, 0.96, 700, 'timeout', 0.95],
			['mensa_order', 38, 0.74, 1300, 'decode', 0.98],
			['quiz_submit', 4, 1, 2600, null, 1]
		] as const
	).map(([name, times, works, medianMs, fault, before]) => {
		const all = Math.max(1, Math.round(times * part));
		return {
			name,
			times: all,
			ok: Math.round(all * works),
			cancelled: 0,
			medianMs,
			slowMs: Math.round(medianMs * 1.8),
			fault,
			before: {
				times: all,
				ok: Math.round(all * before),
				cancelled: 0,
				medianMs,
				slowMs: medianMs * 2
			}
		};
	});
	return {
		days: lastDays(30).map((day, i) => ({
			day,
			android: Math.round(28 + i * 0.8 + 9 * wave(i, 1)),
			ios: Math.round(i > 18 ? 3 + 5 * wave(i, 2) : 0),
			web: Math.round(14 + 7 * wave(i, 3))
		})),
		installs: {
			day: Math.round(71 * part),
			week: Math.round(97 * part),
			month: Math.round(140 * part)
		},
		versions: (
			[
				['android', '1.1.0', 48],
				['web', '1.6.1', 27],
				['android', '1.0.2', 13],
				['ios', '0.4.0', 9]
			] as const
		)
			.filter(([p]) => !only || p === only)
			.map(([platform, app, installs]) => ({ platform, app, installs })),
		journeys,
		screens: (
			[
				['calendar', 2210, 95],
				['services_exams', 640, 71],
				['library', 311, 40],
				['course_detail', 204, 52]
			] as const
		).map(([screen, opened, installs]) => ({
			screen,
			opened: Math.round(opened * part),
			installs: Math.round(installs * part)
		}))
	};
}

/** The code that the invented server knows. */
export const DEMO_CODE = 'DEM0C-0DE42';

function trail(code: string): Trail {
	const at = Date.now();
	const step = (
		ago: number,
		type: Step['type'],
		name: string,
		value: number,
		about: Step['about'] = {}
	): Step => ({ atMs: at - ago, type, name, platform: 'android', app: '1.1.0', value, about });
	const known = code === DEMO_CODE;
	return {
		code,
		steps: {
			found: {
				more: false,
				list: known
					? [
							step(4 * MINUTE, 'event', 'screen_view', 0, { screen: 'mensa' }),
							step(4 * MINUTE, 'journey', 'mensa_order', 1840, { outcome: 'decode' }),
							step(4 * MINUTE, 'event', 'handled_error', 0, {
								outcome: 'decode',
								service: 'compass',
								screen: 'mensa'
							}),
							step(5 * MINUTE, 'journey', 'request', 320, { service: 'compass', outcome: 'ok' }),
							step(5 * MINUTE, 'event', 'screen_view', 0, { screen: 'calendar' }),
							step(5 * MINUTE, 'journey', 'app_start', 820, { source: 'cache', outcome: 'ok' }),
							step(27 * HOUR, 'journey', 'exam_book', 900, { outcome: 'ok' }),
							step(27 * HOUR, 'event', 'screen_view', 0, { screen: 'services_exams' }),
							step(27 * HOUR, 'journey', 'request', 30_000, {
								service: 'esse3',
								outcome: 'timeout'
							}),
							step(27 * HOUR, 'journey', 'app_start', 1100, { source: 'network', outcome: 'ok' })
						]
					: []
			}
		},
		crashes: known
			? {
					found: [
						{
							atMs: at - 27 * HOUR,
							title: 'CalendarViewModel.kt line 214',
							subtitle: 'java.lang.IllegalStateException - No lesson for this slot',
							type: 'crash',
							app: '1.1.0 (1100)',
							device: 'Pixel 9',
							system: 'Android (16)',
							url: null
						}
					]
				}
			: { problem: 'Firebase answered 400' }
	};
}

interface DemoMore {
	announced?: Announced;
	/** Someone else changes it before this person can. */
	raced?: boolean;
	/** The share of installs without a crash. */
	crashFree?: number;
}

function announcement(title: string, html: string, shown = true): Announcement {
	const blocks = readHtml(html, inEditor);
	return { id: title, title, html: writeHtml(blocks), message: writeText(blocks), shown };
}

const aimed = (to: Audience | null, what: Announcement | null, more?: Partial<Aimed>): Aimed => ({
	to,
	condition: to === 'everyone' ? null : { name: String(to), expression: `app.version (${to})` },
	announcement: what,
	picked: false,
	behind: null,
	...more
});

export const DEMO_ANNOUNCED: Announced = {
	everyone: aimed(
		'everyone',
		announcement(
			'EasyStaff is down',
			"<p>The timetable <strong>can't be loaded</strong> this morning.</p><ul><li>What you saved before still shows.</li><li>Exams are not affected.</li></ul>"
		)
	),
	others: [],
	version: '1'
};

export const DEMO_SILENT: Announced = {
	everyone: aimed('everyone', null),
	others: [],
	version: '1'
};

/** Nothing for everyone, but a lot for some. */
export const DEMO_AIMED: Announced = {
	everyone: aimed(
		'everyone',
		announcement('Welcome back', '<p>Lessons start on Monday.</p>', false)
	),
	others: [
		aimed(
			'1.2.0-nightly.7',
			announcement('Please update by hand', '<p>This nightly can no longer update itself.</p>')
		),
		aimed(null, announcement('A small test', '<p>Do you like the new calendar?</p>'), {
			condition: { name: 'Half in Italy', expression: "device.country in ['IT'] && percent <= 50" }
		}),
		aimed('nightly', null, { picked: true }),
		aimed('1.1.0-nightly.3', announcement('An old one', '<p>Nobody gets this.</p>'), {
			behind: 'Nightly'
		}),
		aimed('release', announcement('Over', '<p>This is over.</p>', false))
	],
	version: '1'
};

export function demoApi(state?: DemoState, { announced, raced, crashFree }: DemoMore = {}): AppApi {
	let shown = announced ?? (state === 'empty' ? DEMO_SILENT : DEMO_ANNOUNCED);
	const soon = <T>(value: () => T) =>
		new Promise<T>((done, fail) =>
			setTimeout(() => {
				if (state === 'closed') fail(new ApiError(501, 'it is not connected yet'));
				else if (state === 'broken') fail(new ApiError(502, "Cloudflare didn't answer"));
				else done(value());
			}, 300)
		);
	const empty = state === 'empty';
	const quiet = state === 'quiet';
	const calm = state === 'calm' || quiet;
	/** The server leaves out the hours and days in which nobody asked. */
	const asleep = (s: ServiceReport) => ({ ...s, hours: [], days: s.days.slice(0, -2) });
	return {
		services: () => soon(() => (empty ? [] : quiet ? services(true).map(asleep) : services(calm))),
		crashes: () => soon(() => crashes(calm || empty, crashFree)),
		webErrors: () => soon(() => webErrors(calm || empty)),
		usage: (platform) =>
			soon(() => {
				const all = usage(platform);
				return quiet ? { ...all, days: all.days.filter((_, i) => i % 4 === 1) } : all;
			}),
		trail: (code) => soon(() => trail(code)),
		announced: () => soon(() => shown),
		announce: (change) =>
			soon(() => {
				if (raced || change.version !== shown.version)
					throw new ApiError(409, 'someone changed the settings in Firebase meanwhile');
				const { to } = change;
				const before = [shown.everyone, ...shown.others].find((one) => one.to === to);
				const next = aimed(
					to,
					change.shown
						? {
								...announcement(change.title, change.html),
								id:
									change.again || !before?.announcement
										? String(Date.now())
										: before.announcement.id
							}
						: before!.announcement && { ...before!.announcement, shown: false }
				);
				const { everyone, others } = shown;
				const rest = others.filter((one) => one.to !== to);
				shown = {
					everyone: to === 'everyone' ? next : everyone,
					others: to === 'everyone' || !change.shown ? rest : [next, ...rest],
					version: String(Number(shown.version) + 1)
				};
				return shown;
			}),
		sendImage: async (image) => {
			const { width, height } = await createImageBitmap(image);
			return soon(() => ({ src: URL.createObjectURL(image), width, height }));
		},
		usedVersions: () =>
			soon(() => [
				{ app: '1.1.0', installs: 812 },
				{ app: '1.2.0-nightly.7', installs: 41 },
				{ app: '1.0.2', installs: 23 }
			]),
		builtVersions: () =>
			soon(() => [
				'nightly',
				...Array.from({ length: 9 }, (_, i) => `1.2.0-nightly.${i + 1}`),
				...['1.1.0', '1.0.2', '1.0.1', '1.0.0']
			])
	};
}

export const demoInsights = (state?: DemoState, more?: DemoMore): Insights =>
	insightsFrom(demoApi(state, more));

/** What invented people did here. */
export const demoDeeds = (): Deed[] =>
	(
		[
			[0.1, 'editor@example.org', 'announcements', 'announced', 'EasyStaff is down', 'everyone'],
			[0.4, 'ada@example.org', 'announcements', 'ended-announcement', 'Over', 'nightly'],
			[0.6, 'ada@example.org', 'support', 'looked-up', '', ''],
			[3, 'editor@example.org', 'people', 'gave-tags', 'grace@example.org', 'Viewer, Walks'],
			[3.1, 'editor@example.org', 'people', 'made-tag', 'Walks', ''],
			[28, 'ada@example.org', 'phones', 'paired', 'Phone A', ''],
			[29, 'ada@example.org', 'recordings', 'deleted-recording', 'Hall, slow', ''],
			[52, 'editor@example.org', 'people', 'linked', 'ada@example.org', 'ada@home.example']
		] as const
	).map(([hours, by, area, what, to, detail]) => ({
		atMs: Date.now() - hours * HOUR,
		by,
		area,
		what,
		to,
		detail
	}));
