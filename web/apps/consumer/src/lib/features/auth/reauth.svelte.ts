import { untrack } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import type { MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
import type { Account } from '#lib/data/account.ts';
import type { SignInNeed } from '#lib/data/accountStore.ts';
import { accountPrefix } from '#lib/data/keys.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import { session, type SignInResult } from '#lib/data/session.svelte.ts';
import type { SignInFailure } from '#lib/data/signIn.ts';
import { m } from '#lib/paraglide/messages.js';
import { toast } from '#lib/ui/toast.svelte.ts';

const NONE: readonly SignInNeed[] = [];

/**
 * Signs the active account in again where its Esse3 or E-Learning sign-in ended, one after the other in
 * one window, in place of the page the student is on: the account, its career and its data all stay. Put
 * off, a bar over the pages leads back to it.
 */
export class Reauth {
	/** The sign-ins the active account needs its student for, Esse3's first. */
	readonly needs: readonly SignInNeed[] = $derived(
		(session.active && session.needs[session.active.id]) ?? NONE
	);

	/** What was put off, by account, until the next start: a sign-in that ends later still asks. */
	readonly #later = new SvelteSet<string>();

	readonly #asked: boolean = $derived(
		this.needs.some((need) => !this.#later.has(`${session.activeId}/${need}`))
	);

	/** The active account, while the window asks for it. */
	readonly account: Account | undefined = $derived(this.#asked ? session.active : undefined);

	/** Whether the bar shows instead. */
	readonly postponed: boolean = $derived(this.needs.length > 0 && !this.#asked);

	readonly isMoodle: boolean = $derived(this.needs[0] === 'moodle');

	/** How many of the window's sign-ins are done, for "Step 2 of 2". */
	#done = $state(0);
	readonly step: number = $derived(this.#done + 1);
	readonly steps: number = $derived(this.#done + this.needs.length);

	#opened = $state.raw<Account>();

	/** The account the prompt shows, kept while the prompt slides away once it is signed in. */
	readonly shown: Account | undefined = $derived(this.account ?? this.#opened);

	password = $state('');
	pending = $state(false);
	failure = $state<SignInFailure | null>(null);

	readonly canSubmit: boolean = $derived(
		!this.pending && this.account !== undefined && !this.isMoodle && this.password !== ''
	);

	constructor() {
		const id = $derived(this.account?.id);

		$effect(() => {
			if (id === undefined) return;
			this.#opened = untrack(() => this.account);
			this.password = '';
			this.failure = null;
			this.#done = 0;
		});
	}

	submit = async (): Promise<void> => {
		if (!this.canSubmit) return;
		const { password } = this;
		await this.#sign((accountId) => session.reauthenticate(accountId, password));
	};

	completeMoodle = (tokens: MoodleTokens): Promise<void> =>
		this.#sign((accountId) => session.reauthenticateMoodle(accountId, tokens));

	async #sign(signIn: (accountId: string) => Promise<SignInResult>): Promise<void> {
		const account = this.account;
		if (account === undefined || this.pending) return;
		this.pending = true;
		this.failure = null;
		try {
			const result = await signIn(account.id);
			if (!result.ok) {
				this.failure = result.reason;
				return;
			}
			this.password = '';
			this.#done += 1;
			invalidate(accountPrefix(account.id));
			if (this.needs.length === 0) toast.success(m.auth_reauth_done());
		} catch {
			this.failure = 'unknown';
		} finally {
			this.pending = false;
		}
	}

	/** Puts it off: until the next start the bar says what doesn't update. */
	later = (): void => {
		for (const need of this.needs) this.#later.add(`${session.activeId}/${need}`);
	};

	/** The bar's button: the window again. */
	resume = (): void => {
		for (const need of this.needs) this.#later.delete(`${session.activeId}/${need}`);
	};

	edited = (): void => {
		if (this.failure === 'bad_credentials') this.failure = null;
	};

	reconnected = (): void => {
		if (this.failure === 'no_connection') this.failure = null;
	};
}
