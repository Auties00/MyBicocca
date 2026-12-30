import { afterEach, expect, it, vi } from 'vitest';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { saveSheet } from '#lib/ui/saveSheet.svelte.ts';
import type { CourseFile } from '../content.ts';
import { FileOpener } from './opener.svelte.ts';

vi.mock('$app/navigation', () => ({ goto: () => {} }));
const load = vi.hoisted(() => vi.fn<() => Promise<Uint8Array>>());
vi.mock('#lib/data/query.svelte.ts', async (original) => ({
	...(await original<object>()),
	cache: { fetch: load }
}));

afterEach(() => vi.unstubAllGlobals());

it('in the app installed on an iPhone a file is not handed to the account that came meanwhile', async () => {
	const share = vi.fn<(data: ShareData) => Promise<void>>(async () => {});
	vi.stubGlobal('CSS', { supports: () => true });
	vi.stubGlobal('navigator', { standalone: true, userAgent: '', canShare: () => true, share });
	const opener = new FileOpener(() => ({ account: { id: 'a' } }) as unknown as SessionScope);
	const file = { name: 'Slide 5.pdf', url: 'https://example.org/5' } as CourseFile;

	let arrive: (bytes: Uint8Array) => void = () => {};
	load.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)));
	const late = opener.download(file);
	saveSheet.drop();
	arrive(new Uint8Array(1));
	expect(await late).toBeUndefined();
	expect(share).not.toHaveBeenCalled();
	expect(opener.downloading.size).toBe(0);

	load.mockResolvedValueOnce(new Uint8Array(1));
	await opener.download(file);
	expect(share.mock.calls[0][0].files?.[0].name).toBe('Slide 5.pdf');
});
