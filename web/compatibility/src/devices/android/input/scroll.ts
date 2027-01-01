// A finger's scroll over the page, and what it does to the browser's bars: folds them away, brings them back, and ends an
// older Firefox's bar lying over its page (barOverPage.ts).
import type { Device, DeviceInfo, Settings } from '../../device.ts';
import type { Emulator } from '../adb.ts';
import type { BrowserApp } from '../browsers.ts';
import type { Common, Notes } from '../parts.ts';
import { display } from '../posture.ts';
import { fingerScroll, type Scrolled } from '../fingerScroll.ts';
import { addressBar, pageView, type Bounds, type UiNode } from '../ui.ts';
import { barOverLayer, barOverPage, barOverStill, LAST_FIREFOX, scrolledOff, scrolledSaid } from '../barOverPage.ts';
import type { Evidence } from '../evidence.ts';

/** A finger's way up the page to fold the bars, in parts of its height (`#foldBars`). */
const SWIPED = [0.7, 0.35] as const;
/**
 * How long that finger takes; the second and third of one scroll take twice and three times as long
 * (`#fingerScroll`): on a slow emulator the page went 115 px under one and the toolbar stayed out, three times
 * running (Firefox 162 on Android 9, CI run 53017330283).
 */
const SWIPE_MS = 450;
/** A finger's way down the page, in parts of its height: what the page scrolls back before the next swipe on (`#fingerScroll`). */
const DRAWN_BACK = [0.4, 0.6] as const;

/** What they ask of the device. */
interface ScrollNeeds {
	readonly evidence: Pick<Evidence, 'keepScreen'>;
	/** What the device is set to now, and where the browser's bar was placed. */
	state(): Settings;
	placed(): 'top' | 'bottom' | 'compact' | undefined;
	pkg(): string;
	tree(): Promise<UiNode[]>;
	pageViewOrKept(keep: boolean): Promise<{ view: Bounds | null; kept: boolean }>;
	measureBars(): Promise<{ top: number; bottom: number }>;
	sleep(ms: number): Promise<void>;
	call: Device['call'];
}

/** The suite's own scrolls, never a scenario's. */
export class Scroll {
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: ScrollNeeds;

