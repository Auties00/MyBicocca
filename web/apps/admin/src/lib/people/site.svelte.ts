/* eslint-disable svelte/prefer-svelte-reactivity -- every map is replaced whole, never changed in place */
import { createContext } from 'svelte';
import { on } from 'svelte/events';
import type { Known, Me, Present } from '@mybicocca/lab-server/protocol';
import { may } from '@mybicocca/lab-server/rights';
import { account, ApiError, buildingApi, me } from '#lib/api.ts';
import { byLogin, type Crowd } from './crowd.ts';

/** What all pages outside the Lab share. */
export interface Site extends Crowd {
	/** Everyone with the Lab open and every connected phone, for those who may see the map. */
	readonly present: readonly Present[];
	/** Asks the server again who everyone is and what this person may do. */
	refresh: () => Promise<void>;
}

const EVERY_MS = 30_000;

/**
 * The signed-in person and everyone else, asked for again every half minute while the page is seen.
 * The Lab has a live connection for this instead, but having it open means being in the Lab.
 */
export class LiveSite implements Site {
	/** Set before anyone gets to see this. */
	#me = $state.raw<Me>()!;
	profiles = $state.raw<ReadonlyMap<string, Known>>(new Map());
	present = $state.raw<readonly Present[]>([]);
	/** Why what is shown may be old, in words that end a sentence. */
	stale = $state<string>();
	readonly account = account;
	#asked = 0;
	#at = 0;

	static async open(): Promise<LiveSite> {
		const site = new LiveSite();
		await site.refresh();
		return site;
	}

	get me(): Me {
		return this.#me;
	}

	may: Crowd['may'] = (area, level) => may(this.#me.rights, area, level);

	async refresh(): Promise<void> {
		const mine = ++this.#asked;
		const who = await me();
		const [profiles, here] = await Promise.all([
			account.profiles(),
			may(who.rights, 'map', 'view')
				? Promise.all(who.buildings.map((b) => buildingApi(b).here()))
				: []
		]);
		if (mine !== this.#asked) return;
		this.#at = Date.now();
		this.stale = undefined;
		this.#me = who;
		this.profiles = byLogin(profiles);
		this.present = [...new Map(here.flat().map((p) => [p.id, p])).values()];
	}

	/** Keeps it up to date until the returned function is called. */
	follow(): () => void {
		const again = () => {
			if (document.hidden || Date.now() - this.#at < EVERY_MS - 1000) return;
			this.refresh().catch((e: unknown) => {
				if (!(e instanceof ApiError)) throw e;
				this.stale = e.message;
			});
		};
		const timer = setInterval(again, EVERY_MS);
		const stop = on(document, 'visibilitychange', again);
		return () => {
			clearInterval(timer);
			stop();
		};
	}
}

export const [getSite, setSite] = createContext<() => Site>();
