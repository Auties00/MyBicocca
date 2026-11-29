import {
	CompassBearerAuthAuth,
	CompassError,
	type CompassMenuDish,
	type CompassTakeawayService,
	type CompassTakeawayReservation
} from '@mybicocca/data-api/compass';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { accountKey } from '#lib/data/keys.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import { accountStore } from '#lib/data/accountStore.ts';
import { asMensaLoginEmail } from './model.ts';

export interface MensaAccount {
	email: string;
	name: string;
	phoneNumber: string | null;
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
			phoneNumber: profile.phoneNumber?.trim() || null,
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
	const loginIdentifier = asMensaLoginEmail(email);
	const login = await scope.api.compass.account.loginBasic(loginIdentifier, password);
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
		email: profile.email?.trim() || loginIdentifier,
		name: profile.name?.trim() || scope.account.displayName,
		phoneNumber: profile.phoneNumber?.trim() || null,
		barcode: profile.barcode?.trim() || (profile.id ? `U-${profile.id}` : null)
	};
}

export async function updateMensaProfile(
	scope: SessionScope,
	name: string,
	phoneNumber: string
): Promise<void> {
	await withMensaAuth(scope, (auth) =>
		scope.api.compass.account.updateUserDetails(name.trim(), auth, {
			phoneNumber: phoneNumber.trim() || null
		})
	);
}

export async function updateMensaEmail(scope: SessionScope, email: string): Promise<void> {
	await withMensaAuth(scope, (auth) => scope.api.compass.account.updateEmail(email.trim(), auth));
}

export async function updateMensaPassword(
	scope: SessionScope,
	oldPassword: string,
	newPassword: string,
	repeatPassword: string
): Promise<void> {
	await withMensaAuth(scope, (auth) =>
		scope.api.compass.account.updatePassword(oldPassword, newPassword, repeatPassword, auth)
	);
}

export async function canDeleteMensaAccount(scope: SessionScope): Promise<boolean> {
	return withMensaAuth(
		scope,
		async (auth) => (await scope.api.compass.account.canDeleteAccount(auth)).deletable
	);
}

export async function requestMensaAccountDeletion(scope: SessionScope): Promise<string | null> {
	return withMensaAuth(scope, async (auth) => {
		const res = await scope.api.compass.account.requestAccountDeletion(auth);
		return res.message ?? null;
	});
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

export async function fetchAllUniversityDishes(scope: SessionScope): Promise<CompassMenuDish[]> {
	const menus = (await scope.api.compass.menu.getMenusFrontend()).menus.filter(
		(menu) => menu.visible !== false && menu.active !== false
	);
	const schedules = await Promise.all(
		menus.map(async (menu) => {
			try {
				return await scope.api.compass.menu.getMenuDishes(menu.id);
			} catch {
				return null;
			}
		})
	);
	const seen = new Map<number, CompassMenuDish>();
	for (const result of schedules) {
		if (!result) continue;
		for (const day of Object.values(result.dates)) {
			if (day.active === false) continue;
			for (const meal of day.mealTypes) {
				for (const course of meal.dishTypes) {
					for (const dish of course.dishes) {
						if (!seen.has(dish.id)) {
							seen.set(
								dish.id,
								dish.dishType
									? dish
									: { ...dish, dishType: { id: course.id, name: course.name } }
							);
						}
					}
				}
			}
		}
	}
	return [...seen.values()];
}
