import { session, type MoodleConnected } from '#lib/data/session.svelte.ts';
import type { ConnectFailure } from '#lib/data/moodleConnect.ts';

/** One e-learning link being connected, in the prompt (pasted) or on the page it opens. */
export class MoodleConnection {
	pending = $state(false);
	failure = $state.raw<ConnectFailure>();
	connected = $state.raw<MoodleConnected>();
	#link = '';

	submit = async (link: string, acceptOther = false): Promise<void> => {
		if (this.pending || link.trim() === '') return;
		this.#link = link;
		this.pending = true;
		this.failure = undefined;
		try {
			const result = await session.connectMoodle(link, { acceptOther });
			if (result.ok) this.connected = result.connected;
			else this.failure = result.failure;
		} catch {
			this.failure = { reason: 'unknown' };
		} finally {
			this.pending = false;
		}
	};

	/** The student confirms the e-learning user is them. */
	confirm = (): Promise<void> => this.submit(this.#link, true);

	/** Tries the same link again, after a failure that wasn't the link's. */
	retry = (): Promise<void> => this.submit(this.#link);

	reset = (): void => {
		this.failure = undefined;
		this.connected = undefined;
		this.#link = '';
	};
}
