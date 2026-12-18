import type { CoffeecAppCreditCard, CoffeecAppWallet } from '@mybicocca/data-api/coffeecapp';
import type { ExternalHref } from '#lib/ui/types.ts';

/** A checkout link from the server, kept only when it is https. */
export function checkoutHref(uri: string | null): ExternalHref | undefined {
	return uri && /^https:\/\//i.test(uri) ? (uri as ExternalHref) : undefined;
}

/** Top-up amounts offered as chips, in euros. */
export const TOP_UP_AMOUNTS = [5, 10, 20, 50] as const;

/** Formats milli-euros, the unit BitX counts in, as a euro amount. */
export function formatMilliEuros(milliEuros: number, locale: string): string {
	return new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR' }).format(
		milliEuros / 1000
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

/** The wallet a top-up goes to: the main (non-private) one, else the first. */
export function topUpWalletId(wallet: CoffeecAppWallet | null): string | null {
	const wallets = wallet?.subWallets ?? [];
	return (wallets.find((sub) => !sub.isPrivate) ?? wallets[0])?.id ?? null;
}

/** "Visa •••• 4242", from whichever of the card's fields the server filled. */
export function cardLabel(card: CoffeecAppCreditCard): string {
	const brand = card.brand ?? card.circuit ?? card.type ?? '';
	const last4 = card.last4 ?? card.pan?.replace(/\D/g, '').slice(-4) ?? '';
	return [brand, last4 ? `•••• ${last4}` : (card.info ?? '')].filter(Boolean).join(' ');
}

export function cardExpiry(card: CoffeecAppCreditCard): string | null {
	return card.expiry ?? card.expDate ?? card.expiration ?? null;
}

/** An Italian number written as the user typed it, in the E.164 form the sign-in needs. */
export function toE164(raw: string): string {
	const digits = raw.replace(/[^\d+]/g, '');
	if (digits.startsWith('+')) return digits;
	if (digits.startsWith('00')) return `+${digits.slice(2)}`;
	return `+39${digits}`;
}

/** A tag UID in byte pairs, as printed on the tag: "04 12 34 56". */
export function formatTagUid(uid: string): string {
	return uid.replace(/(..)(?=.)/g, '$1 ');
}

/** A tag UID as hex with no separators, as BitX stores it; null when it isn't one. */
export function normalizeTagUid(raw: string): string | null {
	const hex = raw.replace(/[\s:-]/g, '').toUpperCase();
	return /^[0-9A-F]{8,20}$/.test(hex) && hex.length % 2 === 0 ? hex : null;
}
