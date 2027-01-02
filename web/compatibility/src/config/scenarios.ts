// What a student does, written once and run by every device: the layers that open over a page and the
// tasks done from one end to the other. Steps find controls as a person does, by what they say, so
// they survive a restyle (see Step in schema.ts). Parsed when imported, so a malformed entry or a
// repeated name fails loudly.
import { z } from 'zod';
import { calendarFragment, type LinkedCalendar } from './calendarLink.ts';
import { Flow, Layer, type Step } from './schema.ts';

/**
 * The student the production build signs in as. The university stand-in (src/site) accepts this
 * password alone, for Esse3 and for Moodle; the account is the demo's invented one, and nothing leaves
 * the machine.
 */
export const USERNAME = 'm.rossi99@campus.unimib.it';
export const PASSWORD = 'prova-ci';

const press = (css: string, text?: string): Step => ({ do: 'press', css, text });
const fill = (css: string, value: string): Step => ({ do: 'fill', css, value });
const see = (css: string, text?: string): Step => ({ do: 'see', css, text });
const gone = (css: string): Step => ({ do: 'gone', css });
const at = (path: string): Step => ({ do: 'at', path });
const tab = (to: 'opened' | 'page'): Step => ({ do: 'tab', to });
/**
 * E-Learning's sign-in: in the tab it opens, or, where no second window can open (an in-app browser),
 * in the page itself at the sign-in's address, which comes back to the onboarding once signed in.
 */
const toSignIn: Step = { do: 'tab', to: 'opened', here: '^/login/moodle-remote$' };
/** The onboarding's dock: its main control, or its "later". */
const next = (text: string) => press('main button', text);
const title = (text: string) => see('main h1', text);

/** An open modal dialog, whatever renders it. */
export const DIALOG = 'dialog[open]';
const confirm = press(DIALOG + ' .buttons button:last-child');
const primary = press(DIALOG + ' footer button:last-child');
const LIBRARY = 'services/library/4912615d-501b-4c4e-a2a7-ccaec81c5429';
/**
 * The first section of a course that isn't open: opened where it is, or chosen in the list of sections
 * where one stands beside them.
 */
const ANOTHER_SECTION =
	'main button.toggle[aria-expanded=false], main nav a[data-section]:not([aria-current])';
/** An event's details as a popover beside its card (wide layouts; a phone opens a sheet instead). */
const EVENT_BESIDE = { panel: '[data-event-details]', anchor: 'button.card.selected[data-event]' };
export const startQuiz = [
	press('main button', 'Inizia il tentativo'),
	confirm,
	see('main input[type=radio]')
];
/**
 * The onboarding as a student starts it, on the sign-in page (the demo's tour, `login?tour`, is the
 * same first launch): the welcome, the language, the palette and light or dark as they come, then the
 * Esse3 sign-in in its dialog.
 */
export const toEsse3: readonly Step[] = [
	next('Inizia'),
	title('Scegli la lingua'),
	next('Continua'),
	title('Scegli il tuo stile'),
	next('Continua'),
	title('Scegli la luminosità'),
	next('Continua'),
	title('Collega Esse3'),
	next('Accedi a Esse3')
];
/** After Esse3: the careers (the demo student has two open), and the courses of the first, a year at a time. */
const toElearning = [
	gone(DIALOG),
	title('Le tue carriere'),
	next('Continua'),
	title('Corsi del 2° anno'),
	next('Continua'),
	title('Corsi del 3° anno'),
	next('Continua'),
	title('Collega E-Learning')
];
/** The production sign-in up to the E-Learning step: Esse3 signed in to, the careers and courses gone through. */
const toEsse3Signed: readonly Step[] = [
	...toEsse3,
	fill(DIALOG + ' input[name=username]', USERNAME),
	fill(DIALOG + ' input[name=password]', PASSWORD),
	press(DIALOG + ' button[type=submit]'),
	...toElearning
];
/** After E-Learning: its courses, then friends' calendars left for later, up to the three services in one step. */
const toServices = [
	title('E-Learning ·'),
	next('Continua'),
	title('Calendari dagli amici'),
	next('Magari dopo'),
	title('Servizi aggiuntivi')
];
const toProtection = [...toServices, next('Continua'), title('Bloccare MyBicocca?')];
/** The whole sign-in on the production build, from the sign-in page to the calendar. */
export const toCalendar: readonly Step[] = [
	...toEsse3Signed,
	next('Accedi con UniMiB'),
	toSignIn,
	fill('input[name=j_username]', USERNAME),
	fill('input[name=j_password]', PASSWORD),
	press('button', 'Accedi'),
	// Back in the onboarding (the tab closed, or the page came back), E-Learning signed in: its
	// courses' step shows only once it is (toServices' first title).
	tab('page'),
	...toProtection,
	next('Non ora'),
	title('Configurazione completata'),
	next("Entra nell'app"),
	at('^/calendar'),
	// The calendar's own control: the production build keeps the real date, and a Sunday has no lessons.
	see('main button', 'Vedi calendari')
];
/**
 * Where the onboarding's layers start: the demo's tour on its palette step, the latest an address can
 * name (the app's stepUrl.svelte.ts resumes only the language and theme steps; the ones after Esse3
 * hold what was signed in to, in memory). One full first launch stays as a flow of its own.
 */
const TOUR = 'login?tour&step=theme';
/** From the palette to the Esse3 dialog: no title between controls whose words differ. */
const tourToEsse3 = [next('Continua'), title('Scegli la luminosità'), next('Continua'), next('Accedi a Esse3')];
/**
 * The demo's tour past E-Learning: its Esse3 dialog comes with the demo student's credentials filled
 * in, and it signs in to Moodle itself, with no tab.
 */
