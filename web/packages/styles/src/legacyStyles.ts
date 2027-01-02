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
 *   (`PHONE_CONTAINER_PX`). What is much narrower gives its own width: `--cqi`, a hundredth of it;
 * - `@container … (width < N)` with N above a phone's width: such a container is narrower than N
 *   whatever it holds, so its rules apply where container queries are unknown. Otherwise those
 *   browsers keep the rules written outside any query, which are not the narrow layout when it is
 *   the query that makes it (Chrome 91 left the Library's photo below its hours, and a link under
 *   its booking button). A query for a wider container, or for one narrower than a phone, is not
 *   known to hold: left as it is;
 * - `dvh` and its kin: hundredths of the window as the app's `polyfills.ts` measures it. A plain
 *   `vh` counts the space under the address bar, putting the end of a full-height page out of reach;
 * - `contain-intrinsic-block-size: auto …` (Chrome before 98): the same height without `auto`. Rows that
 *   `content-visibility: auto` has not drawn yet were empty there: the catalogue's results came up a few
 *   pixels high each and jumped to their place a moment later, under a press on the first of them (CI,
 *   Chrome 91), and a list was only as long as what had been drawn of it;
 * - `lh` (Chrome before 109, Firefox before 120, Safari before 16.4): the line height the rule itself sets,
 *   in `em`. A line kept for a word that comes later had no height, a field for a long answer two rows
 *   whatever it asked for. A rule that inherits its font can't be known here: it gives its own value
 *   under `@supports not (height: 1lh)` (`oldestBrowsers.test.ts` asks for it).
 *   Another font for the same element in another rule is not seen;
 * - `translate`, `rotate` and `scale`: one `transform`;
 * - `color-mix()` (Chrome before 111, Safari before 16.2): the nearest colour Chrome 91 can draw
 *   (`unmixed`). With a var() in it the declaration is valid when read and void when used, the
 *   colour then lost altogether: Chrome 91 drew today's number in the calendar white on white, and
 *   the dark calendar's events with no fill. Not a colour of its own (tokens.css gives the
 *   palette's);
 * - `oklch()` with a var() in it, or beside one (Chrome before 111, Firefox before 113): void when used, like
 *   color-mix(). The nearest `rgba()` where it is written in numbers, else an `hsl()` of the same hue
 *   (`plainColours`), unless the style sheet gives its own for the same property under
 *   `@supports not (color: oklch(…))`;
 * - a colour made invisible, `oklch(from … l c h / 0)` (Chrome before 119, Firefox before 128, Safari before
 *   16.4): `transparent`;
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

