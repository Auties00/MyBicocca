// The English UI check: with the language set to English, none of the app's own strings may still be
// Italian. The strings are the app's: its Italian catalogue, less what the English one says the same
// (strings.ts), fetched from the site when the check runs. University data (course names, places,
// dates) is in no catalogue, so it is never flagged, while an interface string left untranslated is.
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

/** Where text is not the interface's: marked untranslatable, in another language, or a map's labels. */
function skipped(e: Element) {
	if (e.closest('script,style,noscript,template,[translate="no"],.notranslate,.maplibregl-map'))
		return true;
	const marked = e.closest('[lang]');
	return !!marked && marked !== document.documentElement && !/^en\b/i.test(marked.getAttribute('lang') ?? '');
}

/**
 * The page's language and every Italian interface string shown, with where it is: an element's own
 * text (its text nodes together), or its aria-label, placeholder, title or alt. Throws when the
 * strings cannot be fetched, rather than passing with nothing to compare against.
 */
export async function englishUi() {
	const { exact, parts } = await strings();
	const found: string[] = [];
	const look = (text: string, where: string) => {
		const whole = text.replace(/\s+/g, ' ').trim();
		if (!whole) return;
		const string = exact.has(whole) ? whole : parts.find((part) => whole.includes(part));
		if (string) found.push(`"${string}" in ${where}`);
	};
	look(document.title, 'the title');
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
