import { readFileSync } from 'node:fs';
import type { AtRule, Container, Declaration, Plugin, Rule } from 'postcss';

/**
 * Fallbacks for browsers a student may still have: Chrome from 91 (Android 12 as it shipped) and
 * Safari from 15.5. They drop what they don't know without a word: menus open invisibly, a panel
 * grows as wide as the map. Written once here, not in each component, and inside
 * `@supports`, so current browsers skip them and the minifier doesn't merge them away.
 *
 * - `@layer`: Chrome before 99 ignores the whole block, reset and tokens included;
 * - `@media (width < 600px)`: as `max-width`. The minifier writes `not (min-width: 600px)`, which Safari
 *   before 16.4 and Chrome before 104 never match, so no rule meant for phones applies;
 * - `:popover-open`: the polyfill marks an open popover with a class instead, and Chrome 112 and 113
 *   call the state `:open`;
 * - `overflow: clip`: what a box cuts off would widen the page;
 * - `overflow-wrap: anywhere`: Safari 15 sizes a box's min-content as if the word could not break,
 *   so a long address widens the grid track it sits in and the page with it (CI, iOS 15.5: an
 *   appointment's e-mail made its track 204 px wide where 150 px were left, the page 408 px in a
 *   390 px window). The older `word-break: break-word` gives the same breaks and shrinks the
 *   min-content as well; written for browsers without container queries (Safari before 16, Chrome
 *   before 105), unless the rule sets its own `word-break`;
 * - `cqi`, `cqw` and `cqmin`: taken from the window, as if the container were no wider than a phone
 *   (`PHONE_CONTAINER_PX`);
 * - `@container … (width < N)` with N above a phone's width: such a container is narrower than N
 *   whatever it holds, so its rules apply where container queries are unknown. Otherwise those
 *   browsers keep the rules written outside any query, which are not the narrow layout when it is
 *   the query that makes it (Chrome 91 left the Library's photo below its hours, and a link under
 *   its booking button). A query for a wider container, or for one narrower than a phone, is not
 *   known to hold: left as it is;
 * - `dvh` and its kin: hundredths of the window as the app's `polyfills.ts` measures it. A plain
 *   `vh` counts the space under the address bar, putting the end of a full-height page out of reach;
 * - `translate`, `rotate` and `scale`: one `transform`;
 * - `color-mix()` (Chrome before 111, Safari before 16.2): the nearest colour Chrome 91 can draw
 *   (`unmixed`). With a var() in it the declaration is valid when read and void when used, the
 *   colour then lost altogether: Chrome 91 drew today's number in the calendar white on white, and
 *   the dark calendar's events with no fill. Not a colour of its own (tokens.css gives the
 *   palette's);
 * - an `outline` in a colour of its own: Safari 15.4 to 16.3 reads an outline's colour as if it knew no
 *   oklch(), and drops the outline with it, though it draws the same colour anywhere else. There the
 *   accent becomes the focus ring's colour, which tokens.css gives in plain, and any other the
 *   text's;
 * - `@starting-style`: behind `STARTING_STYLE_SAFE`. Chrome 118 to 121 (Edge too) stop answering when
 *   a page whose style sheets hold any `@starting-style` rule is reloaded, the sheets then coming
 *   from the cache; they never paint a starting style either way.
 */
/**
 * What a browser passes before it reads `@starting-style`: Chrome from 123, Safari from 17.5 and
 * Firefox from 120, so every browser that knows `@starting-style` passes but Chromium 117 to 122.
 */
export const STARTING_STYLE_SAFE = '(color: light-dark(red, red))';

/** Safari 15.4 to 16.3, which draws oklch() but not in an outline. */
export const OUTLINE_WITHOUT_OKLCH =
	'(color: oklch(50% 0.1 10)) and (not (outline-color: oklch(50% 0.1 10)))';

/** The widest a container is taken to be where container units are unknown: a phone's. */
const PHONE_CONTAINER_PX = 420;

