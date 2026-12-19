import { paint, erase } from './markers.ts';
import { PNG } from 'pngjs';
import { execFile, type ExecFileOptions } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { check, inspectPage } from './checks.ts';
import { RESULTS } from './report.ts';

/**
 * Runs a self-contained function inside the page with one argument and answers what it returned: a
 * WebDriver script on a desktop, the probe's socket on a device.
 */
export type Execute = <T, A>(fn: (arg: A) => T, arg?: A) => Promise<Awaited<T>>;

/** Pixels as PNG reads them: four bytes, RGBA, per pixel, row after row. */
interface Picture {
	width: number;
	height: number;
	data: Buffer;
}

/** What `inspectPage` says of a control: its middle, and what keeps a finger from it. */
interface Control {
	x: number;
	y: number;
	violation?: string;
}

/** The middle of the target's marks on the native screen, and that screen's size in pixels. */
export interface Spot {
	x: number;
	y: number;
	n: number;
	width: number;
	height: number;
}

// This process also serves the page, on Android through adb reverse. A synchronous command would
// stop it from reading that tunnel, and adb, which shares one connection for both, could then
// never answer the command. So no device command may block the event loop.
export const run = promisify(execFile);
export async function adb(...args: string[]): Promise<string> {
	const { stdout } = await run('adb', args, {
		encoding: 'utf8',
		timeout: 45000,
		killSignal: 'SIGKILL',
		maxBuffer: 8 * 1024 * 1024
	});
	return stdout.trim();
}
const input = (...args: string[]) => adb('shell', 'input', ...args);

// A web screenshot cannot see the URL bar. Locate the control on the native screen,
// including its top and bottom edges, without assuming a toolbar height or pixel ratio.
export function locate(png: Buffer, waitForPaint = false): Spot | null {
	const { data, width, height } = PNG.sync.read(png);
	const points = [];
	for (const [red, green, blue] of [
		[255, 0, 165],
		[0, 255, 109],
		[70, 0, 255]
	]) {
		let sx = 0,
			sy = 0,
			n = 0;
		for (let i = 0; i < data.length; i += 4) {
			if (
				Math.abs(data[i] - red) < 18 &&
				Math.abs(data[i + 1] - green) < 18 &&
				Math.abs(data[i + 2] - blue) < 18
			) {
				sx += (i / 4) % width;
				sy += Math.floor(i / 4 / width);
				n++;
			}
		}

		points.push({ x: sx / n, y: sy / n, n });
	}
	if (waitForPaint && points.every((point) => point.n === 0)) return null;
	if (points.some((point) => point.n < 4))
		throw Error(
			'Target marker missing on device. Check keyboard, system bars and browser controls.'
		);
	const [a, b, c] = points;
	if (
		Math.abs(a.x - b.x) > 3 ||
		Math.abs(c.x - b.x) > 3 ||
		a.y >= b.y ||
		b.y >= c.y ||
		Math.abs((a.y + c.y) / 2 - b.y) > 3 ||
		Math.min(a.n, c.n) < 0.7 * b.n
	)
		throw Error('Partially covered or ambiguous target: ' + JSON.stringify(points));
	return { ...b, width, height };
}

export async function screen(ios: boolean): Promise<Buffer> {
	const options: ExecFileOptions = {
		timeout: 60000,
		killSignal: 'SIGKILL',
		maxBuffer: 32 * 1024 * 1024
	};
	if (!ios) {
		const file = '/data/local/tmp/mybicocca.png';
		await run('adb', ['shell', 'screencap', '-p', file], options);
		const { stdout } = await run('adb', ['exec-out', 'cat', file], {
			...options,
			encoding: 'buffer'
		});
		return stdout;
	}
	// Some versions of simctl leave stdout empty when passed "-" as the filename.
	const file = RESULTS + '/simulator.png';
	// A busy simulator refuses a picture now and then: ask again before giving up.
	for (let turn = 1; ; turn++) {
		try {
			await run(
				'xcrun',
				['simctl', 'io', process.env.UDID!, 'screenshot', '--type=png', file],
				options
			);
			return readFileSync(file);
		} catch (error) {
			if (turn === 3) throw error;
			await new Promise((done) => setTimeout(done, 1500));
		}
	}
}

export async function markTarget(
	execute: Execute,
	selector: string,
	capture: () => Promise<Buffer>
): Promise<Spot> {
	const state = check((await execute(inspectPage, selector)) as Control);
	console.log(state);
	// Paint inside the actual control so clipping and the dialog top layer still apply.
	await execute(paint, selector);
	let p: Spot | null | undefined;
	console.log('Waiting for painted target', selector);
	try {
		// AVD screenshots can lag the renderer by several frames after a rotation.
		// Wait for paint only. Partial occlusion and ambiguous targets still fail.
		for (let attempt = 0; attempt < 5; attempt++) {
			await delay(300);
			p = locate(await capture(), attempt < 4);
			if (p) break;
		}
	} finally {
		await execute(erase, selector);
	}
	const after = check((await execute(inspectPage, selector)) as Control);
	if (Math.abs(after.y - state.y) > 1 || Math.abs(after.x - state.x) > 1)
		throw Error('Target moved before tap');
	// The last attempt either throws or finds the target.
	return p!;
}

