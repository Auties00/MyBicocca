// Turning and folding the emulator, each checked on the screen itself: a turn by the rotation the
// system reports and by the screenshot's shape, a fold by `cmd device_state` (API 31 on) or, on API
// 30, which has none, by the hinge sensor read back and the display's size.
import { untilSeen } from '../../core/wait.ts';
import type { Emulator } from './adb.ts';
import { compareDumps } from './dumps.ts';
import { overrideSize, physicalSize, type Physical } from './screen.ts';
import { hingeAngle } from './ui.ts';

/** What turning and folding need of the device. */
export interface Hinged {
	/** The emulator, each of its commands checking the scenario's lease. */
	readonly e: Emulator;
	/** The display's natural size, before any override. */
	readonly physical: Physical;
	/** A pause that checks the scenario's lease after it. */
	sleep(ms: number): Promise<void>;
}

/** The size of what the screen shows now, from a screenshot's header. */
export async function display(e: Emulator): Promise<{ width: number; height: number }> {
	const png = await e.screenshot();
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

/** Portrait or landscape, from quarter turns away from the display's natural orientation. */
export function orientationOf(rotation: number, natural: Physical): 'portrait' | 'landscape' {
	const naturallyWide = natural.width > natural.height;
	return (rotation % 2 === 1) !== naturallyWide ? 'landscape' : 'portrait';
}

/**
 * The display's shape unturned: the size `wm size` overrides it with, which Android lays out at no
 * rotation, else the panel it shows now, else the one it started on. A Pixel Tablet's panel is wide by
 * nature, 2560x1600; overridden to 1200x1920 it is upright unturned, and a quarter turn, taken for
 * upright from the panel, laid it on its side (android-34-tablet-firefox-1, CI run 51320866412: "The
 * screen did not turn to portrait"). A Pixel Fold shows another panel folded: its outer one, upright
 * by nature (1080x2092), where the inner one it started on is wide (2208x1840). Read from that, the
 * closed fold was taken for upright on its side, and turning it on its side could never be seen done
 * (android-35-foldable-chrome-1, CI run 51780356296: "The screen does not turn back to landscape",
 * read "portrait: rotation 1, Physical size: 1080x2092, posture closed").
 */
export async function naturalShape(h: Hinged): Promise<Physical> {
	const size = await h.e.sh(['wm', 'size']);
	if (overrideSize(size)) return overrideSize(size)!;
	try {
		return physicalSize(size);
	} catch {
		return h.physical;
	}
}

/** From the default display's rotation (`dumpsys display`), turned from its natural orientation. */
export async function orientation(h: Hinged): Promise<'portrait' | 'landscape'> {
	const [rotation, natural] = await Promise.all([h.e.rotation(), naturalShape(h)]);
	return orientationOf(rotation, natural);
}

/**
 * Whether this process has compared its dumps on a turned screen (dumps.ts): once is enough. Done as the screen is about
 * to leave it, never right after a turn: the scenario looks at the page at once there, and would look some seconds late.
 */
let compared = false;

/** Turns the screen; checked on the screenshot, and asked again once if the emulator let it go by. */
export async function turn(h: Hinged, landscape: boolean): Promise<void> {
	if (!compared && (await h.e.rotation().catch(() => 0)) !== 0) {
		compared = true;
		await compareDumps(h.e, 'the screen turned');
	}
	for (let attempt = 1; ; attempt++) {
		// The shape at each attempt: a fold says it is closed a moment before the outer panel shows.
		const unturned = await naturalShape(h);
		const natural = unturned.width > unturned.height;
		const rotation = landscape === natural ? '0' : '1';
		await h.e.setting('system', 'accelerometer_rotation', 0);
		await h.e.setting('system', 'user_rotation', rotation);
		// The window manager's own lock: `user-rotation` from Android 12, `set-user-rotation` on 10 and 11.
		if (attempt > 1)
			for (const command of ['user-rotation', 'set-user-rotation']) await h.e.sh(['wm', command, 'lock', rotation]).catch(() => {});
		const end = Date.now() + (attempt === 1 ? 15_000 : 30_000);
		while (Date.now() < end) {
			// The rotation says the system turned; the screenshot, that the screen shows it.
			const want = landscape ? 'landscape' : 'portrait';
			const shown = await display(h.e);
			if ((await orientation(h)) === want && (shown.width > shown.height ? 'landscape' : 'portrait') === want) return;
			await h.sleep(500);
		}
		if (attempt === 2) throw Error(`The screen did not turn to ${landscape ? 'landscape' : 'portrait'}`);
	}
}

/**
 * The hinge, through the emulator console: folded, half open (90°) or open (180°). A posture that
 * cannot be checked fails.
 */
export async function fold(h: Hinged, to: 'closed' | 'half' | 'open'): Promise<void> {
	const e = h.e;
	if (to === 'closed') await e.emu('fold');
	else {
		await e.emu('unfold');
		await e.emu('sensor', 'set', 'hinge-angle0', to === 'half' ? '90' : '180');
	}
	const api = await e.api();
	let seen: true | string = '';
	await untilSeen(
		async () => {
			seen = api >= 31 ? await deviceState(e, to) : await hingeState(h, to);
			return seen === true || undefined;
		},
		{ limit: 15_000, every: 500, late: () => Error(`The hinge did not reach ${to}: ${seen}`), sleep: (ms) => h.sleep(ms) }
	);
}

async function deviceState(e: Emulator, to: 'closed' | 'half' | 'open'): Promise<true | string> {
	const state = (await e.sh(['cmd', 'device_state', 'state'])).trim();
	const wanted = { closed: /CLOSED|FOLDED/i, half: /HALF/i, open: /\bOPEN(ED)?\b/i }[to];
	return wanted.test(state) && !(to === 'open' && /HALF/i.test(state)) ? true : state;
}

async function hingeState(h: Hinged, to: 'closed' | 'half' | 'open'): Promise<true | string> {
	const { width, height } = await display(h.e);
	const open = width * height >= 0.75 * h.physical.width * h.physical.height;
	if (to === 'closed') return open ? `the display is still ${width}×${height}` : true;
	const angle = hingeAngle(await h.e.emu('sensor', 'get', 'hinge-angle0'));
	const wanted = to === 'half' ? 90 : 180;
	return open && Math.abs(angle - wanted) <= 5 ? true : `hinge at ${angle}°, display ${width}×${height}`;
}
