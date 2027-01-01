// The app's "unsupported" notice found in the screen's accessibility tree, where nothing else reaches the
// page (the API 28 image's Chrome 69, suite/areas/unsupported.ts). Chrome 69 gives its page to the tree for certain only if
// UiAutomation was connected when it started (CI run 51907077991: every opening of a start that came first held
// nothing of the page, those of the later starts had it within 3 s); the device now starts it so
// (devices/android/device.ts). Where the page's part of the tree is still empty when the wait runs out, the
// failure says what the screen showed there, the picture kept: one plain colour (a blank page, the app's), or a
// page drawn that the tree left out (the browser's). Where no page can be found on the screen to look at (the
// browser not in front, a message of the system's over it), or the tree could not be read at all, it says that.
// Where the tree held other words of the page at any reading, it names them. Never a second try.
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import type { Device } from '../devices/device.ts';
import { fatal, until } from './steps.ts';
import { TimedOut } from '../core/errors.ts';
import { messageOf } from '../errors.ts';

type ScreenText = { text: string; inPage: boolean };

/** What the tree held of the page, for a failure: nothing, or its first words. */
export function treeHeld(texts: ScreenText[]): string {
	const page = texts.filter((x) => x.inPage).map((x) => x.text.replace(/\s+/g, ' ').trim());
	if (!page.length) return 'nothing of the page';
	const shown = page.slice(0, 5).map((t) => `"${t.slice(0, 50)}"`);
	return `other words of the page: ${shown.join(', ')}${page.length > 5 ? ` and ${page.length - 5} more` : ''}`;
}

/**
 * Whether the screen's rows from `top` to `bottom` (screen pixels; the page's part, between the bars) show one
 * plain colour: nearly every sampled pixel (a scrollbar's sliver or a caret aside) of the most common colour,
 * read to 5 bits a channel.
 */
export function plain(png: Buffer, top: number, bottom: number): boolean {
	const image = PNG.sync.read(png);
	const from = Math.max(0, Math.floor(top)),
		to = Math.min(image.height, Math.ceil(bottom));
	const counts = new Map<number, number>();
	let samples = 0;
	for (let y = from; y < to; y += 3)
		for (let x = 0; x < image.width; x += 3, samples++) {
			const i = (y * image.width + x) * 4;
			const key = ((image.data[i]! >> 3) << 10) | ((image.data[i + 1]! >> 3) << 5) | (image.data[i + 2]! >> 3);
			counts.set(key, (counts.get(key) ?? 0) + 1);
		}
	return !samples || Math.max(...counts.values()) >= samples * 0.995;
}

/** Opens `url` and waits until the tree holds `notice`'s words in the page; otherwise fails, saying what there was. */
export async function noticeShown(d: Device, url: string, notice: (text: string) => boolean, what: string, results: string, wait = 30_000): Promise<void> {
	// The last reading of the tree, and the last that held words of the page: a page that answered at any
	// reading is judged by those words.
	let last: ScreenText[] | undefined;
	let worded: ScreenText[] | undefined;
	await d.open(url);
	const found = await until(
		async () => {
			last = await d.screenTexts!();
			if (last.some((x) => x.inPage)) worded = last;
			return last.some((x) => x.inPage && notice(x.text));
		},
		(yes) => yes,
		what,
		wait,
		1000
	).then(
		() => true,
		(error: unknown) => {
			// Not one reading of the tree: its own failure, not an empty tree.
			if (!(error instanceof TimedOut) || last === undefined) throw error;
			return false;
		}
	);
	if (found) return;
	const seconds = Math.round(wait / 1000);
	if (worded) throw Error(`Not on the screen within ${seconds} s: ${what}; the screen's tree held ${treeHeld(worded)}`);
	// The tree empty: what does the screen show of the page, between the bars? Measured first (it may close a
	// dialog of the browser's own); the picture kept with the results either way.
	const file = `notice-tree-empty-${Date.now()}.png`;
	const empty = `Not on the screen within ${seconds} s: ${what}; the screen's tree held nothing of the page`;
	const bars = d.bars
		? await d.bars.measure().catch(async (error: unknown) => {
				if (fatal(error)) throw error;
				await writeFile(join(results, file), await d.screenshot('screen'));
				throw Error(`${empty}, and no page could be measured on the screen (${messageOf(error)}; ${file})`);
			})
		: undefined;
	const picture = await d.screenshot('screen');
	await writeFile(join(results, file), picture);
	if (!bars) throw Error(`${empty}, and this device cannot say where the page is on the screen (${file})`);
	if (plain(picture, bars.top, PNG.sync.read(picture).height - bars.bottom)) throw Error(`${empty}, and the screen was blank there, one plain colour (${file})`);
	throw Error(`${empty}, while the screen showed one drawn there (${file})`);
}

/**
 * The screen's tree once it holds still: two readings 500 ms apart with the same texts of the page in the same
 * boxes, 5 s at most (then the last that held the page). Judged before it settles, the notice on the demo build
 * was taken for scrolled past its top, and scrolled on, though the screen showed it from its top (the third
 * start in CI run 51907077991: "it: its top never inside the page's view"). Only readings that hold something
 * of the page count, as the caller has just seen the notice there; one that fails is passed over, unless the
 * browser died.
 */
export async function stillTexts(d: Device): Promise<Awaited<ReturnType<NonNullable<Device['screenTexts']>>>> {
	type Texts = Awaited<ReturnType<NonNullable<Device['screenTexts']>>>;
	const key = (texts: Texts) => JSON.stringify(texts.filter((x) => x.inPage).map((x) => [x.text, x.box.top, x.box.bottom, x.topShown, x.bottomShown]));
	const read = () =>
		d.screenTexts!().then(
			(texts) => (texts.some((x) => x.inPage) ? texts : undefined),
			(error: unknown) => {
				if (fatal(error)) throw error;
				return undefined;
			}
		);
	let before = await read();
	let held = before;
	for (const end = Date.now() + 5000; Date.now() < end; ) {
		await delay(500);
		const now = await read();
		if (now) held = now;
		if (now && before && key(now) === key(before)) return now;
		before = now;
	}
	return held ?? (await d.screenTexts!());
}
