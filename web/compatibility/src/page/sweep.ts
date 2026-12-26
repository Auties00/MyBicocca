// The width sweep: opens a page in a frame and gives the frame each width in turn. The layout answers
// a frame's size as it does a window's, in any browser, Safari included, and thousands of widths take
// seconds. A first reading can precede what scripts lay out: only what lasts is a failure.
import { emptyColumn } from './columns.ts';
import { describe, overflow, pause, splits, until } from './dom.ts';

/** A layer to open before the sweep, and the controls in it that must stay inside the frame. */
export interface Press {
	/** The control that opens the layer, clicked from the page's side. */
	open: string;
	/** What shows once the layer is open. */
	layer: string;
	controls: string[];
}

/** What a page is opened for, and the least width it may have in a window of `from` px or more. */
export interface Least {
	css: string;
	from: number;
	width: number;
}

/** A width and what was wrong at it. */
export type Bad = [width: number, what: string];

const HEIGHT = 900;

/**
 * Sweeps `route` (a path of this site) from `from` to `to` pixels wide, one pixel at a time. Each
 * width is checked for sideways overflow, a lost or outside control of the layer, a main part under
 * its least width, and, at every fourth width, a word of a heading or of a row's name split over lines
 * and a column nothing stands in. Returns what stayed wrong at each width, or why the sweep could not
 * run.
 */
export async function sweep(job: {
	route: string;
	from: number;
	to: number;
	press?: Press;
	least?: Least;
}): Promise<{ bad: Bad[]; widths: number } | { error: string }> {
	const { route, from, to, press, least } = job;
	const frame = document.createElement('iframe');
	frame.style.cssText = `position:absolute;left:0;top:0;border:0;width:${from}px;height:${HEIGHT}px`;
	document.body.append(frame);
	frame.src = route;
	const find = (css: string) => frame.contentDocument?.querySelector<HTMLElement>(css) ?? null;
	try {
		await until(() => find('h1'), 'a heading');
		// While the page is still coming, more may follow the heading, and Chromium has read it too narrow.
		await until(() => frame.contentDocument?.readyState !== 'loading', 'the whole page');
		await until(() => !find('.sk'), 'the content');
		if (press) {
			const opener = await until(() => find(press.open), press.open);
			opener.click();
			await until(() => find(press.layer), press.layer);
			await pause(500);
		}
		const doc = frame.contentDocument;
		if (!doc) throw Error('The frame has no document');
		const range = doc.createRange();
		const problem = (): string | undefined => {
			const root = doc.documentElement;
			const wide = overflow(doc);
			if (wide)
				return `overflows by ${wide.scrollWidth - wide.clientWidth}px${wide.wide ? ' at ' + describe(wide.wide) : ''}`;
			if (least && frame.offsetWidth >= least.from) {
				const box = find(least.css)?.getBoundingClientRect();
				if (!box?.width) return 'lost ' + least.css;
				if (box.width < least.width - 1)
					return `${least.css} is under ${least.width}px wide (${Math.round(box.width)}px)`;
			}
			// Every fourth width: both last over many, and the map is slow to look at.
			const fourth = frame.offsetWidth % 4 === 0;
			const hole = fourth && emptyColumn(doc);
			if (hole)
				return `nothing stands in column ${hole.column} of ${describe(hole.grid)} (${hole.empty}px empty of ${hole.columns.join(' + ')})`;
			// Of the rows their names: beside a chip or a word of state these have the least room.
			const heading =
				fourth &&
				[...doc.querySelectorAll('main h1, main h2, main .row .title')].find((e) => splits(e, range));
			if (heading)
				return 'a word of "' + (heading.textContent ?? '').trim().slice(0, 30) + '" split over lines';
			for (const css of press?.controls ?? []) {
				const box = find(css)?.getBoundingClientRect();
				if (!box) return 'lost ' + css;
				if (box.left < -1 || box.right > root.clientWidth + 1 || box.top < -1 || box.bottom > HEIGHT + 1)
					return css + ' is outside';
			}
			return undefined;
		};
		const bad: Bad[] = [];
		for (let width = from; width <= to; width++) {
			frame.style.width = width + 'px';
			if (problem()) {
				let last: string | undefined;
				for (let i = 0; i < 12 && (last = problem()); i++) await pause(50);
				if (last) bad.push([width, last]);
			}
			if (width % 40 === 0) await pause(0);
		}
		return { bad, widths: to - from + 1 };
	} catch (error) {
		return { error: String((error as Error | undefined)?.message ?? error) };
	} finally {
		frame.remove();
	}
}
