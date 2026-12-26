import { CompassBearerAuthAuth, CompassError } from '@mybicocca/data-api/compass';
import { mayTryAgain, type Refusal } from '#lib/api/auth/refusal.ts';
import { RelayError } from '#lib/api/errors.ts';
import type { Health } from '#lib/api/health.ts';
import { accountStore, type Secrets } from '#lib/data/accountStore.ts';
import { DataFailure, type DataError } from '#lib/data/errors.ts';
import { accountKey } from '#lib/data/keys.ts';
import { singleFlight } from '#lib/data/locks.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';

/** One answer about the token serves every call that found it refused, for this long. */
const CHECK_MS = 60_000;

/** Whether a load or an action failed because the canteen ended the link: only a sign-in restores it. */
export function isLinkEnded(error: DataError | undefined): boolean {
	return error?.kind === 'auth' && error.service === 'compass';
}

const linkEnded = () =>
	new DataFailure({ kind: 'auth', service: 'compass', reason: 'reauth_required' });

/** The canteen refused, and not in a way that says the link is over: nothing kept is given up for it. */
const linkUnclear = (error?: CompassError) =>
	new DataFailure(
		{ kind: 'unavailable', service: 'compass', status: error?.status ?? 0 },
		{ cause: error }
	);

/**
 * Runs `call` with the canteen's token, once: what was refused is never sent again (it may be an order).
 * A 401 has the token checked, by the rule of refusal.ts; a 403 without a word says nothing about it.
 */
export async function withMensaAuth<T>(
	scope: SessionScope,
	call: (auth: CompassBearerAuthAuth) => Promise<T>
): Promise<T> {
	const kept = await accountStore.secrets(scope.account.id);
	if (!kept?.compassToken) throw new Error('Sign in to your canteen account to continue.');
	if (kept.compassRefusal?.ended) throw linkEnded();
	const token = kept.compassToken;
	try {
		return await call(new CompassBearerAuthAuth(token));
	} catch (error) {
		if (!(error instanceof CompassError)) throw error;
		const message = error.serverMessage?.trim();
		if (error.status === 403 && !message) throw linkUnclear(error);
		if (error.status !== 401) throw error;
		if (!(await checkToken(scope, token)) || !message) throw linkUnclear(error);
		// The token works: what the canteen says is about this request alone.
		throw new DataFailure({ kind: 'forbidden', service: 'compass', message }, { cause: error });
	}
}

/**
 * Asks for the profile, the smallest thing the token opens, and once more after the canteen was found up:
 * whether the token works. Throws once it ended; otherwise nothing is settled.
 */
function checkToken(scope: SessionScope, token: string): Promise<boolean> {
	const { id } = scope.account;
	return singleFlight(`auth:${id}:compass`, async () => {
		const kept = await accountStore.secrets(id);
		// Linked again meanwhile, or not any more.
		if (kept?.compassToken !== token) return false;
		if (kept.compassRefusal?.ended) throw linkEnded();
		const age = kept.compassChecked === undefined ? -1 : Date.now() - kept.compassChecked.at;
		if (kept.compassChecked && age >= 0 && age < CHECK_MS) return kept.compassChecked.works;

		const keep = (said: Partial<Secrets>) =>
			accountStore.updateSecrets(id, (secrets) =>
				secrets.compassToken === token ? { ...secrets, ...said } : secrets
			);
		const checked = async (works: boolean, compassRefusal?: Refusal) => {
			await keep({ compassRefusal, compassChecked: { works, at: Date.now() } });
			return works;
		};
		let refusal = kept.compassRefusal;
		if (refusal === undefined) {
			const said = await askProfile(scope, token);
			if (said !== 'refused') return checked(said === 'works');
			refusal = { at: Date.now(), tries: 1 };
		}
		if (!(await mayTryAgain('canteen', refusal, () => menus(scope), Date.now))) {
			return checked(false, refusal);
		}
		const said = await askProfile(scope, token);
		if (said !== 'refused')
			return checked(said === 'works', said === 'works' ? undefined : refusal);
		await keep({ compassRefusal: { ...refusal, tries: 2, ended: true } });
		// Linked again during the check: that stands.
		if ((await accountStore.secrets(id))?.compassToken !== token) return false;
		linkChanged(scope);
		throw linkEnded();
	});
}

async function askProfile(
	scope: SessionScope,
	token: string
): Promise<'works' | 'refused' | 'unclear'> {
	try {
		await scope.api.compass.account.getUserProfile(new CompassBearerAuthAuth(token));
		return 'works';
	} catch (error) {
		return error instanceof CompassError && error.status === 401 ? 'refused' : 'unclear';
	}
}

/** The canteen's health: its public menus, asked now and without an account. */
async function menus(scope: SessionScope): Promise<Health> {
	try {
		await scope.api.compass.menu.getMenusFrontend();
		return 'up';
	} catch (error) {
		const down =
			(error instanceof CompassError && error.status >= 500) ||
			(error instanceof RelayError &&
				(error.code === 'upstream_timeout' || error.code === 'upstream_unreachable'));
		return down ? 'down' : 'unknown';
	}
}

const CHANNEL = 'mybicocca-mensa';

/** The account was linked or unlinked, or its link ended: here and in the app's other tabs. */
export function linkChanged(scope: SessionScope): void {
	invalidate(accountKey(scope.account, 'mensa'));
	if (typeof BroadcastChannel === 'undefined') return;
	const channel = new BroadcastChannel(CHANNEL);
	channel.postMessage(scope.account.id);
	channel.close();
}

/** Reads the canteen again when another tab changed its link; returns the function that stops it. */
export function followLink(scope: SessionScope): () => void {
	if (typeof BroadcastChannel === 'undefined') return () => undefined;
	const channel = new BroadcastChannel(CHANNEL);
	channel.onmessage = ({ data }) => {
		if (data === scope.account.id) invalidate(accountKey(scope.account, 'mensa'));
	};
	return () => channel.close();
}
