/**
 * Writes `src/lib/features/settings/legal/licences.json`: the open-source packages whose code ships
 * in the web app, with their licence texts, for Settings › Licences. Run after changing
 * dependencies: `npm run licences`.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BUNDLED, shippedPackages } from './shipped.ts';

interface Licence {
	name: string;
	version: string;
	licence: string;
	url?: string;
	text?: string;
}

const root = path.resolve(import.meta.dirname, '..');
const workspaceRoot = path.resolve(root, '../..');

/** Where `name` is installed for a package in `from`: nested first, then hoisted to the root. */
function packageDir(name: string, from: string): string {
	for (let dir = from; ; dir = path.dirname(dir)) {
		const candidate = path.join(dir, 'node_modules', name);
		if (existsSync(path.join(candidate, 'package.json'))) return candidate;
		if (dir === workspaceRoot || path.dirname(dir) === dir)
			throw new Error(`${name} is not installed`);
	}
}

function repositoryUrl(manifest: Record<string, unknown>): string | undefined {
	const repository = manifest.repository;
	const raw =
		typeof repository === 'string'
			? repository
			: typeof repository === 'object' && repository !== null && 'url' in repository
				? String(repository.url)
				: typeof manifest.homepage === 'string'
					? manifest.homepage
					: undefined;
	if (raw === undefined) return undefined;
	const github = /^(?:github:)?([\w.-]+\/[\w.-]+)$/.exec(raw);
	if (github) return `https://github.com/${github[1]}`;
	return raw
		.replace(/^git\+/, '')
		.replace(/^git:\/\//, 'https://')
		.replace(/^ssh:\/\/git@/, 'https://')
		.replace(/^git@([\w.-]+):/, 'https://$1/')
		.replace(/\.git$/, '');
}

function licenceText(dir: string): string | undefined {
	const file = readdirSync(dir).find((entry) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(entry));
	return file === undefined ? undefined : readFileSync(path.join(dir, file), 'utf8').trim();
}

/**
 * The texts of packages that bring no licence file: where each comes from, and for which version it was
 * looked up. Another version stops the script, for the text to be looked at again.
 */
const LOOKED_UP: Record<string, { version: string; text: (dir: string) => string | undefined }> = {
	// The end of its own readme.
	'murmurhash-js': {
		version: '1.0.0',
		text: (dir) =>
			/^## License \(MIT\)\n+(Copyright [^]+)$/m
				.exec(readFileSync(path.join(dir, 'README.md'), 'utf8').replaceAll('\r', ''))?.[1]
				.trim()
	},
	// https://github.com/phosphor-icons/core/blob/main/LICENSE, the same as in @phosphor-icons/core 2.1.1 on
	// npm. The version is Phosphor's, not that of Iconify's package.
	'@iconify-json/ph': {
		version: '2.1.1',
		text: () => readFileSync(path.join(import.meta.dirname, 'phosphor-licence.txt'), 'utf8').trim()
	}
};

function lookedUp(name: string, version: string, dir: string): string | undefined {
	const known = LOOKED_UP[name];
	if (!known) return undefined;
	if (known.version !== version)
		throw new Error(`${name} is now ${version}: look its licence up again (LOOKED_UP)`);
	return known.text(dir);
}

const found = new Map<string, Licence>();

function collect(name: string, deep: boolean, from = root): void {
	if (found.has(name) || name.startsWith('@types/')) return;
	const dir = packageDir(name, from);
	const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as Record<
		string,
		unknown
	>;
	// Iconify's icon sets describe the icons' own licence in info.json.
	const info = path.join(dir, 'info.json');
	const icons = existsSync(info)
		? (JSON.parse(readFileSync(info, 'utf8')) as {
				version?: string;
				license?: { spdx?: string; url?: string };
			})
		: undefined;
	found.set(name, {
		name,
		version: String(manifest.version),
		licence:
			icons?.license?.spdx ?? (typeof manifest.license === 'string' ? manifest.license : 'UNKNOWN'),
		url: icons?.license?.url ?? repositoryUrl(manifest),
		text: licenceText(dir) ?? lookedUp(name, icons?.version ?? String(manifest.version), dir)
	});
	if (!deep) return;
	const dependencies = manifest.dependencies as Record<string, string> | undefined;
	for (const dependency of Object.keys(dependencies ?? {})) collect(dependency, true, dir);
}

for (const name of shippedPackages()) collect(name, name === BUNDLED);

/* Apache's licence asks for a copy of itself, which some packages under it leave out. PDF.js brings it whole. */
const apache = found.get('pdfjs-dist')?.text;
for (const one of found.values()) if (one.licence === 'Apache-2.0') one.text ??= apache;

const own = path.resolve(root, '../../../LICENSE');
const app: Licence = {
	name: 'MyBicocca',
	version: String(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version),
	licence: 'AGPL-3.0',
	url: 'https://github.com/MyBicocca/MyBicocca',
	text: existsSync(own) ? readFileSync(own, 'utf8').trim() : undefined
};

const list = [...found.values()].sort((a, b) =>
	a.name.replace(/^@/, '').localeCompare(b.name.replace(/^@/, ''))
);
const output = path.join(root, 'src/lib/features/settings/legal/licences.json');
writeFileSync(output, `${JSON.stringify({ app, packages: list }, null, '\t')}\n`);
process.stdout.write(`${list.length} packages → ${path.relative(root, output)}
`);
