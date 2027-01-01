import type {
	AppCrashes,
	CrashIssue,
	Tried,
	Usage,
	WebError
} from '@mybicocca/lab-server/protocol';
import type { Figure } from '#lib/ui/figure.ts';
import { percent, PLATFORM_NAMES } from './words.ts';

/** With fewer, a share says little. */
const ENOUGH = 20;
/** In points of a hundred; less is chance. */
const NOTABLE = 3;

type Journey = Usage['journeys'][number];

/** What someone cancelled neither worked nor failed. */
export const tried = (t: Tried) => t.times - t.cancelled;
export const failed = (t: Tried) => tried(t) - t.ok;

/** By how many points of a hundred it works better than in the week before; 0 if about the same. */
export function change({ before, ...now }: Journey): number {
	if (!before || tried(before) < ENOUGH || tried(now) < ENOUGH) return 0;
	const points = 100 * (now.ok / tried(now) - before.ok / tried(before));
	return Math.abs(points) < NOTABLE ? 0 : points;
}

/** What got worse, the most first; then what fails; then what always works, the most done first. */
export function byConcern(journeys: readonly Journey[]): Journey[] {
	const ranked = journeys.map((journey) => {
		const share = (100 * failed(journey)) / Math.max(1, tried(journey));
		const enough = tried(journey) >= ENOUGH;
		const points = change(journey);
		const [rank, bad] =
			points < 0
				? [0, -points]
				: enough && share >= 1
					? [1, share]
					: // One of three that failed is worth a look, but it may be chance.
						!enough && share > 0
						? [2, failed(journey)]
						: [3, 0];
		return { journey, rank, bad };
	});
	return ranked
		.sort((a, b) => a.rank - b.rank || b.bad - a.bad || b.journey.times - a.journey.times)
		.map((r) => r.journey);
}

/** How much of everything people tried worked, and how many actions got worse. */
export function actionsInFigures(journeys: readonly Journey[]): Figure[] {
	const all = journeys.reduce((n, j) => n + tried(j), 0);
	const ok = journeys.reduce((n, j) => n + j.ok, 0);
	const worse = journeys.filter((j) => change(j) < 0).length;
	return [
		...(all > 0 ? [{ value: percent(ok, all), text: 'of what people tried worked' }] : []),
		...(worse > 0
			? [{ value: worse.toLocaleString('en-GB'), text: 'got worse', color: 'var(--danger)' }]
			: [])
	];
}

/** Something that broke, in Firebase or in the web app. */
export interface Broken {
	id: string;
	title: string;
	where: string;
	type: CrashIssue['type'];
	/** That it is new or back; the rest only matters on its own page. */
	signal: 'new' | 'back' | undefined;
	times: number;
	lastSeenAtMs: number | null;
}

/** What broke for good, not what the app survived: the new first, then the latest. */
export function pressing(apps: readonly AppCrashes[], web: readonly WebError[]): Broken[] {
	const crashes = apps.flatMap(({ platform, issues }) =>
		issues
			.filter((i) => i.type !== 'error')
			.map((i) => ({
				id: `${platform} ${i.id}`,
				title: i.title,
				where: PLATFORM_NAMES[platform],
				type: i.type,
				signal: i.signals.find((s) => s === 'new' || s === 'back'),
				times: i.events,
				lastSeenAtMs: i.lastSeenAtMs
			}))
	);
	const errors = web.map((e, i) => ({
		id: `web ${i}`,
		title: e.name,
		where: PLATFORM_NAMES.web,
		type: 'crash' as const,
		signal: undefined,
		times: e.times,
		lastSeenAtMs: e.lastSeenAtMs
	}));
	return [...crashes, ...errors].sort(
		(a, b) =>
			Number(!!b.signal) - Number(!!a.signal) || (b.lastSeenAtMs ?? 0) - (a.lastSeenAtMs ?? 0)
	);
}
