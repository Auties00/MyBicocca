// What a student does, written once and run by every device: the layers that open over a page and the
// tasks done from one end to the other. Steps find controls as a person does, by what they say, so
// they survive a restyle (see Step in schema.ts). Parsed when imported, so a malformed entry or a
// repeated name fails loudly.
import { z } from 'zod';
import { Flow, Layer, type Step } from './schema.ts';

/**
 * The student the production build signs in as. The university stand-in (src/site) accepts this
 * password alone; the account is the demo's invented one, and nothing leaves the machine.
 */
export const USERNAME = 'm.rossi99@campus.unimib.it';
export const PASSWORD = 'prova-ci';

const press = (css: string, text?: string): Step => ({ do: 'press', css, text });
const fill = (css: string, value: string): Step => ({ do: 'fill', css, value });
const see = (css: string, text?: string): Step => ({ do: 'see', css, text });
const gone = (css: string): Step => ({ do: 'gone', css });
const at = (path: string): Step => ({ do: 'at', path });

/** An open modal dialog, whatever renders it. */
export const DIALOG = 'dialog[open]';
const confirm = press(DIALOG + ' .buttons button:last-child');
const primary = press(DIALOG + ' footer button:last-child');
const LIBRARY = 'services/library/4912615d-501b-4c4e-a2a7-ccaec81c5429';
const startQuiz = [
	press('main button', 'Inizia il tentativo'),
	confirm,
	see('main input[type=radio]')
];
const startAssignment = [
	press('main button', 'Inizia il compito'),
	confirm,
	see('main [contenteditable]')
];

/** A list of `schema`, failing with every name used twice. */
function listOf<T extends { name: string }>(schema: z.ZodType<T>, what: string) {
	return z.array(schema).superRefine((all, ctx) => {
		const names = all.map((item) => item.name);
		const twice = names.filter((name, i) => names.indexOf(name) !== i);
		if (twice.length)
			ctx.addIssue({ code: 'custom', message: `${what} named twice: ${twice.join(', ')}` });
	});
}

/**
 * Each layer that opens over a page: dialogs, sheets, menus, popovers and full-screen viewers.
 * `uses` names the components that render it (under the web app's `src/lib` or `src/lib/features`),
 * for the test that finds layers nobody opens. `wide` runs it only where the app shows its desktop
 * layout, `phone` only on the phone layout.
 */
