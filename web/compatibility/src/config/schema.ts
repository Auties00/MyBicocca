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
	z.object({ do: z.literal('key'), key: z.string() })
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

/** Which suite runs a target while the rewrite moves targets over: each batch must match. */
export const Engine = z.enum(['legacy', 'ts']);
export type Engine = z.infer<typeof Engine>;

const common = {
	/** The GitHub Actions runner label the job runs on. */
	runner: z.string(),
	/** The job's name after `Web / `, and the name of its report folder. */
	id: z.string().regex(/^[a-z0-9.-]+$/),
	engine: Engine.default('legacy'),
	quarantine: Quarantine.optional()
};
export const DesktopBrowser = z.enum(['chrome', 'msedge', 'firefox', 'safari']);
export const OtherBrowser = z.enum(['brave', 'vivaldi', 'opera']);
export const AndroidBrowser = z.enum(['chrome', 'firefox', 'samsung', 'edge']);

export const Target = z.discriminatedUnion('kind', [
	/** A current desktop browser on a hosted runner's own system. */
	z.object({ ...common, kind: z.literal('desktop'), browser: DesktopBrowser, pictures: z.boolean() }),
	/** An older release of a desktop browser, by major version. */
	z.object({ ...common, kind: z.literal('old'), browser: DesktopBrowser, old: z.string() }),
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
	/** One iOS simulator. */
	z.object({
		...common,
		kind: z.literal('ios'),
		version: z.string(),
		family: z.enum(['phone', 'tablet']),
		devices: z.array(z.string()).min(1),
		turn: z.number().int().min(0).max(1)
	}),
	/** One Android emulator, several screen sizes in turn. */
	z.object({
		...common,
		kind: z.literal('android'),
		browser: AndroidBrowser,
		api: z.string(),
		family: z.enum(['phone', 'tablet', 'foldable'])
	})
]);
export type Target = z.infer<typeof Target>;
export type TargetOf<K extends Target['kind']> = Extract<Target, { kind: K }>;
