import type { AppCrashes, Person, ServiceReport } from '@mybicocca/lab-server/protocol';
import { byHealth } from '#lib/app/health.ts';
import { count, percent, PLATFORM_NAMES, serviceName } from '#lib/app/words.ts';
import { attention, isPressing, type Concern } from '#lib/lab/attention.ts';
import { titleOf } from '#lib/lab/items.ts';
import { stateOf, type Pull, type Run } from '#lib/pulls/github.ts';
import { inWords } from '#lib/pulls/words.ts';
import { clockTime, fullDate } from '#lib/when.ts';
import type { Facts } from './facts.ts';

/** Something that waits for a person, and where they can see to it. */
export interface News {
	about: Concern['what'] | 'clash' | 'service' | 'crash' | 'pull' | 'approval' | 'person';
	text: string;
	detail: string;
	page:
		'/lab' | '/(site)/app/services' | '/(site)/app/crashes' | '/(site)/pulls' | '/(site)/people';
	hash: string;
}

const WEEK_MS = 7 * 86_400_000;
/** More that fail are told together. */
const MAX_PULLS = 3;
const MAX_NAMES = 6;

/** "B1, B2 and 5 more". */
function some(names: readonly string[]): string {
	if (names.length <= MAX_NAMES) return new Intl.ListFormat('en-GB').format(names);
	return `${names.slice(0, MAX_NAMES).join(', ')} and ${names.length - MAX_NAMES} more`;
}

const PRESSING: [what: Concern['what'], text: (n: number) => string][] = [
	['doubled', (n) => `${n} beacons share an ID with another`],
	['battery', (n) => (n === 1 ? 'A beacon has a low battery' : `${n} beacons have a low battery`)],
	['quiet', (n) => (n === 1 ? 'A beacon went quiet' : `${n} beacons went quiet`)]
];

export function newsOfLab({ building, beacons, readings, clashes }: Facts): News[] {
	const entries = attention(beacons, readings);
	const news = PRESSING.flatMap(([what, text]): News[] => {
		const found = entries.filter((e) => e.concerns.some((c) => isPressing(c) && c.what === what));
		if (found.length === 0) return [];
		const detail = `${some(found.map((e) => titleOf(e.beacon)))} in ${building}`;
		return [{ about: what, text: text(found.length), detail, page: '/lab', hash: '#check' }];
	});
	if (clashes.length > 0)
		news.push({
			about: 'clash',
			text:
				clashes.length === 1
					? 'Two people changed the same thing'
					: `Two people changed the same thing, ${clashes.length} times`,
			detail: `See which value stays in ${building}`,
			page: '/lab',
			hash: ''
		});
	return news;
}

/** Drafts may fail: whoever works on them knows. */
export function newsOfPulls(
	pulls: readonly Pull[],
	runsOf: (pull: Pull) => readonly Run[] | undefined
): News[] {
	const inState = (state: Run['state']) =>
		pulls.filter((p) => {
			const runs = runsOf(p);
			return runs && stateOf(runs) === state;
		});
	const failing = inState('failed').filter((p) => !p.draft);
	const news =
		failing.length > MAX_PULLS
			? [
					{
						about: 'pull' as const,
						text: `${failing.length} pull requests don't pass their checks`,
						detail: some(failing.map((p) => `#${p.number}`)),
						page: '/(site)/pulls' as const,
						hash: ''
					}
				]
			: failing.map((p) => ({
					about: 'pull' as const,
					text: `${inWords(runsOf(p)!)} on #${p.number}`,
					detail: p.title,
					page: '/(site)/pulls' as const,
					hash: `#pull-${p.number}`
				}));
	return [
		...news,
		...inState('waiting').map((p) => ({
			about: 'approval' as const,
			text: `The checks of #${p.number} wait for someone's approval`,
			detail: p.title,
			page: '/(site)/pulls' as const,
			hash: `#pull-${p.number}`
		}))
	];
}

export const newsOfServices = (reports: readonly ServiceReport[], now = Date.now()): News[] =>
	byHealth(reports, now)
		.filter(({ state }) => state.health === 'down' || state.health === 'troubled')
		.map(({ report, state: { health, recent, sinceMs } }) => {
			const name = serviceName(report.service);
			const since = now - sinceMs! < 86_400_000 ? clockTime(sinceMs!) : fullDate(sinceMs!);
			return {
				about: 'service',
				text: health === 'down' ? `${name} mostly doesn't work` : `${name} often fails`,
				detail: `${percent(recent.failed, recent.all)} of the app's requests to it, since ${since}`,
				page: '/(site)/app/services',
				hash: ''
			};
		});

/** Only those that are new or came back: the rest was there yesterday. */
export const newsOfCrashes = (apps: readonly AppCrashes[]): News[] =>
	apps.flatMap(({ platform, issues }): News[] => {
		const fresh = issues.filter(
			(i) => i.type !== 'error' && i.signals.some((s) => s === 'new' || s === 'back')
		);
		if (fresh.length === 0) return [];
		const [first] = fresh;
		return [
			{
				about: 'crash',
				text:
					fresh.length === 1
						? `${first.signals.includes('new') ? 'A new crash' : 'A crash is back'} on ${PLATFORM_NAMES[platform]}`
						: `${fresh.length} crashes on ${PLATFORM_NAMES[platform]} are new or back`,
				detail:
					fresh.length === 1
						? `${first.title}, on ${count(first.installs, 'install')}`
						: some(fresh.map((i) => i.title)),
				page: '/(site)/app/crashes',
				hash: ''
			}
		];
	});

const nameOf = (p: Person) => p.name ?? p.email;

/** Who signed in for the first time within a week, the newest first. */
export const newcomers = (people: readonly Person[], now = Date.now()): Person[] =>
	people
		.filter((p) => p.cameAtMs !== null && now - p.cameAtMs < WEEK_MS)
		.sort((a, b) => b.cameAtMs! - a.cameAtMs!);

export function newsOfPeople(people: readonly Person[], now = Date.now()): News[] {
	const stuck = newcomers(people, now).filter((p) => !p.admin && p.tags.length === 0);
	if (stuck.length === 0) return [];
	return [
		{
			about: 'person',
			text:
				stuck.length === 1
					? `${nameOf(stuck[0])} can't open anything yet`
					: `${stuck.length} new people can't open anything yet`,
			detail:
				stuck.length === 1 ? 'They are new and have no tag' : `No tag: ${some(stuck.map(nameOf))}`,
			page: '/(site)/people',
			hash: ''
		}
	];
}
