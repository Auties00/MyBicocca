// Every page a signed-in student can open, with the demo's own ids, and the onboarding (the demo's
// tour, `login?tour`, on the steps an address can name). pages.test.ts fails when a route of the app is
// missing here. Parsed when imported, so a malformed or repeated entry fails loudly.
import { z } from 'zod';
import { Page } from './schema.ts';

export const pages: readonly Page[] = z
	.array(Page)
	.refine((all) => new Set(all).size === all.length, 'A page is listed twice')
	.parse([
		'login?tour',
		'login?tour&step=language',
		'login?tour&step=theme',
		'calendar?view=day',
		'calendar?view=week',
		'calendar?view=month',
		'elearning',
		'elearning/catalog',
		'elearning/catalog?node=area-giuridica',
		'elearning/catalog?q=Reti',
		'elearning/5101',
		'elearning/5101/content',
		'elearning/5101/content?folder=510113',
		'elearning/5101/quizzes',
		'elearning/5101/quiz/6201',
		'elearning/5101/quiz/6201/attempt/62011/review',
		'elearning/5101/assignments',
		'elearning/5103/assignment/51030',
		'elearning/5104/assignments',
		'elearning/5104/assignment/51040',
		'elearning/5101/forums',
		'elearning/5101/forum/7101',
		'elearning/5101/forum/7101/7101000',
		'elearning/5101/forum/7501',
		'elearning/5101/forum/7501/new',
		'elearning/5101/video/510131',
		'elearning/5101/file?cm=510110&name=slide_1.pdf',
		'map',
		'map?filter=teaching',
		'map/U01',
		'map/U01/U1-01',
		'map/U-BG/U-BERGAMO-0.AU.10',
		'services',
		'services/deadlines',
		'services/study-plan',
		'services/study-plan/25001',
		'services/study-plan/edit',
		'services/attendance',
		'services/attendance/E3101Q106',
		'services/attendance/check-in',
		'services/results',
		'services/results/1001031',
		'services/questionnaires',
		'services/questionnaires/25102',
		'services/questionnaires/25102/1',
		'services/exams',
		'services/exams/10001-25104-1',
		'services/exams/book',
		'services/exams/book?call=10001-25103-1&course=E3101Q108',
		'services/appointments',
		'services/appointments/BK-48213',
		'services/appointments/book',
		'services/appointments/book/62',
		'services/library',
		'services/library/libraries',
		'services/library/bookings',
		'services/library/bookings?view=history',
		'services/library/services',
		'services/library/account',
		'services/library/4912615d-501b-4c4e-a2a7-ccaec81c5429',
		'services/library/4912615d-501b-4c4e-a2a7-ccaec81c5429/book',
		'services/library/4912615d-501b-4c4e-a2a7-ccaec81c5429/book?zone=518',
		'services/library/bookings/9001',
		'services/library/bookings/8990',
		'services/library/cancel',
		'services/library/login',
		'services/mensa',
		'services/coffeecapp',
		'services/coffeecapp?view=tag',
		'services/coffeecapp?view=cards',
		'services/coffeecapp?view=account',
		'services/enrollments',
		'services/enrollments/2025',
		'services/degrees',
		'services/degrees/sup-1',
		'services/fees',
		'services/fees/6003',
		'services/isee',
		'services/isee/2025',
		'services/refunds',
		'services/refunds/5003',
		'profile',
		'profile/simulator?kind=weighted',
		'profile/simulator?view=graded',
		'profile/exams',
		'profile/exams?view=credits',
		'profile/exams/25001',
		'settings',
		'settings/appearance',
		'settings/language',
		'settings/security',
		'settings/files',
		'settings/privacy',
		'settings/licences',
		'settings/about',
		'settings/about/releases'
	]);

/**
 * Where a page goes on to by design at some window widths: `at`, the address with its query as the
 * app writes it. From `from` px wide (the viewport's) it always goes there; from `mayFrom` it may
 * already, where its layout decides by a measure of its own; narrower, it stays at its own address.
 * Where it shows inside `stays` (a CSS selector) it stays at its own address at any width, and where
 * the browser lacks `needs` (a CSS feature, as `CSS.supports` takes it), which the layout it goes on
 * to is built with, too.
 */
export interface Landing {
	at: string;
	from: number;
	mayFrom?: number;
	stays?: string;
	needs?: string;
}

