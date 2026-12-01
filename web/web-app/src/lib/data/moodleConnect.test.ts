import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginAttempt } from '#lib/api/auth/moodleHandoff.ts';
import type { Transport } from '#lib/api/transport.ts';
import type { Account } from './account.ts';
import { readHandoff, samePerson } from './moodleConnect.ts';

const account: Account = {
	id: 'account',
	username: 'm.rossi@campus.unimib.it',
	displayName: "Maria D'Angelo Rossi",
	recordUserId: 'record',
	personId: 1,
	fiscalCode: null,
	careers: [],
	selectedCareerId: 1,
	learning: null,
	createdAt: 0,
	lastUsedAt: 0,
	lastSyncedAt: 0
};

const site = (overrides: Record<string, unknown> = {}) => ({
	sitename: 'e-Learning',
	username: 'm.rossi@campus.unimib.it',
	firstname: 'Maria',
	lastname: 'Rossi',
	fullname: 'Maria Rossi',
	lang: 'it',
	userid: 7,
	siteurl: 'https://elearning.unimib.it',
	userpictureurl: '',
	functions: [],
	...overrides
});

function transport(answer: () => Response): Transport {
	return {
		fetch: () => async () => answer(),
		autologin: async () => undefined,
		moodleSignIn: () => Promise.reject(new Error('The password is never used')),
		moodleHandoff: () => true
	};
}

const signedLink = (passport: string) => {
	const signature = createHash('md5')
		.update(`https://elearning.unimib.it${passport}`)
		.digest('hex');
	return `web+mybicocca://token=${btoa(`${signature}:::${'a'.repeat(32)}:::private`)}`;
};

beforeEach(() => {
	const values = new Map<string, string>();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value),
		removeItem: (key: string) => void values.delete(key)
	});
});
afterEach(() => vi.unstubAllGlobals());

describe('readHandoff', () => {
	it('hands over the tokens of the account that started the attempt', async () => {
		const link = signedLink(beginAttempt(account.id));
		const result = await readHandoff(
			transport(() => Response.json(site())),
			[account],
			link
		);
		expect(result).toMatchObject({
			ok: true,
			handoff: {
				account: { id: 'account' },
				tokens: { privateToken: 'private' },
				learning: { userId: 7 }
			}
		});
	});

	it('rejects a link no attempt of this browser signed, without calling Moodle', async () => {
		beginAttempt(account.id);
		const answer = vi.fn(() => Response.json(site()));
		const result = await readHandoff(transport(answer), [account], signedLink('someone-elses'));
		expect(result).toEqual({ ok: false, failure: { reason: 'invalid_link' } });
		expect(answer).not.toHaveBeenCalled();
	});

	it('asks before connecting someone who does not look like the student', async () => {
		const link = signedLink(beginAttempt(account.id));
		const other = transport(() =>
			Response.json(site({ username: 'l.verdi', fullname: 'Luca Verdi' }))
		);
		expect(await readHandoff(other, [account], link)).toEqual({
			ok: false,
			failure: { reason: 'other_person', name: 'Luca Verdi' }
		});
		expect(await readHandoff(other, [account], link, { acceptOther: true })).toMatchObject({
			ok: true
		});
	});

	it('reports a token Moodle refuses', async () => {
		const link = signedLink(beginAttempt(account.id));
		const refusing = transport(() =>
			Response.json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'x' })
		);
		expect(await readHandoff(refusing, [account], link)).toEqual({
			ok: false,
			failure: { reason: 'refused' }
		});
	});
});

describe('samePerson', () => {
	const user = { userId: 7, username: 'x', fullName: 'x' };

	it('takes the user a previous login found over any name', () => {
		const known = { ...account, learning: { userId: 7 } as Account['learning'] };
		expect(samePerson(known, user)).toBe(true);
		expect(samePerson(known, { ...user, userId: 8, username: account.username })).toBe(false);
	});

	it('else accepts an agreeing username or name', () => {
		expect(samePerson(account, { ...user, username: 'M.Rossi' })).toBe(true);
		expect(samePerson(account, { ...user, fullName: 'ROSSI MARIA D ANGELO' })).toBe(true);
		expect(samePerson(account, user)).toBe(false);
	});
});
