// Whether a configuration's process (src/cli/screen.ts) still runs. GitHub ends a cancelled step after 10 s, but
// only the process it started: on macOS and Linux src/cli/screen.ts goes on finishing its film and report
// beside the job's last steps, which would take both half written (an iPhone's film takes some 24 s).
import { globSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

/** In a configuration's results folder while its process runs: the process's id. */
const PID_FILE = 'suite.pid';

/** Says in the results folder that this process writes there, until it ends. */
export function markRunning(results: string) {
	const file = join(results, PID_FILE);
	writeFileSync(file, String(process.pid));
	process.once('exit', () => rmSync(file, { force: true }));
}

function alive(pid: number): boolean {
	try {
		return process.kill(pid, 0);
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === 'EPERM';
	}
}

/** Whether the process that left this file still runs. It takes the file away itself as it ends; one that was killed leaves it. */
function writes(file: string): boolean {
	try {
		return alive(Number(readFileSync(file, 'utf8')));
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
		throw error;
	}
}

/** Waits until no configuration's process writes under `root` any more, at most `limit` ms; false when one still does. */
export async function suiteEnded(root: string, limit = 30_000): Promise<boolean> {
	// A target's folder, or one per screen in it (`resultsFor`, common.ts).
	const running = globSync([`*/${PID_FILE}`, `*/*/${PID_FILE}`], { cwd: root }).map((file) => join(root, file));
	const end = Date.now() + limit;
	for (const file of running) {
		while (writes(file)) {
			if (Date.now() >= end) return false;
			await delay(200);
		}
		rmSync(file, { force: true });
	}
	return true;
}
