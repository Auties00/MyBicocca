// What a student does, written once and run by every driver: WebdriverIO, SafariDriver, XCUITest and
// Android. Steps find controls as a person does, by what they say, so they survive a restyle.
//   press  a control, native where the driver can   fill   a field, with text
//   see    something that must appear               gone   something that must disappear
//   at     the address the app must reach
/** One thing a student does or expects. Which fields it has depends on `do`. */
export type Step = {
	do: 'press' | 'fill' | 'see' | 'gone' | 'at' | 'key';
	/** The controls it is about: `press`, `fill`, `see` and `gone`. */
	css?: string;
	/** What the control must say, in part: `press` and `see`. */
	text?: string;
	/** What to type: `fill`. */
	value?: string;
	/** A pattern for the address's path: `at`. */
	path?: string;
	/** The key: `key`. */
	key?: string;
	/** How long to look for the control, in milliseconds, when not the default. */
	timeout?: number;
};
/** A layer that opens over a page, and the steps that open it. */
export type Layer = {
	name: string;
	uses: string[];
	route: string;
	open: Step[];
	/** Typed into the layer once it is open. */
	fill?: Step;
	/** What the browser must offer for the layer to open at all. */
	needs?: 'video' | 'camera';
	wide?: boolean;
	phone?: boolean;
};
/** A task done from one end to the other. */
export type Flow = {
	name: string;
	route: string;
	steps: Step[];
	/** Run on the production build rather than the demo. */
	prod?: boolean;
	draft?: boolean;
};

const press = (css: string, text?: string): Step => ({ do: 'press', css, text });
const fill = (css: string, value: string): Step => ({ do: 'fill', css, value });
const see = (css: string, text?: string): Step => ({ do: 'see', css, text });
const gone = (css: string): Step => ({ do: 'gone', css });
const at = (path: string): Step => ({ do: 'at', path });

import { PASSWORD, USERNAME } from './university.ts';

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

/**
 * Each layer that opens over a page: dialogs, sheets, menus, popovers and full-screen viewers.
 * `uses` names the component that renders it, for the test that looks for layers nobody opens.
 * `wide` runs it only where the app shows its desktop layout, `phone` only on the phone layout.
 */
export const layers: Layer[] = [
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
		uses: ['attendance/components/CheckInPage'],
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
];

/** What must work from one end to the other. The demo keeps what they change until it reloads. */
export const flows: Flow[] = [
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
];
