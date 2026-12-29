import { describe, expect, it } from 'vitest';
import { roomAlong } from './fadeOverflow.ts';

describe('roomAlong', () => {
	it('has none when the line fits, a pixel of rounding among it', () => {
		expect(roomAlong(0, 0)).toEqual({ start: false, end: false });
		expect(roomAlong(0, 1)).toEqual({ start: false, end: false });
	});

	it('has it on the side where more stands', () => {
		expect(roomAlong(0, 200)).toEqual({ start: false, end: true });
		expect(roomAlong(90, 200)).toEqual({ start: true, end: true });
		expect(roomAlong(199, 200)).toEqual({ start: true, end: false });
	});
});
