// Proves a driver can replace the in-page probe for Firefox (and the chromedriver attach,
// `androidUseRunningApp`, for every Chromium browser and in-app view).
// It runs AndroidDevice itself (launch, open, call, press, fill, back, forward, reload) against the
// real site and page bundle, cold start after cold start. Run inside android-emulator-runner, one
// browser per job:
//   node src/devices/android/prototype.ts firefox 115     (geckodriver 0.35, API 31)
//   node src/devices/android/prototype.ts firefox 122     (geckodriver 0.35, API 32)
//   node src/devices/android/prototype.ts chrome | opera | webview 158 | customtabs [host]
// It writes a table to the job summary and exits 1 when any step fails: once it passes on Firefox
// 115 and 122, MYBICOCCA_DRIVERS names it.
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Env } from '../../config/env.ts';
import { provider } from '../../config/runners.ts';
import { CheckedTarget, type Screen } from '../../config/schema.ts';
import { serveWith } from '../../site/server.ts';
import { makeBuilds } from '../../site/sampleBuilds.ts';
import type { Device } from '../device.ts';
import { Emulator } from './adb.ts';
import { appOf, chromiumFlags, driving, type AndroidTarget } from './browsers.ts';
import { softwarePaint } from './drawing.ts';
import { launch } from './launch.ts';
import { provision } from './provision.ts';
import { firstLine } from '../../errors.ts';

const COLD_STARTS = Number(process.env.PROTOTYPE_COLD_STARTS ?? 3);

const PAGE = (n: number) => `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>prototype ${n}</title></head>
<body style="margin:0;font:18px sans-serif">
<a id="next" href="/prototype-${n + 1}.html" style="display:block;margin:160px 40px 40px;padding:24px;background:#1565c0;color:#fff">Avanti</a>
<label style="display:block;margin:40px">Nome <input name="q" style="font-size:18px;width:80%"></label>
</body></html>`;

interface Step {
	name: string;
	ok: boolean;
	ms: number;
	detail?: string;
}

async function step(steps: Step[], name: string, work: () => Promise<string | void>): Promise<boolean> {
	const start = Date.now();
	try {
		const detail = await work();
		steps.push({ name, ok: true, ms: Date.now() - start, detail: detail ?? undefined });
		return true;
	} catch (error) {
		steps.push({ name, ok: false, ms: Date.now() - start, detail: firstLine(error) });
		return false;
	}
}

// Between two documents Firefox 122's page may answer with no address for a moment ("Invalid URL" in two of the
// prototype's steps, CI run 52553481303): that is not yet the page, and the wait goes on; it fails, with what
// the page said, only when the address has not come in its time.
const path = async (device: Device) => {
	const at = String(await device.call('url', [], { again: true, timeout: 30_000 }));
	try {
		return new URL(at).pathname;
	} catch {
		return `no address yet ("${at}")`;
	}
};

async function expectPath(device: Device, wanted: string) {
	const end = Date.now() + 30_000;
	for (;;) {
		const at = await path(device);
		if (at === wanted) return at;
		if (Date.now() > end) throw Error(`at ${at}, not ${wanted}`);
		await new Promise((done) => setTimeout(done, 300));
	}
}

