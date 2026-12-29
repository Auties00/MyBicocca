import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import list from './licences.json';

interface Locked {
	version: string;
	license?: string;
	dependencies?: Record<string, string>;
}

const lockFile = fileURLToPath(new URL('../../../../../../../package-lock.json', import.meta.url));
const { packages } = JSON.parse(readFileSync(lockFile, 'utf8')) as {
	packages: Record<string, Locked | undefined>;
};
const locked = (name: string) => packages[`node_modules/${name}`];

/** `name` and all it depends on: MapLibre ships as one bundle with its dependencies inside. */
function tree(name: string, found = new Set<string>()): Set<string> {
	if (found.has(name) || name.startsWith('@types/')) return found;
	found.add(name);
	for (const dependency of Object.keys(locked(name)?.dependencies ?? {})) tree(dependency, found);
	return found;
}

// Red after a change of dependencies: `npm run licences` writes the list again.
it('lists the packages as the lock file has them', () => {
	const names = new Set([...list.packages.map(({ name }) => name), ...tree('maplibre-gl')]);
	const inLock = [...names].map((name) => [name, locked(name)?.version, locked(name)?.license]);
	const listed = list.packages.map(({ name, version, licence }) => [name, version, licence]);
	expect(listed).toEqual(inLock);
});

// The script leaves the text out where it finds no LICENSE.
it("has the app's own licence in full", () => {
	expect(list.app.text).toMatch(
		/^GNU AFFERO GENERAL PUBLIC LICENSE\s[^]*END OF TERMS AND CONDITIONS/
	);
});
