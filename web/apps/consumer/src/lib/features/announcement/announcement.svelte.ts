import { session } from '#lib/data/session.svelte.ts';
import { appLock } from '#lib/features/settings/lock/appLock.svelte.ts';
import {
	ANNOUNCEMENT_URL,
	askAnnouncement,
	readIds,
	rememberRead,
	type Announcement
} from './announcement.ts';

/** For whoever leaves the app open; the server itself looks every five minutes. */
const EVERY_MS = 30 * 60_000;

/** The team's announcement, until this browser closes it. */
export class OpenAnnouncement {
	/** Stays while its dialog fades away. */
	current = $state.raw<Announcement>();
	#read = $state(false);
	#askedMs = 0;

	/** It waits for the lock screen and for a sign-in that expired: both have to be seen first. */
	readonly open: boolean = $derived(
		this.current !== undefined &&
			!this.#read &&
			!appLock.locked &&
			!session.events.some(
				(event) => event.type === 'reauth_required' && event.accountId === session.activeId
			)
	);

	async look(): Promise<void> {
		if (ANNOUNCEMENT_URL === null || Date.now() - this.#askedMs < EVERY_MS) return;
		this.#askedMs = Date.now();
		const found = await askAnnouncement(ANNOUNCEMENT_URL);
		if (found === undefined) this.#askedMs = 0;
		else if (found === null) this.#read = true;
		else {
			this.#read = readIds().includes(found.id);
			if (!this.#read) this.current = found;
		}
	}

	close(): void {
		if (this.current) rememberRead(this.current.id);
		this.#read = true;
	}
}
