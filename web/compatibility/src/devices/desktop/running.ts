// One browser as the machine runs it: its profile, its driver and its session. What is done with the session is device.ts's.
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { remote } from 'webdriverio';
import { run } from '../../core/process.ts';
import { firstLine } from '../../errors.ts';
import { within } from '../../time.ts';
import { capabilities, geckodriverVersionIn, type Engine, type LaunchPlan } from './capabilities.ts';
import {
	CONTAINER_PROFILES,
	childDrivers,
	executableOf,
	holding,
	killDriversOnExit,
	killSafari,
	killTree,
	listProcesses,
	ownChild,
	processAt,
	processesWith,
	startSafaridriver,
	startSelenium,
	type Driver,
	type ProcessEntry
} from './processes.ts';
import type { DesktopTarget, LaunchOptions } from './launch.ts';

type Session = WebdriverIO.Browser;

export class RunningBrowser {
	readonly #target: DesktopTarget;
	readonly #options: LaunchOptions;
	readonly #engine: Engine;
	readonly #plan: () => Promise<LaunchPlan>;
	readonly #started: (session: Session) => Promise<void>;
	session?: Session;
	profile = '';
	#driver?: Driver;
	#profilesRoot = '';
	readonly #profiles: string[] = [];
	/** Starts asked for, so that one given up on knows it. */
	#starts = 0;
	#gecko?: string;
	/** Firefox's main process as it was at the start (`moz:processID`). */
	#browserProcess?: ProcessEntry;

	/** `plan`: what to start it with, asked at each start; `started`: what follows a new session before it is used. */
	constructor(target: DesktopTarget, options: LaunchOptions, engine: Engine, plan: () => Promise<LaunchPlan>, started: (session: Session) => Promise<void>) {
		this.#target = target;
		this.#options = options;
		this.#engine = engine;
		this.#plan = plan;
		this.#started = started;
	}

	/** The version of the geckodriver binary this browser starts with, asked once. */
	async geckodriverVersion(): Promise<string | undefined> {
		const driver = this.#options.installed?.driver ?? this.runnerDriver();
		if (!driver) return undefined;
		this.#gecko ??= geckodriverVersionIn((await run(driver, ['--version'], { limit: 60_000 }).catch(() => undefined))?.stdout ?? '') ?? '0.0.0';
		return this.#gecko;
	}

	/** The profile as the browser sees it: inside a Selenium image, the host's folder is mounted. */
	profileForBrowser(): string {
		// A start still running when the device closed finds no profile: an empty one would put the
		// browser's profile in the working folder.
		if (!this.profile) throw new Error('The browser has no profile: the device was closed');
		return this.#options.installed?.image
			? `${CONTAINER_PROFILES}/${basename(this.profile)}`
			: this.profile;
	}

	/** The driver GitHub's runner images carry for their own browsers (stable channel only). */
	runnerDriver(): string | undefined {
		const t = this.#target;
		if (
			this.#options.installed?.binary ||
			(t.kind === 'desktop' && t.channel !== 'stable') ||
			t.kind === 'old' ||
			t.kind === 'other' ||
			this.#engine === 'safari'
		)
			return undefined;
		const [variable, name] =
			this.#engine === 'firefox'
				? ['GECKOWEBDRIVER', 'geckodriver']
				: t.browser === 'msedge'
					? ['EDGEWEBDRIVER', 'msedgedriver']
					: ['CHROMEWEBDRIVER', 'chromedriver'];
		const folder = process.env[variable];
		if (!folder) return undefined;
		const file = join(folder, name + (process.platform === 'win32' ? '.exe' : ''));
		try {
			readFileSync(file).subarray(0, 1);
			return file;
		} catch {
			return undefined;
		}
	}

