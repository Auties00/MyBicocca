// The environment the suite's processes read (src/cli/run.ts, src/cli/screen.ts, the suite itself):
// validated once, at start.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { messageOf } from '../errors.ts';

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
	/** Tests only (src/suite/process.test.ts): a module standing in for the device modules. */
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
				return JSON.parse(json) as unknown;
			} catch (error) {
				ctx.addIssue({ code: 'custom', message: `MYBICOCCA_INSTALLED: ${messageOf(error)}` });
				return z.NEVER;
			}
		})
		.pipe(z.lazy(() => Installed).optional()),
	/** Why provisioning failed: the browser is not started, and the report says why. */
	MYBICOCCA_PROVISION_FAILED: z.string().optional()
});

/** What desktop provisioning installed (devices/desktop/provision.ts), as it travels in the environment. */
export const Installed = z.object({
	binary: z.string().optional(),
	driver: z.string().optional(),
	driverVersion: z.string().optional(),
	image: z.string().optional(),
	version: z.string().optional(),
	basedOn: z.string().optional(),
	major: z.number().optional(),
	screen: z.object({ width: z.number(), height: z.number() }).optional()
});

export type Installed = z.infer<typeof Installed>;
