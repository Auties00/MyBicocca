// Temporary folders, gone when what made them is done.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { messageOf } from './errors.ts';
import { log } from './log.ts';

export interface TempFolder extends AsyncDisposable {
	readonly path: string;
}

/**
 * A new folder, in the job's own on GitHub: `await using folder = await tempFolder('profile')`. A browser that has just
 * ended holds its files for a moment on Windows, so removing it is tried for some seconds. A folder that stays is said and is no failure.
 */
export async function tempFolder(name: string, base = process.env.RUNNER_TEMP || tmpdir()): Promise<TempFolder> {
	const path = await mkdtemp(join(base, `mybicocca-${name}-`));
	return {
		path,
		[Symbol.asyncDispose]: async () => {
			try {
				await rm(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
			} catch (error) {
				log.warning(`${path} is left: ${messageOf(error)}`);
			}
		}
	};
}
