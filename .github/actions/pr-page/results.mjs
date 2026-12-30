// A workflow's results for the pull request's page: one file a part (results/<sha>/<part>.json),
// from what its jobs already write, read here and never run: Gradle's and other JUnit XML reports. A
// part without reports is handed in with its job's state alone; the page then links the job.
//
//   node results.mjs <out folder> <sha> <run address>    (the parts on stdin, one JSON object a line:
//                                                         {"part","state","format","files"}, the state
//                                                         one job's result or several, see stateOf)
//
// Plain Node, no packages: the action runs it on the runner as it is. What the reports say is kept as
// text, cut to a size, and grouped by cause: the same failure in many tests is one row with their count.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** GitHub's job results in the page's words. */
const STATES = { success: 'passed', failure: 'failed', cancelled: 'cancelled', skipped: 'skipped' };
const MAX_CAUSES = 30;
/** Failed tests kept by name: for each cause, and in all, so that the page can list them whole. */
const MAX_TESTS_PER_CAUSE = 500;
const MAX_TESTS = 2000;
const MAX_TEXT = 600;

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** A character by its number, when there is one: a reference out of range stays as it was written. */
const character = (n) => (Number.isInteger(n) && n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : undefined);
const unescape = (text) =>
	text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => (e[0] === '#' ? (character(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) ?? all) : (entities[e] ?? all)));
/** Attributes in either quotes; a `>` inside one is text, not the tag's end. */
const attributes = (text) => Object.fromEntries([...text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, k, d, q]) => [k, unescape(d ?? q)]));
/** A start tag's attributes, up to its end: quoted values may hold `>`. */
const ATTRIBUTES = `((?:[^>"']|"[^"]*"|'[^']*')*?)`;
const TESTCASE = new RegExp(`<testcase\\b${ATTRIBUTES}(?:\\/>|>([\\s\\S]*?)<\\/testcase>)`, 'g');
const FAILURE = new RegExp(`<(failure|error)\\b${ATTRIBUTES}(?:\\/>|>([\\s\\S]*?)<\\/\\1>)`);
/**
 * What is text and not markup: CDATA (printed output, stack traces) escaped in place, comments gone, in
 * one pass, so that a `<!--` printed in one test's output does not take the tests after it along.
 */
const textOnly = (xml) => xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t) => (t === undefined ? '' : t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')));
const cut = (text, max = MAX_TEXT) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The test cases of one JUnit report, each with its failure if it failed. */
export function junit(xml) {
	const cases = [];
	for (const m of textOnly(xml).matchAll(TESTCASE)) {
		const at = attributes(m[1]);
		const body = m[2] ?? '';
		const failure = FAILURE.exec(body);
		const skipped = /<skipped\b/.test(body);
		const said = failure ? attributes(failure[2]).message || unescape(failure[3] ?? '').trim().split('\n')[0] || failure[1] : undefined;
		cases.push({ name: at.name ?? '', where: at.file ?? at.classname ?? '', skipped, ...(said !== undefined ? { failed: cut(said.trim()) } : {}) });
	}
	return cases;
}

/** Every file under a folder (or the file itself) whose name ends so. */
export function filesUnder(path, ending = '.xml') {
	let stat;
	try {
		stat = statSync(path);
	} catch {
		return [];
	}
	if (stat.isFile()) return path.endsWith(ending) ? [path] : [];
	return readdirSync(path, { withFileTypes: true }).flatMap((e) => filesUnder(join(path, e.name), ending));
}

/** A part's results: its state, how many tests ran and failed, and the failures grouped by cause. */
/**
 * A part's state from its jobs' results, one or several with spaces between ("success skipped"):
 * failed when one failed (or is no result GitHub gives), else cancelled when one was, else passed when
 * one passed, else skipped.
 */
export function stateOf(results) {
	const each = String(results ?? '').split(/\s+/).filter(Boolean).map((r) => STATES[r] ?? 'failed');
	for (const state of ['failed', 'cancelled', 'passed']) if (each.includes(state)) return state;
	return each.length ? 'skipped' : 'failed';
}

export function summarize(part, root = '.') {
	const state = stateOf(part.state);
	const out = { part: part.part, state };
	if (part.format !== 'junit' || !part.files) return out;
	// A report that cannot be read costs only itself.
	const cases = filesUnder(join(root, part.files)).flatMap((file) => {
		try {
			return junit(readFileSync(file, 'utf8')).map((c) => ({ ...c, report: relative(root, file).replace(/\\/g, '/') }));
		} catch (error) {
			console.warn(`Not read: ${relative(root, file)} (${error instanceof Error ? error.message : error})`);
			return [];
		}
	});
	if (!cases.length) return out;
	const causes = new Map();
	let kept = 0;
	for (const c of cases.filter((x) => x.failed !== undefined)) {
		const key = c.failed.replace(/\d+/g, '#');
		const cause = causes.get(key) ?? { cause: c.failed, count: 0, tests: [] };
		cause.count++;
		if (cause.tests.length < MAX_TESTS_PER_CAUSE && kept < MAX_TESTS) {
			cause.tests.push({ name: cut(c.name, 200), where: cut(c.where, 200) });
			kept++;
		}
		causes.set(key, cause);
	}
	const failures = [...causes.values()].sort((a, b) => b.count - a.count);
	return {
		...out,
		tests: cases.filter((c) => !c.skipped).length,
		failed: failures.reduce((n, f) => n + f.count, 0),
		failures: failures.slice(0, MAX_CAUSES),
		...(failures.length > MAX_CAUSES ? { moreCauses: failures.length - MAX_CAUSES } : {})
	};
}

/** Reads the parts, one JSON object a line; a line that is no part is refused. */
export function parts(text) {
	return text
		.split('\n')
		.map((l) => l.trim())
		.filter(Boolean)
		.map((line) => {
			const p = JSON.parse(line);
			if (typeof p.part !== 'string' || !/^[a-z][a-z0-9-]*$/.test(p.part)) throw Error(`Not a part: ${line}`);
			if (p.files !== undefined && (typeof p.files !== 'string' || p.files.split(/[\\/]/).includes('..'))) throw Error(`Not a folder of reports: ${p.files}`);
			return p;
		});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const [out, sha, run] = process.argv.slice(2);
	if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw Error(`Not a commit: ${sha}`);
	mkdirSync(out, { recursive: true });
	for (const part of parts(readFileSync(0, 'utf8'))) {
		const result = { version: 1, sha, ...(run ? { run } : {}), at: Date.now(), ...summarize(part) };
		writeFileSync(join(out, `${part.part}.json`), JSON.stringify(result));
		console.log(`${part.part}: ${result.state}${result.failed ? `, ${result.failed} failed` : ''}`);
	}
}
