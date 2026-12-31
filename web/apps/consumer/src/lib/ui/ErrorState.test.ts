import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('says at once that a page of a quiz failed: the attempt itself loads it, not a query', () => {
	const attempt = readFileSync(
		new URL('../features/quiz/components/AttemptPage.svelte', import.meta.url),
		'utf8'
	);
	expect(attempt).toMatch(/asked\s+message=\{quizErrorMessage\(pageFailure\.current\)\}/);
});

it('leaves no empty box where it has nothing to say yet', () => {
	const features = fileURLToPath(new URL('../features/', import.meta.url));
	const boxes = globSync('**/*.svelte', { cwd: features }).flatMap((file) => {
		const text = readFileSync(features + file, 'utf8');
		return [
			...text.matchAll(/<div class="(\w+)">\s*<ErrorState\s+variant="stale"[^<]*\/>\s*<\/div>/g)
		].map(([, name]) => ({ file, name, goes: text.includes(`.${name}:empty {`) }));
	});
	expect(boxes.length).toBeGreaterThan(7);
	expect(boxes.filter((box) => !box.goes)).toEqual([]);
});
