// The pull request's comment, kept small (about 10 KB) so it reads at a glance; the HTML report on R2
// and the job summaries hold the rest. Posted by the workflow (marocchino/sticky-pull-request-comment)
// from `comment.md`.
//
//   ## <verdict headline>
//   Commit · checks · configurations · links: job summaries, full report · jobs that did not finish
//   ### Top problems          the same check failing the same way is one problem, product first;
//                             each with where it failed, a film opened at that moment (`#t=`), the
//                             screenshot, the job summary, and how often it fails on main
//   ### Platforms             one table per platform: one row per configuration, or one per job (with
//                             its films) when the configurations do not fit
//   ### Appearance            every page with a picture that differs from main's, once, with a
//                             checkbox to approve it, its counts, worst difference and a link to its
//                             pictures in the HTML report (src/publish/visual.ts); never cut
//   Notes                     popups still answered, uploads skipped
// Detail is taken away step by step until the comment fits; past that it is cut, with every
// <details> closed, and the Appearance and notes kept whole. With very many changed pages their lines
// lose their details, so the comment stays under GitHub's limit of 65,536 characters.
import type { Target } from '../config/schema.ts';
import type { DeviceExtra } from '../report/contract.ts';
import type { Kind } from '../report/kind.ts';
import { browserLabel, cell, minutes, readable, runnerSystem, shorten, targetSystem } from '../report/names.ts';
import { day, holds } from './gate.ts';
import { type History, checkKey, stats } from './history.ts';
import { type Configuration, type JobResult, type Scenario, type Status, checks, failedScenarios, filmOf, isFailure } from './load.ts';
import { type Appearance, pageAnchor, pageMarker, restMarker, runMarker } from './visual.ts';

import { MARKER } from './github.ts';

export { MARKER };
/** The comment's size in bytes, before the pages to approve; GitHub's own limit is below. */
export const COMMENT_LIMIT = 10 * 1024;
/** GitHub's limit on a comment, in characters. */
export const GITHUB_LIMIT = 65_536;
/** Notes shown; the rest are counted. */
const MAX_NOTES = 8;

export interface Links {
	/** The public address of a file of the reports folder, once uploaded. */
	file(path: string): string | undefined;
	/** Where a job's summary is. */
	summary(job: JobResult): string | undefined;
	/** The public address of a baseline picture. */
	baseline?(key: string): string | undefined;
	/** The run's page, with every job summary. */
	run?: string;
	/** The HTML report. */
	report?: string;
}

export const noLinks: Links = { file: () => undefined, summary: () => undefined };

export interface CommentInput {
	jobs: JobResult[];
	sha: string;
	links: Links;
	notes?: string[];
	appearance?: Appearance;
	/** Changed pages that stay approved (src/publish/visual.ts `carryApprovals`), listed ticked. */
	approved?: Set<string>;
	history?: History;
	/** `YYYY-MM-DD`, for quarantines. */
	today?: string;
	limit?: number;
}

const PLATFORMS: [string, (t: Target) => boolean][] = [
	['Windows', (t) => t.kind === 'desktop' && t.runner.startsWith('windows')],
	['macOS', (t) => t.kind === 'desktop' && t.runner.startsWith('macos')],
	['Linux', (t) => t.kind === 'desktop'],
	['Older browsers', (t) => t.kind === 'old'],
	['Other browsers', (t) => t.kind === 'other'],
	['iPhone', (t) => t.kind === 'ios' && t.family === 'phone'],
	['iPad', (t) => t.kind === 'ios' && t.family === 'tablet'],
	['Android phones', (t) => t.kind === 'android' && t.family === 'phone'],
	['Android tablets', (t) => t.kind === 'android' && t.family === 'tablet'],
	['Android foldables', (t) => t.kind === 'android' && t.family === 'foldable'],
	['Every width', (t) => t.kind === 'sweep']
];
const ORDER = [...PLATFORMS.map(([name]) => name), 'iOS', 'Android', 'Other'];

