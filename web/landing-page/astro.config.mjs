import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

export default defineConfig({
	site: 'https://mybicocca.it',
	// Astro 7 strips the spaces between inline elements by default ('jsx'); the texts are written for HTML's.
	compressHTML: true,
	build: {
		inlineStylesheets: 'auto'
	},
	vite: {
		build: {
			// The oldest browsers with the colours and media ranges the styles use: for these, -webkit- lines are
			// added where one still needs them. Written by hand after the plain line of backdrop-filter, such a
			// line makes Vite 8's minifier drop the plain one, and the bars lose their blur in Chrome.
			cssTarget: ['chrome111', 'edge111', 'firefox115', 'safari16.4']
		}
	},
	integrations: [sitemap()]
});
