import { expect, it } from 'vitest';
import { COFFEECAPP_PARTS, coffeecAppHref, coffeecAppPart } from './links.ts';

it('each part has an address of its own, and any other names none', () => {
	for (const part of COFFEECAPP_PARTS) {
		const { searchParams } = new URL(coffeecAppHref(part), 'https://app.test');
		expect(coffeecAppPart(searchParams.get('view'))).toBe(part);
	}
	expect(coffeecAppHref()).toMatch(/\/services\/coffeecapp$/);
	expect(coffeecAppPart('top-up')).toBeUndefined();
	expect(coffeecAppPart(null)).toBeUndefined();
});
