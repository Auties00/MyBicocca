import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { legacyStyles, plainRanges } from './legacyStyles.ts';

/** One space between things: only the styles count here, not how they are laid out. */
const tidy = (css: string) =>
	css
		.replaceAll(/\s*([{};])\s*/g, ' $1 ')
		.replaceAll(/\s+/g, ' ')
		.trim();
const build = (css: string) =>
	tidy(postcss([legacyStyles()]).process(css, { from: undefined }).css);

describe('legacyStyles', () => {
	it("shows an open popover by the polyfill's class and by :open, each in a rule of its own", () => {
		expect(build('.menu:popover-open { opacity: 1 }')).toBe(
			tidy(
				'.menu:popover-open { opacity: 1 } .menu:open { opacity: 1 } .menu.\\:popover-open { opacity: 1 }'
			)
		);
	});

	it('cuts off with hidden where clip is unknown', () => {
		expect(build('.a { overflow: clip }')).toBe(
			tidy('.a { overflow: clip; @supports not (overflow: clip) { overflow: hidden } }')
		);
	});

	it('lets a long word shrink the min-content where container queries are unknown', () => {
		expect(build('.a { overflow-wrap: anywhere }')).toBe(
			tidy(
				'.a { overflow-wrap: anywhere; @supports not (container-type: inline-size) { word-break: break-word } }'
			)
		);
		expect(build('.a { overflow-wrap: anywhere; word-break: keep-all }')).toBe(
			tidy('.a { overflow-wrap: anywhere; word-break: keep-all }')
		);
	});

	it('takes container units from the window, custom properties included', () => {
		expect(build('.a { --w: clamp(360px, 36cqi + 40px, 420px) }')).toBe(
			tidy(
				'.a { --w: clamp(360px, 36cqi + 40px, 420px); @supports not (width: 1cqi) { --w: clamp(360px, min(36vw, 151.2px) + 40px, 420px) } }'
			)
		);
	});

	it('takes the smaller side of a container from the window', () => {
		expect(build('.a { --size: min(264px, 72cqmin) }')).toBe(
			tidy(
				'.a { --size: min(264px, 72cqmin); @supports not (width: 1cqi) { --size: min(264px, min(72vmin, 302.4px)) } }'
			)
		);
	});

	it('falls back from dynamic heights', () => {
		expect(build('.a { max-height: calc(100dvh - 32px) }')).toContain(
			tidy(
				'@supports not (height: 1dvh) { max-height: calc(calc(100 * var(--window-vh, 1vh)) - 32px) }'
			)
		);
	});

	it('turns the separate transforms into one, reading values with spaces in them', () => {
		expect(build('.a { translate: var(--tx, 0) -100%; rotate: 12deg }')).toContain(
			tidy(
				'@supports not (translate: 0) { transform: translate(var(--tx, 0), -100%) rotate(12deg) }'
			)
		);
	});

	it('leaves a rule with its own transform alone, and plain styles untouched', () => {
		const own = '.a { translate: 1px; transform: none }';
		expect(build(own)).toBe(tidy(own));
		const plain = '.a { color: red; height: 10vh }';
		expect(build(plain)).toBe(tidy(plain));
	});

	it('keeps starting styles from the Chromium releases a reload hangs on, wherever they are', () => {
		expect(build('@starting-style { .a { opacity: 0 } }')).toBe(
			tidy('@supports (color: light-dark(red, red)) { @starting-style { .a { opacity: 0 } } }')
		);
		expect(build('@media (hover: hover) { @starting-style { .a { opacity: 0 } } }')).toBe(
			tidy(
				'@media (hover: hover) { @supports (color: light-dark(red, red)) { @starting-style { .a { opacity: 0 } } } }'
			)
		);
		const guarded =
			'@supports (color: light-dark(red, red)) { @starting-style { .a { opacity: 0 } } }';
		expect(build(guarded)).toBe(tidy(guarded));
	});

	it('keeps a starting style nested in a rule from those releases too', () => {
		expect(build('.a { opacity: 1; @starting-style { opacity: 0 } }')).toBe(
			tidy(
				'.a { opacity: 1; @supports (color: light-dark(red, red)) { @starting-style { opacity: 0 } } }'
			)
		);
	});

	it('repeats the layers an older browser would ignore', () => {
		expect(build('@layer base { a { color: red } }')).toBe(
			tidy(
				'@layer base { a { color: red } } @supports not (color: revert-layer) { a { color: red } }'
			)
		);
	});
});

describe('plainRanges', () => {
	it.each([
		['(width < 600px)', '(max-width: 599.98px)'],
		['(width <= 600px)', '(max-width: 600px)'],
		['(width >= 600px)', '(min-width: 600px)'],
		['(height > 37.5em)', '(min-height: 37.501em)'],
		['(600px <= width)', '(min-width: 600px)'],
		['(600px <= width < 1024px)', '(min-width: 600px) and (max-width: 1023.98px)'],
		['screen and (width >= 1024px)', 'screen and (min-width: 1024px)'],
		['(width < 600px), (pointer: coarse)', '(max-width: 599.98px), (pointer: coarse)'],
		['(prefers-reduced-motion: reduce)', '(prefers-reduced-motion: reduce)']
	])('writes %s as %s', (query, plain) => {
		expect(plainRanges(query)).toBe(plain);
	});
});
