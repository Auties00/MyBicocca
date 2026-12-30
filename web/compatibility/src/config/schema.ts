// The shapes everything else is written against: what a student does (steps, layers, flows), the
// app's pages, and the jobs of the matrix. Parsed with zod where they are read from outside (the
// matrix from GITHUB_OUTPUT, a target from the command line), and used as plain types elsewhere.
import { z } from 'zod';
import { type Needs, provider } from './runners.ts';

/**
 * One thing a student does or expects. Steps find controls as a person does, by what they say, so
 * they survive a restyle.
 *   press  a control, native where the device can   fill   a field, with text
 *   see    something that must appear               gone   something that must disappear
 *   at     the address the app must reach          key    one key on the keyboard
 *   tab    carry on in the tab the page opened, or back in the page's own
 */
export const Step = z.discriminatedUnion('do', [
	/**
	 * `instead`: the control pressed where this one is not in reach, its middle under something (a menu open over
	 * it): the first of the two a finger reaches is pressed, and named in the report; where neither is, the step
	 * fails, naming both (suite/steps.ts `eitherInReach`).
	 */
	z.object({
		do: z.literal('press'),
		css: z.string(),
		text: z.string().optional(),
		instead: z.object({ css: z.string(), text: z.string().optional() }).optional(),
		timeout: z.number().optional()
	}),
	z.object({ do: z.literal('fill'), css: z.string(), value: z.string(), timeout: z.number().optional() }),
	z.object({ do: z.literal('see'), css: z.string(), text: z.string().optional(), timeout: z.number().optional() }),
	/**
	 * Nothing matches in the page's own document; with `frame` (the CSS of a same-origin iframe), in
	 * that frame's instead. A match in a frame never keeps a page's control from being gone.
	 */
	z.object({ do: z.literal('gone'), css: z.string(), frame: z.string().optional(), timeout: z.number().optional() }),
	/**
	 * The page's path matches `path`; with `lacks`, its query and fragment also hold nothing that
	 * pattern matches (a hand-off's parameter the app must have dropped from the address). With `passing`,
	 * right after a press, it is also met when the page stood there since that press: only for a page that
	 * goes on by itself, which a slow device may find gone already.
	 */
	z.object({ do: z.literal('at'), path: z.string(), lacks: z.string().optional(), passing: z.literal(true).optional(), timeout: z.number().optional() }),
	z.object({ do: z.literal('key'), key: z.string() }),
	/** The browser's own navigation, as a student uses it in the middle of a task. */
	z.object({ do: z.literal('back') }),
	z.object({ do: z.literal('forward') }),
	z.object({ do: z.literal('reload') }),
	/**
	 * Where the steps after it happen: `opened`, the tab the page opened last (a sign-in in a tab of
	 * its own); `page`, the page's own tab again.
	 *
	 * `here` (with `opened`): the address (a pattern of its path) the page goes to itself where no
	 * second window can open, as an in-app browser's page does: then the steps go on in the page, and
	 * the next `tab page` waits for the page to come back to the address it was pressed on. One of the
	 * two must happen; `timeout` bounds that wait for the page to come back.
	 */
	z.object({
		do: z.literal('tab'),
		to: z.enum(['opened', 'page']),
		here: z.string().optional(),
		timeout: z.number().optional()
	})
]);
export type Step = z.infer<typeof Step>;

/** A layer that opens over a page (dialog, sheet, menu, popover, viewer), and how it opens. */
export const Layer = z.object({
	name: z.string(),
	/** The components that render it, for the test that finds layers nobody opens. */
	uses: z.array(z.string()),
	route: z.string(),
	open: z.array(Step),
	/**
	 * What it shows, where it opens from another layer (the sign-out's question over the account
	 * sheet): the one below is open already, and says nothing of whether this one is.
	 */
	shows: Step.optional(),
	/** Typed into the layer once it is open. */
	fill: Step.optional(),
	/** What the browser must offer for the layer to open at all. */
	needs: z.enum(['video', 'camera']).optional(),
	/**
	 * Opens with or without a camera, and on the scanner where there is one (the dispenser's dialog):
	 * the camera must be the one config/camera.ts gives before it opens, never the machine's own.
	 */
	scans: z.boolean().optional(),
	/** Only where the app shows its desktop layout. */
	wide: z.boolean().optional(),
	/** Only on the phone layout. */
	phone: z.boolean().optional(),
	/**
	 * A panel drawn beside what opened it (an event's details beside its card): where it opens as
	 * such, the whole panel must be in the window and next to its anchor, not merely open.
	 */
	beside: z.object({ panel: z.string(), anchor: z.string() }).optional()
});
export type Layer = z.infer<typeof Layer>;

