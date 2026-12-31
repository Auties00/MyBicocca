import type { Env } from './env.ts';
import {
	PLATFORMS,
	type Platform,
	type ServiceReport,
	type Step,
	type Tally,
	type Tried,
	type Usage,
	type WebError
} from './protocol.ts';
import { ask, keep, NOT_CONNECTED, SourceError } from './source.ts';
import { isRecord } from './schema.ts';

/*
 * The apps' usage data, in Workers Analytics Engine. common/telemetry/README.md tells what each
 * column holds. Busy installs are sampled: `_sample_interval` says how many entries a row stands for.
 */

const MINUTE = 60_000;
const TABLE = 'mybicocca_telemetry';
const MAX_STEPS = 500;
const MAX_WEB_ERRORS = 40;

/** In which column each attribute is, by its position among the blobs. */
const ATTRIBUTES = {
	outcome: 'blob5',
	source: 'blob6',
	service: 'blob7',
	career_pick: 'blob8',
	screen: 'blob9',
	feature: 'blob10',
	error_name: 'blob11',
	stack: 'blob12'
};

const lately = (n: number, unit: 'DAY' | 'HOUR') => `timestamp > NOW() - INTERVAL '${n}' ${unit}`;
const DAY = "formatDateTime(timestamp, '%Y-%m-%d', 'Europe/Rome')";
const COUNT = 'SUM(_sample_interval)';
const INSTALLS = 'count(DISTINCT index1)';

/** The ones that no student or connection is to blame for; `network` is a server that isn't reached. */
const FAULT = "blob5 IN ('unavailable', 'timeout', 'network', 'decode')";

/** The web names what it loads, like "esse3.transcript.getBookings"; the other apps name the service. */
const WEB_SERVICES = [
	['esse3', 'esse3'],
	['moodle', 'moodle'],
	['elearning', 'moodle'],
	['easystaff', 'easystaff'],
	['planning', 'planning'],
	['affluences', 'affluences'],
	['compass', 'compass'],
	['mensa', 'mensa'],
	['kaltura', 'kaltura']
];
const SERVICE = `if(blob2 = 'request', blob7, ${WEB_SERVICES.reduceRight(
	(others, [feature, service]) => `if(blob10 LIKE '${feature}.%', '${service}', ${others})`,
	"'none'"
)})`;
/** Those that the service got to see, or should have: our own relay stops `relay` ones before it. */
const REQUESTS = `blob1 = 'journey' AND (blob2 = 'request' OR (blob2 = 'data_load' AND blob6 = 'network'))
	AND blob5 NOT IN ('cancelled', 'offline', 'relay')`;

type Row = Record<string, unknown>;
/** Big numbers arrive as text. */
const number = (v: unknown) => Number(v) || 0;
const text = (v: unknown) => (typeof v === 'string' ? v : '');

async function rows(env: Env, sql: string): Promise<Row[]> {
	const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_ANALYTICS_TOKEN: token } = env;
	if (!account || !token)
		throw new SourceError('the usage data is not connected yet', NOT_CONNECTED);
	const response = await ask(
		'Cloudflare',
		`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/analytics_engine/sql`,
		{ method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: sql }
	);
	const body: unknown = await response.json().catch(() => null);
	if (!isRecord(body) || !Array.isArray(body.data))
		throw new SourceError("Cloudflare's answer can't be read");
	return body.data.filter(isRecord);
}

