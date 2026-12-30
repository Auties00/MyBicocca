// What the report page shows (src/publish/page/page.js), as JSON beside it: `report.json` with the
// run's state, its problems grouped by cause and the devices with their counts by area, and one file
// per device (`devices/<id>.json`) with every check, loaded only when that device is opened. A full set
// (about 480 jobs, 80,000 checks) keeps report.json small: no check is in it, only problems and counts.
//
// Every string here comes from test output or the matrix and is DATA: the page puts it on screen as
// text (textContent), never as markup, and links only to the run's own files or to GitHub.
import { createHash } from 'node:crypto';
import { whole } from '../../config/parts.ts';
import type { Target } from '../../config/schema.ts';
import { KNOWN_RED } from '../../config/known.ts';
import { androidSystem, browserLabel, readable, shorten, targetSystem } from '../../report/names.ts';
import { placeOf, plainTitle } from './words.ts';
import { holds } from '../gate.ts';
import { type History, checkKey, stats } from '../history.ts';
import { deviceLabel, jobBrowser, jobLabel, platform, problems } from '../jobs.ts';
import { type Configuration, type JobResult, type Scenario, filmOf, isFailure } from '../load.ts';

export const MODEL_VERSION = 1;

/** The page's areas: the suite's area files (src/suite/areas/<file>.ts) by what a person looks for. */
export const AREAS: readonly { id: string; label: string; files: readonly string[] }[] = [
	{ id: 'setup', label: 'Setup', files: ['start', 'app', 'popups', 'unsupported', 'desktop-site', 'time'] },
	{ id: 'pages', label: 'Pages', files: ['pages', 'paint', 'pictures', 'shift', 'obscured', 'sweep'] },
	{ id: 'access', label: 'Accessibility', files: ['axe', 'keyboard', 'text', 'hover'] },
	{ id: 'language', label: 'Language', files: ['english', 'translate'] },
	{ id: 'dialogs', label: 'Dialogs', files: ['dialogs', 'layers'] },
	{ id: 'flows', label: 'Flows', files: ['flows'] },
	{ id: 'screen', label: 'Screen', files: ['bars', 'turning', 'windows'] },
	{ id: 'network', label: 'Network', files: ['network', 'storage', 'warm', 'states', 'performance'] },
	{ id: 'media', label: 'Media', files: ['media', 'print'] }
];
const OTHER_AREA = 'other';

/** A scenario's area: from the file it was declared in (`filePath` of its CTRF test). */
export function areaOf(scenario: Pick<Scenario, 'test'>): string {
	const file = (scenario.test as { filePath?: string }).filePath ?? '';
	const name = file.replace(/\\/g, '/').split('/').pop()?.replace(/\.[jt]s$/, '') ?? '';
	return AREAS.find((a) => a.files.includes(name))?.id ?? OTHER_AREA;
}

/** How a check ended, for people. `known`: a known red (config/known.ts); `unchosen`: not part of a small set's choice. */
export type CheckState = 'passed' | 'failed' | 'known' | 'skipped' | 'unchosen' | 'not run';

/** One check's state. "Not run" is never "passed": a scenario the run did not reach says so. */
export function checkState(s: Scenario): CheckState {
	const t = s.test;
	const message = t.message ?? '';
	if (message.startsWith(KNOWN_RED)) return 'known';
	if (isFailure(s)) return message.startsWith('Not run') ? 'not run' : 'failed';
	if (t.status === 'passed') return 'passed';
	if (t.status === 'pending' && /^Not chosen/.test(message)) return 'unchosen';
	if (t.status === 'skipped' || t.status === 'pending') return 'skipped';
	return 'not run';
}

/** A device's state: how its job ended, or that it is still going. */
export type DeviceState = 'passed' | 'failed' | 'running' | 'not run' | 'cancelled' | 'broken';