/** What one session must do, whatever reaches the page. */
async function exercise(steps: Step[], device: Device, url: (n: number) => string, target: AndroidTarget) {
	await step(steps, 'open', async () => {
		await device.open(url(1));
		return expectPath(device, '/prototype-1.html');
	});
	await step(steps, 'call a value', async () => {
		const seen = await device.call('appearance', []);
		if (seen.lang !== 'it') throw Error(`the page says lang=${seen.lang}`);
	});
	await step(steps, 'call a promise', async () => {
		if ((await device.call('frame', [])) !== true) throw Error('frame() did not resolve to true');
	});
	// As the suite does before each scenario: Opera lays notes of its own over the page in an installation's first
	// starts (what it blocked, its translation), and they take the press.
	if (device.popups)
		await step(steps, "close the browser's own offers", async () => (await device.popups!.answer()).join('; ') || 'none');
	await step(steps, 'press a link natively (markers proven)', async () => {
		await device.press({ css: 'a#next' });
		return expectPath(device, '/prototype-2.html');
	});
	await step(steps, 'back (system key)', async () => {
		await device.back();
		return expectPath(device, '/prototype-1.html');
	});
	await step(steps, 'forward', async () => {
		await device.forward();
		return expectPath(device, '/prototype-2.html');
	});
	await step(steps, 'reload', async () => {
		await device.reload();
		return expectPath(device, '/prototype-2.html');
	});
	await step(steps, 'fill a field, accents included, read back', async () => {
		await device.fill({ css: 'input[name=q]' }, 'Università Bicocca');
		await device.keyboard?.hide();
	});
	await step(steps, 'navigation during a call', async () => {
		// A call that meets an unload must end (an error, or an answer) within its time, not hang ...
		await device.call('go', [url(3)]);
		const start = Date.now();
		await device.call('frame', [], { timeout: 10_000 }).catch(() => {});
		if (Date.now() - start > 15_000) throw Error(`the call across the navigation took ${Date.now() - start} ms`);
		// ... and with `again` the next document answers.
		return expectPath(device, '/prototype-3.html');
	});
	const app = appOf(target);
	// Opera reads none of its flags (browsers.ts), and the suite's start area skips it too.
	if (device.inspect && app?.flagsFile && app.name !== 'opera')
		await step(steps, 'flags read (chrome://version)', async () => {
			const text = await device.inspect!('chrome://version');
			const missing = chromiumFlags(app.name, false, softwarePaint(target)).filter((f) => !text.includes(f.split('=')[0]));
			if (missing.length) throw Error(`not read: ${missing.join(' ')}`);
		});
}

async function main() {
	const [browser, version] = process.argv.slice(2);
	const { MYBICOCCA_CACHE: cache } = Env.pick({ MYBICOCCA_CACHE: true }).parse(process.env);
	const emulator = await Emulator.connect();
	await emulator.ready();
	const api = String(await emulator.api());
	const playstore = (await emulator.sh(['pm', 'path', 'com.android.vending']).catch(() => '')).includes('package:');
	if (browser === 'firefox') {
		// The prototype is what proves the driver: here the driver is used whatever the run says.
		process.env.MYBICOCCA_DRIVERS = [process.env.MYBICOCCA_DRIVERS, browser].filter(Boolean).join(',');
	}
	const screen: Screen = { text: 1, dark: false, turned: false, navigation: 'threebutton' };
	const target = CheckedTarget.parse({
		kind: 'android',
		runner: provider.runsOn({ system: 'linux', version: '24.04', kvm: true }),
		id: `prototype-${browser}${version ? '-' + version : ''}`,
		browser,
		api,
		family: 'phone',
		image: playstore ? 'playstore' : 'google_apis',
		device: 'pixel_5',
		...(browser === 'chrome' && { chrome: 'pinned' }),
		...(['firefox', 'webview'].includes(browser) && { browserVersion: version }),
		...(browser === 'customtabs' && { host: version ?? 'chrome' }),
		screens: [screen]
	}) as AndroidTarget;
	await provision(target, cache, emulator);

	const builds = makeBuilds();
	for (let n = 1; n <= 4; n++) await writeFile(join(builds.demo, `prototype-${n}.html`), PAGE(n));
	const site = await serveWith({ probe: driving(target) === 'probe' }, { builds });
	const results = process.env.MYBICOCCA_RESULTS ?? 'prototype-results';
	await mkdir(results, { recursive: true });
	const steps: Step[] = [];
	let label = target.id;
	try {
		for (let run = 1; run <= COLD_STARTS; run++) {
			await emulator.sh(['am', 'force-stop', appOf(target)?.package ?? 'it.mybicocca.compat']);
			let device: Device | undefined;
			await step(steps, `cold start ${run} (${driving(target)})`, async () => {
				device = await launch(target, screen, { site, results, cache });
				label = `${device.info.browser} ${device.info.browserVersion}${device.info.basedOn ? ` (${device.info.basedOn})` : ''} on ${device.info.system}`;
			});
			if (!device) continue;
			await exercise(steps, device, (n) => site.url('demo', `prototype-${n}.html`), target);
			await device.close().catch(() => {});
		}
	} finally {
		await site.close();
		builds.remove();
	}
	const table = [
		`### Driver prototype: ${label}`,
		'',
		'| Step | Result | ms | Detail |',
		'|---|---|---|---|',
		...steps.map((s) => `| ${s.name} | ${s.ok ? 'passed' : '**failed**'} | ${s.ms} | ${(s.detail ?? '').replace(/\|/g, '\\|')} |`)
	].join('\n');
	console.log(table);
	if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, table + '\n\n');
	if (steps.some((s) => !s.ok)) process.exitCode = 1;
}

if (import.meta.main) await main();
