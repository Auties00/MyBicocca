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
	/**
	 * Where APKMirror's pinned APKs are mirrored (the R2 bucket's public address): APKMirror answers
	 * GitHub's runners with a Cloudflare challenge. Tried first, at `android-apks/<sha256>.apk`; the
	 * pin's hash is checked as for any download. Absent locally, where APKMirror is asked directly.
	 */
	MYBICOCCA_APK_MIRROR: z.url().optional(),
	/**
	 * When the job must have written its report (ISO 8601): its own time limit less the report's
	 * margin, which the workflow sets. A scenario that would start after it is not run and counts as
	 * failed, named, rather than lost with a job the runner cancels (suite/context.ts).
	 */
	MYBICOCCA_DEADLINE: z.iso.datetime({ offset: true }).optional(),
	/** Desktop browsers with no window (local runs; CI is headful, for films and stills). */
	MYBICOCCA_HEADLESS: z.enum(['0', '1']).optional(),
	/**
	 * Local looks only: the text spacing scenario (suite/areas/text.ts) pictures every page it checks,
	 * not only those that fail, for what its audit does not measure (text over text). Unset on CI.
	 */
	MYBICOCCA_PICTURE_ALL: z.enum(['0', '1']).optional(),
	/**
	 * iOS targets run side by side on one Mac (not on CI, where each has its own): this run's slot, from
	 * 0. It gives the run its own WebDriverAgent and MJPEG ports (devices/ios/capabilities.ts `slotPorts`)
	 * and its own temporary folder (devices/ios/provision.ts `tempFolder`). Unset: one run, as on CI.
	 * Runs that set the Mac's time zone must not share it with another (the zone is the Mac's own).
	 */
	MYBICOCCA_IOS_SLOT: z.coerce.number().int().min(0).max(49).optional(),
	/** Where the results an earlier wave left of this target are, if any (report/told.ts). */
	MYBICOCCA_TOLD: z.string().optional(),
	/** `1` in a pull request's run: its known reds (config/known.ts) fail no job. */
	MYBICOCCA_KNOWN: z.enum(['0', '1']).optional(),
	/** Tests only (src/suite/process.test.ts): a module standing in for the device modules. */
	MYBICOCCA_TEST_DEVICES: z.string().optional(),
	/** Tests only: the suite's files to run instead of the target's areas, separated by `;`. */
	MYBICOCCA_TEST_SUITE: z.string().optional(),
	/**
	 * Tests only: targets to find besides the matrix's, as a JSON array (src/suite/process.test.ts's
	 * Android emulator of three configurations in one job, which the matrix splits into three).
	 */
	MYBICOCCA_TEST_TARGETS: z.string().optional()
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
	/** The browser to start; absent: the system's own. */
	binary: z.string().optional(),
	/** Its driver; absent: the runner's, or one WebdriverIO fetches. */
	driver: z.string().optional(),
	/** The driver version to fetch for a browser that has no driver binary here (Edge Beta). */
	driverVersion: z.string().optional(),
	/** A Selenium image that carries the browser and its driver (Edge 104–119). */
	image: z.string().optional(),
	/** The browser's own version, when known before it starts. */
	version: z.string().optional(),
	/** For Brave, Vivaldi and Opera: `Chromium 138`. */
	basedOn: z.string().optional(),
	/** The engine's major version, when known before the start. */
	major: z.number().optional(),
	/** The screen resolution provisioning set (Windows runners start at 1024×768); `launch` checks it. */
	screen: z.object({ width: z.number(), height: z.number() }).optional(),
	/**
	 * The system's display scaling provisioning set, as a factor (Windows on a virtual display, at the
	 * target's); absent where the system keeps its own and only the browser is scaled.
	 */
	scaling: z.number().optional()
});

export type Installed = z.infer<typeof Installed>;
