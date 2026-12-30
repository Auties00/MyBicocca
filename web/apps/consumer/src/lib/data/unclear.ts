import { wasUnsent } from '#lib/api/errors.ts';
import { DataFailure, isRefusal, toDataError, type DataError } from './errors.ts';

/** A write was sent and no answer says whether it was done: sent again, it might be done twice. */
export class UnclearWrite extends DataFailure {}

/** How long the student waits, after an answer that never came, for the lists that may hold it. */
const LOOK_MS = 10_000;

/** The sign-in broke on the way: the write itself was never sent. */
const beforeSending = (error: DataError) => error.kind === 'unavailable' && error.status === 0;

/**
 * Sends a write that must not be said to have failed when nobody knows. Without a clear answer it counts
 * as done if `done` finds it in what the service holds now.
 *
 * @throws UnclearWrite When neither the answer nor `done` tells.
 * @throws What `send` throws, when it was refused or never left the device.
 */
export async function sendAndCheck(
	send: () => Promise<unknown>,
	done: () => Promise<boolean>
): Promise<void> {
	const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
	try {
		await send();
	} catch (cause) {
		const error = toDataError(cause);
		const unsent =
			wasUnsent(cause) || beforeSending(error) || (offline && error.kind === 'offline');
		if (isRefusal(error) || unsent) throw cause;
		if (!(await soon(done))) throw new UnclearWrite(error, { cause });
	}
}

async function soon(done: () => Promise<boolean>): Promise<boolean> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const tooLong = new Promise<boolean>((resolve) => {
		timer = setTimeout(resolve, LOOK_MS, false);
	});
	try {
		return await Promise.race([done().catch(() => false), tooLong]);
	} finally {
		clearTimeout(timer);
	}
}