export interface Counts {
	passed: number;
	failed: number;
	known: number;
	skipped: number;
	notRun: number;
}
const zero = (): Counts => ({ passed: 0, failed: 0, known: 0, skipped: 0, notRun: 0 });
function count(counts: Counts, state: CheckState) {
	if (state === 'passed') counts.passed++;
	else if (state === 'failed') counts.failed++;
	else if (state === 'known') counts.known++;
	else if (state === 'not run') counts.notRun++;
	else counts.skipped++;
}

export interface DeviceRow {
	/** The job's id: a target, or a part of one. */
	id: string;
	/** The target it is a part of. */
	target: string;
	label: string;
	/** The label for the problems' device buttons. */
	short: string;
	/** What tells it from a device of the same name: its model and screen (`Pixel 5, gestures, text 130%, dark`). */
	what: string;
	/** Windows, macOS, Linux, iPhone, Android phones, …: what the filter "system" offers. */
	system: string;
	browser: string;
	version: string;
	state: DeviceState;
	why?: string;
	counts: Counts;
	/** [passed, failed, not run] by area id. */
	areas: Record<string, [number, number, number]>;
	minutes?: number;
	/** `devices/<file>.json`. */
	file: string;
	/** GitHub's page of the job. */
	job?: string;
	tags: string[];
}

export interface Place {
	device: string;
	scenario: string;
	/** A picture of the moment, relative to the run's folder. */
	picture?: string;
	/** A film, relative to the run's folder, and the second to open it at. */
	film?: string;
	at?: number;
}

/** New, seen in the previous run, known (config/known.ts), flaky on main, or a device on which nothing ran. */
export type ProblemState = 'new' | 'known' | 'flaky' | 'again' | 'not run';

export interface ProblemRow {
	id: string;
	/** What it is, in one short sentence: where, and what, without hosts, sizes and selectors (words.ts). */
	title: string;
	/** What the failure said, as it said it. */
	detail?: string;
	/** The check that found it. */
	check: string;
	area: string;
	kind: 'product' | 'unknown' | 'infrastructure';
	state: ProblemState;
	/** For a known red: why, and until when. */
	known?: { reason: string; until: string };
	/** How often it changed on main's runs (0 to 1), when main has a history of it. */
	flakeRate?: number;
	places: Place[];
	devices: number;
}

export interface Report {
	version: typeof MODEL_VERSION;
	repository?: string;
	pr?: number;
	sha: string;
	run?: { id: string; attempt: string; url?: string };
	/** `running` until the report is published at the run's end. */
	state: 'running' | 'done' | 'cancelled';
	started?: number;
	published?: number;
	/** first, second, all, or the pull request's small set. */
	selection?: string;
	devices: DeviceRow[];
	problems: ProblemRow[];
	/** Problems left out of `problems` (only the worst are listed whole). */
	moreProblems: number;
	areas: { id: string; label: string }[];
	totals: { devices: Record<DeviceState, number>; checks: Counts };
	/** The previous run of the same pull request, which "new" is measured against. */
	previous?: { run: string; sha: string };
	/** The devices a small set left to the full set, once each (a target's parts as one), named as the table names its own. */
	unchosen?: { id: string; label: string; what?: string; system: string }[];
	/** The devices checked by hand elsewhere, not in any run (config/matrix.ts, BY_HAND), with why. */
	byHand?: { id: string; label: string; system: string; why: string }[];
	notes: string[];
}

export interface DeviceDetail {
	id: string;
	label: string;
	configurations: {
		label: string;
		film?: string;
		checks: {
			name: string;
			area: string;
			state: CheckState;
			ms?: number;
			message?: string;
			picture?: string;
			film?: string;
			at?: number;
			notes?: string[];
			files?: string[];
			/** The problem it is part of (`problems` of report.json), for a check that failed or is known red. */
			problem?: string;
		}[];
		problem?: string;
	}[];
	files: string[];
}

