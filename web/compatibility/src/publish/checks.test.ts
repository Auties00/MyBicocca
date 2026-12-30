// The pull request's checks: the registry of its parts (src/publish/page/checks.json), the workflows
// that hand their results to the page, and what results.mjs reads of their reports.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
// @ts-expect-error: plain JavaScript of the action, without types.
import * as actionQr from '../../../../.github/actions/pr-page/qr.mjs';
// @ts-expect-error: plain JavaScript of the action, without types.
import { junit, parts, stateOf, summarize } from '../../../../.github/actions/pr-page/results.mjs';
// @ts-expect-error: plain JavaScript of the action, without types.
import { WAITS } from '../../../../.github/actions/pull-request/run.mjs';
import { renderSVG } from 'uqr';
import { MERGED_JOB } from './earlier.ts';
import { addresses, qrFile, qrSvg } from './page/qr.ts';

const repo = (path: string) => readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), 'utf8').replaceAll('\r\n', '\n');
const registry = JSON.parse(repo('web/compatibility/src/publish/page/checks.json')) as {
	notOnPullRequests: string[];
	sections: { id: string; workflow: string; parts: { id: string; label: string; jobs?: string[]; devices?: boolean; results?: string; summary?: boolean }[] }[];
};
const workflows = fileURLToPath(new URL('../../../../.github/workflows/', import.meta.url));
/** A workflow's jobs, by id, with their names as written. */
function jobsOf(text: string) {
	const block = text.split('\njobs:\n')[1] ?? '';
	// A name that depends on the run is the one after `||`: what the job is called when it does its work.
	const written = (name: string) => /^\$\{\{ .* \|\| '(.*)' \}\}$/.exec(name)?.[1] ?? name.replace(/^"|"$/g, '');
	return [...block.matchAll(/^  ([\w-]+):\n((?: {4}.*\n|\n)*)/gm)].map(([, id, body]) => ({ id, name: written(/^ {4}name: (.+)$/m.exec(body)?.[1] ?? id), body }));
}

