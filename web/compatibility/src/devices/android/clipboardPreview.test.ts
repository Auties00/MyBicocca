import assert from 'node:assert/strict';
import { test } from 'node:test';
import { previewShown, PREVIEW_STAYS, putPreviewAway } from './clipboardPreview.ts';

const PAGE = '  Window #7 Window{8f1c2aa u0 org.mozilla.firefox/org.mozilla.fenix.HomeActivity}:';
const PREVIEW = '  Window #9 Window{41d07be u0 ClipboardOverlay}:';

/** Android with the preview up until `goes` looks after it was told to close, or for good. */
function android(windows: string, goes = Infinity) {
	const said: string[] = [];
	let looks = 0;
	let told = false;
	return {
		said,
		sh: async (args: string[]) => {
			said.push(args.join(' '));
			if (args[0] === 'am') return (told = true), '';
			return told && ++looks > goes ? PAGE : windows;
		}
	};
}

test('the preview is told apart from the page and from a window that only names it', () => {
	assert.equal(previewShown(`${PREVIEW}\n${PAGE}`), true);
	assert.equal(previewShown(PAGE), false);
	assert.equal(previewShown('  mCurrentFocus=null ClipboardOverlay'), false);
});

test('with none up, nothing is closed', async () => {
	const a = android(PAGE);
	assert.equal(await putPreviewAway(a.sh, async () => {}), undefined);
	assert.deepEqual(a.said, ['dumpsys window windows']);
});

test('one that is up is closed, and waited for until it has gone', async () => {
	const a = android(`${PREVIEW}\n${PAGE}`, 2);
	let time = 0;
	assert.equal(await putPreviewAway(a.sh, async (ms) => (time += ms), () => time), 200);
	assert.equal(a.said.filter((line) => line.startsWith('am broadcast')).length, 1);
});

test('one that stays is said, never pressed through', async () => {
	let time = 0;
	await assert.rejects(putPreviewAway(android(PREVIEW).sh, async (ms) => (time += ms), () => time), /stayed over the page for 10 s/);
	assert.ok(time > PREVIEW_STAYS);
});
