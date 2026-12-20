import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { keyCode } from './scripts.ts';

describe('scripts', () => {
	it('names keys as WebDriver codes', () => {
		assert.equal(keyCode('Enter'), '\uE007');
		assert.equal(keyCode('a'), 'a');
		assert.throws(() => keyCode('Hyper'), /No such key/);
	});
});
