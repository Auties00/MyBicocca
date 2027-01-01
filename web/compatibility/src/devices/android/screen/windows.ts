// The browser's window: whether it draws, the windows beside it, and the split, free and desktop windows of tablets and
// foldables.
import { Unsupported, type Device, type DeviceInfo, type WindowMode } from '../../device.ts';
import type { Emulator } from '../adb.ts';
import { TEST_APP, type BrowserApp } from '../browsers.ts';
import type { AndroidSetup, Common, Notes } from '../parts.ts';
import { cropOff, filledOff } from '../markers.ts';
import { DRAWS_WITHIN_MS, drawsOrStartsAgain, FILL, FILLS, losesFreeWindow, windowDraws } from '../windowDraws.ts';
import { isDead } from '../page.ts';
import { display, orientation, type Hinged } from '../posture.ts';
import { otherWindows, sheets, taskOf, type UiNode, type WindowInfo } from '../ui.ts';
import type { Evidence } from '../evidence.ts';
import type { PageView } from './pageView.ts';
import type { Dialogs } from './dialogs.ts';

/** What it asks of the device. */
interface WindowsNeeds {
	readonly evidence: Pick<Evidence, 'keepScreen'>;
	readonly view: Pick<PageView, 'pageView'>;
	readonly dialogs: Pick<Dialogs, 'answer'>;
	readonly hinge: Hinged;
	/** Whether the screen stands on its side by the suite's own turning. */
	turned(): boolean;
	pkg(): string;
	/** The suite's blank page. */
	blank(): string;
	tree(): Promise<UiNode[]>;
	mobile<T>(name: string, args: Record<string, unknown>): Promise<T>;
	turn(landscape: boolean): Promise<void>;
	reopen(url: string): Promise<void>;
	sleep(ms: number): Promise<void>;
	call: Device['call'];
}

/** The window of one browser. */
export class Windows {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: WindowsNeeds;
	/** Whether a search for marks ended on a screen that showed one picture all along (input/press.ts `prove`): looked into at the next reset. */
	stoodStill = false;
	/** The window showed no colour after a new start either, which was said: not looked at again until the next boot, or until the screen shows a page's marks. */
	standsStill = false;
	window: WindowMode = 'full';
	/** The browser is being started in a free window (`setWindow`). */
	free = false;

	constructor(common: Common, device: WindowsNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	/** Whether the browser's window shows the page's new colour (windowDraws.ts). */
	#windowDraws(): Promise<boolean> {
		return windowDraws({
			fill: (colour) => this.#d.call('fillWindow', [colour]),
			shot: () => this.#e.screenshot(),
			// The view read at each look: a dialog of Android's over the page hides it for a while.
			filled: async (png) => {
				const view = await this.#d.view.pageView();
				return view ? filledOff(await cropOff(png, view), FILL, FILLS) : filledOff(png, FILL);
			},
			pause: () => this.#d.sleep(500),
			now: () => Date.now()
		});
	}

	/** Sees that the browser's window draws, on the blank page; starts the browser again where it does not (windowDraws.ts), never silent. */
	async drawsAgain(when: string): Promise<string | undefined> {
		if (this.#setup.driving === 'native' || this.standsStill) return undefined;
		const stood = await drawsOrStartsAgain(when, {
			draws: () => this.#windowDraws(),
			answer: () =>
				this.#d.dialogs.answer().then(
					(answers) => answers.map((a) => a.said),
					(error: unknown) => {
						if (isDead(error)) throw error;
						return [];
					}
				),
			startAgain: () => this.#d.reopen(this.#d.blank()),
			keep: () => this.#d.evidence.keepScreen('stood-still').catch(() => '')
		});
		if (!stood) return undefined;
		this.standsStill = !stood.draws;
		console.log(`::warning title=Window not drawn::${this.info.browser} on ${this.info.system}: ${stood.said}`);
		return stood.said;
	}

