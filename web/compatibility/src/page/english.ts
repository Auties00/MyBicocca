// The English UI check: with the language set to English, none of the app's own strings may still be
// Italian. The strings are the app's: its Italian catalogue, less what the English one says the same
// (strings.ts), fetched from the site when the check runs. What the app shows that is not its own
// (Esse3's descriptions, a teacher's text, a desk's name) can hold the same words ("Ordinamento",
// "studenti"): the app marks it, with a language of its own (`lang="it"`, `lang=""` for one it does not
// know) or `translate="no"`, and text so marked is not the interface's. Text marked with the page's
// own language (notes written in English, `lang="en-GB"` as much as `lang="en"`) is in it, and is
// looked at like the rest. Italian left unmarked fails either way: an interface string untranslated,
// or content whose language the page does not declare (WCAG 3.1.2).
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

/** A language tag's primary subtag, as tags compare (`EN-gb` is `en`). */
const primary = (tag: string | null) => (tag ?? '').trim().split('-')[0].toLowerCase();

/**
 * Where text is not the interface's: marked untranslatable, in a map still starting (a map that is
 * ready has lost MapLibre's class, and is looked at), or content the app gives
 * a language other than the page's with `lang` below the root (`lang=""`: one it does not know).
 * The nearest `lang` decides, by primary subtag and in any case: content marked with the page's own
 * language (release notes written in English, the interface's own word inside a teacher's text) is
 * looked at.
 */
function skipped(e: Element) {
	if (e.closest('script,style,noscript,template,[translate="no"],.notranslate,.maplibregl-map'))
		return true;
	const root = document.documentElement;
	const marked = e.closest('[lang]');
	if (!marked || marked === root) return false;
	const lang = primary(marked.getAttribute('lang'));
	return !lang || lang !== primary(root.getAttribute('lang'));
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