export const services = (env: Env): Promise<ServiceReport[]> =>
	keep('services', 4 * MINUTE, async () => {
		const tallies = async (bucket: string, since: string) => {
			const count = (which: string) =>
				rows(
					env,
					`SELECT ${bucket} AS bucket, ${SERVICE} AS service, ${COUNT} AS requests,
						${INSTALLS} AS installs
					FROM ${TABLE} WHERE ${since} AND ${which}
					GROUP BY bucket, service ORDER BY bucket`
				);
			const [all, failed] = await Promise.all([count(REQUESTS), count(`${REQUESTS} AND ${FAULT}`)]);
			return all.map((r) => {
				const bad = failed.find((f) => f.bucket === r.bucket && f.service === r.service);
				return {
					service: text(r.service),
					bucket: r.bucket,
					all: number(r.requests),
					installs: number(r.installs),
					failed: number(bad?.requests),
					hit: number(bad?.installs)
				};
			});
		};
		const [hours, days, times, faults] = await Promise.all([
			tallies("toUnixTimestamp(toStartOfInterval(timestamp, INTERVAL '1' HOUR))", lately(2, 'DAY')),
			tallies(DAY, lately(30, 'DAY')),
			rows(
				env,
				`SELECT ${SERVICE} AS service, quantileExactWeighted(0.5)(double1, _sample_interval) AS median
				FROM ${TABLE} WHERE ${lately(1, 'DAY')} AND ${REQUESTS} AND blob5 = 'ok' GROUP BY service`
			),
			rows(
				env,
				`SELECT ${SERVICE} AS service, blob5 AS outcome, ${COUNT} AS failed
				FROM ${TABLE} WHERE ${lately(1, 'DAY')} AND ${REQUESTS} AND ${FAULT}
				GROUP BY service, outcome ORDER BY failed DESC`
			)
		]);
		const names = new Set(days.map((r) => r.service));
		names.delete('none');
		names.delete('');
		return [...names].sort().map((service): ServiceReport => {
			const own = <T extends Row>(all: T[]) => all.filter((r) => r.service === service);
			const tally = (at: Tally['at'], r: (typeof days)[number]): Tally => ({
				at,
				all: r.all,
				failed: r.failed,
				installs: r.installs,
				hit: r.hit
			});
			const median = own(times)[0]?.median;
			return {
				service,
				hours: own(hours).map((r) => tally(number(r.bucket) * 1000, r)),
				days: own(days).map((r) => tally(text(r.bucket), r)),
				medianMs: median === undefined ? null : number(median),
				faults: own(faults).map((r) => ({ outcome: text(r.outcome), count: number(r.failed) }))
			};
		});
	});

const isPlatform = (v: unknown): v is Platform => PLATFORMS.includes(v as Platform);

/** `only` leaves out the other platforms, except from the installs per day. */
export const usage = (env: Env, only: Platform | null): Promise<Usage> =>
	keep(`usage ${only}`, 10 * MINUTE, async () => {
		const of = only ? `AND blob3 = '${only}'` : '';
		const WEEK = `if(${lately(7, 'DAY')}, 'now', 'before')`;
		const JOURNEYS = `blob1 = 'journey' AND blob2 NOT IN ('request', 'data_load') ${of}`;
		const installs = async (days: number) => {
			const [row] = await rows(
				env,
				`SELECT ${INSTALLS} AS installs FROM ${TABLE} WHERE ${lately(days, 'DAY')} ${of}`
			);
			return number(row?.installs);
		};
		const [perDay, day, week, month, versions, ends, speeds, screens] = await Promise.all([
			rows(
				env,
				`SELECT ${DAY} AS on_day, blob3 AS platform, ${INSTALLS} AS installs
				FROM ${TABLE} WHERE ${lately(30, 'DAY')} GROUP BY on_day, platform ORDER BY on_day`
			),
			installs(1),
			installs(7),
			installs(30),
			rows(
				env,
				`SELECT blob3 AS platform, blob4 AS app, ${INSTALLS} AS installs
				FROM ${TABLE} WHERE ${lately(7, 'DAY')} ${of}
				GROUP BY platform, app ORDER BY installs DESC LIMIT 12`
			),
			rows(
				env,
				`SELECT blob2 AS name, ${WEEK} AS span, blob5 AS outcome, ${COUNT} AS times
				FROM ${TABLE} WHERE ${lately(14, 'DAY')} AND ${JOURNEYS}
				GROUP BY name, span, outcome ORDER BY times DESC`
			),
			rows(
				env,
				`SELECT blob2 AS name, ${WEEK} AS span,
					quantileExactWeighted(0.5)(double1, _sample_interval) AS median,
					quantileExactWeighted(0.75)(double1, _sample_interval) AS slow
				FROM ${TABLE} WHERE ${lately(14, 'DAY')} AND ${JOURNEYS} AND blob5 = 'ok'
				GROUP BY name, span`
			),
			rows(
				env,
				`SELECT blob9 AS screen, ${COUNT} AS opened, ${INSTALLS} AS installs
				FROM ${TABLE} WHERE ${lately(7, 'DAY')} AND blob1 = 'event' AND blob2 = 'screen_view' ${of}
				GROUP BY screen ORDER BY opened DESC LIMIT 12`
			)
		]);
		const days = new Map<string, Usage['days'][number]>();
		for (const r of perDay) {
			const at = text(r.on_day);
			const one = days.get(at) ?? { day: at, android: 0, ios: 0, web: 0 };
			if (isPlatform(r.platform)) one[r.platform] = number(r.installs);
			days.set(at, one);
		}
		const tried = (name: string, when: string): Tried | null => {
			const mine = (r: Row) => r.name === name && r.span === when;
			const all = ends.filter(mine);
			if (all.length === 0) return null;
			const sum = (some: Row[]) => some.reduce((n, r) => n + number(r.times), 0);
			const speed = speeds.find(mine);
			return {
				times: sum(all),
				ok: sum(all.filter((r) => r.outcome === 'ok')),
				cancelled: sum(all.filter((r) => r.outcome === 'cancelled')),
				medianMs: speed ? number(speed.median) : null,
				slowMs: speed ? number(speed.slow) : null
			};
		};
		const names = [...new Set(ends.map((r) => text(r.name)))];
		return {
			days: [...days.values()],
			installs: { day, week, month },
			versions: versions.flatMap((r) =>
				isPlatform(r.platform)
					? [{ platform: r.platform, app: text(r.app), installs: number(r.installs) }]
					: []
			),
			journeys: names.flatMap((name) => {
				const now = tried(name, 'now');
				if (!now) return [];
				const fault = ends.find(
					(r) =>
						r.name === name && r.span === 'now' && r.outcome !== 'ok' && r.outcome !== 'cancelled'
				);
				return [
					{ name, ...now, before: tried(name, 'before'), fault: text(fault?.outcome) || null }
				];
			}),
			screens: screens.map((r) => ({
				screen: text(r.screen),
				opened: number(r.opened),
				installs: number(r.installs)
			}))
		};
	});

