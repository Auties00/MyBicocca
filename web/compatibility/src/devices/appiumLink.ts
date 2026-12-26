// The link from each Appium driver to Appium itself, made anew: `appium driver install` puts it in the
// driver's own node_modules (Appium 4's cli/extension-command.js, injectAppiumSymlink), pointing at the
// absolute path of the Appium that installed it, and only when it installs. CI keeps ~/.appium in a
// cache, the drivers and their links with it, but not what the links point to: the global Appium
// lives under setup-node's tool cache, whose path holds Node's exact version, and under the image's
// own layout. The probe of CI run 51843814050 restored the cache on another Ubuntu image and Appium
// could not load its driver ("Cannot find package 'appium' imported from ~/.appium/node_modules/…").
// So the links are made again after every restore, to the Appium of this machine:
//   node src/devices/appiumLink.ts [appium home] [appium package root]
// (defaults: APPIUM_HOME or ~/.appium, and the global Appium under `npm root -g`).
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The packages directly in `modules`, scoped ones (`@scope/name`) too. */
function packages(modules: string): string[] {
	if (!existsSync(modules)) return [];
	return readdirSync(modules, { withFileTypes: true }).flatMap((entry) => {
		if (!entry.isDirectory() || entry.name.startsWith('.')) return [];
		if (!entry.name.startsWith('@')) return [entry.name];
		return readdirSync(join(modules, entry.name), { withFileTypes: true })
			.filter((inner) => inner.isDirectory())
			.map((inner) => `${entry.name}/${inner.name}`);
	});
}

/** The real path of `path`, or nothing where it leads nowhere. */
const real = (path: string) => {
	try {
		return realpathSync(path);
	} catch {
		return undefined;
	}
};

/**
 * Links `node_modules/appium` of each extension in `home` that has Appium as a peer (the drivers and
 * plugins) to `appiumRoot`, replacing a link there, broken or leading elsewhere; one that already
 * leads to it is left alone, so that two runs sharing a home never find it missing. Returns the links
 * made. Throws, before touching any, when `appiumRoot` holds no Appium: a good link is never replaced
 * by one that leads nowhere (an `appium` on PATH that isn't the one under `npm root -g`).
 */
export function linkAppium(home: string, appiumRoot: string): string[] {
	const modules = join(home, 'node_modules');
	const made: string[] = [];
	const extensions = packages(modules).filter((name) => {
		const manifest = join(modules, name, 'package.json');
		if (!existsSync(manifest)) return false;
		const peers = (JSON.parse(readFileSync(manifest, 'utf8')) as { peerDependencies?: Record<string, string> }).peerDependencies;
		return !!peers?.appium;
	});
	if (!extensions.length) return made;
	if (!existsSync(join(appiumRoot, 'package.json'))) throw Error(`No Appium at ${appiumRoot} to link the drivers to`);
	const root = real(appiumRoot);
	for (const name of extensions) {
		const own = join(modules, name, 'node_modules');
		const link = join(own, 'appium');
		if (root && real(link) === root) continue;
		mkdirSync(own, { recursive: true });
		// lstat, not exists: a broken link exists but leads nowhere.
		let there;
		try {
			there = lstatSync(link);
		} catch {
			// Nothing there yet.
		}
		// A link (a junction on Windows) is removed as itself, never what it leads to.
		if (there?.isSymbolicLink()) unlinkSync(link);
		else if (there?.isDirectory()) {
			try {
				rmdirSync(link);
			} catch {
				rmSync(link, { recursive: true, force: true });
			}
		} else if (there) unlinkSync(link);
		symlinkSync(appiumRoot, link, process.platform === 'win32' ? 'junction' : 'dir');
		made.push(link);
	}
	return made;
}

if (import.meta.main) {
	const home = process.argv[2] ?? process.env.APPIUM_HOME ?? join(homedir(), '.appium');
	const root = process.argv[3] ?? join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8', shell: process.platform === 'win32' }).trim(), 'appium');
	const made = linkAppium(home, root);
	console.log(made.length ? `Appium (${root}) linked into ${made.join(', ')}` : `Appium (${root}): every extension in ${home} already leads to it, or there is none`);
}
