import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { m } from '#lib/paraglide/messages.js';
import { signInErrorText } from './errors.ts';
import { SignInRefusedError } from './session.ts';

/** The panel's own `signIn`, over the state it sets. */
function signInWith(answer: () => Promise<void>) {
	const source = readFileSync(new URL('./components/SignInPanel.svelte', import.meta.url), 'utf8');
	const body = /async function signIn\(event: SubmitEvent\) \{([^]*?)\n\t\}/.exec(
		source.replaceAll('\r\n', '\n')
	)![1];
	const state = { phone: '+393331234567', password: 'Password1!', attempted: false, failure: '' };
	const run = new Function(
		'state',
		'signInCoffeecApp',
		'signInErrorText',
		`const event = { preventDefault() {} }, scope = {}, onlinked = undefined, e164 = state.phone, signingIn = false;
		with (state) return (async () => {${body.replace('signingIn = true;', '').replace('signingIn = false;', '')}})();`
	);
	return { state, done: run(state, vi.fn(answer), signInErrorText) as Promise<void> };
}

it('a sign-in that worked does not ask for the password it has just emptied', async () => {
	const { state, done } = signInWith(async () => {});
	expect(state.attempted).toBe(true);
	await done;
	expect([state.password, state.attempted]).toEqual(['', false]);
});

it('a sign-in that was refused keeps the password and says so', async () => {
	const { state, done } = signInWith(() => Promise.reject(new SignInRefusedError()));
	await done;
	expect([state.password, state.failure]).toEqual(['Password1!', m.coffeecapp_sign_in_failed()]);
});
