import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { targets } from './matrix.js';

// Puts each run's film on R2 and writes the pull request's comment: a table per platform, with what
// failed under it. Usage: node publish.js <folder of downloaded reports>. Without R2_BUCKET it
// uploads nothing and only writes comment.md.
export const MARKER = '<!-- mybicocca-web-compatibility -->';
const LIMIT = 64000;
const run = promisify(execFile);

const PLATFORMS = [
	['Windows', (t) => t.kind === 'desktop' && t.runner.startsWith('windows')],
	['macOS', (t) => t.kind === 'desktop' && t.runner.startsWith('macos')],
	['Linux', (t) => t.kind === 'desktop' && t.runner.startsWith('ubuntu')],
	['Older browsers', (t) => t.kind === 'old'],
	['iPhone', (t) => t.kind === 'ios' && t.id.endsWith('phone')],
	['iPad', (t) => t.kind === 'ios' && t.id.endsWith('tablet')],
	['Android phones', (t) => t.kind === 'android' && t.family === 'phone'],
	['Android tablets', (t) => t.kind === 'android' && t.family === 'tablet'],
	['Android foldables', (t) => t.kind === 'android' && t.family === 'foldable'],
	['Every width from 320 to 3840 px', (t) => t.kind === 'sweep']
];

/** One entry per device: a phone job runs several, each in a folder of its own. */
export function collect(folder, target) {
	const home = join(folder, 'report-' + target.id);
	if (!existsSync(home)) return [];
	const found = [];
	const walk = (dir) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (entry.name === 'report.json') {
				const video = join(dir, 'video.mp4');
				found.push({
					...JSON.parse(readFileSync(path, 'utf8')),
					died: /-died\b/.test(dir.slice(home.length)),
					video: existsSync(video) && statSync(video).size > 1000 ? video : undefined
				});
			}
		}
	};
	walk(home);
	return found.sort((a, b) => a.started - b.started);
}

const cell = (text) =>
	String(text ?? '')
		.replace(/[|\r\n]+/g, ' ')
		.replace(/</g, '&lt;');
const minutes = (r) =>
	r.ended ? Math.max(1, Math.round((r.ended - r.started) / 60000)) + ' min' : '';

export function comment({ rows, sha, runUrl, limit = LIMIT }) {
	const jobs = new Map();
	for (const row of rows) jobs.set(row.target.id, (jobs.get(row.target.id) ?? true) && row.ok);
	const good = [...jobs.values()].filter(Boolean).length;
	const head = [
		MARKER,
		`### Web compatibility: ${good === jobs.size ? 'all ' + good + ' jobs pass' : jobs.size - good + ' of ' + jobs.size + ' jobs fail'}`,
		'',
		`Commit \`${sha.slice(0, 7)}\` · [full run](${runUrl}). Every job runs to its end and lists all it found.`,
		''
	];
	const build = (detail) => {
		const out = [...head];
		for (const [name, test] of PLATFORMS) {
			const own = rows.filter((row) => test(row.target));
			if (!own.length) continue;
			const bad = own.filter((row) => !row.ok).length;
			out.push(
				`<details${bad ? ' open' : ''}><summary><b>${name}</b>: ${bad ? `${bad} of ${own.length} fail` : `${own.length} pass`}</summary>`,
				'',
				'| Device | Browser | Result | Time | Video | Log |',
				'| --- | --- | --- | --- | --- | --- |'
			);
			for (const row of own) {
				const result = row.ok
					? '✅ ' + (row.passed ? row.passed + ' checks' : 'passed')
					: '❌ ' +
						(row.failed.length
							? `${row.failed.length} of ${row.passed + row.failed.length}`
							: cell(row.state));
				out.push(
					`| ${cell(row.device)} | ${cell(row.browser)} | ${result}${row.died ? ' (stopped, then ran again)' : ''} | ${row.time} | ${row.video ? `[watch](${row.video})` : ''} | ${row.log ? `[log](${row.log})` : ''} |`
				);
			}
			const failures = own.flatMap((row) =>
				row.failed
					.slice(0, detail)
					.map(
						(f) =>
							`- **${cell(row.device)}, ${cell(row.browser)}: ${cell(f.name)}** at ${f.at}: ${cell(f.error).slice(0, detail > 5 ? 400 : 140)}`
					)
			);
			if (failures.length) out.push('', ...failures);
			out.push('', '</details>', '');
		}
		return out.join('\n');
	};
	// GitHub refuses a longer comment. The logs keep what is left out here.
	for (const detail of [50, 12, 5, 2, 0]) {
		const text = build(detail);
		if (text.length <= limit) return text;
	}
	return build(0).slice(0, limit);
}

