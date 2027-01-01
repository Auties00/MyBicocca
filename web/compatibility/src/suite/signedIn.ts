// The production build past the onboarding, signed in as a student does (config/scenarios.ts `toCalendar`), on the
// few targets config/matrix.ts names (`SIGNED_IN`): the sign-in, and three tasks that write to the university. The
// university is the stand-in (site/university.ts), which keeps what is written until the scenario ends: a page
// loaded again shows what it kept, not what the app remembers. Nothing leaves the machine.
import { SIGNED_IN } from '../config/matrix.ts';
import { whole } from '../config/parts.ts';
import { DIALOG, toCalendar } from '../config/scenarios.ts';
import type { Step, Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { DESKTOP, resize } from './boxes.ts';
import { noAlerts, shown, visit } from './visit.ts';
import { runSteps } from './steps.ts';
import { until } from './wait.ts';

/** Whether the target uses the production build signed in. */
export const signedIn = (target: Pick<Target, 'id'>) => SIGNED_IN.includes(whole(target));

/** Signs in on the production build, in a desktop's window or the phone's own screen, up to the calendar. */
export async function signIn(d: Device, site: Site) {
	if (d.window && d.info.platform === 'desktop') await resize(d, DESKTOP);
	await visit(d, site, 'login', { build: 'prod' });
	await runSteps(d, toCalendar);
}

/**
 * A day with lessons, `yyyy-MM-dd`: today, or the next that has any. The production build keeps the real date,
 * and the stand-in's timetable, the demo's, has none at the weekend and on 8 December.
 */
export function lessonDay(now = new Date()): string {
	const day = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
	const free = () => [0, 6].includes(day.getUTCDay()) || (day.getUTCMonth() === 11 && day.getUTCDate() === 8);
	while (free()) day.setUTCDate(day.getUTCDate() + 1);
	return day.toISOString().slice(0, 10);
}

const press = (css: string, text?: string): Step => ({ do: 'press', css, text });
const fill = (css: string, value: string): Step => ({ do: 'fill', css, value });
const see = (css: string, text?: string): Step => ({ do: 'see', css, text });
const gone = (css: string): Step => ({ do: 'gone', css });
const at = (path: string): Step => ({ do: 'at', path });
const reload: Step = { do: 'reload' };

/** Opens a page of the production build in the session, and waits for its content: no error may show. */
async function open(d: Device, site: Site, route: string) {
	await d.open(site.url('prod', route));
	await shown(d, route);
	await noAlerts(d, route);
}

/**
 * An assignment not handed in yet ("Progetto: interprete"): a file, the statement, and the hand-in. Loaded again,
 * the page says it is handed in, with the file, as Moodle's stand-in has it.
 */
export async function handIn(d: Device, site: Site) {
	const page = 'elearning/5105/assignment/51050';
	const file = 'relazione.pdf';
	await open(d, site, page);
	await runSteps(d, [press('main a', 'Aggiungi consegna'), see('main button', 'Scegli file')]);
	if (!(await d.call('attach', ['main input[type=file]', file, 'application/pdf', '%PDF-1.4\n%%EOF\n']))) throw Error('No field for the file');
	await runSteps(d, [
		see('main', file),
		press('main button', 'Invia'),
		press(DIALOG + ' label', 'lavoro originale'),
		press(DIALOG + ' footer button', 'Invia'),
		gone(DIALOG),
		at(`^/${page}$`),
		see('main', 'Consegnato'),
		reload,
		see('main', 'Consegnato'),
		see('main', file)
	]);
	await noAlerts(d, page);
}

/** A discussion opened in a course's forum, and answered; loaded again, both are there, and the forum lists it. */
export async function writeInForum(d: Device, site: Site) {
	const forum = 'elearning/5101/forum/7501';
	const [subject, question, answer] = ['Prova del forum', 'Qualcuno ha gli appunti di oggi?', 'Trovati, grazie lo stesso.'];
	await open(d, site, `${forum}/new`);
	await runSteps(d, [
		fill('main form.composer input[required]', subject),
		fill('main form.composer [contenteditable]', question),
		press('main form.composer button[type=submit]', 'Pubblica'),
		at(`^/${forum}/\\d+$`),
		see('main .posts', question),
		press('main button.reply-box'),
		fill('main form.composer [contenteditable]', answer),
		press('main form.composer button[type=submit]', 'Rispondi'),
		gone('main form.composer'),
		reload,
		see('main .posts', question),
		see('main .posts', answer)
	]);
	await noAlerts(d, `${forum}, the new discussion`);
	await open(d, site, forum);
	await runSteps(d, [see('main', subject)]);
}

/**
 * An appointment at a desk, at its first free time, booked and then cancelled: in between the desk no longer offers
 * that time, and afterwards it does again.
 */
export async function bookAndCancel(d: Device, site: Site) {
	const desk = 'services/appointments/book/62';
	const free = 'main label.slot:not(.taken)';
	await open(d, site, desk);
	await runSteps(d, [press(free), see('main label.slot.picked')]);
	const time = await until(() => d.call('written', ['main label.slot.picked input'], { again: true }), (value) => !!value, 'the time picked');
	const offered = (taken: boolean) =>
		until(
			() => d.call('exists', [`main label.slot${taken ? '.taken' : ':not(.taken)'} input[value="${time}"]`], { again: true }),
			(there) => there,
			`the time booked to be ${taken ? 'taken' : 'free again'} at the desk`
		);
	// Where the pane has one column the form is a step of its own; else it stands beside the times.
	if ((await d.call('seek', [{ css: 'main button', text: 'Continua' }])) === 'found') await runSteps(d, [press('main button', 'Continua')]);
	await runSteps(d, [
		fill('main form textarea', 'Certificato di iscrizione'),
		press('main form .consent .checkbox'),
		press('main form button[type=submit]', 'Prenota'),
		press(DIALOG + ' footer button', 'Prenota'),
		at('^/services/appointments/BK-\\d+$'),
		see('main', 'Appuntamento confermato')
	]);
	await noAlerts(d, 'the booked appointment');
	await open(d, site, desk);
	await offered(true);
	await open(d, site, 'services/appointments');
	await runSteps(d, [
		press('main a[href*="/appointments/BK-"]'),
		at('^/services/appointments/BK-\\d+$'),
		press('main button', 'Annulla appuntamento'),
		press(DIALOG + ' .buttons button:last-child'),
		see('main', 'Appuntamento annullato')
	]);
	await noAlerts(d, 'the cancelled appointment');
	await open(d, site, desk);
	await offered(false);
}
