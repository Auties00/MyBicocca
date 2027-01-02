// The words the browsers and Android show, by who shows them, in each language an emulator speaks: Italian, the
// system's language on every one (provision.ts `SYSTEM_LOCALE`), and English. An entry without words in one of the two
// does not compile: a guard once knew only the English of an Italian screen, and never worked.
//
// Each word is a part of a regular expression that Java's (UiAutomator's) and JavaScript's read alike, in any case;
// `.` stands where an apostrophe may be straight or curly. "Seen" names a screen that showed it, a fixture or a CI run;
// what nothing recorded has shown says so.

type Some = readonly [string, ...string[]];
export interface Words {
	readonly en: Some;
	readonly it: Some;
}

const either = (...entries: readonly Words[]) => entries.flatMap(({ en, it }) => [...en, ...it]).join('|');

/** A label that is one of these words, whole. */
export const saying = (...entries: readonly Words[]) => new RegExp(`^(${either(...entries)})$`, 'i');
/** A text that holds one of them. */
export const holding = (...entries: readonly Words[]) => new RegExp(either(...entries), 'i');
/** A label that starts with one of them, as a word of its own. */
export const startingWith = (entry: Words) => new RegExp(`^(${either(entry)})\\s`, 'i');
/** `saying`, as UiAutomator takes a pattern. */
export const javaSaying = (entry: Words) => `(?i)^(${either(entry)})$`;

/**
 * What any of the browsers, or the system, may ask with a question over the page. The Italian words are what the
 * pinned APKs give the English ones (`aapt2 dump resources`: Chrome 138 and 159, Firefox 136 and 162, Opera 105,
 * and API 28's framework, System UI and package installer), and no more: "Annulla" and "Nascondi" are
 * a browser's "Dismiss".
 */
export const QUESTION = {
	/** Declines an offer. Seen: "Don't allow", "Non permettere", "Mai", "Chiudi" (Firefox, runs 51320866412, 51842647471, 51976516744). */
	decline: {
		en: ['no thanks', 'not now', 'never', 'never save', 'don.t save', 'don.t allow', 'deny', 'block', 'skip', 'later', 'maybe later', 'close', 'dismiss'],
		it: ['no,? grazie', 'non adesso', 'non ora', 'mai', 'non salvare mai', 'non consentire', 'non permettere', 'nega', 'rifiuta', 'blocca', 'salta', 'ignora', 'più tardi', 'dopo', 'forse più tardi', 'chiudi', 'nascondi', 'annulla']
	},
	/**
	 * Goes past a question rather than declining it. "Ho capito" is Opera 105's "Got it",
	 * the one way past its sheet about points earned for being the default browser, which covers the page
	 * (fixtures/opera-105-points-sheet.xml; CI runs 51822773776 and 51926555193, where nothing answered it
	 * and the scenarios after it found no page view). Seen: also "Continua" (fixtures/firefox-162-terms.xml).
	 */
	goPast: {
		en: ['got it', 'ok', 'continue', 'agree', 'accept', 'start'],
		it: ['capito', 'ho capito', 'ok', 'continua', 'accetta', 'accetto', 'avvia']
	}
} satisfies Record<string, Words>;

/** What the browsers' menus and settings call alike. */
export const MENU = {
	/**
	 * The button that opens it. Opera has two: the page's, beside the address, holds what is asked of the page
	 * ("Disposizione desktop"); the other, "Personalizza Opera e accedi ai contenuti salvati", holds the browser's own.
	 * Seen: fixtures/android-28-notice-over-toolbar.xml (Chrome), firefox-152-two-tabs.xml, opera-105-page-bar-bottom.xml.
	 */
	button: {
		en: ['more options', 'menu', 'main menu', 'customize and control .*', 'tools', 'page menu with .*'],
		it: ['altre opzioni', 'più opzioni', 'menu principale', 'personalizza e controlla .*', 'strumenti', 'menu della pagina .*']
	},
	/** Seen: fixtures/firefox-136-menu-end.xml, firefox-152-menu-desktop-site-on.xml, chrome-159-menu-desktop-site.xml. */
	settings: { en: ['settings'], it: ['impostazioni'] },
	/** Seen: fixtures/firefox-115-menu-landscape.xml, chrome-159-menu-desktop-site.xml. */
	desktopSite: {
		en: ['desktop site', 'desktop version', 'view desktop site', 'request desktop site', 'desktop layout'],
		it: ['sito desktop', 'versione desktop', 'disposizione desktop']
	}
} satisfies Record<string, Words>;

/** Where Chrome's and Firefox's settings put the bar; no screen recorded shows them. */
export const BAR_PLACE = {
	top: { en: ['top', 'show at top', 'at the top', 'top of screen'], it: ['in alto'] },
	bottom: { en: ['bottom', 'show at bottom', 'at the bottom', 'bottom of screen'], it: ['in basso'] }
} satisfies Record<string, Words>;

