import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { type Job, type Target, targets } from './matrix.ts';
import type { ReportData, Scenario } from './report.ts';
import { difference, NOTICEABLE } from './visual.ts';

// Puts each run's film on R2 and writes the pull request's comment: a table per platform, with what
// failed under it. Usage: node publish.ts <folder of downloaded reports>. Without R2_BUCKET it
// uploads nothing and only writes comment.md.
export const MARKER = '<!-- mybicocca-web-compatibility -->';
const LIMIT = 64000;
const run = promisify(execFile);

/** A device's `report.json` as `collect` reads it back, with where its film is. */
export interface Collected extends Omit<ReportData, 'target' | 'died'> {
	target?: string;
	/** Whether this attempt's browser died, so that the job ran it again. */
	died?: boolean;
	/** What the dying browser last said, as the device saved it. */
	cause?: string;
	video?: string;
}

/** A failed check, with `at` as the film's clock and `ms` as milliseconds into the run. */
export interface Failure extends Omit<Scenario, 'at' | 'ms'> {
	at: string;
	ms: number;
}

export type RowStatus = 'passed' | 'failed' | 'broken' | 'cancelled' | 'not run';

/** One line of the comment's tables: a device, or a job that left no report. */
export interface Row {
	target: Target;
	device: string;
	browser: string;
	ok: boolean;
	status: RowStatus;
	state: string;
	passed: number;
	failed: Failure[];
	time: string;
	log?: string;
	/** The film on disk. */
	file?: string;
	/** The film's address, once uploaded. */
	video?: string;
	/** Where the film is uploaded to. */
	key?: string;
	died?: boolean;
	cause?: string;
}

/** What `compare` needs of a target. */
export interface Pictured {
	id: string;
	browser?: string;
	pictures?: boolean;
}

/** A page that no longer looks like its reference. */
export interface Change {
	target: Pictured;
	name: string;
	file: string;
	share: number;
	picture?: Buffer;
}

export interface Appearance {
	known: number;
	changed: Change[];
}

interface Upload {
	key: string;
	file: string;
	type: string;
}

const PLATFORMS: [string, (t: Target) => boolean][] = [
	['Windows', (t) => t.kind === 'desktop' && t.runner.startsWith('windows')],
	['macOS', (t) => t.kind === 'desktop' && t.runner.startsWith('macos')],
	['Linux', (t) => t.kind === 'desktop' && t.runner.startsWith('ubuntu')],
	['Older browsers', (t) => t.kind === 'old'],
	['Other browsers', (t) => t.kind === 'other'],
	['iPhone', (t) => t.kind === 'ios' && t.family === 'phone'],
	['iPad', (t) => t.kind === 'ios' && t.family === 'tablet'],
	['Android phones', (t) => t.kind === 'android' && t.family === 'phone'],
	['Android tablets', (t) => t.kind === 'android' && t.family === 'tablet'],
	['Android foldables', (t) => t.kind === 'android' && t.family === 'foldable'],
	['Every width from 320 to 3840 px', (t) => t.kind === 'sweep']
];

/** One entry per device: a phone job runs several, each in a folder of its own. */
export function collect(folder: string, target: Pick<Target, 'id'>): Collected[] {
	const home = join(folder, 'report-' + target.id);
	if (!existsSync(home)) return [];
	const found: Collected[] = [];
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (entry.name === 'report.json') {
				const video = join(dir, 'video.mp4');
				const data = JSON.parse(readFileSync(path, 'utf8'));
				found.push({
					...data,
					died: /-died\b/.test(dir.slice(home.length)),
					cause: typeof data.died === 'string' ? data.died : undefined,
					video: existsSync(video) && statSync(video).size > 1000 ? video : undefined
				});
			}
		}
	};
	walk(home);
	return found.sort((a, b) => a.started - b.started);
}

const cell = (text: string | undefined) =>
	String(text ?? '')
		.replace(/[|\r\n]+/g, ' ')
		.replace(/</g, '&lt;');
