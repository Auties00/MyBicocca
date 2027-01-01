import type { AppCrashes, ServiceReport, Tally, WebError } from '@mybicocca/lab-server/protocol';
import type { Figure } from '#lib/ui/figure.ts';
import { byHealth, everyDay, everyHour, isTrouble, sum } from './health.ts';
import {
	count,
	FAIR_SHARE,
	fineShare,
	percent,
	PLATFORM_NAMES,
	serviceName,
	shareColor
} from './words.ts';

/** `quiet`: nobody used the app lately, so nobody knows. */
export type Mood = 'good' | 'quiet' | 'bad';

/** All requests of an hour or a day. */
export interface Bar {
	at: Tally['at'];
	all: number;
	/** At least one service failed a lot: among all requests it could go unseen. */
	trouble: boolean;
}

export interface Overall {
	mood: Mood;
	title: string;
	detail: string;
	/** The oldest first. */
	bars: Bar[];
	/** What stands below the first and the last of them. */
	ends: readonly [string, string];
}

const HOURS = 24;
const DAYS = 30;

const short = new Intl.NumberFormat('en-GB', { notation: 'compact' });
/** "4,820 requests", "102k requests". */
const requests = (n: number) => (n < 10_000 ? count(n, 'request') : `${short.format(n)} requests`);

const together = (each: readonly Tally[][]): Bar[] =>
	(each[0] ?? []).map(({ at }, i) => {
		const then = each.map((tallies) => tallies[i]);
		return { at, all: sum(then).all, trouble: then.some(isTrouble) };
	});

/** How all services do, in a few words and one drawing. */
export function overall(reports: readonly ServiceReport[], now = Date.now()): Overall {
	const health = byHealth(reports, now);
	const ill = health.filter((h) => h.state.sinceMs !== null);
	const quiet = health.filter((h) => h.state.health === 'quiet');
	const hours = together(reports.map((r) => everyHour(r.hours, HOURS, now)));
	const day = {
		all: health.reduce((n, h) => n + h.day.all, 0),
		failed: health.reduce((n, h) => n + h.day.failed, 0)
	};
	const today = { bars: hours, ends: ['24 hours ago', 'now'] as const };
	const inDay = `${requests(day.all)} in 24 hours`;
	const failing = `${percent(day.failed, day.all)} failed`;

	if (ill.length > 0) {
		const names = ill.map((h) => serviceName(h.report.service));
		const [{ state }] = ill;
		const others = reports.length - ill.length;
		return {
			mood: 'bad',
			title:
				ill.length === 1
					? `${names[0]} failing (${percent(state.recent.failed, state.recent.all)})`
					: `${ill.length} services failing`,
			detail:
				ill.length === 1
					? `${inDay}${others > 0 ? `, no trouble with ${count(others, 'other service')}` : ''}`
					: new Intl.ListFormat('en-GB').format(names),
			...today
		};
	}
	if (quiet.length < health.length) {
		const unknown =
			quiet.length === 1 ? serviceName(quiet[0].report.service) : `${quiet.length} services`;
		return {
			mood: 'good',
			title: quiet.length === 0 ? 'All services working' : 'No trouble',
			detail: `${inDay}, ${failing}${quiet.length > 0 ? `. Nobody used ${unknown} lately` : ''}`,
			...today
		};
	}
	if (day.all > 0) {
		return { mood: 'quiet', title: 'Quiet now', detail: `${inDay}, ${failing}`, ...today };
	}
	const days = together(reports.map((r) => everyDay(r.days, DAYS, now)));
	const month = sum(reports.flatMap((r) => r.days));
	return {
		mood: 'quiet',
		title: 'Quiet today',
		detail:
			month.all > 0
				? `${requests(month.all)} in ${DAYS} days, ${percent(month.failed, month.all)} failed`
				: `No request in the last ${DAYS} days`,
		bars: days,
		ends: [`${DAYS} days ago`, 'today']
	};
}

/** The same for the top of their page: how many work, and how much failed. */
export function servicesInFigures(reports: readonly ServiceReport[], now = Date.now()): Figure[] {
	const health = byHealth(reports, now);
	const ill = health.filter((h) => h.state.sinceMs !== null).length;
	const quiet = health.filter((h) => h.state.health === 'quiet').length;
	const working = health.length - ill - quiet;
	const day = sum(health.map((h) => ({ ...h.report.hours[0], ...h.day })));
	return [
		ill > 0 && figure(ill, 'is failing', 'are failing', 'var(--danger)'),
		working > 0 && figure(working, 'works', 'work', ill > 0 ? undefined : 'var(--success)'),
		quiet > 0 && figure(quiet, 'not used lately'),
		day.all > 0 && {
			value: percent(day.failed, day.all),
			text: `of ${requests(day.all)} failed in 24 hours`
		}
	].filter((f) => f !== false);
}

const figure = (n: number, one: string, many = one, color?: string): Figure => ({
	value: n.toLocaleString('en-GB'),
	text: n === 1 ? one : many,
	color
});

/** What broke, by kind. What nobody could look up is left out, as it may not be zero. */
export function brokeInFigures(apps?: readonly AppCrashes[], web?: readonly WebError[]): Figure[] {
	const issues = apps?.flatMap((a) => a.issues).filter((i) => i.type !== 'error');
	const fresh = issues?.filter((i) => i.signals.some((s) => s === 'new' || s === 'back'));
	const times = (type: 'crash' | 'freeze') =>
		issues!.filter((i) => i.type === type).reduce((n, i) => n + i.events, 0);
	const parts = [
		issues && figure(times('crash'), 'crash', 'crashes'),
		issues && times('freeze') > 0 && figure(times('freeze'), 'freeze', 'freezes'),
		web &&
			figure(
				web.reduce((n, e) => n + e.times, 0),
				'web error',
				'web errors'
			),
		fresh && fresh.length > 0 && figure(fresh.length, 'new or back')
	];
	return parts.filter((p) => !!p);
}

/** "1 crash, 12 web errors". */
export const broke = (...found: Parameters<typeof brokeInFigures>) =>
	brokeInFigures(...found)
		.map(({ value, text }) => `${value} ${text}`)
		.join(', ');

/** The same for the top of the crashes, with the share that had none first. */
export function crashesInFigures(
	apps?: readonly AppCrashes[],
	web?: readonly WebError[]
): Figure[] {
	const worst = apps && worstShare(apps);
	return [
		...(worst
			? [
					{
						value: fineShare(worst.share),
						text: `of ${PLATFORM_NAMES[worst.platform]} installs had no crash`,
						color: shareColor(worst.share)
					}
				]
			: []),
		...brokeInFigures(apps, web)
	];
}

/** How the page about crashes looks. */
export function crashLook(apps?: readonly AppCrashes[]): 'good' | 'fair' | 'bad' | 'quiet' {
	const share = apps && worstShare(apps)?.share;
	return share === undefined
		? 'quiet'
		: share >= 100
			? 'good'
			: share >= FAIR_SHARE
				? 'fair'
				: 'bad';
}

/** The platform with the lowest share of installs that had no crash. */
export const worstShare = (apps: readonly AppCrashes[]) =>
	apps
		.flatMap(({ platform, crashFree }) =>
			crashFree ? [{ platform, share: crashFree.installs }] : []
		)
		.sort((a, b) => a.share - b.share)
		.at(0);