	constructor(common: Common, device: ScrollNeeds) {
		this.#e = common.e;
		this.#app = common.app;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	/** How much of the page's view on the screen the page shows itself in (Firefox's toolbar at the foot lies over the rest); undefined with no view there. */
	async #shownPart(): Promise<number | undefined> {
		const view = pageView(await this.#d.tree(), this.#d.pkg());
		const { devicePixelRatio, visual } = await this.#d.call('viewport', [], { again: true });
		return view ? Math.min(1, (visual.height * devicePixelRatio * visual.scale) / (view.bottom - view.top)) : undefined;
	}

	fingerScroll(): Promise<Scrolled> {
		let swipes = 0;
		return fingerScroll({
			height: async () => {
				const { innerHeight, visual } = await this.#d.call('viewport', [], { again: true });
				return Math.max(innerHeight, visual.height);
			},
			room: async () => {
				const nodes = await this.#d.tree();
				const [view, bar] = [pageView(nodes, this.#d.pkg()), addressBar(nodes, this.#d.pkg())?.bounds];
				if (!view || !bar) return undefined;
				const { visual } = await this.#d.call('viewport', [], { again: true });
				return ((bar.bottom - bar.top) * visual.width) / (view.right - view.left);
			},
			// On the page: over the calendar's hours a finger scrolls those, to their end first (a foldable, 336 px high).
			swipe: async () => {
				const from = (await this.#d.call('pageGrip', [SWIPED[0]], { again: true })) ?? SWIPED[0];
				const part = (await this.#shownPart()) ?? 1;
				return this.foldBars([from * part, (from - SWIPED[0] + SWIPED[1]) * part], SWIPE_MS * ++swipes);
			},
			back: async () => {
				const { scrollY, visual } = await this.#d.call('viewport', [], { again: true });
				if (scrollY > visual.height * (DRAWN_BACK[1] - DRAWN_BACK[0])) await this.foldBars(DRAWN_BACK);
				// Near the top a finger drawn down has Firefox load the page again: put there, where a student begins.
				else await this.#d.call('scrollPlace', [0]);
			}
		});
	}

	/**
	 * Firefox up to 132 with its address bar at the top and Android's animations off can leave a page under its bar
	 * after the bar came back (barOverPage.ts): a student ends that with a scroll that moves the bar, and so does the
	 * suite, before a press, only where the sign is there. Said in the log and the report each time, with whether
	 * the scroll ended it; the press is proven afterwards as ever.
	 */
	async barOffPage(name: string): Promise<string | undefined> {
		if (!this.barCanLie()) return undefined;
		const over = await this.barOver();
		if (over === undefined) return undefined;
		// Not with a layer open: the swipe could drag a short sheet shut, which the flow did not ask for. Said, and
		// the press goes on as it is.
		const layer = await this.#d.call('layer', [], { again: true }).catch(() => 'layer that could not be read');
		if (layer) {
			const line = `${name}: Firefox's address bar lay ${over} px over the page (Firefox up to 132, bar on top, animations off); not scrolled, a ${layer} being open`;
			console.log(`::notice title=Address bar over the page::${this.info.browser}: ${line}`);
			this.#notes.actionNotes.push(line);
			return barOverLayer(over, layer);
		}
		const did = await scrolledOff(() => this.barOver(), () => this.barMoved(), 2);
		const line = `${name}: Firefox's address bar lay ${over} px over the page (Firefox up to 132, bar on top, animations off); ${scrolledSaid(did)}`;
		console.log(`::notice title=Address bar over the page::${this.info.browser}: ${line}`);
		this.#notes.actionNotes.push(line);
		return did.still === undefined ? undefined : barOverStill(did.still);
	}

	/** The cheap conditions: the page view is read from the screen's tree only where the bar can lie over the page. */
	barCanLie(placed: 'top' | 'bottom' = 'top'): boolean {
		return !!this.#d.state().reducedMotion && this.#app?.engine === 'gecko' && this.#d.placed() === placed && Number.parseInt(this.info.browserVersion, 10) <= LAST_FIREFOX;
	}

	/** Whether the bar at the foot is folded away, by the page's own height: it has all of the view then (barOverPage.ts). */
	async barFoldedAtFoot(): Promise<boolean> {
		if (!this.barCanLie('bottom') || (await this.#e.keyboardShown())) return false;
		return ((await this.#shownPart().catch(() => undefined)) ?? 0) > 0.98;
	}

	/** The address bar's height on the screen, for what is said of it. */
	async barHeight(): Promise<number> {
		const bar = addressBar(await this.#d.tree(), this.#d.pkg())?.bounds;
		return bar ? bar.bottom - bar.top : 0;
	}

	async #barLies(): Promise<number | undefined> {
		const nodes = await this.#d.tree();
		const view = pageView(nodes, this.#d.pkg());
		const { visual } = await this.#d.call('viewport', [], { again: true });
		const bar = addressBar(nodes, this.#d.pkg())?.bounds;
		return view ? barOverPage({ engine: this.#app?.engine, version: this.info.browserVersion, placed: this.#d.placed(), view, bar, visual }) : undefined;
	}

	/** How far the bar lies over the page, no keyboard up; undefined where it does not. */
	async barOver(): Promise<number | undefined> {
		if (await this.#e.keyboardShown()) return undefined;
		const first = await this.#barLies().catch(() => undefined);
		if (first === undefined) return undefined;
		// Looked at twice: a page the keyboard has just left, or a bar still folding, says its new height a moment later.
		await this.#d.sleep(700);
		const over = await this.#barLies().catch(() => undefined);
		return over === undefined || Math.abs(over - first) > 4 ? undefined : over;
	}

	/** Down the page and back: the bar folds away and comes again, as under a student's finger. */
	async barMoved(): Promise<void> {
		const view = pageView(await this.#d.tree(), this.#d.pkg());
		if (!view) return;
		const x = (view.left + view.right) / 2;
		const height = view.bottom - view.top;
		await this.#e.swipe(x, view.top + height * 0.7, x, view.top + height * 0.45, 450);
		await this.#d.sleep(700);
		await this.#e.swipe(x, view.top + height * 0.45, x, view.top + height * 0.7, 450);
		await this.#d.sleep(900);
	}

	/** Whether the bars folded under a swipe over the page, `from` and `to` in parts of its height. */
	async foldBars([from, to]: readonly [number, number] = SWIPED, ms = SWIPE_MS): Promise<boolean> {
		const { view, kept } = await this.#d.pageViewOrKept(true);
		if (!view) throw Error(`No page view on screen to swipe${await this.#d.evidence.keepScreen('no-page-view')}`);
		const { height: screen } = await display(this.#e);
		const before = view.top + (screen - view.bottom);
		const x = (view.left + view.right) / 2;
		const height = view.bottom - view.top;
		// Swiped where it last stood: whether the bars folded is the page's word on its own height then.
		const shown = async () => {
			const { innerHeight, visual } = await this.#d.call('viewport', [], { again: true });
			return Math.max(innerHeight, visual.height);
		};
		const was = kept ? await shown() : 0;
		await this.#e.swipe(x, view.top + height * from, x, view.top + height * to, ms);
		await this.#d.sleep(900);
		if (kept) return (await shown()) > was + 4;
		const after = await this.#d.measureBars();
		return after.top + after.bottom < before - 4;
	}
}