const minutes = (r: Collected) =>
	r.ended ? Math.max(1, Math.round((r.ended - r.started) / 60000)) + ' min' : '';

const SYSTEMS: Record<string, string> = {
	'windows-2022': 'Windows Server 2022',
	'windows-2025': 'Windows Server 2025',
	'windows-11-arm': 'Windows 11 on Arm',
	'ubuntu-22.04': 'Ubuntu 22.04',
	'ubuntu-24.04': 'Ubuntu 24.04',
	'ubuntu-26.04': 'Ubuntu 26.04',
	'macos-15': 'macOS 15',
	'macos-26': 'macOS 26'
};
const BROWSERS: Record<string, string> = {
	chrome: 'Chrome',
	msedge: 'Edge',
	firefox: 'Firefox',
	safari: 'Safari',
	brave: 'Brave',
	vivaldi: 'Vivaldi',
	opera: 'Opera',
	samsung: 'Samsung Internet'
};
export const browserName = (name: string | undefined) => BROWSERS[name as string] ?? name ?? '';

const ANDROID: Record<string, string> = {
	30: '11',
	31: '12',
	32: '12L',
	33: '13',
	34: '14',
	35: '15',
	36: '16',
	'37.0': '17'
};

/**
 * What a failure says, without the page's measurements the phones attach to it, and with the first
 * few of several findings rather than all of them.
 */
export function readable(error: string | undefined) {
	const text = String(error ?? '').split('\n')[0];
	const violation = text.match(/^(.*?)\{"url".*?"violation":"([^"]*)"/);
	const parts = (violation ? violation[1] + violation[2] : text).split(/ \|\|? /);
	return parts.length > 3
		? parts.slice(0, 3).join('; ') + `; and ${parts.length - 3} more`
		: parts.join('; ');
}

/** The same check failing the same way on several devices is one problem. */
function problems(rows: Row[]) {
	const groups = new Map<
		string,
		{ check: string; what: string; where: { row: Row; f: Failure; size: string }[] }
	>();
	for (const row of rows)
		for (const f of row.failed) {
			const what = readable(f.error);
			const check = f.name.replace(/ (\d+x\d+|\d+)$/, '');
			const key = check + '\n' + what.replace(/\d+(\.\d+)?/g, '#').slice(0, 120);
			if (!groups.has(key)) groups.set(key, { check, what, where: [] });
			groups.get(key)!.where.push({ row, f, size: f.name.slice(check.length).trim() });
		}
	return [...groups.values()].sort((a, b) => b.where.length - a.where.length);
}

/** A film opened at the moment a check failed. */
const film = (row: Row, f?: Failure) => {
	if (!row.video) return '';
	const seconds = f ? Math.max(0, Math.floor(f.ms / 1000) - 3) : 0;
	return `[film${f ? ' at ' + f.at : ''}](${row.video}${seconds ? '#t=' + seconds : ''})`;
};

const STATES: Record<RowStatus, string> = {
	passed: '✅',
	failed: '❌',
	broken: '💥',
	cancelled: '⏹️',
	'not run': '⏳'
};