export interface ModelInput {
	jobs: JobResult[];
	sha: string;
	run?: Report['run'];
	repository?: string;
	pr?: number;
	state: Report['state'];
	started?: number;
	selection?: string;
	history?: History;
	/** The previous run's problem ids: what is not among them is new. */
	previous?: { run: string; sha: string; problems: string[] };
	/** Whether a file of the run's folder is there to be linked (uploaded, or on disk). */
	has: (path: string) => boolean;
	notes?: string[];
	/** The targets a small set left out (config/selection.ts). */
	unchosen?: readonly Target[];
	byHand?: Report['byHand'];
	today: string;
	/** How many problems are listed whole. */
	maxProblems?: number;
	/** Places kept per problem. */
	maxPlaces?: number;
}

/** The browser in words: Safari without the WebKit build an iPhone reports, no engine in brackets. */
function browserWords(job: JobResult) {
	if (job.target?.kind === 'ios' || /^ios-/.test(job.id)) return 'Safari';
	return jobBrowser(job).replace(/ \(.*\)$/, '');
}

const androidWords = (api: string, family: string) => `${androidSystem(api).replace(/ \(API \d+\)/, '')} ${family}`;

/** The device in plain words: `Android 10 phone`, `iPad, iOS 18.6`, `Windows Server 2025`, with its part. */
export function deviceWords(job: JobResult) {
	const t = job.target;
	const part = t?.part ? `, part ${t.part.index} of ${t.part.of}` : /-part(\d+)$/.exec(job.id) ? `, part ${/-part(\d+)$/.exec(job.id)![1]}` : '';
	if (t?.kind === 'android') return androidWords(t.api, t.family) + part;
	if (t?.kind === 'ios') return `${t.family === 'tablet' ? 'iPad' : 'iPhone'}, iOS ${t.version}${part}`;
	if (t?.kind === 'sweep') return jobLabel(job);
	if (t) return targetSystem(t) + part;
	// A job the matrix no longer has: from its id, else from what its device said.
	const android = /^android-(\d+)(?:\.\d+)?-(phone|tablet|foldable)/.exec(job.id);
	if (android) return androidWords(android[1], android[2]) + part;
	const ios = /^ios-([\d.]+)-(phone|tablet)/.exec(job.id);
	if (ios) return `${ios[2] === 'tablet' ? 'iPad' : 'iPhone'}, iOS ${ios[1]}${part}`;
	return job.configurations.find((c) => c.device)?.device?.system ?? job.id;
}

/** `Firefox 162 · Android 10 phone`; the job's id is said in the device's own view only. */
export const deviceLabelOf = (job: JobResult) => [browserWords(job), deviceWords(job)].filter(Boolean).join(' · ');

/** The targets a small set left out, each once, its parts as one, named and grouped as the table's devices. */
function unchosenOf(targets: readonly Target[]) {
	const seen = new Map<string, { id: string; label: string; what?: string; system: string }>();
	for (const t of targets) {
		const id = whole(t);
		if (seen.has(id)) continue;
		const job: JobResult = { id, target: { ...t, id, part: undefined }, configurations: [], status: 'not run' };
		const what = targetWhat(t);
		seen.set(id, { id, label: deviceLabelOf(job), ...(what ? { what } : {}), system: systemOf(job) });
	}
	return [...seen.values()];
}

/**
 * What tells a target that has not run from another of the same name, from the matrix alone: a phone's
 * or tablet's model, text size and dark screen; a desktop's channel and zoom.
 */
function targetWhat(t: Target) {
	const words: string[] = [];
	if ('device' in t && typeof t.device === 'string') words.push(t.device);
	const screen = 'screen' in t && t.screen && typeof t.screen === 'object' ? (t.screen as { text?: number; dark?: boolean }) : undefined;
	if (screen?.text && screen.text !== 1) words.push(`text ${Math.round(screen.text * 100)}%`);
	if (screen?.dark) words.push('dark');
	if ('channel' in t && typeof t.channel === 'string' && t.channel !== 'stable') words.push(t.channel);
	if ('scale' in t && typeof t.scale === 'number' && t.scale !== 1) words.push(`zoom ${Math.round(t.scale * 100)}%`);
	return words.join(', ');
}

