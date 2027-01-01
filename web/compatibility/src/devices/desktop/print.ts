// A page printed as PDF: by the driver, by DevTools where an older driver prints only headless, and before Chromium
// printed a window over DevTools, as a person prints (windowPrint.ts).
import { setTimeout as delay } from 'node:timers/promises';
import { DeviceDied, type DeviceInfo, type Printed } from '../device.ts';
import type { DesktopName, Engine } from './capabilities.ts';
import { CdpTarget, debuggerAddress } from './cdp.ts';
import { isDead } from './errors.ts';
import { printByWindow, printFolder, PrintHangs, printsOnlyHeadless } from './windowPrint.ts';

/** What printing needs of the window printed. */
interface PrintedWindow {
	readonly target: { readonly browser: DesktopName };
	readonly info: DeviceInfo;
	readonly engine: Engine;
	readonly handle: string;
	/** The browser's profile, which keeps what it prints. */
	readonly profile: string;
	/** Whether this browser has made its first print, which saves nothing (windowPrint.ts). */
	printWarm: boolean;
	/** The session, with this window the current one. */
	on(): Promise<WebdriverIO.Browser>;
	cdp<T = unknown>(command: string, params?: object): Promise<T>;
	alive(): Promise<boolean>;
}

/** The page printed as PDF, by the first way this browser has. */
export async function pdf(w: PrintedWindow): Promise<Printed> {
	const s = await w.on();
	try {
		return Buffer.from(await s.printPage('portrait', 1, true), 'base64');
	} catch (error) {
		if (w.engine !== 'chromium' || isDead(error)) throw error;
	}
	// Older drivers print only headless; CDP prints a window too, from Chromium's headful printing on.
	try {
		const { data } = await w.cdp<{ data: string }>('Page.printToPDF', {
			printBackground: true
		});
		return Buffer.from(data, 'base64');
	} catch (error) {
		if (!printsOnlyHeadless(error)) throw error;
	}
	// Before it (Chrome 91): as a person prints, window.print() saved as PDF (windowPrint.ts; the
	// browser started for it, capabilities.ts).
	const address = debuggerAddress(s, w.target.browser);
	const { pdf, ms } = await printByWindow({
		address,
		folder: printFolder(w.profile),
		warm: w.printWarm,
		print: (expression) => w.cdp('Runtime.evaluate', { expression })
	}).catch(async (error: unknown) => {
		if (!(error instanceof PrintHangs) || (await leavePrint(w, address))) throw error;
		throw new DeviceDied(`${error.message}; the browser did not come back from it`, { cause: error });
	});
	w.printWarm = true;
	const printed: Printed = pdf;
	printed.how = `printed from the window (window.print(), saved as PDF) in ${(ms / 1000).toFixed(1)} s: ${w.info.browser} ${w.info.browserVersion} prints no window over DevTools`;
	return printed;
}

/**
 * Leaves a page whose print never ends, and tells whether the browser came back: Edge 104 can go
 * down with it, some time after (CI run 51951865907).
 */
async function leavePrint(w: PrintedWindow, address: string): Promise<boolean> {
	try {
		const page = await CdpTarget.connect(address, w.handle);
		try {
			await page.send('Page.navigate', { url: 'about:blank' }, 10_000);
		} finally {
			page.close();
		}
		await delay(3000);
		const open = (await CdpTarget.targets(address)).some((t) => /^(?:chrome|edge):\/\/print\//.test(t.url));
		return !open && (await w.alive());
	} catch {
		return false;
	}
}
