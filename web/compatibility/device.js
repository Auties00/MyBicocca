import { paint, erase } from './markers.js';
import { PNG } from 'pngjs';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { check, inspectPage } from './checks.js';

// A native gesture can trigger requests to this same Node process over adb
// reverse. Keep the event loop free to serve them while Android handles input.
const run = promisify(execFile);
const input = (...args) =>
	run('adb', ['shell', 'input', ...args], { timeout: 30000, killSignal: 'SIGKILL' });

// A web screenshot cannot see the URL bar. Locate the control on the native screen,
// including its top and bottom edges, without assuming a toolbar height or pixel ratio.
export function locate(png, waitForPaint = false) {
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

export function screen(ios) {
	const options = { timeout: 45000, maxBuffer: 32 * 1024 * 1024 };
	if (!ios) return execFileSync('adb', ['exec-out', 'screencap', '-p'], options);
	// Some versions of simctl leave stdout empty when passed "-" as the filename.
	const file = 'results/simulator.png';
	execFileSync(
		'xcrun',
		['simctl', 'io', process.env.UDID, 'screenshot', '--type=png', file],
		options
	);
	return readFileSync(file);
}

export async function markTarget(execute, selector, capture) {
	const state = check(await execute(inspectPage, selector));
	console.log(state);
	// Paint inside the actual control so clipping and the dialog top layer still apply.
	await execute(paint, selector);
	let p;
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
	const after = check(await execute(inspectPage, selector));
	if (Math.abs(after.y - state.y) > 1 || Math.abs(after.x - state.x) > 1)
		throw Error('Target moved before tap');
	return p;
}

// simctl preserves the portrait sensor coordinates for Landscape Left.
export function orient(image, landscape) {
	if (!landscape || image.readUInt32BE(16) > image.readUInt32BE(20)) return image;
	const { data, width, height } = PNG.sync.read(image);
	const out = new PNG({ width: height, height: width });
	const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height);
	const result = new Uint32Array(out.data.buffer, out.data.byteOffset, width * height);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) result[(width - 1 - x) * height + y] = pixels[y * width + x];
	return PNG.sync.write(out);
}

export async function nativeTap(session, ios, execute, selector, label) {
	const rect = ios ? await session.getWindowRect() : null;
	const capture = () => (ios ? orient(screen(true), rect.width > rect.height) : screen(false));
	writeFileSync('results/' + label + '.png', capture());
	const p = await markTarget(execute, selector, () => {
		const image = capture();
		writeFileSync('results/' + label + '-target.png', image);
		return image;
	});
	if (!ios) {
		console.log('Tapping', label, p.x, p.y);
		await input('tap', String(Math.round(p.x)), String(Math.round(p.y)));
		console.log('Tapped', label);
		return;
	}
	const { width, height } = rect;
	await session.execute('mobile: tap', {
		x: Math.round((p.x * width) / p.width),
		y: Math.round((p.y * height) / p.height)
	});
}

export async function swipe(session, ios, direction) {
	if (ios) {
		const { width, height } = await session.getWindowRect();
		const top = height * 0.32,
			bottom = height * 0.67;
		await session.execute('mobile: dragFromToForDuration', {
			duration: 0.2,
			fromX: width / 2,
			toX: width / 2,
			fromY: direction === 'up' ? bottom : top,
			toY: direction === 'up' ? top : bottom
		});
	} else {
		const { width, height } = PNG.sync.read(screen(false));
		const x = Math.round(width / 2),
			top = Math.round(height * 0.3),
			bottom = Math.round(height * 0.68);
		const [start, end] = direction === 'up' ? [bottom, top] : [top, bottom];
		await input('swipe', String(x), String(start), String(x), String(end), '380');
	}
	await delay(1100);
}

// Allow a one-pixel rounding difference after rotation. Require matching
// colours in both directions so an entirely missing label cannot pass.
export function restored(before, after) {
	const a = PNG.sync.read(before),
		b = PNG.sync.read(after);
	if (a.width !== b.width || a.height !== b.height) return false;
	function differs(source, target) {
		const { width, height } = source;
		let changed = 0;
		for (let y = 2; y < height - 2; y++) {
			pixel: for (let x = 2; x < width - 2; x++) {
				// The rounded corners expose the underlying animated page.
				if ((x < 32 || x >= width - 32) && (y < 32 || y >= height - 32)) continue;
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