/** A task done from one end to the other. */
export const Flow = z.object({
	name: z.string(),
	route: z.string(),
	steps: z.array(Step),
	/** Run on the production build rather than the demo. */
	prod: z.boolean().optional(),
	/**
	 * The route sends the student on at once (a shared calendar's link hands the calendar to the
	 * calendar page): opening it is not failed for the redirect, and the steps check where it led.
	 */
	redirect: z.boolean().optional(),
	/**
	 * `window.open` gives nothing in the page (`Site.noWindows`), as in an in-app browser: the app's
	 * same-tab paths are taken on every device.
	 */
	noWindows: z.boolean().optional(),
	/** The relay's remote browser for Moodle's sign-in cannot start (`Site.remoteBrowserDown`). */
	remoteBrowserDown: z.boolean().optional(),
	/**
	 * What the demo answers some requests with instead, by the matchers of the app's demo scenarios
	 * (lib/demo/scenarios.ts, `Site.faults`): `offline`, they never arrive; `lost`, they are done, and
	 * their answer is lost.
	 */
	faults: z.record(z.string(), z.enum(['offline', 'lost'])).optional(),
	/**
	 * What the browser must offer, or lack, for the steps to be the ones the page takes: `camera`, a
	 * scanner opens first; `no-camera`, the code's field opens at once. A flow that needs either has
	 * its twin with the other, so one of them runs on every device.
	 */
	needs: z.enum(['camera', 'no-camera']).optional(),
	/** Only where the app shows its desktop layout, for the same reason as `phone`. */
	wide: z.boolean().optional(),
	/** Only on the phone layout: the steps go through controls other widths do not have. */
	phone: z.boolean().optional(),
	draft: z.boolean().optional()
});
export type Flow = z.infer<typeof Flow>;

/** A page a signed-in student can open: its route in the demo build, with the demo's own ids. */
export const Page = z.string().regex(/^[a-z]/);
export type Page = z.infer<typeof Page>;

export const Quarantine = z.object({
	reason: z.string().min(10),
	issue: z.url(),
	expires: z.iso.date()
});
export type Quarantine = z.infer<typeof Quarantine>;

/**
 * One screen configuration of a phone or tablet, run in a process of its own (src/cli/run.ts). The
 * device itself (simulator type, AVD profile) is the target's: one simulator or emulator per job.
 * The matrix spreads the settings over jobs so that each value gets the full suite somewhere.
 */
export const Screen = z.object({
	/** Android: `wm size` and `wm density`. */
	size: z.string().regex(/^\d+x\d+$/).optional(),
	density: z.number().int().optional(),
	/** Android navigation: gestures or three buttons. */
	navigation: z.enum(['gestural', 'threebutton']).optional(),
	/** Android display cutout overlay. */
	cutout: z.enum(['none', 'tall', 'corner', 'hole']).optional(),
	/**
	 * Text size as a factor of the default, the configuration's starting value: Android font scale;
	 * on iOS the nearest content size category. A scenario changes it through Device.apply, and the
	 * device's reset puts this value back.
	 */
	text: z.number().positive(),
	/**
	 * Android display size below the default: the smallest width, in dp, the larger display size leaves
	 * (under 320). It takes the place of `density`, which the device derives from it and `size`.
	 */
	displaySize: z.number().int().positive().lt(320).optional(),
	dark: z.boolean(),
	/** Whether this configuration starts turned to landscape. */
	turned: z.boolean(),
	/** Where the browser's address or tab bar sits, where it can be moved. */
	bars: z.enum(['top', 'bottom', 'compact']).optional(),
	/** Foldables: the posture the run starts in. */
	posture: z.enum(['closed', 'half', 'open']).optional()
});
export type Screen = z.infer<typeof Screen>;

