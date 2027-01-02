import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('says at once what nothing reads again: a page of a quiz, an attempt, the start of a questionnaire', () => {
	const attempt = readFileSync(
		new URL('../features/quiz/components/AttemptPage.svelte', import.meta.url),
		'utf8'
	);
	expect(attempt).toMatch(/asked\s+message=\{quizErrorMessage\(pageFailure\.current\)\}/);
	expect(attempt).toMatch(/asked\s+message=\{quizErrorMessage\(attempt\.loadError\)\}/);
	const compile = readFileSync(
		new URL('../features/questionnaires/components/CompilePage.svelte', import.meta.url),
		'utf8'
	);
	expect(compile).toMatch(/asked\s+message=\{errorMessage\(step\.error\)\}/);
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
