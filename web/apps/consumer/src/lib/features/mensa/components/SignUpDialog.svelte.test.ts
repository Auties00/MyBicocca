import { parseHTML } from 'linkedom';
import { flushSync, mount, unmount } from 'svelte';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { CompassSignUpSession } from '../signUp.ts';

const said = vi.hoisted(() => [] as string[]);

vi.mock('#lib/ui/Button.svelte', () => ({ default: () => ({}) }));
vi.mock('#lib/ui/Banner.svelte', () => ({
	default: (_: unknown, props: { message: string }) => {
		said.push(props.message);
		return {};
	}
}));
vi.mock('#lib/ui/Dialog.svelte', () => ({
	default: (anchor: unknown, props: { children: (anchor: unknown) => void }) => {
		props.children(anchor);
		return {};
	}
}));

let dom: ReturnType<typeof parseHTML>;

beforeAll(() => {
	dom = parseHTML('<!doctype html><html><head></head><body></body></html>');
	/** Svelte reads the getters of these off the prototype, where linkedom has none. */
	class PageNode {
		static [Symbol.hasInstance](value: unknown) {
			return value instanceof (dom.Node as unknown as new () => object);
		}
		get firstChild(): unknown {
			return this.firstChild;
		}
		get nextSibling(): unknown {
			return this.nextSibling;
		}
	}
	const globals = {
		window: dom,
		document: dom.document,
		Node: PageNode,
		Element: dom.Element,
		HTMLElement: dom.HTMLElement,
		HTMLMediaElement: class {},
		HTMLInputElement: class {},
		HTMLTextAreaElement: class {},
		HTMLSelectElement: class {},
		Text: dom.Text,
		Comment: dom.Comment,
		customElements: { get: () => undefined }
	};
	for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);
});
afterAll(() => vi.unstubAllGlobals());

it('says in the app’s words that the sign-up did not open, not in the code’s', async () => {
	vi.spyOn(CompassSignUpSession.prototype, 'start').mockRejectedValue(
		new Error('Compass answered 500.')
	);
	const { default: SignUpDialog } = await import('./SignUpDialog.svelte');
	const dialog = mount(SignUpDialog, {
		target: dom.document.body as unknown as HTMLElement,
		props: { open: true, onactivated: () => undefined }
	});
	await vi.waitFor(() => {
		flushSync();
		expect(said).toEqual([m.common_error_unexpected()]);
	});
	await unmount(dialog);
});
