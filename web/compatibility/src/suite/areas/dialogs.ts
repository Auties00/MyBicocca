// The dialog at every usual size and zoom (desktops and windows that can be sized: every phone and
// tablet size both ways, desktop screens, and the window browser zoom leaves), and on phones and
// tablets used upright and turned. Its buttons must stay inside the window, uncovered; at the end a
// press on Send is proven drawn and lands.
import { area, scenario } from '../context.ts';
import { browserHere } from '../define.ts';
import { fits, named, PHONE, resize, SizesGot, type Box } from '../boxes.ts';
import { openPin, PIN, useTheDialog } from '../layers.ts';
import { staysUpright, turn, turnedAndBack } from '../upright.ts';
import { Problems } from '../problems.ts';
import { inspect } from '../check.ts';
import { onceFree } from '../press.ts';
import { settled, until } from '../wait.ts';

/** Phones and tablets both ways, desktop screens, and what browser zoom leaves of a 1280×800 window. */
const USUAL: Box[] = [
	...(
		[
			[320, 568],
			[360, 640],
			[375, 667],
			[375, 812],
			[390, 844],
			[393, 852],
			[412, 915],
			[430, 932],
			[344, 882],
			[768, 912],
			[600, 960],
			[744, 1133],
			[768, 1024],
			[820, 1180],
			[1024, 1366]
		] as const
	).flatMap(([w, h]): Box[] => [
		[w, h],
		[h, w]
	]),
	[1280, 720],
	[1366, 768],
	[1440, 900],
	[1920, 1080],
	[2560, 1440],
	[3440, 1440],
	[3840, 2160],
	...[80, 100, 125, 150, 200].map((zoom): Box => [Math.floor(128000 / zoom), Math.floor(80000 / zoom)])
];

area(() => {
	scenario('dialog at every usual size and zoom', async (t, c) => {
		const d = c.device;
		// The window first, then the page: an iPad's first window of its own is chosen in Settings, and iPadOS 27.2
		// had loaded the page again meanwhile. The dialog was gone, and every size was waited out without it, for
		// 1661 s and over 30 minutes (CI run 53129632384).
		const first = USUAL.find((box) => fits(d, box));
		if (first) await d.window.resize(...first);
		await openPin(d, c.site);
		const problems = new Problems(' | ');
		const skipped: string[] = [];
		const sizes = new SizesGot();
		for (const box of USUAL) {
			if (!fits(d, box)) {
				skipped.push(box.join('x'));
				continue;
			}
			const got = await sizes.next(d, box);
			if (!got) continue;
			for (const target of [PIN.submit, PIN.cancel])
				await problems.of(() => inspect(d, target), (said) => `${named(got)} ${said}`);
		}
		if (skipped.length) t.diagnostic(`Smaller than this browser's windows can be: ${skipped.join(', ')}`);
		if (sizes.note) t.diagnostic(sizes.note);
		await resize(d, fits(d, PHONE) ? PHONE : [d.window.min.width, Math.max(d.window.min.height, 600)]);
		await settled(d);
		await onceFree(() => d.locate({ css: PIN.submit }));
		await onceFree(() => d.press({ css: PIN.submit }));
		await until(() => d.call('exists', [PIN.invalid], { again: true }), (e) => e, 'the empty PIN to be refused');
		problems.judge();
		// An iPad's window is dragged to each size by its corner: 704 s on a rented Mac (26.5, 26 Dec 2026), and
		// GitHub's take 1.4 to 3.8 times as long for the same scenarios.
	}, { needs: { window: browserHere('has one screen size: its configuration is its size') }, timeout: 30 * 60_000 });

	scenario('dialog upright', async (_t, c) => {
		const d = c.device;
		await d.orientation.set('portrait');
		await useTheDialog(d, c.site);
	}, { needs: { orientation: 'Only phones and tablets are held upright or turned' } });

	// A phone stays upright (suite/upright.ts): turned with the dialog open, the message covers it; turned
	// back, no message, and the dialog, opened anew, works as upright.
	scenario('dialog turned', async (_t, c) => {
		const d = c.device;
		if (staysUpright(c.target, c.screen)) {
			await turn(d, 'portrait');
			await openPin(d, c.site);
			await turnedAndBack(d, 'the PIN dialog open');
			return useTheDialog(d, c.site);
		}
		await d.orientation.set('landscape');
		await useTheDialog(d, c.site);
	}, { needs: { orientation: 'Only phones and tablets are held upright or turned' } });
});
