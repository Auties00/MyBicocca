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
 * - `dvh` and its kin: hundredths of the window as the app's `polyfills.ts` measures it. A plain
 *   `vh` counts the space under the address bar, putting the end of a full-height page out of reach;
 * - `translate`, `rotate` and `scale`: one `transform`;
 * - `@starting-style`: behind `STARTING_STYLE_SAFE`. Chrome 118 to 121 (Edge too) stop answering when
 *   a page whose style sheets hold any `@starting-style` rule is reloaded, the sheets then coming
 *   from the cache; they never paint a starting style either way.
 */
/**
 * What a browser passes before it reads `@starting-style`: Chrome from 123, Safari from 17.5 and
 * Firefox from 120, so every browser that knows `@starting-style` passes but Chromium 117 to 122.
 */
export const STARTING_STYLE_SAFE = '(color: light-dark(red, red))';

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