/** The platform a job's table is under; from its device when the matrix did not say. */
export function platform(job: JobResult) {
	if (job.target) return PLATFORMS.find(([, test]) => test(job.target!))?.[0] ?? 'Other';
	const d = job.configurations.find((c) => c.device)?.device;
	if (!d) return 'Other';
	if (d.platform === 'ios') return 'iOS';
	if (d.platform === 'android') return 'Android';
	return /windows/i.test(d.system) ? 'Windows' : /mac/i.test(d.system) ? 'macOS' : 'Linux';
}

const ICON: Record<Status, string> = { passed: '✅', failed: '❌', broken: '💥', cancelled: '⏹️', 'not run': '⏳' };

const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

/** Whether a job that did not pass holds the gate: not report only, not quarantined. */
export function blocks(job: JobResult, today: string) {
	if (job.status === 'passed') return false;
	if (!job.target) return true;
	return !job.target.reportOnly && !holds(job.target, today);
}

function tags(job: JobResult, today: string) {
	const out: string[] = [];
	if (job.target?.reportOnly) out.push('report only');
	if (job.target && holds(job.target, today)) out.push(`quarantined until ${job.target.quarantine!.expires}`);
	return out;
}

/** A job by what it runs on, when its configurations are not known one by one. */
export function jobLabel(job: JobResult) {
	const t = job.target;
	if (!t) return job.id;
	if (t.kind === 'android') return `${targetSystem(t)} ${t.family} (${t.device})`;
	if (t.kind === 'ios') return `${t.device}, iOS ${t.version}`;
	if (t.kind === 'sweep') return `${runnerSystem(t.runner)}, pages ${t.shard + 1} of ${t.count}`;
	return runnerSystem(t.runner);
}

function jobBrowser(job: JobResult) {
	const d = job.configurations.find((c) => c.device)?.device;
	if (d) return browserLabel(d.browser, d.browserVersion) + (d.basedOn ? ` (${d.basedOn})` : '');
	const t = job.target;
	if (!t) return '';
	return browserLabel(t.browser, t.kind === 'old' ? String(t.old) : t.kind === 'android' ? t.browserVersion : undefined);
}

export function deviceLabel(job: JobResult, d: DeviceExtra) {
	if (d.platform === 'desktop') return job.target?.kind === 'sweep' ? jobLabel(job) : d.system;
	return [d.device, d.system, d.screen].filter(Boolean).join(' · ');
}

const passedIn = (c: Configuration) => c.scenarios.filter((s) => s.test.status === 'passed').length;

function configurationResult(job: JobResult, c: Configuration) {
	if (c.problem) return `💥 ${cell(shorten(c.problem, 100))}`;
	const failed = failedScenarios(c).length;
	const passed = passedIn(c);
	if (failed) return `❌ ${failed} failed, ${passed} passed`;
	if (c.device?.ended === undefined) return job.status === 'cancelled' ? '⏹️ cancelled' : `💥 stopped early, ${passed} passed`;
	return `✅ ${passed} passed`;
}

function jobResult(job: JobResult) {
	if (!job.configurations.length) return `${ICON[job.status]} ${cell(job.why ?? job.status)}`;
	const failed = job.configurations.reduce((n, c) => n + failedScenarios(c).length, 0);
	const passed = job.configurations.reduce((n, c) => n + passedIn(c), 0);
	if (job.status === 'failed') return `❌ ${failed} failed, ${passed} passed`;
	if (job.status === 'passed') return `✅ ${passed} passed`;
	return `${ICON[job.status]} ${cell(job.why ?? job.status)}, ${passed} passed`;
}

/** A Markdown link to a film, opened a moment before the scenario; '' when not uploaded. */
export function filmLink(links: Links, c: Configuration, s?: Scenario, label?: string) {
	const film = filmOf(c, s);
	const url = film && links.file(film.path);
	return url ? `[${label ?? film.label}](${url}${film.seconds ? `#t=${film.seconds}` : ''})` : '';
}

interface Place {
	job: JobResult;
	configuration: Configuration;
	scenario: Scenario;
}

export interface Problem {
	check: string;
	message: string;
	kinds: Set<Kind>;
	places: Place[];
}

const KIND_ORDER: Kind[] = ['product', 'unknown', 'infrastructure'];