export function comment({
	rows,
	sha,
	runUrl,
	limit = LIMIT
}: {
	rows: Row[];
	sha: string;
	runUrl: string;
	limit?: number;
}) {
	// A job counts once: as failed when any of its devices failed.
	const jobs = new Map<string, RowStatus>();
	for (const row of rows) {
		const was = jobs.get(row.target.id);
		const order: RowStatus[] = ['passed', 'not run', 'cancelled', 'broken', 'failed'];
		if (!was || order.indexOf(row.status) > order.indexOf(was)) jobs.set(row.target.id, row.status);
	}
	const count = (status: RowStatus, of = [...jobs.values()]) =>
		of.filter((s) => s === status).length;
	const failedJobs = count('failed') + count('broken');
	const unfinished = count('cancelled') + count('not run');
	const finished = jobs.size - unfinished;
	const found = problems(rows);
	const title = failedJobs
		? `## ❌ ${found.length} ${found.length === 1 ? 'problem' : 'problems'} on ${failedJobs} of ${finished} finished jobs`
		: unfinished
			? `## ⏳ ${finished} of ${jobs.size} jobs finished, all passing so far`
			: `## ✅ All ${jobs.size} jobs pass`;
	const checks = rows.reduce((n, r) => n + r.passed + r.failed.length, 0);
	const head = [
		MARKER,
		title,
		'',
		`Web compatibility of commit \`${sha.slice(0, 7)}\` · ${checks.toLocaleString('en')} checks on ${rows.length} devices · [the run](${runUrl})` +
			(unfinished ? ` · ${unfinished} ${unfinished === 1 ? 'job' : 'jobs'} did not finish` : ''),
		'',
		'| Platform | Passed | Failed | Did not finish |',
		'| --- | ---: | ---: | ---: |',
		...PLATFORMS.flatMap(([name, test]) => {
			const own = [...jobs].filter(([id]) => test(rows.find((r) => r.target.id === id)!.target));
			if (!own.length) return [];
			const states = own.map(([, s]) => s);
			const bad = count('failed', states) + count('broken', states);
			const open = count('cancelled', states) + count('not run', states);
			return [
				`| ${bad ? '❌' : open ? '⏳' : '✅'} ${name} | ${count('passed', states)} | ${bad || ''} | ${open || ''} |`
			];
		}),
		''
	];
	const build = (detail: {
		problems: number;
		devices: number;
		text: number;
		compact?: boolean;
	}) => {
		const out = [...head];
		if (found.length) {
			out.push('### What failed', '');
			for (const [n, p] of found.entries()) {
				if (detail.problems <= n) {
					out.push(
						`${found.length - n} more problems are in the tables below and in the logs.`,
						''
					);
					break;
				}
				const sizes = [...new Set(p.where.map((w) => w.size).filter(Boolean))];
				const devices = new Set(p.where.map((w) => w.row)).size;
				out.push(
					`<details${n < 5 ? ' open' : ''}><summary><b>${cell(p.check)}</b>${sizes.length ? ' at ' + sizes.join(', ') : ''} · ${devices} ${devices === 1 ? 'device' : 'devices'}</summary>`,
					'',
					`> ${cell(p.what).slice(0, detail.text)}`,
					''
				);
				const shown = new Set();
				const lines = [];
				for (const w of p.where) {
					if (shown.has(w.row)) continue;
					shown.add(w.row);
					lines.push(
						`- ${cell(w.row.device)} · ${cell(w.row.browser)}${w.row.video ? ' · ' + film(w.row, w.f) : ''}${w.row.log ? ` · [log](${w.row.log})` : ''}`
					);
				}
				out.push(...lines.slice(0, detail.devices));
				if (lines.length > detail.devices) out.push(`- and ${lines.length - detail.devices} more`);
				out.push('', '</details>', '');
			}
		}
		out.push('### Every device', '');
		for (const [name, test] of PLATFORMS) {
			const own = rows.filter((row) => test(row.target));
			if (!own.length) continue;
			const bad = own.filter((r) => ['failed', 'broken'].includes(r.status)).length;
			out.push(
				`<details><summary>${bad ? '❌' : own.every((r) => r.status === 'passed') ? '✅' : '⏳'} <b>${name}</b>: ${own.length} ${own.length === 1 ? 'device' : 'devices'}${bad ? `, ${bad} failed` : ''}</summary>`,
				'',
				...(detail.compact
					? ['| Job | Browser | Devices | Films | Log |', '| --- | --- | --- | --- | --- |']
					: [
							'| Device | Browser | Checks | Time | Film | Log |',
							'| --- | --- | --- | --- | --- | --- |'
						])
			);
			if (detail.compact) {
				// Too many devices for a line each: a line for each job, with a film for each device.
				for (const id of new Set(own.map((row) => row.target.id))) {
					const job = own.filter((row) => row.target.id === id);
					const failed = job.filter((row) => row.status !== 'passed');
					const result = failed.length
						? `❌ ${failed.length} of ${job.length} devices`
						: `✅ ${job.length} ${job.length === 1 ? 'device' : 'devices'}`;
					const films = job
						.filter((row) => row.video)
						.map((row, i) => `[${i + 1}](${row.video})`)
						.join(' ');
					const log = job.find((row) => row.log)?.log;
					out.push(
						`| ${cell(jobName(job[0].target))} | ${cell(job[0].browser)} | ${result} | ${films} | ${log ? `[log](${log})` : ''} |`
					);
				}
				out.push('', '</details>', '');
				continue;
			}
			for (const row of own) {
				const result =
					row.status === 'passed'
						? `✅ ${row.passed ? row.passed + ' passed' : 'passed'}`
						: row.status === 'failed'
							? `❌ ${row.failed.length} failed, ${row.passed} passed`
							: `${STATES[row.status]} ${cell(row.state)}`;
				out.push(
					`| ${cell(row.device)} | ${cell(row.browser)} | ${result}${row.died ? ` (the browser died once${row.cause ? ': ' + cell(row.cause.slice(0, 120)) : ''}; ran again)` : ''} | ${row.time} | ${film(row)} | ${row.log ? `[log](${row.log})` : ''} |`
				);
			}
			out.push('', '</details>', '');
		}
		return out.join('\n');
	};
	// GitHub refuses a longer comment. The logs keep what is left out here.
	for (const detail of [
		{ problems: 40, devices: 30, text: 400 },
		{ problems: 25, devices: 12, text: 240 },
		{ problems: 15, devices: 6, text: 160 },
		{ problems: 8, devices: 3, text: 120 },
		{ problems: 3, devices: 2, text: 100 },
		{ problems: 3, devices: 2, text: 100, compact: true },
		{ problems: 0, devices: 0, text: 0, compact: true }
	]) {
		const text = build(detail);
		if (text.length <= limit) return text;
	}
	return build({ problems: 0, devices: 0, text: 0, compact: true }).slice(0, limit);
}

