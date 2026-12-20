// Node side: what the page's checks need from the web app's own sources, derived from them so they
// cannot drift. The site serves `uiStrings()` at UI_STRINGS_PATH for `englishUi`; build.ts puts
// `appLocales()` into the setup bundle for language seeding.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The web app's folder, beside this suite's. */
const APP = join(import.meta.dirname, '../../../web-app');

/** What `uiStrings` returns and the site serves as JSON. */
export interface UiStrings {
	/**
	 * Italian messages without placeholders that the English catalogue says otherwise, whitespace
	 * collapsed and trimmed: an element's whole own text, or a whole attribute, equal to one is an
	 * interface string left in Italian.
	 */
	exact: string[];
	/**
	 * The fixed text (8 characters or more, trimmed) between the placeholders of the other Italian
	 * messages, likewise not in the English catalogue: a text containing one is untranslated.
	 */
	parts: string[];
}

type Message = string | { match?: Record<string, string> }[];

/** Every text a catalogue message can show: the message, or each of its variants. */
const texts = (message: Message): string[] =>
	typeof message === 'string' ? [message] : message.flatMap((one) => Object.values(one.match ?? {}));

async function catalogue(language: string) {
	const folder = join(APP, 'messages', language);
	const messages: Record<string, Message> = {};
	for (const file of (await readdir(folder)).sort())
		if (file.endsWith('.json')) Object.assign(messages, JSON.parse(await readFile(join(folder, file), 'utf8')));
	delete messages.$schema;
	return messages;
}

/**
 * The app's Italian interface strings that its English catalogue says otherwise (web-app/messages).
 * University data (course names, dates) is in no catalogue, so it is never matched.
 */
export async function uiStrings(): Promise<UiStrings> {
	const [it, en] = await Promise.all([catalogue('it'), catalogue('en')]);
	const english = new Set(Object.values(en).flatMap(texts).map((t) => t.replace(/\s+/g, ' ').trim()));
	const exact = new Set<string>();
	const parts = new Set<string>();
	for (const message of Object.values(it))
		for (const text of texts(message)) {
			const whole = text.replace(/\s+/g, ' ').trim();
			if (english.has(whole) || !/\p{L}{2}/u.test(whole)) continue;
			if (!/\{[^}]*\}/.test(whole)) {
				exact.add(whole);
				continue;
			}
			for (const part of whole.split(/\{[^}]*\}/)) {
				const piece = part.trim();
				if (piece.length >= 8 && /\p{L}{3}/u.test(piece) && !english.has(piece)) parts.add(piece);
			}
		}
	return { exact: [...exact].sort(), parts: [...parts].sort() };
}

/** The app's locales, base locale first, from its inlang project (`project.inlang/settings.json`). */
export async function appLocales(): Promise<string[]> {
	const settings = JSON.parse(await readFile(join(APP, 'project.inlang/settings.json'), 'utf8')) as {
		baseLocale: string;
		locales: string[];
	};
	return [settings.baseLocale, ...settings.locales.filter((l) => l !== settings.baseLocale)];
}
