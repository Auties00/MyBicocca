import {
	CoffeecAppError,
	type CoffeecAppCreditCard,
	type CoffeecAppPaymentSystem,
	type CoffeecAppUserInfo,
	type CoffeecAppWallet
} from '@mybicocca/data-api/coffeecapp';
import { DecodeError } from '@mybicocca/data-api/runtime';
import type { ExternalHref } from '#lib/ui/types.ts';

function isHttpsHref(uri: string): uri is `https:${string}` {
	return /^https:\/\//i.test(uri);
}

/** A checkout link from the server, kept only when it is https. */
export function checkoutHref(uri: string | null): ExternalHref | undefined {
	return uri && isHttpsHref(uri) ? uri : undefined;
}

/** The parts of the page a link can land on (search results link to them by hash). */
export const COFFEECAPP_SECTIONS = ['top-up', 'link-tag', 'cards', 'dispenser'] as const;
export type CoffeecAppSection = (typeof COFFEECAPP_SECTIONS)[number];

export function isCoffeecAppSection(value: string): value is CoffeecAppSection {
	return (COFFEECAPP_SECTIONS as readonly string[]).includes(value);
}

/** Top-up amounts offered as chips, in euros. */
export const TOP_UP_AMOUNTS = [5, 10, 20, 50] as const;
export const TOP_UP_MIN_EUROS = 1;
export const TOP_UP_MAX_EUROS = 150;

/** BitX counts in milli-euros; a dispenser needs at least a cent of balance to open. */
export const MILLI_EUROS_PER_EURO = 1000;
export const MINIMUM_DISPENSER_BALANCE = 10;

export function isBelowDispenserMinimum(wallet: CoffeecAppWallet | null | undefined): boolean {
	return !!wallet && wallet.totalBalance < MINIMUM_DISPENSER_BALANCE;
}

/** Formats milli-euros, the unit BitX counts in, as a euro amount. */
export function formatMilliEuros(milliEuros: number, locale: string): string {
	return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(
		milliEuros / MILLI_EUROS_PER_EURO
	);
}

/** A whole-euro amount without cents, for the top-up chips: "€10". */
export function formatWholeEuros(euros: number, locale: string): string {
	return new Intl.NumberFormat(locale, {
		style: 'currency',
		currency: 'EUR',
		maximumFractionDigits: 0
	}).format(euros);
}

/** A typed euro amount ("12", "7,50") as milli-euros, or null outside the allowed range. */
export function parseTopUpEuros(raw: string): number | null {
	const value = Number(raw.trim().replace(',', '.'));
	if (!Number.isFinite(value) || value < TOP_UP_MIN_EUROS || value > TOP_UP_MAX_EUROS) return null;
	const cents = Math.round(value * 100);
	if (Math.abs(cents - value * 100) > 1e-6) return null;
	return cents * 10;
}

/**
 * The wallet a card top-up goes to, as CoffeecApp picks it: the shared one (no merchant's), else
 * the first that has an id.
 */
export function topUpWalletId(wallet: CoffeecAppWallet | null): string | null {
	const wallets = (wallet?.subWallets ?? []).filter((sub) => sub.id?.trim());
	return (wallets.find((sub) => !sub.merchantUId) ?? wallets[0])?.id ?? null;
}

/** "Visa •••• 4242", from whichever of the card's fields the server filled. */
export function cardLabel(card: CoffeecAppCreditCard): string {
	const brand = card.brand ?? card.circuit ?? card.type ?? '';
	const last4 = card.last4 ?? card.pan?.replace(/\D/g, '').slice(-4) ?? '';
	return [brand, last4 ? `•••• ${last4}` : (card.info ?? '')].filter(Boolean).join(' ');
}

/** "•••• 4242": enough to tell the cards apart on a button that also names the amount. */
export function cardShortLabel(card: CoffeecAppCreditCard): string {
	const last4 = card.last4 ?? card.pan?.replace(/\D/g, '').slice(-4) ?? '';
	return last4 ? `•••• ${last4}` : cardLabel(card);
}

/** "09/28", as the card itself says it: BitX sends a date and time. Anything else is shown as it came. */
export function cardExpiry(card: CoffeecAppCreditCard): string | null {
	const raw = card.expiry ?? card.expDate ?? card.expiration ?? null;
	const [, year, month] = raw?.match(/^\d{2}(\d{2})-(0[1-9]|1[0-2])-\d{2}/) ?? [];
	return year ? `${month}/${year}` : raw;
}

/** CoffeecApp has paused adding cards: it gave no form for one, and no reason. */
export class CardsPausedError extends Error {
	override readonly name = 'CardsPausedError';
}

/** What BitX leaves out comes as nothing, or as the word "null". */
const isLeftOut = (said: string | null | undefined): boolean =>
	!said?.trim() || said.trim().toLowerCase() === 'null';

/**
 * The form BitX answered with for adding a card.
 *
 * @throws CardsPausedError When it gave none.
 */
export function cardForm(uri: string | null): string {
	if (uri === null || isLeftOut(uri)) throw new CardsPausedError();
	return uri;
}

/**
 * Whether `error` is how BitX says that adding cards is paused: the word "null" for a reason, or a request
 * refused without any. A server error that says nothing is an outage.
 */
