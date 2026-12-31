import { flushSync, mount, tick, unmount } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { stubPage } from '#lib/testing/page.ts';

const lock = vi.hoisted(() => ({ failures: { until: 0 }, config: { pin: { length: 4 } } }));
vi.mock('../../lock/appLock.svelte.ts', () => ({ appLock: lock }));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { active: undefined, accounts: [] } }));

let page: Document;
let shown: object;
let focused: Element | null;
const takesFocus = (element: Element) => (focused = element);

beforeEach(() => {
	const dom = stubPage();
	page = dom.document as unknown as Document;
	focused = null;
	/* As in a browser: a control that is disabled takes no focus. */
	Object.assign(dom.HTMLElement.prototype, {
		focus(this: HTMLInputElement) {
			if (!this.disabled) takesFocus(this);
		}
	});
});
afterEach(async () => {
	await unmount(shown);
	vi.unstubAllGlobals();
});

async function press(text: string) {
	const button = [...page.querySelectorAll('button')].find((one) =>
		one.textContent!.includes(text)
	)!;
	button.dispatchEvent(new window.Event('click', { bubbles: true }));
	flushSync();
	await tick();
	await tick();
}

it.each([
	['in the PIN again', 0, 'input'],
	['on what can be pressed, while the PIN has to wait', Date.now() + 600_000, 'button']
])(
	'after "forgotten" and Back the focus is %s, never lost',
	async (_, until, gets) => {
		lock.failures = { until };
		const { default: LockScreen } = await import('./LockScreen.svelte');
		shown = mount(LockScreen, { target: page.body });
		flushSync();
		await press(m.settings_lock_forgot());
		expect(focused?.textContent).toContain(m.ui_back());
		await press(m.ui_back());
		expect(focused?.isConnected).toBe(true);
		expect(focused?.localName).toBe(gets);
		if (gets === 'button') expect(focused?.textContent).toContain(m.settings_lock_forgot());
	},
	60_000
);
