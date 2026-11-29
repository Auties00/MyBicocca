import { CookieJar } from '#lib/api/cookies.ts';
import type { Transport } from '#lib/api/transport.ts';

type FetchFn = ReturnType<Transport['fetch']>;

const COMPASS_BASE = 'https://unibicocca.compasscloud.it';
const REQUIRED_FIELDS = ['nome', 'cognome', 'email', 'password', 'password_confirm', 'captcha'];

export interface CompassSignUpForm {
	action: string;
	hiddenFields: Record<string, string>;
	emailCheckKey: string | null;
}

export type CompassEmailCheck = { ok: true } | { ok: false; message: string };

export type CompassSignUpReply =
	{ kind: 'needs_activation'; email: string } | { kind: 'refused'; reasons: string[] };

export type CompassActivationReply = { ok: true } | { ok: false; message: string };

export class CompassSignUpUnavailableError extends Error {
	override readonly name = 'CompassSignUpUnavailableError';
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

function readAttr(tag: string, name: string): string | null {
	const doubleQuoted = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(tag);
	if (doubleQuoted) return doubleQuoted[1];
	const singleQuoted = new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, 'i').exec(tag);
	if (singleQuoted) return singleQuoted[1];
	const bare = new RegExp(`\\b${name}\\s*=\\s*([^\\s>]+)`, 'i').exec(tag);
	return bare ? bare[1] : null;
}