const common = {
	/** The label of the machine the job runs on, which the provider gives for what the target needs (runners.ts). */
	runner: z.string().refine((label) => provider.labels.includes(label), 'no machine the provider has'),
	/** The job's name after its group's (groups.ts), and the name of its report folder. */
	id: z.string().regex(/^[a-z0-9.-]+$/),
	/** Runs in full and is reported, but never fails the gate (Beta channels). */
	reportOnly: z.boolean().default(false),
	quarantine: Quarantine.optional(),
	/**
	 * One of the jobs a target is run in (parts.ts): the scenarios dealt out in turn, the `index`-th of
	 * every `of` (suite/context.ts). Starting the browser runs in each.
	 */
	part: z.object({ index: z.number().int().min(1), of: z.number().int().min(2) }).optional(),
	/**
	 * The day the small set this target runs in was chosen on (config/selection.ts); absent in every other run. A
	 * job knows its run's kind by it alone: only here a known red fails no job (config/known.ts).
	 */
	small: z.iso.date().optional(),
	/**
	 * Only the scenarios whose names this regular expression matches (the small set's phones and tablets,
	 * config/selection.ts); the others are reported as not chosen (suite/context.ts). Starting the browser runs.
	 */
	only: z
		.string()
		.refine((source) => {
			try {
				new RegExp(source);
				return true;
			} catch {
				return false;
			}
		}, 'not a regular expression')
		.optional()
};
export const DesktopBrowser = z.enum(['chrome', 'msedge', 'firefox', 'safari']);
export const OtherBrowser = z.enum(['brave', 'vivaldi', 'opera']);
/** Browsers, and apps that show the web in a view of their own (Custom Tabs, a WebView). */
export const AndroidBrowser = z.enum([
	'chrome',
	'firefox',
	'opera',
	'customtabs',
	'webview'
]);
export const IosBrowser = z.enum(['safari', 'firefox', 'sfsafariviewcontroller', 'wkwebview']);
/** Every browser and in-app view a device can be. */
export const Browser = z.union([DesktopBrowser, OtherBrowser, AndroidBrowser, IosBrowser]);
export const Platform = z.enum(['desktop', 'ios', 'android']);

/** Who and what a run is about, as its device says (devices/device.ts): for the report and the comment. */
export const DeviceInfo = z.object({
	platform: Platform,
	browser: Browser,
	/** The browser's own version, as it reports it. */
	browserVersion: z.string(),
	/** For browsers built on another's engine: that engine and its version (`Chromium 138`). */
	basedOn: z.string().optional(),
	/** The system and its version: `iOS 18.5`, `Android 15 (API 35)`, `Windows Server 2025`, `macOS 15`. */
	system: z.string(),
	/** The device: `iPhone 16 Pro`, `Pixel 5`, or the runner for desktops. */
	device: z.string(),
	/** The screen as configured, in words: size, density, navigation, text size, theme. */
	screen: z.string(),
	touch: z.boolean()
});
/** Why an older release is in the matrix, by the rule in config/support.ts. */
export const OldReason = z.enum(['lowest', 'frozen', 'traffic']);

