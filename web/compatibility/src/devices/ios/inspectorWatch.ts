// Appium's list of the web views, which it gives no answer to for as long as the browser does not answer the web
// inspector: up to webviewConnectTimeout, ten minutes, twice in CI run 52878852159. Safari then stood behind the
// Home Screen (iOS 27.0, an iPhone), or the simulator's shell had crashed and WebDriverAgent with it (iPadOS 27.0).
// Appium takes one command at a time, so WebDriverAgent itself is asked meanwhile.
import { setTimeout as delay } from 'node:timers/promises';
import { DeviceDied } from '../device.ts';
import { driverGone } from '../driverErrors.ts';

/** How long the list may take before WebDriverAgent is asked, and between two questions. */
const LATE_MS = 20_000;

/** The app in front by WebDriverAgent; `gone` where nothing listens on its port, `busy` where it does not answer. */
export type InFront = { app: string } | 'gone' | 'busy';

/** Asks WebDriverAgent, listening on `port`, for the app in front: past Appium, and without a session. */
export async function inFront(port: number): Promise<InFront> {
	try {
		const answer = await fetch(`http://127.0.0.1:${port}/wda/activeAppInfo`, { signal: AbortSignal.timeout(10_000) });
		const { value } = (await answer.json()) as { value?: { bundleId?: unknown } };
		return typeof value?.bundleId === 'string' ? { app: value.bundleId } : 'busy';
	} catch (error) {
		return driverGone(error) ? 'gone' : 'busy';
	}
}

/**
 * The answer of `list`. While it is late: a WebDriverAgent gone at two looks in a row is the browser's death, said
 * then and not after ten minutes; another app in front of `app` is told to `behind`, once, which brings it back.
 */
export async function whileListed<T>(
	list: () => Promise<T>,
	watch: { app?: string; look: () => Promise<InFront>; behind: (other: string) => Promise<void>; late?: number }
): Promise<T> {
	const running = list();
	running.catch(() => {});
	const answered = running.then(
		() => true,
		() => true
	);
	const started = Date.now();
	let gone = 0;
	let told = false;
	while (!(await Promise.race([answered, delay(watch.late ?? LATE_MS, false)]))) {
		const seen = await watch.look();
		gone = seen === 'gone' ? gone + 1 : 0;
		if (gone === 2) throw new DeviceDied(`WebDriverAgent has ended: it listens no more, and the web inspector gave no list of pages in ${Math.round((Date.now() - started) / 1000)} s`);
		if (typeof seen === 'object' && watch.app && seen.app !== watch.app && !told) {
			told = true;
			await watch.behind(seen.app);
		}
	}
	return running;
}
