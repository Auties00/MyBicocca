import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { linuxPackages } from './provision.ts';

/** What is installed before the libraries the pinned browsers link to, which come last. */
const others = (installed: string[]) => installed.slice(0, installed.findIndex((name) => /libasound2/.test(name)));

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
		assert.deepEqual(others(installed), ['xvfb', 'libdbus-glib-1-2', 'libavcodec60']);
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
		assert.deepEqual(others(installed), ['xvfb', 'libdbus-glib-1-2']);
		assert.equal(warn.mock.callCount(), 1);
		assert.match(String(warn.mock.calls[0]!.arguments[0]), /^No FFmpeg package \(libavcodec.*: widths-firefox goes on without it, for it plays no lesson$/);
	});

	it('asks for the libraries the pinned browsers link to, by their names in every Ubuntu', () => {
		const { installed, run } = runner('libavcodec60 - FFmpeg\n');
		linuxPackages({ id: 'chrome-109', kind: 'old' }, run);
		// apt takes a name as a pattern when it has one of these characters (a dot alone does not make one).
		const patterns = installed.filter((name) => /[$^(]/.test(name)).map((name) => new RegExp(name));
		for (const before of ['libasound2', 'libatk1.0-0', 'libatk-bridge2.0-0', 'libatspi2.0-0', 'libcups2', 'libgtk-3-0'])
			for (const name of [before, `${before}t64`]) assert.equal(patterns.filter((p) => p.test(name)).length, 1, name);
		assert.ok(patterns.every((p) => !p.test('libasound2-data') && !p.test('libgtk-3-0-dbgsym')));
		for (const name of ['libnspr4', 'libnss3', 'libxcomposite1', 'libxcursor1', 'libxdamage1', 'libxi6', 'libxkbcommon0', 'libxtst6']) assert.ok(installed.includes(name), name);
		assert.ok(!installed.some((name) => /pulse/.test(name)), 'PulseAudio would change what the other browsers play through');
	});
});
