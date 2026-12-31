/* The library's sign-in page as the email is confirmed elsewhere, with a finger on its buttons or not. */
import { flushSync, mount, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

type Render = (anchor: unknown) => void;
type Press = { variant: string; onclick: () => void };
const drawn = vi.hoisted(() => ({
	buttons: {} as Record<string, { onclick: () => void }>,
	pollLink: vi.fn(),
	requestLink: vi.fn(),
	forgetSentLink: vi.fn(),
	/** Settles as the press a test holds is over. */
	over: Promise.resolve()
}));
const nothing = vi.hoisted(() => () => ({ default: () => ({}) }));
vi.mock('$app/paths', () => ({ resolve: (path: string) => path }));
vi.mock('#lib/data/session.svelte.ts', () => ({
	session: { current: { account: { id: 'a', username: 'student@example.org' } } }
}));
vi.mock('#lib/data/network.svelte.ts', () => ({ network: { online: true } }));
vi.mock('#lib/ui/steady.svelte.ts', () => ({ pressOver: () => drawn.over }));
vi.mock('#lib/ui/leavePage.ts', () => ({ pageLeaver: () => () => {} }));
vi.mock('#lib/ui/Page.svelte', () => ({
	default: (anchor: unknown, { children }: { children: Render }) => (children(anchor), {})
}));
vi.mock('#lib/ui/Button.svelte', () => ({
	default: (_: unknown, props: Press) => ((drawn.buttons[props.variant] = props), {})
}));
vi.mock('#lib/ui/PageHeader.svelte', nothing);
vi.mock('#lib/ui/Banner.svelte', nothing);
vi.mock('#lib/ui/Spinner.svelte', nothing);
vi.mock('./LinkUnanswered.svelte', nothing);
vi.mock('../links.ts', () => ({ homeHref: () => '/library' }));
vi.mock('../account.svelte.ts', () => ({ libraryLinks: { of: () => ({ expired: false }) } }));
vi.mock('../sentLink.ts', () => ({
	readSentLink: () => ({ uuid: 'made-up', email: 'student@example.org', sentAt: Date.now() }),
	keepSentLink: () => {},
	forgetSentLink: drawn.forgetSentLink
}));
vi.mock('../writes.ts', () => ({
	pollLink: drawn.pollLink,
	requestLink: drawn.requestLink,
	linkFailure: () => ({ title: '', body: '' })
}));

const POLL_MS = 4_000;
let page: Document;
let shown: object;
const confirmed = () => page.body.textContent.includes(m.library_login_success());
const pass = async (ms: number) => {
	await vi.advanceTimersByTimeAsync(ms);
	flushSync();
};
/** A press begins; the function given back ends it. */
function press() {
	let lift!: () => void;
	drawn.over = new Promise((resolve) => (lift = resolve));
	return lift;
}

beforeEach(async () => {
	page = stubPage().document as unknown as Document;
	Object.defineProperty(page, 'visibilityState', { value: 'visible' });
	const { default: LoginPage } = await import('./LoginPage.svelte');
	vi.useFakeTimers();
	vi.clearAllMocks();
	drawn.over = Promise.resolve();
	drawn.pollLink.mockResolvedValue(true);
	shown = mount(LoginPage, { target: page.body });
	flushSync();
}, 60_000);
afterEach(async () => {
	await unmount(shown);
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('changes at once where nothing is pressed', async () => {
	await pass(POLL_MS);
	expect(confirmed()).toBe(true);
});

it('keeps its buttons under a finger until the press is over, and asks for nothing more', async () => {
	const lift = press();
	await pass(POLL_MS);
	expect(drawn.forgetSentLink).toHaveBeenCalledWith('a');
	expect(confirmed()).toBe(false);
	drawn.buttons.ghost.onclick();
	drawn.buttons.solid.onclick();
	expect(drawn.requestLink).not.toHaveBeenCalled();
	expect(drawn.pollLink).toHaveBeenCalledOnce();
	lift();
	await pass(0);
	expect(confirmed()).toBe(true);
});

it('says at once to who asked that the email is confirmed', async () => {
	press();
	drawn.buttons.solid.onclick();
	await pass(0);
	expect(confirmed()).toBe(true);
});

it('stays confirmed where another link was being sent just then', async () => {
	let sent!: (uuid: string) => void;
	let linked!: (now: boolean) => void;
	drawn.requestLink.mockReturnValue(new Promise((resolve) => (sent = resolve)));
	drawn.pollLink.mockReturnValue(new Promise((resolve) => (linked = resolve)));
	await pass(POLL_MS);
	drawn.buttons.ghost.onclick();
	linked(true);
	await pass(0);
	sent('made-up-too');
	await pass(0);
	expect(confirmed()).toBe(true);
});
