// Closing the tabs a scenario opened, between scenarios, with what the driver said when one would not
// close. Kept apart from the device so that its decisions can be tested without a browser.
import { firstLine } from '../../errors.ts';

/** What closing needs of the driver: its list of tabs, closing one, and a tab's address. */
export interface TabDriver {
	handles(): Promise<string[]>;
	close(handle: string): Promise<void>;
	address(handle: string): Promise<string>;
	/** Whether the browser's own list shows it as a page in no tab (`inNoTab`). */
	noTab?(handle: string): Promise<boolean>;
	sleep(ms: number): Promise<void>;
}

/** A tab that stayed open: the browser is taken for dead, with what the driver said. */
export class TabStuck extends Error {}

/**
 * Those of `handles` that are no tabs: pages Chrome keeps for itself. Chrome 159 on Android 12L to 14 makes one now and
 * then, mostly some seconds after the phone's time zone has changed: a hidden about:blank that its tab counter does
 * not count. The driver lists it like a tab, but cannot close it ("failed to close window in 20 seconds"), and asking
 * its address then hung for 240 s: the scenario after it failed, in 15 of 17 cases the one after "time in New York"
 * or "time in Tokyo" (CI run 52878852159, looked at in run 52926322631).
 * `list` is what the browser's DevTools socket answers on `/json/list`: a tab's page has its tab's number for an id
 * there, a page that is in no tab its target's id, which is the driver's handle. Where the device's own tab (`main`)
 * goes by its target's id too, or the browser is not known to number its tabs (`numbered`: known from before, or
 * from this list), that tells nothing, and every handle counts as a tab.
 */
export function inNoTab(list: unknown, main: string, handles: readonly string[], numbered = false): string[] {
	const ids = pageIds(list);
	if (ids.has(main) || !(numbered || numbersTabs(list, main))) return [];
	return handles.filter((h) => ids.has(h));
}

/** Whether a browser's list gives its tabs numbers: one of them has one, and the device's own tab is not there by its target's id. */
export function numbersTabs(list: unknown, main: string): boolean {
	const ids = pageIds(list);
	return !ids.has(main) && [...ids].some((id) => /^\d+$/.test(id));
}

function pageIds(list: unknown): Set<string> {
	if (!Array.isArray(list)) return new Set();
	return new Set(list.map((t) => (t ?? {}) as Record<string, unknown>).filter((t) => t.type === 'page').map((t) => String(t.id)));
}

/** What chromedriver says of a page that gave no sign of closing. */
const NO_ANSWER = /failed to close window in \d+ seconds/;

const listed = (list: string[] | string) => (typeof list === 'string' ? list : `[${list.join(', ')}]`);

/**
 * Closes `extra`, the tabs the scenario opened. A close that fails is looked into: what chromedriver
 * answers to Get Window Handles at once and a second later, and each listed tab's address. Chrome 159
 * answered an empty list once and left the tab open (android-33-phone-chrome-1, CI run 51780356296:
 * "All window handles were removed", WebdriverIO's own words for an empty answer, both tabs still
 * listed after). A tab still listed is closed once more in the ordinary way, as tidying up between
 * scenarios, and that is noted; a tab still there after that throws `TabStuck`. A tab gone after the
 * error is noted only. One the browser's list shows in no tab by then is left alone, and that is noted; one whose
 * close got no answer is not asked for its address, which hung for 240 s. Returns the notes. `dead`: an error that already says the browser died.
 */
export async function closeTabs(driver: TabDriver, extra: string[], dead: (error: unknown) => boolean): Promise<string[]> {
	const notes: string[] = [];
	const read = () =>
		driver.handles().catch((error: unknown) => {
			if (dead(error)) throw error;
			return `unread (${firstLine(error)})`;
		});
	for (const handle of extra) {
		const failed = await driver.close(handle).then(
			() => undefined,
			(error: unknown) => {
				if (dead(error)) throw error;
				return error;
			}
		);
		if (failed === undefined) continue;
		const now = await read();
		await driver.sleep(1000);
		const later = await read();
		if (typeof later !== 'string' && later.includes(handle) && (await driver.noTab?.(handle))) {
			notes.push(`A page of the browser's own, in no tab, does not close and is left alone: closing ${handle}: ${firstLine(failed)}`);
			continue;
		}
		const where: string[] = [];
		if (typeof later !== 'string')
			for (const h of later)
				if (h === handle && NO_ANSWER.test(firstLine(failed))) where.push(`${h} not asked, its close got no answer`);
				else where.push(`${h} ${await driver.address(h).catch((error: unknown) => `unread (${firstLine(error)})`)}`);
		const evidence =
			`closing ${handle}: ${firstLine(failed)}; Get Window Handles answered ${listed(now)} at once and ${listed(later)} a second later` +
			(where.length ? ` (${where.join(', ')})` : '');
		if (typeof later === 'string') throw new TabStuck(evidence, { cause: failed });
		if (!later.includes(handle)) {
			notes.push(`A tab the last scenario opened closed with an error: ${evidence}`);
			continue;
		}
		const again = await driver.close(handle).then(
			() => undefined,
			(error: unknown) => {
				if (dead(error)) throw error;
				return error;
			}
		);
		if (again !== undefined) throw new TabStuck(`${evidence}; closed once more: ${firstLine(again)}`, { cause: failed });
		const after = await read();
		if (typeof after === 'string' || after.includes(handle))
			throw new TabStuck(`${evidence}; closed once more, then listed ${listed(after)}`, { cause: failed });
		notes.push(`A tab the last scenario opened closed only when closed once more: ${evidence}`);
	}
	return notes;
}
