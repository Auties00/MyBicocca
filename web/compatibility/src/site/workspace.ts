// The web app's demo modules, loaded by the university stand-in (university.ts), import the
// workspace's own packages by name (`@mybicocca/relay/protocol`, `@mybicocca/data-api/esse3`). Node
// finds those in `web/node_modules`, which only the web workspace's `npm ci` makes: the suite installs
// its own folder alone (CI checks it before the workspace is installed, and the device jobs never
// install it). So a name of the workspace that Node cannot find from the app is resolved as the
// package resolves its own name: from inside `web/packages/<name>`, by its `exports`. Nothing else
// changes: every other import resolves as Node resolves it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { registerHooks, type ResolveHookContext, type ResolveFnOutput } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The web workspace's packages folder. */
export const PACKAGES = fileURLToPath(new URL('../../../packages/', import.meta.url));

/** Each workspace package's name, with a file URL inside it (its package.json). */
export function workspacePackages(folder = PACKAGES): Map<string, string> {
	const found = new Map<string, string>();
	if (!existsSync(folder)) return found;
	for (const entry of readdirSync(folder, { withFileTypes: true })) {
		const manifest = join(folder, entry.name, 'package.json');
		if (!entry.isDirectory() || !existsSync(manifest)) continue;
		const { name } = JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string };
		if (name) found.set(name, pathToFileURL(manifest).href);
	}
	return found;
}

/** The package a bare specifier names: `@scope/name` or `name`, without its subpath. */
export function packageName(specifier: string): string | undefined {
	if (/^[./#]|^[a-z]+:/i.test(specifier)) return undefined;
	const parts = specifier.split('/');
	return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

type Next = (specifier: string, context?: Partial<ResolveHookContext>) => ResolveFnOutput;

/**
 * Resolves `specifier` as Node does, and, where Node finds no such package and it is one of the
 * workspace's, as that package resolves its own name (a self-reference, by its `exports`).
 */
export function resolveInWorkspace(
	packages: Map<string, string>,
	specifier: string,
	context: ResolveHookContext,
	next: Next
): ResolveFnOutput {
	try {
		return next(specifier, context);
	} catch (error) {
		const inside = packages.get(packageName(specifier) ?? '');
		if (!inside || (error as { code?: string }).code !== 'ERR_MODULE_NOT_FOUND') throw error;
		return next(specifier, { ...context, parentURL: inside });
	}
}

let registered = false;

/** Registers the resolution above for this process, once. */
export function resolveWorkspacePackages(): void {
	if (registered) return;
	registered = true;
	const packages = workspacePackages();
	if (!packages.size) return;
	registerHooks({ resolve: (specifier, context, next) => resolveInWorkspace(packages, specifier, context, next) });
}
