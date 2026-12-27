import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { focusKey, keyCode } from './scripts.ts';

describe('scripts', () => {
	it('names keys as WebDriver codes', () => {
		assert.equal(keyCode('Enter'), '\uE007');
		assert.equal(keyCode('a'), 'a');
		assert.throws(() => keyCode('Hyper'), /No such key/);
		assert.equal(keyCode('Alt'), '\uE00A');
	});

	// Safari's plain Tab leaves out the links and buttons by default ("Press Tab to highlight each item" is
	// off): its users reach them with Option+Tab, so the checks press what a Safari user must press.
	it('moves the focus in Safari with Option+Tab, as its users must, and elsewhere with Tab', () => {
		assert.equal(focusKey('safari', 'Tab'), 'Alt+Tab');
		assert.equal(focusKey('safari', 'Shift+Tab'), 'Shift+Alt+Tab');
		assert.equal(focusKey('safari', 'Escape'), 'Escape');
		assert.equal(focusKey('safari', 'Plain Tab'), 'Tab');
		assert.equal(focusKey('chromium', 'Tab'), 'Tab');
		assert.equal(focusKey('firefox', 'Shift+Tab'), 'Shift+Tab');
	});
});
