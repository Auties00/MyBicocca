// The workflows' side of the checks page: the bot's one comment, the page from a run's start, and
// no workflow left that compares pictures. Read as text, as webApp.test.ts reads them.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { LINK_TEXT, MARKER, REPLACED } from './github.ts';
import { FONTS, PAGE_FILES } from './page/write.ts';

const repo = (path: string) => readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), 'utf8').replaceAll('\r\n', '\n');
const workflows = fileURLToPath(new URL('../../../../.github/workflows/', import.meta.url));
const app = repo('.github/workflows/web-app.yml');
const blockOf = (text: string, job: string) => text.split(`\n  ${job}:\n`)[1]?.split(/\n  \w[\w-]*:\n/)[0] ?? '';
/** A step of a job, from its name to the next step. */
const stepOf = (block: string, name: string) => '\n' + (block.split(`      - name: ${name}\n`)[1]?.split(/\n      - /)[0] ?? '');

test('a run’s start shows it on the report page; no workflow approves pictures any more', () => {
	assert.ok(!readdirSync(workflows).includes('web-compatibility-approve.yml'));
	for (const file of readdirSync(workflows)) assert.doesNotMatch(readFileSync(join(workflows, file), 'utf8'), /issue_comment|approvals|visual\.json/, file);
	const gate = stepOf(blockOf(app, 'verified'), 'Require the build and every target');
	assert.doesNotMatch(gate, /R2_/, 'the gate reads nothing from R2');
	const start = blockOf(app, 'report-start');
	assert.equal(
		/^    if: (.*)$/m.exec(start)?.[1],
		"${{ ((github.event_name == 'pull_request' && github.event.action != 'closed') || inputs.pr) && needs.changes.outputs.web == 'true' && needs.changes.outputs.compat == 'true' && needs.check.result == 'success' }}"
	);
	assert.ok(start.includes('\n    needs: [changes, check]\n') && start.includes('\n      MYBICOCCA_EARLIER: ${{ needs.check.outputs.earlier }}\n'));
	assert.ok(start.includes('\n      pull-requests: write\n') && start.includes('\n        run: node src/cli/report-start.ts\n'));
});

test('every pull request of this repository gets its page and comment at once, without a build', () => {
	const page = repo('.github/workflows/pr-page.yml');
	assert.match(page, /\non:\n  pull_request:\n    types: \[opened, reopened, ready_for_review, synchronize\]\n\n/, 'drafts too, whatever it touches: no paths');
	assert.doesNotMatch(page, /pull_request_target|paths|npm |node /, 'no code of the pull request is run, nothing is installed');
	assert.ok(page.includes('\n  group: pr-page-${{ github.event.pull_request.number }}\n  cancel-in-progress: false\n'), 'one at a time per pull request');
	const job = blockOf(page, 'page');
	assert.ok(job.includes('\n    if: github.event.pull_request.head.repo.full_name == github.repository\n'), 'a fork gets no secrets, and no page');
	assert.ok(job.includes('\n    permissions:\n      contents: read\n      pull-requests: write\n'));
	assert.ok(job.includes('sparse-checkout: |\n            .github/actions/pr-page\n            web/compatibility/src/publish/page\n'));
	const step = stepOf(job, "Put the newest commit on the pull request's page");
	assert.ok(step.includes('\n        uses: ./.github/actions/pr-page\n') && step.includes('\n          name: head\n') && step.includes('\n          sha: ${{ github.event.pull_request.head.sha }}\n'));
});

