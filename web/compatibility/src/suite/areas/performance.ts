// The app on a slow phone's CPU (CDP's throttling, where the browser offers it), and Lighthouse on five
// routes (Chromium desktops only). Lighthouse audits in a headless browser of its own, started with
// chrome-launcher from the target's own binary with the device's switches and prefs (devices/desktop's
// chromiumArgs and chromiumPrefs): the Device contract exposes no debugging port, and Lighthouse
// navigates, throttles and clears storage as it pleases, which must not touch the page the scenarios
// drive. Where the target's own binary is not on this machine (a Selenium image) or is older than
// Lighthouse can drive, the scenario skips. Its scores and reports are kept; accessibility and best
// practices below 0.9 fail, performance is noted only (a hosted runner's speed varies too much).
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ScreenEnv } from '../../config/env.ts';
import type { Target } from '../../config/schema.ts';
import type { Device } from '../../devices/device.ts';
import { area, scenario, Skip, skip } from '../context.ts';
import { DESKTOP, fits, resize } from '../boxes.ts';
import { layoutShift } from '../shift.ts';
import { audit, fatal, visit } from '../steps.ts';
import { firstLine, messageOf } from '../../errors.ts';

const SLOWDOWN = 4;
const LIGHTHOUSE: { route: string; build: 'prod' | 'demo' }[] = [
	{ route: 'login', build: 'prod' },
	{ route: 'calendar?view=week', build: 'demo' },
	{ route: 'services', build: 'demo' },
	{ route: 'elearning/5101', build: 'demo' },
	{ route: 'map', build: 'demo' }
];
const FLOOR = { accessibility: 0.9, 'best-practices': 0.9 } as const;
/**
 * The oldest Chromium Lighthouse 13.9.1 drives, as tried: its readme says 66 (`--chrome-path`), but
 * on Ubuntu 24.04, auditing the sign-in page through chrome-launcher, Chromium 91 refuses the
 * Target.getTargetInfo it asks of every target it attaches to ("Not allowed", which failed CI run
 * 51100995406's audits and left the browser down), and 106, 109, 113 and 114 never answer within its
 * 30 s ("Timed out after waiting 30000ms", chrome-109 on CI too); 115, 120, 125 and 159 audit it.
 */
const LIGHTHOUSE_OLDEST_CHROMIUM = 115;

/** The system's own browser, for targets that run it (stable desktop channels). */
function systemBinary(browser: string): string | undefined {
	const candidates: Record<string, string[]> = {
		chrome:
			process.platform === 'win32'
				? ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe']
				: process.platform === 'darwin'
					? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
					: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome'],
		msedge:
			process.platform === 'win32'
				? ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe']
				: process.platform === 'darwin'
					? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
					: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/opt/microsoft/msedge/msedge']
	};
	return candidates[browser]?.find((path) => existsSync(path));
}

/** The target's own browser binary on this machine, or why there is none to audit with. */
function lighthouseBinary(target: Target, env: NodeJS.ProcessEnv = process.env): { binary: string } | { skip: string } {
	const installed = ScreenEnv.parse(env).MYBICOCCA_INSTALLED;
	if (installed?.image) return { skip: `${target.id} runs in a Selenium image (${installed.image}): its browser is not on this machine for Lighthouse` };
	if (installed?.binary) return { binary: installed.binary };
	if (target.kind === 'desktop' && target.channel === 'stable') {
		const binary = systemBinary(target.browser);
		return binary ? { binary } : { skip: `The system's ${target.browser} is not where it is installed by default` };
	}
	return { skip: `${target.id}'s own browser binary is not known (provisioning named none)` };
}

/** The browser's Chromium major version: provisioning's, else what the browser says it is built on. */
function chromiumMajor(d: Device, installedMajor?: number): number | undefined {
	if (installedMajor !== undefined) return installedMajor;
	const based = /Chromium (\d+)/.exec(d.info.basedOn ?? '')?.[1];
	return Number(based ?? d.info.browserVersion.split('.')[0]) || undefined;
}

