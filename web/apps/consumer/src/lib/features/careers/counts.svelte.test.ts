import { flushSync } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';

const CAREERS = [1, 2, 3].map((id) => ({ id, status: 'active', academicYear: 2020 + id }));

vi.mock('#lib/data/session.svelte.ts', () => ({
	session: { current: { account: { id: 'a', careers: CAREERS } } },
	careerScope: (scope: object, career: object) => ({ ...scope, career })
}));

const { cache } = await import('#lib/data/query.svelte.ts');
const { CareerCounts } = await import('./counts.svelte.ts');

const key = (id: number) => ['acct', 'a', id, 'rows'];
let close = () => {};
afterEach(() => close());

it("counts each career's rows once per change, however many tabs read them", () => {
	for (const { id } of CAREERS) cache.set(key(id), () => id);
	const count = vi.fn((rows: number) => rows * 10);
	const tabs: (number | undefined)[] = [];
	close = $effect.root(() => {
		const counts = new CareerCounts<number>(
			({ career }) => ({
				key: key(career.id),
				load: () => new Promise(() => {}),
				policy: { staleMs: Infinity }
			}),
			count
		);
		$effect(() => {
			CAREERS.forEach(({ id }, tab) => (tabs[tab] = counts.counts.get(id)));
		});
	});
	flushSync();
	expect(tabs).toEqual([10, 20, 30]);

	count.mockClear();
	cache.set(key(2), () => 5);
	flushSync();
	expect(tabs).toEqual([10, 50, 30]);
	expect(count).toHaveBeenCalledTimes(CAREERS.length);
});