/** A phone's or tablet's model and screen without sizes (`Pixel 5, gestures, text 130%, dark`); nothing for a desktop. */
function whatOf(job: JobResult) {
	const d = job.configurations.find((c) => c.device)?.device;
	// A desktop's name says it all; a phone's or tablet's says the model and screen.
	if (!d || d.platform === 'desktop') return '';
	const screen = d.screen
		.split(';')[0]
		.split(', ')
		.filter((w) => !/\d+\s*[x×]\s*\d+|dpi$/.test(w))
		.join(', ');
	return [d.device, screen].filter(Boolean).join(', ');
}

/** A file name for a device: its id, kept readable, never a path. */
export const deviceFile = (id: string) => `devices/${id.replace(/[^\w.-]+/g, '_')}.json`;

/**
 * A failure's cause, wherever it was found: the message without the place it starts with (a page,
 * `profile/exams: no line … can be seen`, a flow or a layer), and the check without that place and
 * its numbers.
 */
export function causeOf(check: string, message: string) {
	const route = placeOf(message);
	const text = route ? message.slice(route.length + 2) : message;
	const family = (route ? check.replace(route, '') : check).replace(/\d+(x\d+)?/g, '#').replace(/\s+/g, ' ').trim();
	return { route, text, family };
}

/** A problem's id, the same from run to run while its cause says the same: what "new" is measured by. */
export const problemId = (check: string, message: string) => {
	const { text, family } = causeOf(check, message);
	// A long message names its cause whichever check met it (a browser that did not start, a page too
	// wide); a short one (`Timed out after 20 s`) only with its check.
	const said = text.replace(/https?:\/\/[^\s/)]+/g, '').replace(/\d+(\.\d+)?/g, '#');
	return createHash('sha256').update((said.length >= 40 ? '' : family) + '\n' + said.slice(0, 160)).digest('hex').slice(0, 12);
};

function deviceState(job: JobResult, runState: Report['state']): DeviceState {
	if (job.job?.status && job.job.status !== 'completed') return 'running';
	// While the run goes, a target without a job or results yet has not ended.
	if (runState === 'running' && job.status === 'not run' && !job.job?.conclusion) return 'running';
	return job.status;
}

function systemOf(job: JobResult) {
	const p = platform(job);
	return p;
}

function versionOf(job: JobResult) {
	const d = job.configurations.find((c) => c.device)?.device;
	return (d?.browserVersion ?? '').split('.')[0] || (job.target?.kind === 'old' ? String(job.target.old) : '');
}

const linked = (has: ModelInput['has'], c: Configuration, path: string | undefined) => (path && has(`${c.dir}/${path}`) ? `${c.dir}/${path}` : undefined);

function place(input: ModelInput, job: JobResult, c: Configuration, s: Scenario): Place {
	const film = filmOf(c, s);
	return {
		device: job.id,
		scenario: s.test.name,
		...(linked(input.has, c, s.extra.screenshot) ? { picture: `${c.dir}/${s.extra.screenshot}` } : {}),
		...(film && input.has(film.path) ? { film: film.path, at: film.seconds } : {})
	};
}

