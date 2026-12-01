import {
	MoodleTokenAuth,
	createMoodleApi,
	type MoodleSiteInfo
} from '@mybicocca/data-api/elearning';
import { attemptFor, readLink, type HandoffAttempt } from '#lib/api/auth/moodleHandoff.ts';
import type { MoodleTokens } from '#lib/api/auth/moodleLogin.ts';
import type { Transport } from '#lib/api/transport.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { learningIdentity, type Account, type LearningIdentity } from './account.ts';
import { toDataError } from './errors.ts';

/**
 * Why a link didn't connect e-learning. `invalid_link`: not the answer to a pending attempt.
 * `refused`: Moodle rejected its token.
 */
export type ConnectFailure =
	| { reason: 'invalid_link' | 'refused' | 'no_connection' | 'timeout' | 'unknown' }
	/** E-learning is signed in as someone who doesn't look like the account's student. */
	| { reason: 'other_person'; name: string };

/** A checked link: whose it is, and what to keep of it. */
export interface Handoff {
	account: Account;
	attempt: HandoffAttempt;
	tokens: MoodleTokens;
	learning: LearningIdentity;
}

/**
 * Checks a link against the attempts this browser awaits, then asks Moodle whose its token is. A
 * browser left signed into e-learning by someone else answers with their token, so a person who
 * doesn't match the account is reported unless `acceptOther` says the student confirmed it.
 */
export async function readHandoff(
	transport: Transport,
	accounts: readonly Account[],
	link: string,
	{ acceptOther = false } = {}
): Promise<{ ok: true; handoff: Handoff } | { ok: false; failure: ConnectFailure }> {
	const fail = (failure: ConnectFailure) => ({ ok: false as const, failure });
	const read = readLink(link);
	const attempt = read && attemptFor(read.signature);
	const account = accounts.find((item) => item.id === attempt?.accountId);
	if (read === undefined || attempt === undefined || account === undefined) {
		return fail({ reason: 'invalid_link' });
	}
	let site: MoodleSiteInfo;
	try {
		const api = createMoodleApi(
			{ fetch: transport.fetch({ timeoutMs: 30_000 }) },
			getLocale() === 'it' ? 'it' : 'en'
		);
		site = await api.site.getSiteInfo(new MoodleTokenAuth(read.tokens.wsToken));
	} catch (error) {
		const { kind } = toDataError(error);
		if (kind === 'auth') return fail({ reason: 'refused' });
		if (kind === 'timeout') return fail({ reason: 'timeout' });
		if (kind === 'offline' || kind === 'network') return fail({ reason: 'no_connection' });
		return fail({ reason: 'unknown' });
	}
	if (!acceptOther && !samePerson(account, site)) {
		return fail({ reason: 'other_person', name: site.fullName });
	}
	return {
		ok: true,
		handoff: { account, attempt, tokens: read.tokens, learning: learningIdentity(site) }
	};
}

/**
 * Whether Moodle's user is the account's student: the user a previous login found, else a username
 * or a name that agrees. Either is enough, since neither system promises to write them alike.
 */
export function samePerson(
	account: Pick<Account, 'username' | 'displayName' | 'learning'>,
	site: Pick<MoodleSiteInfo, 'userId' | 'username' | 'fullName'>
): boolean {
	if (account.learning !== null) return account.learning.userId === site.userId;
	return (
		mailbox(site.username) === mailbox(account.username) ||
		words(site.fullName) === words(account.displayName)
	);
}

function mailbox(address: string): string {
	return address.trim().toLowerCase().split('@')[0];
}

/** A name's words, without accents, case or order. */
function words(name: string): string {
	return name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.split(/[^\p{L}]+/u)
		.filter(Boolean)
		.sort()
		.join(' ');
}
