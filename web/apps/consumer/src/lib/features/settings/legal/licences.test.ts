import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { BUNDLED, shippedPackages } from '../../../../../scripts/shipped.ts';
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

/** `name` and all it depends on. */
function tree(name: string, found = new Set<string>()): Set<string> {
	if (found.has(name) || name.startsWith('@types/')) return found;
	found.add(name);
	for (const dependency of Object.keys(locked(name)?.dependencies ?? {})) tree(dependency, found);
	return found;
}

// Red after a change of what the app imports or of the lock file: `npm run licences` writes the list again.
it('lists the packages that reach the browser, as the lock file has them', () => {
	const names = [...new Set([...shippedPackages(), ...tree(BUNDLED)])].sort();
	const inLock = names.map((name) => [name, locked(name)?.version, locked(name)?.license]);
	const listed = list.packages.map(({ name, version, licence }) => [name, version, licence]);
	expect(listed.sort(([a], [b]) => (a < b ? -1 : 1))).toEqual(inLock);
});

// The script leaves the text out where it finds no LICENSE.
it("has the app's own licence in full", () => {
	expect(list.app.text).toMatch(
		/^GNU AFFERO GENERAL PUBLIC LICENSE\s[^]*END OF TERMS AND CONDITIONS/
	);
});

it("has the text of Apache's licence with each package under it", () => {
	const apache = list.packages.filter(({ licence }) => licence === 'Apache-2.0');
	expect(apache.filter(({ text }) => !text)).toEqual([]);
});
