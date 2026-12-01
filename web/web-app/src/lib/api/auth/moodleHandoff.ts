import { md5 } from './md5.ts';
import type { MoodleTokens } from './moodleLogin.ts';

/*
 * Connecting e-learning without the password: Moodle's own mobile launch page signs the student in
 * on the university's pages and answers with a link of our scheme, which the browser hands back to
 * the app. Anyone can open such a link, so each one must carry the signature of an attempt this
 * browser started.
 */

/** `web+` is the prefix browsers require of a scheme a page registers. */
export const HANDOFF_SCHEME = 'web+mybicocca';

/** The window e-learning opens in. */
export const HANDOFF_WINDOW = 'mybicocca-moodle';

/** Moodle's `wwwroot`, as it signs it: no trailing slash. */
const SITE = 'https://elearning.unimib.it';
const STORAGE_KEY = 'mybicocca:moodle-handoff';
/** As long as Moodle keeps a launch pending. */
const ATTEMPT_TTL_MS = 15 * 60_000;
const MAX_ATTEMPTS = 5;

/** A sign-in this browser sent to e-learning and still awaits. */
export interface HandoffAttempt {
	passport: string;
	accountId: string;
	createdAt: number;
}

/** What a link e-learning answered with carries. */
export interface HandoffLink {
	signature: string;
	tokens: MoodleTokens;
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Whether this browser can bring e-learning's answer back by itself. Phones can't: iOS has no
 * protocol handlers, nor does Chrome for Android.
 */
export function supportsHandoff(
	browser: { registerProtocolHandler?: unknown; userAgent: string } = navigator
): boolean {
	return (
		typeof browser.registerProtocolHandler === 'function' &&
		!/Android|iPhone|iPad|iPod|Mobile/.test(browser.userAgent)
	);
}

/** Records a new attempt for the account and returns its passport. */
export function beginAttempt(
	accountId: string,
	store: Store = localStorage,
	now = Date.now()
): string {
	const passport = crypto.randomUUID();
	const attempts = [...pending(store, now), { passport, accountId, createdAt: now }];
	store.setItem(STORAGE_KEY, JSON.stringify(attempts.slice(-MAX_ATTEMPTS)));
	return passport;
}

/** The pending attempt that `signature` answers, if any. */
export function attemptFor(
	signature: string,
	store: Store = localStorage,
	now = Date.now()
): HandoffAttempt | undefined {
	return pending(store, now).find((attempt) => md5(SITE + attempt.passport) === signature);
}

/** Forgets an answered attempt, so its link works only once. */
export function endAttempt(passport: string, store: Store = localStorage, now = Date.now()): void {
	const rest = pending(store, now).filter((attempt) => attempt.passport !== passport);
	if (rest.length === 0) store.removeItem(STORAGE_KEY);
	else store.setItem(STORAGE_KEY, JSON.stringify(rest));
}

/**
 * Moodle's launch page for an attempt. `confirmed` makes it show the link as well as follow it, for
 * the student to copy when the browser doesn't bring it back.
 */
export function launchUrl(passport: string, { confirmed = false } = {}): string {
	const url = new URL(`${SITE}/admin/tool/mobile/launch.php`);
	url.search = new URLSearchParams({
		service: 'moodle_mobile_app',
		passport,
		urlscheme: HANDOFF_SCHEME,
		...(confirmed ? { confirmed: '1' } : {})
	}).toString();
	return url.href;
}

/**
 * Reads `scheme://token=BASE64`, whose payload is `SIGNATURE:::TOKEN[:::PRIVATE]`, whatever the
 * scheme and whether or not it arrives percent-encoded.
 */
export function readLink(link: string): HandoffLink | undefined {
	try {
		const trimmed = link.trim();
		const text = trimmed.includes('%') ? decodeURIComponent(trimmed) : trimmed;
		const start = text.indexOf('token=');
		if (start === -1) return undefined;
		const [signature, wsToken, privateToken] = atob(text.slice(start + 'token='.length)).split(
			':::'
		);
		if (!signature || !wsToken) return undefined;
		return { signature, tokens: { wsToken, privateToken: privateToken?.trim() || null } };
	} catch {
		return undefined;
	}
}

function pending(store: Store, now: number): HandoffAttempt[] {
	try {
		const value: unknown = JSON.parse(store.getItem(STORAGE_KEY) ?? '[]');
		return Array.isArray(value)
			? (value as HandoffAttempt[]).filter((attempt) => now - attempt.createdAt < ATTEMPT_TTL_MS)
			: [];
	} catch {
		return [];
	}
}
