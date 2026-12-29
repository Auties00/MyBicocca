import type { Plugin } from 'vite';

/**
 * Stops a build whose styles still hold a layer line without rules (`@layer a, b;`). Chrome and Edge
 * 99 to 104 loop for ever as they copy one, which they do with a style sheet they still have in
 * memory: a reload is enough, and the tab is dead. The minifier leaves such a line for each layer
 * that is named but never filled.
 */
export function bareLayers(): Plugin {
	return {
		name: 'mybicocca-bare-layers',
		enforce: 'post',
		generateBundle(_, bundle) {
			for (const file of Object.values(bundle)) {
				if (file.type !== 'asset' || !file.fileName.endsWith('.css')) continue;
				const [line] = /@layer\b[^{};]*(?=[;}]|$)/.exec(String(file.source)) ?? [];
				if (line !== undefined)
					this.error(
						`${file.fileName} holds "${line}", which hangs Chrome 99 to 104: ` +
							'take each layer without rules out of the line that names it, or give it rules.'
					);
			}
		}
	};
}
