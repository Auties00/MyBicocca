import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse, type AST } from 'svelte/compiler';
import { expect, it } from 'vitest';
import { drawnPane } from './paneWidth.ts';

it('the panel has a width before anyone has moved it, and never one the window has no room for', () => {
	const bounds = { min: 369, max: 480 };
	expect(drawnPane(undefined, bounds)).toBe(369);
	expect(drawnPane(420, bounds)).toBe(420);
	// Kept in a wider window, or in one with a narrower least.
	expect(drawnPane(600, bounds)).toBe(480);
	expect(drawnPane(340, bounds)).toBe(369);
});

it('an arrow key moves the panel from the width it is drawn at, not from the one kept', () => {
	const file = fileURLToPath(new URL('./components/WideCalendar.svelte', import.meta.url));
	const [, body] =
		/function resizeKey\([^)]*\) \{\n([\s\S]*?)\n\t\}/.exec(
			readFileSync(file, 'utf8').replaceAll('\r', '')
		) ?? [];
	expect(body).toContain('now: current } = pane;');
	expect(body).not.toContain('paneWidth');
});

/** Every element of a component, however deep. */
function* elements(node: unknown): Generator<AST.RegularElement> {
	if (Array.isArray(node)) for (const child of node) yield* elements(child);
	else if (node && typeof node === 'object') {
		if ((node as { type?: string }).type === 'RegularElement') yield node as AST.RegularElement;
		for (const child of Object.values(node)) yield* elements(child);
	}
}

it('every handle the focus can reach says its value and its limits', () => {
	const src = fileURLToPath(new URL('../../../', import.meta.url));
	const handles = globSync('**/*.svelte', { cwd: src }).flatMap((file) => {
		const source = readFileSync(src + file, 'utf8');
		if (!source.includes('role="separator"')) return [];
		return [...elements(parse(source, { modern: true }).fragment)]
			.map((element) => {
				const given = element.attributes.filter((a) => a.type === 'Attribute');
				return new Map(given.map((a) => [a.name, source.slice(a.start, a.end)]));
			})
			.filter((given) => given.get('role') === 'role="separator"' && given.has('tabindex'));
	});
	expect(handles).toHaveLength(1);
	for (const handle of handles)
		for (const name of ['aria-valuenow', 'aria-valuemin', 'aria-valuemax']) {
			expect(handle.get(name), name).toBeDefined();
			expect(handle.get(name)).not.toContain('undefined');
		}
});
