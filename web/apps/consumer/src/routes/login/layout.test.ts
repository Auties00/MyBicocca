import { afterEach, expect, it, vi } from 'vitest';

const load = vi.hoisted(() => vi.fn(async () => {}));
const at = vi.hoisted(() => ({ signIn: false }));
vi.mock('#lib/data/session.svelte.ts', () => ({ session: { load } }));
vi.mock('#lib/features/auth/signInDocument.ts', () => ({ inSignInDocument: () => at.signIn }));

afterEach(() => load.mockClear());

it('reads the stored accounts for the sign-in pages, but not for the E-Learning sign-in', async () => {
	const layout = await import('./+layout.ts');
	await layout.load();
	expect(load).toHaveBeenCalledOnce();
	load.mockClear();
	at.signIn = true;
	await layout.load();
	expect(load).not.toHaveBeenCalled();
});
