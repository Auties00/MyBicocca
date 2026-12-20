// What every scenario of the suite runs with. src/cli/run.ts provisions the device and the site,
// calls `begin`, then runs the suite's test files in this same process (node:test with isolation
// none), so the device is started once per screen configuration, not once per file.
//
// A scenario is a node:test test. `scenario` adds what every one needs: a chapter in the film, a
// screenshot and the page's trace when it fails, the popups answered during it, and a browser that
// died turned into a failed check followed by a restart, never into a repeated check.
import { test, type TestContext } from 'node:test';
import type { Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';

export interface Context {
	target: Target;
	device: Device;
	site: Site;
	/** Where this device's results go: report, screenshots, film. */
	results: string;
	/** Popups still answered over the page, named once at the end. */
	unprevented: Set<string>;
	/** Wall-clock start of the film, for chapters. */
	filmStarted?: number;
}

let current: Context | undefined;

export function begin(context: Context) {
	current = context;
}

export function context(): Context {
	if (!current) throw Error('The suite runs from src/cli/run.ts, which provisions its device');
	return current;
}

export interface ScenarioOptions {
	/** A reason to skip, or false to run. */
	skip?: string | false;
	/** Longer than the default 10 minutes. */
	timeout?: number;
}

/** Hooks the report and device modules install, so this file stays free of their details. */
export const hooks = {
	/** Before a scenario: a film chapter. */
	start: (_name: string) => {},
	/** After a scenario failed: screenshot, trace, page source. */
	failed: async (_name: string, _error: unknown) => {},
	/** After every scenario: popups still answered. */
	finished: async (_name: string) => {}
};

export function scenario(
	name: string,
	run: (t: TestContext, c: Context) => Promise<void>,
	options: ScenarioOptions = {}
) {
	return test(name, { skip: options.skip || false, timeout: options.timeout ?? 600_000 }, async (t) => {
		const c = context();
		hooks.start(name);
		try {
			await run(t, c);
		} catch (error) {
			await hooks.failed(name, error);
			throw error;
		} finally {
			await hooks.finished(name);
		}
	});
}
