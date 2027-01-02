import { parseHTML } from 'linkedom';
import { flushSync, mount, unmount } from 'svelte';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';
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
vi.mock('#lib/ui/PasswordField.svelte', () => ({
	default: (_: unknown, props: { value: string }) => {
		props.value = 'Made up 1!';
		return {};
	}
}));
vi.mock('#lib/ui/Checkbox.svelte', () => ({
	default: (_: unknown, props: { checked: boolean }) => {
		props.checked = true;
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
afterEach(() => {
	vi.restoreAllMocks();
	said.length = 0;
});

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

it('says in the app’s words why the canteen refuses an address, a sign-up and a code', async () => {
	const words = 'Parole della mensa.';
	const session = CompassSignUpSession.prototype;
	vi.spyOn(session, 'start').mockResolvedValue({} as never);
	vi.spyOn(session, 'captchaUrl').mockResolvedValue('blob:made-up');
	vi.spyOn(session, 'checkEmail').mockResolvedValue({
		ok: false,
		message: 'La mail specificata è già stata utilizzata.'
	});
	vi.spyOn(session, 'submit')
		.mockResolvedValueOnce({ kind: 'refused', reasons: ['Captcha non valido.', words] })
		.mockResolvedValueOnce({ kind: 'needs_activation', email: 'm.rossi@campus.unimib.it' });
	vi.spyOn(session, 'activate').mockResolvedValue({ ok: false, message: words });
	vi.stubGlobal(
		'URL',
		class extends URL {
			static override revokeObjectURL = () => undefined;
		}
	);
	const { default: SignUpDialog } = await import('./SignUpDialog.svelte');
	const { body } = dom.document;
	const dialog = mount(SignUpDialog, {
		target: body as unknown as HTMLElement,
		props: {
			open: true,
			defaultUsername: 'm.rossi@campus.unimib.it',
			onactivated: () => undefined
		}
	});
	const shown = (what: () => void) =>
		vi.waitFor(() => {
			flushSync();
			what();
		});
	const submit = (id: string) =>
		body
			.querySelector(`#${id}`)!
			.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));

	await shown(() =>
		expect(body.querySelector('small.error')?.textContent.trim()).toBe(m.mensa_signup_email_taken())
	);
	submit('mensa-signup-form');
	await shown(() =>
		expect(said.at(-1)).toBe(`${m.mensa_reset_error_captcha()} · ${m.common_error_rejected()}`)
	);
	submit('mensa-signup-form');
	await shown(() => expect(body.querySelector('#mensa-activation-form')).not.toBeNull());
	const code = body.querySelector('#mensa-activation-form input')! as unknown as HTMLInputElement;
	code.value = '000000';
	code.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event);
	flushSync();
	submit('mensa-activation-form');
	await shown(() => expect(said.at(-1)).toBe(m.coffeecapp_action_failed()));
	expect(said.join()).not.toContain(words);
	await unmount(dialog);
});