const clock = (ms: number) =>
	Math.floor(ms / 60000) + ':' + String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');

/** A job by what it runs on, for when its devices are not known one by one. */
const jobName = (target: Target) =>
	target.kind === 'android'
		? `Android ${ANDROID[target.api] ?? target.api} ${target.family}`
		: target.kind === 'ios'
			? `iOS ${target.version} ${target.family === 'phone' ? 'iPhones' : 'iPads'}`
			: (SYSTEMS[target.runner] ?? target.id);

export function toRows(target: Target, reports: Collected[], job?: Partial<Job>): Row[] {
	const log = job?.html_url;
	const ended = job ? job.conclusion === 'success' : undefined;
	// A first attempt whose browser died was run again: the second one counts.
	const last = reports.filter(
		(r) =>
			!r.died || !reports.some((o) => !o.died && o.device === r.device && o.screen === r.screen)
	);
	if (!last.length)
		return [
			{
				target,
				device: jobName(target),
				browser: `${browserName(target.browser ?? 'safari')} ${target.old ?? ''}`.trim(),
				ok: ended ?? false,
				passed: 0,
				failed: [],
				status:
					ended === true
						? 'passed'
						: job?.conclusion === 'cancelled'
							? 'cancelled'
							: !job?.conclusion || job.conclusion === 'skipped'
								? 'not run'
								: 'broken',
				state:
					job?.conclusion === 'cancelled'
						? 'cancelled'
						: !job?.conclusion || job.conclusion === 'skipped'
							? 'did not run'
							: 'stopped before any check',
				time: '',
				log
			}
		];
	return last.map((r) => {
		const failed = r.scenarios
			.filter((s) => s.status === 'failed')
			.map((s) => ({ ...s, ms: s.at, at: clock(s.at) }));
		const device =
			target.kind === 'ios'
				? `${r.device}, iOS ${r.version}${r.screen ? ', ' + r.screen : ''}`
				: target.kind === 'android'
					? `Android ${ANDROID[target.api] ?? r.version} ${target.family}, ${r.screen ?? r.device}`
					: target.kind === 'sweep'
						? `${SYSTEMS[target.runner]}, pages ${target.shard + 1} of ${target.count}`
						: (SYSTEMS[target.runner] ?? target.runner);
		const browser = ['ios', 'android'].includes(target.kind)
			? `${browserName(r.browser)} ${String(r.browserVersion ?? '').split('.')[0]}`.trim()
			: `${browserName(r.browser)} ${String(r.version ?? '').split('.')[0]}`.trim();
		// Never a tick on a run that stopped halfway or whose job did not end well.
		const whole = !!r.ended && !r.died;
		return {
			target,
			device,
			browser,
			file: r.video,
			log,
			time: minutes(r),
			ok: !failed.length && whole && (last.length > 1 || ended !== false),
			status: failed.length
				? 'failed'
				: whole && (last.length > 1 || ended !== false)
					? 'passed'
					: job?.conclusion === 'cancelled'
						? 'cancelled'
						: 'broken',
			passed: r.scenarios.filter((s) => s.status === 'passed').length,
			failed,
			state: whole ? (job?.conclusion ?? 'failed') : 'stopped early',
			died: reports.some((o) => o.died && o.device === r.device && o.screen === r.screen),
			cause: reports.find((o) => o.died && o.device === r.device && o.screen === r.screen)?.cause
		};
	});
}

