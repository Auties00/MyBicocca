// The shapes everything else is written against: what a student does (steps, layers, flows), the
// app's pages, and the jobs of the matrix. Parsed with zod where they are read from outside (the
// matrix from GITHUB_OUTPUT, a target from the command line), and used as plain types elsewhere.
import { z } from 'zod';

/**
 * One thing a student does or expects. Steps find controls as a person does, by what they say, so
 * they survive a restyle.
 *   press  a control, native where the device can   fill   a field, with text
 *   see    something that must appear               gone   something that must disappear
 *   at     the address the app must reach          key    one key on the keyboard
 */
export const Step = z.discriminatedUnion('do', [
	z.object({ do: z.literal('press'), css: z.string(), text: z.string().optional(), timeout: z.number().optional() }),
	z.object({ do: z.literal('fill'), css: z.string(), value: z.string(), timeout: z.number().optional() }),
	z.object({ do: z.literal('see'), css: z.string(), text: z.string().optional(), timeout: z.number().optional() }),
	z.object({ do: z.literal('gone'), css: z.string(), timeout: z.number().optional() }),
	z.object({ do: z.literal('at'), path: z.string(), timeout: z.number().optional() }),
	z.object({ do: z.literal('key'), key: z.string() }),
	/** The browser's own navigation, as a student uses it in the middle of a task. */
	z.object({ do: z.literal('back') }),
	z.object({ do: z.literal('forward') }),
	z.object({ do: z.literal('reload') })
]);
export type Step = z.infer<typeof Step>;

/** A layer that opens over a page (dialog, sheet, menu, popover, viewer), and how it opens. */
export const Layer = z.object({
	name: z.string(),
	/** The components that render it, for the test that finds layers nobody opens. */
	uses: z.array(z.string()),
	route: z.string(),
	open: z.array(Step),
	/** Typed into the layer once it is open. */
	fill: Step.optional(),
	/** What the browser must offer for the layer to open at all. */
	needs: z.enum(['video', 'camera']).optional(),
	/** Only where the app shows its desktop layout. */
	wide: z.boolean().optional(),
	/** Only on the phone layout. */
	phone: z.boolean().optional()
});
export type Layer = z.infer<typeof Layer>;

/** A task done from one end to the other. */
export const Flow = z.object({
	name: z.string(),
	route: z.string(),
	steps: z.array(Step),
	/** Run on the production build rather than the demo. */
	prod: z.boolean().optional(),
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
 * Which suite runs a target while the rewrite moves targets over. To move a batch, the workflow is
 * started by hand on the same commit with that batch on `ts` (input `ts`); publish/parity.ts compares
 * that run's verdicts with the normal run's. A batch moves only when they match.
 */
export const Engine = z.enum(['legacy', 'ts']);
export type Engine = z.infer<typeof Engine>;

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
	/** Android display size below the default (smallest width under 320 dp). */
	displaySize: z.number().optional(),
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
	/** The GitHub Actions runner label the job runs on (checked against an allow-list). */
	runner: z.string(),
	/** The job's name after `Web / `, and the name of its report folder. */
	id: z.string().regex(/^[a-z0-9.-]+$/),
	engine: Engine.default('legacy'),
	/** Runs in full and is reported, but never fails the gate (Beta channels). */
	reportOnly: z.boolean().default(false),
	quarantine: Quarantine.optional()
};
export const DesktopBrowser = z.enum(['chrome', 'msedge', 'firefox', 'safari']);
export const OtherBrowser = z.enum(['brave', 'vivaldi', 'opera']);
/** Browsers, and apps that show the web in a view of their own (Custom Tabs, a WebView). */
export const AndroidBrowser = z.enum([
	'chrome',
	'firefox',
	'samsung',
	'edge',
	'opera',
	'customtabs',
	'webview'
]);
export const IosBrowser = z.enum(['safari', 'firefox', 'sfsafariviewcontroller', 'wkwebview']);
/** Why an older release is in the matrix, by the rule in config/support.ts. */
export const OldReason = z.enum(['lowest', 'frozen', 'traffic']);

export const Target = z.discriminatedUnion('kind', [
	/** A desktop browser on a hosted runner's own system. */
	z.object({
		...common,
		kind: z.literal('desktop'),
		browser: DesktopBrowser,
		channel: z.enum(['stable', 'beta', 'technology-preview']).default('stable'),
		/** The system's display scaling (Windows 125%, 150%). */
		scale: z.number().default(1),
		pictures: z.boolean()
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
		/** The system image: the Play Store one, or Google APIs (ARM translation on API 30). */
		image: z.enum(['playstore', 'google_apis']),
		/** The AVD's base profile: `pixel_5`, `pixel_tablet`, `pixel_fold`. */
		device: z.string(),
		/** Chrome: the image's own, or the current stable pinned APK. */
		chrome: z.enum(['image', 'pinned']).optional(),
		/** A browser APK pinned by version (and hash, in provisioning): oldest and current Samsung, WebView. */
		browserVersion: z.string().optional(),
		/** For Custom Tabs: the browser that provides them. */
		host: z.enum(['chrome', 'firefox', 'samsung', 'edge']).optional(),
		/** Its screen configurations, in turn, on the one emulator. */
		screens: z.array(Screen).min(1).max(3)
	})
]);
/** Fields that only make sense for some browsers, kept to those. */
export const CheckedTarget = Target.superRefine((t, ctx) => {
	if (t.kind !== 'android') return;
	if (t.host && t.browser !== 'customtabs')
		ctx.addIssue({ code: 'custom', message: `${t.id}: only Custom Tabs have a host browser` });
	if (t.browser === 'customtabs' && !t.host)
		ctx.addIssue({ code: 'custom', message: `${t.id}: Custom Tabs need a host browser` });
	if (t.chrome && t.browser !== 'chrome')
		ctx.addIssue({ code: 'custom', message: `${t.id}: only Chrome comes from the image or pinned` });
	if (t.chrome && t.browserVersion)
		ctx.addIssue({ code: 'custom', message: `${t.id}: Chrome is pinned by \`chrome\`, not a version` });
});
export type Target = z.infer<typeof Target>;
export type TargetOf<K extends Target['kind']> = Extract<Target, { kind: K }>;
