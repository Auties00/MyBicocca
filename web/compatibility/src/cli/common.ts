// What src/cli/run.ts and src/cli/screen.ts share: the target by id, its screen configurations, where
// each one's results go, which of the suite's files it runs, and the environment both read.
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { targets } from '../config/matrix.ts';
import type { Screen, Target } from '../config/schema.ts';
import { lowest } from '../config/support.ts';
import { below } from '../config/matrix.ts';

export function findTarget(id: string | undefined): Target {
	if (!id) throw Error('Name a target: node src/cli/run.ts <target-id> (the ids are in src/config/matrix.ts)');
	const target = targets.find((t) => t.id === id);
	if (!target) {
		const near = targets.filter((t) => t.id.includes(id) || id.includes(t.id)).map((t) => t.id);
		throw Error(`No target is named ${id}${near.length ? `; did you mean ${near.slice(0, 8).join(', ')}?` : ''}`);
	}
	return target;
}

/** How many screen configurations the target runs, each in its own process. */
export const configurations = (target: Target) => (target.kind === 'android' ? target.screens.length : 1);

/** The screen configuration a process runs; absent on desktops. */
export function screenOf(target: Target, index: number): Screen | undefined {
	if (target.kind === 'android') {
		const screen = target.screens[index];
		if (!screen) throw Error(`${target.id} has ${target.screens.length} screen configurations, not ${index + 1}`);
		return screen;
	}
	if (index !== 0) throw Error(`${target.id} has one configuration, not ${index + 1}`);
	return target.kind === 'ios' ? target.screen : undefined;
}

/** A configuration's results: `<root>/<target>`, or `<root>/<target>/screen-<n>` on Android. */
export function resultsFor(root: string, target: Target, index: number) {
	return target.kind === 'android' ? join(resolve(root), target.id, `screen-${index + 1}`) : join(resolve(root), target.id);
}

const suite = (name: string) => fileURLToPath(new URL(`../suite/${name}.test.ts`, import.meta.url));

/** Every area, in the order a configuration runs them. The popup safety net comes last. */
export const AREAS = [
	'start',
	// Before any page of the app loads: the interrupted network needs code no worker has cached yet.
	'network',
	'pages',
	'layers',
	'flows',
	'dialogs',
	'keyboard',
	'turning',
	'bars',
	'text',
	'windows',
	'desktop-site',
	'media',
	'storage',
	'time',
	'states',
	'axe',
	'shift',
	'paint',
	'pictures',
	'performance',
	'print',
	'app',
	'english',
	'warm',
	'hover',
	'translate',
	'popups'
] as const;

/**
 * The suite's files a target runs: the width sweep alone for sweep targets; the "unsupported" page
 * alone below the oldest supported Safari; every other area elsewhere.
 */
export function suiteFiles(target: Target): string[] {
	if (target.kind === 'sweep') return ['start', 'sweep', 'popups'].map(suite);
	if (target.kind === 'ios' && below(target.version, lowest.safari)) return ['start', 'unsupported', 'popups'].map(suite);
	return AREAS.map(suite);
}

const regex = z
	.string()
	.optional()
	.refine((value) => {
		if (value === undefined) return true;
		try {
			new RegExp(value);
			return true;
		} catch {
			return false;
		}
	}, 'MYBICOCCA_ONLY is not a regular expression');

/** The environment both commands read; validated once, at start. */
export const Env = z.object({
	CI: z.string().optional(),
	/** Where results go (default `results`, relative to the working folder). */
	MYBICOCCA_RESULTS: z.string().min(1).default('results'),
	/** Where browsers and drivers are kept between runs (the CI cache). */
	MYBICOCCA_CACHE: z.string().min(1).default(join(homedir(), '.cache', 'mybicocca')),
	/** Only the scenarios whose names this matches (starting the browser always runs). */
	MYBICOCCA_ONLY: regex,
	/** Desktop browsers with no window (local runs; CI is headful, for films and stills). */
	MYBICOCCA_HEADLESS: z.enum(['0', '1']).optional(),
	/** Tests only (src/suite/tests/process.test.ts): a module standing in for the device modules. */
	MYBICOCCA_TEST_DEVICES: z.string().optional(),
	/** Tests only: the suite's files to run instead of the target's areas, separated by `;`. */
	MYBICOCCA_TEST_SUITE: z.string().optional()
});

/** What the parent hands each configuration's process. */
export const ScreenEnv = Env.extend({
	/** Restarts the job still allows (src/suite/context.ts). */
	MYBICOCCA_RESTARTS_LEFT: z.coerce.number().int().nonnegative().optional(),
	/** What desktop provisioning installed, as JSON (devices/desktop's Installed). */
	MYBICOCCA_INSTALLED: z
		.string()
		.optional()
		.transform((json, ctx) => {
			if (!json) return undefined;
			try {
				return InstalledJson.parse(JSON.parse(json));
			} catch (error) {
				ctx.addIssue({ code: 'custom', message: `MYBICOCCA_INSTALLED: ${(error as Error).message}` });
				return z.NEVER;
			}
		}),
	/** Why provisioning failed: the browser is not started, and the report says why. */
	MYBICOCCA_PROVISION_FAILED: z.string().optional()
});

/** devices/desktop's Installed, as it travels in the environment. */
const InstalledJson = z.object({
	binary: z.string().optional(),
	driver: z.string().optional(),
	driverVersion: z.string().optional(),
	image: z.string().optional(),
	version: z.string().optional(),
	basedOn: z.string().optional(),
	major: z.number().optional(),
	screen: z.object({ width: z.number(), height: z.number() }).optional()
});