/** Chrome before 111 and Firefox before 113. */
export const WITHOUT_OKLCH = 'not (color: oklch(50% 0.1 10))';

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

			// What a style sheet already gives in plain colours: a selector and a property. It has to stand
			// after what it replaces, as any fallback under @supports.
			const given = new Set<string>();
			root.walkAtRules('supports', (rule) => {
				if (!rule.params.startsWith('not (color: oklch(')) return;
				rule.walkDecls(({ prop, parent }) => {
					for (const selector of (parent as Rule).selectors ?? []) given.add(`${selector} ${prop}`);
				});
			});
			const isGiven = (parent: Container | undefined, prop: string) =>
				parent?.type === 'rule' &&
				(parent as Rule).selectors.every((selector) => given.has(`${selector} ${prop}`));

			const declarations: Declaration[] = [];
			root.walkDecls((declaration) => void declarations.push(declaration));
			const moved = new Set<Container>();
			for (const declaration of declarations) {
				const { prop, parent } = declaration;
				const value = unrelated(declaration.value);
				if (
					value.includes('oklch(') &&
					/\b(var|light-dark)\(/.test(value) &&
					!isGiven(parent, prop)
				) {
					// Put in first, so that it ends up behind the other fallbacks: these browsers know neither
					// color-mix() nor container units.
					const drawn = plainColours(unmixed(measured(uncontained(value))));
					if (!drawn.includes('oklch(')) {
						const rule = postcss.atRule({ name: 'supports', params: WITHOUT_OKLCH });
						rule.append(declaration.clone({ value: drawn }));
						declaration.after(rule);
					}
				}
				// Also in front of those for the container and window units, which it holds as well.
				const line = /\dlh\b/.test(value) ? lineHeight(parent) : undefined;
				if (line) {
					const inEms = measured(uncontained(value)).replaceAll(
						/([\d.]+)lh\b/g,
						(_, lines) => `${Number((Number(lines) * line).toFixed(4))}em`
					);
					declaration.after(unless('height: 1lh', declaration.clone({ value: inEms })));
				}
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
				let plain = uncontained(value);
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
				if (value !== declaration.value) {
					declaration.after(
						unless('color: oklch(from red l c h / 0)', declaration.clone({ value }))
					);
				}
				const height =
					prop === 'contain-intrinsic-block-size' ? /^auto\s+(.+)$/s.exec(value)?.[1] : undefined;
				if (height) {
					declaration.after(
						unless(
							'contain-intrinsic-block-size: auto 1px',
							declaration.clone({ prop: 'contain-intrinsic-size', value: `0 ${height}` })
						)
					);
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

/** The line height of each type style, `--type-body` and the like, as tokens.css writes it: a number. */
const TYPE_LINES: ReadonlyMap<string, number> = new Map(
	[
		...readFileSync(new URL('./tokens.css', import.meta.url), 'utf8').matchAll(
			/(--type-[\w-]+):[^;]*?\/\s*([\d.]+)\s+var\(--font/g
		)
	].map(([, name, line]) => [name, Number(line)])
);

/** The line height a rule sets, as a number: its own `line-height`, or its font's. */
function lineHeight(rule: Container | undefined): number | undefined {
	let line: number | undefined;
	rule?.each((node) => {
		if (node.type !== 'decl') return;
		const type = /^var\((--type-[\w-]+)\)$/.exec(node.value)?.[1];
		if (node.prop === 'font') line = type ? TYPE_LINES.get(type) : undefined;
		if (node.prop === 'line-height') line = Number(node.value) || undefined;
	});
	return line;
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

/**
 * `value` with each `oklch()` in it as a colour Chrome 91 can draw. Written in numbers alone, the sRGB
 * colour it is. With a var() for its hue or chroma, which are not known here, an `hsl()`: sRGB puts an
 * oklch hue some 30 degrees after the hsl one that looks alike, and hsl's lightness is not perceptual,
 * so it is set where no hue comes out nearer to the middle than the oklch() colour does: a light tone at
 * least as light, a dark one at least as dark, so what kept its contrast keeps it. One whose lightness
 * is a var(), or taken from another colour (`from`), is left: its style sheet gives its own.
 */
export function plainColours(value: string): string {
	let out = '';
	let rest = value;
	for (;;) {
		const at = rest.indexOf('oklch(');
		if (at < 0) return out + rest;
		let depth = 0;
		let end = at + 'oklch('.length;
		for (; end < rest.length; end++) {
			if (rest[end] === '(') depth++;
			else if (rest[end] === ')' && depth-- === 0) break;
		}
		const inside = rest.slice(at + 'oklch('.length, end);
		out += rest.slice(0, at) + (plainColour(inside) ?? `oklch(${inside})`);
		rest = rest.slice(end + 1);
	}
}

/** What a var() in a chroma is taken for: the middle of the catalogue's. The palettes' is a scale, about 1. */
const CHROMA = 0.1;

function plainColour(inside: string): string | undefined {
	const words = split(inside.trim());
	const slash = words.indexOf('/');
	const alpha = slash < 0 ? undefined : words.slice(slash + 1).join(' ');
	const [l, c, h] = slash < 0 ? words : words.slice(0, slash);
	const lightness = /^[\d.]+%?$/.test(l) ? Number.parseFloat(l) / (l.endsWith('%') ? 100 : 1) : NaN;
	if (Number.isNaN(lightness) || c === undefined || h === undefined) return undefined;
	const numbers = [c, h].every((word) => /^-?[\d.]+$/.test(word));
	if (numbers) {
		const channels = srgb(lightness, Number(c), Number(h)).map((x) => Math.round(x * 255));
		return alpha === undefined
			? `rgb(${channels.join(', ')})`
			: `rgba(${channels.join(', ')}, ${alpha})`;
	}
	const chroma = chromaOf(c, c.includes('--p-chroma') ? 1 : CHROMA);
	if (Number.isNaN(chroma)) return undefined;
	const { saturation, light } = tone(lightness, chroma);
	const strength =
		chroma === 0 || /^[\d.]+$/.test(c)
			? `${saturation}%`
			: `calc(${bare(c)} * ${Math.round(saturation / chroma)}%)`;
	const hue = `calc(${bare(h)} - 30)`;
	return alpha === undefined
		? `hsl(${hue}, ${strength}, ${light}%)`
		: `hsla(${hue}, ${strength}, ${light}%, ${alpha})`;
}

/** What stands in a calc(), in parentheses where it adds up. */
const bare = (word: string) => {
	const inside = /^calc\((.*)\)$/s.exec(word)?.[1];
	return inside === undefined ? word : /\s[+-]\s/.test(inside) ? `(${inside})` : inside;
};

/** A chroma with `unknown` for each var() in it: sums and products of numbers only. */
function chromaOf(word: string, unknown: number): number {
	const sum = word
		.replaceAll(/var\((?:[^()]|\([^()]*\))*\)/g, String(unknown))
		.replaceAll(/calc|[()]/g, '');
	return sum
		.split(/\s\+\s/)
		.reduce((total, part) => total + part.split('*').reduce((x, y) => x * Number(y), 1), 0);
}

/** An oklch colour's sRGB channels, 0 to 1, cut to what sRGB has. */
function srgb(l: number, c: number, h: number): number[] {
	const a = c * Math.cos((h * Math.PI) / 180);
	const b = c * Math.sin((h * Math.PI) / 180);
	const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
		-1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
		-0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z
	].map((linear) => {
		const part = Math.min(1, Math.max(0, linear));
		return part <= 0.0031308 ? 12.92 * part : 1.055 * part ** (1 / 2.4) - 0.055;
	});
}

/** An hsl colour's sRGB channels, 0 to 1; the saturation and the lightness as 0 to 1. */
function fromHsl(h: number, s: number, l: number): number[] {
	return [0, 8, 4].map((n) => {
		const k = (n + h / 30) % 12;
		return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
	});
}

/** WCAG's relative luminance. */
export function luminance(channels: readonly number[]): number {
	const [r, g, b] = channels.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const tones = new Map<string, { saturation: number; light: number }>();

/** The hsl() saturation and lightness, in percent, for an oklch lightness and chroma at any hue. */
function tone(l: number, c: number): { saturation: number; light: number } {
	const key = `${l} ${c}`;
	const known = tones.get(key);
	if (known) return known;
	const hues = Array.from({ length: 36 }, (_, i) => i * 10);
	const asked = hues.map((h) => srgb(l, c, h));
	const strengths = asked
		.map((channels) => {
			const [most, least] = [Math.max(...channels), Math.min(...channels)];
			const middle = (most + least) / 2;
			return most === least ? 0 : (most - least) / 2 / Math.min(middle, 1 - middle);
		})
		.sort((x, y) => x - y);
	const saturation = Math.min(70, Math.round(strengths[18] * 100));
	const lighter = l >= 0.65;
	let light = lighter ? 100 : 0;
	for (;;) {
		const next = lighter ? light - 1 : light + 1;
		const holds = hues.every((h, i) => {
			const drawn = luminance(fromHsl((h + 330) % 360, saturation / 100, next / 100));
			const meant = luminance(asked[i]);
			return lighter ? drawn >= meant : drawn <= meant;
		});
		if (!holds || next <= 0 || next >= 100) break;
		light = next;
	}
	const found = { saturation, light };
	tones.set(key, found);
	return found;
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

/** `value` with each colour made invisible from another as `transparent`. */
function unrelated(value: string): string {
	return value.replaceAll(/oklch\(\s*from\s[^/;]*?\sl\s+c\s+h\s*\/\s*0\s*\)/g, 'transparent');
}

/** Sizes in container units, taken from the window. */
function uncontained(value: string): string {
	return value.replaceAll(/([\d.]+)cq(i|w|min)\b/g, (_, size: string, unit: string) => {
		if (unit !== 'min')
			return `calc(${size} * var(--cqi, min(1vw, ${PHONE_CONTAINER_PX / 100}px)))`;
		const px = (Number(size) * PHONE_CONTAINER_PX) / 100;
		return `min(${size}vmin, ${Number(px.toFixed(2))}px)`;
	});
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
