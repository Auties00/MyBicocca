import type { CrashIssue, Platform } from '@mybicocca/lab-server/protocol';

export const PLATFORM_NAMES: Record<Platform, string> = {
	android: 'Android',
	ios: 'iPhone',
	web: 'Web app'
};

/** The services of the usage data, and what a student can't do without each. */
const SERVICES: Record<string, [name: string, use: string]> = {
	esse3: ['ESSE3', 'Exams, results, fees and study plan'],
	esse3_web: ['ESSE3 website', 'What only its web pages offer'],
	moodle: ['Moodle', 'Courses, files and deadlines'],
	moodle_web: ['Moodle website', 'What only its web pages offer'],
	kaltura: ['Kaltura', 'Recorded lectures'],
	easystaff: ['EasyStaff', 'Timetable and attendance'],
	planning: ['Portale Planning', 'Student desk appointments'],
	affluences: ['Affluences', 'Library seats'],
	compass: ['Compass', 'Canteen account and orders'],
	mensa: ['Mensa', 'Canteen menus'],
	github: ['GitHub', 'New versions of the app']
};

const plain = (id: string) => {
	const words = id.replaceAll('_', ' ');
	return words.charAt(0).toUpperCase() + words.slice(1);
};

export const serviceName = (id: string) => SERVICES[id]?.[0] ?? plain(id);
export const serviceUse = (id: string) => SERVICES[id]?.[1] ?? '';

/** Why something didn't work, in words that follow "it". */
const OUTCOMES: Record<string, string> = {
	ok: 'worked',
	cancelled: 'was cancelled',
	offline: 'had no internet',
	network: "couldn't reach the server",
	timeout: 'got no answer in time',
	relay: 'failed at our relay',
	unavailable: 'met an error of the server',
	auth: 'needed a new sign-in',
	forbidden: "wasn't allowed",
	not_found: 'found nothing there',
	rejected: 'was refused',
	no_file: 'found no file there',
	decode: "got an answer the app can't read",
	unknown: 'failed for an unknown reason'
};
export const outcomeText = (outcome: string) => OUTCOMES[outcome] ?? plain(outcome).toLowerCase();

const JOURNEYS: Record<string, string> = {
	app_start: 'Opening the app',
	sign_in: 'Signing in',
	first_content: 'First calendar after signing in',
	screen_content: 'Filling a screen',
	request: 'Request',
	data_load: 'Loading',
	session_renew: 'Renewing a sign-in',
	exam_book: 'Booking an exam',
	exam_cancel: 'Cancelling an exam booking',
	exam_result_accept: 'Accepting a result',
	exam_result_reject: 'Rejecting a result',
	library_book: 'Booking a library seat',
	library_cancel: 'Cancelling a library seat',
	appointment_book: 'Booking an appointment',
	appointment_cancel: 'Cancelling an appointment',
	questionnaire_confirm: 'Sending a questionnaire',
	quiz_submit: 'Submitting a quiz',
	assignment_submit: 'Submitting an assignment',
	forum_post: 'Posting in a forum',
	course_enrol: 'Enrolling in a course',
	presence_mark: 'Marking attendance',
	studyplan_submit: 'Submitting a study plan',
	payment_start: 'Starting a payment',
	career_switch: 'Switching career',
	mensa_order: 'Ordering a canteen meal',
	mensa_cancel: 'Cancelling a canteen meal',
	mensa_signup: 'Signing up to the canteen'
};
export const journeyName = (name: string) => JOURNEYS[name] ?? plain(name);

/** "services_exams" is the screen "Exams" of the services. */
export const screenName = (screen: string) => plain(screen.replace(/^services_/, ''));

export const CRASH_NAMES: Record<CrashIssue['type'], string> = {
	crash: 'Crash',
	freeze: 'Freeze',
	error: 'Handled error'
};
export const SIGNAL_TEXTS: Record<
	CrashIssue['signals'][number],
	readonly [name: string, tip: string]
> = {
	new: ['New', 'It first happened within the last days'],
	back: ['Back again', 'It was closed in Firebase, but it happens again'],
	early: ['At the start', 'It mostly happens right after opening the app'],
	often: ['Repeats', 'The same people meet it many times']
};

/** "0.4%", "12%", and never "0%" for something that did happen. */
export function percent(part: number, whole: number): string {
	if (whole === 0) return '–';
	const share = (100 * part) / whole;
	if (part > 0 && share < 0.1) return '<0.1%';
	if (part < whole && share > 99.9) return '>99.9%';
	return `${share.toLocaleString('en-GB', { maximumFractionDigits: share < 10 || share > 90 ? 1 : 0 })}%`;
}

/** "99.84%": where the hundredths matter. Only all of them are 100%, however few are missing. */
export const fineShare = (n: number) =>
	n >= 100
		? '100%'
		: `${Math.min(n, 99.99).toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}%`;

/** Below this, more than one in twenty had a crash. */
export const FAIR_SHARE = 95;

/** The colour of a share that had no crash. */
export const shareColor = (n: number) =>
	n >= 100 ? 'var(--success)' : n >= FAIR_SHARE ? 'var(--figure-fair)' : 'var(--figure-bad)';

/** "340 ms", "1.2 s". */
export const duration = (ms: number) =>
	ms < 1000
		? `${Math.round(ms)} ms`
		: `${(ms / 1000).toLocaleString('en-GB', { maximumFractionDigits: ms < 10_000 ? 1 : 0 })} s`;

export const count = (n: number, one: string, many = `${one}s`) =>
	`${n.toLocaleString('en-GB')} ${n === 1 ? one : many}`;
