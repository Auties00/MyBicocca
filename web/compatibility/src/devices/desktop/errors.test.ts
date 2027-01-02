import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { errorWords } from '../driverErrors.ts';
import { CdpError } from './cdp.ts';
import { closedItself, isDead, isUnloaded, isUnsupported, WORDS } from './errors.ts';

const named = (name: string, message: string) => Object.assign(Error(message), { name });

// Every wording of the table, one a line: a row lost makes a dead browser a failed check, and a call that could be asked
// again an error. DevTools', ws's and the W3C's words as those say them; for the others no run was written down, and they
// are held as the table has them.
const SAID: Record<keyof typeof WORDS, (string | Error)[]> = {
	dead: [
		'invalid session id: session deleted as the browser has closed the connection',
		'session timed out',
		'session is not active',
		'chrome not reachable',
		'disconnected: not connected to DevTools',
		'no such window: target window already closed',
		'unknown error: web view not found',
		'Browsing context has been discarded',
		'Failed to decode response from marionette',
		'Tried to run command without establishing a connection',
		'WebDriverError: Failed to write request to stream when running "execute/sync"',
		'A session id is required for this command',
		'WebSocket is not open: readyState 3 (CLOSED)',
		'socket disconnected',
		'the session was closed',
		named('session ended', 'WebDriver Bidi command "script.getRealms" with id 22 got no result: the browser or the driver closed the connection (code 1006)'),
		'unknown error: page crash',
		'tab crashed',
		'CDP connection closed: the tab or its browser is gone',
		// The core every platform shares (driverErrors.ts).
		'fetch failed',
		'connect ECONNREFUSED 127.0.0.1:4444'
	],
	unloaded: [
		'JavascriptError: Cannot find context with specified id',
		'javascript error: Execution context was destroyed.',
		'Inspected target navigated or closed',
		'no such frame',
		'unknown error: aborted by navigation',
		'Error: Document was unloaded',
		'navigation canceled by concurrent navigation',
		'navigation was committed',
		'Node with given id does not belong to the document',
		'Promise was collected',
		'Could not find object with given id',
		'Realm was destroyed'
	],
	unsupported: [
		'unknown command: emulation.setTimezoneOverride',
		'unsupported operation',
		'unknown method',
		'UnsupportedOperationError: not implemented',
		"'Emulation.setEmulatedOSTextScale' wasn't found",
		'Method not found',
		'This command is not supported by the driver'
	]
};
const errorOf = (said: string | Error) => (said instanceof Error ? said : Error(said));

describe('driver errors', () => {
	it('tells a dead browser, a document that went away and a command that is not there apart, in every wording', () => {
		for (const [condition, all] of Object.entries(SAID))
			for (const said of all)
				assert.deepEqual(
					[isDead, isUnloaded, isUnsupported].map((is) => is(errorOf(said))),
					[condition === 'dead', condition === 'unloaded', condition === 'unsupported'],
					String(said)
				);
		for (const other of ['javascript error: x is not defined', 'element click intercepted'])
			assert.deepEqual([isDead, isUnloaded, isUnsupported].map((is) => is(Error(other))), [false, false, false], other);
		assert.ok(!isUnloaded(Error('invalid session id')), 'a dead browser is not an unload');
	});

	it('has a line above for each row, which no other row knows', () => {
		for (const condition of ['dead', 'unloaded', 'unsupported'] as const) {
			const known = SAID[condition].map((said) => WORDS[condition].filter(([, pattern]) => pattern.test(errorWords(errorOf(said)))));
			for (const row of WORDS[condition]) assert.ok(known.some(([only, more]) => only === row && !more), `${condition}: ${String(row[1])}`);
		}
	});

	it('knows a command DevTools lacks by its number, however it is worded', () => {
		assert.ok(isUnsupported(new CdpError('Emulation.setSomething: words of a release to come', -32601)));
		// A server error, as any other.
		assert.ok(!isUnsupported(new CdpError('Emulation.setSomething: Internal error', -32000)));
	});
});

describe('a tab that closed itself', () => {
	const gone = Error('CDP connection closed: no tab T1 at localhost:9222');
	const discarded = Error('Browsing context has been discarded when running "execute/sync" with method "POST"');
	it('is a tab DevTools lists no more, its browser still answering', async () => {
		assert.ok(await closedItself(gone, 'T1', async () => [{ id: 'T0' }]));
		const pending = Error('CDP connection closed: the tab or its browser is gone');
		assert.ok(await closedItself(pending, 'T1', async () => []));
		assert.ok(await closedItself(discarded, 'T1', async () => [{ id: 'T0' }]), 'Firefox 115');
	});
	it('is no browser that died, nor a tab still listed, nor another dead browser’s words', async () => {
		assert.equal(await closedItself(gone, 'T1', () => Promise.reject(Error('fetch failed'))), false, 'no list: the browser went');
		assert.equal(await closedItself(gone, 'T1', async () => [{ id: 'T0' }, { id: 'T1' }]), false, 'listed: the tab died');
		assert.equal(await closedItself(Error('chrome not reachable'), 'T1', async () => []), false);
		assert.equal(await closedItself(discarded, 'T1', () => Promise.reject(Error('Failed to decode response from marionette'))), false, 'Firefox gone');
		assert.equal(await closedItself(discarded, 'T1', async () => [{ id: 'T1' }]), false, 'Firefox still lists it: the tab died');
	});
	it('reads as a window that closed, not as a dead browser', () => {
		const said = Error(`The tab's window closed: DevTools lists it no more, its browser still answering`, { cause: gone });
		assert.equal(isDead(said), false);
	});
});
