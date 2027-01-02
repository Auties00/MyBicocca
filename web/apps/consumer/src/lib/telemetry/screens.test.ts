import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCREEN_PATTERN, screenName } from './screens.ts';

const ROUTES = join(import.meta.dirname, '..', '..', 'routes');

/** Every route id the app has: the directories under `src/routes` holding a page. */
function routeIds(directory = ROUTES): string[] {
	const entries = readdirSync(directory, { withFileTypes: true });
	const ids = entries.some((entry) => entry.isFile() && /^\+page\.(svelte|ts)$/.test(entry.name))
		? [`/${relative(ROUTES, directory).split(sep).join('/')}`.replace(/\/$/, '') || '/']
		: [];
	for (const entry of entries) {
		if (entry.isDirectory()) ids.push(...routeIds(join(directory, entry.name)));
	}
	return ids;
}

describe('screenName', () => {
	it('drops groups and dynamic segments and joins the rest with underscores', () => {
		expect(screenName('/(app)/services/exams')).toBe('services_exams');
		expect(screenName('/(app)/services/exams/[id]')).toBe('services_exams');
		expect(screenName('/(app)/elearning/[course]/forum/[forum]/new')).toBe('elearning_forum_new');
		expect(screenName('/(app)/services/study-plan/(plan)/[exam]')).toBe('services_study_plan');
		expect(screenName('/(app)/services/attendance/check-in')).toBe('services_attendance_check_in');
		expect(screenName('/login/career')).toBe('login_career');
	});

	it('drops optional, rest and matched parameters too', () => {
		expect(screenName('/(app)/docs/[[lang]]/[...path]/[id=int]')).toBe('docs');
	});

	it('names the root home and a missing route unknown', () => {
		expect(screenName('/(app)')).toBe('home');
		expect(screenName('/')).toBe('home');
		expect(screenName(null)).toBe('unknown');
		expect(screenName(undefined)).toBe('unknown');
	});

	it('cuts long names to the catalog length without a trailing underscore', () => {
		const name = screenName('/aaaaaaaaaa/bbbbbbbbbb/cccccccccc/dddddd/eeeeeeeeee');
		expect(name).toHaveLength(39);
		expect(name).toMatch(SCREEN_PATTERN);
	});

	it('falls back to unknown when no letter starts the name', () => {
		expect(screenName('/2024/report')).toBe('unknown');
	});

	it('gives every route of the app a name the catalog accepts', () => {
		const ids = routeIds();
		expect(ids.length).toBeGreaterThan(50);
		for (const id of ids) expect(screenName(id), id).toMatch(SCREEN_PATTERN);
	});

	it('keeps the routes without parameters apart', () => {
		const fixed = routeIds().filter((id) => !id.includes('['));
		const names = new Map<string, string>();
		for (const id of fixed) {
			const name = screenName(id);
			expect(names.get(name), `${id} and ${names.get(name)} share ${name}`).toBeUndefined();
			names.set(name, id);
		}
	});
});
