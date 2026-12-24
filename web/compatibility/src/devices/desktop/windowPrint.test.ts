import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { printByWindow, printsByWindow, windowPrintPrefs, WINDOW_PRINT_BEFORE } from './windowPrint.ts';

describe('printing through the window', () => {
	it('is for a Chromium too old for DevTools to print its window, drawn on a screen', () => {
		assert.equal(printsByWindow('chromium', 91, false), true);
		assert.equal(printsByWindow('chromium', WINDOW_PRINT_BEFORE, false), false);
		assert.equal(printsByWindow('chromium', 91, true), false, 'headless prints over DevTools');
		assert.equal(printsByWindow('chromium', undefined, false), false, 'the stable channel: current');
		assert.equal(printsByWindow('firefox', 91, false), false);
	});

	it('saves as PDF, backgrounds included, into the profile, without a dialog', () => {
		const prefs = windowPrintPrefs('/p/printed');
		const state = JSON.parse(prefs['printing.print_preview_sticky_settings.appState']);
		assert.equal(state.selectedDestinationId, 'Save as PDF');
		assert.equal(state.isCssBackgroundEnabled, true);
		assert.equal(prefs['savefile.default_directory'], '/p/printed');
	});

	it('waits for the PDF to be whole, and says how long the print took', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'window-print-'));
		try {
			let printed = 0;
			const result = await printByWindow({
				address: '127.0.0.1:1',
				folder,
				warm: true,
				print: async () => {
					printed++;
					setTimeout(() => writeFileSync(join(folder, 'Study plan.pdf'), '%PDF-1.4 x'), 1500);
				},
				limitMs: 10_000
			});
			assert.equal(printed, 1);
			assert.equal(result.pdf.toString('latin1').slice(0, 5), '%PDF-');
			assert.ok(result.ms >= 1500, String(result.ms));
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	it('fails with the time it waited when no PDF comes', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'window-print-'));
		try {
			await assert.rejects(
				printByWindow({ address: '127.0.0.1:1', folder, warm: true, print: async () => undefined, limitMs: 1500 }),
				/printed no PDF in \d+ s/
			);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});
