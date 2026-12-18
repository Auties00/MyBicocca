import { execFile } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { targets } from './matrix.js';
import { difference, NOTICEABLE } from './visual.js';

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

/** Uploads `files` ({ key, file, type }), six at a time. Returns the keys that made it. */
async function put(bucket, files) {
	const todo = [...files];
	const done = new Set();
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
								`::warning::${one.key} was not uploaded: ${error.message.split('\n')[0]}`
							);
					}
				}
			}
		})
	);
	return done;
}

/** The pages one machine pictured, by file name. */
function pictures(folder, target) {
	const dir = join(folder, 'report-' + target.id, 'results', 'pages');
	return existsSync(dir) ? readdirSync(dir).map((name) => ({ name, file: join(dir, name) })) : [];
}

/**
 * The pages that no longer look like their reference, most changed first. `reference` gives the
 * picture `main` last stored, or undefined when there is none.
 */
export async function compare(folder, reference, all = targets) {
	const changed = [];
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

export function looks({ known, changed }, link, most = 25) {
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
			return `| ${cell(c.name.replace(/\.png$/, ''))} | ${c.target.browser} | ${share} | [before](${link('before', at)}) | [after](${link('after', at)}) | ${c.picture ? `[marked](${link('where', at)})` : 'other size'} |`;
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
		const jobs = existsSync('jobs.json') ? JSON.parse(readFileSync('jobs.json', 'utf8')) : [];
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
				.map((r) => ({ key: r.key, file: r.file, type: 'video/mp4' }));
			for (const c of seen.changed.slice(0, 25)) {
				const at = c.target.id + '/' + c.name;
				files.push({ key: `${home}/after/${at}`, file: c.file, type: 'image/png' });
				if (!c.picture) continue;
				writeFileSync(c.file + '.where.png', c.picture);
				files.push({ key: `${home}/where/${at}`, file: c.file + '.where.png', type: 'image/png' });
			}
			const done = await put(R2_BUCKET, files);
			for (const row of rows) if (done.has(row.key)) row.video = `${base}/${row.key}${stamp}`;
		}
		const link = (kind, at) =>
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