	newProfile() {
		if (!this.#profilesRoot) {
			// Never in the results: a job cut off would upload the whole profile with them.
			this.#profilesRoot = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'profiles-'));
			this.#profiles.push(this.#profilesRoot);
		}
		this.profile = mkdtempSync(join(this.#profilesRoot, `${this.#target.browser}-`));
		// A Selenium image's browser runs as the image's own user: it must write the runner's folders.
		if (this.#options.installed?.image)
			for (const folder of [this.#profilesRoot, this.profile]) chmodSync(folder, 0o777);
	}

	/** A start that hangs (a driver or browser that never answers) is given up. */
	async start() {
		const id = ++this.#starts;
		await within(() => this.#startOnce(id), 180_000, 'Starting the browser');
	}

	/** Starts the driver and the browser with a session; `id` tells a start given up on. */
	async #startOnce(id: number) {
		const installed = this.#options.installed ?? {};
		if (this.#engine === 'safari') await killSafari();
		const caps = capabilities(await this.#plan());
		this.#driver = (await this.ownDriver(installed.image)) ?? this.#driver;
		const results = this.#options.results && resolve(this.#options.results);
		if (results) mkdirSync(results, { recursive: true });
		killDriversOnExit();
		// WebdriverIO starts the driver before the session: a session that fails leaves it running.
		const before = new Set(this.#driver ? [] : childDrivers(await listProcesses()).map((p) => p.pid));
		const session = await this.connect(caps, results).catch(async (error: unknown) => {
			if (!this.#driver) {
				const list = await listProcesses();
				for (const driver of childDrivers(list)) if (!before.has(driver.pid)) killTree(driver, ownChild, list);
			}
			throw error;
		});
		// A start given up on meanwhile: this late session is ended, not used.
		if (id !== this.#starts) {
			await within(() => session.deleteSession(), 15_000, 'Ending the late session').catch(async () => {
				const list = await listProcesses();
				killTree(processAt(session.capabilities['wdio:driverPID' as keyof typeof session.capabilities] as number | undefined, list), ownChild, list);
			});
			throw Error('A start given up on');
		}
		this.session = session;
		// Firefox's own process, known again by its start should it have to be ended (stop()).
		const firefox = session.capabilities['moz:processID' as keyof typeof session.capabilities];
		this.#browserProcess = typeof firefox === 'number' ? processAt(firefox, await listProcesses()) : undefined;
		await session.setTimeouts(0, 60_000, 30_000);
		await this.#started(session);
	}

	/** The driver this module starts: a Selenium image's, or Safari's; none where WebdriverIO starts one. */
	async ownDriver(image: string | undefined): Promise<Driver | undefined> {
		if (image) return startSelenium(image, !!this.#options.headless, this.#profilesRoot);
		if (this.#engine === 'safari') return startSafaridriver();
		return undefined;
	}

	/** A WebdriverIO session, with the driver it starts or the one this module started. */
	connect(caps: ReturnType<typeof capabilities>, results: string | undefined): Promise<Session> {
		return remote({
			capabilities: caps,
			// Failures come back as exceptions: the log would repeat them, and the probes for dialogs.
			logLevel: 'silent',
			cacheDir: this.#options.cacheDir,
			...(results && { outputDir: results }),
			// No command waits longer: page calls on classic drivers poll a job instead of waiting.
			connectionRetryTimeout: 90_000,
			connectionRetryCount: 0,
			...(this.#driver && { hostname: '127.0.0.1', port: this.#driver.port, path: '/' })
		});
	}

	/** The session, which is nobody's from now on: to be ended. */
	take(): Session | undefined {
		const s = this.session;
		this.session = undefined;
		return s;
	}

	/** Ends the browser of a session taken (`take`), and its driver, whatever state they are in. */
	async end(s: Session | undefined) {
		const ended = s
			? await within(() => s.deleteSession(), 15_000, 'Ending the session').then(
					() => true,
					() => false
				)
			: false;
		// A dead or hung browser: its driver, its main process and whatever still holds its profile.
		if (!ended) {
			// From one listing of the processes (a PowerShell one takes seconds), not one per process.
			const list = await listProcesses();
			// Each only while it is still the process the suite started (killTree): Windows reuses pids.
			if (s) {
				killTree(processAt(s.capabilities['wdio:driverPID' as keyof typeof s.capabilities] as number | undefined, list), ownChild, list);
				killTree(this.#browserProcess, () => true, list);
			}
			// Chromium's processes, and those of a browser whose launcher ended first: by its profile.
			if (this.profile && !this.#options.installed?.image)
				for (const leftover of processesWith(this.profile, list)) killTree(leftover, holding(this.profile), list);
		}
		if (this.#engine === 'safari') await killSafari();
		await this.#driver?.stop();
		this.#driver = undefined;
	}

	/** The browser's main process. */
	async pidOf(s: Session): Promise<number | undefined> {
		const firefox = s.capabilities['moz:processID' as keyof typeof s.capabilities];
		if (typeof firefox === 'number') return firefox;
		if (this.#engine !== 'chromium' || !this.profile || this.#options.installed?.image)
			return undefined;
		return processesWith(this.profile, await listProcesses()).find((p) => p.main)?.pid;
	}

	/** Asks the running browser for a window of an app's; false where it cannot be asked. */
	async openAppWindow(url: string): Promise<boolean> {
		// The driver starts the browser with this `--test-type`. Without it here too, Chromium's warning about
		// `--no-sandbox` (Edge 119, Brave) lands in the app's window: a bar no student has.
		const args = [`--user-data-dir=${this.profileForBrowser()}`, `--app=${url}`, '--test-type=webdriver'];
		if (this.#options.installed?.image) {
			await this.#driver?.exec?.(['microsoft-edge', ...args]);
			return true;
		}
		const binary =
			this.#options.installed?.binary ??
			processesWith(this.profile, await listProcesses())
				.filter((p) => p.main)
				.map((p) => executableOf(p.command))[0];
		if (!binary) return false;
		// A start that fails is this call's failure, not an error event nobody listens to.
		const child = spawn(binary, args, { stdio: 'ignore', detached: true });
		await new Promise<void>((started, failed) => {
			child.once('spawn', started);
			child.once('error', (error) => failed(Error(`The browser, ${binary}, did not start for an app window: ${error.message}`)));
		});
		child.unref();
		return true;
	}

	/** Takes the profiles away, the browser ended. */
	forget() {
		for (const folder of this.#profiles.splice(0))
			try {
				rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
			} catch (error) {
				// A helper process of the browser can hold a file a moment longer: a temporary folder stays.
				console.warn(`The profiles in ${folder} stay: ${firstLine(error)}`);
			}
		this.profile = '';
		this.#profilesRoot = '';
	}
}
