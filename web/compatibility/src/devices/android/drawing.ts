// How each Android and browser draws: the emulator's stand-in for a GPU. The runners have no GPU, so every
// way of drawing is a stand-in, and each fails somewhere: a page comes out blank in parts, or the emulator
// ends. A target no row names draws the usual way (`USUAL`); a row says where that failed, what holds
// instead, and the runs that showed both. A new exception is a row here, with its counts, never a condition
// where the emulator is started. Only web-compatibility-prototypes.yml stands outside the table: it starts
// its own emulator, always the usual way.
import type { AndroidTarget } from './browsers.ts';

type Drawn = Pick<AndroidTarget, 'api' | 'family' | 'browser' | 'chrome'>;

/** The emulator's `-gpu`: SwiftShader behind the emulator's own GL, or behind ANGLE (`swangle`). */
type Gpu = 'swiftshader_indirect' | 'swangle_indirect';

export const USUAL: Gpu = 'swiftshader_indirect';

interface Row {
	browser: Drawn['browser'];
	/** The image's own Chrome or the pinned one; both where it is not given. */
	chrome?: Drawn['chrome'];
	apis: readonly Drawn['api'][];
	/** Every family where it is not given. */
	families?: readonly Drawn['family'][];
	gpu: Gpu;
	/** What the usual way did there. */
	why: string;
	/** The counts, usual way against this one, and their runs. */
	proof: string;
}

export const ROWS: readonly Row[] = [
	{
		browser: 'chrome',
		chrome: 'pinned',
		apis: ['28'],
		gpu: 'swangle_indirect',
		why: 'the emulator crashed (a segfault in a RenderThread) or stopped answering while "fixture empty" looked at its pages',
		proof: "SwiftShader failed in 4 of 5 long jobs (run 52878852159) and 2 of 3 short ones (53012154608); ANGLE in 0 of 3 (53012222668) and 0 of 36 rounds on three devices (53015960667). The image's own Chrome 69 did not fail on SwiftShader (52878852159)"
	}
];

/** Whether the row names this target. */
export const named = (row: Row, t: Drawn) =>
	row.browser === t.browser && (row.chrome ?? t.chrome) === t.chrome && row.apis.includes(t.api) && (row.families?.includes(t.family) ?? true);

/** How this target's emulator draws. */
export const drawing = (target: Drawn): Gpu => ROWS.find((row) => named(row, target))?.gpu ?? USUAL;