area((c) => {
	scenario(`CPU ${SLOWDOWN} times slower`, async (t, c) => {
		const d = c.device;
		if (!d.cpu) skip(`${d.info.browser} on ${d.info.system} cannot slow its CPU (CDP's throttling is Chromium's)`);
		if (fits(d, DESKTOP)) await resize(d, DESKTOP);
		await d.cpu(SLOWDOWN);
		const problems: string[] = [];
		for (const route of ['calendar?view=week', 'map', 'services/exams', 'elearning/5101/content']) {
			try {
				await visit(d, c.site, route, { timeout: 120_000 });
				await audit(d, `${route} on a slow CPU`);
				const value = await layoutShift(d, route, 0).catch((e: unknown) => {
					if (e instanceof Skip) return 0;
					throw e;
				});
				if (value > 0) t.diagnostic(`${route}: CLS ${value.toFixed(3)} on a slow CPU`);
			} catch (error) {
				if (fatal(error)) throw error;
				problems.push(`${route}: ${messageOf(error)}`);
			}
		}
		if (problems.length) throw Error(problems.join(' || '));
	});

	const chromiumDesktop = (c.target.kind === 'desktop' || c.target.kind === 'old' || c.target.kind === 'other') && c.target.browser !== 'firefox' && c.target.browser !== 'safari';
	if (chromiumDesktop)
		for (const { route, build } of LIGHTHOUSE)
			scenario(
				`lighthouse ${route}`,
				async (t, c) => {
					const found = lighthouseBinary(c.target);
					if ('skip' in found) skip(found.skip);
					const installed = ScreenEnv.parse(process.env).MYBICOCCA_INSTALLED;
					const major = chromiumMajor(c.device, installed?.major);
					if (major !== undefined && major < LIGHTHOUSE_OLDEST_CHROMIUM)
						skip(`Lighthouse drives Chromium ${LIGHTHOUSE_OLDEST_CHROMIUM} and later, not ${major}`);
					const { launch, Launcher } = await import('chrome-launcher');
					const { default: lighthouse } = await import('lighthouse');
					const { chromiumArgs } = await import('../../devices/desktop/capabilities.ts');
					const { chromiumPrefs } = await import('../../devices/desktop/prefs.ts');
					const profile = mkdtempSync(join(tmpdir(), 'lighthouse-'));
					const text = { language: 'it', fontSize: 16, textScale: 1, minimumFontSize: 0 };
					// The device's own switches, but for what chrome-launcher and Lighthouse own: the profile
					// folder, and the window, which Lighthouse emulates.
					const flags = chromiumArgs({
						browser: c.target.browser as 'chrome' | 'msedge',
						channel: c.target.kind === 'desktop' ? c.target.channel : 'stable',
						binary: found.binary,
						major,
						headless: true,
						profile,
						...text,
						scale: c.target.kind === 'desktop' ? c.target.scale : 1,
						window: { width: 1350, height: 940 },
						system: process.platform as 'linux' | 'darwin' | 'win32'
					}).filter((flag) => !/^--(user-data-dir|window-size|window-position)=/.test(flag));
					// chrome-launcher's own switches turn OptimizationHints off, which alone makes Chrome 151 crash as it
					// starts (151.0.7922.138 on Ubuntu 24.04, CI run 52878852159; 150 and 152 start).
					const launcherFlags = Launcher.defaultFlags().map((flag) => flag.replace(/(?<=^--disable-features=.*)\bOptimizationHints,?/, ''));
					const chrome = await launch({
						chromePath: found.binary,
						userDataDir: profile,
						ignoreDefaultFlags: true,
						chromeFlags: [...launcherFlags, ...flags],
						prefs: chromiumPrefs(text)
					});
					try {
						const result = await lighthouse(c.site.url(build, route), {
							port: chrome.port,
							output: 'html',
							logLevel: 'error',
							formFactor: 'desktop',
							screenEmulation: { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false },
							onlyCategories: ['performance', 'accessibility', 'best-practices']
						});
						if (!result) throw Error('Lighthouse returned nothing');
						const folder = join(c.results, 'lighthouse');
						await mkdir(folder, { recursive: true });
						const name = route.replace(/[^\w.-]+/g, '_');
						await writeFile(join(folder, `${name}.html`), String(result.report));
						const { lhr } = result;
						if (lhr.runtimeError) throw Error(`Lighthouse could not audit ${route}: ${lhr.runtimeError.message}`);
						const scores = Object.fromEntries(Object.entries(lhr.categories).map(([id, category]) => [id, category.score]));
						t.diagnostic(`Lighthouse ${route}: ${Object.entries(scores).map(([id, s]) => `${id} ${s === null ? '?' : Math.round(s * 100)}`).join(', ')}`);
						const low = (Object.keys(FLOOR) as (keyof typeof FLOOR)[]).filter((id) => (scores[id] ?? 0) < FLOOR[id]);
						if (low.length) throw Error(`Lighthouse ${route}: ${low.map((id) => `${id} ${Math.round((scores[id] ?? 0) * 100)} < ${FLOOR[id] * 100}`).join(', ')} (lighthouse/${name}.html)`);
					} finally {
						await chrome.kill();
						try {
							rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
						} catch (error) {
							// A helper process of the browser can hold a file a moment longer: a temporary folder stays.
							t.diagnostic(`The Lighthouse profile ${profile} stays: ${firstLine(error)}`);
						}
					}
				},
				{ timeout: 15 * 60_000 }
			);
});
