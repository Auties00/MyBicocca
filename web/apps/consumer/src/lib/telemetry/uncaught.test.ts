import { describe, expect, it } from 'vitest';
import catalog from '../../../../../../common/telemetry/catalog.json';
import { recordingTelemetry } from './testing.ts';
import { MAX_STACK_CHARS, cleanStack, errorName, reportUncaught } from './uncaught.ts';

const CHROME = `TypeError: Cannot read properties of undefined (reading 'id') for student 123456
    at load (https://app.example/_app/immutable/nodes/4.Bx1.js?v=2:12:345)
    at async https://app.example/_app/immutable/entry/app.Cq.js#frag:3:21
    at <anonymous>
    at eval (eval at run (https://app.example/_app/immutable/chunks/a.js:1:2), <anonymous>:1:1)
    at https://app.example/elearning/4242/forum:5:10`;

const FIREFOX = `load@https://app.example/_app/immutable/nodes/4.Bx1.js:12:345
@https://app.example/node_modules/@scope/pkg/index.js:7:8
blob:https://app.example/8c1e:1:1`;

describe('errorName', () => {
	it('names an error by its class, never its message', () => {
		class DataFailure extends Error {}
		expect(errorName(new TypeError('secret'))).toBe('TypeError');
		expect(errorName(new DataFailure('secret'))).toBe('DataFailure');
	});

	it('falls back to Error for anything else', () => {
		expect(errorName('a string')).toBe('Error');
		expect(errorName(undefined)).toBe('Error');
		const odd = new Error('x');
		Object.defineProperty(odd, 'constructor', { value: { name: 'not a name!' } });
		expect(errorName(odd)).toBe('Error');
	});
});

describe('cleanStack', () => {
	it("keeps Chrome's script frames as path, line and column, and skips eval's", () => {
		expect(cleanStack(CHROME)).toBe(
			['/_app/immutable/nodes/4.Bx1.js:12:345', '/_app/immutable/entry/app.Cq.js:3:21'].join('\n')
		);
	});

	it("keeps Firefox's script frames, and skips blobs", () => {
		expect(cleanStack(FIREFOX)).toBe(
			['/_app/immutable/nodes/4.Bx1.js:12:345', '/node_modules/@scope/pkg/index.js:7:8'].join('\n')
		);
	});

	it('drops the page address an inline script runs at, which may hold ids', () => {
		expect(cleanStack(CHROME)).not.toContain('4242');
	});

	it('cuts the message out before reading frames', () => {
		const message = 'failed at https://app.example/secret/42.js:1:1';
		expect(cleanStack(`Error: ${message}\n    at f (https://app.example/a.js:2:3)`, message)).toBe(
			'/a.js:2:3'
		);
	});

	it('keeps at most eight frames and the catalog length', () => {
		const frame = (i: number) => `    at f (https://app.example/_app/immutable/chunks/${i}.js:1:1)`;
		const many = Array.from({ length: 20 }, (_, i) => frame(i)).join('\n');
		expect(cleanStack(many)?.split('\n')).toHaveLength(8);
		const long = Array.from({ length: 8 }, (_, i) => frame(i).replace('chunks', 'c'.repeat(100)));
		const cleaned = cleanStack(long.join('\n')) ?? '';
		expect(cleaned.length).toBeLessThanOrEqual(MAX_STACK_CHARS);
		expect(cleaned.split('\n').length).toBeGreaterThan(1);
	});

	it('gives nothing for a stack with no frame of ours', () => {
		expect(cleanStack('Error: x\n    at <anonymous>')).toBeUndefined();
		expect(cleanStack(undefined)).toBeUndefined();
	});
});

describe('reportUncaught', () => {
	it('reports the class, the screen and the cleaned stack, once per error', () => {
		const { telemetry, entries } = recordingTelemetry({ screen: 'calendar' });
		const error = new TypeError('message with 123456');
		error.stack = CHROME;
		reportUncaught(telemetry, error);
		reportUncaught(telemetry, error);
		const sent = entries();
		expect(sent).toEqual([
			{
				type: 'event',
				name: 'uncaught_error',
				attributes: { error_name: 'TypeError', screen: 'calendar' },
				stack: cleanStack(CHROME)
			}
		]);
		expect(JSON.stringify(sent)).not.toContain('123456');
	});

	it('stops at the stack length the catalog allows', () => {
		expect(MAX_STACK_CHARS).toBe(catalog.limits.maxStackChars);
	});

	it('never throws, even for an error whose stack throws', () => {
		const { telemetry, entries } = recordingTelemetry();
		const error = new Error('x');
		Object.defineProperty(error, 'stack', {
			get() {
				throw new Error('no stack');
			}
		});
		expect(() => reportUncaught(telemetry, error)).not.toThrow();
		expect(entries()).toEqual([]);
	});

	it('reports a rejection that is no error by name alone', () => {
		const { telemetry, entries } = recordingTelemetry();
		reportUncaught(telemetry, 'just a string');
		expect(entries()).toEqual([
			{ type: 'event', name: 'uncaught_error', attributes: { error_name: 'Error' } }
		]);
	});
});
