import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

const topUp = vi.hoisted(() => ({
	unclear: true,
	failure: 'maybe paid',
	pending: null,
	out: false,
	cardId: null,
	confirming: false,
	show: () => () => undefined,
	dismiss: vi.fn(),
	pay: vi.fn(async () => undefined)
}));
const blank = vi.hoisted(() => () => ({ default: () => ({}) }));
vi.mock('../topUp.svelte.ts', () => ({ topUpOf: () => topUp }));
vi.mock('../api.ts', () => ({
	paymentSystems: async () => [{ id: 'x', displayName: 'Other way', uri: 'https://pay.example/' }]
}));
vi.mock('../session.ts', () => ({ invalidateAccount: () => undefined }));
vi.mock('#lib/ui/SegmentedControl.svelte', blank);
vi.mock('#lib/ui/Skeleton.svelte', blank);
vi.mock('#lib/ui/TextField.svelte', blank);

let page: Document;
let panel: object;
let focused: string[];

beforeEach(async () => {
	const dom = stubPage();
	page = dom.document as unknown as Document;
	focused = [];
	Object.assign(dom.HTMLElement.prototype, {
		scrollIntoView() {},
		focus(this: HTMLElement) {
			focused.push(this.getAttribute('aria-label') ?? '');
		}
	});
	const { default: TopUpPanel } = await import('./TopUpPanel.svelte');
	const props = {
		scope: { account: { id: 'a' } },
		uid: 'u1',
		info: { wallet: { subWallets: [{ id: 'w' }] }, ccards: [{ id: 'card', pan: '1234' }] },
		locale: 'it',
		ended: false
	} as unknown as ComponentProps<typeof TopUpPanel>;
	panel = mount(TopUpPanel, { target: page.body, props });
	await vi.waitFor(() => {
		flushSync();
		expect(page.querySelector('a')).not.toBeNull();
	});
}, 60_000);
afterEach(async () => {
	await unmount(panel);
	vi.unstubAllGlobals();
	topUp.pay.mockClear();
});

/** Presses the card's button, then the other way to pay; whether the latter's page would open. */
async function press() {
	page.querySelector<HTMLElement>('.pay-cards button')!.click();
	const event = new window.Event('click', { bubbles: true, cancelable: true });
	page.querySelector('.method-grid a')!.dispatchEvent(event);
	await new Promise((resolve) => setTimeout(resolve, 20));
	return !event.defaultPrevented;
}

it('leads to the warning that one may have been paid, and pays in no way before it is closed', async () => {
	expect(page.querySelector('[role="alert"]')!.textContent).toContain('maybe paid');
	expect(await press()).toBe(false);
	expect(topUp.pay).not.toHaveBeenCalled();
	expect(focused).toEqual([m.ui_dismiss(), m.ui_dismiss()]);
	topUp.unclear = false;
	expect(await press()).toBe(true);
	expect(topUp.pay).toHaveBeenCalledOnce();
});
