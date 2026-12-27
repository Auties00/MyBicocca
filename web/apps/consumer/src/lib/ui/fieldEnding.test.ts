import { readFileSync } from 'node:fs';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import TextField from './TextField.svelte';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');
const rule = (selector: string) => {
	const style = read('TextField.svelte').split('<style>')[1] ?? '';
	const at = style.indexOf(`\t${selector} {`);
	return at < 0 ? '' : style.slice(at, style.indexOf('}', at));
};
const text = (words: string) => createRawSnippet(() => ({ render: () => `<i>${words}</i>` }));

/*
 * At 320 px with text twice as large "@campus.unimib.it" took the whole of Esse3's field: what was
 * typed could not be seen.
 */
describe('the ending of what a field takes', () => {
	it('gives way to the text where it would leave less than 8 characters', () => {
		expect(rule('.typed')).toContain('flex-wrap: wrap;');
		expect(rule('.typed')).toContain('block-size: var(--control-h);');
		expect(rule('.typed')).toContain('contain: paint;');
		expect(rule('.typed')).not.toContain('overflow');
		expect(rule('.typed input')).toContain('flex: 1 1 8ch;');
	});

	it('stands on the line of the text, a button beside it does not', () => {
		const props = { label: 'Email', ending: text('@example'), trailing: text('button') };
		const { body } = render(TextField, { props });
		expect(body).toMatch(
			/class="typed[^>]*>(?:(?!<\/span>).)*<input[\s\S]*@example[\s\S]*<\/span>[\s\S]*class="trailing[\s\S]*button/
		);
	});

	it('is how the university’s address ends in the Esse3 sign-in', () => {
		const modals = read('../features/auth/components/OnboardingModals.svelte');
		expect(modals).toMatch(/\{#snippet ending\(\)\}\s*\{#if showEsse3Suffix\}/);
	});
});
