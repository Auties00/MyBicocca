// The English UI check: with the language set to English, none of the app's own strings may still be
// Italian. The strings are the app's: its Italian catalogue, less what the English one says the same
// (strings.ts), fetched from the site when the check runs. What the app shows that is not its own
// (Esse3's descriptions, a teacher's text, a desk's name) can hold the same words ("Ordinamento",
// "studenti"): the app marks it, with a language of its own (`lang="it"`, `lang=""` for one it does not
// know, `lang="en"` for notes written in English) or `translate="no"`, and marked text is not the
// interface's. Italian left unmarked fails either way: an interface string untranslated, or content
// whose language the page does not declare (WCAG 3.1.2).
import { describe, message, shown } from './dom.ts';
import { UI_STRINGS_PATH } from './options.ts';

interface UiStrings {
	exact: string[];
	parts: string[];
}

let loading: Promise<{ exact: Set<string>; parts: string[] }> | undefined;

/** The app's Italian interface strings, fetched once per document. */
function strings() {
	loading ??= fetch(UI_STRINGS_PATH, { cache: 'no-store' })
		.then(async (answer) => {
			if (!answer.ok) throw Error(`${UI_STRINGS_PATH} answered ${answer.status}`);
			const json = (await answer.json()) as Partial<UiStrings> | null;
			if (!json || !Array.isArray(json.exact) || !Array.isArray(json.parts))
				throw Error(`${UI_STRINGS_PATH} is not { exact: string[], parts: string[] }`);
			return { exact: new Set(json.exact), parts: json.parts };
		})
		.catch((error: unknown) => {
			loading = undefined;
			throw Error('The interface strings could not be read: ' + message(error));
		});
	return loading;
}

/**
 * Where text is not the interface's: marked untranslatable, a map's labels, or content the app gives
 * a language with `lang` below the root (the interface takes the page's own). The nearest `lang`
 * decides: content in another language, or content the app says is in the page's language at the
 * top (release notes written in English); but the page's language again inside other content is the
 * interface's own words there (a grade's label in a teacher's text), and they are looked at.
 */
function skipped(e: Element) {
	if (e.closest('script,style,noscript,template,[translate="no"],.notranslate,.maplibregl-map'))
		return true;
	const root = document.documentElement;
	const marked = e.closest('[lang]');
	if (!marked || marked === root) return false;
	if (marked.getAttribute('lang') !== root.getAttribute('lang')) return true;
	const outer = marked.parentElement?.closest('[lang]');
	return !outer || outer === root;
}

const words = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * The pieces of the document's title ("Name · Section · MyBicocca"), each a string of its own, less
 * those that are content the page shows marked (a desk's name in its heading): a title cannot carry
 * `lang` for a part of it.
 */
function titlePieces() {
	const content = new Set<string>();
	for (const e of document.body.querySelectorAll('[lang], [translate="no"], .notranslate'))
		if (skipped(e)) content.add(words(e.textContent ?? ''));
	return document.title.split(' · ').filter((piece) => !content.has(words(piece)));
}

/**
 * The page's language and every Italian interface string shown, with where it is: the title (its
 * pieces but content: `titlePieces`), an element's own text (its text nodes together), or its
 * aria-label, placeholder, title or alt. Throws when the strings cannot be fetched, rather than
 * passing with nothing to compare against.
 */
export async function englishUi() {
	const { exact, parts } = await strings();
	const found: string[] = [];
	const look = (text: string, where: string) => {
		const whole = words(text);
		if (!whole) return;
		const string = exact.has(whole) ? whole : parts.find((part) => whole.includes(part));
		if (string) found.push(`"${string}" in ${where}`);
	};
	for (const piece of titlePieces()) look(piece, 'the title');
	for (const e of document.body.querySelectorAll('*')) {
		if (skipped(e)) continue;
		const own = [...e.childNodes]
			.filter((n) => n.nodeType === Node.TEXT_NODE)
			.map((n) => n.textContent ?? '')
			.join(' ');
		if (own.trim() && shown(e)) look(own, describe(e));
		if (e.closest('[hidden],[inert]')) continue;
		for (const name of ['aria-label', 'placeholder', 'title', 'alt']) {
			const value = e.getAttribute(name);
			if (value) look(value, name + ' of ' + describe(e));
		}
	}
	return { lang: document.documentElement.lang, italian: [...new Set(found)] };
}
