import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { run } from './process.ts';

const LOG = new URL('./log.ts', import.meta.url).href;
/** What a process of its own prints, on GitHub or not. */
const said = async (script: string, github: boolean) => {
	const code = `import { log } from ${JSON.stringify(LOG)}; ${script}`;
	const env = { GITHUB_ACTIONS: String(github) };
	const { stdout, stderr } = await run(process.execPath, ['--input-type=module', '-e', code], { limit: 30_000, env, cwd: fileURLToPath(new URL('.', import.meta.url)) });
	return { stdout, stderr };
};

test("on GitHub a warning is one of its own, whatever its words and its title hold", async () => {
	const { stdout } = await said(`log.warning('50% done\\nand: more', { title: 'a, b: c' })`, true);
	assert.equal(stdout, '::warning title=a%2C b%3A c::50%25 done%0Aand: more');
});
test('elsewhere it is a line to read', async () => {
	const { stdout, stderr } = await said(`log.warning('slow', { title: 'phone' }); log.info('fine'); log.debug('unseen')`, false);
	assert.deepEqual({ stdout, stderr }, { stdout: 'fine', stderr: 'phone: slow' });
});
test('a group ends when its work fails', async () => {
	const { stdout } = await said(`await log.group('g', async () => { throw Error('x') }).catch(() => log.info('after'))`, true);
	assert.deepEqual(stdout.split(/\r?\n/), ['::group::g', '::endgroup::', 'after']);
});
