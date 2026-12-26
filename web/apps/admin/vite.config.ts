import { fileURLToPath } from 'node:url';
import { labServer } from '@mybicocca/lab-server/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import Icons from 'unplugin-icons/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		labServer(fileURLToPath(new URL('./.wrangler/lab', import.meta.url))),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({
				pages: 'build',
				assets: 'build',
				fallback: 'index.html'
			})
		}),
		Icons({ compiler: 'svelte' })
	]
});