	async windows(): Promise<string[]> {
		const windows = await this.#d.mobile<WindowInfo[]>('listWindows', { skipScreenshots: true });
		return [...otherWindows(windows, this.#d.pkg()), ...sheets(await this.#d.tree(), this.#d.pkg())];
	}

	async #task(): Promise<{ id: number; mode: string }> {
		const pkg = this.#setup.target.browser === 'customtabs' ? TEST_APP.package : this.#d.pkg();
		const task = taskOf(await this.#e.sh(['dumpsys', 'activity', 'activities']), pkg);
		if (!task) throw Error(`No task of ${pkg}`);
		return task;
	}

	async setWindow(mode: WindowMode): Promise<void> {
		if (!this.#setup.modes.includes(mode)) throw new Unsupported(`${mode} is not offered on ${this.info.system}`);
		const e = this.#e;
		if (mode === 'full') {
			if (this.window === 'full') return;
			// Out of a split or a free window: the browser starts again full screen on its page.
			const url = (await this.#d.call('url', [], { again: true }).catch(() => undefined)) as string | undefined;
			await this.#d.reopen(url ?? this.#d.blank());
			this.window = 'full';
			return;
		}
		let task = await this.#task();
		if (mode === 'split-half') {
			// The other half: the Settings app, which any image has.
			await e.sh(['am', 'start', '-W', '-a', 'android.settings.SETTINGS']);
			await e.sh(['dumpsys', 'activity', 'service', 'SystemUIService', 'WMShell', 'splitscreen', 'moveToSideStage', String(task.id), '1']);
		} else if (mode === 'freeform') {
			await e.sh(['am', 'start', '-W', '--windowingMode', '5', '-n', await this.#component()]);
			await this.#d.sleep(1000);
			task = await this.#task();
			const lost = /freeform/.test(task.mode) && !(await this.#windowDraws());
			if (lost) {
				const kept = await this.#d.evidence.keepScreen('free-window').catch(() => '');
				if (!losesFreeWindow(this.#setup.target)) throw Error(`The browser, moved open into a free window, drew nothing of its page there for ${DRAWS_WITHIN_MS / 1000} s${kept}`);
				const line = `known limit: ${this.info.browser}, moved open into a free window, drew nothing of its page there: started anew in one${kept}`;
				console.log(`::warning title=Free window::${this.info.browser} on ${this.info.system}: ${line}`);
				this.#notes.actionNotes.push(line);
			}
			if (lost || !/freeform/.test(task.mode)) {
				// Android 11 makes no free window of a task that is open, in front or not: only a browser started
				// anew has one (Firefox on its tablet, run 52915526355; ActivityStarter.setTargetStackIfNeeded).
				this.free = true;
				await this.#d.reopen(this.#d.blank()).finally(() => (this.free = false));
				// The start left a turned tablet upright.
				if ((await orientation(this.#d.hinge)) !== (this.#d.turned() ? 'landscape' : 'portrait')) await this.#d.turn(this.#d.turned());
				task = await this.#task();
			}
			const { width, height } = await display(this.#e);
			await e.sh(['am', 'task', 'resize', String(task.id), ...[0.1 * width, 0.1 * height, 0.75 * width, 0.85 * height].map((n) => String(Math.round(n)))]);
		} else if (mode === 'desktop-windowing') {
			await e.sh(['dumpsys', 'activity', 'service', 'SystemUIService', 'WMShell', 'desktopmode', 'moveToDesktop', String(task.id)]);
		} else throw Error(`${mode} is not an Android window mode`);
		const wanted = mode === 'split-half' ? /multi-window|split/ : /freeform/;
		const end = Date.now() + 15_000;
		for (;;) {
			const now = await this.#task();
			if (wanted.test(now.mode)) break;
			if (Date.now() > end) throw Error(`The browser's window stayed ${now.mode}, not ${mode}`);
			await this.#d.sleep(500);
		}
		this.window = mode;
		await this.#d.sleep(1200);
	}

	async #component(): Promise<string> {
		const pkg = this.#d.pkg();
		const resolved = (await this.#e.sh(['cmd', 'package', 'resolve-activity', '--brief', pkg]).catch(() => '')).trim().split('\n').pop() ?? '';
		return resolved.includes('/') ? resolved : this.#setup.target.browser === 'webview' ? TEST_APP.webview : `${pkg}/${this.#app!.activity}`;
	}
}
