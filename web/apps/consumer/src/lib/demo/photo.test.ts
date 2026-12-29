import { afterEach, expect, it, vi } from 'vitest';
import { routes } from './fixtures/esse3/personalData.ts';
import { DemoStudent } from './persona.ts';

afterEach(() => vi.unstubAllGlobals());

it("the student's photo is drawn without what Safari before 16.4 has not", async () => {
	const written: string[] = [];
	vi.stubGlobal('OffscreenCanvas', undefined);
	vi.stubGlobal('document', {
		createElement: () => ({
			getContext: () => ({ fillRect: () => {}, fillText: (text: string) => written.push(text) }),
			toBlob: (done: (blob: Blob) => void, type: string) => done(new Blob(['drawn'], { type }))
		})
	});
	const photo = routes.find(({ segments }) => segments.at(-1) === 'foto')!;
	const response = await photo.handle({
		params: { personId: String(DemoStudent.personId) }
	} as unknown as Parameters<typeof photo.handle>[0]);
	expect([response.status, response.headers.get('content-type')]).toEqual([200, 'image/png']);
	expect(await response.text()).toBe('drawn');
	expect(written).toEqual(['MR']);
});
