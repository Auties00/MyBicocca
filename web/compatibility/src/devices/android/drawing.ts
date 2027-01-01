// How each Android and browser draws: the emulator's stand-in for a GPU. The runners have no GPU, so every
// way of drawing is a stand-in, and each fails somewhere: a page comes out blank in parts, or the emulator
// ends. A target no row names draws the usual way (`USUAL`); a row says where that failed, what holds
// instead, and the runs that showed both. A new exception is a row here, with its counts, never a condition
// where the emulator is started. Only web-compatibility-prototypes.yml stands outside the table: it starts
// its own emulator, always the usual way.
import type { AndroidTarget } from './browsers.ts';

type Drawn = Pick<AndroidTarget, 'api' | 'family' | 'browser' | 'chrome' | 'screens'>;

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
	/** Only the target with this screen; each where it is not given. */
	size?: string;
	/** The usual one where it is not given. */
	gpu?: Gpu;
	/** Firefox draws through the emulator's GPU: everywhere else in software, since that GPU stops painting for it sooner or later. */
	firefoxOnGpu?: true;
	/** Chrome paints its pages in software (`--disable-gpu-rasterization`), and puts them on the screen as usual. */
	softwarePaint?: true;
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
		// Through ANGLE alone Chrome drew parts of the language page twice, and erased markers stayed.
		softwarePaint: true,
		why: 'the emulator crashed (a segfault in a RenderThread) or stopped answering while "fixture empty" looked at its pages',
		proof: "SwiftShader failed in 4 of 5 long jobs (run 52878852159) and 2 of 3 short ones (53012154608); ANGLE in 0 of 3 (53012222668) and 0 of 36 rounds on three devices (53015960667). The image's own Chrome 69 did not fail on SwiftShader (52878852159). With ANGLE alone 'flow language' failed in 4 of 5 jobs (53024249153, 53041867293, 53053059602, 53050836388); painting in software too, on all five devices, it failed in 0 of 30 rounds and 'fixture empty' in 0 of 20 (53071273217)"
	},
	{
		browser: 'firefox',
		apis: ['32'],
		families: ['tablet'],
		// The larger tablet, android-32-tablet-firefox-2, has the same faults and no time for the cure: its part 1
		// took 247 of a job's 295 minutes in software (run 52878852159), and scenarios take 1.8 times as long so drawn.
		size: '1200x1920',
		gpu: 'swangle_indirect',
		firefoxOnGpu: true,
		why: 'Firefox 122 in software left parts of a page blank or as they were, always the same ones: "no marker", "partly covered"',
		proof: 'of android-32-tablet-firefox-1 alone: part 2 whole had 33 failures of 364 in software (run 52878852159), none so drawn (53037942519), and 24 of 40 pages had blank parts in software, none so drawn. Scenarios take 1.8 times as long. In software ANGLE did not help (11 failures, 14 of 40 pages), nor did the GPU behind SwiftShader: the screen stood still after 90 s. On Android 12 the same drawing ran out of time and failed six sign-ins; on the 12L phone software drew 40 of 40 pages whole'
	},
	{
		browser: 'chrome',
		chrome: 'pinned',
		apis: ['29', '32', '34'],
		families: ['tablet'],
		softwarePaint: true,
		why: 'Chrome drew no letter and no icon on a page and on those opened after it, while boxes and lines and its own toolbar stayed',
		proof: 'three jobs of run 52878852159; on 34-tablet-chrome-1, five pages a round: 3 pages in 287 rounds (53018953060), ANGLE 27 in 269, one of them only in part (53032197451); painting in software 0 in 174 rounds with ANGLE and 0 in 240 without (53041969434), and four whole parts passed on both levels (53051404755). The larger tablets, nearly always on the page of a place on the map: Android 10, 22 pages in 47 rounds and 0 in 75 in software (53074812478); 12L, 22 in 31 (53084664304) and 0 in 53 in software (53088673159). No page was lost in 32 to 48 rounds each on the larger tablets of Android 11, 12, 13, 15, 16 and 17 (53084664304), nor on a phone of Android 10 in 104 (53074812478)'
	}
];

/** Whether the row names this target. */
export const named = (row: Row, t: Drawn) =>
	row.browser === t.browser && (row.chrome ?? t.chrome) === t.chrome && row.apis.includes(t.api) && (row.families?.includes(t.family) ?? true) && (!row.size || t.screens[0].size === row.size);

/** How this target's emulator draws. */
export const drawing = (target: Drawn): Gpu => ROWS.find((row) => named(row, target))?.gpu ?? USUAL;

/** Whether this target's Firefox draws through the emulator's GPU, not in software. */
export const firefoxOnGpu = (target: Drawn): boolean => ROWS.find((row) => named(row, target))?.firefoxOnGpu ?? false;

/** Whether this target's Chrome paints its pages in software. */
export const softwarePaint = (target: Drawn): boolean => ROWS.find((row) => named(row, target))?.softwarePaint ?? false;
