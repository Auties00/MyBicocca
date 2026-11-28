import {
	CompassBearerAuthAuth,
	CompassError,
	type CompassTakeawayService,
	type CompassTakeawayReservation
} from '@mybicocca/data-api/compass';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { accountKey } from '#lib/data/keys.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import { accountStore } from '#lib/data/accountStore.ts';

export interface MensaAccount {
	email: string;
	name: string;
	barcode: string | null;
}

export async function mensaAccount(scope: SessionScope): Promise<MensaAccount | null> {
	const token = (await accountStore.secrets(scope.account.id)).compassToken;
	if (!token) return null;
	return withMensaAuth(scope, async (auth) => {
		const profile = await scope.api.compass.account.getUserProfile(auth);
		return {
			email: profile.email?.trim() || scope.account.username,
			name: profile.name?.trim() || scope.account.displayName,
			barcode: profile.barcode?.trim() || (profile.id ? `U-${profile.id}` : null)
		};
	});
}

export async function walletBalance(scope: SessionScope): Promise<number | null> {
	const token = (await accountStore.secrets(scope.account.id)).compassToken;
	if (!token) return null;
	return withMensaAuth(scope, async (auth) => {
		try {
			const wallet = await scope.api.compass.wallet.getWalletBalance(auth);
			if (wallet.saldo !== null && wallet.saldo !== undefined) return wallet.saldo;
		} catch {
			// Fall back to the embedded canteen wallet field on profile if dedicated endpoint fails.
		}
		const profile = await scope.api.compass.account.getUserProfile(auth);
		return profile.canteen?.wallet?.balance ?? null;
	});
}

export async function signInMensa(
	scope: SessionScope,
	email: string,
	password: string
): Promise<MensaAccount> {
	const login = await scope.api.compass.account.loginBasic(email.trim(), password);
	if (login.needsOtp) throw new Error('This canteen account requires a verification code.');
	const token = login.token?.trim();
	if (!token) throw new Error('The canteen service did not accept these credentials.');
	const auth = new CompassBearerAuthAuth(token);
	const profile = await scope.api.compass.account.getUserProfile(auth);
	await accountStore.updateSecrets(scope.account.id, (secrets) => ({
		...secrets,
		compassToken: token
	}));
	return {
		email: profile.email?.trim() || email.trim(),
		name: profile.name?.trim() || scope.account.displayName,
		barcode: profile.barcode?.trim() || (profile.id ? `U-${profile.id}` : null)
	};
}

export async function signOutMensa(scope: SessionScope): Promise<void> {
	await accountStore.updateSecrets(scope.account.id, (secrets) => {
		const next = { ...secrets };
		delete next.compassToken;
		return next;
	});
}

export async function withMensaAuth<T>(
	scope: SessionScope,
	call: (auth: CompassBearerAuthAuth) => Promise<T>
): Promise<T> {
	const token = (await accountStore.secrets(scope.account.id)).compassToken;
	if (!token) throw new Error('Sign in to your canteen account to continue.');
	try {
		return await call(new CompassBearerAuthAuth(token));
	} catch (error) {
		if (
			error instanceof CompassError &&
			(error.status === 401 || error.status === 403) &&
			!error.serverMessage?.trim()
		) {
			await signOutMensa(scope);
			invalidate(accountKey(scope.account, 'mensa'));
		}
		throw error;
	}
}

export function takeawayServices(scope: SessionScope): Promise<CompassTakeawayService[]> {
	return withMensaAuth(
		scope,
		async (auth) => (await scope.api.compass.takeaway.getTakeawayServices(auth)).services
	);
}

export function reservations(scope: SessionScope): Promise<CompassTakeawayReservation[]> {
	return withMensaAuth(
		scope,
		async (auth) => (await scope.api.compass.takeaway.getTakeawayHistory(auth)).reservations
	);
}
