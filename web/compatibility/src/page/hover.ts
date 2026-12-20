// Controls that only show under a hovering mouse: on a touch screen nothing hovers, so they are never
// seen. The style sheets say which rules reveal something on :hover; the media queries that apply now
// say whether the browser would use them (a rule inside `(hover: hover)` is not used on a phone).
import { CONTROLS, describe, styleOf } from './dom.ts';

/** A hover rule in use: the selector without :hover, and its declarations. */
interface HoverRule {
	selector: string;
	style: CSSStyleDeclaration;
}

/**
 * Whether the element is hidden now in a way this rule's declarations undo: faded out and given an
 * opacity, hidden and made visible, or not displayed and given a display.
 */
function undone(e: Element, rule: CSSStyleDeclaration) {
	const now = styleOf(e);
	const opacity = rule.getPropertyValue('opacity');
	const display = rule.getPropertyValue('display');
	return (
		(parseFloat(now.opacity) < 0.1 && opacity !== '' && parseFloat(opacity) >= 0.1) ||
		(now.visibility === 'hidden' && rule.getPropertyValue('visibility') === 'visible') ||
		(now.display === 'none' && display !== '' && display !== 'none')
	);
}

/** The selectors of a list, split at commas outside parentheses. */
function selectors(list: string) {
	const out: string[] = [];
	let depth = 0,
		start = 0;
	for (let i = 0; i < list.length; i++) {
		const c = list[i];
		if (c === '(') depth++;
		else if (c === ')') depth--;
		else if (c === ',' && depth === 0) {
			out.push(list.slice(start, i).trim());
			start = i + 1;
		}
	}
	out.push(list.slice(start).trim());
	return out;
}

/** The selectors of every rule in use now that reveals something on :hover, without the :hover. */
function hoverRules(rules: CSSRuleList, found: HoverRule[]) {
	for (const rule of rules) {
		if (rule instanceof CSSStyleRule) {
			if (rule.selectorText.includes(':hover'))
				for (const one of selectors(rule.selectorText))
					if (one.includes(':hover'))
						found.push({ selector: one.replace(/:hover/g, '') || '*', style: rule.style });
		} else if (rule instanceof CSSMediaRule) {
			if (matchMedia(rule.media.mediaText).matches) hoverRules(rule.cssRules, found);
		} else if (rule instanceof CSSSupportsRule) {
			if (CSS.supports(rule.conditionText)) hoverRules(rule.cssRules, found);
		} else if (rule instanceof CSSImportRule) {
			const media = rule.media.mediaText;
			if (rule.styleSheet && (!media || matchMedia(media).matches)) read(rule.styleSheet, found);
		} else if ('cssRules' in rule) {
			// Layers and containers: their rules apply as written.
			hoverRules((rule as CSSGroupingRule).cssRules, found);
		}
	}
}

function read(sheet: CSSStyleSheet, found: HoverRule[]) {
	try {
		hoverRules(sheet.cssRules, found);
	} catch {
		// Another origin's sheet cannot be read: the app's own are all same-origin.
	}
}

/**
 * Every control hidden now that a rule in use shows only under hover, named; on a touch screen these
 * cannot be reached.
 */
export function hoverOnly(): string[] {
	const found: HoverRule[] = [];
	for (const sheet of document.styleSheets)
		if (!sheet.disabled && (!sheet.media.mediaText || matchMedia(sheet.media.mediaText).matches))
			read(sheet, found);
	const problems = new Set<string>();
	for (const { selector, style } of found) {
		let elements: NodeListOf<Element>;
		try {
			elements = document.querySelectorAll(selector);
		} catch {
			// What is left without :hover is no selector (`:not(:hover)`): nothing to look for.
			continue;
		}
		for (const e of elements) {
			if (!undone(e, style)) continue;
			const control = e.matches(CONTROLS) ? e : e.querySelector(CONTROLS);
			if (control) problems.add(describe(control) + ' (shown by ' + selector + ':hover)');
		}
	}
	return [...problems];
}
