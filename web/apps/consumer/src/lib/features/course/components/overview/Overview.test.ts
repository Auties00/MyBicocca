import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import Overview from './Overview.svelte';

const course = vi.hoisted(() => ({ value: {} as object }));
vi.mock('$app/navigation', () => ({ snapshot: () => undefined }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://here/elearning/1') } }));
vi.mock('#lib/shell/tabMemory.svelte.ts', () => ({ rememberTabState: () => undefined }));
vi.mock('../../course.svelte.ts', () => ({ getCourse: () => course.value }));

const draw = (record: object, of?: object) => {
	const info = { data: { syllabus: [] }, status: 'success' };
	course.value = { info, record, course: of, language: 'it', staff: [], title: 'Reti' };
	return render(Overview).body;
};
const rows = (body: string) => body.match(/<div class="fact\b/g)?.length ?? 0;

it('keeps the place of the facts until the record that holds them has come', () => {
	const pending = draw({ status: 'pending' });
	expect(pending).toMatch(/<div class="facts coming\b[^>]*aria-hidden="true"/);
	expect(rows(pending)).toBe(4);

	const fields = [
		{ shortName: 'cfu', value: '8' },
		{ shortName: 'ore', value: '64' }
	];
	const come = draw({ status: 'success', data: {} }, { customFields: fields });
	expect(come).not.toContain('coming');
	expect(rows(come)).toBe(2);

	expect(draw({ status: 'error', error: { kind: 'network' } })).not.toContain('coming');
});

it('opens the first of the syllabus’s sections and keeps the others for the browser’s search', () => {
	const field = (title: string) => ({ title, htmlContent: `<p>${title}</p>` });
	const syllabus = [
		{ language: 'it', fields: [field('Obiettivi'), field('Prerequisiti')], exportPdfUrl: null }
	];
	course.value = {
		info: { data: { syllabus }, status: 'success' },
		record: { status: 'success', data: {} },
		language: 'it',
		staff: []
	};
	const { body } = render(Overview);
	expect(body.match(/aria-expanded="(true|false)"/g)).toEqual([
		'aria-expanded="true"',
		'aria-expanded="false"'
	]);
	expect(body).toMatch(/id="overview-prerequisites"[^]*hidden="until-found"/);
});
