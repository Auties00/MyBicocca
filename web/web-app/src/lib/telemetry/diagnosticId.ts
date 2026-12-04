/** Crockford's base32: no I, L, O or U, so a support code read aloud can't be misheard. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** How many characters a diagnostic id has: 50 random bits. */
export const DIAGNOSTIC_ID_LENGTH = 10;

/**
 * A new random diagnostic id, the same shape as Android's: it identifies an install, never a
 * person, and nothing about the user goes into it.
 */
export function newDiagnosticId(random: (bytes: Uint8Array<ArrayBuffer>) => void = fill): string {
	const bytes = new Uint8Array(DIAGNOSTIC_ID_LENGTH);
	random(bytes);
	let id = '';
	for (const byte of bytes) id += ALPHABET[byte & 31];
	return id;
}

/** `id` as the support code the user reads out: two groups of five, `ABCDE-12345`. */
export function supportCode(id: string): string {
	return `${id.slice(0, 5)}-${id.slice(5)}`;
}

function fill(bytes: Uint8Array<ArrayBuffer>): void {
	crypto.getRandomValues(bytes);
}
