import { render } from 'svelte/server';
import { expect, it, vi } from 'vitest';
import Overview from './Overview.svelte';

const course = vi.hoisted(() => ({ value: {} as object }));
vi.mock('../../course.svelte.ts', () => ({ getCourse: () => course.value }));

const draw = (record: object, of?: object) => {
	const info = { data: { syllabus: [] }, status: 'success' };
	course.value = { info, record, course: of, language: 'it', staff: [], title: 'Reti' };
	return render(Overview).body;
};
const rows = (body: string) => body.match(/<div class="row\b/g)?.length ?? 0;

it('keeps the place of the facts until the record that holds them has come', () => {
	const pending = draw({ status: 'pending' });
	expect(pending).toMatch(/<div class="facts coming\b[^>]*aria-hidden="true"/);
	expect(rows(pending)).toBe(5);

	const fields = [
		{ shortName: 'cfu', value: '8' },
		{ shortName: 'ore', value: '64' }
	];
	const come = draw({ status: 'success', data: {} }, { customFields: fields });
	expect(come).not.toContain('coming');
	expect(rows(come)).toBe(2);

	expect(draw({ status: 'error', error: { kind: 'network' } })).not.toContain('coming');
});
