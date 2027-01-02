import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DataFailure } from '#lib/data/errors.ts';
import { UnclearWrite } from '#lib/data/unclear.ts';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

const dialog = vi.hoisted(() => ({
	props: {} as { open: boolean; onconfirm: () => Promise<void>; onclosed?: () => void }
}));
const bookCall = vi.hoisted(() => vi.fn());
vi.mock('#lib/ui/ConfirmDialog.svelte', () => ({
	default: (_: unknown, props: typeof dialog.props) => ((dialog.props = props), {})
}));
vi.mock('#lib/data/network.svelte.ts', () => ({
	network: { online: true },
	whenBack: () => () => undefined
}));
vi.mock('#lib/data/query.svelte.ts', () => ({ query: () => ({ data: undefined }) }));
vi.mock('../queries.ts', () => ({ enrolledCountQuery: () => undefined }));
vi.mock('../writes.ts', () => ({
	bookCall,
	mentionsQuestionnaire: () => false,
	refusalReason: () => undefined,
	writeFailure: () => ''
}));

const one = { what: {}, at: 1, until: 2 };
const NOW = new Date(2027, 0, 10);
let page: Document;
let detail: object;
let unclear: { sent: object[]; told: object[]; tell: ReturnType<typeof vi.fn> };
let onunclear: ReturnType<typeof vi.fn>;

beforeEach(async () => {
	page = stubPage().document as unknown as Document;
	bookCall.mockReset();
	onunclear = vi.fn();
	unclear = { sent: [], told: [], tell: vi.fn(async () => (unclear.sent.push(one), true)) };
	const { default: CallDetail } = await import('./CallDetail.svelte');
	const call = {
		title: 'Reti',
		kind: 'written',
		activityChoiceId: 4,
		date: new Date(2027, 0, 20),
		opensAt: new Date(2027, 0, 1),
		closesAt: new Date(2027, 0, 15),
		enrolled: 3
	};
	const props = { scope: {}, call, now: NOW, unclear, onunclear } as unknown as ComponentProps<
		typeof CallDetail
	>;
	detail = mount(CallDetail, { target: page.body, props });
	flushSync();
}, 60_000);
afterEach(async () => {
	await unmount(detail);
	vi.unstubAllGlobals();
});

function press() {
	const button = [...page.querySelectorAll('button')].find(({ textContent }) =>
		textContent.includes(m.exams_book_cta())
	);
	button!.click();
	flushSync();
}

it('leads to a booking that got no answer, and asks for no other before it is closed', () => {
	unclear.sent = [one];
	press();
	expect(onunclear).toHaveBeenCalledOnce();
	expect(dialog.props.open).toBe(false);
	unclear.sent = [];
	press();
	expect(dialog.props.open).toBe(true);
	expect(onunclear).toHaveBeenCalledOnce();
});

it('its letter leads there too, as the button does', () => {
	const letter = () => {
		const event = new window.Event('keydown', { cancelable: true });
		window.dispatchEvent(Object.assign(event, { key: 'p' }));
		flushSync();
	};
	unclear.sent = [one];
	letter();
	expect(onunclear).toHaveBeenCalledOnce();
	expect(dialog.props.open).toBe(false);
	unclear.sent = [];
	letter();
	expect(dialog.props.open).toBe(true);
});

it('leaves the dialog, whose button would send it again, for the page to say that it got no answer', async () => {
	const lost = new UnclearWrite({ kind: 'timeout' });
	bookCall.mockRejectedValue(lost);
	press();
	await dialog.props.onconfirm();
	expect(unclear.tell).toHaveBeenCalledWith(lost);
	dialog.props.onclosed!();
	expect(onunclear).toHaveBeenCalledOnce();
	await dialog.props.onconfirm();
	expect(bookCall).toHaveBeenCalledOnce();
});

it('any other failure stays in the dialog, and so does one the page can’t tell of', async () => {
	const offline = new DataFailure({ kind: 'offline' });
	bookCall.mockRejectedValue(offline);
	await expect(dialog.props.onconfirm()).rejects.toBe(offline);
	expect(unclear.tell).not.toHaveBeenCalled();
	const lost = new UnclearWrite({ kind: 'timeout' });
	bookCall.mockRejectedValue(lost);
	unclear.tell.mockResolvedValue(false);
	await expect(dialog.props.onconfirm()).rejects.toBe(lost);
	dialog.props.onclosed!();
	expect(onunclear).not.toHaveBeenCalled();
});
