import { describe, expect, it } from 'vitest';
import { codeFiles, contentType, namedStatics } from './plan.ts';

const node = (n: number) => `.svelte-kit/generated/build/client-optimized/nodes/${n}.js`;
const MANIFEST = {
	'kit/entry.js': { file: 'start.js', isEntry: true, imports: ['_boot.js'] },
	[node(0)]: { file: '0.js', isEntry: true, imports: ['_ui.js'], css: ['0.css'] },
	[node(1)]: { file: '1.js', isEntry: true, imports: ['_boot.js'] },
	[node(10)]: {
		file: '10.js',
		isEntry: true,
		imports: ['_boot.js', '_ui.js', '_shared.js'],
		assets: ['art.webp'],
		dynamicImports: ['node_modules/maplibre-gl/index.js', 'src/lib/features/map/demoMap.ts']
	},
	'_boot.js': { file: 'boot.js', imports: ['_ui.js'] },
	'_ui.js': { file: 'ui.js', css: ['ui.css'], imports: ['_boot.js'] },
	'_shared.js': { file: 'shared.js', css: ['shared.css'] },
	'node_modules/maplibre-gl/index.js': { file: 'maplibre.js', isDynamicEntry: true },
	'src/lib/features/map/demoMap.ts': { file: 'demo.js', isDynamicEntry: true }
};

describe('codeFiles', () => {
	it('starts from the entries, the root layout and the error page, with all they import', () => {
		expect(codeFiles(MANIFEST, false).start).toEqual(
			['0.css', '0.js', '1.js', 'boot.js', 'start.js', 'ui.css', 'ui.js'].sort()
		);
	});

	it('gives the pages what they add, not what they import on demand', () => {
		expect(codeFiles(MANIFEST, false).pages).toEqual([
			'10.js',
			'art.webp',
			'shared.css',
			'shared.js'
		]);
	});

	it('counts the demo’s own modules in the demo build', () => {
		const { start, pages } = codeFiles(MANIFEST, true);
		expect(pages).toContain('demo.js');
		expect(pages).not.toContain('maplibre.js');
		expect(start).not.toContain('demo.js');
	});
});

it('finds the static files the page and the start name', () => {
	const statics = ['favicon.svg', 'fonts/a.woff2', 'fonts/b.woff2'];
	const sources = ['<link href="/favicon.svg">', "@font-face{src:url('/fonts/a.woff2')}"];
	expect(namedStatics(statics, sources)).toEqual(['favicon.svg', 'fonts/a.woff2']);
});

it('knows the type of what it bundles, and stops at what it does not', () => {
	expect(contentType('_app/immutable/nodes/1.x.js')).toBe('text/javascript');
	expect(() => contentType('clip.mp4')).toThrow('clip.mp4');
});
