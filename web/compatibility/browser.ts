import { remote } from 'webdriverio';
// The driver WebdriverIO starts for Safari, which this module remembers until it is told to stop.
import { stop as stopSafaridriver } from 'safaridriver';
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { reachable } from './page.ts';

/* GitHub's images carry the driver that matches each browser. Elsewhere WebdriverIO fetches one. */
const exe = process.platform === 'win32' ? '.exe' : '';
function driverAt(folder: string | undefined, name: string) {
	const file = folder && join(folder, name + exe);
	return file && existsSync(file) ? { binary: file } : undefined;
}

/** An older release, unpacked by run.sh: its browser and the driver of its time. */
interface OldRelease {
	browser: string;
	/** Unset, Firefox falls back to the driver the image carries. */
	driver: string | undefined;
}

export interface OpenOptions {
	/** A page to open as an installed app, without the browser's own bars. */
	app?: string;
	/** Empty when no older release was asked for. */
	old?: OldRelease | '';
	/** Asks the page for reduced motion. */
	calm?: boolean;
}

/*
 * The browsers' own offers, also turned off by the policies the job installs: prefs reach the
 * browsers that ignore a policy folder (an unpacked old release, a policy unknown to its version).
 */
const chromiumPrefs = {
	credentials_enable_service: false,
	'profile.password_manager_enabled': false,
	'autofill.profile_enabled': false,
	'autofill.credit_card_enabled': false,
	translate_blocked_languages: ['it', 'en'],
	'profile.default_content_setting_values.notifications': 2
};
const firefoxPrefs = {
	'signon.rememberSignons': false,
	'signon.autofillForms': false,
	'signon.generation.enabled': false,
	'extensions.formautofill.addresses.enabled': false,
	'extensions.formautofill.creditCards.enabled': false,
	'browser.translations.enable': false,
	'browser.translations.automaticallyPopup': false,
	'permissions.default.desktop-notification': 2,
	'browser.aboutwelcome.enabled': false,
	'browser.ml.chat.enabled': false
};

function capabilities(
	name: string,
	{ app, old, calm }: OpenOptions = {}
): WebdriverIO.Capabilities {
	const args = [
		'--no-first-run',
		'--no-default-browser-check',
		'--disable-search-engine-choice-screen',
		'--lang=it'
	];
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
			'goog:chromeOptions': { binary: resolve(old.browser), args, prefs: chromiumPrefs },
			'wdio:chromedriverOptions': { binary: resolve(old.driver!) }
		};
	if (name === 'chrome') {
		const driver = driverAt(env.CHROMEWEBDRIVER, 'chromedriver');
		return {
			browserName: 'chrome',
			...(driver ? { 'wdio:chromedriverOptions': driver } : { browserVersion: 'stable' }),
			'goog:chromeOptions': { args, prefs: chromiumPrefs }
		};
	}
	if (old && name === 'msedge')
		return {
			browserName: 'MicrosoftEdge',
			'wdio:enforceWebDriverClassic': true,
			'ms:edgeOptions': { binary: resolve(old.browser), args, prefs: chromiumPrefs },
			'wdio:edgedriverOptions': { binary: resolve(old.driver!) }
		};
	if (name === 'msedge')
		return {
			browserName: 'MicrosoftEdge',
			'wdio:edgedriverOptions': driverAt(env.EDGEWEBDRIVER, 'msedgedriver'),
			'ms:edgeOptions': { args, prefs: chromiumPrefs }
		};
	if (name === 'firefox')
		return {
			browserName: 'firefox',
			// An older Firefox has a geckodriver that supports it, and before 128 too little of BiDi: no
			// viewport before 120, no network events WebdriverIO waits for on every navigation before 128.
			'wdio:geckodriverOptions':
				old && old.driver && existsSync(old.driver)
					? { binary: resolve(old.driver) }
					: driverAt(env.GECKOWEBDRIVER, 'geckodriver'),
			...(old && Number(env.OLD_VERSION) < 128 && { 'wdio:enforceWebDriverClassic': true }),
			'moz:firefoxOptions': {
				...(old && { binary: resolve(old.browser) }),
				args: env.HEADLESS === '0' ? [] : ['-headless'],
				prefs: {
					...firefoxPrefs,
					'intl.accept_languages': 'it',
					'ui.prefersReducedMotion': calm ? 1 : 0
				}
			}
		};
	if (name === 'safari') return { browserName: 'safari', 'wdio:enforceWebDriverClassic': true };
	throw Error('Unknown browser ' + name);
}

/*
 * Firefox before 120 keeps its window at least 450 pixels wide (500 on Linux): a rule of its own
 * toolbar's styles. The page's frame inside it takes any size, as in its Responsive Design Mode. A
 * denser screen is a setting of the whole browser, which every later page keeps.
 */
const FRAME = `const [width, height, scale] = arguments;
if (scale === 1) Services.prefs.clearUserPref('layout.css.devPixelsPerPx');
else Services.prefs.setStringPref('layout.css.devPixelsPerPx', String(scale));
const frame = gBrowser.selectedBrowser;
for (const [side, length] of [['width', width], ['height', height]])
	for (const bound of ['', 'min-', 'max-']) frame.style.setProperty(bound + side, length + 'px', 'important');
frame.style.setProperty('flex', 'none', 'important');`;

