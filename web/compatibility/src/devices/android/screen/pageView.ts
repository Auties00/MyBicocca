// Where the page stands on the screen, and the browser's bars around it.
import type { DeviceInfo, WindowMode } from '../../device.ts';
import type { Emulator } from '../adb.ts';
import type { Common, Notes } from '../parts.ts';
import { display } from '../posture.ts';
import { keptPageView, pageView, resumedPackage, type Bounds, type UiNode } from '../ui.ts';
import type { Evidence } from '../evidence.ts';

/** What it asks of the device. */
interface PageViewNeeds {
	readonly evidence: Pick<Evidence, 'keepScreen'>;
	/** Where the browser's bar was placed, and the window it is in. */
	placed(): 'top' | 'bottom' | 'compact' | undefined;
	window(): WindowMode;
	pkg(): string;
	tree(): Promise<UiNode[]>;
	closeOffer(nodes: UiNode[], inStep: boolean): Promise<string | undefined>;
	closeOwnDialog(nodes: UiNode[]): Promise<string | undefined>;
}

/** The page's view, as the system's tree tells it; where it stood last is remembered. */
export class PageView {
	readonly #e: Emulator;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: PageViewNeeds;
	/** Where the page view stood last, by the screen's size, where the bar is and the window: `#pageViewOrKept`. */
	readonly #views = new Map<string, Bounds>();

	constructor(common: Common, device: PageViewNeeds) {
		this.#e = common.e;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	/**
	 * The page's view on screen; a dialog of the browser's own over it (ui.ts `ownDialog`, such as a
	 * link's long-press menu a swipe left behind) is closed with Back first, and reported.
	 */
	async pageView(): Promise<Bounds | null> {
		return (await this.pageViewOrKept(false)).view;
	}

	/**
	 * As `#pageView`, and with `keep` the view where it stood last where the system's tree leaves the browser
	 * out while it is in front (ui.ts `keptPageView`): only to swipe where a finger would, never to measure.
	 */
	async pageViewOrKept(keep: boolean): Promise<{ view: Bounds | null; kept: boolean }> {
		let nodes = await this.#d.tree();
		let view = pageView(nodes, this.#d.pkg());
		if (!view && ((await this.#d.closeOffer(nodes, true)) || (await this.#d.closeOwnDialog(nodes)))) view = pageView((nodes = await this.#d.tree()), this.#d.pkg());
		const { width, height } = await display(this.#e);
		const where = `${width}x${height} ${this.#d.placed() ?? '-'} ${this.#d.window()}`;
		if (view) {
			this.#views.set(where, view);
			return { view, kept: false };
		}
		if (!keep) return { view: null, kept: false };
		const resumed = resumedPackage(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch(() => ''));
		const kept = keptPageView(nodes, this.#d.pkg(), resumed, this.#views.get(where));
		if (kept) {
			const line = `${this.info.browser}: the system's tree listed none of its window while it was in front; swiped where its page view stood last (${where})`;
			console.log(`::warning title=Page view kept::${line}`);
			this.#notes.actionNotes.push(line);
		}
		return { view: kept, kept: kept !== null };
	}

	async measureBars(): Promise<{ top: number; bottom: number; left: number; right: number }> {
		const view = await this.pageView();
		if (!view) throw Error(`No page view on screen to measure the bars around${await this.#d.evidence.keepScreen('no-page-view')}`);
		const { width, height } = await display(this.#e);
		return { top: view.top, bottom: height - view.bottom, left: view.left, right: width - view.right };
	}
}