export function legacyStyles(): Plugin {
	return {
		postcssPlugin: 'legacy-styles',
		Once(root, { postcss }) {
			const unless = (params: string, ...nodes: Declaration[]) => {
				const rule = postcss.atRule({ name: 'supports', params: `not (${params})` });
				rule.append(...nodes);
				return rule;
			};

			root.walkAtRules('media', (media) => {
				media.params = plainRanges(media.params);
			});

			const opened: Rule[] = [];
			root.walkRules((rule) => {
				if (rule.selector.includes(':popover-open')) opened.push(rule);
			});
			// Apart from the original: one unknown selector makes a browser drop the whole list. Chrome 112
			// and 113 shipped popovers with the state called :open.
			for (const rule of opened) {
				for (const state of ['.\\:popover-open', ':open']) {
					const selector = rule.selector.replaceAll(/(?<!\\):popover-open/g, state);
					rule.after(rule.clone({ selector }));
				}
			}

			const declarations: Declaration[] = [];
			root.walkDecls((declaration) => void declarations.push(declaration));
			const moved = new Set<Container>();
			for (const declaration of declarations) {
				const { prop, value, parent } = declaration;
				if (prop === 'overflow' && value === 'clip') {
					declaration.after(unless('overflow: clip', declaration.clone({ value: 'hidden' })));
				}
				if (
					prop === 'overflow-wrap' &&
					value === 'anywhere' &&
					!ownDeclaration(parent, 'word-break')
				) {
					declaration.after(
						unless(
							'container-type: inline-size',
							declaration.clone({ prop: 'word-break', value: 'break-word' })
						)
					);
				}
				let plain = value.replaceAll(/([\d.]+)cq(i|w|min)\b/g, (_, size: string, unit: string) => {
					const viewport = unit === 'min' ? 'vmin' : 'vw';
					const px = (Number(size) * PHONE_CONTAINER_PX) / 100;
					return `min(${size}${viewport}, ${Number(px.toFixed(2))}px)`;
				});
				if (plain !== value) {
					plain = measured(plain);
					declaration.after(unless('width: 1cqi', declaration.clone({ value: plain })));
				}
				const still = measured(value);
				if (still !== value && plain === value) {
					declaration.after(unless('height: 1dvh', declaration.clone({ value: still })));
				}
				if (
					value.includes('color-mix(') &&
					!/color-mix\(\s*in\s+[\w-]+\s*,\s*red\s*,\s*red\s*\)/.test(value)
				) {
					declaration.after(
						unless(
							'color: color-mix(in srgb, red, red)',
							declaration.clone({ value: unmixed(value) })
						)
					);
				}
				if (/^outline(-color)?$/.test(prop) && plainOutline(value) !== value) {
					const rule = postcss.atRule({ name: 'supports', params: OUTLINE_WITHOUT_OKLCH });
					rule.append(declaration.clone({ value: plainOutline(value) }));
					declaration.after(rule);
				}
				if (!/^(translate|rotate|scale)$/.test(prop) || !parent || moved.has(parent)) continue;
				moved.add(parent);
				const transform = asTransform(parent);
				if (transform) {
					// From where the transform was written, as Vite resolves a declaration's urls from it.
					const source = declaration.source;
					parent.append(
						unless('translate: 0', postcss.decl({ prop: 'transform', value: transform, source }))
					);
				}
			}

			const narrow: AtRule[] = [];
			root.walkAtRules('container', (rule) => {
				if (holdsForPhone(rule.params)) narrow.push(rule);
			});
			for (const rule of narrow) {
				const fallback = postcss.atRule({
					name: 'supports',
					params: 'not (container-type: inline-size)'
				});
				for (const node of rule.nodes ?? []) fallback.append(node.clone());
				rule.after(fallback);
			}

			const starting: AtRule[] = [];
			root.walkAtRules('starting-style', (rule) => void starting.push(rule));
			for (const rule of starting) {
				const parent = rule.parent;
				if (parent?.type === 'atrule' && (parent as AtRule).params === STARTING_STYLE_SAFE)
					continue;
				const guard = postcss.atRule({ name: 'supports', params: STARTING_STYLE_SAFE });
				rule.replaceWith(guard);
				guard.append(rule);
			}

			root.walkAtRules('layer', (layer) => {
				if (!layer.nodes || !['reset', 'base', 'tokens', 'utilities'].includes(layer.params)) {
					return;
				}
				const fallback = postcss.atRule({ name: 'supports', params: 'not (color: revert-layer)' });
				for (const node of layer.nodes) fallback.append(node.clone());
				layer.after(fallback);
			});
		}
	};
}

/**
 * Whether a container query holds for every container no wider than a phone: only a maximum width
 * (`width < N`, `width <= N`, `max-width: N`, inline size alike) above PHONE_CONTAINER_PX, named or not.
 */