export const layers: readonly Layer[] = listOf(Layer, 'Layers').parse([
	{
		name: 'pin-create',
		uses: ['settings/components/security/PinDialog'],
		route: 'settings/security',
		open: [press('[name=app-lock]:not(:checked) + .art')]
	},
	{
		name: 'account',
		uses: ['shell/AccountMenu'],
		route: 'services',
		open: [press('button.account, button.avatar, button.avatar-button')]
	},
	{
		name: 'sign-out',
		uses: ['shell/AccountMenu'],
		route: 'services',
		open: [press('button.account, button.avatar, button.avatar-button'), press('button', 'Esci')]
	},
	{
		name: 'search',
		uses: ['shell/CommandPalette'],
		route: 'services',
		open: [press('button[aria-label^=Cerca], button.search', '')],
		fill: fill(DIALOG + ' input', 'Basi')
	},
	{
		name: 'event',
		uses: ['calendar/components/EventOverlay', 'calendar/components/EventPopover'],
		route: 'calendar?view=day',
		open: [press('button.card', 'Basi di Dati')]
	},
	{
		name: 'quiz-start',
		uses: ['quiz/components/QuizAction'],
		route: 'elearning/5101/quiz/6201',
		open: [press('main button', 'Inizia il tentativo')]
	},
	{
		name: 'quiz-leave',
		uses: ['quiz/components/AttemptPage'],
		route: 'elearning/5101/quiz/6201',
		open: [...startQuiz, press('button[aria-label="Esci dal tentativo"]')]
	},
	{
		name: 'assignment-start',
		uses: ['assignment/components/StartDialog'],
		route: 'elearning/5104/assignment/51040',
		open: [press('main button', 'Inizia il compito')]
	},
	{
		name: 'file-menu',
		uses: ['course/components/content/ModuleRow'],
		route: 'elearning/5101/content',
		open: [
			press('main button.toggle[aria-expanded=false]'),
			press('main button[aria-label^="Altre azioni"]')
		]
	},
	{
		name: 'attachment-menu',
		uses: ['assignment/components/FileList'],
		route: 'elearning/5103/assignment/51030',
		open: [press('main button[aria-label^="Altre azioni"]')]
	},
	{
		name: 'open-with',
		uses: ['course/components/FileDialogs'],
		route: 'elearning/5101/content',
		open: [
			press('main button.toggle[aria-expanded=false]'),
			press('main button[aria-label^="Altre azioni"]'),
			press('[role=menuitem]', 'Apri con')
		]
	},
	{
		name: 'folder',
		uses: ['course/components/content/FolderDialog'],
		route: 'elearning/5101/content?folder=510113',
		open: []
	},
	{
		name: 'enrol',
		uses: ['elearning/components/catalog/EnrolDialog'],
		route: 'elearning/catalog?q=Reti',
		open: [press('main button.knob')]
	},
	{
		name: 'player-menu',
		needs: 'video',
		uses: ['course/components/video/Player'],
		route: 'elearning/5101/video/510131',
		open: [{ ...press('button[aria-label="Impostazioni di riproduzione"]'), timeout: 60000 }]
	},
	{
		name: 'draft-discard',
		uses: ['forum/components/Composer'],
		route: 'elearning/5101/forum/7501/new',
		open: [fill('main input:not([type=file])', 'Orario'), press('main button', 'Annulla')]
	},
	{
		name: 'plan-print',
		uses: ['studyplan/components/StudyPlanPage'],
		route: 'services/study-plan',
		open: [press('button', 'Stampa')]
	},
	{
		name: 'scanner',
		needs: 'camera',
		// The check-in page's component, renamed from CheckInPage in the web app.
		uses: ['attendance/components/CheckIn'],
		route: 'services/attendance/check-in',
		open: [press('main button', 'Scansiona')]
	},
	{
		name: 'result-accept',
		uses: ['results/components/ResultDetail'],
		route: 'services/results/1001031',
		open: [press('main button', 'Accetta')]
	},
	{
		name: 'result-refuse',
		uses: ['results/components/ResultDetail'],
		route: 'services/results/1001031',
		open: [press('main button', 'Rifiuta')]
	},
	{
		name: 'exam-book',
		uses: ['exams/components/BookingPage'],
		route: 'services/exams/book?call=10001-25103-1&course=E3101Q108',
		open: [press('main button', 'Prenota questo appello')]
	},
	{
		name: 'exam-cancel',
		uses: ['exams/components/CallDetail'],
		route: 'services/exams/10001-25104-1',
		open: [press('main button', 'Annulla prenotazione')]
	},
	{
		name: 'questionnaire-leave',
		uses: ['questionnaires/components/CompilePage'],
		route: 'services/questionnaires/25102/1',
		open: [
			press('main button', 'Inizia'),
			press('main label', 'Più della metà'),
			press('.topbar a, main a', 'Basi di Dati')
		]
	},
	{
		name: 'appointment-add',
		uses: ['appointments/components/AddBookingDialog'],
		route: 'services/appointments',
		open: [press('main button', 'Aggiungila con codice')]
	},
	{
		name: 'appointment-cancel',
		uses: ['appointments/components/ReservationPage'],
		route: 'services/appointments/BK-48213',
		open: [press('main button', 'Annulla appuntamento')]
	},
	{
		name: 'appointment-qr',
		uses: ['appointments/components/QrViewer'],
		route: 'services/appointments/BK-48213',
		open: [press('button.qr')]
	},
	{
		name: 'library-menu',
		uses: ['library/components/LibraryHome'],
		route: 'services/library',
		open: [press('main button[aria-haspopup=menu]')]
	},
	{
		name: 'library-unlink',
		uses: ['library/components/LibraryHome'],
		route: 'services/library',
		open: [press('main button[aria-haspopup=menu]'), press('[role=menuitem]', 'Scollega')]
	},
	{
		name: 'library-check-in',
		uses: ['library/components/CheckInDialog'],
		route: 'services/library/bookings/9001',
		open: [press('main button', 'Verifica presenza')]
	},
	{
		name: 'library-cancel',
		uses: ['library/components/ReservationPage'],
		route: 'services/library/bookings/9001',
		open: [press('main button', 'Cancella prenotazione')]
	},
	{
		name: 'dish',
		uses: ['mensa/components/MensaPage'],
		route: 'services/mensa',
		open: [press('main button.dish-name')],
		phone: true
	},
	{
		name: 'fee-pay',
		uses: ['payments/components/InvoiceActions'],
		route: 'services/fees/6003',
		open: [press('main button', 'Paga con pagoPA')]
	},
	{
		name: 'file-type',
		uses: ['settings/components/files/FilesPage'],
		route: 'settings/files',
		open: [press('main button', 'PDF')]
	},
	{
		name: 'shortcuts',
		uses: ['shell/ShortcutsDialog'],
		route: 'services',
		open: [{ do: 'key', key: '?' }],
		wide: true
	}
]);