/**
 * What a list and its detail need to stand side by side, as the app asks it (its ui/media.ts' panesSplit):
 * container queries, and not Chrome or Edge 118 or 119, which freeze for good as the panes split or join.
 */
const PANES = '(container-type: inline-size) and ((mask-mode: alpha) or (not (transform-box: content-box)))';

/** The pages that go on to another address of the app's own at some widths, by design. */
export const LANDS: Readonly<Record<string, Landing>> = {
	// Settings opens on its first section where the list stands beside it: always from 1280 px (the
	// app's alwaysTwoPanes), from 960 px of content where its layout measures room for both. Where
	// the panes never split (Chrome before 105, 118 and 119, Safari before 16) the list never has a
	// section beside it, and has to stay: gone on from, it could not be reached.
	settings: { at: '/settings/appearance', from: 1280, mayFrom: 960, needs: PANES },
	// A course of the libretto opens beside the list from 1280 px wide (the app's CourseDetail), the
	// course still the one open; narrower it stays a page of its own. Only as a page: in the Profile's
	// pane over the calendar (opened beside the rail, and still open once the window widened past
	// 1280 px) the course is docked and stays at its own address. Where the panes never
	// split (Chrome before 105, 118 and 119, Safari before 16) the list stands alone at any width, and the
	// course stays a page of its own.
	'profile/exams/25001': {
		at: '/profile/exams?course=25001',
		from: 1280,
		stays: 'dialog[open] .profile',
		needs: PANES
	}
};

/**
 * Where a page is to be once it has shown at a viewport `width` px wide: `to`, the address it goes
 * on to, if it may there; `must`, whether it has to. With no `to` it stays at its own address.
 * `supported`: whether the browser has what the landing `needs`.
 */
export function landing(route: string, width: number, supported = true): { to?: string; must: boolean } {
	const lands = LANDS[route];
	if (!lands || !supported || width < (lands.mayFrom ?? lands.from)) return { must: false };
	return { to: lands.at, must: width >= lands.from };
}

/**
 * The pages that show nothing of the demo's data below their heading: the app's own words, dates, numbers and
 * the student's address alone. Every other page has to show some of it (suite/areas/pages.ts); these any text.
 */
export const OWN_WORDS: readonly string[] = [
	'login?tour',
	'login?tour&step=language',
	'login?tour&step=theme',
	// A course without assignments: it says so. One with some is checked beside it.
	'elearning/5101/assignments',
	'elearning/5101/forum/7501/new',
	// The exams it counts are in its other tab, a page of its own above.
	'profile/simulator?kind=weighted',
	'services',
	'services/attendance/E3101Q106',
	'services/attendance/check-in',
	'services/results/1001031',
	'services/questionnaires/25102/1',
	'services/appointments/book',
	'services/appointments/book/62',
	'services/library/services',
	'services/library/account',
	'services/library/login',
	'services/library/cancel',
	'services/coffeecapp',
	'services/coffeecapp?view=tag',
	'services/coffeecapp?view=cards',
	'services/coffeecapp?view=account'
];

/**
 * The pages the production build is walked through, signed in (suite/signedIn.ts): those whose data the
 * university stand-in answers. Not the services it leaves down, nor the settings (the same without a
 * university), nor two pages that only the demo has: a lesson, played with a session of Moodle's web pages, and
 * the demo's own appointment (bookings are kept on the device, where the production build starts with none).
 */
export const signedInPages: readonly Page[] = pages.filter(
	(route) => !/^(login|settings)\b|^services\/(library|mensa|coffeecapp)\b|\/video\//.test(route) && route !== 'services/appointments/BK-48213'
);

/** What such a page says instead of data, as the stand-in has none for it: an error, by its words, or its own words alone. */
export const SIGNED_IN_WITHOUT: Readonly<Record<string, string>> = {
	// The course's programme is on Moodle's web pages, which the stand-in leaves down (site/university.ts).
	'elearning/5101': 'Impossibile caricare il programma',
	'elearning/5101/assignments': 'Nessun compito in questo corso',
	'services/appointments': 'Nessun appuntamento'
};

/** A route, or whatever else names a page, as a file's name. */
export const fileName = (route: string) => route.replace(/[^\w.-]+/g, '_');

/** Whether a page shows the app's own words alone: one of the above, and all of the settings. */
export const ownWords = (route: string) => OWN_WORDS.includes(route) || /^settings\b/.test(route);
