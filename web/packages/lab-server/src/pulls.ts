import type { Env } from './env.ts';
import type { PullPage, PullPart } from './protocol.ts';
import { isRecord } from './schema.ts';

const WAIT_MS = 8000;
/** Its files are written again with every push, and nobody needs them to the second. */
const KEEP_S = 60;
/** Of everything that went wrong the worst is told; the checks page has the rest. */
const MAX_CAUSES = 5;
const MAX_TEXT = 300;
const STATES: readonly unknown[] = ['passed', 'failed', 'cancelled', 'skipped'];

async function file(url: string): Promise<Record<string, unknown> | null> {
	try {
		const found = await fetch(url, {
			signal: AbortSignal.timeout(WAIT_MS),
			cf: { cacheTtl: KEEP_S }
		});
		const body: unknown = found.ok ? await found.json() : null;
		return isRecord(body) ? body : null;
	} catch {
		return null;
	}
}

const records = (v: unknown) => (Array.isArray(v) ? v.filter(isRecord) : []);
const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
const count = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);
const texts = (v: unknown) =>
	Array.isArray(v) ? v.filter((one) => typeof one === 'string').slice(0, 100) : [];

/** The page of a workflow's run, which tells what belongs together. */
function runUrl(v: unknown): string | null {
	const url = typeof v === 'string' ? URL.parse(v) : null;
	return url?.protocol === 'https:' && url.hostname === 'github.com' ? url.href : null;
}

function linksOf(
	web: Record<string, unknown> | null,
	android: Record<string, unknown> | null,
	landing: Record<string, unknown> | null
): PullPage['links'] {
	const links: PullPage['links'] = [];
	const add = (
		what: PullPage['links'][number]['what'],
		url: unknown,
		sha: unknown,
		size?: unknown
	) => {
		if (typeof url !== 'string' || URL.parse(url)?.protocol !== 'https:') return;
		if (typeof sha !== 'string') return;
		links.push({
			what,
			url,
			sha,
			// Written without the space between the number and the unit.
			...(typeof size === 'string' ? { size: size.replace(/(\d)([A-Z])/, '$1 $2') } : {})
		});
	};
	add('web', web?.live, web?.sha);
	add('web-demo', web?.demo, web?.sha);
	const apks = [
		['android', android?.dev],
		['android-demo', android?.demo]
	] as const;
	for (const [what, apk] of apks) if (isRecord(apk)) add(what, apk.url, android?.sha, apk.size);
	add('landing', landing?.url, landing?.sha);
	return links;
}

/** What each part of the checks handed in once it was done. */
async function partsOf(base: string, commit: string): Promise<PullPart[]> {
	const registry = await file(`${base}/checks.json`);
	const known = records(registry?.sections)
		.flatMap((section) => records(section.parts))
		.filter((part) => typeof part.id === 'string' && /^[a-z][a-z0-9-]*$/.test(part.id))
		// It only says again how the others did.
		.filter((part) => part.summary !== true);
	const found = await Promise.all(
		known.map(async ({ id, label }): Promise<PullPart | null> => {
			const result = await file(`${base}/results/${commit}/${id as string}.json`);
			const run = runUrl(result?.run);
			if (!result || !run || !STATES.includes(result.state)) return null;
			return {
				name: text(label) || (id as string),
				state: result.state as PullPart['state'],
				run,
				tests: count(result.tests),
				failed: count(result.failed),
				causes: records(result.failures)
					.slice(0, MAX_CAUSES)
					.map((f) => ({
						cause: text(f.cause),
						count: count(f.count),
						test: text(records(f.tests)[0]?.name)
					}))
			};
		})
	);
	return found.filter((part) => part !== null);
}

/** How the web app did on real devices; null until that report is finished. */
async function devicesOf(base: string, commit: string): Promise<PullPage['devices']> {
	const latest = await file(`${base}/latest.json`);
	const folder = typeof latest?.folder === 'string' ? latest.folder : '';
	const path = /^\.\.\/\.\.\/(runs\/\d+\/\d+)\/$/.exec(folder)?.[1];
	if (latest?.sha !== commit || !path) return null;
	const report = await file(new URL(`../../${path}/report.json`, `${base}/`).href);
	const totals = isRecord(report?.totals) ? report.totals.devices : null;
	const run = isRecord(report?.run) ? runUrl(report.run.url) : null;
	// A run that is stopped leaves its report as it was when the devices started.
	if (!run || !isRecord(totals) || report?.state === 'running') return null;
	// Those that were known before, or fail nothing, don't need anyone now.
	const problems = records(report?.problems).filter((p) => p.state !== 'known');
	const all = Object.values(totals).reduce<number>((sum, n) => sum + count(n), 0);
	return {
		run,
		all,
		passed: count(totals.passed),
		failed: count(totals.failed),
		problems: problems
			.slice(0, MAX_CAUSES)
			.map((p) => ({ title: text(p.title), devices: count(p.devices) })),
		more: Math.max(0, problems.length - MAX_CAUSES) + count(report?.moreProblems)
	};
}

/**
 * What the CI wrote next to a pull request's checks page: where to try it out, and what was found of a
 * commit. Its files are public, but don't let other sites' pages read them.
 */
export async function pullPage(env: Env, pull: string, commit: string | null): Promise<PullPage> {
	const page: PullPage = {
		page: null,
		links: [],
		parts: [],
		devices: null,
		missing: { android: [], web: [] }
	};
	if (!env.CI_PAGES) return page;
	const base = `${env.CI_PAGES}/pr/${pull}`;
	const names = ['head', 'web', 'android', 'landing', 'android-screenshots', 'web-screenshots'];
	const [head, web, android, landing, androidShots, webShots] = await Promise.all(
		names.map((name) => file(`${base}/links/${name}.json`))
	);
	page.links = linksOf(web, android, landing);
	// Without its newest commit there is no page, and nothing was handed in.
	if (!head) return page;
	page.page = `${base}/index.html`;
	if (!commit) return page;
	const missing = (notice: Record<string, unknown> | null) =>
		notice?.sha === commit ? texts(notice.missing) : [];
	page.missing = { android: missing(androidShots), web: missing(webShots) };
	[page.parts, page.devices] = await Promise.all([partsOf(base, commit), devicesOf(base, commit)]);
	return page;
}
