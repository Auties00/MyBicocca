import { afterEach, expect, it, vi } from 'vitest';
import { forgetLocalTraces } from '#lib/data/localTraces.ts';
import { lastPlace, rememberPlace } from './lastPlace.ts';
import { MENSA_PLACES } from './model.ts';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', {
	getItem: (key: string) => kept.get(key) ?? null,
	setItem: (key: string, value: string) => void kept.set(key, value),
	removeItem: (key: string) => void kept.delete(key)
});
afterEach(() => kept.clear());

const place = MENSA_PLACES[MENSA_PLACES.length - 1];

it('the page opens with the place and the menu chosen last, until the account signs out', () => {
	expect(lastPlace('a')).toBeUndefined();
	rememberPlace('a', { place: place.id, menu: place.menuIds[0] });
	expect(lastPlace('a')).toEqual({ place: place.id, menu: place.menuIds[0] });
	expect(lastPlace('b')).toBeUndefined();
	forgetLocalTraces('a');
	expect(lastPlace('a')).toBeUndefined();
});

it('a menu the place no longer has is forgotten', () => {
	rememberPlace('a', { place: place.id, menu: -1 });
	expect(lastPlace('a')).toBeUndefined();
});