export const Target = z.discriminatedUnion('kind', [
	/** A desktop browser on a hosted runner's own system. */
	z.object({
		...common,
		kind: z.literal('desktop'),
		browser: DesktopBrowser,
		channel: z.enum(['stable', 'beta']).default('stable'),
		/** The system's display scaling (Windows 125%, 150%). */
		scale: z.number().default(1)
	}),
	/** An older release of a desktop browser, by major version, picked by rule. */
	z.object({
		...common,
		kind: z.literal('old'),
		browser: DesktopBrowser,
		old: z.number().int(),
		why: OldReason
	}),
	/** Another Chromium browser on Linux. */
	z.object({ ...common, kind: z.literal('other'), browser: OtherBrowser }),
	/** Every page at every width, in shards. */
	z.object({
		...common,
		kind: z.literal('sweep'),
		browser: DesktopBrowser,
		shard: z.number().int().nonnegative(),
		count: z.number().int().positive()
	}),
	/**
	 * One iOS simulator with one screen configuration: a job running several in a row outlived the
	 * hosted Mac (lost after about 3 hours).
	 */
	z.object({
		...common,
		kind: z.literal('ios'),
		browser: IosBrowser.default('safari'),
		version: z.string(),
		family: z.enum(['phone', 'tablet']),
		/** The simulator's device type: `iPhone 16 Pro`. */
		device: z.string(),
		screen: Screen
	}),
	/** One Android emulator: its screen configurations run in turn. */
	z.object({
		...common,
		kind: z.literal('android'),
		browser: AndroidBrowser,
		api: z.string(),
		family: z.enum(['phone', 'tablet', 'foldable']),
		/** The system image: the Play Store one, or Google APIs. */
		image: z.enum(['playstore', 'google_apis']),
		/** The AVD's base profile: `pixel_5`, `pixel_tablet`, `pixel_fold`. */
		device: z.string(),
		/**
		 * Chrome: the image's own, or the current stable pinned APK (on a level the current Chrome no
		 * longer supports, the last one that does: Chrome 138 on Android 9).
		 */
		chrome: z.enum(['image', 'pinned']).optional(),
		/**
		 * A browser APK pinned by version: WebView, and Firefox per Android level. The major release
		 * (`158`, `115`); provisioning pins its exact build and hash.
		 */
		browserVersion: z.string().regex(/^\d+$/).optional(),
		/** For Custom Tabs: the browser that provides them. */
		host: z.enum(['chrome', 'firefox']).optional(),
		/** Its screen configurations, in turn, on the one emulator. */
		screens: z.array(Screen).min(1).max(3)
	})
]);
/** Android browsers whose address bar or toolbar can be moved between the top and the bottom. */
export const MOVABLE_BARS: readonly z.infer<typeof AndroidBrowser>[] = ['chrome', 'firefox'];
/** Android browsers installed from an APK pinned by `browserVersion`. */
export const PINNED_BY_VERSION: readonly z.infer<typeof AndroidBrowser>[] = ['webview', 'firefox'];
/** Windows display scaling the matrix runs at. */
export const SCALES: readonly number[] = [1, 1.25, 1.5];

/** iPadOS 26.0 to 26.3 dropped Safari's Separate/Compact setting; 26.4 brought it back. */
export function ipadWithoutLayouts(version: string): boolean {
	const [major, minor = 0] = version.split('.').map(Number);
	return major === 26 && minor < 4;
}

/** Fields that only make sense for some browsers, devices or screens, kept to those. */
export const CheckedTarget = Target.superRefine((t, ctx) => {
	const issue = (message: string) =>
		ctx.addIssue({ code: 'custom', message: `${t.id}: ${message}` });
	if (t.kind === 'desktop' && !SCALES.includes(t.scale))
		issue(`display scaling is ${SCALES.join(', ')}, not ${t.scale}`);
	if (t.kind === 'ios') {
		const s = t.screen;
		for (const key of [
			'size',
			'density',
			'navigation',
			'cutout',
			'displaySize',
			'posture'
		] as const)
			if (s[key] !== undefined) issue(`\`${key}\` is an Android setting`);
		if (!s.bars) return;
		if (t.browser === 'sfsafariviewcontroller' || t.browser === 'wkwebview')
			issue('an in-app view has no bar to move');
		else if (t.browser === 'firefox' && s.bars === 'compact')
			issue("Firefox's toolbar is at the top or the bottom");
		else if (t.family === 'tablet' && s.bars === 'bottom')
			issue("the iPad's tab bar is never at the bottom");
		else if (t.family === 'phone' && s.bars === 'compact' && parseInt(t.version) < 26)
			issue("the iPhone's compact tab bar comes with iOS 26");
		else if (t.family === 'tablet' && ipadWithoutLayouts(t.version))
			issue('iPadOS 26.0 to 26.3 offer no tab bar layout to choose');
		return;
	}
	if (t.kind !== 'android') return;
	if (Number(t.api) < 30 && t.screens.some((s) => s.cutout === 'hole'))
		issue('the hole-punch cutout overlay comes with Android 11 (API 30)');
	if (t.host && t.browser !== 'customtabs') issue('only Custom Tabs have a host browser');
	if (t.browser === 'customtabs' && !t.host) issue('Custom Tabs need a host browser');
	if (t.chrome && t.browser !== 'chrome') issue('only Chrome comes from the image or pinned');
	if (t.browser === 'chrome' && !t.chrome) issue('Chrome comes from the image or pinned');
	if (t.chrome && t.browserVersion) issue('Chrome is pinned by `chrome`, not a version');
	if (PINNED_BY_VERSION.includes(t.browser) && !t.browserVersion)
		issue(`${t.browser} needs the version it is pinned at`);
	if (t.browserVersion && !PINNED_BY_VERSION.includes(t.browser))
		issue(`${t.browser} is not pinned by version`);
	for (const s of t.screens) {
		if (s.density !== undefined && s.displaySize !== undefined)
			issue('a screen sets a density or a display size, not both');
		if (t.family === 'foldable' ? !s.posture : s.posture) issue('a posture is for foldables alone');
		if (!s.bars) continue;
		if (!MOVABLE_BARS.includes(t.browser) || t.chrome === 'image')
			issue(`${t.browser}${t.chrome === 'image' ? " (the image's)" : ''} cannot move its bar`);
		else if (t.family !== 'phone' && s.posture !== 'closed')
			issue('the bar moves only on a phone-sized screen');
		else if (topBarOnly(t) && s.bars !== 'top') issue("Chrome 138 on Android 9 keeps its address bar at the top");
	}
});
export type Target = z.infer<typeof Target>;