test('the screenshot reminders are notices on the report page, not comments', () => {
	const android = blockOf(repo('.github/workflows/android-ci.yml'), 'unit-tests');
	const notice = stepOf(android, "Put the missing screenshots on the pull request's page");
	assert.ok(notice.includes('\n          name: android-screenshots\n') && notice.includes('\n          missing: ${{ steps.shots.outputs.missing }}\n'));
	assert.ok(notice.includes("\n        if: github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository\n"), 'not from a fork');
	const web = stepOf(blockOf(app, 'preview'), "Put the missing web screenshots on the pull request's page");
	assert.ok(web.includes('\n          name: web-screenshots\n') && web.includes('\n          missing: ${{ steps.webshots.outputs.missing }}\n'));
	for (const file of ['android-ci.yml', 'web-app.yml']) assert.doesNotMatch(repo(`.github/workflows/${file}`), /gh pr comment|issues\/\$\{?PR\}?\/comments/, file);
});

test('the previews put their links on the report page; no workflow writes a comment of its own', () => {
	const steps = [
		[stepOf(blockOf(app, 'preview'), "Put the previews on the pull request's page"), 'web'],
		[stepOf(blockOf(repo('.github/workflows/android-ci.yml'), 'preview'), "Put the APKs on the pull request's page"), 'android'],
		[stepOf(blockOf(repo('.github/workflows/landing-page.yml'), 'preview'), "Put the preview on the pull request's page"), 'landing']
	];
	for (const [step, name] of steps) {
		assert.ok(step.includes('\n        uses: ./.github/actions/pr-page\n'), name);
		assert.ok(step.includes(`\n          name: ${name}\n`), name);
		assert.ok(step.includes('\n          bucket: ${{ vars.R2_BUCKET || vars.ANDROID_PREVIEW_R2_BUCKET }}\n'), `${name}: the bucket of the report page`);
	}
	for (const file of readdirSync(workflows)) {
		const text = readFileSync(join(workflows, file), 'utf8');
		for (const marker of REPLACED) assert.ok(!text.includes(marker), `${file} writes ${marker}`);
	}
});

test('the action writes the same comment as publish, and deletes only the bot’s comments it replaces', () => {
	const script = repo('.github/actions/pr-page/comment.sh');
	assert.ok(script.includes(`MARKER='${MARKER}'`));
	assert.ok(script.includes(`BODY="\${MARKER}"$'\\n'"[${LINK_TEXT}](\${URL})"`));
	assert.ok(script.includes('select(.user.login == "github-actions[bot]" and .user.type == "Bot")'));
	const pattern = new RegExp(/test\("(.*?)"\)\)/.exec(script)![1]);
	for (const marker of REPLACED) assert.match(marker, pattern, marker);
	for (const other of ['<!-- someone-else -->', '<!-- mybicocca-other-preview -->']) assert.doesNotMatch(other, pattern, other);
	const action = repo('.github/actions/pr-page/action.yml');
	// The page's files as they are, its icons made from the app's own (icons.mjs), as publish makes them.
	for (const file of PAGE_FILES.filter((f) => !f.startsWith('icon') && !(f in FONTS))) assert.ok(action.includes(`put ${file} "$PAGE/${file}"`), file);
	for (const [file, app] of Object.entries(FONTS)) assert.ok(action.includes(`put ${file} "$GITHUB_WORKSPACE/web/apps/consumer/static/fonts/${app}" font/woff2`), file);
	assert.ok(action.includes('node "$PAGE/icons.mjs" "$GITHUB_WORKSPACE/web/apps/consumer/static/favicon.svg" "$out/icons"'));
	assert.ok(action.includes(`for f in ${PAGE_FILES.filter((f) => f.startsWith('icon')).join(' ')}; do put "$f" "$out/icons/$f" image/svg+xml; done`));
	// Every sparse checkout that hands the page in takes the app's icon along.
	for (const file of readdirSync(workflows)) {
		const text = readFileSync(join(workflows, file), 'utf8').replaceAll('\r\n', '\n');
		for (const m of text.matchAll(/\n( +)web\/compatibility\/src\/publish\/page\n/g)) assert.ok(text.slice(m.index).startsWith(`\n${m[1]}web/compatibility/src/publish/page\n${m[1]}web/apps/consumer/static\n`), file);
	}
	assert.ok(action.includes('--cache-control "no-cache"'));
});
