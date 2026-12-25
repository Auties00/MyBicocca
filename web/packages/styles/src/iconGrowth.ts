import type { Plugin, Rule } from 'postcss';

/** The largest icon that grows, in px: a larger one is decoration, and large enough. */
const LARGEST_PX = 24;
/** How much of its box an icon may fill. */
const MOST_OF_BOX = 0.8;

/**
 * Lets icons grow with enlarged text (`--icon-scale` in tokens.css: 1 at the design's size). A
 * component gives its icons a square size in px, on `:global(svg)` or on the class it passes them;
 * the size is multiplied here, so a new icon follows by itself. In a box with its own size in px the
 * icon stops short of the edges. `--icon-scale: 1` on a container keeps the icons sized this way as
 * they are; those sized by `--icon` and `--icon-sm` grow regardless.
 */
export function iconGrowth(): Plugin {
	return {
		postcssPlugin: 'icon-growth',
		Once(root) {
			const boxes = new Map<string, number>();
			root.walkRules((rule) => {
				const size = square(rule);
				if (size === undefined) return;
				for (const selector of rule.selectors)
					boxes.set(selector, Math.min(size, boxes.get(selector) ?? size));
			});
			root.walkRules((rule) => {
				const size = square(rule);
				if (size === undefined || size > LARGEST_PX) return;
				const holders = rule.selectors.map(holderOfIcon);
				if (holders.includes(undefined)) return;
				const box = Math.min(...holders.map((holder) => boxes.get(holder!) ?? Infinity));
				const most = Math.max(size, Math.floor(box * MOST_OF_BOX));
				const grown = `${size}px * var(--icon-scale, 1)`;
				rule.walkDecls(/^(inline|block)-size$/, (declaration) => {
					declaration.value = most < Infinity ? `min(${grown}, ${most}px)` : `calc(${grown})`;
				});
			});
		}
	};
}

/** The px size a rule gives both ways, if it does. */
function square(rule: Rule): number | undefined {
	const sizes = { 'inline-size': '', 'block-size': '' };
	rule.each((node) => {
		if (node.type === 'decl' && node.prop in sizes)
			sizes[node.prop as keyof typeof sizes] = node.value;
	});
	const px = /^(\d+(?:\.\d+)?)px$/.exec(sizes['inline-size']);
	return px && sizes['block-size'] === px[0] ? Number(px[1]) : undefined;
}

/**
 * What holds the icon a selector of a component names; undefined where it names none. An icon is
 * another component's: Svelte has not scoped the svg, or the class.
 */
function holderOfIcon(selector: string): string | undefined {
	const [, holder, icon] = /^(.*[^ >])[ >]+([^ >]+)$/.exec(selector) ?? [];
	if (!icon || !/^(svg|\.)/.test(icon) || icon.includes('.svelte-')) return undefined;
	return holder.includes('.svelte-') ? holder : undefined;
}