const tourAfterElearning = [
	...tourToEsse3,
	press(DIALOG + ' button[type=submit]'),
	...toElearning,
	next('Accedi con UniMiB')
];
/**
 * CoffeecApp, signed in to as the demo lets anyone: its panels (`#balance`, `#top-up`, `#tag`,
 * `#account`, `#cards`) then show. The demo's account has €2.85, a Visa ending 4242 and a linked tag.
 */
export const coffeecApp: readonly Step[] = [
	fill('main input[type=tel]', '3330000000'),
	fill('main input[type=password]', 'demo'),
	press('main button[type=submit]', 'Accedi'),
	see('main #balance button', 'Usa un distributore')
];
/**
 * The same on the address of one of its parts (`services/coffeecapp?view=tag`): a page of its own on
 * phones and tablets, and on a desktop the panel brought into sight among the others.
 */
const coffeecAppAt = (part: 'tag' | 'cards' | 'account'): readonly Step[] => [
	...coffeecApp.slice(0, -1),
	see(`main #${part} button`)
];
/** CoffeecApp's wallet: its balance as the page writes it. */
const balance = (euros: string) => see('main #balance .balance', euros);
/**
 * At an online machine, from the dispenser dialog's code field: the demo's machine by its code, the
 * session open, the vend and the session's end, and the vend (€0.30) taken from the balance.
 */
