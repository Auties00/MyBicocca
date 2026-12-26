// The workspace's packages, found by name where the workspace is not installed (workspace.ts): as the
// suite's CI checks run, before the web workspace's `npm ci`, and as the device jobs run, which never
// install it. A module outside any node_modules tree imports `@mybicocca/relay/protocol`: in a process
// of its own, it fails as Node fails, and loads once the resolution is registered.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { packageName, resolveInWorkspace, workspacePackages } from './workspace.ts';

const run = promisify(execFile);

describe('the workspace packages', () => {
	it('are found by their names in web/packages', () => {
		const packages = workspacePackages();
		for (const name of ['@mybicocca/relay', '@mybicocca/data-api'])
			assert.match(packages.get(name) ?? '', /\/packages\/[^/]+\/package\.json$/, name);
	});

	it('are named by a specifier, never by a path, a subpath import or a URL', () => {
		assert.equal(packageName('@mybicocca/relay/protocol'), '@mybicocca/relay');
		assert.equal(packageName('zod/v4'), 'zod');
		for (const other of ['./x.ts', '../x.ts', '/x.ts', '#lib/x.ts', 'node:fs', 'file:///x.ts']) assert.equal(packageName(other), undefined);
	});

	it('resolve as Node does, and only a workspace name Node cannot find from inside the package', () => {
		const packages = new Map([['@mybicocca/relay', 'file:///web/packages/relay/package.json']]);
		const context = { conditions: [], importAttributes: {}, parentURL: 'file:///web/apps/consumer/src/a.ts' };
		const asked: (string | undefined)[] = [];
		const missing = Object.assign(Error('Cannot find package'), { code: 'ERR_MODULE_NOT_FOUND' });
		const next = (specifier: string, c?: { parentURL?: string }) => {
			asked.push(c?.parentURL);
			if (c?.parentURL?.includes('/apps/')) throw missing;
			return { url: `file:///web/packages/relay/src/${specifier.split('/').pop()}.ts` };
		};
		assert.equal(resolveInWorkspace(packages, '@mybicocca/relay/protocol', context, next).url, 'file:///web/packages/relay/src/protocol.ts');
		assert.deepEqual(asked, [context.parentURL, 'file:///web/packages/relay/package.json']);
		assert.throws(() => resolveInWorkspace(packages, 'left-pad', context, next), /Cannot find package/, 'another package fails as it did');
		const broken = () => {
			throw Object.assign(Error('Syntax'), { code: 'ERR_INVALID_PACKAGE_CONFIG' });
		};
		assert.throws(() => resolveInWorkspace(packages, '@mybicocca/relay/protocol', context, broken), /Syntax/, 'any other error stands');
	});

	it('load from a module no node_modules folder serves, once registered', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'workspace-'));
		const module = join(folder, 'imports.mjs');
		writeFileSync(module, "export { RelayHeader } from '@mybicocca/relay/protocol';\n");
		const workspace = pathToFileURL(join(import.meta.dirname, 'workspace.ts')).href;
		const script = (register: boolean) =>
			(register ? `(await import(${JSON.stringify(workspace)})).resolveWorkspacePackages();` : '') +
			`const m = await import(${JSON.stringify(pathToFileURL(module).href)}); console.log(typeof m.RelayHeader);`;
		const node = (register: boolean) => run(process.execPath, ['--input-type=module', '-e', script(register)], { cwd: folder });
		await assert.rejects(node(false), /ERR_MODULE_NOT_FOUND[\s\S]*@mybicocca\/relay/);
		assert.equal((await node(true)).stdout.trim(), 'object');
	});
});