export const webErrors = (env: Env): Promise<WebError[]> =>
	keep('web errors', 5 * MINUTE, async () =>
		(
			await rows(
				env,
				`SELECT blob11 AS name, blob12 AS stack, ${COUNT} AS times, ${INSTALLS} AS installs,
					toUnixTimestamp(MAX(timestamp)) AS last_seen
				FROM ${TABLE} WHERE ${lately(7, 'DAY')} AND blob1 = 'event' AND blob2 = 'uncaught_error'
				GROUP BY name, stack ORDER BY installs DESC, times DESC LIMIT ${MAX_WEB_ERRORS}`
			)
		).map((r) => ({
			name: text(r.name),
			stack: text(r.stack),
			times: number(r.times),
			installs: number(r.installs),
			lastSeenAtMs: number(r.last_seen) * 1000
		}))
	);

/** `id` as `diagnosticId` gives it: it becomes part of the question. */
export async function steps(env: Env, id: string): Promise<{ list: Step[]; more: boolean }> {
	const columns = Object.entries(ATTRIBUTES).map(([name, blob]) => `${blob} AS ${name}`);
	const found = await rows(
		env,
		`SELECT timestamp, blob1 AS type, blob2 AS name, blob3 AS platform, blob4 AS app, double1 AS value,
			${columns.join(', ')}
		FROM ${TABLE} WHERE index1 = '${id}' ORDER BY timestamp DESC LIMIT ${MAX_STEPS + 1}`
	);
	return {
		more: found.length > MAX_STEPS,
		list: found.slice(0, MAX_STEPS).map((r) => ({
			atMs: Date.parse(`${text(r.timestamp).replace(' ', 'T')}Z`),
			type: text(r.type),
			name: text(r.name),
			platform: text(r.platform),
			app: text(r.app),
			value: number(r.value),
			about: Object.fromEntries(
				Object.keys(ATTRIBUTES).flatMap((key) => (text(r[key]) ? [[key, text(r[key])]] : []))
			)
		}))
	};
}
