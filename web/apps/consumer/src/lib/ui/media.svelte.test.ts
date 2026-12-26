import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
	vi.unstubAllGlobals();
	vi.resetModules();
});

it('the size of the window stays the answer while the page is printed on a narrower sheet', async () => {
	let [width, paper] = [1280, false];
	const asked = new Set<(event: Event) => void>();
	vi.stubGlobal('window', {
		screen: { width: 1280, height: 800 },
		innerWidth: 1280,
		innerHeight: 800,
		matchMedia: (query: string) => ({
			get matches() {
				if (query === 'print') return paper;
				const wide = width >= Number(/(\d+)px/.exec(query)![1]);
				return query.startsWith('not all') ? !wide : wide;
			},
			addEventListener: (_: string, listener: (event: Event) => void) => asked.add(listener),
			removeEventListener: (_: string, listener: (event: Event) => void) => asked.delete(listener)
		})
	});
	const [{ compact, expanded, sizeClass }, { flushSync }] = await Promise.all([
		import('./media.ts'),
		import('svelte')
	]);
	const seen: string[] = [];
	const stop = $effect.root(() => {
		$effect(() => void seen.push(`${sizeClass.current} ${compact.current} ${expanded.current}`));
	});
	const turnTo = (now: number, print: boolean) => {
		[width, paper] = [now, print];
		for (const listener of asked) listener(new Event('change'));
		flushSync();
	};
	flushSync();
	turnTo(718, true);
	expect(expanded.current).toBe(true);
	turnTo(1280, false);
	expect(new Set(seen)).toEqual(new Set(['expanded false true']));
	// A window made as narrow is another size.
	turnTo(718, false);
	expect(seen.at(-1)).toBe('medium false false');
	stop();
});
