// The StatCounter snapshot (config/statcounter.json) of a newer complete month: the shares from the
// CSV behind the page's "Download Data" button, and each browser's stable major at the month's end.
import { z } from 'zod';
import { Snapshot } from '../config/support.ts';
import { json, request, text, type Net } from './net.ts';

/** The newest complete month before `now`: `2026-11` in December 2026. */
export function previousMonth(now: Date): string {
	const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
	return date.toISOString().slice(0, 7);
}

/** The first instant after a month, UTC. */
export function monthEnd(month: string): number {
	const [year, m] = month.split('-').map(Number);
	return Date.UTC(year, m, 1);
}

/**
 * The CSV the page's "Download Data" button serves (desktop browser versions in Italy, one month):
 * public, licensed CC BY-SA, and what the checked-in snapshot was taken from.
 */
export function statcounterCsvUrl(month: string): string {
	const compact = month.replace('-', '');
	const params = new URLSearchParams({
		device: 'Desktop',
		device_hidden: 'desktop',
		statType_hidden: 'browser_version',
		region_hidden: 'IT',
		granularity: 'monthly',
		statType: 'Browser Version',
		region: 'Italy',
		fromInt: compact,
		toInt: compact,
		fromMonthYear: month,
		toMonthYear: month,
		csv: '1'
	});
	return `https://gs.statcounter.com/chart.php?${params}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The shares in StatCounter's CSV, in its order, refused unless it is the month asked for, adds up
 * to about 100% and names Chrome, Firefox and Edge releases: anything else is not the download the
 * snapshot is made from, and the snapshot is left as it is.
 */
export function parseStatcounterCsv(csv: string, month: string): Record<string, number> {
	const [header, ...rows] = csv.trim().split(/\r?\n/);
	const [year, m] = month.split('-').map(Number);
	const expected = `"Browser Version","Market Share Perc. (${MONTHS[m - 1]} ${year})"`;
	if (header?.trim() !== expected) throw Error(`StatCounter's CSV starts ${JSON.stringify(header)}, not ${expected}`);
	const share: Record<string, number> = {};
	for (const row of rows) {
		const match = /^"((?:[^"]|"")*)",(\d+(?:\.\d+)?)$/.exec(row.trim());
		if (!match) throw Error(`StatCounter's CSV has a row that is not "label",share: ${row}`);
		share[match[1].replace(/""/g, '"')] = Number(match[2]);
	}
	const total = Object.values(share).reduce((a, b) => a + b, 0);
	if (Math.abs(total - 100) > 1.5) throw Error(`StatCounter's shares add up to ${total.toFixed(2)}%, not 100%`);
	for (const label of ['Chrome', 'Firefox', 'Edge'])
		if (!Object.keys(share).some((k) => new RegExp(`^${label} \\d+`).test(k)))
			throw Error(`StatCounter's CSV names no ${label} release`);
	return share;
}

/** The newest major released before `end` (ms), from each major's first release time. */
export function latestReleasedBy(released: ReadonlyMap<number, number>, end: number): number | undefined {
	let best: number | undefined;
	for (const [major, at] of released) if (at < end && (best === undefined || major > best)) best = major;
	return best;
}

/** Mozilla's product details (`{"161.0": "2026-11-24"}`): each Firefox major's release day. */
export function firefoxReleased(history: Record<string, string>): Map<number, number> {
	const out = new Map<number, number>();
	for (const [version, day] of Object.entries(history)) {
		const major = Number.parseInt(version, 10);
		const at = Date.parse(day + 'T00:00:00Z');
		if (major && !Number.isNaN(at)) out.set(major, Math.min(at, out.get(major) ?? Infinity));
	}
	return out;
}

