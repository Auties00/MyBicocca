import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { closedItself, isDead, isUnloaded, isUnsupported } from './errors.ts';

describe('driver errors', () => {
	it('knows a dead browser in every driver’s words', () => {
		for (const message of [
			'invalid session id: session deleted as the browser has closed the connection',
			'chrome not reachable',
			'disconnected: not connected to DevTools',
			'no such window: target window already closed',
			'Failed to decode response from marionette',
			'Tried to run command without establishing a connection',
			'WebDriverError: Failed to write request to stream when running "execute/sync"',
			'fetch failed',
			'connect ECONNREFUSED 127.0.0.1:4444',
			'Browsing context has been discarded'
		])
			assert.ok(isDead(Error(message)), message);
		const bidi = Error('WebDriver Bidi command "script.getRealms" with id 22 got no result: the browser or the driver closed the connection (code 1006)');
		bidi.name = 'session ended';
		assert.ok(isDead(bidi), bidi.message);
		assert.ok(!isDead(Error('javascript error: x is not defined')));
	});

	// Every other wording of the tables, one a line, each matched by its own row alone: a row lost makes a dead
	// browser a failed check, and a call that could be asked again an error. DevTools', ws's and the W3C's words
	// as those say them; for the others no run was written down, and they are held as the tables have them.
	it('keeps every wording it has learned, each told apart from the others', () => {
		const dead = [
			'session timed out',
			'session is not active',
			'unknown error: web view not found',
			'A session id is required for this command',
			'WebSocket is not open: readyState 3 (CLOSED)',
			'socket disconnected',
			'the session was closed',
			'unknown error: page crash',
			'tab crashed',
			'CDP connection closed: the tab or its browser is gone'
		];
		const unloaded = [
			'unknown error: aborted by navigation',
			'navigation canceled by concurrent navigation',
			'navigation was committed',
			'Node with given id does not belong to the document',
			'Promise was collected',
			'Could not find object with given id',
			'Realm was destroyed'
		];
		const unsupported = ['unsupported operation', 'unknown method', "'Emulation.setEmulatedOSTextScale' wasn't found", 'Method not found', 'This command is not supported by the driver'];
		const told = (message: string) => [isDead, isUnloaded, isUnsupported].map((is) => is(Error(message)));
		for (const message of dead) assert.deepEqual(told(message), [true, false, false], message);
		for (const message of unloaded) assert.deepEqual(told(message), [false, true, false], message);
		for (const message of unsupported) assert.deepEqual(told(message), [false, false, true], message);
	});

	it('knows a document that went away during a script', () => {
		for (const message of [
			'javascript error: Execution context was destroyed.',
			'JavascriptError: Cannot find context with specified id',
			'Error: Document was unloaded',
			'no such frame',
			'Inspected target navigated or closed'
		])
			assert.ok(isUnloaded(Error(message)), message);
		assert.ok(!isUnloaded(Error('invalid session id')), 'a dead browser is not an unload');
	});

	it('knows a command the driver lacks', () => {
		assert.ok(isUnsupported(Error('unknown command: emulation.setTimezoneOverride')));
		assert.ok(isUnsupported(Error('UnsupportedOperationError: not implemented')));
		assert.ok(!isUnsupported(Error('element click intercepted')));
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
