import { beforeEach, expect, it, vi } from 'vitest';

const around = vi.hoisted(() => ({
	appLock: { locked: false },
	session: { activeId: 'me', events: [] as { type: string; accountId: string }[] }
}));
vi.mock('#lib/features/settings/lock/appLock.svelte.ts', () => ({ appLock: around.appLock }));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: around.session }));

const { OpenAnnouncement } = await import('./announcement.svelte.ts');

const kept = new Map<string, string>();
let shown: unknown;
const send = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ announcement: shown }))));

beforeEach(() => {
	vi.useFakeTimers({ now: 1_000_000_000_000 });
	around.appLock.locked = false;
	around.session.events = [];
	shown = { id: '1', title: 'Hello', html: '<p>Hi</p>' };
	kept.clear();
	send.mockClear();
	vi.stubGlobal('fetch', send);
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => void kept.set(key, value)
	});
});

it('opens until it is closed, and not again on the next visit', async () => {
	const first = new OpenAnnouncement();
	expect(first.open).toBe(false);
	await first.look();
	expect(first.open).toBe(true);
	first.close();
	expect(first.open).toBe(false);
	expect(first.current?.title).toBe('Hello');

	const second = new OpenAnnouncement();
	await second.look();
	expect(second.open).toBe(false);
});

it('waits for the lock screen and for an expired sign-in, without counting as read', async () => {
	around.appLock.locked = true;
	const locked = new OpenAnnouncement();
	await locked.look();
	expect(locked.open).toBe(false);

	around.appLock.locked = false;
	around.session.events = [{ type: 'reauth_required', accountId: 'me' }];
	const expired = new OpenAnnouncement();
	await expired.look();
	expect(expired.open).toBe(false);

	around.session.events = [{ type: 'reauth_required', accountId: 'someone else' }];
	const free = new OpenAnnouncement();
	await free.look();
	expect(free.open).toBe(true);
});

it('asks again after half an hour, or at once if there was no answer', async () => {
	const announcement = new OpenAnnouncement();
	await announcement.look();
	await announcement.look();
	expect(send).toHaveBeenCalledTimes(1);
	announcement.close();

	vi.advanceTimersByTime(31 * 60_000);
	shown = { id: '2', title: 'Another', html: '<p>Hi</p>' };
	await announcement.look();
	expect(announcement.open).toBe(true);

	vi.advanceTimersByTime(31 * 60_000);
	shown = null;
	await announcement.look();
	expect(announcement.open).toBe(false);
	expect(kept.get('mybicocca:announcements-read')).toBe('["1"]');

	vi.advanceTimersByTime(31 * 60_000);
	send.mockImplementationOnce(() => Promise.reject(new TypeError('offline')));
	await announcement.look();
	await announcement.look();
	expect(send).toHaveBeenCalledTimes(5);
});
