import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

const dialog = vi.hoisted(() => ({
	props: {} as { open: boolean; footer: (anchor: unknown) => void }
}));
const ownPress = vi.hoisted(() => vi.fn());
vi.mock('#lib/ui/ownPress.ts', () => ({ ownPress }));
const session = vi.hoisted(() => ({
	view: { kind: 'online', transactionId: 'tx-1', status: 'open' },
	busy: false,
	reopen: vi.fn(),
	resume: vi.fn(() => false),
	recall: vi.fn(async () => true),
	goOn: vi.fn(),
	end: vi.fn()
}));
vi.mock('#lib/ui/Dialog.svelte', () => ({
	default: (anchor: unknown, props: typeof dialog.props) => {
		dialog.props = props;
		props.footer(anchor);
		return {};
	}
}));
vi.mock('#lib/qr/QrScanner.svelte', () => ({ default: () => ({}) }));
vi.mock('#lib/qr/camera.ts', () => ({ canScanQr: async () => false }));
vi.mock('../dispenserSession.svelte.ts', () => ({ dispenserSession: () => session }));

let page: Document;
let shown: { show: () => Promise<void> };

async function load(reopened: boolean) {
	session.reopen.mockResolvedValue(reopened);
	const { default: DispenserDialog } = await import('./DispenserDialog.svelte');
	const props = {
		scope: {},
		uid: 'u1',
		locale: 'it',
		lowBalance: false,
		ontopup: () => {}
	} as unknown as ComponentProps<typeof DispenserDialog>;
	shown = mount(DispenserDialog, { target: page.body, props }) as typeof shown;
	flushSync();
	await vi.waitFor(() => expect(session.reopen).toHaveBeenCalledWith('u1'));
	await Promise.resolve();
	flushSync();
}

beforeEach(() => {
	page = stubPage().document as unknown as Document;
	vi.clearAllMocks();
});
afterEach(async () => {
	await unmount(shown);
	vi.unstubAllGlobals();
});

it('is back by itself with a machine still open as the page was loaded anew, and leaves it open', async () => {
	await load(true);
	expect(dialog.props.open).toBe(true);
	await shown.show();
	expect(session.end).not.toHaveBeenCalled();
}, 60_000);

it('asked for while the machine is just coming back, opens with that and leaves it open', async () => {
	await load(false);
	expect(dialog.props.open).toBe(false);
	await shown.show();
	flushSync();
	expect(dialog.props.open).toBe(true);
	expect(session.end).not.toHaveBeenCalled();
}, 60_000);

it('stays closed where none is open', async () => {
	await load(false);
	expect(dialog.props.open).toBe(false);
}, 60_000);

it('comes with a button to end the session that takes no press begun before it was there', async () => {
	await load(true);
	expect(ownPress).toHaveBeenCalledOnce();
	expect(ownPress.mock.calls[0][0].textContent.trim()).toBe(m.coffeecapp_dispenser_close());
}, 60_000);
