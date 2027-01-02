// Android's own dumps read as protobuf, beside the texts the device reads today: the app in front, the rotation,
// the dark mode, the text's size and the density. Prepared, and not gone by yet: `compareDumps` says in every
// job's log what both give, so that the texts go only once the two agree on every level. Android 17 is not
// verified: no branch of its sources could be read, and that log will say what it gives.
import { fromBinary } from '@bufbuild/protobuf';
import { Abandoned } from '../../core/lease.ts';
import { firstLine } from '../../core/errors.ts';
import { ConfigurationDumpSchema, WindowManagerDumpSchema } from './gen/dumps_pb.ts';
import { resumedPackage } from './ui.ts';

/** From this level a display says its rotation itself, and the window manager's own field is gone. */
const ROTATION_PER_DISPLAY_FROM_API = 31;

/** The app that has the focus, by its package, and the default display's rotation; undefined where the dump has none. */
export function windowState(dump: Uint8Array, api: number): { front: string | undefined; rotation: number | undefined } {
	const { focusedApp, rotation, rootWindowContainer } = fromBinary(WindowManagerDumpSchema, dump);
	const displays = rootWindowContainer?.windowContainer?.children.flatMap((child) => child.displayContent ?? []) ?? [];
	return {
		front: focusedApp.split('/')[0] || undefined,
		rotation: api < ROTATION_PER_DISPLAY_FROM_API ? rotation : displays.find((display) => display.id === 0)?.displayRotation?.rotation
	};
}

/** Configuration.uiMode's two bits for the night: 0x10 for no, 0x20 for yes. */
const NIGHT = { mask: 0x30, no: 0x10, yes: 0x20 };

/** What apps are laid out with now; undefined where the dump has none of it. */
export function configuration(dump: Uint8Array): { night: boolean | undefined; fontScale: number; densityDpi: number } | undefined {
	const { resources } = fromBinary(ConfigurationDumpSchema, dump);
	if (!resources) return undefined;
	const night = resources.uiMode & NIGHT.mask;
	return { night: night === NIGHT.yes ? true : night === NIGHT.no ? false : undefined, fontScale: resources.fontScale, densityDpi: resources.densityDpi };
}

/** An answer, or why there is none: a dump that cannot be had is what the comparison is to find out. */
const answer = async (ask: () => Promise<unknown>): Promise<string> => {
	try {
		return String(await ask());
	} catch (error) {
		if (error instanceof Abandoned) throw error;
		return `unread (${firstLine(error, 120)})`;
	}
};

/** Milliseconds for each command: a device that hangs is not to be held much longer by what nothing goes by. */
const LIMIT = 10_000;

/** What the comparison asks of the emulator (adb.ts). */
interface Asked {
	api(): Promise<number>;
	sh(command: string[], timeout: number): Promise<string>;
	bytes(command: string[], timeout: number): Promise<Uint8Array>;
	rotation(): Promise<number>;
	getSetting(namespace: 'system', key: string): Promise<string>;
}

/**
 * Says in the log what the texts and the protobuf dumps give, side by side, and where they differ. Nothing goes by
 * it, and nothing fails on it. The focused app and the resumed one need not be the same for a moment.
 */
export async function compareDumps(e: Asked, when: string, log: (line: string) => void = console.log): Promise<void> {
	const api = await answer(() => e.api());
	const windows = (async () => windowState(await e.bytes(['dumpsys', 'window', '--proto'], LIMIT), Number(api)))();
	const config = (async () => configuration(await e.bytes(['am', 'get-config', '--proto'], LIMIT)))();
	// Each is asked for twice below, and told of there.
	windows.catch(() => {});
	config.catch(() => {});
	const night = async () => /Night mode: (yes|no)\b/.exec(await e.sh(['cmd', 'uimode', 'night'], LIMIT))?.[1];
	const pairs: [what: string, text: () => Promise<unknown>, proto: () => Promise<unknown>][] = [
		['front', async () => resumedPackage(await e.sh(['dumpsys', 'activity', 'activities'], LIMIT)) ?? undefined, async () => (await windows).front],
		['rotation', () => e.rotation(), async () => (await windows).rotation],
		['night', night, async () => ({ true: 'yes', false: 'no' })[String((await config)?.night)]],
		['text', async () => Number(await e.getSetting('system', 'font_scale')), async () => Number((await config)?.fontScale.toFixed(2))],
		['density', async () => /(\d+)\s*$/.exec((await e.sh(['wm', 'density'], LIMIT)).trim())?.[1], async () => (await config)?.densityDpi]
	];
	const said: string[] = [];
	for (const [what, text, proto] of pairs) {
		const [a, b] = [await answer(text), await answer(proto)];
		said.push(a === b ? `${what} ${a}` : `${what} DIFFERS: text ${a}, protobuf ${b}`);
	}
	log(`Dumps compared, ${when}, API ${api}: ${said.join('; ')}`);
}
