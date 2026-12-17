import { PNG } from 'pngjs';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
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
	return ios
		? execFileSync(
				'xcrun',
				['simctl', 'io', process.env.UDID, 'screenshot', '--type=png', '-'],
				options
			)
		: execFileSync('adb', ['exec-out', 'screencap', '-p'], options);
}

export async function nativeTap(session, ios, selector, label) {
	const state = check(await session.execute(inspectPage, selector));
	console.log(label, state);
	writeFileSync('results/' + label + '.png', screen(ios));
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
	await delay(250);
	const image = screen(ios);
	writeFileSync('results/' + label + '-target.png', image);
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