const clock = (ms) =>
	Math.floor(ms / 60000) + ':' + String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');

export function toRows(target, reports, job) {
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
				device: target.runner,
				browser: target.browser ?? 'safari',
				ok: ended ?? false,
				passed: 0,
				failed: [],
				state: job?.conclusion ?? 'no result',
				time: '',
				log
			}
		];
	return last.map((r) => {
		const failed = r.scenarios
			.filter((s) => s.status === 'failed')
			.map((s) => ({ ...s, at: clock(s.at) }));
		const device =
			target.kind === 'ios'
				? `${r.device}, iOS ${r.version}, ${r.screen ?? ''}`
				: target.kind === 'android'
					? `Android ${r.version}, ${r.screen ?? r.device}`
					: target.kind === 'sweep'
						? `part ${target.shard + 1} of ${target.count}`
						: target.runner;
		const browser = ['ios', 'android'].includes(target.kind)
			? r.browser
			: `${r.browser} ${String(r.version ?? '').split('.')[0]}`;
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
			passed: r.scenarios.filter((s) => s.status === 'passed').length,
			failed,
			state: whole ? (job?.conclusion ?? 'failed') : 'stopped early',
			died: reports.some((o) => o.died && o.device === r.device && o.screen === r.screen)
		};
	});
}

async function upload(rows, { bucket, base, pr, sha }) {
	const todo = rows.filter((row) => row.file);
	const names = new Map();
	for (const row of todo) {
		const n = (names.get(row.target.id) ?? 0) + 1;
		names.set(row.target.id, n);
		row.key = `pr-${pr}/web/${row.target.id}-${n}.mp4`;
	}
	await Promise.all(
		Array.from({ length: 6 }, async () => {
			for (let row = todo.shift(); row; row = todo.shift()) {
				const args = [
					'--yes',
					'wrangler@4',
					'r2',
					'object',
					'put',
					`${bucket}/${row.key}`,
					'--file',
					row.file,
					'--remote',
					'--content-type',
					'video/mp4',
					'--cache-control',
					'public, max-age=86400'
				];
				for (let attempt = 1; ; attempt++) {
					try {
						await run('npx', args, { timeout: 300000 });
						// The next push overwrites the file: the address changes so no cache answers for it.
						row.video = `${base.replace(/\/$/, '')}/${row.key}?v=${sha.slice(0, 7)}`;
						break;
					} catch (error) {
						if (attempt < 3) continue;
						console.warn(`::warning::${row.key} was not uploaded: ${error.message.split('\n')[0]}`);
						break;
					}
				}
			}
		})
	);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { R2_BUCKET, R2_PUBLIC_URL, PR_NUMBER, HEAD_SHA = '', RUN_URL = '' } = process.env;
	const jobs = existsSync('jobs.json') ? JSON.parse(readFileSync('jobs.json', 'utf8')) : [];
	const rows = targets.flatMap((target) =>
		toRows(
			target,
			collect(process.argv[2], target),
			jobs.find((j) => j.name === 'Web / ' + target.id)
		)
	);
	if (R2_BUCKET) {
		if (!R2_PUBLIC_URL)
			throw Error('ANDROID_PREVIEW_PUBLIC_URL is not set: the films need a public address');
		await upload(rows, { bucket: R2_BUCKET, base: R2_PUBLIC_URL, pr: PR_NUMBER, sha: HEAD_SHA });
	}
	writeFileSync('comment.md', comment({ rows, sha: HEAD_SHA, runUrl: RUN_URL }));
}
