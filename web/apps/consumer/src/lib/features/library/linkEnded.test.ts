/*
 * When the library's link counts as ended (account.svelte.ts, by the rule of refusal.ts), over the real vault
 * and locks on storage in memory. Affluences' answers are made up.
 */
import type { AffluencesAccountAuth, AffluencesApi } from '@mybicocca/data-api/affluences';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { memoryLocks, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';

vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb()
}));
/** A press a test holds, and what waits for its end. */
const press = vi.hoisted(() => ({ under: false, waiting: new Map<object, () => void>() }));
vi.mock('#lib/ui/steady.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/ui/steady.svelte.ts')>()),
	steadily: <T>(show: (value: T) => void) => ({
		tell: (value: T) => (press.under ? press.waiting.set(show, () => show(value)) : show(value)),
		drop: () => press.waiting.delete(show)
	})
}));
function lift() {
	press.under = false;
	for (const show of press.waiting.values()) show();
	press.waiting.clear();
}

const EMAIL = 'student@example.org';
const account = { id: 'a' };
const auth = { apiKey: 'made-up-key', authToken: 'made-up-token' } as AffluencesAccountAuth;
/** This tab's modules: its errors are of its own classes. */
let refusal: (status: number) => Error;
let unreached: () => Error;
let vault: typeof import('#lib/data/vault.ts').vault;
const api = {
	account: { getMyReservations: vi.fn(), requestEmailValidation: vi.fn(), checkIn: vi.fn() },
	sites: { getChildren: vi.fn() }
};
const affluences = api as unknown as AffluencesApi;
const stored = () => vault.get<Record<string, unknown>>('acct/a/library');

async function tab() {
	const { libraryLinks } = await import('./account.svelte.ts');
	libraryLinks.of(account);
	await vi.waitFor(() => expect(libraryLinks.of(account)).toBeDefined());
	return libraryLinks;
}

/** Another tab: modules of its own over the shared storage and locks. */
function another() {
	vi.resetModules();
	return tab();
}

/* Read from disk once, outside any test's own time. */
beforeAll(() => Promise.all([import('./account.svelte.ts'), import('./writes.ts')]), 60_000);

beforeEach(async () => {
	resetMemoryStorage();
	lift();
	vi.resetModules();
	({ vault } = await import('#lib/data/vault.ts'));
	const { AffluencesError } = await import('@mybicocca/data-api/affluences');
	const { ApiFailure } = await import('@mybicocca/data-api/runtime');
	const { NetworkError } = await import('#lib/api/errors.ts');
	refusal = (status) => new AffluencesError(new ApiFailure(status, undefined, 'x'));
	unreached = () => new NetworkError('made up');
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	for (const group of Object.values(api)) for (const mock of Object.values(group)) mock.mockReset();
	api.sites.getChildren.mockResolvedValue([]);
	await vault.set('library/live', { deviceId: 'made-up', apiKey: 'made-up-key' });
	await vault.set('acct/a/library', { email: EMAIL, authToken: 'made-up-token', expired: false });
});