/** A desktop browser, with the few things the scenarios need of any device. */
export async function open(name: string, options?: OpenOptions) {
	const caps = capabilities(name, options);
	for (const key of Object.keys(caps) as (keyof typeof caps)[])
		if (caps[key] === undefined) delete caps[key];
	// A driver sometimes never gets its browser going, an old one above all. Only the start is tried
	// again, each time with a new driver. No check is.
	let session: WebdriverIO.Browser | undefined;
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
				(error as Error).message.split('\n')[0]
			);
			// Only one SafariDriver may run: one left over from a session before refuses the next.
			if (name === 'safari') {
				// Whatever still holds the port it names: said, and stopped with any Safari left in automation.
				const port = (error as Error).message.match(/running on port (\d+)/)?.[1];
				if (port) {
					const holder = spawnSync('lsof', ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'], {
						encoding: 'utf8'
					}).stdout.trim();
					if (holder) {
						console.warn(
							'Port ' + port + ' is held by',
							spawnSync('ps', ['-o', 'pid,user,command', '-p', holder.split('\n').join(',')], {
								encoding: 'utf8'
							}).stdout
						);
						for (const pid of holder.split('\n')) spawnSync('kill', [pid]);
					}
				}
				stopSafaridriver();
				spawnSync('pkill', ['-x', 'Safari']);
				spawnSync('pkill', ['-x', 'safaridriver']);
				for (let i = 0; i < 20 && spawnSync('pgrep', ['-x', 'safaridriver']).status === 0; i++)
					await new Promise((done) => setTimeout(done, 500));
			}
		}
	}
	await session.setTimeout({ script: 600000, pageLoad: 60000 });
	const chromium = ['chrome', 'msedge'].includes(name);
	// Without BiDi, Firefox's page is sized through its frame.
	let windowed = name === 'firefox' && !session.isBidi;
	return {
		session,
		name,
		version: session.capabilities.browserVersion,
		/** Asked while a page gives way to the next one, the question goes to the next one. */
		async evaluate<T, A>(fn: (arg: A) => T, arg?: A): Promise<Awaited<T>> {
			for (const end = Date.now() + 10000; ; await session.pause(150)) {
				try {
					return (await session.execute(fn as (arg: unknown) => T, arg as unknown)) as Awaited<T>;
				} catch (error) {
					const gone =
						/find context|context was destroyed|no such (frame|realm)|aborted by navigation|document unloaded/i;
					if (!gone.test((error as Error).message) || Date.now() > end) throw error;
				}
			}
		},
		goto: (url: string) => session.url(url),
		path: async () => new URL(await session.getUrl()).pathname,
		async tap(selector: string) {
			const target = session.$(selector);
			// Scrolling what is already in reach can make a bar that follows the scroll take it away.
			if (!(await session.execute(reachable, selector)))
				await target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
			// A fade between two looks covers the page for a moment. What stays covered still fails.
			for (const end = Date.now() + 4000; ;) {
				try {
					return await target.click();
				} catch (error) {
					if (
						!/obscures|intercepted|not clickable/.test((error as Error).message) ||
						Date.now() > end
					)
						throw error;
				}
				await session.pause(150);
			}
		},
		async type(selector: string, text: string) {
			await session.$(selector).click();
			// SafariDriver drops keys sent as actions now and then: the field is given them itself.
			if (name === 'safari') await session.$(selector).addValue(text);
			else await session.keys([...text]);
		},
		key: (key: string) => session.keys(key),
		/** Any size of page, however small a window the system allows. Safari has only windows. */
		async size(width: number, height: number, scale = 1) {
			if (session.isBidi && !windowed) {
				try {
					await session.browsingContextSetViewport({
						context: await session.getWindowHandle(),
						viewport: { width, height },
						devicePixelRatio: scale
					});
					return;
				} catch (error) {
					if (!/unknown command/i.test((error as Error).message)) throw error;
					// Firefox before 120 has no such command: its page's frame is sized instead.
					windowed = true;
				}
			}
			if (windowed && name === 'firefox') {
				// A window larger than the frame, so that the frame alone decides the page's size.
				await session.setWindowSize(Math.max(width, 1280) + 50, height + 200);
				await session.setMozContext('chrome');
				try {
					await session.executeScript(FRAME, [width, height, scale]);
				} finally {
					await session.setMozContext('content');
				}
			} else if (windowed) {
				// The window holds the browser's own frame as well: give the page what was asked.
				await session.setWindowSize(width, height);
				const [inner, innerHeight] = await this.evaluate((): number[] => [innerWidth, innerHeight]);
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
		async screenshot(file?: string) {
			// The page as sized: on macOS the classic command pictures the whole window instead.
			const data = session.isBidi
				? (
						await session.browsingContextCaptureScreenshot({
							context: await session.getWindowHandle(),
							origin: 'viewport'
						})
					).data
				: await session.takeScreenshot();
			const image = Buffer.from(data, 'base64');
			if (file) writeFileSync(file, image);
			return image;
		},
		async close() {
			await session.deleteSession().catch((error: Error) => console.error(error.message));
			// Only one SafariDriver may run, and it outlives its session for a while. WebdriverIO's start
			// of the next one refuses while it still knows of this one, whatever became of the process.
			if (name === 'safari') stopSafaridriver();
			if (name === 'safari')
				for (let i = 0; i < 20 && spawnSync('pgrep', ['-x', 'safaridriver']).status === 0; i++) {
					if (i === 10) spawnSync('pkill', ['-x', 'safaridriver']);
					await new Promise((done) => setTimeout(done, 500));
				}
		}
	};
}