/** What must work from one end to the other. The demo keeps what they change until it reloads. */
export const flows: readonly Flow[] = listOf(Flow, 'Flows').parse([
	{
		// The PIN is asked one field at a time, so that no browser takes the dialog for a new account's
		// password and covers it with a strong password offer (Safari did, with PIN and confirmation
		// side by side): the same field comes back for the confirmation.
		name: 'app-lock-pin',
		route: 'settings/security',
		steps: [
			press('[name=app-lock]:not(:checked) + .art'),
			fill(DIALOG + ' input[data-autofocus]', '2468'),
			primary,
			see(DIALOG + ' input[data-autofocus]'),
			fill(DIALOG + ' input[data-autofocus]', '2468'),
			primary,
			gone(DIALOG),
			see('[name=app-lock]:checked + .art')
		]
	},
	{
		// The only ones on the production build: the demo signs itself in.
		name: 'sign-in-refused',
		prod: true,
		route: 'login',
		steps: [
			fill('input[name=username]', USERNAME),
			fill('input[name=password]', 'sbagliata'),
			press('form button[type=submit]'),
			see('input[name=password][aria-invalid=true]'),
			at('^/login')
		]
	},
	{
		name: 'sign-in',
		prod: true,
		route: 'login',
		steps: [
			fill('input[name=username]', USERNAME),
			fill('input[name=password]', PASSWORD),
			press('form button[type=submit]'),
			at('^/calendar'),
			see('main h1'),
			press('button.account, button.avatar, button.avatar-button'),
			press('button', 'Esci'),
			confirm,
			at('^/login')
		]
	},
	{
		name: 'exam-booking',
		route: 'services/exams/book?call=10001-25103-1&course=E3101Q108',
		steps: [
			press('main button', 'Prenota questo appello'),
			confirm,
			press('main a', 'Vedi la prenotazione'),
			at('^/services/exams/'),
			see('main h1', 'Sistemi Operativi'),
			press('main button', 'Annulla prenotazione'),
			confirm,
			gone(DIALOG)
		]
	},
	{
		name: 'timetable',
		route: 'calendar?view=week',
		steps: [
			press('button.card', 'Basi di Dati'),
			press('a', 'Apri corso'),
			at('^/elearning/\\d+'),
			see('main h1', 'Basi di Dati')
		]
	},
	{
		// The browser's own history in the middle of a task: back to the timetable, forward to the
		// course again, and a reload that keeps the student where they were.
		name: 'history',
		route: 'calendar?view=week',
		steps: [
			press('button.card', 'Basi di Dati'),
			press('a', 'Apri corso'),
			at('^/elearning/\\d+'),
			see('main h1', 'Basi di Dati'),
			{ do: 'back' },
			at('^/calendar'),
			see('button.card', 'Basi di Dati'),
			{ do: 'forward' },
			at('^/elearning/\\d+'),
			see('main h1', 'Basi di Dati'),
			{ do: 'reload' },
			at('^/elearning/\\d+'),
			see('main h1', 'Basi di Dati')
		]
	},
	{
		name: 'grades',
		route: 'services/results',
		steps: [press('main a', 'Fondamenti'), at('^/services/results/'), see('main h1')],
		draft: true
	},
	{
		name: 'grade-accept',
		route: 'services/results/1001031',
		steps: [press('main button', 'Accetta'), confirm, gone(DIALOG), gone('main .actions button')],
		draft: true
	},
	{
		name: 'quiz',
		route: 'elearning/5101/quiz/6201',
		steps: [...startQuiz, press('main label', 'O(log n)'), see('main input[type=radio]:checked')]
	},
	{
		name: 'assignment',
		route: 'elearning/5104/assignment/51040',
		steps: [
			...startAssignment,
			fill('main [contenteditable]', 'Relazione di prova'),
			press('main button', 'Salva bozza'),
			see('main', 'Relazione di prova')
		]
	},
	{
		name: 'library-seat',
		route: LIBRARY + '/book',
		// A strip of days, or the month where there is room for it.
		steps: [press('main a.zone'), see('main .day-chip, main button.day')]
	},
	{
		name: 'appointment',
		route: 'services/appointments/book/62',
		steps: [press('main button.day.free'), see('main button, main label', ':')]
	},
	{
		name: 'questionnaire',
		route: 'services/questionnaires/25102/1',
		steps: [
			press('main button', 'Inizia'),
			press('main label', 'Più della metà'),
			press('main button', 'Avanti'),
			see('main input[name=q1201]')
		]
	},
	{
		name: 'search',
		route: 'services',
		steps: [
			press('button[aria-label^=Cerca], button.search', ''),
			fill(DIALOG + ' input', 'Basi di Dati'),
			press(DIALOG + ' [role=option]', 'Basi di Dati'),
			gone(DIALOG),
			at('^/(elearning|services|profile|calendar)/')
		]
	},
	{
		name: 'theme',
		route: 'settings/appearance',
		steps: [
			press('input[name=theme-mode][value=dark]'),
			see('html[data-theme=dark]'),
			press('input[name=theme-mode][value=light]'),
			see('html[data-theme=light]')
		]
	},
	{
		name: 'language',
		route: 'settings/language',
		steps: [press('main label', 'English'), see('main h1', 'Language')]
	},
	{
		name: 'app-lock',
		route: 'settings/security',
		steps: [
			press('[name=app-lock]:not(:checked) + .art'),
			fill(DIALOG + ' [data-autofocus]', '4821'),
			fill(DIALOG + ' input:not([data-autofocus])', '4821'),
			primary,
			gone(DIALOG),
			see('[name=app-lock]:checked')
		]
	}
]);
