import type { AppCrashes, ServiceReport, Tally, WebError } from '@mybicocca/lab-server/protocol';
import { byHealth, everyDay, everyHour, isTrouble, sum } from '#lib/app/health.ts';
import { count, percent, serviceName } from '#lib/app/words.ts';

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

/** "1 new crash, 12 web errors". What nobody could look up is left out, as it may not be zero. */
export function broke(apps?: readonly AppCrashes[], web?: readonly WebError[]): string {
	const issues = apps?.flatMap((a) => a.issues).filter((i) => i.type !== 'error');
	const fresh = issues?.filter((i) => i.signals.some((s) => s === 'new' || s === 'back'));
	const times = (type: 'crash' | 'freeze') =>
		issues!.filter((i) => i.type === type).reduce((n, i) => n + i.events, 0);
	const parts = [
		issues && count(times('crash'), 'crash', 'crashes'),
		issues && times('freeze') > 0 && count(times('freeze'), 'freeze'),
		web &&
			count(
				web.reduce((n, e) => n + e.times, 0),
				'web error'
			),
		fresh && fresh.length > 0 && `${fresh.length} new or back`
	];
	return parts.filter(Boolean).join(', ');
}

/** The platform with the lowest share of installs that had no crash. */
export const worstShare = (apps: readonly AppCrashes[]) =>
	apps
		.flatMap(({ platform, crashFree }) =>
			crashFree ? [{ platform, share: crashFree.installs }] : []
		)
		.sort((a, b) => a.share - b.share)
		.at(0);
