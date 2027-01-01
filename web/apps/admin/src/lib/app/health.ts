import type { ServiceReport, Tally, Usage } from '@mybicocca/lab-server/protocol';

const HOUR = 3_600_000;
/** What is happening now is told by the hour that runs and the ones just before. */
const RECENT_HOURS = 2;
/** Fewer failures, or on fewer installs, could be one phone with a bad connection. */
const MIN_FAILED = 8;
const MIN_HIT = 3;
const TROUBLED = 0.2;
const DOWN = 0.5;

/** `quiet`: nobody asked it lately, so nobody knows. */
export type Health = 'down' | 'troubled' | 'works' | 'quiet';

export interface State {
	health: Health;
	/** Since which hour it has had trouble without a break. */
	sinceMs: number | null;
	recent: Omit<Tally, 'at' | 'installs' | 'hit'>;
}

export function sum(tallies: readonly Tally[]) {
	return {
		all: tallies.reduce((n, t) => n + t.all, 0),
		failed: tallies.reduce((n, t) => n + t.failed, 0)
	};
}

/** Whether so much failed, and for so many, that it isn't chance. */
export const isTrouble = ({ all, failed, hit }: Pick<Tally, 'all' | 'failed' | 'hit'>) =>
	failed >= MIN_FAILED && hit >= MIN_HIT && failed / all >= TROUBLED;

export function stateOf({ hours }: ServiceReport, now = Date.now()): State {
	const at = (t: Tally) => t.at as number;
	const lately = hours.filter((h) => at(h) > now - (RECENT_HOURS + 1) * HOUR);
	const recent = sum(lately);
	if (recent.all === 0) return { health: 'quiet', sinceMs: null, recent };
	const share = recent.failed / recent.all;
	const hit = Math.max(...lately.map((h) => h.hit));
	if (!isTrouble({ ...recent, hit })) return { health: 'works', sinceMs: null, recent };
	let sinceMs = now;
	for (const h of hours.toReversed()) {
		if (h.failed / h.all < TROUBLED) {
			// The hour that runs may have only just begun, or just got better.
			if (sinceMs === now) continue;
			break;
		}
		sinceMs = at(h);
	}
	return { health: share >= DOWN ? 'down' : 'troubled', sinceMs, recent };
}

const ORDER: Health[] = ['down', 'troubled', 'works', 'quiet'];

/** The worst first, then the ones used most. */
export const byHealth = (reports: readonly ServiceReport[], now = Date.now()) =>
	reports
		.map((report) => ({ report, state: stateOf(report, now), day: sum(lastDay(report, now)) }))
		.sort(
			(a, b) =>
				ORDER.indexOf(a.state.health) - ORDER.indexOf(b.state.health) || b.day.all - a.day.all
		);

export const lastDay = ({ hours }: ServiceReport, now = Date.now()) =>
	hours.filter((h) => (h.at as number) > now - 24 * HOUR);

/** One for each of the last hours, also those in which nobody asked. */
export function everyHour(hours: readonly Tally[], many: number, now = Date.now()): Tally[] {
	const last = Math.floor(now / HOUR) * HOUR;
	return Array.from({ length: many }, (_, i) => {
		const at = last - (many - 1 - i) * HOUR;
		return hours.find((h) => h.at === at) ?? { at, all: 0, failed: 0, installs: 0, hit: 0 };
	});
}

const rome = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' });

/** The last days in Rome, like "2026-12-31", the oldest first. */
export function lastDays(many: number, now = Date.now()): string[] {
	const [y, m, d] = rome.format(now).split('-').map(Number);
	return Array.from({ length: many }, (_, i) =>
		new Date(Date.UTC(y, m - 1, d - (many - 1 - i))).toISOString().slice(0, 10)
	);
}

export const everyDay = (days: readonly Tally[], many: number, now = Date.now()): Tally[] =>
	lastDays(many, now).map(
		(at) => days.find((d) => d.at === at) ?? { at, all: 0, failed: 0, installs: 0, hit: 0 }
	);

/**
 * How many installs were used on each of the last 29 days, also those without any, which the server
 * leaves out. Today has only begun, and would always look like a fall.
 */
export const usedPerDay = (days: Usage['days'], now = Date.now()): number[] =>
	lastDays(30, now)
		.slice(0, -1)
		.map((day) => {
			const d = days.find((d) => d.day === day);
			return d ? d.android + d.ios + d.web : 0;
		});
