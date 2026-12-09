import { describe, expect, it } from 'vitest';
import { lessonPool, type Swatch } from '#lib/features/calendar/palette.ts';
import { fixtureJson } from '#lib/testing/fixtures.ts';
import {
	colorKeyCss,
	colorKeyFromName,
	colorKeyHex,
	colorKeyIndex,
	colorKeys,
	colorKeySwatch,
	nextFreeColorKey,
	snapToColorKey
} from './colors.ts';

interface Colors {
	pool: {
		key: string;
		index: number;
		cssName: string;
		android: { light: { accent: string } };
		web: Swatch;
	}[];
	snap: { hex: string; key: string | null }[];
	colorNames: { value: string; key: string | null }[];
}

const colors = fixtureJson<Colors>('calendar/colors.json');

describe('colour keys', () => {
	it('follow the shared pool: order, CSS names, accents and swatches', () => {
		expect([...colorKeys]).toEqual(colors.pool.map(({ key }) => key));
		for (const entry of colors.pool) {
			const key = colorKeys[entry.index];
			expect(colorKeyIndex(key)).toBe(entry.index);
			expect(colorKeyCss(key)).toBe(entry.cssName);
			expect(colorKeyHex(key)).toBe(`#${entry.android.light.accent.slice(3)}`);
			expect(colorKeySwatch(key)).toEqual(entry.web);
			expect(colorKeySwatch(key)).toBe(lessonPool[entry.index]);
		}
	});

	it('snap file colours to the nearest key', () => {
		for (const { hex, key } of colors.snap) expect(snapToColorKey(hex), hex).toBe(key);
		expect(snapToColorKey('rosso')).toBeNull();
	});

	it('read COLOR names', () => {
		for (const { value, key } of colors.colorNames)
			expect(colorKeyFromName(value), value).toBe(key);
	});

	it('hand out the colours nobody uses first', () => {
		expect(nextFreeColorKey([])).toBe('orange');
		expect(nextFreeColorKey(['orange', null, 'yellow'])).toBe('amber');
		expect(nextFreeColorKey([...colorKeys, 'orange'])).toBe('amber');
	});
});
