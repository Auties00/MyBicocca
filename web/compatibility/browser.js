import { remote } from 'webdriverio';
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { reachable } from './page.js';

/* GitHub's images carry the driver that matches each browser. Elsewhere WebdriverIO fetches one. */
const exe = process.platform === 'win32' ? '.exe' : '';
function driverAt(folder, name) {
	const file = folder && join(folder, name + exe);
	return file && existsSync(file) ? { binary: file } : undefined;
}

function capabilities(name, { app, old, calm } = {}) {
	const args = ['--no-first-run', '--no-default-browser-check', '--lang=it'];
	if (process.env.HEADLESS !== '0') args.push(old ? '--headless' : '--headless=new');
	if (app) args.push('--app=' + app);
	if (calm) args.push('--force-prefers-reduced-motion');
	// The sandbox of a Chrome this old does not start on a current Linux.
	if (old && process.platform === 'linux') args.push('--no-sandbox', '--disable-dev-shm-usage');
	const env = process.env;
	if (old && name === 'chrome')
		// An older Chrome, with the driver of its own release.
		return {
			browserName: 'chrome',
			'wdio:enforceWebDriverClassic': true,
			'goog:chromeOptions': { binary: resolve(old.browser), args },
			'wdio:chromedriverOptions': { binary: resolve(old.driver) }
		};
	if (name === 'chrome') {
		const driver = driverAt(env.CHROMEWEBDRIVER, 'chromedriver');
		return {
			browserName: 'chrome',
			...(driver ? { 'wdio:chromedriverOptions': driver } : { browserVersion: 'stable' }),
			'goog:chromeOptions': { args }
		};
	}
	if (name === 'msedge')
		return {
			browserName: 'MicrosoftEdge',
			'wdio:edgedriverOptions': driverAt(env.EDGEWEBDRIVER, 'msedgedriver'),
			'ms:edgeOptions': { args }
		};
	if (name === 'firefox')
		return {
			browserName: 'firefox',
			'wdio:geckodriverOptions': driverAt(env.GECKOWEBDRIVER, 'geckodriver'),
			'moz:firefoxOptions': {
				...(old && { binary: resolve(old.browser) }),
				args: env.HEADLESS === '0' ? [] : ['-headless'],
				prefs: { 'intl.accept_languages': 'it', 'ui.prefersReducedMotion': calm ? 1 : 0 }
			}
		};
	if (name === 'safari') return { browserName: 'safari', 'wdio:enforceWebDriverClassic': true };
	throw Error('Unknown browser ' + name);
}

/** A desktop browser, with the few things the scenarios need of any device. */
export async function open(name, options) {
	const caps = capabilities(name, options);
	for (const key of Object.keys(caps)) if (caps[key] === undefined) delete caps[key];
	// A driver sometimes never gets its browser going, an old one above all. Only the start is tried
	// again, each time with a new driver. No check is.
	let session;
	for (let attempt = 1; !session; attempt++) {
		try {
			session = await remote({
				capabilities: caps,
				logLevel: 'error',
				cacheDir: resolve('results/wdio-cache'),
				connectionRetryTimeout: 90000,
				connectionRetryCount: 0
			});
		} catch (error) {
			if (attempt === 3) throw error;
			console.warn(
				'The browser did not start, attempt',
				attempt + ':',
				error.message.split('\n')[0]
			);
		}
	}
	await session.setTimeout({ script: 600000, pageLoad: 60000 });
	const chromium = ['chrome', 'msedge'].includes(name);
	let windowed = false;
	return {
		session,
		name,
		version: session.capabilities.browserVersion,
		/** Asked while a page gives way to the next one, the question goes to the next one. */
		async evaluate(fn, arg) {
			for (const end = Date.now() + 10000; ; await session.pause(150)) {
				try {
					return await session.execute(fn, arg);
				} catch (error) {
					const gone =
						/find context|context was destroyed|no such (frame|realm)|aborted by navigation|document unloaded/i;
					if (!gone.test(error.message) || Date.now() > end) throw error;
				}
			}
		},
		goto: (url) => session.url(url),
		path: async () => new URL(await session.getUrl()).pathname,
		async tap(selector) {
			const target = session.$(selector);
			// Scrolling what is already in reach can make a bar that follows the scroll take it away.
			if (!(await session.execute(reachable, selector)))
				await target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
			// A fade between two looks covers the page for a moment. What stays covered still fails.
			for (const end = Date.now() + 4000; ;) {
				try {
					return await target.click();
				} catch (error) {
					if (!/obscures|intercepted|not clickable/.test(error.message) || Date.now() > end)
						throw error;
				}
				await session.pause(150);
			}
		},
		async type(selector, text) {
			await session.$(selector).click();
			await session.keys([...text]);
		},
		key: (key) => session.keys(key),
		/** Any size of page, however small a window the system allows. Safari has only windows. */
		async size(width, height, scale = 1) {
			if (session.isBidi && !windowed) {
				try {
					await session.browsingContextSetViewport({
						context: await session.getWindowHandle(),
						viewport: { width, height },
						devicePixelRatio: scale
					});
					return;
				} catch (error) {
					if (!/unknown command/i.test(error.message)) throw error;
					// Firefox before 120 has no such command: its window is sized instead.
					windowed = true;
					console.warn('No browsingContext.setViewport: sizing the window, at a density of 1');
				}
			}
			if (windowed) {
				// The window holds the browser's own frame as well: give the page what was asked.
				await session.setWindowSize(width, height);
				const [inner, innerHeight] = await this.evaluate(() => [innerWidth, innerHeight]);
				if (inner !== width || innerHeight !== height)
					await session.setWindowSize(width * 2 - inner, height * 2 - innerHeight);
			} else if (chromium)
				await session.sendCommandAndGetResult('Emulation.setDeviceMetricsOverride', {
					width,
					height,
					deviceScaleFactor: scale,
					mobile: false
				});
			else await session.setWindowSize(width, height);
		},
		async screenshot(file) {
			const image = Buffer.from(await session.takeScreenshot(), 'base64');
			if (file) writeFileSync(file, image);
			return image;
		},
		close: () => session.deleteSession().catch((error) => console.error(error.message))
	};
}