describe('the registry of a pull request’s parts', () => {
	test('names only jobs its workflows have', () => {
		for (const section of registry.sections) {
			const names = jobsOf(repo(`.github/workflows/${section.workflow}`)).map((j) => j.name);
			for (const part of section.parts)
				for (const job of part.jobs ?? []) assert.ok(names.some((n) => n === job || n.startsWith(`${job}\${{`) || n.startsWith(`${job} / \${{`)), `${section.workflow} has no job “${job}” (${part.id})`);
		}
	});

	test('names jobs as GitHub names them in a real run of each workflow, so that a renamed job fails here', () => {
		// fixtures/jobs-recorded.json: the job names GitHub listed for one run of each workflow (the hand-in
		// job is newer than those runs). A job of a called workflow is `<caller> / <its job>`.
		const recorded = JSON.parse(readFileSync(fileURLToPath(new URL('./fixtures/jobs-recorded.json', import.meta.url)), 'utf8')) as { workflows: Record<string, { jobs: string[] }> };
		const groups = ['Android 9 to 13', 'Android 14 to 17', 'Linux', 'Older browsers', 'Windows', 'iOS and macOS'];
		for (const section of registry.sections) {
			const names = recorded.workflows[section.workflow]?.jobs;
			assert.ok(names?.length, `a recorded run of ${section.workflow}`);
			for (const part of section.parts) {
				if (part.devices) {
					assert.ok(names.some((n) => groups.some((g) => n.startsWith(`${g} / `))), `${section.workflow}: a device's job`);
					continue;
				}
				for (const job of part.jobs ?? []) assert.ok(names.some((n) => n === job || n.startsWith(`${job} / `)), `${section.workflow}: GitHub names no job “${job}” (${part.id})`);
			}
		}
	});

	test('holds every job of its workflows, but the hand-in, the one that tells GitHub and those that never run on a pull request', () => {
		for (const section of registry.sections) {
			const named = section.parts.flatMap((p) => p.jobs ?? []);
			for (const job of jobsOf(repo(`.github/workflows/${section.workflow}`))) {
				// A job of the matrix is one of the devices, named by its group.
				if (job.name.startsWith('${{ matrix.group }}') || job.name === 'Hand in the results' || job.name === 'Tell the pull request') continue;
				// These say something of the run, and check nothing.
				if (job.name === WAITS || job.name.startsWith(MERGED_JOB)) continue;
				const name = job.name.replace(/( \/ )?\$\{\{.*$/, '');
				assert.ok(named.includes(name) || registry.notOnPullRequests.includes(name), `${section.workflow}: “${job.name}” (${job.id}) is in no part`);
			}
		}
	});

	test('the gate sums up the web app’s parts: named so, and the only part that does', () => {
		const summing = registry.sections.flatMap((s) => s.parts.filter((p) => p.summary).map((p) => [s.id, p.id, p.label]));
		assert.deepEqual(summing, [['web', 'gate', 'All of the above']]);
		assert.match(repo('web/compatibility/src/publish/page/page.js'), /const counted = \(p\) => !p\.summary \|\| p\.unexplained;/, 'counted only where nothing else failed');
	});

	test('has a section for every workflow a pull request runs, the page’s own left out', () => {
		// The triggers: what is under `on:`, up to the next key of the file's top.
		const triggers = (text: string) => (text.split('\non:\n')[1] ?? '').split(/\n(?=\S)/)[0];
		const onPullRequests = readdirSync(workflows).filter((f) => /^ {2}pull_request:/m.test(triggers(repo(`.github/workflows/${f}`))));
		assert.deepEqual(onPullRequests.filter((f) => f !== 'pr-page.yml').sort(), registry.sections.map((s) => s.workflow).sort());
		const ids = registry.sections.flatMap((s) => s.parts.map((p) => p.id));
		assert.equal(new Set(ids).size, ids.length, 'each part once');
	});

	test('each of those workflows hands in the results of its parts, with no secret in a job that tests', () => {
		for (const section of registry.sections) {
			const text = repo(`.github/workflows/${section.workflow}`);
			const jobs = jobsOf(text);
			const results = jobs.find((j) => j.id === 'results');
			assert.ok(results, `${section.workflow} has no job handing in its results`);
			assert.match(results.body, /\n {4}if: always\(\) && (needs\.(start|changes)\.outputs\.own == 'true'|.*github\.event\.pull_request\.head\.repo\.full_name == github\.repository)/, `${section.workflow}: from this repository only, whatever came before`);
			assert.ok(results.body.includes('\n        uses: ./.github/actions/pr-page\n') && results.body.includes('\n          name: results\n'), section.workflow);
			const handed = [...results.body.matchAll(/\{"part":"([a-z0-9-]+)"/g)].map((m) => m[1]);
			assert.deepEqual(handed.sort(), section.parts.filter((p) => !p.devices).map((p) => p.id).sort(), `${section.workflow} hands in each of its parts`);
			// The hand-in job needs the others; a job that tests gets no Cloudflare key for it.
			for (const job of jobs.filter((j) => j.id !== 'results' && section.parts.some((p) => p.jobs?.includes(j.name))))
				assert.ok(!/needs\.results|pr-page[\s\S]*name: results/.test(job.body), `${section.workflow}: ${job.id}`);
		}
	});
});

describe('what results.mjs reads of a workflow’s reports', () => {
	const dir = mkdtempSync(join(tmpdir(), 'results-'));
	after(() => rmSync(dir, { recursive: true, force: true }));

	test('reads JUnit reports: passed, failed with a message or a body, errors, and skipped tests', () => {
		const cases = junit(
			[
				'<testsuite>',
				'<testcase name="opens the &quot;calendar&quot;" classname="it.Calendar"/>',
				'<testcase name="saves" classname="it.Store"><failure message="expected 2 but was 3" type="AssertionError">stack</failure></testcase>',
				'<testcase name="loads" classname="it.Store"><error type="IOException"><![CDATA[java.io.IOException: gone\n\tat x]]></error></testcase>',
				'<testcase name="later" classname="it.Store"><skipped/></testcase>',
				'</testsuite>'
			].join('\n')
		);
		assert.deepEqual(
			cases.map((c: { name: string; failed?: string; skipped: boolean }) => [c.name, c.failed ?? null, c.skipped]),
			[
				['opens the "calendar"', null, false],
				['saves', 'expected 2 but was 3', false],
				['loads', 'java.io.IOException: gone', false],
				['later', null, true]
			]
		);
	});

	test('groups the failures by cause, counting the tests of each, and keeps the state of the job', () => {
		const reports = join(dir, 'reports');
		mkdirSync(join(reports, 'a'), { recursive: true });
		const failing = (n: number) => `<testcase name="test ${n}" classname="it.T${n}"><failure message="Failed to fetch maven artifact 14-robolectric-${n}"/></testcase>`;
		writeFileSync(join(reports, 'a', 'TEST-one.xml'), `<testsuite>${[1, 2, 3].map(failing).join('')}<testcase name="fine" classname="it.F"/></testsuite>`);
		writeFileSync(join(reports, 'TEST-two.xml'), '<testsuite><testcase name="other" classname="it.O"><failure message="expected true"/></testcase></testsuite>');
		const result = summarize({ part: 'android-tests', state: 'failure', format: 'junit', files: 'reports' }, dir);
		assert.equal(result.state, 'failed');
		assert.deepEqual([result.tests, result.failed], [5, 4]);
		assert.deepEqual(result.failures.map((f: { count: number }) => f.count), [3, 1], 'one cause in three tests, whatever its numbers');
		assert.deepEqual(summarize({ part: 'apks', state: 'skipped' }, dir), { part: 'apks', state: 'skipped' });
		assert.deepEqual(summarize({ part: 'landing', state: 'success' }, dir), { part: 'landing', state: 'passed' });
	});

	test('reads what XML allows: a > in a value, single quotes, markup printed in CDATA, references out of range', () => {
		const one = (xml: string) => junit(`<testsuite>${xml}</testsuite>`);
		assert.deepEqual(one('<testcase name="a > b" classname="it.A"/><testcase name="c" classname="it.C"><failure message="boom"/></testcase>').map((c: { name: string; failed?: string }) => [c.name, c.failed ?? null]), [['a > b', null], ['c', 'boom']]);
		assert.equal(one("<testcase name='q' classname='it.Q'><failure message='single'/></testcase>")[0].failed, 'single');
		assert.equal(one('<testcase name="ok" classname="it.O"><system-out><![CDATA[<failure message="no"/></testcase>]]></system-out></testcase>')[0].failed, undefined, 'printed text is no failure');
		assert.equal(one('<testcase name="e" classname="it.E"><failure message="bad &#99999999; &#x110000; &amp;"/></testcase>')[0].failed, 'bad &#99999999; &#x110000; &', 'left as written, not thrown');
		assert.equal(one('<testcase name="cd" classname="it.D"><failure><![CDATA[java.lang.Error: x < y\n\tat z]]></failure></testcase>')[0].failed, 'java.lang.Error: x < y');
		const printed = one(
			'<testcase name="a" classname="it.A"><system-out><![CDATA[<!-- begins]]></system-out></testcase><testcase name="b" classname="it.B"><failure message="real"/></testcase><testcase name="c" classname="it.C"><system-out><![CDATA[ends -->]]></system-out></testcase>'
		);
		assert.deepEqual(printed.map((c: { name: string; failed?: string }) => [c.name, c.failed ?? null]), [['a', null], ['b', 'real'], ['c', null]], 'a comment printed across tests takes none of them along');
	});

	test('keeps the names of a cause’s failed tests, all of them up to 500, for the page to list whole', () => {
		const reports = join(dir, 'many');
		mkdirSync(reports, { recursive: true });
		const failing = (n: number) => `<testcase name="test ${n}" classname="it.pkg.T${n % 3}"><failure message="Failed to fetch maven artifact"/></testcase>`;
		writeFileSync(join(reports, 'TEST-many.xml'), `<testsuite>${Array.from({ length: 520 }, (_, n) => failing(n)).join('')}</testsuite>`);
		const [cause] = summarize({ part: 'android-tests', state: 'failure', format: 'junit', files: 'many' }, dir).failures;
		assert.equal(cause.count, 520);
		assert.equal(cause.tests.length, 500, 'the rest counted, not named');
		assert.deepEqual(cause.tests[0], { name: 'test 0', where: 'it.pkg.T0' });
	});

	test('tells a part’s state from its jobs’ results, one or several', () => {
		assert.equal(stateOf('success'), 'passed');
		assert.equal(stateOf('success skipped skipped'), 'passed', 'the Macs’ later waves not needed');
		assert.equal(stateOf('success failure skipped'), 'failed');
		assert.equal(stateOf('cancelled success'), 'cancelled');
		assert.equal(stateOf('skipped skipped'), 'skipped');
		assert.equal(stateOf(''), 'failed', 'no result is no pass');
		assert.equal(stateOf('success odd'), 'failed', 'a result GitHub does not give is no pass');
	});

	test('takes only parts with a name of the page’s and a folder inside the workspace', () => {
		assert.deepEqual(parts('{"part":"apks","state":"success"}\n\n'), [{ part: 'apks', state: 'success' }]);
		assert.throws(() => parts('{"part":"../x","state":"success"}'), /Not a part/);
		assert.throws(() => parts('{"part":"apks","state":"success","files":"../../etc"}'), /Not a folder of reports/);
		assert.throws(() => parts('not json'));
	});
});

describe('the previews’ QR codes, made when their links are handed in', () => {
	test('are those publish makes: the same addresses, files and pictures', () => {
		const files = [
			{ live: 'https://pr-1-web.example.workers.dev', demo: 'https://pr-1-demo.example.workers.dev' },
			{ demo: { url: 'https://previews.example/pr-1/demo.apk', size: '31MiB' }, dev: { url: 'http://previews.example/pr-1/dev.apk' } },
			{ url: 'https://pr-1-landing.example.workers.dev' },
			{ url: 'javascript:alert(1)' },
			[],
			null
		];
		for (const links of files) {
			assert.deepEqual(actionQr.addresses(links), addresses(links), JSON.stringify(links));
			for (const url of addresses(links)) {
				assert.equal(actionQr.qrFile(url), qrFile(url));
				assert.equal(actionQr.qrSvg(renderSVG, url), qrSvg(url));
			}
		}
	});

	test('the page names a code it has no list for as they do: the first 8 bytes of the address’s SHA-256', () => {
		assert.match(repo('web/compatibility/src/publish/page/page.js'), /crypto\.subtle\.digest\('SHA-256', new TextEncoder\(\)\.encode\(url\)\)[\s\S]{0,120}`qr\/\$\{\[\.\.\.hash\.slice\(0, 8\)\]/);
		assert.match(qrFile('https://a.example'), /^qr\/[0-9a-f]{16}\.svg$/);
	});

	test('the action takes uqr only as the lock pins it', () => {
		const action = repo('.github/actions/pr-page/action.yml');
		assert.match(action, /\.packages\["node_modules\/uqr"\]\.integrity/);
		assert.match(action, /\[ "\$got" = "\$want" \] \|\| \{ echo "uqr's tarball is not the one the lock pins"; return 1; \}\n {10}mkdir "\$out\/uqr" && tar/, 'checked before it is unpacked');
		assert.match(action, /env -i PATH="\$PATH" node "\$GITHUB_ACTION_PATH\/qr\.mjs"/, 'run without the step’s environment: no token');
		assert.match(action, /curl -fsSL --retry 3 --max-time 30 /);
		// After the page's own files: a failure here costs the codes alone, with a warning.
		assert.ok(action.indexOf('qr || echo "::warning') > action.indexOf('put icon-running.svg'));
	});
});
