import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isDead, isUnloaded, isUnsupported } from './errors.ts';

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
