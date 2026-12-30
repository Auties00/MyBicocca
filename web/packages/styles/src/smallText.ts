import type { Declaration, Plugin } from 'postcss';

/** The smallest text Apple's guidelines allow on iOS (Human Interface Guidelines, Typography). */
const LEAST_PX = 11;
/** The smallest root size app.html sets on iOS, in px. */
const SMALLEST_ROOT = 14;

/**
 * Keeps small text legible on an iPhone set to a smaller text size, which app.html follows with the
 * root's size: a size in rem that would come out under 11px there stops at 11px, or at what it is by
 * default where the design draws it smaller still. Only where the root can shrink, on iOS (the
 * property tested is compiled for iOS alone), so every other browser keeps its own sizes.
 */
export function smallText(): Plugin {
	return {
		postcssPlugin: 'small-text',
		Once(root, { postcss }) {
			const declarations: Declaration[] = [];
			root.walkDecls(/^(font|font-size|--type-[\w-]+)$/, (found) => void declarations.push(found));
			for (const declaration of declarations) {
				const value = legible(declaration.value);
				if (value === declaration.value) continue;
				const rule = postcss.atRule({
					name: 'supports',
					params: '(-webkit-touch-callout: none)'
				});
				rule.append(declaration.clone({ value }));
				declaration.after(rule);
			}
		}
	};
}

/** `value` with the least each small size in it may come to. */
export function legible(value: string): string {
	return value.replaceAll(/(?<![\w.-])(\d*\.\d+)rem\b/g, (size, rem: string) => {
		const px = Number(rem) * 16;
		return Number(rem) * SMALLEST_ROOT < LEAST_PX
			? `max(${Math.min(LEAST_PX, px)}px, ${size})`
			: size;
	});
}