type Unlabelled<T> = T extends unknown ? Omit<T, 'runner'> & { needs: Needs } : never;
/** A target as the lists write it (matrix.ts, ios.ts, android.ts): what it needs of a machine, not a label. */
export type Listed = Unlabelled<z.input<typeof Target>>;

/**
 * Whether the target is Chrome 138 on Android 9, the last Chrome there, whose address bar stays at
 * the top: its settings hold no "Address bar" entry and its bar's long-press offers no move, with
 * `--enable-features=AndroidBottomToolbar` read (chrome://version) and with chrome://flags' Bottom
 * Toolbar set to "Enabled default to bottom" and Chrome relaunched (the API 28 Play Store emulator).
 */
export const topBarOnly = (t: Pick<Extract<Target, { kind: 'android' }>, 'browser' | 'chrome' | 'api'>) =>
	t.browser === 'chrome' && t.chrome === 'pinned' && Number.parseInt(t.api, 10) <= 28;

/**
 * Where the target's browser lets its address or tab bar sit on a screen, by the rules CheckedTarget
 * holds the matrix to (config/positions.test.ts checks that they agree): none where the bar
 * does not move there. On Android only phone-sized screens (a phone, a foldable closed) move it.
 */
export function barPositions(t: Target, screen: Screen): readonly NonNullable<Screen['bars']>[] {
	if (t.kind === 'android') {
		if (!MOVABLE_BARS.includes(t.browser) || t.chrome === 'image') return [];
		if (!(t.family === 'phone' || screen.posture === 'closed')) return [];
		return topBarOnly(t) ? ['top'] : ['top', 'bottom'];
	}
	if (t.kind !== 'ios') return [];
	if (t.browser === 'sfsafariviewcontroller' || t.browser === 'wkwebview') return [];
	if (t.browser === 'firefox') return t.family === 'tablet' ? ['top'] : ['top', 'bottom'];
	if (t.family === 'tablet') return ipadWithoutLayouts(t.version) ? [] : ['top', 'compact'];
	return parseInt(t.version) >= 26 ? ['top', 'bottom', 'compact'] : ['top', 'bottom'];
}
export type TargetOf<K extends Target['kind']> = Extract<Target, { kind: K }>;

/**
 * `config/durations.json`: how long each target's job last took, which orders the matrix (longest
 * first) and splits the slots between systems. Written by the publish module from the run's jobs;
 * a target it does not list gets an estimate by kind.
 */
export const Durations = z.object({
	/** When the durations were measured: the run they come from. */
	measured: z.iso.datetime(),
	run: z.url().optional(),
	/** Minutes per target id. */
	minutes: z.record(z.string(), z.number().positive())
});
export type Durations = z.infer<typeof Durations>;