/** The same check failing the same way in several places is one problem; the product's come first. */
export function problems(jobs: JobResult[]): Problem[] {
	const groups = new Map<string, Problem>();
	for (const job of jobs)
		for (const configuration of job.configurations)
			for (const scenario of configuration.scenarios.filter(isFailure)) {
				const check = scenario.test.name.replace(/ (\d+x\d+|\d+(\.\d+)?%?)$/, '');
				const message = readable(scenario.test.message) || 'failed';
				const key = check + '\n' + message.replace(/\d+(\.\d+)?/g, '#').slice(0, 160);
				const group = groups.get(key) ?? { check, message, kinds: new Set<Kind>(), places: [] };
				group.kinds.add(scenario.extra.kind ?? 'unknown');
				group.places.push({ job, configuration, scenario });
				groups.set(key, group);
			}
	const rank = (p: Problem) => Math.min(...[...p.kinds].map((k) => KIND_ORDER.indexOf(k)));
	return [...groups.values()].sort((a, b) => rank(a) - rank(b) || b.places.length - a.places.length);
}

type Tables = 'configurations' | 'mixed' | 'jobs' | 'failing-jobs' | 'platforms';
interface Detail {
	problems: number;
	places: number;
	text: number;
	tables: Tables;
}
const LEVELS: Detail[] = [
	{ problems: 10, places: 5, text: 300, tables: 'configurations' },
	{ problems: 8, places: 3, text: 200, tables: 'mixed' },
	{ problems: 6, places: 2, text: 160, tables: 'jobs' },
	{ problems: 5, places: 1, text: 120, tables: 'failing-jobs' },
	{ problems: 3, places: 1, text: 100, tables: 'platforms' },
	{ problems: 0, places: 0, text: 0, tables: 'platforms' }
];
/** Above this many configurations, a platform's table at `mixed` has a row per job. */
const MIXED_ROWS = 10;

/** Closes every <details> a cut left open. */
function closeDetails(text: string) {
	const open = (text.match(/<details[\s>]/g) ?? []).length - (text.match(/<\/details>/g) ?? []).length;
	return open > 0 ? text + '\n\n' + Array.from({ length: open }, () => '</details>').join('\n') + '\n' : text;
}

