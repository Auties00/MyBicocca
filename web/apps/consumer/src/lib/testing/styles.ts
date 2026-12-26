import { readFileSync } from 'node:fs';

/**
 * What a component's styles say of one class in a window this wide, enlarged text or not: later rules
 * over earlier ones, those for enlarged text over the others, as they are the more specific.
 */
export function styles(component: string, name: string, width: number, large = false) {
	const source = readFileSync(new URL(`../${component}`, import.meta.url), 'utf8');
	const css = source.slice(source.indexOf('<style>') + 7).replaceAll(/\/\*[^]*?\*\//g, '');
	const usual: Record<string, string> = {};
	const enlarged: Record<string, string> = {};
	const around: string[] = [];
	for (const [whole, head, body] of css.matchAll(/([^{}]*)(?:\{([^{}]*)(?=[}])\}|\{|\})/g)) {
		if (body === undefined) {
			if (whole.endsWith('{')) around.push(head.trim());
			else around.pop();
			continue;
		}
		const holds = around.every((query) => {
			const [, limit] = /^@media \(width < (\d+)px\)$/.exec(query) ?? [];
			return limit !== undefined && width < Number(limit);
		});
		if (!holds) continue;
		for (const selector of head.split(',').map((one) => one.trim())) {
			const rules =
				selector === name
					? usual
					: large && selector === `:global(html[data-large-text]) ${name}`
						? enlarged
						: undefined;
			if (rules)
				for (const [, property, value] of body.matchAll(/([\w-]+):\s*([^;]+);/g))
					rules[property] = value.trim();
		}
	}
	return { ...usual, ...enlarged };
}

/** Whether a text too long for its lines loses its end. */
export function cut(rules: Record<string, string>) {
	const clamped =
		rules.display === '-webkit-box' && (rules['-webkit-line-clamp'] ?? 'none') !== 'none';
	return clamped || (rules['text-overflow'] === 'ellipsis' && rules['white-space'] === 'nowrap');
}