/** Uploads `files` ({ key, file, type }), six at a time. Returns the keys that made it. */
async function put(bucket: string, files: Upload[]) {
	const todo = [...files];
	const done = new Set<string>();
	await Promise.all(
		Array.from({ length: 6 }, async () => {
			for (let one = todo.shift(); one; one = todo.shift()) {
				const args = ['--yes', 'wrangler@4', 'r2', 'object', 'put', `${bucket}/${one.key}`];
				args.push('--file', one.file, '--remote', '--content-type', one.type);
				args.push('--cache-control', 'public, max-age=86400');
				for (let attempt = 1; attempt <= 3; attempt++) {
					try {
						await run('npx', args, { timeout: 300000 });
						done.add(one.key);
						break;
					} catch (error) {
						if (attempt === 3)
							console.warn(
								`::warning::${one.key} was not uploaded: ${(error as Error).message.split('\n')[0]}`
							);
					}
				}
			}
		})
	);
	return done;
}

/** The pages one machine pictured, by file name. */
function pictures(folder: string, target: Pictured) {
	const dir = join(folder, 'report-' + target.id, 'results', 'pages');
	return existsSync(dir) ? readdirSync(dir).map((name) => ({ name, file: join(dir, name) })) : [];
}

/**
 * The pages that no longer look like their reference, most changed first. `reference` gives the
 * picture `main` last stored, or undefined when there is none.
 */
export async function compare(
	folder: string,
	reference: (path: string) => Promise<Buffer | undefined>,
	all: Pictured[] = targets
): Promise<Appearance> {
	const changed: Change[] = [];
	let known = 0;
	for (const target of all.filter((t) => t.pictures))
		for (const { name, file } of pictures(folder, target)) {
			const before = await reference(target.id + '/' + name);
			if (!before) continue;
			known++;
			const { share, picture } = difference(before, readFileSync(file));
			if (share >= NOTICEABLE) changed.push({ target, name, file, share, picture });
		}
	return { known, changed: changed.sort((a, b) => b.share - a.share) };
}

