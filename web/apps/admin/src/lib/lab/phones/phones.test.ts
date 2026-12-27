import { expect, test } from 'vitest';
import { KNOWN_PICTURES, lookOf } from './phones.ts';

test('every known phone has its drawing', () => {
	expect(KNOWN_PICTURES.filter(([, picture]) => !picture)).toEqual([]);
});

test('codes become names, whatever the region, and the rest stay as they are', () => {
	expect(lookOf('SM-S928B')).toMatchObject({ name: 'Galaxy S24 Ultra' });
	expect(lookOf('sm-s928u1').picture).toContain('galaxy_s24_ultra');
	expect(lookOf('Pixel 9 Pro XL')).toMatchObject({ name: 'Pixel 9 Pro XL' });
	expect(lookOf('Pixel 9 Pro XL').picture).toContain('pixel_9_pro_xl');
	expect(lookOf('XYZ-1')).toEqual({ name: 'XYZ-1', picture: lookOf(null).picture });
	expect(lookOf(null).name).toBeNull();
	expect(lookOf('computer')).toEqual({ name: 'Computer', picture: null });
});