const dispense = [
	fill(DIALOG + ' input', 'DEMO-01'),
	press(DIALOG + ' footer button', 'Collegati'),
	see(DIALOG + ' .lead', 'Collegato'),
	see(DIALOG + ' .lead', 'Sessione terminata'),
	press(DIALOG + ' footer button', 'Fatto'),
	gone(DIALOG),
	balance('2,55 €')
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
		open: [press('[name=app-lock]:not(:checked)')]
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
		open: [press('button.account, button.avatar, button.avatar-button'), press('button', 'Esci')],
		shows: see(DIALOG + ' h2', 'Uscire da')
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
		open: [press('button.card', 'Basi di Dati')],
		beside: EVENT_BESIDE
	},
	{
		// The week's details, where the strip of weeks scrolls under them (Chrome 133 to 138 placed them
		// a week to the right, Firefox 162 half out of the window).
		name: 'event-week',
		uses: ['calendar/components/EventPopover'],
		route: 'calendar?view=week',
		open: [press('button.card', 'Basi di Dati')],
		wide: true,
		beside: EVENT_BESIDE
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
			press(ANOTHER_SECTION),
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
			press(ANOTHER_SECTION),
			press('main button[aria-label^="Altre azioni"]'),
			press('[role=menuitem]', 'Apri con')
		],
		shows: see(DIALOG)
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
		name: 'scanner',
		needs: 'camera',
		// The check-in is a sheet itself on a narrow window: the scanner opens over it.
		uses: ['attendance/components/CheckInScanner'],
		route: 'services/attendance/check-in',
		open: [press('main button', 'Scansiona')],
		shows: see('dialog.scanner[open]')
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
		uses: ['exams/components/CallDetail'],
		route: 'services/exams/book?call=10001-25103-1&course=E3101Q108',
		open: [press('main button', 'Prenota questo appello')]
	},
	{
		name: 'exam-cancel',
		uses: ['exams/components/BookingPage'],
		route: 'services/exams/10001-25104-1',
		// From 600 px the booking is a pane over the list, a dialog itself.
		open: [press('main button', 'Annulla prenotazione')],
		shows: see(DIALOG + ' h2', 'Annullare la prenotazione?')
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
		name: 'appointment-cancel',
		uses: ['appointments/components/ReservationPage'],
		route: 'services/appointments/BK-48213',
		open: [press('main button', 'Annulla appuntamento')],
		shows: see(DIALOG + ' h2', 'Annullare')
	},
	{
		name: 'appointment-qr',
		uses: ['appointments/components/QrViewer'],
		route: 'services/appointments/BK-48213',
		open: [press('button.qr')],
		shows: see('dialog.viewer[open]')
	},
	{
		name: 'library-menu',
		uses: ['library/components/LibraryMenu'],
		route: 'services/library',
		open: [press('main button[aria-haspopup=menu]')],
		// Phones have these as rows of the page.
		wide: true
	},
	{
		name: 'library-unlink',
		uses: ['library/components/AccountPage'],
		route: 'services/library/account',
		open: [press('main button', 'Esci')]
	},
	{
		name: 'library-bookings-menu',
		uses: ['library/components/LibraryMenu'],
		route: 'services/library/bookings',
		open: [press('main button[aria-haspopup=menu]')],
		wide: true
	},
	{
		// From 600 px a booking opens over its lists; on phones it is a page.
		name: 'library-booking',
		uses: ['library/components/BookingPane'],
		route: 'services/library/bookings',
		open: [press('main .bookings a[href$="/bookings/8990"]')],
		shows: see(DIALOG + ' h2', 'Dettaglio prenotazione'),
		wide: true
	},
	{
		name: 'library-menu-unlink',
		uses: ['library/components/LibraryMenu'],
		route: 'services/library',
		open: [press('main button[aria-haspopup=menu]'), press('[role=menuitem]', 'Esci')],
		shows: see(DIALOG + ' h2', 'Uscire dall’account della biblioteca?'),
		wide: true
	},
	{
		name: 'library-check-in-list',
		uses: ['library/components/CheckInDialog'],
		route: 'services/library/bookings',
		open: [press('main button', 'Verifica presenza')]
	},
	{
		name: 'library-check-in',
		uses: ['library/components/CheckInDialog'],
		route: 'services/library/bookings/9001',
		// The booking's own button: from 600 px it lies in a pane over the list, which has one too.
		open: [press('main .side button', 'Verifica presenza')],
		shows: see(DIALOG + ' h2', 'Verifica la presenza')
	},
	{
		name: 'library-cancel',
		uses: ['library/components/ReservationPage'],
		route: 'services/library/bookings/9001',
		open: [press('main button', 'Cancella prenotazione')],
		shows: see(DIALOG + ' h2', 'Cancellare la prenotazione?')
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
		name: 'onboarding-esse3',
		uses: ['auth/components/OnboardingModals'],
		route: TOUR,
		open: tourToEsse3
	},
	{
		name: 'onboarding-mensa',
		uses: ['auth/components/OnboardingModals'],
		route: TOUR,
		open: [...tourAfterElearning, ...toServices, press('main .step-list button', 'Mensa')]
	},
	{
		name: 'onboarding-coffeecapp',
		uses: ['auth/components/OnboardingModals'],
		route: TOUR,
		open: [...tourAfterElearning, ...toServices, press('main .step-list button', 'CoffeecApp')]
	},
	{
		name: 'onboarding-pin',
		uses: ['auth/components/OnboardingModals', 'settings/components/security/PinField'],
		route: TOUR,
		open: [...tourAfterElearning, ...toProtection, next('Attiva blocco')]
	},
	{
		name: 'calendars',
		uses: ['calendar/components/CalendarsSheet', 'calendar/components/CalendarList'],
		route: 'calendar?view=week',
		open: [press('main button', 'Vedi calendari')]
	},
	{
		// A menu opened inside a sheet: under it, out of sight, in browsers without popovers of their own.
		name: 'calendar-menu',
		uses: ['calendar/components/CalendarList'],
		route: 'calendar?view=week',
		open: [press('main button', 'Vedi calendari'), press(DIALOG + ' button[aria-label="Altre azioni per Lezioni"]')],
		shows: see('[popover] [role=menu]')
	},
	{
		name: 'calendar-import',
		uses: ['calendar/components/CalendarsSheet', 'calendar/components/CalendarLinkForm'],
		route: 'calendar?view=week',
		open: [press('main button', 'Vedi calendari'), press(DIALOG + ' button[aria-label=Importa]')],
		shows: see(DIALOG + ' h2', 'Importa calendario')
	},
	{
		name: 'calendar-export',
		uses: ['calendar/components/CalendarsSheet', 'calendar/components/ExportPane', 'calendar/components/ExportFoot'],
		route: 'calendar?view=week',
		open: [press('main button', 'Vedi calendari'), press(DIALOG + ' button[aria-label=Esporta]')],
		shows: see(DIALOG + ' h2', 'Esporta calendari')
	},
	{
		name: 'calendar-share',
		uses: ['calendar/components/ShareDialog'],
		route: 'calendar?view=week',
		open: [press('main button', 'Vedi calendari'), press(DIALOG + ' button[aria-label=Condividi]')],
		shows: see(DIALOG + ' h2', 'Condividi')
	},
	{
		name: 'coffeecapp-profile',
		uses: ['coffeecapp/components/AccountPanel', 'coffeecapp/components/EditProfileDialog'],
		route: 'services/coffeecapp?view=account',
		open: [...coffeecAppAt('account'), press('main #account button', 'Modifica profilo')]
	},
	{
		name: 'coffeecapp-password',
		uses: ['coffeecapp/components/AccountPanel', 'coffeecapp/components/ChangePasswordDialog'],
		route: 'services/coffeecapp?view=account',
		open: [...coffeecAppAt('account'), press('main #account button', 'Cambia password')]
	},
	{
		name: 'coffeecapp-card',
		uses: ['coffeecapp/components/CardsPanel'],
		route: 'services/coffeecapp?view=cards',
		open: [...coffeecAppAt('cards'), press('main #cards button[aria-label^="Rimuovi "]')]
	},
	{
		name: 'coffeecapp-unlink',
		uses: ['coffeecapp/components/TagPanel'],
		route: 'services/coffeecapp?view=tag',
		open: [...coffeecAppAt('tag'), press('main #tag button', 'Scollega tag')]
	},
	{
		// Linking a tag over the one linked; with none, "Collega tag" opens the same dialog (the flow).
		name: 'coffeecapp-tag',
		uses: ['coffeecapp/components/TagPanel', 'coffeecapp/components/LinkTagDialog'],
		route: 'services/coffeecapp?view=tag',
		open: [...coffeecAppAt('tag'), press('main #tag button', 'Cambia tag')]
	},
	{
		name: 'coffeecapp-dispenser',
		uses: ['coffeecapp/components/WalletPanel', 'coffeecapp/components/DispenserDialog'],
		scans: true,
		route: 'services/coffeecapp',
		open: [...coffeecApp, press('main #balance button', 'Usa un distributore')]
	},
	{
		name: 'coffeecapp-sign-out',
		uses: ['coffeecapp/components/AccountPanel'],
		route: 'services/coffeecapp?view=account',
		open: [...coffeecAppAt('account'), press('main #account button', 'Esci')]
	},
	{
		name: 'coffeecapp-delete',
		uses: ['coffeecapp/components/AccountPanel'],
		route: 'services/coffeecapp?view=account',
		open: [...coffeecAppAt('account'), press('main #account button', 'Elimina account')]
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
/** A friend's calendar, of the demo student's own programme and year, as a shared link carries it. */
const FRIEND: LinkedCalendar = {
	name: 'Calendario di Giulia',
	academicYear: 2026,
	programCode: 'E3101Q',
	exams: true,
	courses: [
		{ adCod: 'E3101Q109', name: 'Basi di Dati', offerYear: 2026, courseYear: 2, stream: 'T1' },
		{ adCod: 'E3101Q110', name: 'Sistemi Operativi', offerYear: 2026, courseYear: 2, stream: 'T1' },
		{ adCod: 'E3101Q117', name: 'Sicurezza Informatica', offerYear: 2026, courseYear: 3 }
	]
};

/**
 * A shared calendar's link, opened in the browser: the page keeps the calendar from the fragment
 * (decoded with DecompressionStream('deflate-raw'), or fflate where the browser has none), hands it to
 * the calendar, and the calendar shows its preview. The current link adds it; the older `/cartella#…`
 * form shows the same preview, and is let go.
 */
export const calendarFlows: readonly Flow[] = listOf(Flow, 'Calendar flows').parse([
	{
		name: 'calendar-link',
		route: `calendario#${calendarFragment(FRIEND)}`,
		redirect: true,
		steps: [
			at('^/calendar$'),
			see(DIALOG + ' h2', 'Importa calendario'),
			see(DIALOG + ' .name', 'Calendario di Giulia'),
			see(DIALOG, 'Sicurezza Informatica'),
			press(DIALOG + ' button', 'Aggiungi calendario'),
			gone(DIALOG),
			// Said in a toast, which on a phone lies over the calendars' button: it is let go first.
			see('.toaster .message', 'Calendario di Giulia aggiunto'),
			press('.toaster button[aria-label=Ignora]'),
			gone('.toaster .message'),
			press('main button', 'Vedi calendari'),
			see(DIALOG, 'Calendario di Giulia')
		]
	},
	{
		name: 'calendar-link-legacy',
		route: `cartella#${calendarFragment({ ...FRIEND, name: 'Cartella di Giulia', exams: false }, true)}`,
		redirect: true,
		steps: [
			at('^/calendar$'),
			see(DIALOG + ' .name', 'Cartella di Giulia'),
			see(DIALOG, 'Basi di Dati'),
			press(DIALOG + ' button', 'Annulla'),
			gone(DIALOG),
			see('main button', 'Vedi calendari')
		]
	}
]);

export const flows: readonly Flow[] = listOf(Flow, 'Flows').parse([
	{
		// A tap beside a menu opened inside a sheet closes the menu, does nothing else, and the sheet stays.
		// Beside it on the sheet's foot button, which would open another sheet were its click let through;
		// with text twice as large on a phone the menu opens above its button, over the sheet's title
		// (android-29-phone-firefox-3, Firefox 162, first wave). Where the menu lies over the foot instead (a
		// small iPhone with large text: iOS 17.5 iPhone SE, the rented Mac, 27 Dec 2026), on the title.
		name: 'calendar-menu-beside',
		route: 'calendar?view=week',
		steps: [
			press('main button', 'Vedi calendari'),
			press(DIALOG + ' button[aria-label="Altre azioni per Lezioni"]'),
			see('[popover] [role=menu]'),
			{ ...press(DIALOG + ' footer button', 'Segui un corso di studi'), instead: { css: DIALOG + ' h2', text: 'Calendari' } },
			gone('[popover] [role=menu]'),
			see(DIALOG + ' h2', 'Calendari')
		]
	},
	{
		// The PIN is asked one field at a time, so that no browser takes the dialog for a new account's
		// password and covers it with a strong password offer (Safari did, with PIN and confirmation
		// side by side): the same field comes back for the confirmation.
		name: 'app-lock-pin',
		route: 'settings/security',
		steps: [
			press('[name=app-lock]:not(:checked)'),
			fill(DIALOG + ' input[data-autofocus]', '2468'),
			primary,
			// The second step: the dialog's title says so, the field is still just "PIN".
			see(DIALOG + ' [id$=-title]', 'Conferma il PIN'),
			fill(DIALOG + ' input[data-autofocus]', '2468'),
			primary,
			gone(DIALOG),
			see('[name=app-lock]:checked + .art')
		]
	},
	{
		// The only ones on the production build: the demo signs itself in. A wrong password is refused
		// in the dialog, which stays open on the sign-in page.
		name: 'sign-in-refused',
		prod: true,
		route: 'login',
		steps: [
			...toEsse3,
			fill(DIALOG + ' input[name=username]', USERNAME),
			fill(DIALOG + ' input[name=password]', 'sbagliata'),
			press(DIALOG + ' button[type=submit]'),
			see(DIALOG + ' input[name=password][aria-invalid=true]'),
			see(DIALOG + ' input[name=username]'),
			at('^/login')
		]
	},
	{
		// The whole first launch: Esse3, the courses, E-Learning signed in to in the tab it opens (the
		// university's page, mirrored), every service left for later, into the calendar, and out again.
		name: 'sign-in',
		prod: true,
		route: 'login',
		steps: [
			...toCalendar,
			// Then the account's services, read from the university.
			press('nav a', 'Servizi'),
			at('^/services'),
			see('main h1', 'Servizi'),
			press('button.account, button.avatar, button.avatar-button'),
			press('button', 'Esci'),
			confirm,
			at('^/login')
		]
	},
	{
		// Given up: the app's own way back, above the university's page, closes the sign-in's tab (or, in
		// the page itself, goes back), and the onboarding shows its step again, not waiting.
		name: 'sign-in-given-up',
		prod: true,
		route: 'login',
		steps: [
			...toEsse3Signed,
			next('Accedi con UniMiB'),
			toSignIn,
			see('input[name=j_username]'),
			press('main.remote-tab button', 'Torna all’app'),
			tab('page'),
			{ do: 'at', path: '^/login$', lacks: 'moodle_state' },
			gone(DIALOG),
			title('Collega E-Learning')
		]
	},
	{
		// The demo's own first launch: a palette and the dark theme chosen on the way, every service left
		// for later, into the calendar with the demo student's lessons.
		name: 'onboarding',
		route: 'login?tour',
		steps: [
			next('Inizia'),
			title('Scegli la lingua'),
			next('Continua'),
			title('Scegli il tuo stile'),
			press('main [role=radio]', 'Oceano'),
			see('html[data-palette=oceano]'),
			next('Continua'),
			title('Scegli la luminosità'),
			press('main [role=radio]', 'Scuro'),
			see('html[data-theme=dark]'),
			next('Continua'),
			title('Collega Esse3'),
			next('Accedi a Esse3'),
			press(DIALOG + ' button[type=submit]'),
			...toElearning,
			next('Accedi con UniMiB'),
			...toProtection,
			next('Non ora'),
			title('Configurazione completata'),
			next("Entra nell'app"),
			at('^/calendar'),
			see('button.card', 'Basi di Dati')
		]
	},
	// CoffeecApp as the web app has it: the wallet, top-ups, cards, the tag and the dispensers. Creating
	// an account, resetting the password and changing the email or phone are left to CoffeecApp's own
	// app (its service asks for a reCAPTCHA a browser here cannot solve), so no flow does them.
	{
		// The demo's tag unlinked, then another linked by its code.
		name: 'coffeecapp-tag',
		route: 'services/coffeecapp?view=tag',
		steps: [
			...coffeecAppAt('tag'),
			press('main #tag button', 'Scollega tag'),
			confirm,
			gone(DIALOG),
			see('main #tag', 'Nessun tag collegato'),
			press('main #tag button', 'Collega tag'),
			fill(DIALOG + ' input', '04A1B2C3D4E5F6'),
			primary,
			gone(DIALOG),
			see('main #tag .code', '04 A1 B2 C3 D4 E5 F6')
		]
	},
	{
		// On phones the tag, the cards and the account are rows that open pages of their own.
		name: 'coffeecapp-parts',
		route: 'services/coffeecapp',
		phone: true,
		steps: [
			...coffeecApp,
			gone('main #tag'),
			press('main li.row a', 'Tag NFC'),
			see('main #tag button', 'Cambia tag'),
			gone('main #balance'),
			{ do: 'back' },
			{ do: 'at', path: '^/services/coffeecapp$', lacks: 'view=' },
			see('main #balance button', 'Usa un distributore'),
			press('main li.row a', 'Carte salvate'),
			see('main #cards button[aria-label^="Rimuovi "]'),
			{ do: 'back' },
			{ do: 'at', path: '^/services/coffeecapp$', lacks: 'view=' },
			press('main li.row a', 'Account'),
			see('main #account button', 'Modifica profilo')
		]
	},
	{
		// A top-up with the saved card, credited at once.
		name: 'coffeecapp-top-up',
		route: 'services/coffeecapp',
		steps: [
			...coffeecApp,
			press('main #top-up label', '20 €'),
			see('main #top-up input[value="20"]:checked'),
			press('main #top-up button', 'Paga 20,00 €'),
			see('.toaster .message', 'Ricarica di 20,00 € completata'),
			balance('22,85 €')
		]
	},
	{
		// From €50 the demo's bank asks for its check (3-D Secure): the top-up waits, and is credited
		// once the student says the check is done.
		name: 'coffeecapp-top-up-bank-check',
		route: 'services/coffeecapp',
		steps: [
			...coffeecApp,
			press('main #top-up label', '50 €'),
			press('main #top-up button', 'Paga 50,00 €'),
			see('main #top-up', 'La banca chiede una verifica'),
			press('main #top-up button', 'Ho completato la verifica'),
			see('.toaster .message', 'Ricarica di 50,00 € completata'),
			balance('52,85 €')
		]
	},
	{
		// A top-up that got no answer may have been paid: its warning is there after a reload too, and until
		// it is closed the card's button only leads to it.
		name: 'coffeecapp-top-up-no-answer',
		route: 'services/coffeecapp',
		faults: { 'POST *recharge': 'offline' },
		steps: [
			...coffeecApp,
			press('main #top-up label', '20 €'),
			see('main #top-up input[value="20"]:checked'),
			press('main #top-up button', 'Paga 20,00 €'),
			see('main #top-up [role=alert]', 'Non sappiamo se la ricarica'),
			{ do: 'reload' },
			at('^/services/coffeecapp$'),
			see('main #top-up [role=alert]', 'Non sappiamo se la ricarica'),
			press('main #top-up button', 'Paga 10,00 €'),
			press('main #top-up [role=alert] button'),
			gone('main #top-up [role=alert]'),
			balance('2,85 €')
		]
	},
	{
		// An online machine by the code under its QR, typed: with no camera (the targets config/camera.ts
		// gives none) the dialog opens on the code's field. The session opens, the
		// machine vends and ends it (the demo's after three polls), and the vend is taken from the
		// balance.
		name: 'coffeecapp-dispenser',
		route: 'services/coffeecapp',
		needs: 'no-camera',
		steps: [...coffeecApp, press('main #balance button', 'Usa un distributore'), ...dispense]
	},
	{
		// The same where there is a camera (a made-up one, config/camera.ts): the dialog opens on the
		// scanner, which gives way to the field.
		name: 'coffeecapp-dispenser-scanner',
		route: 'services/coffeecapp',
		needs: 'camera',
		steps: [...coffeecApp, press('main #balance button', 'Usa un distributore'), press('button', 'Scrivi il codice'), ...dispense]
	},
	{
		// The fields start empty, as a fill needs (the profile's start filled in: its layer is checked).
		name: 'coffeecapp-password',
		route: 'services/coffeecapp?view=account',
		steps: [
			...coffeecAppAt('account'),
			press('main #account button', 'Cambia password'),
			fill(DIALOG + ' input[autocomplete=current-password]', 'demo'),
			fill(DIALOG + ' .new input', 'Bicocca-2026x'),
			fill(DIALOG + ' input[autocomplete=new-password]:not(.new input)', 'Bicocca-2026x'),
			primary,
			gone(DIALOG),
			see('.toaster .message', 'Password cambiata')
		]
	},
	{
		name: 'coffeecapp-sign-out',
		route: 'services/coffeecapp?view=account',
		steps: [...coffeecAppAt('account'), press('main #account button', 'Esci'), confirm, gone(DIALOG), see('main h2', 'Accedi a CoffeecApp')]
	},
	{
		// The same sign-in where no second window can open: the page goes to E-Learning's sign-in itself,
		// and comes back to the onboarding with E-Learning signed in and the hand-off's state gone from
		// its address.
		name: 'sign-in-same-tab',
		prod: true,
		noWindows: true,
		route: 'login',
		steps: [
			...toEsse3Signed,
			next('Accedi con UniMiB'),
			toSignIn,
			at('^/login/moodle-remote$'),
			fill('input[name=j_username]', USERNAME),
			fill('input[name=j_password]', PASSWORD),
			press('button', 'Accedi'),
			tab('page'),
			{ do: 'at', path: '^/login$', lacks: 'moodle_state' },
			// E-Learning's courses: the step shows only once it is signed in.
			title('E-Learning ·')
		]
	},
	{
		// Left on the way: Back from E-Learning's sign-in, opened in the same tab, comes back to its step
		// in the onboarding with what was done before it kept, and the hand-off's state gone from the
		// address; so does the sign-in's own way back to the app. One Back more is the courses' last year.
		name: 'sign-in-same-tab-abandoned',
		prod: true,
		noWindows: true,
		route: 'login',
		steps: [
			...toEsse3Signed,
			next('Accedi con UniMiB'),
			at('^/login/moodle-remote$'),
			see('main.remote-tab'),
			{ do: 'back' },
			{ do: 'at', path: '^/login$', lacks: 'moodle_state' },
			title('Collega E-Learning'),
			next('Accedi con UniMiB'),
			at('^/login/moodle-remote$'),
			press('main.remote-tab button', 'Torna all’app'),
			{ do: 'at', path: '^/login$', lacks: 'moodle_state' },
			title('Collega E-Learning'),
			{ do: 'back' },
			at('^/login$'),
			title('Corsi del 3° anno')
		]
	},
	{
		// The sign-in failing (the relay's remote browser does not start): the page comes back to the
		// E-Learning step by itself, saying so, with what was done before it kept.
		name: 'sign-in-same-tab-failed',
		prod: true,
		noWindows: true,
		remoteBrowserDown: true,
		route: 'login',
		steps: [
			...toEsse3Signed,
			next('Accedi con UniMiB'),
			see(DIALOG, 'Accesso a E-Learning non riuscito'),
			{ do: 'at', path: '^/login$', lacks: 'moodle_state' },
			press(DIALOG + ' button', 'Chiudi'),
			gone(DIALOG),
			title('Collega E-Learning'),
			{ do: 'back' },
			at('^/login$'),
			title('Corsi del 3° anno')
		]
	},
	{
		// A wrong password, then a SPID provider's page: pages that take the first one's place, so Back
		// from the third is the onboarding's step, as from the first. Then the sign-in, by SPID.
		name: 'sign-in-same-tab-pages',
		prod: true,
		noWindows: true,
		route: 'login',
		steps: [
			...toEsse3Signed,
			next('Accedi con UniMiB'),
			at('^/login/moodle-remote$'),
			fill('input[name=j_username]', USERNAME),
			fill('input[name=j_password]', 'sbagliata'),
			press('button', 'Accedi'),
			see('[role=alert]', 'Le credenziali inserite non sono corrette'),
			press('button', 'Entra con SPID'),
			see('h1', 'Accesso con SPID'),
			{ do: 'back' },
			{ do: 'at', path: '^/login$', lacks: 'moodle_state' },
			title('Collega E-Learning'),
			next('Accedi con UniMiB'),
			at('^/login/moodle-remote$'),
			press('button', 'Entra con SPID'),
			see('h1', 'Accesso con SPID'),
			fill('input[name=j_username]', USERNAME),
			fill('input[name=j_password]', PASSWORD),
			press('button', 'Accedi'),
			tab('page'),
			{ do: 'at', path: '^/login$', lacks: 'moodle_state' },
			title('E-Learning ·')
		]
	},
	{
		// Forward to E-Learning's sign-in again, after coming back from it: a sign-in like the first, and
		// Back from it, each time, is its step in the onboarding with what was done before it kept; then
		// the courses, a year at a time, and the careers. Forward also says the entries are the student's own:
		// ones the page added again on coming back would have dropped the sign-in's, and a browser's Back
		// button skips those until the page is touched, which a driver's Back does not show.
		// Back is pressed once the sign-in is drawn: a browser drops one pressed as its page is swapped in.
		name: 'sign-in-same-tab-forward',
		prod: true,
		noWindows: true,
		route: 'login',
		steps: [
			...toEsse3Signed,
			next('Accedi con UniMiB'),
			at('^/login/moodle-remote$'),
			see('main.remote-tab'),
			{ do: 'back' },
			{ do: 'at', path: '^/login$', lacks: 'moodle_state' },
			title('Collega E-Learning'),
			{ do: 'forward' },
			at('^/login/moodle-remote$'),
			see('main.remote-tab'),
			{ do: 'back' },
			at('^/login$'),
			title('Collega E-Learning'),
			{ do: 'forward' },
			at('^/login/moodle-remote$'),
			see('main.remote-tab'),
			{ do: 'back' },
			at('^/login$'),
			title('Collega E-Learning'),
			{ do: 'back' },
			at('^/login$'),
			title('Corsi del 3° anno'),
			{ do: 'back' },
			at('^/login$'),
			title('Corsi del 2° anno'),
			see('main', '6 selezionati'),
			{ do: 'back' },
			at('^/login$'),
			title('Le tue carriere')
		]
	},
	{
		name: 'exam-booking',
		route: 'services/exams/book?call=10001-25103-1&course=E3101Q108',
		steps: [
			press('main button', 'Prenota questo appello'),
			confirm,
			press('main a', 'Vedi la prenotazione'),
			// The booking's own address, not the one booked from (/services/exams/book matches the shorter
			// pattern and has the same h1): a missed press is told here, not two steps later. On a phone it
			// is a page, from 600 px a pane over the list.
			at('^/services/exams/(?!book$)[^/]+$'),
			see('main h1, main dialog[open] h2', 'Sistemi Operativi'),
			press('main button', 'Annulla prenotazione'),
			confirm,
			// The question goes; the booking stays open where it was, and says that it is cancelled.
			gone(DIALOG + ' .buttons'),
			see('main h2', 'Prenotazione annullata')
		]
	},
	{
		// A booking that got no answer: the page says so, after a reload too, and asks for no other before
		// that is closed (a dialog open over the warning would keep the press from its button).
		name: 'exam-booking-no-answer',
		route: 'services/exams/book?call=10001-25103-1&course=E3101Q108',
		faults: { 'POST *iscritti': 'offline' },
		steps: [
			press('main button', 'Prenota questo appello'),
			confirm,
			gone(DIALOG),
			see('main [role=alert]', 'Non sappiamo se Esse3'),
			{ do: 'reload' },
			at('^/services/exams/book$'),
			see('main [role=alert]', 'Non sappiamo se Esse3'),
			press('main button', 'Prenota questo appello'),
			press('main [role=alert] button'),
			gone('main [role=alert]'),
			press('main button', 'Prenota questo appello'),
			see(DIALOG)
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
		// A result still to decide (the archive is a tab of its own on a phone), its detail a page of its
		// own or a panel beside the list.
		steps: [
			press('main a', 'Sicurezza Informatica'),
			at('^/services/results/'),
			see('main h1, main h2', 'Sicurezza Informatica'),
			see('main button', 'Accetta')
		],
		draft: true
	},
	{
		name: 'grade-accept',
		route: 'services/results/1001031',
		steps: [press('main button', 'Accetta'), confirm, gone(DIALOG), gone('main .decision')],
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
		// A tap beside an open menu closes it and does nothing else: the second closes the folder, which
		// the first did before in every browser, old and new (25 Dec 2026, on a section's own toggle).
		name: 'menu-tap-beside',
		route: 'elearning/5101/content?folder=510113',
		steps: [
			see('main li.row button[aria-label^="Scarica"]'),
			press('main li.row button[aria-label="Altre azioni per Slide 1: Analisi asintotica"]'),
			see('[popover] [role=menu]'),
			press('main li.row button[aria-expanded=true][aria-controls$="-files"]'),
			gone('[popover] [role=menu]'),
			see('main li.row button[aria-label^="Scarica"]'),
			press('main li.row button[aria-expanded=true][aria-controls$="-files"]'),
			gone('main li.row button[aria-label^="Scarica"]')
		]
	},
	{
		// A press beside an open menu closes it, and the link under it starts to load its page, whose
		// styles arrive as the menu fades: Safari 27.3 hung there for good, 8 times of 8 (26 Dec 2026).
		// Only where the account's menu is one, beside the sidebar.
		name: 'menu-closed-as-a-page-loads',
		wide: true,
		route: 'services',
		steps: [
			press('nav button.account'),
			see('[popover] .accounts'),
			press('nav a.home'),
			gone('[popover] .accounts'),
			press('nav a.home'),
			at('^/calendar')
		]
	},
	{
		name: 'library-seat',
		route: LIBRARY + '/book',
		// A strip of days, or the month where there is room for it.
		steps: [press('main a.zone'), see('main .day-chip, main button.day')]
	},
	{
		// Phones have no "⋮" on the library's pages (the layers `library-menu` and `library-bookings-menu`
		// open it on wide windows): the home's list leads to what it held, and to the account. Back from
		// each, by the browser's Back and by the top bar's, is the home with its list.
		name: 'library-phone-list',
		route: 'services/library',
		phone: true,
		steps: [
			press('main a', 'Cancellazione dal link'),
			at('^/services/library/cancel$'),
			see('main form', 'Incolla il link di cancellazione'),
			{ do: 'back' },
			at('^/services/library$'),
			press('main a', 'Cancellazione dal link'),
			at('^/services/library/cancel$'),
			see('main form', 'Incolla il link di cancellazione'),
			press('[data-shell-topbar] .back-control a'),
			at('^/services/library$'),
			press('main a', 'Account'),
			at('^/services/library/account$'),
			see('main', 'Email collegata'),
			{ do: 'back' },
			at('^/services/library$'),
			press('main a', 'Account'),
			at('^/services/library/account$'),
			see('main', 'Email collegata'),
			press('[data-shell-topbar] .back-control a'),
			at('^/services/library$'),
			see('main a', 'Cancellazione dal link')
		]
	},
	{
		// A seat booked before any email is linked: the account is left first, then Affluences writes to
		// confirm the seat, and the bookings are linked from there. The demo opens the emailed link itself.
		name: 'library-unlinked',
		route: 'services/library/libraries',
		steps: [
			press('main .back, [data-shell-topbar] .back-control a'),
			at('^/services/library$'),
			// A page of its own on phones, a menu beside the title in a wider window.
			press('main a[href$="/library/account"], main button[aria-haspopup=menu]'),
			press('main button, [role=menuitem]', 'Esci'),
			press(`${DIALOG} button`, 'Esci'),
			at('^/services/library$'),
			// Back to the home the account was opened from: the home stands in the history once.
			{ do: 'back' },
			at('^/services/library/libraries$'),
			press('main a', 'Biblioteca Centrale'),
			press('main a', 'Prenota un posto'),
			press('main a.zone'),
			press('main a.time'),
			press('main a.seat'),
			see('main', 'per confermare il posto entro 2 ore'),
			press('main .consent .checkbox'),
			press('main button', 'Prenota…'),
			press(`${DIALOG} button`, 'Prenota'),
			see('main', 'Controlla la tua email'),
			gone('main form'),
			press('main button', 'Collega le prenotazioni'),
			// The email's page goes on to the bookings by itself, some ten seconds after it opens (the demo opens the link):
			// that it was there is asked, not that it still is (a slow machine's iPad, iOS 15.5, 26 Dec 2026).
			{ do: 'at', path: '^/services/library/login$', passing: true },
			at('^/services/library/bookings$'),
			see('main', 'Da confermare'),
			// The demo's three and this one, booked once.
			see('main .bookings > li:nth-child(4)'),
			gone('main .bookings > li:nth-child(5)')
		]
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
			// The course's own result, by its whole name: "Basi di Dati" alone is in four results (the
			// course, the career's exam, a booking, a questionnaire), and with the keys up on a phone turned
			// the career's was pressed, which opens its sheet over the page (rented Mac, 24 Dec 2026).
			press(DIALOG + ' [role=option]', 'Basi di Dati E-learning'),
			gone(DIALOG),
			at('^/(elearning|services|profile|calendar)/')
		]
	},
	{
		// Every section from the list, which stands beside them or is a page of its own: Back shows it again
		// either way. With /settings going on to its first section and no list beside it (Chrome 91 and
		// Safari 15.5 from 1280 px, until 26 Dec 2026) the other sections could not be reached.
		name: 'settings-sections',
		route: 'settings',
		steps: [
			...['language', 'security', 'files', 'privacy', 'licences', 'about'].flatMap((section): Step[] => [
				press(`main a[href="/settings/${section}"]`),
				at(`^/settings/${section}$`),
				{ do: 'back' },
				at('^/settings(/appearance)?$')
			]),
			press('main a[href="/settings/appearance"]'),
			at('^/settings/appearance$'),
			see('main h1', 'Aspetto')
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
	...calendarFlows
]);

/**
 * The layers in two parts, in their order, about even in time (on a slow phone 16 and 15 minutes): all in one
 * scenario did not get through its limit of 30 minutes, though nothing stood still (iOS 27.2, CI run 52878852159).
 */
export const layerParts = (() => {
	const second = layers.findIndex((layer) => layer.name === 'onboarding-coffeecapp');
	if (second < 1) throw Error('No layer "onboarding-coffeecapp" to start the second part with');
	return [layers.slice(0, second), layers.slice(second)] as const;
})();

/**
 * The flows in three parts, in their order: "reduced motion: flows" is a scenario for each, as a slow device does not
 * get through all in one limit of 30 minutes. The second holds the sign-ins in the page's own tab, the third what comes
 * after them (on tablets and foldables with Firefox about 18, 14 and 12 minutes). The last two in one had grown to 27
 * minutes on one Android 9 tablet and past the limit on the other, with no fault in any flow (CI run 53129632384).
 * Time is not steps: the first part has the most steps and took 17 minutes there. Cut by the time of a slow device.
 */
export const flowParts = (() => {
	const start = (name: string) => {
		const at = flows.findIndex((flow) => flow.name === name);
		if (at < 1) throw Error(`No flow "${name}" to start a part with`);
		return at;
	};
	const [second, third] = [start('sign-in-same-tab'), start('exam-booking')];
	return [flows.slice(0, second), flows.slice(second, third), flows.slice(third)] as const;
})();
