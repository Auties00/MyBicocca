import { expect, test } from 'vitest';
import { linkFrom } from './link.ts';

test('an address works as people type it', () => {
	expect(linkFrom(' example.org/a?b=1 ')).toBe('https://example.org/a?b=1');
	expect(linkFrom('http://example.org')).toBe('http://example.org/');
	expect(linkFrom('ada@example.org')).toBe('mailto:ada@example.org');
	expect(linkFrom('mailto:ada@example.org')).toBe('mailto:ada@example.org');
});

test('nothing else is one', () => {
	for (const typed of [
		'',
		'https://',
		'example',
		'two words',
		'javascript:alert(1)',
		'file:///a.b'
	])
		expect([typed, linkFrom(typed)]).toEqual([typed, null]);
});
