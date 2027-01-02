import { CookieJar } from '#lib/api/cookies.ts';
import type { Transport } from '#lib/api/transport.ts';

type FetchFn = ReturnType<Transport['fetch']>;

const COMPASS_BASE = 'https://unibicocca.compasscloud.it';

export type MensaPasswordResetReply =
	| { kind: 'sent'; message?: string }
	| { kind: 'invalid_email'; message: string }
	| { kind: 'unknown_account'; message: string }
	| { kind: 'captcha_invalid'; message: string }
	| { kind: 'disabled'; message: string }
	| { kind: 'too_many_tries' }
	| { kind: 'server_error'; message: string };

export class CompassPasswordResetUnavailableError extends Error {
	override readonly name = 'CompassPasswordResetUnavailableError';
}

/** Address a reset was last sent to; in memory only, consumed by its next sign-in. */
let pendingResetEmail: string | null = null;

export function recordPendingPasswordReset(email: string): void {
	const trimmed = email.trim();
	pendingResetEmail = trimmed || null;
}

export function consumePendingPasswordReset(email: string): boolean {
	if (!pendingResetEmail) return false;
	if (pendingResetEmail.toLowerCase() !== email.trim().toLowerCase()) return false;
	pendingResetEmail = null;
	return true;
}

function decodeHtmlText(raw: string): string {
	return raw
		.replace(/<br\s*\/?>/gi, '\n')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&nbsp;/gi, ' ')
		.replace(/&amp;/gi, '&')
		.replace(/&quot;/gi, '"')
		.replace(/&#0*39;|&apos;/gi, "'")
		.replace(/&agrave;/gi, 'à')
		.replace(/&egrave;/gi, 'è')
		.replace(/&eacute;/gi, 'é')
		.replace(/&igrave;/gi, 'ì')
		.replace(/&ograve;/gi, 'ò')
		.replace(/&ugrave;/gi, 'ù')
		.replace(/[ \t]+/g, ' ')
		.trim();
}

function extractHtmlNotice(html: string): string | null {
	if (!html.includes('<')) return null;
	const match =
		/<[^>]*\bclass\s*=\s*["'][^"']*(?:\bavvisi\b|\balert-danger\b)[^"']*["'][^>]*>([\s\S]*?)<\/[a-z]+>/i.exec(
			html
		);
	if (!match) return null;
	const text = decodeHtmlText(match[1]);
	return text || null;
}

function classifyError(message: string): MensaPasswordResetReply {
	const lower = message.toLowerCase();
	if (lower.includes('captcha')) {
		return { kind: 'captcha_invalid', message };
	}
	if (lower.includes('non abilitat') || lower.includes('disabled')) {
		return { kind: 'disabled', message };
	}
	if (
		lower.includes('non trovat') ||
		lower.includes('non esiste') ||
		lower.includes('inesistent') ||
		lower.includes('nessun account') ||
		lower.includes('nessun utente') ||
		lower.includes('not found')
	) {
		return { kind: 'unknown_account', message };
	}
	if (
		(lower.includes('mail') &&
			(lower.includes('non è valida') ||
				lower.includes('non valida') ||
				lower.includes('non è stato impostato') ||
				lower.includes('invalid'))) ||
		lower.includes('tutti i campi sono obbligatori')
	) {
		return { kind: 'invalid_email', message };
	}
	return { kind: 'server_error', message };
}

export function parsePasswordResetReply(statusCode: number, body: string): MensaPasswordResetReply {
	if (statusCode === 429) return { kind: 'too_many_tries' };
	const trimmed = body.trim();
	let parsed: Record<string, unknown> | null = null;
	try {
		const candidate = JSON.parse(trimmed);
		if (candidate && typeof candidate === 'object' && !Array.isArray(candidate)) {
			parsed = candidate as Record<string, unknown>;
		}
	} catch {
		parsed = null;
	}

	if (!parsed) {
		const htmlNotice = extractHtmlNotice(trimmed);
		if (htmlNotice) return classifyError(htmlNotice);
		throw new CompassPasswordResetUnavailableError(
			`Unexpected non-JSON reply (HTTP ${statusCode})`
		);
	}

	const status = typeof parsed.status === 'string' ? parsed.status.toLowerCase() : undefined;
	const rawMessage =
		typeof parsed.messaggio === 'string'
			? parsed.messaggio
			: typeof parsed.message === 'string'
				? parsed.message
				: undefined;
	const cleanMessage = rawMessage ? decodeHtmlText(rawMessage) || undefined : undefined;

	if (statusCode >= 200 && statusCode < 300 && status === 'success') {
		return { kind: 'sent', message: cleanMessage };
	}
	if (cleanMessage) {
		return classifyError(cleanMessage);
	}
	throw new CompassPasswordResetUnavailableError(
		`Compass answered HTTP ${statusCode} without a status message`
	);
}

async function resolveResetFetch(): Promise<FetchFn> {
	const jar = new CookieJar();
	if (__DEMO__) {
		const { demoTransport } = await import('#lib/demo/transport.ts');
		return demoTransport.fetch({ jar, redirect: 'follow', timeoutMs: 30_000 });
	}
	const { liveTransport } = await import('#lib/api/transport.ts');
	return liveTransport.fetch({ jar, redirect: 'follow', timeoutMs: 30_000 });
}

/**
 * Opens a fresh Compass app session and submits a password-reset request for `email`.
 */
export async function requestMensaPasswordReset(email: string): Promise<MensaPasswordResetReply> {
	const trimmed = email.trim();
	const fetch = await resolveResetFetch();
	await fetch(`${COMPASS_BASE}/api/apps/v1/mylunch/auth/getToken`);
	const body = new URLSearchParams({
		username_dimenticato: '1',
		username: '',
		email: trimmed
	});
	const res = await fetch(`${COMPASS_BASE}/api/auth/v1/common/resetPassword`, {
		method: 'POST',
		headers: {
			'content-type': 'application/x-www-form-urlencoded',
			'x-requested-with': 'XMLHttpRequest'
		},
		body: body.toString()
	});
	const reply = parsePasswordResetReply(res.status, await res.text());
	if (reply.kind === 'sent') {
		recordPendingPasswordReset(trimmed);
	}
	return reply;
}
