import { PNG } from 'pngjs';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { check, inspectPage } from './checks.js';

// A web screenshot cannot see the URL bar. Locate the control on the native screen,
// including its top and bottom edges, without assuming a toolbar height or pixel ratio.
export function locate(png) {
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
		if (n < 4)
			throw Error(
				'Target marker missing on device. Check keyboard, system bars and browser controls.'
			);
		points.push({ x: sx / n, y: sy / n, n });
	}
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
	const options = { maxBuffer: 32 * 1024 * 1024 };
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

export async function markTarget(session, selector, capture) {
	const state = check(await session.execute(inspectPage, selector));
	console.log(state);
	// Paint inside the actual control so clipping and the dialog top layer still apply.
	await session.execute((s) => {
		const target = document.querySelector(s);
		target.dataset.originalStyle = target.style.cssText;
		if (getComputedStyle(target).position === 'static') target.style.position = 'relative';
		for (const [top, color] of [
			['4px', '#ff00a5'],
			['50%', '#00ff6d'],
			['calc(100% - 4px)', '#4600ff']
		]) {
			const dot = document.createElement('span');
			dot.dataset.probe = 'true';
			dot.style.cssText =
				'display:block;position:absolute;z-index:2147483647;pointer-events:none;left:50%;transform:translate(-50%,-50%);width:10px;height:6px;top:' +
				top +
				';background:' +
				color;
			target.appendChild(dot);
		}
	}, selector);
	// Allow the compositor to present the frame before taking a native screenshot.
	await session.execute(
		() =>
			new Promise((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
			)
	);
	await delay(250);
	const image = await capture();
	await session.execute((s) => {
		const target = document.querySelector(s);
		target.querySelectorAll('[data-probe]').forEach((n) => n.remove());
		target.style.cssText = target.dataset.originalStyle;
		delete target.dataset.originalStyle;
	}, selector);
	const p = locate(image);
	const after = check(await session.execute(inspectPage, selector));
	if (Math.abs(after.y - state.y) > 1 || Math.abs(after.x - state.x) > 1)
		throw Error('Target moved before tap');
	return p;
}

export async function nativeTap(session, ios, selector, label) {
	writeFileSync('results/' + label + '.png', screen(ios));
	const p = await markTarget(session, selector, () => {
		const image = screen(ios);
		writeFileSync('results/' + label + '-target.png', image);
		return image;
	});
	if (!ios) {
		execFileSync('adb', [
			'shell',
			'input',
			'tap',
			String(Math.round(p.x)),
			String(Math.round(p.y))
		]);
		return;
	}
	const web = await session.getContext();
	await session.switchContext('NATIVE_APP');
	try {
		const { width, height } = await session.getWindowRect();
		await session.execute('mobile: tap', {
			x: Math.round((p.x * width) / p.width),
			y: Math.round((p.y * height) / p.height)
		});
	} finally {
		await session.switchContext(web);
	}
}

export async function swipe(session, ios, direction) {
	if (ios) {
		const web = await session.getContext();
		await session.switchContext('NATIVE_APP');
		try {
			await session.execute('mobile: swipe', { direction });
		} finally {
			await session.switchContext(web);
		}
	} else {
		const { width, height } = PNG.sync.read(screen(false));
		const x = Math.round(width / 2),
			top = Math.round(height * 0.3),
			bottom = Math.round(height * 0.68);
		const [start, end] = direction === 'up' ? [bottom, top] : [top, bottom];
		execFileSync('adb', [
			'shell',
			'input',
			'swipe',
			String(x),
			String(start),
			String(x),
			String(end),
			'380'
		]);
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