export function buildModel(input: ModelInput): { report: Report; details: Map<string, DeviceDetail> } {
	const details = new Map<string, DeviceDetail>();
	const devices: DeviceRow[] = [];
	const totals = { devices: { passed: 0, failed: 0, running: 0, 'not run': 0, cancelled: 0, broken: 0 } as Record<DeviceState, number>, checks: zero() };
	const named: { check: DeviceDetail['configurations'][number]['checks'][number]; scenario: Scenario }[] = [];
	for (const job of input.jobs) {
		const counts = zero();
		const areas: Record<string, [number, number, number]> = {};
		const detail: DeviceDetail = { id: job.id, label: '', configurations: [], files: [] };
		for (const c of job.configurations) {
			const film = c.device?.film && input.has(`${c.dir}/${c.device.film}`) ? `${c.dir}/${c.device.film}` : undefined;
			detail.configurations.push({
				label: c.device ? deviceLabel(job, c.device) : c.dir,
				...(film ? { film } : {}),
				...(c.problem ? { problem: c.problem } : {}),
				checks: c.scenarios.map((s) => {
					const state = checkState(s);
					count(counts, state);
					const area = areaOf(s);
					const cell = (areas[area] ??= [0, 0, 0]);
					if (state === 'passed') cell[0]++;
					else if (state === 'failed') cell[1]++;
					else if (state === 'not run') cell[2]++;
					const at = place(input, job, c, s);
					const files = (s.test.attachments ?? []).map((a: { path: string }) => `${c.dir}/${a.path}`).filter((p: string) => input.has(p));
					const check: DeviceDetail['configurations'][number]['checks'][number] = {
						name: s.test.name,
						area,
						state,
						...(typeof s.test.duration === 'number' ? { ms: Math.round(s.test.duration) } : {}),
						...(s.test.message && state !== 'passed' ? { message: shorten(s.test.message, 4000) } : {}),
						...(at.picture ? { picture: at.picture } : {}),
						...(at.film && (state === 'failed' || state === 'known') ? { film: at.film, at: at.at } : {}),
						...(s.extra.notes.length ? { notes: s.extra.notes.slice(0, 20).map((n) => shorten(n, 400)) } : {}),
						...(files.length ? { files } : {})
					};
					// Its problem's id, once the problems are known (below): the device's page links the others it is on.
					if (state === 'failed' || state === 'known') named.push({ check, scenario: s });
					return check;
				})
			});
			if (input.has(`${c.dir}/ctrf.json`)) detail.files.push(`${c.dir}/ctrf.json`);
		}
		const state = deviceState(job, input.state);
		totals.devices[state]++;
		for (const k of Object.keys(counts) as (keyof Counts)[]) totals.checks[k] += counts[k];
		// The browser is named too, but not Safari on an iPhone or iPad: there is no other.
		const label = deviceLabelOf(job);
		detail.label = label;
		const started = job.job?.started_at ? Date.parse(job.job.started_at) : undefined;
		const ended = job.job?.completed_at ? Date.parse(job.job.completed_at) : undefined;
		const tags: string[] = [];
		if (job.target?.reportOnly) tags.push('report only');
		if (job.target && holds(job.target, input.today)) tags.push(`quarantined until ${job.target.quarantine!.expires}`);
		devices.push({
			id: job.id,
			target: whole({ id: job.id }),
			label,
			short: label,
			what: whatOf(job),
			system: systemOf(job),
			browser: jobBrowser(job).replace(/ \d.*$/, '') || browserLabel(job.target?.browser, undefined),
			version: versionOf(job),
			state,
			...(job.why ? { why: job.why } : {}),
			counts,
			areas,
			...(started && ended ? { minutes: Math.round((ended - started) / 60000) } : {}),
			file: deviceFile(job.id),
			...(job.job?.html_url ? { job: job.job.html_url } : {}),
			tags
		});
		details.set(job.id, detail);
	}

	const maxPlaces = input.maxPlaces ?? 12;
	const before = new Set(input.previous?.problems ?? []);
	// The same failure in other words only by its numbers (sizes, times, places) is one problem.
	const merged = new Map<string, ReturnType<typeof problems>[number]>();
	for (const p of problems(input.jobs)) {
		const id = problemId(p.check, p.message);
		const same = merged.get(id);
		if (!same) merged.set(id, { ...p, kinds: new Set(p.kinds), places: [...p.places] });
		else {
			for (const k of p.kinds) same.kinds.add(k);
			same.places.push(...p.places);
		}
	}
	const idOf = new Map<Scenario, string>();
	const rows: ProblemRow[] = [...merged.values()].map((p) => {
		const id = problemId(p.check, p.message);
		for (const at of p.places) idOf.set(at.scenario, id);
		// Found on several pages: said once, without the page; the pages are the places'.
		const routes = new Set(p.places.map((at) => causeOf(at.scenario.test.name, at.scenario.test.message ?? '').route));
		const cause = causeOf(p.check, p.message);
		const first = p.places[0];
		const known = /^Known red until (\d{4}-\d{2}-\d{2}): (.*?)( \(run |$)/.exec(first.scenario.test.message ?? '');
		const flake = input.history ? stats(input.history.checks[checkKey(first.job.id, first.configuration, first.scenario)]) : undefined;
		const flaky = !!flake && flake.runs >= 4 && flake.flakeRate >= 0.2;
		// A check that did not run (its browser did not start, the job's time ran out) is no failure of the app.
		const notRun = /^Not run: /.test(cause.text);
		const state: ProblemState = known ? 'known' : notRun ? 'not run' : flaky ? 'flaky' : input.previous && before.has(id) ? 'again' : 'new';
		const kinds = [...p.kinds];
		const names = new Set(p.places.map((at) => at.scenario.test.name));
		return {
			id,
			title: plainTitle(names.size === 1 ? p.check : routes.size > 1 ? sharedWord(names) : undefined, routes.size > 1 ? cause.text : p.message, routes.size > 1),
			detail: shorten(readable(p.message), 1500),
			check: names.size === 1 ? [...names][0] : routes.size > 1 ? [sharedWord(names), `${routes.size} places`].filter(Boolean).join(' · ') : `${names.size} checks`,
			area: areaOf(first.scenario),
			kind: kinds.includes('product') ? 'product' : kinds.includes('unknown') ? 'unknown' : 'infrastructure',
			state,
			...(known ? { known: { reason: shorten(known[2], 300), until: known[1] } } : {}),
			...(flake ? { flakeRate: Math.round(flake.flakeRate * 100) / 100 } : {}),
			places: p.places.slice(0, maxPlaces).map((at) => place(input, at.job, at.configuration, at.scenario)),
			devices: new Set(p.places.map((at) => at.job.id)).size
		};
	});
	rows.push(...knownReds(input, maxPlaces, idOf), ...notRun(devices));
	for (const { check, scenario } of named) {
		const id = idOf.get(scenario);
		if (id) check.problem = id;
	}
	// Worst first: new before seen again, devices that ran nothing, flaky, known; the machines' own failures last.
	const rank = (p: ProblemRow) => ({ product: 0, unknown: 0, infrastructure: 1 })[p.kind] * 10 + ({ new: 0, again: 1, 'not run': 2, flaky: 3, known: 4 })[p.state];
	rows.sort((a, b) => rank(a) - rank(b) || b.devices - a.devices || a.title.localeCompare(b.title));
	const maxProblems = input.maxProblems ?? 300;

	const report: Report = {
		version: MODEL_VERSION,
		...(input.repository ? { repository: input.repository } : {}),
		...(input.pr !== undefined ? { pr: input.pr } : {}),
		sha: input.sha,
		...(input.run ? { run: input.run } : {}),
		state: input.state,
		...(input.started ? { started: input.started } : {}),
		...(input.state !== 'running' ? { published: Date.now() } : {}),
		...(input.selection ? { selection: input.selection } : {}),
		devices,
		problems: rows.slice(0, maxProblems),
		moreProblems: Math.max(0, rows.length - maxProblems),
		areas: [...AREAS.map(({ id, label }) => ({ id, label })), { id: OTHER_AREA, label: 'Other' }].filter((a) => devices.some((d) => d.areas[a.id])),
		totals,
		...(input.previous ? { previous: { run: input.previous.run, sha: input.previous.sha } } : {}),
		...(input.unchosen?.length ? { unchosen: unchosenOf(input.unchosen) } : {}),
		...(input.byHand?.length ? { byHand: input.byHand.map((d) => ({ ...d })) } : {}),
		notes: (input.notes ?? []).slice(0, 20)
	};
	return { report, details };
}

/** The words all the checks' names start with, up to a colon (`reduced motion`, `layer`), if any. */
function sharedWord(names: Set<string>) {
	const lists = [...names].map((n) => n.split(' '));
	const shared: string[] = [];
	for (let i = 0; lists.every((l) => l[i] !== undefined && l[i] === lists[0][i]); i++) shared.push(lists[0][i]);
	const words = shared.join(' ').split(':')[0].replace(/(\s+\d+(\s+of)?)+$/, '').trim();
	// The suite's kind of check alone (`flow`, `paint`) says nothing to a reader.
	return words && !/^(flow|layer|paint|fixture|scenario)$/i.test(words) ? words : undefined;
}

/** The devices on which nothing, or not all, ran: one row for each reason, so that none counts as passed. */
function notRun(devices: DeviceRow[]): ProblemRow[] {
	const WORD: Partial<Record<DeviceState, string>> = { 'not run': 'Did not run', cancelled: 'Cancelled', broken: 'Stopped' };
	const groups = new Map<string, DeviceRow[]>();
	for (const d of devices) {
		const word = WORD[d.state];
		if (!word) continue;
		// `Stopped early`, not `Stopped: stopped early`.
		const why = d.why ?? '';
		const title = !why ? word : why.toLowerCase().startsWith(word.toLowerCase().split(' ')[0]) ? why.charAt(0).toUpperCase() + why.slice(1) : `${word}: ${why}`;
		groups.set(title, [...(groups.get(title) ?? []), d]);
	}
	return [...groups].map(([title, list]) => ({
		id: problemId('not run', title),
		title,
		check: 'the device',
		area: OTHER_AREA,
		kind: 'unknown' as const,
		state: 'not run' as const,
		places: list.map((d) => ({ device: d.id, scenario: '' })),
		devices: list.length
	}));
}

/** The known reds (config/known.ts), each kind once with its reason and end date: kept apart from the failures. */
function knownReds(input: ModelInput, maxPlaces: number, idOf: Map<Scenario, string>): ProblemRow[] {
	const groups = new Map<string, { message: string; places: { job: JobResult; c: Configuration; s: Scenario }[] }>();
	for (const job of input.jobs)
		for (const c of job.configurations)
			for (const s of c.scenarios) {
				if (checkState(s) !== 'known') continue;
				const message = s.test.message ?? '';
				const key = s.test.name + '\n' + message.replace(/\d+(\.\d+)?/g, '#').slice(0, 200);
				const group = groups.get(key) ?? { message, places: [] };
				group.places.push({ job, c, s });
				groups.set(key, group);
			}
	return [...groups.values()].map((g) => {
		const first = g.places[0];
		for (const at of g.places) idOf.set(at.s, problemId(first.s.test.name, g.message));
		// `Known red until <day>: <reason> (run <id>; config/known.ts) (failed: <what the failure said>)`
		const known = /^Known red until (\d{4}-\d{2}-\d{2}): (.*?)(?: \(run [^)]*\))?(?: \(failed: |$)/s.exec(g.message);
		const said = /\(failed: ([\s\S]*?)\)?$/.exec(g.message)?.[1];
		return {
			id: problemId(first.s.test.name, g.message),
			title: plainTitle(first.s.test.name, said || (known ? known[2] : g.message)),
			detail: shorten(readable(g.message), 1500),
			check: first.s.test.name,
			area: areaOf(first.s),
			kind: 'unknown' as const,
			state: 'known' as const,
			...(known ? { known: { reason: shorten(known[2], 300), until: known[1] } } : {}),
			places: g.places.slice(0, maxPlaces).map((at) => place(input, at.job, at.c, at.s)),
			devices: new Set(g.places.map((at) => at.job.id)).size
		};
	});
}
