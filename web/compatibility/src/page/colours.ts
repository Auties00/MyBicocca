// The colours a browser threw away. A colour in a notation it does not know (oklch() before Chrome
// 111, color-mix() before that) is refused when it is read, and the declaration before it holds, which
// is how fallbacks work. With a var() in it, it is refused only once it is used: no declaration before
// it holds then, and the property falls back to nothing, so a fill goes missing or a text turns black.
import { collect, describe, styleOf } from './dom.ts';
import type { AuditFinding } from './findings.ts';

/** What can hold a colour, and what a test gives it to see whether the declaration counts. */
const COLOURED =
	/^(-webkit-)?(background|background-(color|image)|border(-(block|inline))?(-(top|right|bottom|left|start|end))?(-color)?|box-shadow|caret-color|color|column-rule(-color)?|fill|outline(-color)?|stroke|text-decoration(-color)?|text-fill-color|text-shadow)$/;
const MARK = 'rgb(1, 2, 3)';
const sample = (property: string) =>
	property.endsWith('shadow')
		? '0 0 3px ' + MARK
		: property.endsWith('image')
			? `linear-gradient(${MARK}, ${MARK})`
			: /^(border|outline|column-rule)(?!.*color)/.test(property)
				? '7px solid ' + MARK
				: /decoration$/.test(property)
					? 'underline ' + MARK
					: MARK;

const SUBSTITUTED = '--ci-colour';

type Group = CSSRule & { cssRules: CSSRuleList; conditionText?: string; media?: MediaList };

/** Whether it is drawn: what is only for the eyes (an avatar, an icon) counts too. */
function drawn(e: Element) {
	const closed = e.closest('details:not([open])');
	if (e.closest('[hidden]') || (closed && !e.closest('summary'))) return false;
	const box = e.getBoundingClientRect();
	return styleOf(e).visibility === 'visible' && box.width > 1 && box.height > 1;
}

/** The style rules that apply here, each with the group or sheet it stands in. */
function* applying(within: { cssRules: CSSRuleList }): Generator<[CSSStyleRule, typeof within]> {
	for (const rule of [...within.cssRules]) {
		if (rule instanceof CSSStyleRule) yield [rule, within];
		const group = rule as Group;
		if (!group.cssRules?.length || rule instanceof CSSKeyframesRule) continue;
		if (group.media && !matchMedia(group.media.mediaText).matches) continue;
		if (rule instanceof CSSSupportsRule && !CSS.supports(rule.conditionText)) continue;
		yield* applying(group);
	}
}

/** The declarations of a rule as written: a shorthand with a var() in it has no longhands to ask for. */
function* declarations(rule: CSSStyleRule): Generator<[string, string]> {
	let depth = 0;
	let from = 0;
	let quote = '';
	const text = rule.style.cssText + ';';
	for (let i = 0; i < text.length; i++) {
		const c = text[i]!;
		if (quote) {
			if (c === quote && text[i - 1] !== '\\') quote = '';
		} else if (c === '"' || c === "'") quote = c;
		else if (c === '(') depth++;
		else if (c === ')') depth--;
		else if (c === ';' && !depth) {
			const at = text.indexOf(':', from);
			if (at > from && at < i) yield [text.slice(from, at).trim(), text.slice(at + 1, i).trim()];
			from = i + 1;
		}
	}
}

/** Each colour in `root` that the browser refused when it came to use it, and that nothing replaces. */
export function lostColours(root: Element): AuditFinding[] {
	try {
		// Asking then costs one element, not all that it holds.
		CSS.registerProperty({ name: SUBSTITUTED, syntax: '*', inherits: false });
	} catch {
		// Registered before, or not known here: the same answers, slower.
	}
	const still = document.createElement('style');
	still.textContent = '*,*::before,*::after{transition:none!important}';
	document.head.append(still);
	const problems: AuditFinding[] = [];
	try {
		for (const sheet of [...document.styleSheets]) {
			let rules: [CSSStyleRule, { cssRules: CSSRuleList }][];
			try {
				rules = [...applying(sheet)];
			} catch {
				continue; // Another site's.
			}
			for (const [rule, within] of rules)
				problems.push(...collect(rule.selectorText, () => lostIn(root, rule, within)));
		}
	} finally {
		// Once more while nothing moves, so that what was tried is not animated away.
		void styleOf(document.body).color;
		still.remove();
	}
	return problems;
}

/** The same for one rule, on the first element it applies to. */
function* lostIn(root: Element, rule: CSSStyleRule, within: { cssRules: CSSRuleList }): Generator<AuditFinding> {
	const written = [...declarations(rule)].filter(
		([property, value]) => COLOURED.test(property) && value.includes('var(')
	);
	if (!written.length) return;
	const pseudo = /::?(before|after)\b/.exec(rule.selectorText)?.[1];
	const plain = rule.selectorText.replace(/::?(before|after|placeholder|marker|backdrop)\b/g, '');
	let elements: Element[];
	try {
		elements = [...(root.matches(plain) ? [root] : []), ...root.querySelectorAll(plain)];
	} catch {
		return; // A selector that means nothing without its pseudo-element.
	}
	const found = elements.find((e): e is Styled => styled(e) && drawn(e));
	if (!found) return;
	for (const [property, value] of written) {
		const important = /\s*!important$/.test(value);
		const used = substituted(found, value.replace(/\s*!important$/, ''));
		if (!used || CSS.supports(property, used)) continue;
		if (!counts(found, pseudo, rule, within, property, important)) continue;
		yield { rule: 'lost-colour', property, used: used.slice(0, 90), at: describe(found), pseudo };
	}
}

type Styled = Element & ElementCSSInlineStyle;

/** Whether it has a style of its own to try a value in: a formula's elements have none in Chrome 90. */
const styled = (e: Element): e is Styled => !!(e as Partial<Styled>).style;

/** `value` as the browser reads it on `e`, its var()s replaced. */
function substituted(e: Styled, value: string): string {
	const own = e.style;
	const had = e.hasAttribute('style');
	own.setProperty(SUBSTITUTED, value);
	const read = getComputedStyle(e).getPropertyValue(SUBSTITUTED).trim();
	own.removeProperty(SUBSTITUTED);
	if (!had) e.removeAttribute('style');
	return read;
}

/** Whether the rule's declaration is the one that holds: whether another in its place shows. */
function counts(
	e: Element,
	pseudo: string | undefined,
	rule: CSSStyleRule,
	within: { cssRules: CSSRuleList },
	property: string,
	important: boolean
): boolean {
	const sheet = within as CSSStyleSheet;
	const read = () => {
		const style = getComputedStyle(e, pseudo ? '::' + pseudo : null);
		return [...COMPUTED].map((name) => style.getPropertyValue(name)).join('|');
	};
	const at = [...sheet.cssRules].indexOf(rule) + 1;
	const before = read();
	try {
		sheet.insertRule(
			`${rule.selectorText}{${property}:${sample(property)}${important ? '!important' : ''}}`,
			at
		);
	} catch {
		return false;
	}
	try {
		return before !== read();
	} finally {
		sheet.deleteRule(at);
	}
}

const COMPUTED = [
	'background-color',
	'background-image',
	...['top', 'right', 'bottom', 'left'].map((side) => `border-${side}-color`),
	'box-shadow',
	'caret-color',
	'color',
	'column-rule-color',
	'fill',
	'outline-color',
	'stroke',
	'text-decoration-color',
	'-webkit-text-decoration-color',
	'-webkit-text-fill-color',
	'text-shadow'
];