export function renderComment(input: CommentInput): string {
	const { jobs, links } = input;
	const today = input.today ?? day(new Date());
	const limit = input.limit ?? COMMENT_LIMIT;
	const found = problems(jobs);
	const notPassing = jobs.filter((j) => j.status === 'failed' || j.status === 'broken');
	const unfinished = jobs.filter((j) => j.status === 'cancelled' || j.status === 'not run');
	const blocking = jobs.filter((j) => blocks(j, today));
	const unapproved = (input.appearance?.pages ?? []).filter((p) => !input.approved?.has(p.page));
	const finished = jobs.length - unfinished.length;
	const configurations = jobs.reduce((n, j) => n + j.configurations.length, 0);
	const holding = blocking.length > 0 || unapproved.length > 0;
	const title = notPassing.length
		? `## ${blocking.length ? '❌' : '⚠️'} ${plural(found.length, 'problem')} on ${notPassing.length} of ${plural(finished, 'finished job')}` +
			(blocking.length ? '' : ' (all quarantined or report only)')
		: unfinished.length
			? `## ${holding ? '⏳' : '✅'} ${finished} of ${plural(jobs.length, 'job')} finished, all passing`
			: unapproved.length
				? `## 👀 All ${plural(jobs.length, 'job')} pass; ${plural(unapproved.length, 'changed page')} to approve`
				: `## ✅ All ${plural(jobs.length, 'job')} pass`;
	const facts = [
		`Commit \`${input.sha.slice(0, 7) || 'unknown'}\``,
		`${plural(checks(jobs), 'check')} on ${plural(configurations, 'configuration')}`,
		...(links.run ? [`[job summaries](${links.run})`] : []),
		...(links.report ? [`[full report](${links.report})`] : []),
		...(unfinished.length ? [`${plural(unfinished.length, 'job')} did not finish`] : [])
	];
	const popups = new Map<string, number>();
	for (const j of jobs) for (const c of j.configurations) for (const name of c.device?.unprevented ?? []) popups.set(name, (popups.get(name) ?? 0) + 1);
	const allNotes = [
		...(popups.size ? [`Popups answered although setup should have prevented them: ${[...popups].map(([n, k]) => `${cell(n)} (${k})`).join(', ')}`] : []),
		...(input.notes ?? []).map(cell)
	];
	// Notes are capped first: they never push the marker or the pages to approve out.
	const notes = allNotes.slice(0, MAX_NOTES).map((n) => shorten(n, 300));
	if (allNotes.length > MAX_NOTES) notes.push(`${plural(allNotes.length - MAX_NOTES, 'more note')} in the job summary.`);
	const notesText = notes.length ? '\n' + notes.map((n) => `- ${n}`).join('\n') + '\n' : '';
	const headText = [MARKER, title, '', facts.join(' · '), ''].join('\n') + '\n';
	// The pages to approve get what GitHub's limit leaves after the body's own limit and the notes.
	const budget = GITHUB_LIMIT - limit - notesText.length - headText.length - 400;
	const lines = appearance(input.appearance, links, input.approved, input.sha, budget);
	const tailText = (lines.length ? '\n' + lines.join('\n') + '\n' : '') + notesText;

	const body = (detail: Detail) => {
		const out: string[] = [];
		if (found.length && detail.problems) {
			out.push('### Top problems', '');
			for (const problem of found.slice(0, detail.problems)) out.push(...renderProblem(problem, detail, links, input.history), '');
			if (found.length > detail.problems)
				out.push(`${plural(found.length - detail.problems, 'more problem')} in the ${links.report ? `[full report](${links.report})` : 'job summaries'}.`, '');
		}
		out.push(...renderPlatforms(jobs, detail.tables, links, today));
		return out.join('\n') + '\n';
	};
	// `limit` is for the marker, headline and body; the pages to approve and the notes come after,
	// never cut, within GitHub's limit.
	const room = limit - Buffer.byteLength(headText);
	for (const detail of LEVELS) {
		const text = body(detail);
		if (Buffer.byteLength(text) <= room) return headText + text + tailText;
	}
	// Still too long: the body is cut on a line, with a pointer to the rest; the marker, headline, pages
	// to approve and notes stay whole.
	const ending = `\n… cut to fit. ${links.report ? `[The full report](${links.report})` : 'The job summaries'} has everything.\n`;
	let cut = body(LEVELS[LEVELS.length - 1]);
	while (cut && Buffer.byteLength(closeDetails(cut)) + Buffer.byteLength(ending) > room) {
		const line = cut.lastIndexOf('\n', cut.length - 2);
		cut = line > 0 ? cut.slice(0, line) : cut.slice(0, Math.max(0, cut.length - 100));
	}
	return headText + closeDetails(cut) + ending + tailText;
}

function renderProblem(problem: Problem, detail: Detail, links: Links, history?: History) {
	const configurations = new Set(problem.places.map((p) => p.configuration)).size;
	const kinds = [...problem.kinds].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b)).join(' or ');
	const first = problem.places[0];
	const onMain = history ? stats(history.checks[checkKey(first.job.id, first.configuration, first.scenario)]) : undefined;
	const main =
		onMain && onMain.runs >= 3
			? ` · on main: failed ${onMain.failures} of the last ${onMain.runs} runs${onMain.flakeRate ? `, flips ${Math.round(onMain.flakeRate * 100)}% of the time` : ''}`
			: '';
	const out = [
		`**${cell(shorten(problem.check, 120))}** · ${plural(configurations, 'configuration')} · ${kinds}${main}`,
		...(detail.text ? [`> ${cell(shorten(problem.message, detail.text))}`] : [])
	];
	const seen = new Set<Configuration>();
	const lines: string[] = [];
	for (const place of problem.places) {
		if (seen.has(place.configuration)) continue;
		seen.add(place.configuration);
		const d = place.configuration.device;
		const where = d ? `${deviceLabel(place.job, d)} · ${browserLabel(d.browser, d.browserVersion)}` : place.job.id;
		const screenshot = place.scenario.extra.screenshot && links.file(`${place.configuration.dir}/${place.scenario.extra.screenshot}`);
		const summary = links.summary(place.job);
		lines.push(
			[`- ${cell(where)}`, filmLink(links, place.configuration, place.scenario), screenshot ? `[screen](${screenshot})` : '', summary ? `[job](${summary})` : '']
				.filter(Boolean)
				.join(' · ')
		);
	}
	out.push(...lines.slice(0, detail.places));
	if (lines.length > detail.places && detail.places) out.push(`- and ${lines.length - detail.places} more`);
	return out;
}

