import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { DeviceDied, type Device } from '../devices/device.ts';
import { noticeShown, plain, stillTexts, treeHeld } from './noticeOnScreen.ts';

const NOTICE = 'Questo browser è troppo vecchio';
const notice = (text: string) => text.includes(NOTICE);
const bar = { text: 'Indietro', inPage: false };

/** A screen 60x100 px: bars of another colour 10 px at the top and bottom; between them plain, or with lines of text. */
function screen(drawn: boolean): Buffer {
	const png = new PNG({ width: 60, height: 100 });
	for (let y = 0; y < 100; y++)
		for (let x = 0; x < 60; x++) {
			const i = (y * 60 + x) * 4;
			const barRow = y < 10 || y >= 90;
			const ink = drawn && !barRow && y % 12 < 3 && x > 6 && x < 50;
			const v = barRow ? 40 : ink ? 30 : 250;
			png.data[i] = png.data[i + 1] = png.data[i + 2] = v;
			png.data[i + 3] = 255;
		}
	return PNG.sync.write(png);
}

/** A device whose screen tree gives, opening after opening, the readings listed (the last one stays). */
function device(
	openings: { text: string; inPage: boolean }[][][],
	picture = screen(true),
	bars: { measure(): Promise<{ top: number; bottom: number }> } | null = { measure: async () => ({ top: 10, bottom: 10 }) },
	unread = false
) {
	let opened = -1;
	let read = 0;
	return {
		opened: () => opened + 1,
		open: async () => {
			opened++;
			read = 0;
		},
		screenshot: async () => picture,
		bars: bars ? { ...bars, fold: async () => true } : undefined,
		screenTexts: async () => {
			if (unread) throw Error('the tree could not be read');
			const readings = openings[Math.min(opened, openings.length - 1)]!;
			return readings[Math.min(read++, readings.length - 1)]!.map((x) => ({ ...x, topShown: true, bottomShown: true, box: { left: 0, top: 0, right: 1, bottom: 1 } }));
		}
	};
}

test('what the tree held of the page: nothing, or its first words', () => {
	assert.equal(treeHeld([bar]), 'nothing of the page');
	assert.equal(treeHeld([bar, { text: ' Accedi  ', inPage: true }]), 'other words of the page: "Accedi"');
});

test('a plain page between the bars is told from a drawn one', () => {
	assert.equal(plain(screen(false), 10, 90), true);
	assert.equal(plain(screen(true), 10, 90), false);
	// The bars themselves are not the page: the whole screen of a plain page is not plain.
	assert.equal(plain(screen(false), 0, 100), false);
});

test('the notice in the tree, or a failure that says what the tree and the screen held; never a second opening', async () => {
	const results = mkdtempSync(join(tmpdir(), 'notice-'));
	// There at the second reading: no picture.
	const now = device([[[bar], [bar, { text: NOTICE, inPage: true }]]]);
	await noticeShown(now as unknown as Device, 'u', notice, 'the notice', results, 1500);
	assert.equal(now.opened(), 1);
	assert.equal(readdirSync(results).length, 0);
	// The page drawn but left out of the tree: the browser's, said with its picture; not opened again.
	const left = device([[[bar]], [[bar, { text: NOTICE, inPage: true }]]]);
	await assert.rejects(noticeShown(left as unknown as Device, 'u', notice, 'the notice', results, 50), /held nothing of the page, while the screen showed one drawn there \(notice-tree-empty-\d+\.png\)/);
	assert.equal(left.opened(), 1);
	assert.equal(readdirSync(results).length, 1);
	// A blank page (one plain colour between the bars): the app's, said with its picture.
	const blank = device([[[bar]]], screen(false));
	await assert.rejects(noticeShown(blank as unknown as Device, 'u', notice, 'the notice', results, 50), /held nothing of the page, and the screen was blank there, one plain colour/);
	assert.equal(readdirSync(results).length, 2);
	// Other words of the page: named.
	const other = device([[[bar, { text: 'Accedi a MyBicocca', inPage: true }]]]);
	await assert.rejects(noticeShown(other as unknown as Device, 'u', notice, 'the notice', results, 50), /held other words of the page: "Accedi a MyBicocca"/);
});

test('no page to measure, no way to say where it is, or a tree never read: each said as it is', async () => {
	const results = mkdtempSync(join(tmpdir(), 'notice-'));
	const empty = [[[bar]]];
	const away = device(empty, screen(true), { measure: async () => Promise.reject(Error('No page view on screen to measure the bars around')) });
	await assert.rejects(noticeShown(away as unknown as Device, 'u', notice, 'the notice', results, 50), /no page could be measured on the screen \(No page view on screen to measure the bars around; notice-tree-empty-\d+\.png\)/);
	const unmeasured = device(empty, screen(false), null);
	await assert.rejects(noticeShown(unmeasured as unknown as Device, 'u', notice, 'the notice', results, 50), /cannot say where the page is on the screen/);
	const unread = device(empty, screen(true), null, true);
	await assert.rejects(noticeShown(unread as unknown as Device, 'u', notice, 'the notice', results, 50), /Timed out .* the tree could not be read/);
	// The page answered with other words, then the tree went empty at the last reading: judged by those words.
	const answered = device([[[bar, { text: 'Accedi', inPage: true }], [bar]]]);
	await assert.rejects(noticeShown(answered as unknown as Device, 'u', notice, 'the notice', results, 1500), /held other words of the page: "Accedi"/);
});

test('a browser that dies once the tree was read is said as that, not as a notice that never came', async () => {
	const dying = device([[[bar]]]);
	const { screenTexts } = dying;
	let n = 0;
	const died = new DeviceDied('the emulator went away');
	dying.screenTexts = () => (n++ ? Promise.reject(died) : screenTexts());
	await assert.rejects(noticeShown(dying as unknown as Device, 'u', notice, 'the notice', tmpdir(), 5000), (error) => error === died);
	assert.equal(n, 2);
});

test('the tree read once it holds still', async () => {
	// The notice still moving into place at the first reading (its top not yet shown), still at the next two.
	const tops = [{ top: 260, shown: false }, { top: 208, shown: true }, { top: 208, shown: true }];
	let n = 0;
	const settling = {
		screenTexts: async () => {
			const at = tops[Math.min(n++, tops.length - 1)]!;
			return [{ text: NOTICE, inPage: true, topShown: at.shown, bottomShown: true, box: { left: 0, top: at.top, right: 1, bottom: 600 } }];
		}
	};
	const still = await stillTexts(settling as unknown as Device);
	assert.equal(still[0]!.topShown, true, 'judged once two readings agree, not at the first');
	assert.equal(n, 3);
});

test('an empty or failed reading is not still: the page is waited for', async () => {
	const page = [{ text: NOTICE, inPage: true, topShown: true, bottomShown: true, box: { left: 0, top: 208, right: 1, bottom: 600 } }];
	const readings: (typeof page | Error)[] = [[], [], Error('null root node'), page, page];
	let n = 0;
	const gaps = {
		screenTexts: async () => {
			const at = readings[Math.min(n++, readings.length - 1)]!;
			if (at instanceof Error) throw at;
			return at;
		}
	};
	const still = await stillTexts(gaps as unknown as Device);
	assert.equal(still.length, 1, 'the page, not an empty tree');
	assert.equal(n, 5);
});