export function saysCardsPaused(error: unknown): boolean {
	// It answered with JSON, but nothing in it.
	if (error instanceof DecodeError) return true;
	if (!(error instanceof CoffeecAppError)) return false;
	const { serverMessage, code, status } = error;
	// The link is refused, or it is asked again too soon or too late: these say so by themselves.
	if ([401, 408, 429].includes(status) || code === CoffeecAppError.Unauthorized) return false;
	if (!isLeftOut(serverMessage)) return false;
	return !!serverMessage?.trim() || (status < 500 && isLeftOut(code));
}

/** External methods the web can complete: https checkouts, and not Apple Pay (iOS only). */
export function isOfferedPaymentSystem(system: CoffeecAppPaymentSystem): boolean {
	return !!checkoutHref(system.uri) && system.id?.toLowerCase() !== 'applepay';
}

// --- Account ---

/** The symbols CoffeecApp counts as special in a password. */
export const PASSWORD_SPECIALS = '#.@$!_*?&-';

export const PASSWORD_RULES = ['length', 'upper', 'lower', 'digit', 'special'] as const;
export type PasswordRule = (typeof PASSWORD_RULES)[number];

/** The rules CoffeecApp enforces on a new password that `password` breaks. */
export function brokenPasswordRules(password: string): PasswordRule[] {
	const broken: PasswordRule[] = [];
	if (password.length < 12 || password.length > 16) broken.push('length');
	if (!/[A-Z]/.test(password)) broken.push('upper');
	if (!/[a-z]/.test(password)) broken.push('lower');
	if (!/\d/.test(password)) broken.push('digit');
	if (![...password].some((c) => PASSWORD_SPECIALS.includes(c))) broken.push('special');
	return broken;
}

export type CoffeecAppSex = 'M' | 'F' | 'O';

/** The profile's sex as one of BitX's codes, whatever spelling the server stored. */
export function parseSex(raw: string | null | undefined): CoffeecAppSex | null {
	switch (raw?.trim().toLowerCase()) {
		case 'm':
		case 'male':
		case 'maschio':
		case 'uomo':
			return 'M';
		case 'f':
		case 'female':
		case 'femmina':
		case 'donna':
			return 'F';
		case 'o':
		case 'other':
		case 'altro':
		case 'x':
			return 'O';
		default:
			return null;
	}
}

/** The birth date as `YYYY-MM-DD`, from the ISO or `dd/MM/yyyy` forms the server uses. */
export function parseBirthDate(raw: string | null | undefined): string | null {
	const value = raw?.trim() ?? '';
	const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
	if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
	const it = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
	return it ? `${it[3]}-${it[2]}-${it[1]}` : null;
}

/** The account's name as the person wrote it, or '' when they never gave one. */
export function profileName(info: CoffeecAppUserInfo): string {
	return info.displayName ?? [info.firstName, info.lastName].filter(Boolean).join(' ');
}

/** What to call the account: its name, else its username (the phone number). */
export function displayName(info: CoffeecAppUserInfo): string {
	return profileName(info) || info.username || '';
}

/**
 * What a rejected account change was about. BitX names the offending field in the message
 * (`oldPassword`, `password`, `oobCode`); anything else is a plain failure. (Changing the email or
 * phone number isn't offered on the web, so those fields never come back here.)
 */
export type AccountFailure = 'wrong_password' | 'new_password' | 'code' | 'other';

export function accountFailure(error: unknown): AccountFailure {
	if (!(error instanceof CoffeecAppError)) return 'other';
	switch (error.serverMessage?.trim().toLowerCase()) {
		case 'oldpassword':
			return 'wrong_password';
		case 'password':
			return 'new_password';
		case 'oobcode':
			return 'code';
		default:
			return 'other';
	}
}

// --- Tag ---

/** BitX identifies a key fob by this URL, which the fob also carries as its NDEF record. */
export const TAG_URL_PREFIX = 'https://tags.n-and.tech/v1/tags/';

export function coffeecAppTagUrl(uidHex: string): string {
	return `${TAG_URL_PREFIX}${uidHex}`;
}

/** A tag UID in byte pairs, as printed on the tag: "04 12 34 56". */
export function formatTagUid(uid: string): string {
	return uid.replace(/(..)(?=.)/g, '$1 ');
}

/**
 * A tag as hex with no separators, from its UID (4, 7 or 10 bytes, any separators) or its full
 * tag URL; null when it is neither.
 */
export function normalizeTagUid(raw: string): string | null {
	const trimmed = raw.trim();
	const path = trimmed.startsWith(TAG_URL_PREFIX) ? trimmed.slice(TAG_URL_PREFIX.length) : trimmed;
	const bare = (path.split('/').at(-1) ?? '').replace(/[\s:-]/g, '').toUpperCase();
	return /^(?:[0-9A-F]{8}|[0-9A-F]{14}|[0-9A-F]{20})$/.test(bare) ? bare : null;
}

export type TagFailure = 'invalid' | 'in_use' | 'other';

export function tagFailure(error: unknown): TagFailure {
	if (!(error instanceof CoffeecAppError)) return 'other';
	if (error.code === CoffeecAppError.ExternalIdNotExists) return 'invalid';
	if (error.code === CoffeecAppError.ExternalIdAlreadyAssigned) return 'in_use';
	return 'other';
}