export function holdsForPhone(params: string): boolean {
	const found =
		/^\s*(?:[\w-]+\s+)?\(\s*(?:width|inline-size)\s*<=?\s*([\d.]+)px\s*\)\s*$/.exec(params) ??
		/^\s*(?:[\w-]+\s+)?\(\s*max-(?:width|inline-size)\s*:\s*([\d.]+)px\s*\)\s*$/.exec(params);
	return !!found && Number(found[1]) > PHONE_CONTAINER_PX;
}

/** An outline with each colour that may be written in oklch() as one drawn where OUTLINE_WITHOUT_OKLCH holds. */
export function plainOutline(value: string): string {
	return split(value)
		.map((word) => {
			if (word === 'var(--accent)') return 'var(--focus)';
			const plain =
				word === 'var(--focus)' || !/^(var|color-mix|light-dark|okl(ch|ab))\(/.test(word);
			return plain ? word : 'currentColor';
		})
		.join(' ');
}

/** How light a colour is mixed with transparent must stay where its own alpha cannot be computed. */
const TINT = '128, 128, 128';

/**
 * The colours tokens.css gives Chrome 91 (its fallback where oklch() is unknown) that are the same in
 * every palette, light and dark: a mix of one of them with transparent is that colour at the mix's
 * alpha, exactly. The others (the accent, the containers) are the palette's.
 */
export const PLAIN_TOKENS: ReadonlyMap<string, readonly [string, string]> = (() => {
	const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
	const block = css.slice(css.indexOf('@supports not (color: oklch(50% 0.1 10))'));
	const found = new Map<string, readonly [string, string]>();
	for (const m of block.matchAll(/(--[\w-]+):\s*light-dark\((#[\da-f]{6}),\s*(#[\da-f]{6})\);/gi))
		if (!found.has(m[1])) found.set(m[1], [m[2], m[3]]);
	return found;
})();

/**
 * `value` with each `color-mix()` in it as a colour Chrome 91 can draw. Two colours: the one that
 * weighs more (the greater written percentage, 50% each when neither is written, the rest of 100%
 * for the other), or the first where a weight is not a number (`calc()`, `var()`). One of them
 * transparent: never transparent, as nothing would then show (a disabled button's label, a hover,
 * a hairline), but the other colour at the mix's alpha: computed for a written colour (`#fff 20%`
 * as rgba) and for a token Chrome 91 has the same in every palette (PLAIN_TOKENS: the surfaces, the
 * text), and for another `var()` or `currentColor`, whose channels are not known here, the colour
 * itself from 50% up and, below, a grey at that alpha (black for a shadow): a faint tint stays faint
 * rather than turning solid and hiding what is on it. Inner mixes first.
 */
export function unmixed(value: string): string {
	const at = value.lastIndexOf('color-mix(');
	if (at < 0) return value;
	let depth = 0;
	let end = at + 'color-mix('.length;
	for (; end < value.length; end++) {
		if (value[end] === '(') depth++;
		else if (value[end] === ')') {
			if (depth === 0) break;
			depth--;
		}
	}
	if (end >= value.length) return value;
	const parts = commas(value.slice(at + 'color-mix('.length, end));
	if (parts.length !== 3) return value;
	const [first, second] = parts.slice(1).map((part) => {
		// A colour and, before or after it, its weight: a percentage, or what gives one (calc(), var()).
		const words = split(part.trim());
		const weight = words.find((word) => /^-?[\d.]+%$/.test(word));
		const rest = words.filter((word) => word !== weight);
		const colour = rest.find((word) => !/^calc\(/.test(word)) ?? rest[0] ?? '';
		const unknown = weight === undefined && rest.length > 1;
		return {
			colour,
			weight: weight === undefined ? undefined : Number.parseFloat(weight),
			unknown
		};
	});
	const weights = () => {
		const a = first.weight ?? (second.weight === undefined ? 50 : 100 - second.weight);
		return [a, second.weight ?? 100 - a];
	};
	let colour: string;
	const clear = [first, second].findIndex((p) => p.colour.toLowerCase() === 'transparent');
	if (clear >= 0) {
		const other = clear === 0 ? second : first;
		const alpha = clear === 0 ? weights()[1] : weights()[0];
		colour =
			first.unknown || second.unknown || other.colour.toLowerCase() === 'transparent'
				? other.colour
				: withAlpha(other.colour, Math.max(0, Math.min(100, alpha)) / 100);
	} else {
		const [a, b] = weights();
		colour = !first.unknown && !second.unknown && b > a ? second.colour : first.colour;
	}
	return unmixed(value.slice(0, at) + colour + value.slice(end + 1));
}

/** A colour at an alpha: computed when it is written out, otherwise as `unmixed` says. */
function withAlpha(colour: string, alpha: number): string {
	const a = Number(alpha.toFixed(3));
	const named: Record<string, string> = { white: '255, 255, 255', black: '0, 0, 0' };
	const hex = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(colour)?.[1];
	if (hex) {
		const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
		const channels = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16));
		return `rgba(${channels.join(', ')}, ${a})`;
	}
	const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*\)$/i.exec(colour);
	if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${a})`;
	if (named[colour.toLowerCase()]) return `rgba(${named[colour.toLowerCase()]}, ${a})`;
	const token = PLAIN_TOKENS.get(/^var\((--[\w-]+)\)$/.exec(colour)?.[1] ?? '');
	if (token) return `light-dark(${withAlpha(token[0], alpha)}, ${withAlpha(token[1], alpha)})`;
	if (a >= 0.5) return colour;
	return /shadow/i.test(colour) ? `rgba(0, 0, 0, ${a})` : `rgba(${TINT}, ${a})`;
}

/** Splits on the commas outside parentheses. */
function commas(value: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let from = 0;
	for (let i = 0; i < value.length; i++) {
		if (value[i] === '(') depth++;
		else if (value[i] === ')') depth--;
		else if (value[i] === ',' && depth === 0) {
			parts.push(value.slice(from, i));
			from = i + 1;
		}
	}
	parts.push(value.slice(from));
	return parts;
}

/** Whether the rule itself declares the property. */
function ownDeclaration(rule: Container | undefined, prop: string): boolean {
	return (rule?.nodes ?? []).some((node) => node.type === 'decl' && node.prop === prop);
}

/** The heights of the visible window, taken from the one the app's `polyfills.ts` measures. */
function measured(value: string): string {
	return value.replaceAll(/\b([\d.]+)[dsl]vh\b/g, 'calc($1 * var(--window-vh, 1vh))');
}

/** Sizes compared with `<` and `>` as the `min-` and `max-` features every browser knows. */
export function plainRanges(query: string): string {
	const feature = (name: string, operator: string, size: string) => {
		const value = Number.parseFloat(size);
		const unit = size.slice(String(value).length);
		// As near as the features get to leaving the size itself out.
		const step = unit === 'px' ? 0.02 : 0.001;
		const exact = operator.length === 2;
		return operator.startsWith('<')
			? `(max-${name}: ${exact ? size : Number((value - step).toFixed(3)) + unit})`
			: `(min-${name}: ${exact ? size : Number((value + step).toFixed(3)) + unit})`;
	};
	const turned: Record<string, string> = { '<': '>', '<=': '>=', '>': '<', '>=': '<=' };
	const size = String.raw`[\d.]+(?:px|r?em)`;
	return query
		.replaceAll(
			new RegExp(
				String.raw`\(\s*(${size})\s*([<>]=?)\s*(width|height)\s*([<>]=?)\s*(${size})\s*\)`,
				'g'
			),
			(_, from: string, first: string, name: string, second: string, to: string) =>
				`${feature(name, turned[first], from)} and ${feature(name, second, to)}`
		)
		.replaceAll(
			new RegExp(String.raw`\(\s*(${size})\s*([<>]=?)\s*(width|height)\s*\)`, 'g'),
			(_, from: string, operator: string, name: string) => feature(name, turned[operator], from)
		)
		.replaceAll(
			new RegExp(String.raw`\(\s*(width|height)\s*([<>]=?)\s*(${size})\s*\)`, 'g'),
			(_, name: string, operator: string, to: string) => feature(name, operator, to)
		);
}

/** The `transform` standing for a rule's separate properties, unless it has one of its own. */
function asTransform(rule: Container): string | undefined {
	const own = new Map<string, string>();
	for (const node of rule.nodes ?? []) {
		if (node.type === 'decl') own.set(node.prop, node.value);
	}
	if (own.has('transform')) return undefined;
	const parts = ['translate', 'rotate', 'scale'].flatMap((name) => {
		const value = own.get(name);
		return value === undefined || value === 'none' ? [] : [`${name}(${split(value).join(', ')})`];
	});
	return parts.length > 0 ? parts.join(' ') : 'none';
}

/** Splits on the spaces outside parentheses: `var(--tx, 0) -100%` has two parts. */
function split(value: string): string[] {
	return value.match(/(?:[^\s()]+(?:\((?:[^()]|\([^()]*\))*\))?)+/g) ?? [value];
}
