import { resolve } from '$app/paths';
import type { CareerScope } from '#lib/data/session.svelte.ts';
import { careerTitle } from '#lib/format/names.ts';
import { m } from '#lib/paraglide/messages.js';

/** A page of the Profile, from its address: the home, the libretto, one of its courses, the simulator. */
export type ProfileRoute =
	{ name: 'home' } | { name: 'libretto' } | { name: 'course'; id: number } | { name: 'simulator' };

export function profileRoute(url: Pick<URL, 'pathname'>): ProfileRoute {
	const path = url.pathname.slice(resolve('profile').length).replace(/^\/|\/$/g, '');
	const course = /^exams\/(\d+)$/.exec(path);
	if (course) return { name: 'course', id: Number(course[1]) };
	if (path === 'exams') return { name: 'libretto' };
	if (path === 'simulator') return { name: 'simulator' };
	return { name: 'home' };
}

export function profileTitle(route: ProfileRoute): string {
	switch (route.name) {
		case 'home':
			return m.profile_title();
		case 'libretto':
			return m.profile_libretto_title();
		case 'course':
			return m.profile_course_label();
		case 'simulator':
			return m.profile_simulator_title();
	}
}

/** "Bachelor's degree in Informatica": the career the Profile shows. */
export function profileSubtitle(scope: CareerScope | undefined): string | undefined {
	if (!scope) return undefined;
	const programme = careerTitle(scope.career);
	switch (scope.career.level) {
		case 'bachelor':
			return m.profile_subtitle_bachelor({ programme });
		case 'master':
			return m.profile_subtitle_master({ programme });
		default:
			return programme;
	}
}
