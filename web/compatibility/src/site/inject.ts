// What the site puts into every HTML document before the app's own scripts: the settings the setup
// bundle reads, the setup bundle, then the page bundle (`window.__ci`).
//
// The settings come from `/__ci/setup.js`, a script fetched with each document and never kept (no-store,
// and on a path the app's service worker leaves alone). A document the worker answers from its cache
// therefore still runs with the scenario's settings of now, not those of when it was cached. The two
// bundles are inline: they hold no settings, and they arrive with the document whatever the network
// does.
//
// Every document asks for the settings at an address of its own (`?<number>`): on Back, Safari took the
// script it still held for the page just left, no-store or not, and the page come back to left again by
// that one's timer (Safari on macOS 15, 126 of 126 times, CI run 52685262212).
import type { SetupOptions } from '../page/options.ts';

/** Where each document reads `window.__ciSetup` from. */
export const SETUP_PATH = '/__ci/setup.js';

/**
 * `window.__ciSetup`, as the setup bundle reads it (src/page/options.ts), plus the scenario's
 * generation, which increases with every `Site.reset()`: a page that echoes it in its error reports
 * lets the site drop reports from an earlier scenario's document.
 */
export type CiSetup = SetupOptions & { generation: number };

export interface Bundles {
	setup: string;
	page: string;
}

/** `/__ci/setup.js`: the settings for a document served now. */
export function setupScript(setup: CiSetup) {
	return `window.__ciSetup=${JSON.stringify(setup)};\n`;
}

/**
 * Code that is safe inside an inline script. `</script` ends the element wherever it appears, and
 * `<!--` can start the parser's escaped state; they are written `<\/script` and `<\x21--`, which mean
 * the same in a string, template, regular expression (with or without the `u` flag) or comment. Code
 * never holds them otherwise: in a classic script `<!--` already starts a comment.
 */
function scriptCode(code: string) {
	return code.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\x21--');
}

/** The three scripts, in the order they must run. Separate elements: one that throws spares the others. */
export function scripts(bundles: Bundles, document: number) {
	return (
		`<script src="${SETUP_PATH}?${document}"></script>` +
		`<script>${scriptCode(bundles.setup)}</script>` +
		`<script>${scriptCode(bundles.page)}</script>`
	);
}

/**
 * The document with the scripts first in its head, ahead of anything of the app's. A document without
 * a head gets them after its `<html>` tag, or its doctype, or at the very start. `document` is a number
 * no other document of the site has.
 */
export function inject(html: string, bundles: Bundles, document: number) {
	const tags = scripts(bundles, document);
	for (const opening of [/<head(?:\s[^>]*)?>/i, /<html(?:\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
		const found = opening.exec(html);
		if (found) {
			const at = found.index + found[0].length;
			return html.slice(0, at) + tags + html.slice(at);
		}
	}
	return tags + html;
}
