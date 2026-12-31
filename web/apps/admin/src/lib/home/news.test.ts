import type {
	AppCrashes,
	Clash,
	CrashIssue,
	Item,
	Person,
	Reading,
	ServiceReport
} from '@mybicocca/lab-server/protocol';
import { NO_RIGHTS } from '@mybicocca/lab-server/rights';
import { expect, test } from 'vitest';
import type { BuildingApi } from '#lib/api.ts';
import type { Pull, RunState } from '#lib/pulls/github.ts';
import { factsOf, wallsOf, type Facts } from './facts.ts';
import { newsOfCrashes, newsOfLab, newsOfPeople, newsOfPulls, newsOfServices } from './news.ts';

const DAY = 86_400_000;
const NOW = 100 * DAY;

const beacon = (id: string, fields: Partial<Item<'beacon'>['fields']> = {}) =>
	({
		kind: 'beacon',
		id,
		rev: 1,
		fields: {
			label: id,
			building: 'X',
			floor: '1',
			status: 'mounted',
			photo: 'p',
			wall: 'n',
			...fields
		}
	}) as Item<'beacon'>;

const facts = (rest: Partial<Facts>): Facts => ({
	building: 'X',
	floors: [],
	beacons: [],
	readings: new Map(),
	clashes: [],
	recordings: [],
	...rest
});

test('only what spoils the positioning is news, each kind once', () => {
	const reading = (id: string, battMv: number, seenAtMs = NOW): [string, Reading] => [
		id,
		{ beacon: id, battMv, tempC: 20, rssi: -60, seenAtMs }
	];
	const news = newsOfLab(
		facts({
			beacons: [
				beacon('B1'),
				beacon('B2'),
				beacon('B3', { photo: null }),
				beacon('B4'),
				beacon('B5', { status: 'missing' })
			],
			readings: new Map([
				reading('B1', 2100),
				reading('B2', 2000),
				reading('B3', 3000),
				reading('B4', 3000, NOW - 3 * DAY)
			]),
			clashes: [{ n: 1 } as Clash]
		})
	);
	expect(news.map((n) => [n.about, n.detail, n.hash])).toEqual([
		['battery', 'B1 and B2 in X', '#check'],
		['quiet', 'B4 in X', '#check'],
		['clash', 'See which value stays in X', '']
	]);
	expect(newsOfLab(facts({ beacons: [beacon('B3', { photo: null })] }))).toEqual([]);
});

const pull = (number: number, draft = false) => ({ number, draft, title: `T${number}` }) as Pull;
const runs = (states: Record<number, RunState>) => (p: Pull) =>
	p.number in states ? [{ name: 'CI', url: '', state: states[p.number] }] : undefined;

test('drafts may fail, but not wait for an approval', () => {
	const all = [pull(1), pull(2, true), pull(3, true), pull(4), pull(5)];
	const news = newsOfPulls(all, runs({ 1: 'failed', 2: 'failed', 3: 'waiting', 4: 'passed' }));
	expect(news.map((n) => [n.about, n.text, n.detail, n.hash])).toEqual([
		['pull', 'CI failed on #1', 'T1', '#pull-1'],
		['approval', "The checks of #3 wait for someone's approval", 'T3', '#pull-3']
	]);
});

test('many that fail are told together', () => {
	const all = [1, 2, 3, 4].map((n) => pull(n));
	const news = newsOfPulls(all, () => [{ name: 'CI', url: '', state: 'failed' }]);
	expect(news).toMatchObject([
		{ text: "4 pull requests don't pass their checks", detail: '#1, #2, #3 and #4' }
	]);
});

test('someone new without a tag is news for a week', () => {
	const person = (email: string, days: number | null, tags: string[] = []): Person => ({
		email,
		name: null,
		picture: null,
		logins: [email],
		tags,
		rights: NO_RIGHTS,
		admin: false,
		fixed: false,
		cameAtMs: days === null ? null : NOW - days * DAY,
		seenAtMs: NOW
	});
	const all = [person('a', 1), person('b', 1, ['viewer']), person('c', 9), person('d', null)];
	expect(newsOfPeople(all, NOW)).toMatchObject([{ text: "a can't open anything yet" }]);
	expect(newsOfPeople([...all, person('e', 2)], NOW)).toMatchObject([
		{ text: "2 new people can't open anything yet", detail: 'No tag: a and e' }
	]);
	expect(newsOfPeople(all.slice(1), NOW)).toEqual([]);
});

test('recordings are only asked for by those who may see them, and walls become paths', async () => {
	const api = {
		some: () => Promise.resolve({ items: [] }),
		readings: () => Promise.resolve([]),
		clashes: () => Promise.resolve([]),
		recordings: () => Promise.reject(new Error('403')),
		walls: () =>
			Promise.resolve({
				items: [
					{ kind: 'line', fields: { floor: '1', layer: 'walls', points: [0, 0, 1.23456, 2] } },
					{ kind: 'line', fields: { floor: '1', layer: 'walls', points: [3, 3, 4, 4] } }
				]
			})
	} as unknown as BuildingApi;
	expect((await factsOf('X', api, (area) => area !== 'recordings')).recordings).toBeNull();
	await expect(factsOf('X', api, () => true)).rejects.toThrow('403');
	expect([...(await wallsOf(api))]).toEqual([['1', 'M0 0 1.23 2M3 3 4 4']]);
});

test('a service in trouble is told with how bad it is', () => {
	const report = (service: string, failed: number): ServiceReport => ({
		service,
		hours: [{ at: NOW, all: 100, failed, installs: 40, hit: failed }],
		days: [],
		medianMs: null,
		faults: []
	});
	const news = newsOfServices([report('esse3', 1), report('mensa', 25), report('moodle', 80)], NOW);
	expect(news.map((n) => n.text)).toEqual(["Moodle mostly doesn't work", 'Mensa often fails']);
	expect(news[0]).toMatchObject({ page: '/(site)/app', hash: '#services' });
	expect(news[0].detail).toMatch(/^80% of the app's requests to it, since /);
});

test('only crashes that are new or back are news', () => {
	const issue = (title: string, more: Partial<CrashIssue>): CrashIssue => ({
		id: title,
		title,
		subtitle: '',
		type: 'crash',
		events: 9,
		installs: 1,
		firstVersion: '1',
		lastVersion: '1',
		lastSeenAtMs: null,
		signals: [],
		url: null,
		...more
	});
	const on = (...issues: CrashIssue[]): AppCrashes[] => [
		{ platform: 'android', crashFree: null, issues }
	];
	const known = [issue('old', {}), issue('handled', { type: 'error', signals: ['new'] })];
	expect(newsOfCrashes(on(...known))).toEqual([]);
	expect(newsOfCrashes(on(...known, issue('A.kt', { signals: ['new'] })))).toMatchObject([
		{ text: 'A new crash on Android', detail: 'A.kt, on 1 install' }
	]);
	expect(
		newsOfCrashes(on(issue('A', { signals: ['new'] }), issue('B', { signals: ['back'] })))
	).toMatchObject([{ text: '2 crashes on Android are new or back', detail: 'A and B' }]);
});
