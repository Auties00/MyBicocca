// How the device and its browser stand: on its side or upright, folded, with the bar at the top or at the foot, and with
// the keyboard or the address bar's suggestions out of the way.
import { DeviceDied, Unsupported, type Device, type DeviceInfo } from '../../device.ts';
import type { Emulator } from '../adb.ts';
import type { BrowserApp } from '../browsers.ts';
import type { AndroidSetup, Common } from '../parts.ts';
import { placeBars, type BrowserUi } from '../browserUi.ts';
import { fold, turn, type Hinged } from '../posture.ts';
import { SUGGESTIONS_ID } from '../ui.ts';
import { BACK } from '../keys.ts';
import { Tabs } from '../page/tabs.ts';

/** What it asks of the device. */
interface StanceNeeds {
	readonly tabs: Pick<Tabs, 'followRebuiltTab'>;
	/** The browser's own UI, as browserUi.ts drives it, and turning and folding, as posture.ts does them. */
	readonly ui: BrowserUi;
	readonly hinge: Hinged;
	/** The device's own `posture`, on a foldable alone. */
	posture(): Device['posture'];
	native<T>(work: (session: WebdriverIO.Browser) => Promise<T>): Promise<T>;
	sleep(ms: number): Promise<void>;
}

/** What was last asked for, as it stands now. */
export class Stance {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #d: StanceNeeds;
	/** When `hideKeyboard` last saw the keyboard gone (Date.now()). */
	keyboardGone = 0;
	turned: boolean;
	posture?: 'closed' | 'half' | 'open';
	placed?: 'top' | 'bottom' | 'compact';

	constructor(common: Common, device: StanceNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#d = device;
		this.turned = common.setup.screen.turned;
		this.posture = common.setup.screen.posture;
		this.placed = common.setup.screen.bars;
	}

	/** The posture the screen configuration says, before the browser starts (start/start.ts `start` at boot, after a reboot). */
	async foldAsConfigured() {
		if (this.#d.posture()) await this.fold(this.#setup.screen.posture ?? 'open');
	}

	/** Turns the screen; the page answers the turn over several frames. */
	async turn(landscape: boolean): Promise<void> {
		await turn(this.#d.hinge, landscape);
		this.turned = landscape;
		await this.#d.sleep(1200);
	}

	/**
	 * Runs `work` with the screen upright, as a person turns a phone to reach a menu longer than the
	 * landscape screen is tall, and turns it back after. `work` as it is on an upright screen.
	 */
	async upright<T>(work: () => Promise<T>): Promise<T> {
		if (!this.turned) return work();
		await this.turn(false);
		try {
			return await work();
		} finally {
			await this.turn(true);
		}
	}

	/** Folds or unfolds the hinge; the page answers over several frames. */
	async fold(to: 'closed' | 'half' | 'open'): Promise<void> {
		await fold(this.#d.hinge, to);
		this.posture = to;
		await this.#d.sleep(1200);
	}

	/**
	 * Puts the keyboard away with BACK. A keyboard still up 10 s on is one BACK does not reach: it went
	 * past the keyboard to the browser, which left its page. In CI run 51154186076 (API 34, Chrome 159)
	 * the keyboard stayed on screen over no field of Chrome's, and each later reset pressed BACK again,
	 * 49 times, until Chrome left its first page, closed the tab and stopped. So the browser is restarted
	 * at once (DeviceDied), which takes such a keyboard down with it.
	 */
	async hideKeyboard(): Promise<void> {
		if (!(await this.#e.keyboardShown())) return;
		await this.#e.keyevent(BACK);
		const end = Date.now() + 10_000;
		while (await this.#e.keyboardShown()) {
			if (Date.now() > end) throw new DeviceDied('The keyboard stayed up 10 s after BACK: BACK does not reach it, and goes to the browser instead');
			await this.#d.sleep(250);
		}
		this.keyboardGone = Date.now();
		await this.#d.sleep(400);
	}

	/**
	 * Leaves a Chromium browser's address bar in edit mode, as a person does: BACK takes its keyboard
	 * down, and BACK again leaves the bar. Its suggestions lie over the whole page, and the page opened
	 * under them is not reached. A Tab out of the page puts Chrome 159 so: after "focus in folder" in all
	 * five API 34 Chrome jobs of CI run 51154186076 (and "focus in pin-create" before it in two), the
	 * phones' presses found their controls hidden for 33 to 41 scenarios running, and the reset's one
	 * BACK for the keyboard left the bar editing. A bar still editing after two fails the reset by name.
	 */
	async leaveAddressBar(): Promise<void> {
		const app = this.#app;
		if (app?.engine !== 'chromium' || this.#setup.target.browser === 'customtabs') return;
		const id = `${app.package}:id/${SUGGESTIONS_ID}`;
		const editing = async () => (await this.#d.native((s) => s.findElements('id', id))).length > 0;
		for (let press = 0; await editing(); press++) {
			if (press === 2) throw new DeviceDied(`${app.label}'s address bar stays in edit mode after two BACKs, its suggestions over the page`);
			await this.#e.keyevent(BACK);
			await this.#d.sleep(700);
		}
	}

	/** Moves the address bar or toolbar through the browser's own setting (browserUi.ts). */
	async placeBars(where: 'top' | 'bottom' | 'compact'): Promise<void> {
		if (!this.#app) throw new Unsupported(`${this.info.browser}'s bar does not move`);
		await placeBars(this.#d.ui, this.#app, where);
		this.placed = where;
		await this.#d.tabs.followRebuiltTab('its bar moved');
	}
}