export const CHROME = {
	/**
	 * Before the name of a menu item drawn with a box, the action a tap takes (ui.ts `describedState`). Seen: "Attiva"
	 * in fixtures/chrome-159-menu-desktop-site.xml, "Turn on" in run 51320866412.
	 */
	turnOn: { en: ['turn on'], it: ['attiva'] },
	turnOff: { en: ['turn off'], it: ['disattiva'] },
	/** Its settings' theme, and the two that are not the system's: in no screen recorded. */
	theme: { en: ['theme'], it: ['tema'] },
	dark: { en: ['dark'], it: ['scuro'] },
	light: { en: ['light'], it: ['chiaro'] },
	/** Seen: run 51320866412. */
	zoom: { en: ['zoom'], it: ['zoom'] },
	addressBar: { en: ['address bar'], it: ['barra degli indirizzi'] },
	/** Its address bar's long-press menu. Seen: the Italian one down, run 51769718450. */
	barToTop: { en: ['move (the )?(address|search) bar to (the )?top'], it: ['sposta la barra degli indirizzi in alto'] },
	barToBottom: { en: ['move (the )?(address|search) bar to (the )?bottom'], it: ['sposta la barra degli indirizzi in basso'] }
} satisfies Record<string, Words>;

export const FIREFOX = {
	/** Its settings' pages for the toolbar and for the text size: in no screen recorded. */
	customize: { en: ['customize'], it: ['personalizza'] },
	accessibility: { en: ['accessibility'], it: ['accessibilità'] },
	/** Fenix's preference_accessibility_auto_size_2: "Ridimensiona automaticamente i caratteri" in Italian. */
	automaticFonts: { en: ['automatic font sizing'], it: ['ridimensiona(mento)? automatic(o|amente) (dei|i) caratteri', 'dimensione automatica (dei )?caratteri'] },
	/**
	 * Its toolbar's tab counter, the number the only group: "Schede non anonime aperte: 13. Tocca per cambiare
	 * scheda.", in English "Non-private Tabs Open: 13. Tap to switch tabs."; on Firefox 115 to 128 "Aperte 13
	 * schede.", "13 open tabs.". The words are the pinned APKs' own, and 144 and 152 show the first on API 34 (probe
	 * run 52792493249).
	 */
	tabsOpen: { en: ['\\btabs open:?\\s*(\\d+)', '\\b(\\d+) open tabs\\b'], it: ['\\bschede (?:non anonime )?aperte:?\\s*(\\d+)', '\\baperte (\\d+) schede\\b'] }
} satisfies Record<string, Words>;

export const OPERA = {
	/**
	 * What it offers in a sheet over the page by itself, by the sheet's title. Its night mode comes from
	 * nine in the evening to midnight, once per installation (Opera 105.1's own code), and has no button
	 * that declines: "Provala" turns it on, which recolours pages, and "Ulteriori informazioni" opens its
	 * settings. Nothing answered it, and it lay over the page for an hour and a half (CI run 51976516744,
	 * android-30-phone-opera-3-part1, 124 failures; fixtures/opera-105-night-mode-sheet.xml).
	 */
	nightMode: { en: ['try night mode'], it: ['prova modalità notte'] },
	/** Its first-run welcome: seen in English, fixtures/opera-105-welcome-*.xml; in Italian as Opera 105's resources have them. */
	deselectAll: { en: ['deselect all'], it: ['deseleziona tutti'] },
	selectAll: { en: ['select all'], it: ['seleziona tutti'] },
	onward: { en: ['next', 'start browsing'], it: ['successivo', 'avanti', 'inizia a navigare'] }
} satisfies Record<string, Words>;
/**
 * Opera's points for being the default browser, answered with the sheet's own button ("Ho capito", `QUESTION.goPast`).
 * At a large text size the text fills the screen and the button is pushed off its foot, where nothing
 * scrolls to it: 119 scenarios found no page view (CI run 52878852159, android-30-phone-opera-2;
 * fixtures/opera-105-points-sheet-large.xml). Only then is it put away as an offer. Its English is not known.
 */
export const OPERA_POINTS = /^hai guadagnato punti!$/i;

export const ANDROID = {
	/** An app that does not answer. Seen: run 51848838277, fixtures/android-34-launcher-not-responding.xml. */
	notResponding: { en: ['(isn.t|is not) responding'], it: ['non risponde'] },
	/** An app that crashed. Seen: fixtures/android-34-keeps-stopping.xml, android-34-settings-stopped.xml. */
	stopped: { en: ['keeps stopping', 'has stopped'], it: ['continua ad arrestarsi', 'continua a interrompersi', 'si .? interrott'] },
	/** The two buttons of both dialogs. Seen: run 51848838277, and the fixtures of both. */
	wait: { en: ['wait'], it: ['attendi'] },
	closeApp: { en: ['close app'], it: ['chiudi app'] },
	/**
	 * The system's home and bars: waited on when they stop answering, never closed (ui.ts `notResponding`). In Italian
	 * the Pixel's launcher is "Avvio app Pixel" (fixtures/android-34-launcher-not-responding.xml), and System UI
	 * "UI sistema" on API 28 to 35, "UI di sistema" from 36 (their APKs' labels, probe run 52796137457).
	 */
	shell: { en: ['launcher', 'system ui'], it: ['avvio app', 'ui (di )?sistema', 'interfaccia di sistema'] },
	/** The hint over a page shown full screen, and its button (ui.ts `fullScreenHint`): CI run 51870874659. */
	fullScreen: { en: ['viewing full screen'], it: ['visualizzazione a schermo intero'] },
	gotIt: { en: ['ok', 'got it'], it: ['ok', 'ho capito'] },
	/** Android 10's display settings: the switch, and the explanation's button. Seen: fixtures/android-29-dark-theme-explained.xml. */
	darkTheme: { en: ['dark theme'], it: ['tema scuro'] },
	ok: { en: ['ok'], it: ['ok'] }
} satisfies Record<string, Words>;