function renderPlatforms(jobs: JobResult[], tables: Tables, links: Links, today: string) {
	const byPlatform = new Map<string, JobResult[]>();
	for (const job of jobs) byPlatform.set(platform(job), [...(byPlatform.get(platform(job)) ?? []), job]);
	const names = [...byPlatform.keys()].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
	if (tables === 'platforms') {
		const out = ['### Platforms', '', '| Platform | Passed | Not passing | Did not finish |', '| --- | ---: | ---: | ---: |'];
		for (const name of names) {
			const own = byPlatform.get(name)!;
			const bad = own.filter((j) => j.status === 'failed' || j.status === 'broken').length;
			const open = own.filter((j) => j.status === 'cancelled' || j.status === 'not run').length;
			out.push(`| ${bad ? '❌' : open ? '⏳' : '✅'} ${name} | ${own.length - bad - open} | ${bad || ''} | ${open || ''} |`);
		}
		return [...out, ''];
	}
	const out = ['### Platforms', ''];
	for (const name of names) {
		const own = byPlatform.get(name)!;
		const bad = own.filter((j) => j.status !== 'passed');
		const rows = own.reduce((n, j) => n + Math.max(1, j.configurations.length), 0);
		const perJob = tables === 'jobs' || tables === 'failing-jobs' || (tables === 'mixed' && rows > MIXED_ROWS);
		out.push(
			`<details${bad.length ? ' open' : ''}><summary>${bad.length ? (bad.some((j) => blocks(j, today)) ? '❌' : '⚠️') : '✅'} <b>${name}</b>: ${plural(own.length, 'job')}${bad.length ? `, ${bad.length} not passing` : ''}</summary>`,
			''
		);
		if (perJob) {
			const shown = tables === 'failing-jobs' ? bad : own;
			if (shown.length) {
				out.push('| Job | Browser | Configurations | Result | Films |', '| --- | --- | ---: | --- | --- |');
				for (const job of shown) {
					const summary = links.summary(job);
					const expected = job.target?.kind === 'android' ? job.target.screens.length : 1;
					const extra = tags(job, today);
					const films = job.configurations
						.map((c, i) => filmLink(links, c, undefined, String(i + 1)))
						.filter(Boolean)
						.join(' ');
					out.push(
						`| ${summary ? `[${cell(job.id)}](${summary})` : cell(job.id)} | ${cell(jobBrowser(job))} | ${job.configurations.length} of ${expected} | ${jobResult(job)}${extra.length ? ` · ${extra.join(', ')}` : ''} | ${films} |`
					);
				}
			}
			if (tables === 'failing-jobs' && own.length > shown.length) out.push('', `${plural(own.length - shown.length, 'more job')} passed.`);
		} else {
			out.push('| Device | Browser | Result | Time | Film |', '| --- | --- | --- | --- | --- |');
			for (const job of own) {
				const extra = tags(job, today);
				const suffix = extra.length ? ` · ${extra.join(', ')}` : '';
				const summary = links.summary(job);
				if (!job.configurations.length) {
					out.push(`| ${summary ? `[${cell(jobLabel(job))}](${summary})` : cell(jobLabel(job))} | ${cell(jobBrowser(job))} | ${jobResult(job)}${suffix} | | |`);
					continue;
				}
				for (const c of job.configurations) {
					const d = c.device;
					const label = d ? deviceLabel(job, d) : c.dir;
					const died = d?.died.length ? ` · restarted ×${d.died.length}` : '';
					const time = d?.ended !== undefined ? minutes(d.ended - d.started) : '';
					out.push(
						`| ${summary ? `[${cell(label)}](${summary})` : cell(label)} | ${cell(d ? browserLabel(d.browser, d.browserVersion) + (d.basedOn ? ` (${d.basedOn})` : '') : jobBrowser(job))} | ${configurationResult(job, c)}${died}${suffix} | ${time} | ${filmLink(links, c)} |`
					);
				}
			}
		}
		out.push('', '</details>', '');
	}
	return out;
}

