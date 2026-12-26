// Printing as a person does, where the browser's driver and DevTools print no window: Chromium before
// headful printing over DevTools (Chrome 91 answers "PrintToPDF is not implemented", Edge 104 "Printing
// is not available"; 109 prints).
// The browser starts with --kiosk-printing and "Save as PDF" as its saved destination, the page calls
// window.print(), and the PDF lands in the profile's own folder. A fresh profile's first print saves
// nothing (Chrome 91 and current Chrome alike, measured): a page of no interest takes it first.
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { CdpTarget } from './cdp.ts';

/** The first Chrome whose window DevTools prints (109 measured; 91 not). */
export const WINDOW_PRINT_BEFORE = 109;

/**
 * How long a print may take before it counts as one that never ends: the pages that print take 14 s at
 * most (Chrome 91; Edge 104 about 3 s).
 */
export const PRINT_LIMIT_MS = 60_000;

/** A print that had not ended after its limit: it holds the page, and perhaps the whole browser. */
export class PrintHangs extends Error {
	override name = 'PrintHangs';
}

/** Whether a Chromium is printed through its window: one too old for DevTools to print it, drawn on a screen. */
export function printsByWindow(engine: string, major: number | undefined, headless: boolean): boolean {
	return engine === 'chromium' && major !== undefined && major < WINDOW_PRINT_BEFORE && !headless;
}

/** Where the window's prints are saved, inside its profile. */
export const printFolder = (profile: string) => join(profile, 'printed');

/** The profile's prefs that make a kiosk print save a PDF there, backgrounds included. */
export function windowPrintPrefs(folder: string) {
	const appState = {
		version: 2,
		recentDestinations: [{ id: 'Save as PDF', origin: 'local', account: '' }],
		selectedDestinationId: 'Save as PDF',
		isHeaderFooterEnabled: false,
		isCssBackgroundEnabled: true
	};
	return {
		'printing.print_preview_sticky_settings.appState': JSON.stringify(appState),
		'savefile.default_directory': folder,
		'download.default_directory': folder,
		'download.prompt_for_download': false
	};
}

/** Whether a DevTools print failed only because the browser prints no window. */
export function printsOnlyHeadless(error: unknown): boolean {
	return /PrintToPDF is not implemented|Printing is not available/i.test(String((error as Error)?.message ?? error));
}

const PRINT = 'setTimeout(function () { window.print(); }, 0); 1';

/** The new PDF in the folder, once its size has held for a moment; undefined while there is none. */
function settled(folder: string, before: Set<string>, sizes: Map<string, number>): string | undefined {
	for (const name of readdirSync(folder)) {
		if (before.has(name) || !name.endsWith('.pdf')) continue;
		// A file just listed can be gone again (Edge 104 on its way to the saved one): not there yet.
		const size = statSync(join(folder, name), { throwIfNoEntry: false })?.size ?? 0;
		if (size > 0 && sizes.get(name) === size) return name;
		sizes.set(name, size);
	}
	return undefined;
}

/**
 * Prints the page through its window and returns the PDF with how long it took; PrintHangs after
 * PRINT_LIMIT_MS, with the time it waited. `print` runs window.print() in the page (not awaited: a
 * print holds the page until it is done). The first print of the browser goes to a blank tab.
 */
export async function printByWindow(options: {
	address: string;
	folder: string;
	warm: boolean;
	print: (expression: string) => Promise<unknown>;
	limitMs?: number;
}): Promise<{ pdf: Buffer; ms: number }> {
	const { address, folder, limitMs = PRINT_LIMIT_MS } = options;
	if (!existsSync(folder)) {
		mkdirSync(folder, { recursive: true });
		// A Selenium image's browser (Edge 104) runs as the image's own user and saves here.
		chmodSync(folder, 0o777);
	}
	if (!options.warm) {
		const host = address.replace(/^localhost(?=:)/, '127.0.0.1');
		const blank = 'data:text/html,<title>first print</title>';
		const created = (await (await fetch(`http://${host}/json/new?${encodeURIComponent(blank)}`, { method: 'PUT' }).catch(() => fetch(`http://${host}/json/new?${encodeURIComponent(blank)}`))).json()) as { id: string };
		const tab = await CdpTarget.connect(address, created.id);
		try {
			await tab.send('Runtime.evaluate', { expression: PRINT }, 10_000);
			await delay(8000);
		} finally {
			tab.close();
			await fetch(`http://${host}/json/close/${created.id}`).catch(() => undefined);
		}
	}
	const before = new Set(readdirSync(folder));
	const sizes = new Map<string, number>();
	const started = Date.now();
	void options.print(PRINT).catch(() => undefined);
	for (;;) {
		await delay(1000);
		const name = settled(folder, before, sizes);
		if (name) return { pdf: readFileSync(join(folder, name)), ms: Date.now() - started };
		if (Date.now() - started > limitMs)
			throw new PrintHangs(`The print of this page never ended: no PDF after ${Math.round((Date.now() - started) / 1000)} s, given up (window.print(), kiosk printing, "Save as PDF")`);
	}
}