// simctl preserves the portrait sensor coordinates for Landscape Left.
export function orient(image: Buffer, landscape: boolean): Buffer {
	if (!landscape || image.readUInt32BE(16) > image.readUInt32BE(20)) return image;
	const { data, width, height } = PNG.sync.read(image);
	const out = new PNG({ width: height, height: width });
	const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
	const result = new Uint32Array(out.data.buffer, out.data.byteOffset, width * height);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) result[(width - 1 - x) * height + y] = pixels[y * width + x];
	return PNG.sync.write(out);
}

/** `session` is the Appium session, which only an iPhone or iPad needs: Android taps through adb. */
export async function nativeTap(
	session: WebdriverIO.Browser | undefined,
	ios: boolean,
	execute: Execute,
	selector: string,
	label: string
) {
	const rect = ios ? await session!.getWindowRect() : null;
	const capture = async () =>
		ios ? orient(await screen(true), rect!.width > rect!.height) : screen(false);
	writeFileSync(RESULTS + '/' + label + '.png', await capture());
	const p = await markTarget(execute, selector, async () => {
		const image = await capture();
		writeFileSync(RESULTS + '/' + label + '-target.png', image);
		return image;
	});
	if (!ios) {
		console.log('Tapping', label, p.x, p.y);
		await input('tap', String(Math.round(p.x)), String(Math.round(p.y)));
		console.log('Tapped', label);
		return;
	}
	const { width, height } = rect!;
	await session!.execute('mobile: tap', {
		x: Math.round((p.x * width) / p.width),
		y: Math.round((p.y * height) / p.height)
	});
}

export async function swipe(
	session: WebdriverIO.Browser | undefined,
	ios: boolean,
	direction: 'up' | 'down'
) {
	if (ios) {
		const { width, height } = await session!.getWindowRect();
		const top = height * 0.32,
			bottom = height * 0.67;
		await session!.execute('mobile: dragFromToForDuration', {
			duration: 0.2,
			fromX: width / 2,
			toX: width / 2,
			fromY: direction === 'up' ? bottom : top,
			toY: direction === 'up' ? top : bottom
		});
	} else {
		const { width, height } = PNG.sync.read(await screen(false));
		const x = Math.round(width / 2),
			top = Math.round(height * 0.3),
			bottom = Math.round(height * 0.68);
		const [start, end] = direction === 'up' ? [bottom, top] : [top, bottom];
		await input('swipe', String(x), String(start), String(x), String(end), '380');
	}
	await delay(1100);
}

/**
 * The picture in squares of `block` pixels, each the mean of its own. Text on half a pixel is drawn
 * a little differently each time; averaged, only what really changed still shows.
 */
function average(image: Picture, block: number): Picture {
	if (block === 1) return image;
	const width = Math.floor(image.width / block),
		height = Math.floor(image.height / block);
	const out = { width, height, data: Buffer.alloc(width * height * 4) };
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++)
			for (let c = 0; c < 4; c++) {
				let sum = 0;
				for (let dy = 0; dy < block; dy++)
					for (let dx = 0; dx < block; dx++)
						sum += image.data[4 * ((y * block + dy) * image.width + x * block + dx) + c];
				out.data[4 * (y * width + x) + c] = Math.round(sum / block / block);
			}
	return out;
}

// Allow a one-pixel rounding difference after rotation. Require matching
// colours in both directions so an entirely missing label cannot pass.
export function restored(before: Buffer, after: Buffer, block = 1) {
	const a = average(PNG.sync.read(before), block),
		b = average(PNG.sync.read(after), block);
	if (a.width !== b.width || a.height !== b.height) return false;
	function differs(source: Picture, target: Picture) {
		const { width, height } = source;
		let changed = 0;
		// Margins in the averaged picture's own units.
		const edge = Math.max(1, Math.ceil(2 / block)),
			corner = Math.ceil(32 / block);
		for (let y = edge; y < height - edge; y++) {
			pixel: for (let x = edge; x < width - edge; x++) {
				// The rounded corners expose the underlying animated page.
				if ((x < corner || x >= width - corner) && (y < corner || y >= height - corner)) continue;
				const i = 4 * (width * y + x);
				for (let row = y - 1; row <= y + 1; row++)
					for (let col = x - 1; col <= x + 1; col++) {
						const j = 4 * (width * row + col);
						if (
							Math.abs(source.data[i] - target.data[j]) < 24 &&
							Math.abs(source.data[i + 1] - target.data[j + 1]) < 24 &&
							Math.abs(source.data[i + 2] - target.data[j + 2]) < 24
						)
							continue pixel;
					}
				if (++changed > width * height * 0.001) return true;
			}
		}
		return false;
	}
	return !differs(a, b) && !differs(b, a);
}