export function looks(
	{ known, changed }: Appearance,
	link?: (kind: 'before' | 'after' | 'where', at: string) => string,
	most = 25
) {
	if (!known)
		return '\n**Appearance:** no reference pictures yet. The first run on `main` stores them.\n';
	if (!changed.length) return `\n**Appearance:** all ${known} pictures look as on \`main\`.\n`;
	return [
		'',
		`<details><summary><b>Appearance</b>: ${changed.length} of ${known} pictures differ from <code>main</code>. This fails nothing.</summary>`,
		'',
		'| Page | Browser | Changed | Before | After | Where |',
		'| --- | --- | --- | --- | --- | --- |',
		...changed.slice(0, most).map((c) => {
			const at = c.target.id + '/' + c.name;
			const share = c.share < 0.01 ? '<1%' : Math.round(c.share * 100) + '%';
			return `| ${cell(c.name.replace(/\.png$/, ''))} | ${c.target.browser} | ${share} | [before](${link!('before', at)}) | [after](${link!('after', at)}) | ${c.picture ? `[marked](${link!('where', at)})` : 'other size'} |`;
		}),
		changed.length > most ? `\n${changed.length - most} more are not listed.` : '',
		'</details>',
		''
	].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { R2_BUCKET, R2_PUBLIC_URL = '', PR_NUMBER, HEAD_SHA = '', RUN_URL = '' } = process.env;
	const [folder, mode] = process.argv.slice(2);
	const base = R2_PUBLIC_URL.replace(/\/$/, '');
	if (R2_BUCKET && !base)
		throw Error('ANDROID_PREVIEW_PUBLIC_URL is not set: films need an address');
	if (mode === 'reference') {
		if (!R2_BUCKET) throw Error('R2_BUCKET is not set: the reference pictures have nowhere to go');
		// On main: what the pages look like now is what pull requests are compared with.
		const files = targets
			.filter((t) => t.pictures)
			.flatMap((t) =>
				pictures(folder, t).map((p) => ({
					...p,
					key: `web-reference/${t.id}/${p.name}`,
					type: 'image/png'
				}))
			);
		const done = await put(R2_BUCKET, files);
		console.log(`Stored ${done.size} of ${files.length} reference pictures`);
		if (done.size < files.length) process.exitCode = 1;
	} else {
		const jobs: Job[] = existsSync('jobs.json')
			? JSON.parse(readFileSync('jobs.json', 'utf8'))
			: [];
		const rows = targets.flatMap((target) =>
			toRows(
				target,
				collect(folder, target),
				jobs.find((j) => j.name === 'Web / ' + target.id)
			)
		);
		// The next push overwrites a file: the address changes, so that no cache answers for it.
		const stamp = '?v=' + HEAD_SHA.slice(0, 7);
		const seen = await compare(folder, async (path) => {
			if (!base) return undefined;
			const answer = await fetch(`${base}/web-reference/${path}${stamp}`);
			return answer.ok ? Buffer.from(await answer.arrayBuffer()) : undefined;
		});
		if (R2_BUCKET) {
			const home = `pr-${PR_NUMBER}/web`;
			const count = new Map();
			for (const row of rows.filter((r) => r.file)) {
				const n = (count.get(row.target.id) ?? 0) + 1;
				count.set(row.target.id, n);
				row.key = `${home}/${row.target.id}-${n}.mp4`;
			}
			const files = rows
				.filter((r) => r.key)
				.map((r): Upload => ({ key: r.key!, file: r.file!, type: 'video/mp4' }));
			for (const c of seen.changed.slice(0, 25)) {
				const at = c.target.id + '/' + c.name;
				files.push({ key: `${home}/after/${at}`, file: c.file, type: 'image/png' });
				if (!c.picture) continue;
				writeFileSync(c.file + '.where.png', c.picture);
				files.push({ key: `${home}/where/${at}`, file: c.file + '.where.png', type: 'image/png' });
			}
			const done: ReadonlySet<string | undefined> = await put(R2_BUCKET, files);
			for (const row of rows) if (done.has(row.key)) row.video = `${base}/${row.key}${stamp}`;
		}
		const link = (kind: 'before' | 'after' | 'where', at: string) =>
			(kind === 'before'
				? `${base}/web-reference/${at}`
				: `${base}/pr-${PR_NUMBER}/web/${kind}/${at}`) + stamp;
		const look = looks(seen, link);
		writeFileSync(
			'comment.md',
			comment({ rows, sha: HEAD_SHA, runUrl: RUN_URL, limit: LIMIT - look.length }) + look
		);
	}
}
