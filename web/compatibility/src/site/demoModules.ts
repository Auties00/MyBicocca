// The web app's demo modules, for the university stand-in (university.ts): bundled with esbuild and
// loaded from the one file it makes. Node cannot load them as they are: it only strips types, and the
// app's code and the data API's use TypeScript that must be compiled (parameter properties) and import
// generated files under a name only a bundler finds (`client.js` for `client.ts`). A module that does not
// build or load stops the site's start by its name: left out, its endpoints would answer 404 as if the
// student had no data, and the scenarios would pass on empty pages (nine modules did, 29 of 115 routes).
//
// The suite installs its own folder alone (the device jobs never install the web workspace), so what
// only that install or the app's build makes is given here: the workspace's own packages by name, from
// `web/packages`, and the app's language, Italian as the university's data. Their dates are Rome's on any
// machine (romeDate.ts).
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, type BuildFailure, type Plugin } from 'esbuild';
import { appPath } from '../config/app.ts';
import { messageOf } from '../errors.ts';

/** The web app's demo. */
const DEMO = appPath('src/lib/demo');
/** The `Date` the bundle's modules get in place of the system's. */
const ROME = fileURLToPath(new URL('./romeDate.ts', import.meta.url));
/** The web workspace's packages. */
const PACKAGES = fileURLToPath(new URL('../../../packages/', import.meta.url));

const app: Plugin = {
	name: 'web-app',
	setup(context) {
		// From inside the package, which resolves its own name by its `exports`.
		context.onResolve({ filter: /^@mybicocca\// }, ({ path, kind, pluginData }) =>
			pluginData === 'inside' ? undefined : context.resolve(path, { kind, resolveDir: join(PACKAGES, path.split('/')[1]), pluginData: 'inside' })
		);
		context.onResolve({ filter: /^#lib\/paraglide\/runtime\.js$/ }, () => ({ path: 'language', namespace: 'web-app' }));
		context.onLoad({ filter: /^language$/, namespace: 'web-app' }, () => ({ contents: "export const getLocale = () => 'it';" }));
	}
};

/** The fixture modules of these services, by their path in the demo; the sign-in is the stand-in's own. */
export function fixtureModules(services: readonly string[], demo = DEMO): string[] {
	return services.flatMap((service) =>
		readdirSync(join(demo, 'fixtures', service))
			.sort()
			.filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && file !== 'auth.ts')
			.map((file) => `fixtures/${service}/${file}`)
	);
}

/** Loads modules of the demo, which share what they import (the demo's state), by their paths in it. */
export async function loadDemo(paths: readonly string[], demo = DEMO): Promise<Map<string, unknown>> {
	const imports = paths.map((path) => `[${JSON.stringify(path)}, () => import(${JSON.stringify('./' + path)})]`);
	const { outputFiles } = await build({
		stdin: { contents: `export default [${imports.join(', ')}];`, resolveDir: demo },
		bundle: true,
		format: 'esm',
		platform: 'node',
		write: false,
		charset: 'utf8',
		logLevel: 'silent',
		// The app's own extends a file its install makes.
		tsconfigRaw: {},
		inject: [ROME],
		plugins: [app]
	}).catch((error: BuildFailure) => {
		const why = error.errors?.map(({ text, location }) => (location ? `${location.file}:${location.line}: ` : '') + text);
		throw Error(`The demo's modules do not build: ${why?.join(' | ') || messageOf(error)}`);
	});
	const bundle = `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`;
	const { default: modules } = (await import(bundle)) as { default: [string, () => Promise<unknown>][] };
	const loaded = new Map<string, unknown>();
	const broken: string[] = [];
	for (const [path, load] of modules)
		try {
			loaded.set(path, await load());
		} catch (error) {
			broken.push(`${path}: ${messageOf(error)}`);
		}
	if (broken.length) throw Error(`The demo's modules do not load: ${broken.join(' | ')}`);
	return loaded;
}
