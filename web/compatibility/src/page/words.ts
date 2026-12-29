// What a page says, in words: the ones a program writes where a value is missing or is no number, and
// what its main area holds besides its heading.
import { describe } from './dom.ts';

/**
 * What JavaScript writes for a value that is missing, is no number or has no text of its own. As written,
 * case and all, and only as words of their own: "null" is not in "annullato", nor "NaN" in a name.
 */
const BROKEN = /(?:^|[^\p{L}_])(undefined|null|NaN|\[object [A-Z]\w*\]|Invalid Date)(?![\p{L}_])/u;

const MISSING = 'A value the app did not have:';

/** Attributes a person reads or hears. */
const SAID = ['aria-label', 'aria-description', 'aria-valuetext', 'aria-roledescription', 'title', 'alt', 'placeholder'];

/** Text that is never the page's own: its code, and what is kept for later. */
const CODE = 'script,style,noscript,template';

/** Text shown word for word as another wrote it: a licence ("becomes null and void"), a program in a course. */
const VERBATIM = 'pre,code,samp,kbd';

/** Whether a person can meet an element, by eye or by ear: laid out and not hidden (a text for screen readers alone is). */
const met = (e: Element) => !e.closest('[hidden],[inert]') && e.getClientRects().length > 0 && getComputedStyle(e).visibility === 'visible';

/** An element's own text, not its children's. */
const ownWords = (e: Element) =>
	[...e.childNodes]
		.filter((n) => n.nodeType === Node.TEXT_NODE)
		.map((n) => (n as Text).data)
		.join('')
		.replace(/\s+/g, ' ')
		.trim();

/** The texts of one element: its own, its attributes', those that name or describe it, its value; each with which it is. */
function* said(e: Element): Generator<[text: string, name?: string]> {
	// A text area's own text is what it began with: what it shows is its value.
	if (!e.closest(VERBATIM) && !(e instanceof HTMLTextAreaElement)) yield [ownWords(e)];
	for (const name of SAID) yield [e.getAttribute(name) ?? '', name];
	// Named or described by an element that may be hidden itself.
	for (const name of ['aria-labelledby', 'aria-describedby'])
		for (const id of (e.getAttribute(name) ?? '').split(/\s+/)) yield [(id && document.getElementById(id)?.textContent) || '', name];
	if ((e instanceof HTMLInputElement && !/^(password|hidden|checkbox|radio|file)$/.test(e.type)) || e instanceof HTMLTextAreaElement) yield [e.value, 'value'];
}

/** The words a program wrote for a value it did not have, in the page's title. */
export function* brokenTitle(): Generator<string> {
	const found = BROKEN.exec(document.title);
	if (found) yield `${MISSING} "${found[1]}" in the title of the page: "${document.title}"`;
}

/** The words a program wrote for a value it did not have ("NaN €", "undefined/30"), in one element's texts. */
export function* brokenWords(e: Element): Generator<string> {
	if (e.closest(CODE)) return;
	for (const [text, name] of said(e)) {
		const found = BROKEN.exec(text);
		// A picture's own title is laid out nowhere: it is met with its picture.
		if (!found || !met(e.localName === 'title' ? (e.closest('svg') ?? e) : e)) continue;
		const at = Math.max(0, found.index - 20);
		const near = text.slice(at, at + 60).replace(/\s+/g, ' ').trim();
		const whose = describe(e);
		yield `${MISSING} "${found[1]}" in ${name ? `the ${name} of ` : ''}${whose}${whose.includes(near) ? '' : `: "${near}"`}`;
	}
}

/** The page's own area: the Profile's in its pane over the calendar, else `main`. */
const area = () => document.querySelector('dialog[open] .profile') ?? document.querySelector('main');

/** Whether an element has a place a person sees: not the 1 px a text for screen readers alone has. */
function seen(e: Element) {
	const r = e.getBoundingClientRect();
	return met(e) && r.width > 1 && r.height > 1;
}

/** The texts the page's own area shows besides its heading, an element's own text each. */
export function mainTexts(): string[] {
	const texts: string[] = [];
	for (const e of area()?.querySelectorAll('*') ?? []) {
		if (e.closest(CODE) || e.closest('h1') || !seen(e)) continue;
		const own = ownWords(e);
		if (own) texts.push(own);
	}
	return texts;
}

/** The part of a page around its heading: the way back, a course's name, a line below it, its buttons. */
const headed = (e: Element) => !!e.closest('h1') || !!e.closest('header')?.querySelector('h1, [data-detail-focus]');

/**
 * The texts the page's own area holds below the part around its heading, which stands there before any data
 * does. With `heard`, those for screen readers alone and what its parts are called too: a lecture in the
 * week shows its course's initials and says its name.
 */
export function contentTexts(heard: boolean): string[] {
	const texts: string[] = [];
	for (const e of area()?.querySelectorAll('*') ?? []) {
		if (e.closest(CODE) || headed(e) || !(heard ? met(e) : seen(e))) continue;
		const own = ownWords(e);
		if (own) texts.push(own);
		if (heard) texts.push(...['aria-label', 'title', 'alt'].map((name) => e.getAttribute(name) ?? '').filter(Boolean));
	}
	return texts;
}