export function parseSignUpForm(html: string): CompassSignUpForm {
	const formMatch =
		/<form\b([^>]*\bclass\s*=\s*["'][^"']*\bregistration_form\b[^"']*["'][^>]*)>([\s\S]*?)<\/form>/i.exec(
			html
		);
	if (!formMatch) throw new CompassSignUpUnavailableError('No registration form on the page.');
	const attrs = formMatch[1];
	const inner = formMatch[2];
	const action = readAttr(attrs, 'action') ?? '';
	if (!action.includes('/area-riservata/registration')) {
		throw new CompassSignUpUnavailableError(`Unexpected sign-up action: ${action}`);
	}
	const hiddenFields: Record<string, string> = {};
	const names = new Set<string>();
	for (const inputMatch of inner.matchAll(/<input\b[^>]*>/gi)) {
		const tag = inputMatch[0];
		const fieldName = readAttr(tag, 'name');
		if (!fieldName) continue;
		names.add(fieldName);
		if ((readAttr(tag, 'type') ?? '').toLowerCase() === 'hidden') {
			hiddenFields[fieldName] = readAttr(tag, 'value') ?? '';
		}
	}
	const missing = REQUIRED_FIELDS.filter((field) => !names.has(field));
	if (missing.length) {
		throw new CompassSignUpUnavailableError(
			`Registration form missing fields: ${missing.join(', ')}`
		);
	}
	const keyMatch = /check_email'\s*,\s*\{\s*email\s*:\s*email\s*,\s*v\s*:\s*'([^']+)'/.exec(html);
	return {
		action,
		hiddenFields,
		emailCheckKey: keyMatch?.[1] ?? null
	};
}

export function parseEmailCheck(body: string): CompassEmailCheck {
	let parsed: Record<string, unknown>;
	try {
		parsed = JSON.parse(body) as Record<string, unknown>;
	} catch {
		throw new CompassSignUpUnavailableError('Email check did not return JSON.');
	}
	if (parsed.status === 'success') return { ok: true };
	const raw = typeof parsed.messaggio === 'string' ? parsed.messaggio : '';
	return { ok: false, message: decodeHtmlText(raw) };
}

export function parseSubmitReply(html: string): CompassSignUpReply {
	const activationMatch =
		/<form\b[^>]*action\s*=\s*["'][^"']*convalida_immediata[^"']*["'][^>]*>([\s\S]*?)<\/form>/i.exec(
			html
		);
	if (activationMatch) {
		for (const inputMatch of activationMatch[1].matchAll(/<input\b[^>]*>/gi)) {
			if (readAttr(inputMatch[0], 'name') === 'username') {
				return { kind: 'needs_activation', email: readAttr(inputMatch[0], 'value') ?? '' };
			}
		}
		return { kind: 'needs_activation', email: '' };
	}
	if (!/<form\b[^>]*\bregistration_form\b/i.test(html)) {
		throw new CompassSignUpUnavailableError('Reply is neither the form nor activation.');
	}
	const avvisiMatch =
		/<[^>]*\bclass\s*=\s*["'][^"']*\bavvisi\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(html);
	const rawNotice = avvisiMatch?.[1] ?? '';
	const reasons = rawNotice
		.split(/<br\s*\/?>/gi)
		.map((line) => decodeHtmlText(line))
		.filter((line) => line.startsWith('-'))
		.map((line) => line.slice(1).trim())
		.filter(Boolean);
	return { kind: 'refused', reasons };
}

export function parseActivationReply(html: string): CompassActivationReply {
	const headlineMatch =
		/<p\b[^>]*\bclass\s*=\s*["'][^"']*\benfasi\b[^"']*["'][^>]*>([\s\S]*?)<\/p>(?:\s*<p\b[^>]*>([\s\S]*?)<\/p>)?/i.exec(
			html
		);
	const headline = decodeHtmlText(headlineMatch?.[1] ?? '');
	const upper = headline.toUpperCase();
	if (upper.includes('ATTIVATO')) return { ok: true };
	if (upper.includes('ERRORE')) {
		const detail = decodeHtmlText(headlineMatch?.[2] ?? '');
		return { ok: false, message: detail || headline };
	}
	throw new CompassSignUpUnavailableError('Unexpected activation response.');
}

async function resolveSignUpFetch(): Promise<FetchFn> {
	const jar = new CookieJar();
	if (__DEMO__) {
		const { demoTransport } = await import('#lib/demo/transport.ts');
		return demoTransport.fetch({ jar, redirect: 'follow', timeoutMs: 30_000 });
	}
	const { liveTransport } = await import('#lib/api/transport.ts');
	return liveTransport.fetch({ jar, redirect: 'follow', timeoutMs: 30_000 });
}

function resolveCompassUrl(pathOrUrl: string): string {
	if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) return pathOrUrl;
	return `${COMPASS_BASE}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
}

export class CompassSignUpSession {
	#fetchPromise: Promise<FetchFn> | null = null;
	#form: CompassSignUpForm | null = null;

	constructor(fetchFn?: FetchFn) {
		if (fetchFn) this.#fetchPromise = Promise.resolve(fetchFn);
	}

	async #fetcher(): Promise<FetchFn> {
		this.#fetchPromise ??= resolveSignUpFetch();
		return this.#fetchPromise;
	}

	async start(): Promise<CompassSignUpForm> {
		const send = await this.#fetcher();
		await send(`${COMPASS_BASE}/api/apps/v1/mylunch/auth/getToken`);
		const res = await send(`${COMPASS_BASE}/area-riservata/register`);
		if (!res.ok) throw new CompassSignUpUnavailableError(`Compass answered ${res.status}.`);
		const html = await res.text();
		this.#form = parseSignUpForm(html);
		return this.#form;
	}

	async captchaUrl(): Promise<string> {
		const send = await this.#fetcher();
		const res = await send(`${COMPASS_BASE}/api/utilities/captcha?${Date.now()}`);
		const type = res.headers.get('content-type') ?? '';
		if (!res.ok || !type.startsWith('image/')) {
			throw new CompassSignUpUnavailableError('Captcha image is not available.');
		}
		const blob = await res.blob();
		return URL.createObjectURL(blob);
	}

	async checkEmail(email: string): Promise<CompassEmailCheck | null> {
		if (!this.#form?.emailCheckKey) return null;
		const send = await this.#fetcher();
		const res = await send(`${COMPASS_BASE}/area-riservata/check_email`, {
			method: 'POST',
			headers: {
				'content-type': 'application/x-www-form-urlencoded;charset=UTF-8',
				'x-requested-with': 'XMLHttpRequest'
			},
			body: new URLSearchParams({
				email: email.trim(),
				v: this.#form.emailCheckKey
			})
		});
		if (!res.ok) return null;
		return parseEmailCheck(await res.text());
	}

	async submit(input: {
		firstName: string;
		lastName: string;
		email: string;
		password: string;
		passwordConfirm: string;
		captcha: string;
	}): Promise<CompassSignUpReply> {
		if (!this.#form)
			throw new CompassSignUpUnavailableError('Sign-up session was not initialized.');
		const send = await this.#fetcher();
		const params = new URLSearchParams();
		for (const [k, v] of Object.entries(this.#form.hiddenFields)) params.set(k, v);
		params.set('nome', input.firstName.trim());
		params.set('cognome', input.lastName.trim());
		params.set('email', input.email.trim());
		params.set('password', input.password);
		params.set('password_confirm', input.passwordConfirm);
		params.set('captcha', input.captcha.trim());
		params.set('privacy', '1');
		params.set('registrati', '');

		const res = await send(resolveCompassUrl(this.#form.action), {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
			body: params
		});
		if (!res.ok) throw new CompassSignUpUnavailableError(`Compass answered ${res.status}.`);
		return parseSubmitReply(await res.text());
	}

	async activate(email: string, code: string): Promise<CompassActivationReply> {
		const send = await this.#fetcher();
		const res = await send(`${COMPASS_BASE}/area_riservata/convalida_immediata`, {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
			body: new URLSearchParams({
				username: email.trim(),
				codice_attivazione: code.trim(),
				invia: ''
			})
		});
		if (!res.ok) throw new CompassSignUpUnavailableError(`Compass answered ${res.status}.`);
		return parseActivationReply(await res.text());
	}
}
