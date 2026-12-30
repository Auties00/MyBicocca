/**
 * Which screens a change can alter: those whose page, or a layout around it, imports a changed file,
 * directly or through others. Read from the imports themselves, so a folder that is moved, or a
 * part that a second page starts to use, needs no list kept here.
 *
 * Needs nothing installed: the workflows ask before anything else.
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { posix, relative, resolve } from 'node:path';
import { CATALOGUE, type Catalogue, type Shot } from './catalogue.ts';

export const REPO = resolve(import.meta.dirname, '../../../../..');
const APP = 'web/apps/consumer';
const ROUTES = `${APP}/src/routes`;
const PACKAGES = 'web/packages';
const LOCK = 'web/package-lock.json';

/** What every page is built from without importing it: a change here can alter any screen. */
const EVERY_SCREEN = [
	`${APP}/src/app.html`,
	`${APP}/src/hooks.client.ts`,
	`${APP}/vite.config.ts`,
	`${APP}/browser-support.json`,
	`${APP}/scripts/`,
	`${APP}/project.inlang/`,
	`${APP}/static/`,
	`${APP}/tools/screenshots/capture-screenshots.ts`,
	`${PACKAGES}/styles/src/`
];

/**
 * What the layouts import but show only once it is asked for, so that no picture has it. Followed
 * from the layouts, the Profile's pane or the search would put every page's parts on every screen.
 * A picture that does show one names it in screenshots.json (`opens`).
 */
export const LAYOUT_ON_DEMAND = [
	`${APP}/src/lib/features/auth/components/ReauthBar.svelte`,
	`${APP}/src/lib/features/auth/components/ReauthPrompt.svelte`,
	`${APP}/src/lib/features/course/components/viewer/PdfSheet.svelte`,
	`${APP}/src/lib/features/profile/components/ProfilePane.svelte`,
	`${APP}/src/lib/features/search/index.svelte.ts`,
	`${APP}/src/lib/features/settings/components/security/AppLockGate.svelte`,
	`${APP}/src/lib/shell/AccountMenu.svelte`,
	`${APP}/src/lib/shell/CommandPalette.svelte`,
	`${APP}/src/lib/ui/SaveSheetHost.svelte`
];

/** The map's tiles, style and letters are Android's own files; the build copies them (vite.config.ts). */
const MAP_FILES = 'android/feature/map/src/main/assets/map/';
const MAP_IMPORT = 'virtual:map-assets';

/** Dependencies of the app that draw nothing: tools for its checks, and what publishes it. */
const DRAWS_NOTHING =
	/^(?:@types\/.*|linkedom|puppeteer-core|svelte-check|typescript|vitest|wrangler)$/;

