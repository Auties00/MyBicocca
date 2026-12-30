import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { describe, test } from 'node:test';

const COMMAND = new URL('./command.ts', import.meta.url).href;

/**
 * A command in a process of its own; it is sent the stop message when it says `ready`, or these signals, each once the
 * one before was heard: of two sent at once Linux may deliver the second first.
 */
async function ends(work: string, options = '{}', stops: ('SIGINT' | 'SIGTERM')[] = []) {
	const script = `import { command } from ${JSON.stringify(COMMAND)};
		const say = (text) => console.log(text), hang = () => new Promise((r) => setTimeout(r, 60_000));
		await command(async ({ signal, closing }) => { ${work} }, ${options});`;
	const child = spawn(process.execPath, ['--input-type=module', '-e', script], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
	let out = '';
	let err = '';
	const [first, ...later] = stops;
	child.stderr!.on('data', (chunk) => {
		err += chunk;
		if (String(chunk).includes('Stopping on')) for (const signal of later.splice(0)) child.kill(signal);
	});
	child.stdout!.on('data', (chunk) => {
		out += chunk;
		if (!String(chunk).includes('ready')) return;
		if (first) child.kill(first);
		else child.send({ stop: 'SIGTERM' });
	});
	const code = await new Promise((done) => child.on('close', done));
	return { code, out: out.trim().split(/\r?\n/), err };
}

describe('a command', () => {
	test('ends with what its work gives, once what it opened is closed, the last first', async () => {
		const { code, out } = await ends(`closing('a', () => say('a')); closing('b', () => say('b')); say('work'); return 3;`);
		assert.deepEqual({ code, out }, { code: 3, out: ['work', 'b', 'a'] });
	});
	test('closes after an error too, and one that fails or hangs keeps none of the others', async () => {
		const { code, out, err } = await ends(`closing('a', () => say('a')); closing('b', hang, 200); closing('c', () => { throw Error('no') }); throw Error('the fault');`);
		assert.deepEqual({ code, out }, { code: 1, out: ['a'] });
		assert.match(err, /the fault[^]*c: no[^]*b: b took longer/);
	});
	test('asked to stop, ends its work, closes, and says so by its code whatever the work gave', async () => {
		const { code, out } = await ends(`closing('a', () => say('closed')); say('ready'); await new Promise((r) => signal.addEventListener('abort', r)); say('report'); return 0;`);
		assert.deepEqual({ code, out }, { code: 143, out: ['ready', 'report', 'closed'] });
	});
	// Windows ends a signalled process at once: there GitHub's Ctrl+C and Ctrl+Break cannot be sent from a test.
	test('the second signal GitHub sends does not cut its end short', { skip: process.platform === 'win32' }, async () => {
		const { code, out } = await ends(`closing('a', async () => { await new Promise((r) => setTimeout(r, 500)); say('closed'); }); say('ready'); await new Promise((r) => signal.addEventListener('abort', r));`, '{}', ['SIGINT', 'SIGTERM']);
		assert.deepEqual({ code, out }, { code: 130, out: ['ready', 'closed'] });
	});
	test('a second Ctrl+C ends it at once, and only a second one', { skip: process.platform === 'win32' }, async () => {
		const slowly = `closing('a', async () => { await new Promise((r) => setTimeout(r, 500)); say('closed'); }); say('ready'); await new Promise((r) => signal.addEventListener('abort', r));`;
		const twice = await ends(slowly, '{}', ['SIGINT', 'SIGINT']);
		assert.deepEqual([twice.code, twice.out], [130, ['ready']]);
		const after = await ends(slowly, '{}', ['SIGTERM', 'SIGINT']);
		assert.deepEqual([after.code, after.out], [143, ['ready', 'closed']]);
	});
	test('work that does not hear is closed under after its grace', async () => {
		const { code, out } = await ends(`closing('a', () => say('closed')); say('ready'); await hang();`, '{ grace: 300, linger: 300 }');
		assert.deepEqual({ code, out }, { code: 143, out: ['ready', 'closed'] });
	});
	test('what holds the process at the end is said, and does not keep it', async () => {
		const { code, err } = await ends(`setInterval(() => {}, 1000);`, '{ linger: 300 }');
		assert.equal(code, 0);
		assert.match(err, /Still open at the end: .*Timeout/);
	});
	test('nothing said is lost', async () => {
		const { out } = await ends(`for (let i = 0; i < 20_000; i++) say('line ' + i);`);
		assert.equal(out.length, 20_000);
	});
});
