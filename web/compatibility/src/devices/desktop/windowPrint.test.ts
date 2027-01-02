import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { printByWindow, PrintHangs, printsByWindow, printsOnlyHeadless, windowPrintPrefs, WINDOW_PRINT_BEFORE } from './windowPrint.ts';

describe('printing through the window', () => {
	it('is for a Chromium too old for DevTools to print its window, drawn on a screen', () => {
		assert.equal(printsByWindow('chromium', 91, false), true);
		assert.equal(printsByWindow('chromium', WINDOW_PRINT_BEFORE, false), false);
		assert.equal(printsByWindow('chromium', 91, true), false, 'headless prints over DevTools');
		assert.equal(printsByWindow('chromium', undefined, false), false, 'the stable channel: current');
		assert.equal(printsByWindow('firefox', 91, false), false);
	});

	it('is told by what the browser answers DevTools, in the words of each', () => {
		// Chrome 91's, and Edge 104's (CI run 51937616590).
		assert.equal(printsOnlyHeadless(Error('unknown error: PrintToPDF is not implemented')), true);
		assert.equal(printsOnlyHeadless(Error('unhandled inspector error: {"code":-32000,"message":"Printing is not available"}')), true);
		assert.equal(printsOnlyHeadless(Error('Printing failed')), false);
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

	it('goes on waiting past a file that is gone again by the time it is looked at', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'window-print-'));
		try {
			// Listed, but not there to look at.
			const print = async () => {
				symlinkSync(join(folder, 'nowhere'), join(folder, 'Exam.pdf'), 'junction');
				setTimeout(() => writeFileSync(join(folder, 'Exam (1).pdf'), '%PDF-1.4 x'), 1500);
			};
			const { pdf } = await printByWindow({ address: '127.0.0.1:1', folder, warm: true, print, limitMs: 10_000 });
			assert.equal(pdf.toString('latin1').slice(0, 5), '%PDF-');
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	it('makes a folder that a browser of another user can save in', { skip: process.platform === 'win32' }, async () => {
		const profile = mkdtempSync(join(tmpdir(), 'window-print-'));
		const folder = join(profile, 'printed');
		try {
			await assert.rejects(printByWindow({ address: '127.0.0.1:1', folder, warm: true, print: async () => undefined, limitMs: 1 }));
			assert.equal(statSync(folder).mode & 0o777, 0o777);
		} finally {
			rmSync(profile, { recursive: true, force: true });
		}
	});

	it('fails with the time it waited when no PDF comes', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'window-print-'));
		try {
			await assert.rejects(
				printByWindow({ address: '127.0.0.1:1', folder, warm: true, print: async () => undefined, limitMs: 1500 }),
				(error) => error instanceof PrintHangs && /never ended: no PDF after \d+ s/.test(error.message)
			);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});
