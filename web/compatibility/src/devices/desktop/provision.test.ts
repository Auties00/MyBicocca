import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linuxPackages } from './provision.ts';

/** A runner whose apt finds `found`: the packages installed on it. */
function runner(found: string) {
	const installed: string[] = [];
	const run = (command: string, args: string[]) => {
		if (command === 'apt-get') installed.push(...args.slice(args.indexOf('-qq') + 1));
		return command === 'apt-cache' ? found : '';
	};
	return { installed, run };
}

describe('the packages of a Linux runner', () => {
	it('installs the FFmpeg package apt finds, with the others', () => {
		const { installed, run } = runner('libavcodec60 - FFmpeg library with de/encoders for audio/video codecs - runtime files\n');
		linuxPackages({ id: 'ubuntu-24.04-firefox', kind: 'desktop' }, run);
		assert.deepEqual(installed, ['xvfb', 'libdbus-glib-1-2', 'libavcodec60']);
	});

	it('stops where apt finds none, and names it: the lessons would be skipped in a green job', () => {
		for (const kind of ['desktop', 'old', 'other'] as const) {
			const { installed, run } = runner('');
			assert.throws(() => linuxPackages({ id: 'ubuntu-24.04-firefox', kind }, run), /^Error: No FFmpeg package \(libavcodec/);
			assert.deepEqual(installed, []);
		}
	});

	it('goes on without it for a width sweep, which plays no lesson, and says so', (t) => {
		const warn = t.mock.method(console, 'warn', () => {});
		const { installed, run } = runner('');
		linuxPackages({ id: 'widths-firefox', kind: 'sweep' }, run);
		assert.deepEqual(installed, ['xvfb', 'libdbus-glib-1-2']);
		assert.equal(warn.mock.callCount(), 1);
		assert.match(String(warn.mock.calls[0]!.arguments[0]), /^No FFmpeg package \(libavcodec.*: widths-firefox goes on without it, for it plays no lesson$/);
	});
});