describe("the library's link", () => {
	it('ends once refused twice with Affluences up in between, and keeps what it had', async () => {
		api.account.getMyReservations.mockRejectedValue(refusal(401));
		const links = await tab();
		expect(await links.checkToken(account, affluences, auth)).toBe('ended');
		expect(api.account.getMyReservations).toHaveBeenCalledTimes(2);
		expect(api.sites.getChildren).toHaveBeenCalledOnce();
		expect(await stored()).toMatchObject({
			email: EMAIL,
			authToken: 'made-up-token',
			expired: true
		});
		expect(links.of(account)).toMatchObject({ email: EMAIL, auth: undefined, expired: true });
		// Never sent again, nor from another tab.
		expect(await (await another()).checkToken(account, affluences, auth)).toBe('ended');
		expect(api.account.getMyReservations).toHaveBeenCalledTimes(2);
	});

	it('is said to have ended only once no press is under way, however late that began', async () => {
		api.account.getMyReservations.mockRejectedValue(refusal(401));
		const links = await tab();
		press.under = true;
		expect(await links.checkToken(account, affluences, auth)).toBe('ended');
		expect(await stored()).toMatchObject({ expired: true });
		expect(links.of(account)).toMatchObject({ expired: false });
		lift();
		expect(links.of(account)).toMatchObject({ auth: undefined, expired: true });
	});

	it('is on the page at once where the student unlinks it, whatever waits', async () => {
		api.account.getMyReservations.mockRejectedValue(refusal(401));
		const links = await tab();
		press.under = true;
		await links.checkToken(account, affluences, auth);
		await links.unlink(account);
		expect(links.of(account)).toMatchObject({ email: null, expired: false });
		lift();
		expect(links.of(account)).toMatchObject({ email: null, expired: false });
	});

	it.each([
		['down', () => refusal(503)],
		['not reached', () => unreached()]
	])('stays while Affluences is %s, asked once a minute at most', async (_, health) => {
		api.account.getMyReservations.mockRejectedValue(refusal(401));
		api.sites.getChildren.mockRejectedValue(health());
		const links = await tab();
		for (let i = 0; i < 3; i++) {
			expect(await links.checkToken(account, affluences, auth)).toBe('unclear');
		}
		expect(api.account.getMyReservations).toHaveBeenCalledOnce();
		expect(links.of(account)).toMatchObject({ expired: false });
		expect(links.of(account)?.auth).toBeDefined();
	});

	it.each([
		['works the second time', () => refusal(401), 'works'],
		['is not refused but unanswered', () => unreached(), 'unclear']
	])('stays when it %s', async (_, failure, state) => {
		api.account.getMyReservations.mockRejectedValueOnce(failure());
		api.account.getMyReservations.mockResolvedValue({ results: [] });
		const links = await tab();
		expect(await links.checkToken(account, affluences, auth)).toBe(state);
		expect(links.of(account)?.expired).toBe(false);
	});

	it('is read again, not ended, when another tab linked it anew', async () => {
		const here = await tab();
		const there = await another();
		await there.link(account, EMAIL, 'made-up-new');
		expect(await here.checkToken(account, affluences, auth)).toBe('unclear');
		expect(api.account.getMyReservations).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(here.of(account)?.auth?.authToken).toBe('made-up-new'));
	});

	it('is the one another tab linked during a press that kept the first from the page', async () => {
		const there = await tab();
		vi.resetModules();
		const { libraryLinks: here } = await import('./account.svelte.ts');
		press.under = true;
		await here.ask(account);
		await there.link(account, EMAIL, 'made-up-new');
		// Past the word from the other tab, which nothing here tells of.
		await new Promise((resolve) => setTimeout(resolve, 100));
		lift();
		await vi.waitFor(() => expect(here.of(account)?.auth?.authToken).toBe('made-up-new'));
	});

	it.each([
		['linked again', { email: EMAIL, authToken: 'made-up-new', expired: false }],
		['signed out of', undefined]
	])('leaves what stands when the account is %s during the check', async (_, meanwhile) => {
		const links = await tab();
		api.account.getMyReservations.mockRejectedValue(refusal(401));
		api.sites.getChildren.mockImplementation(async () => {
			if (meanwhile) await links.link(account, meanwhile.email, meanwhile.authToken);
			else await vault.deletePrefix('acct/a/');
			return [];
		});
		expect(await links.checkToken(account, affluences, auth)).toBe('unclear');
		expect(await stored()).toEqual(meanwhile);
	});

	it('works again with nothing left of the refusal once the email is verified anew', async () => {
		api.account.getMyReservations.mockRejectedValue(refusal(401));
		const links = await tab();
		await links.checkToken(account, affluences, auth);
		await links.link(account, EMAIL, 'made-up-new');
		expect(await stored()).toEqual({ email: EMAIL, authToken: 'made-up-new', expired: false });
		expect(links.of(account)?.auth?.authToken).toBe('made-up-new');
	});

	it('asks for the email again with a new device key where the old one is refused, once', async () => {
		await tab();
		const { requestLink } = await import('./writes.ts');
		const scope = { account, api: { affluences } } as unknown as SessionScope;
		api.account.checkIn.mockResolvedValue({ apiKey: 'made-up-key-2' });
		api.account.requestEmailValidation
			.mockRejectedValueOnce(refusal(401))
			.mockResolvedValueOnce({ requestUuid: 'u' });
		expect(await requestLink(scope, EMAIL)).toBe('u');
		expect(api.account.checkIn).toHaveBeenCalledOnce();
		expect(api.account.checkIn.mock.lastCall![0]).toMatchObject({ deviceId: 'made-up' });
		expect(api.account.requestEmailValidation.mock.lastCall![1]).toMatchObject({
			apiKey: 'made-up-key-2'
		});
		api.account.requestEmailValidation.mockReset().mockRejectedValue(refusal(401));
		await expect(requestLink(scope, EMAIL)).rejects.toThrow();
		expect(api.account.requestEmailValidation).toHaveBeenCalledTimes(2);
	});
});
