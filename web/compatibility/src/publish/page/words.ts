// Plain words for the report page: a failure's title in one short sentence (the raw text stays below
// it on the page), and a page's name as the app says it.
import { readable } from '../../report/names.ts';

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What an element of a selector is, in a word: its first telling class, else its tag's name. */
const TAGS: Record<string, string> = { a: 'link', button: 'button', input: 'field', textarea: 'field', select: 'list', img: 'picture', dialog: 'dialog', li: 'item', nav: 'menu' };
const UNTELLING = /^(inner|outer|interactive|active|error|is-.*|has-.*|[a-z]?\d.*)$/;
function element(tag: string, classes: string) {
	const telling = classes.split('.').filter(Boolean).find((c) => !UNTELLING.test(c));
	return `the ${(telling ?? TAGS[tag] ?? 'element').replace(/[-_]/g, ' ')}`;
}

/** The failure's own words without hosts, ports, sizes, coordinates and selectors. */
export function plainWhat(text: string) {
	// Brackets with numbers or paths go first: some hold a `; ` of their own.
	let what = text.replace(/\s*\([^()]*[\d/][^()]*\)/g, '').split('; ')[0].replace(/\s*\([^)]*$/, '');
	const step = what.startsWith('Step "') ? what.indexOf('": ') : -1;
	if (step > 0) what = what.slice(step + 3);
	what = what
		.replace(/https?:\/\/[^\s/)]+/g, '')
		.replace(/#\d+\s+/g, '')
		.replace(/\s*\([^()]*[\d/][^()]*\)/g, '')
		.replace(/\s*\d+\s*[×x]\s*\d+\s*/g, ' ')
		// Where in the page a selector looks first says nothing: `main a "Servizi"` is the link.
		.replace(/\b(?:main|nav|header|footer|aside|body|dialog\[open\])\s+(?=[a-z[])/g, '')
		.replace(/\b([a-z]*)\[(?:type|name|autocomplete)=["“]?([\w-]+)["”]?\]/g, (_, tag: string, name: string) => `the ${name.replace(/[-_]/g, ' ')} ${TAGS[tag] ?? 'field'}`)
		.replace(/\b([a-z]*)\[aria-label=["“]([^"”\]]+)["”]\]/g, (_, tag: string, label: string) => `the ${TAGS[tag] ?? 'control'} “${label}”`)
		.replace(/\[data-ci-([\w-]+)\]/g, (_, name: string) => `the ${name.replace(/-/g, ' ')} control`)
		.replace(/(^|[\s:])(a|button|input)\s+(?=["“])/g, (_, lead: string, tag: string) => `${lead}the ${TAGS[tag]} `)
		.replace(/\b([a-z][a-z0-9]*)((?:\.[\w-]+)+)(?=[\s"]|$)/g, (_, tag: string, classes: string) => element(tag, classes))
		// `the overlay "Questo browser non…": Questo browser non…`: the text said again, once is enough.
		.replace(/\b(the [\w ]+?) "([^"]*)": (.*)$/, (all, el: string, quote: string, rest: string) => (rest.startsWith(quote.slice(0, 12)) ? `${el} “${quote}”` : all))
		.replace(/"([^"]*)"/g, '“$1”')
		.replace(/no marker on the\s+screen: /, '')
		// What an error box says is often cut by the check itself: the page's own words are below.
		.replace(/(shows an error): the [\w ]+ “[^”]*”$/, '$1')
		.replace(/^Covered: (.+?)(?: by nothing| by (.+))?$/, (_, x: string, by?: string) => `${x} is covered${by ? ` by ${by}` : ''}`)
		.replace(/^Cannot be scrolled into view: (.+)$/, '$1 cannot be scrolled into view')
		.replace(/^Exceptions?: /, 'an error: ')
		.replace(/\bthe the\b/g, 'the')
		// What a closing bracket explains is in the raw text below the title.
		.replace(/\s*\([^()]*\)$/, '')
		.replace(/\s{2,}/g, ' ')
		.trim();
	return what;
}

/** Words that start a failure's text but say what, not where. */
const NOT_A_PLACE = /^(Covered|Exceptions?|Step|Cannot|Timed out|Known red|Not run|Error|Expected|ActionNotes)\b/;

/** Where a failure's text says it was found, when it starts so: `profile/exams: …`, `sign-in-given-up: …`. */
export function placeOf(message: string) {
	const m = /^([^:"[{]{1,60}?): (.+)$/s.exec(message);
	return m && !NOT_A_PLACE.test(m[1]) ? m[1] : undefined;
}

/**
 * A failure in one short sentence: where (the place its text starts with, or the check) and what.
 * `manyPlaces`: the same failure on several pages, said once without the page.
 */
export function plainTitle(check: string | undefined, message: string, manyPlaces = false) {
	const text = readable(message) || 'failed';
	const place = placeOf(text);
	const what = plainWhat(place ? text.slice(place.length + 2) : text) || 'failed';
	// Found by several checks: what it is, alone.
	if (check === undefined) return shortSentence(cap(what));
	const where = !manyPlaces && place ? placeWords(place) : placeWords(check.replace(/\s*[\d#]+\s*[×x]\s*[\d#]+/g, '').replace(/\s*[\d#]+\s*of\s*[\d#]+$/, '').replace(/\s*#/g, ''));
	return shortSentence(`${cap(where.trim())}: ${what}`);
}

/** Words the suite's names of flows and layers are made of, as the app writes them. */
const NAME_WORDS: Record<string, string> = { coffeecapp: 'CoffeecApp', qr: 'QR', pin: 'PIN', otp: 'OTP', mensa: 'canteen', elearning: 'courses', spid: 'SPID', cie: 'CIE' };
/** What the suite calls its kinds of checks, which says nothing to a reader. */
const KINDS = /^(flow|layer|paint|fixture|scenario)\s+/i;

/**
 * Where, in plain words: a route (`elearning/5101/video/510131`) as the page's name, a flow's or a
 * layer's name (`coffeecapp-top-up-bank-check`) as words, without the suite's kind of check.
 */
export function placeWords(place: string) {
	const [first, ...rest] = place.trim().replace(KINDS, '').split(' ');
	const head = first.includes('/') ? pageWords(first) : first.split(/[-_]+/).map((w) => NAME_WORDS[w.toLowerCase()] ?? w).join(' ');
	return [head, ...rest].join(' ');
}

/**
 * A sentence of at most `max` characters, shortened by clauses, not by letters: what comes after a
 * clause that no longer fits is left out (the whole text is below the title).
 */
export function shortSentence(text: string, max = 110) {
	if (text.length <= max) return text;
	const clauses = text.split(/(?<=[,;:])\s+|\s+(?=\()/);
	let out = '';
	for (const c of clauses) {
		if ((out ? out.length + 1 : 0) + c.length > max) break;
		out = out ? `${out} ${c}` : c;
	}
	if (!out) {
		const words = text.slice(0, max + 1).split(' ');
		out = words.slice(0, -1).join(' ');
	}
	return out.replace(/[\s,;:(–-]+$/, '');
}

/** First words of the app's pages, by the start of the page's name (src/suite/pages names them). */
const PAGE_WORDS: Record<string, [one: string, all: string]> = {
	elearning: ['Course', 'Courses'],
	calendar: ['Calendar', 'Calendar'],
	exams: ['Exam', 'Exams'],
	profile: ['Profile', 'Profile'],
	library: ['Library', 'Library'],
	services: ['Services', 'Services'],
	home: ['Home', 'Home'],
	map: ['Map', 'Map'],
	news: ['News', 'News'],
	settings: ['Settings', 'Settings']
};

/** The last word of a page's name, when the app says it otherwise. */
const TAIL_WORDS: Record<string, string> = { video: 'lesson video', content: 'contents', assignments: 'assignments' };

/** A page's name in plain words: `elearning_5101_content_folder_510113` → `Course: folder`. */
export function pageWords(page: string) {
	const [head, ...rest] = page.split(/[_/]+/).filter(Boolean);
	if (!head) return page;
	const words = PAGE_WORDS[head];
	const named = rest.some((t) => /^\d+$/.test(t));
	const tail = rest.filter((t) => !/^\d+$/.test(t) && t !== 'view').map((t) => TAIL_WORDS[t] ?? t);
	const first = words ? words[named ? 0 : 1] : cap(head.replace(/-/g, ' '));
	return tail.length ? `${first}: ${tail.at(-1)!.replace(/-/g, ' ')}` : first;
}