/** Microsoft's package pool listing: when each Edge major's first Linux package appeared. */
export function edgeFirstSeen(listing: string): Map<number, number> {
	const out = new Map<number, number>();
	const pattern = /microsoft-edge-stable_(\d+)\.[\d.]+-\d+_amd64\.deb<\/a>\s+(\d{2})-(\w{3})-(\d{4}) (\d{2}):(\d{2})/g;
	for (const [, major, day, mon, year, hour, minute] of listing.matchAll(pattern)) {
		const month = MONTHS.indexOf(mon);
		if (month < 0) continue;
		const at = Date.UTC(Number(year), month, Number(day), Number(hour), Number(minute));
		out.set(Number(major), Math.min(at, out.get(Number(major)) ?? Infinity));
	}
	return out;
}

const Channels = z.object({ channels: z.record(z.string(), z.object({ version: z.string() })) });
const Milestones = z.object({ mstones: z.array(z.object({ stable_date: z.string().nullish() })) });
const FirefoxHistory = z.record(z.string(), z.string());

/** Chrome for Testing's current channels: `{ Stable: 159, Beta: 161 }`. */
export async function chromeChannels(net: Net): Promise<{ stable: number; beta: number }> {
	const { channels } = await json(
		net,
		'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions.json',
		Channels
	);
	const major = (channel: string) => {
		const found = Number.parseInt(channels[channel]?.version ?? '', 10);
		if (!found) throw Error(`Chrome for Testing names no ${channel} version`);
		return found;
	};
	return { stable: major('Stable'), beta: major('Beta') };
}

/**
 * Chrome's stable major at the end of a month: Chromium's schedule gives each milestone's stable
 * day (the early-stable rollout a week before is not counted, as StatCounter's month shows).
 */
async function chromeStableAt(net: Net, end: number): Promise<number> {
	const { stable } = await chromeChannels(net);
	for (let milestone = stable; milestone > stable - 12; milestone--) {
		const { mstones } = await json(
			net,
			`https://chromiumdash.appspot.com/fetch_milestone_schedule?mstone=${milestone}`,
			Milestones
		);
		const day = mstones[0]?.stable_date;
		if (day && Date.parse(day.replace(/Z?$/, 'Z')) < end) return milestone;
	}
	throw Error('Chromium\'s schedule names no stable milestone before the month ended');
}

async function stableAt(net: Net, month: string): Promise<Snapshot['stable']> {
	const end = monthEnd(month);
	const [chrome, firefox, msedge] = await Promise.all([
		chromeStableAt(net, end),
		json(net, 'https://product-details.mozilla.org/1.0/firefox_history_major_releases.json', FirefoxHistory).then(
			(history) => latestReleasedBy(firefoxReleased(history), end)
		),
		text(net, 'https://packages.microsoft.com/repos/edge/pool/main/m/microsoft-edge-stable/').then((listing) =>
			latestReleasedBy(edgeFirstSeen(listing), end)
		)
	]);
	if (!firefox) throw Error(`Mozilla's product details name no Firefox released before the end of ${month}`);
	if (!msedge) throw Error(`Microsoft's package pool has no Edge released before the end of ${month}`);
	return { chrome, firefox, msedge };
}

/**
 * The snapshot of a newer month, or undefined when the checked-in one is already the newest complete
 * month. Keeps the file's comment and provenance; the new snapshot is checked by support.ts' schema.
 */
export async function newerSnapshot(current: Snapshot, now: Date, net: Net): Promise<Snapshot | undefined> {
	const month = previousMonth(now);
	if (current.month >= month) return undefined;
	const response = await request(net, statcounterCsvUrl(month));
	if (!response.ok) throw Error(`StatCounter's CSV for ${month}: HTTP ${response.status}`);
	const share = parseStatcounterCsv(await response.text(), month);
	const stable = await stableAt(net, month);
	return Snapshot.parse({
		...(current.$comment ? { $comment: current.$comment } : {}),
		source: current.source,
		region: current.region,
		platform: current.platform,
		month,
		fetched: now.toISOString().slice(0, 10),
		stable,
		share
	});
}
