// Builds the report page from a reports folder on this machine, to look at it before a run publishes it:
//   node src/cli/page.ts <reports folder> [<out folder>] [--jobs <jobs.json>] [--running]
// The run itself (its pull request, commit, id and attempt) is read from `<reports>/run.json`, GitHub's
// record of the run (`gh api repos/<owner>/<name>/actions/runs/<id>`), when there.
// The page links the files of the reports folder relative to the out folder's parent, so the out folder
// is put inside the reports folder (`<reports>/page`) by default.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { whole } from '../config/parts.ts';
import { Jobs, collect, readJson } from '../publish/load.ts';
import { buildModel } from '../publish/page/model.ts';
import { addresses, qrFile, qrSvg } from '../publish/page/qr.ts';
import { writePage } from '../publish/page/write.ts';
import { day } from '../publish/gate.ts';

const { values, positionals } = parseArgs({
	allowPositionals: true,
	options: { jobs: { type: 'string' }, running: { type: 'boolean' } }
});
const [reports, out] = positionals;
if (!reports) throw Error('Name the reports folder');
const root = resolve(reports);
const folder = resolve(out ?? root);
const jobsFile = values.jobs ?? join(root, 'jobs.json');
const jobList = existsSync(jobsFile) ? readJson(jobsFile, Jobs, 'The run’s jobs') : undefined;
const { targets, BY_HAND } = await import('../config/matrix.ts');
const all = collect(root, { jobs: jobList, matrix: [...targets] }).filter((j) => j.job || j.configurations.length);
// The page lives in the out folder; the run's files are found from there.
const prefix = relative(folder, root).replace(/\\/g, '/');
const has = (path: string) => existsSync(join(root, path));
const Run = z.object({ id: z.number(), run_attempt: z.number(), head_sha: z.string(), html_url: z.string(), pull_requests: z.array(z.object({ number: z.number() })), repository: z.object({ full_name: z.string() }) });
const runFile = join(root, 'run.json');
const run = existsSync(runFile) ? Run.parse(JSON.parse(readFileSync(runFile, 'utf8'))) : undefined;
const { report, details } = buildModel({
	jobs: all,
	sha: run?.head_sha ?? '',
	run: run ? { id: String(run.id), attempt: String(run.run_attempt), url: run.html_url } : undefined,
	repository: run?.repository.full_name,
	pr: run?.pull_requests[0]?.number,
	state: values.running ? 'running' : 'done',
	started: jobList?.map((j) => (j.started_at ? Date.parse(j.started_at) : Infinity)).reduce((a, b) => Math.min(a, b), Infinity),
	has,
	// The matrix's targets no job of the run was of: a small set's, left to the full set.
	unchosen: targets.filter((t) => !all.some((j) => j.target && whole(j.target) === whole(t))),
	byHand: [...BY_HAND],
	today: day(new Date())
});
// Paths in the data are the reports folder's: point them at it from the out folder.
const lift = (path: string | undefined) => (path && prefix ? `${prefix}/${path}` : path);
for (const p of report.problems) for (const at of p.places) Object.assign(at, { picture: lift(at.picture), film: lift(at.film) });
for (const d of details.values()) {
	d.files = d.files.map((f) => lift(f)!);
	for (const c of d.configurations) {
		c.film = lift(c.film);
		for (const k of c.checks) Object.assign(k, { picture: lift(k.picture), film: lift(k.film), files: k.files?.map((f) => lift(f)!) });
	}
}
if (!Number.isFinite(report.started)) delete report.started;
const written = writePage(folder, report, details);
// The previews' QR codes, for the links beside the page (links/*.json), as publish makes them on R2.
const qr: Record<string, string> = {};
for (const name of ['web', 'android', 'landing']) {
	const file = join(folder, 'links', `${name}.json`);
	if (!existsSync(file)) continue;
	for (const url of addresses(JSON.parse(readFileSync(file, 'utf8')))) {
		mkdirSync(join(folder, 'qr'), { recursive: true });
		writeFileSync(join(folder, qrFile(url)), qrSvg(url));
		qr[url] = qrFile(url);
	}
}
if (Object.keys(qr).length) writeFileSync(join(folder, 'qr.json'), JSON.stringify(qr));
console.log(`Wrote ${written.length} files to ${folder}: ${report.devices.length} devices, ${report.problems.length} problems`);