const TEST = /\.test\.ts$/;
const CODE = /\.(?:svelte|ts|js|css)$/;
const COMMENT = /\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g;
const SPECIFIERS = [
	/\b(?:import|export)\s+(?!type\b)[\w$*{}\s,]*?\bfrom\s*['"]([^'"]+)['"]/g,
	/\bimport\s*\(?\s*['"]([^'"]+)['"]/g,
	/\bnew URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url/g,
	/\burl\(\s*['"]?(\.[^'")]+)/g
];
const MESSAGE = /\bm\.([A-Za-z_]\w*)/g;

interface Source {
	imports: string[];
	messages: Set<string>;
}

const read = (path: string) => readFileSync(resolve(REPO, path), 'utf8');
const isFile = (path: string) =>
	statSync(resolve(REPO, path), { throwIfNoEntry: false })?.isFile() === true;

/** The file `@mybicocca/<package>/<entry>` stands for, as the package's `exports` give it. */
function packageFile(specifier: string): string | undefined {
	const [, name, ...rest] = specifier.split('/');
	const manifest = `${PACKAGES}/${name}/package.json`;
	if (!isFile(manifest)) return undefined;
	const { exports = {} } = JSON.parse(read(manifest)) as {
		exports?: Record<string, string | { default: string }>;
	};
	const entry = ['.', ...rest].join('/');
	for (const [key, value] of Object.entries(exports)) {
		const target = typeof value === 'string' ? value : value.default;
		if (key === entry) return posix.join(PACKAGES, name, target);
		const [before, after] = key.split('*');
		if (after !== undefined && entry.startsWith(before) && entry.endsWith(after)) {
			const middle = entry.slice(before.length, entry.length - after.length);
			return posix.join(PACKAGES, name, target.replace('*', middle));
		}
	}
	return undefined;
}

/** The file of this repository an import names, if it names one. */
function resolveImport(from: string, specifier: string): string | undefined {
	const path = specifier.replace(/\?.*$/, '');
	if (path === MAP_IMPORT) return MAP_IMPORT;
	if (path.startsWith('#lib/')) return posix.join(APP, 'src/lib', path.slice('#lib/'.length));
	if (path.startsWith('.')) return posix.join(posix.dirname(from), path);
	if (path.startsWith('@mybicocca/')) return packageFile(path);
	return undefined;
}

const sources = new Map<string, Source>();

function sourceOf(path: string): Source {
	const known = sources.get(path);
	if (known) return known;
	const source: Source = { imports: [], messages: new Set() };
	sources.set(path, source);
	if (!CODE.test(path) || !isFile(path)) return source;
	const text = read(path).replace(COMMENT, '');
	for (const pattern of SPECIFIERS) {
		for (const [, specifier] of text.matchAll(pattern)) {
			const target = resolveImport(path, specifier);
			if (target !== undefined) source.imports.push(target);
		}
	}
	for (const [, key] of text.matchAll(MESSAGE)) source.messages.add(key);
	return source;
}

/** Every file these reach, themselves included; `past` are not followed. */
function reach(starts: string[], past: string[] = []): Set<string> {
	const seen = new Set(starts);
	for (const path of seen) {
		for (const next of sourceOf(path).imports) if (!past.includes(next)) seen.add(next);
	}
	return seen;
}

/** The folders of the routes that serve this address, from the root's down to its page's. */
export function routeFolders(address: string): string[] | undefined {
	const found: string[][] = [];
	const walk = (above: string[], folder: string, rest: string[]): void => {
		const here = [...above, folder];
		for (const entry of readdirSync(resolve(REPO, folder), { withFileTypes: true })) {
			const { name } = entry;
			const into = (taken: number) => walk(here, `${folder}/${name}`, rest.slice(taken));
			if (name === '+page.svelte' && rest.length === 0) found.push(here);
			if (!entry.isDirectory()) continue;
			if (name.startsWith('(')) into(0);
			else if (name.startsWith('[...')) into(rest.length);
			else if (rest.length > 0 && (name === rest[0] || name.startsWith('['))) into(1);
		}
	};
	walk([], ROUTES, address.split('?')[0].split('/').filter(Boolean));
	/* `exams/book` is both `exams/[id]` and its own page: the one that names more of it, as SvelteKit does. */
	const parameters = (folders: string[]) => (folders.at(-1) ?? '').split('[').length;
	return found.sort((one, other) => parameters(one) - parameters(other))[0];
}

/** The folder of every page the app has. */
export function pages(): string[] {
	return readdirSync(resolve(REPO, ROUTES), { recursive: true, encoding: 'utf8' })
		.map((file) => `${ROUTES}/${file.replaceAll('\\', '/')}`)
		.filter((file) => file.endsWith('/+page.svelte'))
		.map((file) => posix.dirname(file));
}

/** What a screen is made of: the files its page and the layouts around it reach. */
export function filesOf(shot: Shot): Set<string> {
	const folders = routeFolders(shot.route);
	if (!folders) throw new Error(`${shot.name}: no page serves ${shot.route}`);
	const files = (kind: string, of: string[]) =>
		of.flatMap((folder) => [`${folder}/${kind}.svelte`, `${folder}/${kind}.ts`]).filter(isFile);
	const page = [...files('+page', folders.slice(-1)), ...(shot.opens ?? [])];
	return new Set([...reach(files('+layout', folders), LAYOUT_ON_DEMAND), ...reach(page)]);
}

function git(...args: string[]): string {
	const { status, stdout, stderr } = spawnSync('git', args, {
		cwd: REPO,
		encoding: 'utf8',
		maxBuffer: 2 ** 28
	});
	if (status !== 0) throw new Error(`git ${args.join(' ')}: ${stderr}`);
	return stdout;
}

/** A JSON file as it was, or undefined when it wasn't there. */
function jsonAt(commit: string, path: string): unknown {
	const there = git('ls-tree', '--name-only', '--full-tree', commit, '--', path) !== '';
	return there ? JSON.parse(git('show', `${commit}:${path}`)) : undefined;
}

/** The messages of this file whose text changed, came or went. */
function changedMessages(commit: string, path: string): string[] {
	const before = (jsonAt(commit, path) ?? {}) as Record<string, unknown>;
	const now = (isFile(path) ? JSON.parse(read(path)) : {}) as Record<string, unknown>;
	return Object.keys({ ...before, ...now }).filter(
		(key) => JSON.stringify(before[key]) !== JSON.stringify(now[key])
	);
}

/** Whether a package that the app draws with is another version now. */
function drawnPackagesChanged(commit: string): boolean {
	const { dependencies, devDependencies } = JSON.parse(read(`${APP}/package.json`)) as Record<
		'dependencies' | 'devDependencies',
		Record<string, string>
	>;
	const names = Object.keys({ ...dependencies, ...devDependencies }).filter(
		(name) => !DRAWS_NOTHING.test(name)
	);
	type Lock = { packages: Record<string, { version?: string }> };
	const versions = (lock: Lock | undefined) =>
		names.map(
			(name) =>
				lock?.packages[`apps/consumer/node_modules/${name}`]?.version ??
				lock?.packages[`node_modules/${name}`]?.version
		);
	const before = versions(jsonAt(commit, LOCK) as Lock | undefined);
	const now = versions(JSON.parse(read(LOCK)) as Lock);
	return before.some((version, index) => version !== now[index]);
}

/**
 * The screens that a change since `base` can alter, or that screenshots.json takes differently now.
 * Throws when it can't tell, as when `base` isn't there.
 */
export function alteredSince(base: string, shots: Shot[]): Shot[] {
	const from = git('merge-base', base, 'HEAD').trim();
	const paths = git('diff', '--name-only', '--no-renames', from, 'HEAD')
		.split('\n')
		.filter(Boolean);
	const changed = paths.filter((path) => !TEST.test(path));
	if (changed.some((path) => EVERY_SCREEN.some((start) => path.startsWith(start)))) return shots;
	if (changed.includes(LOCK) && drawnPackagesChanged(from)) return shots;

	const catalogue = relative(REPO, CATALOGUE).replaceAll('\\', '/');
	const before = new Set(
		((jsonAt(from, catalogue) as Catalogue | undefined)?.shots ?? []).map((shot) =>
			JSON.stringify(shot)
		)
	);
	const files = new Set(changed.map((path) => (path.startsWith(MAP_FILES) ? MAP_IMPORT : path)));
	const messages = new Set(
		changed
			.filter((path) => path.startsWith(`${APP}/messages/`))
			.flatMap((path) => changedMessages(from, path))
	);
	/* A page or layout that is gone is imported by nothing: the screens under its folder. */
	const gone = changed
		.filter((path) => path.startsWith(`${ROUTES}/`) && !isFile(path))
		.map((path) => posix.dirname(path));
	return shots.filter((shot) => {
		if (!before.has(JSON.stringify(shot))) return true;
		if (routeFolders(shot.route)?.some((folder) => gone.includes(folder))) return true;
		const made = [...filesOf(shot)];
		return (
			made.some((path) => files.has(path)) ||
			(messages.size > 0 &&
				made.some((path) => [...sourceOf(path).messages].some((key) => messages.has(key))))
		);
	});
}