/**
 * Every changed page once, with its checkbox: the approvals the gate reads. Within `budget`
 * characters: each page with its details, else briefly, else barely (its name and hidden marker);
 * else the first pages barely and one checkbox for the rest (src/publish/visual.ts).
 */
function appearance(a: Appearance | undefined, links: Links, approved: Set<string> | undefined, head: string, budget: number) {
	if (!a) return [];
	const base = a.base ? ` (\`${a.base.slice(0, 7)}\`)` : '';
	if (a.error) return [`**Appearance:** the gate fails: ${cell(a.error)}`];
	if (a.skipped) return [`**Appearance:** ${cell(a.skipped)}`];
	const run = runMarker(a.run ?? '', a.head ?? head, a.pages.length);
	if (!a.pages.length) return [`**Appearance:** all ${plural(a.compared, 'picture')} look as on main${base}.`, run];
	const pictures = a.pages.reduce((n, p) => n + p.pictures.length, 0);
	const ticked = a.pages.filter((p) => approved?.has(p.page)).length;
	const intro = [
		'### Appearance',
		'',
		`${plural(a.pages.length, 'page')} look different from main${base} or are new, in ${plural(pictures, 'picture')}. Tick a page to approve its new look, then re-run the gate job: it passes once every page is ticked (${ticked} of ${a.pages.length} so far). A ticked page whose pictures change again is unticked.`,
		''
	];
	const box = (page: string) => `- [${approved?.has(page) ? 'x' : ' '}]`;
	const line = (p: Appearance['pages'][number], detail: 'full' | 'brief' | 'bare') => {
		if (detail === 'bare') return `${box(p.page)} ${cell(shorten(p.page, 40))} ${pageMarker(p.page)}`;
		const name = `${box(p.page)} **${cell(shorten(p.page, 80))}**`;
		if (detail === 'brief') return `${name} ${pageMarker(p.page)}`;
		const fresh = p.pictures.filter((c) => c.fresh).length;
		const compared = p.pictures.filter((c) => !c.fresh);
		const worst = !compared.length
			? 'new: no baseline'
			: (compared.some((c) => c.otherSize) ? 'another size' : `up to ${Math.max(1, Math.round(Math.max(...compared.map((c) => c.share)) * 100))}%`) +
				(fresh ? `, ${fresh} new: no baseline` : '');
		const see = links.report ? ` · [see them](${links.report}#${pageAnchor(p.page)})` : '';
		return `${name} · ${plural(p.pictures.length, 'picture')} on ${plural(p.targets, 'target')} · ${worst}${see} ${pageMarker(p.page)}`;
	};
	const size = (list: string[]) => list.reduce((n, l) => n + l.length + 1, 0);
	const fixed = size(intro) + run.length + 1;
	for (const detail of ['full', 'brief', 'bare'] as const) {
		const all = a.pages.map((p) => line(p, detail));
		if (fixed + size(all) <= budget) return [...intro, ...all, run];
	}
	// The first pages, then one checkbox for the rest, which approves exactly those (count and hash).
	const names = a.pages.map((p) => p.page);
	const restLine = (from: number) => {
		const rest = names.slice(from);
		const all = rest.every((page) => approved?.has(page));
		const see = links.report ? ` in the [full report](${links.report}#appearance)` : ' in the full report';
		return `- [${all ? 'x' : ' '}] **Approve the ${rest.length} further pages listed${see}** ${restMarker(from, rest)}`;
	};
	const shown: string[] = [];
	let used = fixed + restLine(0).length + 1;
	for (const p of a.pages) {
		const l = line(p, 'bare');
		if (used + l.length + 1 > budget) break;
		shown.push(l);
		used += l.length + 1;
	}
	return [...intro, ...shown, restLine(shown.length), run];
}
