// A fault of Safari's own on iOS 26.0, named for what it is and for nothing else. Once a keyboard was
// opened and closed, Safari takes 24 px less of its window for visible and draws what is fixed 24 px too
// high on a scrolled page (https://bugs.webkit.org/show_bug.cgi?id=297779); iOS 26.1 is said to cure it
// (reported there, not measured here). In that state it also tells where fixed parts are up to 150 ms late after
// a scroll by script, which is the audit's line "Fixed to the page" (rented Mac, 27 Dec 2026). That line ends as
// a known limit only if a bare box moved along at the same moment, the window is short by those 24 px, and a
// page with nothing of the app's is short by them too, asked in the same browser each time. The scenario then
// ends as skipped, never as passed.
import type { Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import { ADRIFT, BARE_TOO } from '../page/options.ts';
import type { PageApi } from '../page/index.ts';
import type { Site } from '../site/contract.ts';
import { endAsSkipped, noteInReport } from './context.ts';
import { fatal, settled } from './steps.ts';

export const KNOWN_LIMIT = 'known limit of Safari on iOS 26.0: a plain page shows it too';
/** What Safari 26.0 takes off, in the screen's points, and how far from it a reading may be. */
const SHIFT = 24;
const NEAR = 0.5;
/** The bar fixed at the top of the suite's plain page (site/builds.ts): told in the report, not judged (`plainToo`). */
const PLAIN_BAR = 'header';

export interface Look extends ReturnType<PageApi['windowShown']> {
	keyboard: boolean | undefined;
}

/** Only an iPhone's Safari on 26.0: on the iPad with 26.0, and on 26.5 and 27.2, the fault was never seen. */
export const mayShift = (target: Target) =>
	target.kind === 'ios' && target.browser === 'safari' && target.family === 'phone' && target.version === '26.0';

/**
 * Starts Safari afresh where a keyboard opened earlier may have left it with the fault, which lasts until
 * Safari ends: what is tested next is the app, with every check as strict. Every other target goes on as it is.
 */
export async function withoutShift(target: Target, device: Pick<Device, 'reopen'>, site: Pick<Site, 'url'>) {
	if (!mayShift(target)) return;
	await device.reopen(site.url('demo', '__ci/blank'));
	noteInReport('Safari was started afresh first: on iOS 26.0 a keyboard opened earlier leaves 24 px of its window missing until it ends');
}

/** Whether exactly Safari's 24 points are missing, with no keyboard open. `zoom` is the page zoom in percent. */
export function short(look: Look, zoom: number) {
	return look.keyboard === false && Math.abs(((look.inner - look.shown) * zoom) / 100 - SHIFT) <= NEAR;
}

/**
 * Whether the plain page, just swiped, has the fault too: as short, in as wide a window. Where its fixed bar
 * stands does not say it: in one browser, still 24 px short, it was read at -24 and seconds later at 0 (rented
 * Mac, 27 Dec 2026).
 */
export function plainToo(app: Look, plain: Look, zoom: number) {
	return short(plain, zoom) && Math.abs(plain.width - app.width) <= 1;
}

const said = (look: Look) =>
	`window ${look.width}x${look.inner}, ${look.shown} of it shown${look.top === null ? '' : `, a bar fixed at the top at ${look.top}`}, ` +
	(look.keyboard === undefined ? 'keyboard unknown' : look.keyboard ? 'keyboard open' : 'no keyboard');

/** One scenario's lines about fixed parts, kept apart until the plain page was asked. */
export class SafariShift {
	readonly #device: Device;
	readonly #site: Pick<Site, 'url'>;
	readonly #zoom: number;
	readonly #kept: { problem: string; look: Look }[] = [];

	constructor(device: Device, site: Pick<Site, 'url'>, zoom = 100) {
		this.#device = device;
		this.#site = site;
		this.#zoom = zoom;
	}

	async #look(css?: string): Promise<Look> {
		return {
			...(await this.#device.call('windowShown', css === undefined ? [] : [css], { again: true })),
			keyboard: await this.#device.keyboard?.shown()
		};
	}

	/** The audit's problems without those the plain page is to be asked about; all others stay with the audit. */
	async keep(where: string, problems: string[]): Promise<string[]> {
		const fixed = problems.filter((problem) => problem.startsWith(ADRIFT) && problem.endsWith(BARE_TOO));
		if (!fixed.length) return problems;
		const look = await this.#look();
		noteInReport(`${where}: ${said(look)}`);
		if (!short(look, this.#zoom)) return problems;
		for (const problem of fixed) noteInReport(`${where}: ${problem}`);
		this.#kept.push({ problem: `${where}: ${fixed.join(' | ')}`, look });
		return problems.filter((problem) => !fixed.includes(problem));
	}

	/**
	 * Asks the plain page, once the scenario's other checks are done, as it takes the browser off the app's
	 * page: what it does not explain comes back as problems. Read right after the swipe that folds the bars: a
	 * scroll by script brings the bars back on so plain a page, and the fault is gone from it.
	 */
	async judge(): Promise<string[]> {
		if (!this.#kept.length) return [];
		const problems = this.#kept.map(({ problem }) => problem);
		let plain: Look;
		try {
			await this.#device.open(this.#site.url('demo', '__ci/plain'));
			await settled(this.#device);
			await this.#device.bars?.fold(false);
			await settled(this.#device);
			plain = await this.#look(PLAIN_BAR);
		} catch (error) {
			if (fatal(error)) throw error;
			return [...problems, `The plain page could not be asked: ${messageOf(error)}`];
		}
		noteInReport(`The plain page: ${said(plain)}`);
		if (!this.#kept.every(({ look }) => plainToo(look, plain, this.#zoom))) return problems;
		endAsSkipped(KNOWN_LIMIT);
		return [];
	}
}
