import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { beforeEach, expect, it, vi } from 'vitest';
import Sections from './Sections.svelte';

const size = vi.hoisted(() => ({ compact: { current: true }, printed: { current: false } }));
vi.mock('./media.ts', () => ({ ...size, reducedMotion: { current: true } }));
vi.mock('$app/state', () => ({ page: { url: new URL('https://example.org/services/fees') } }));
vi.mock('$app/navigation', () => ({ replaceState: vi.fn() }));

const content = (text: string) => createRawSnippet(() => ({ render: () => `<p>${text}</p>` }));
const drawn = () =>
	render(Sections, {
		props: {
			label: 'Fees',
			sections: [
				{ id: 'due', title: 'To pay', count: 1, content: content('What is due') },
				{ id: 'history', title: 'History', count: 5, content: content('What was paid') }
			]
		}
	}).body;

beforeEach(() => {
	size.compact.current = true;
	size.printed.current = false;
});

it('a phone shows one section at a time, under tabs', () => {
	expect(drawn()).toContain('What is due');
	expect(drawn()).not.toContain('What was paid');
});

it('the paper gets every section, printed from a phone too', () => {
	size.printed.current = true;
	expect(drawn()).toContain('What is due');
	expect(drawn()).toContain('What was paid');
	expect(drawn()).not.toContain('role="tab"');
});
