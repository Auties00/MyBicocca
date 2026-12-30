import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { legacyStyles, PLAIN_TOKENS, plainRanges, unmixed } from './legacyStyles.ts';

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

	it('takes container units from the window or from what gives its own width, custom properties included', () => {
		expect(build('.a { --w: clamp(360px, 36cqi + 40px, 420px) }')).toBe(
			tidy(
				'.a { --w: clamp(360px, 36cqi + 40px, 420px); @supports not (width: 1cqi) { --w: clamp(360px, calc(36 * var(--cqi, min(1vw, 4.2px))) + 40px, 420px) } }'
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

	it('draws an outline in a colour Safari 15.4 to 16.3 takes for one', () => {
		const safari = '(color: oklch(50% 0.1 10)) and (not (outline-color: oklch(50% 0.1 10)))';
		for (const [value, plain] of [
			['1.5px dashed var(--sw-accent)', '1.5px dashed currentColor'],
			['2px solid oklch(100% 0 0)', '2px solid currentColor'],
			['2px solid var(--accent)', '2px solid var(--focus)']
		])
			expect(build(`.a { outline: ${value} }`)).toBe(
				tidy(`.a { outline: ${value}; @supports ${safari} { outline: ${plain} } }`)
			);
		expect(build('.a { outline-color: var(--accent) }')).toContain(
			tidy(`@supports ${safari} { outline-color: var(--focus) }`)
		);
		for (const value of [
			'none',
			'2px solid var(--focus)',
			'2px solid transparent',
			'2px solid #fff'
		])
			expect(build(`.a { outline: ${value} }`)).toBe(tidy(`.a { outline: ${value} }`));
	});

	it('falls back from dynamic heights', () => {
		expect(build('.a { max-height: calc(100dvh - 32px) }')).toContain(
			tidy(
				'@supports not (height: 1dvh) { max-height: calc(calc(100 * var(--window-vh, 1vh)) - 32px) }'
			)
		);
	});

	it('keeps the height of what is not drawn yet where it cannot be remembered', () => {
		expect(build('.a { contain-intrinsic-block-size: auto 60px }')).toBe(
			tidy(
				'.a { contain-intrinsic-block-size: auto 60px; @supports not (contain-intrinsic-block-size: auto 1px) { contain-intrinsic-size: 0 60px } }'
			)
		);
		expect(build('.a { contain-intrinsic-block-size: auto calc(var(--rows) * 1.6em) }')).toContain(
			'{ contain-intrinsic-size: 0 calc(var(--rows) * 1.6em) }'
		);
		const plain = '.a { contain-intrinsic-block-size: 60px }';
		expect(build(plain)).toBe(tidy(plain));
	});

	it('counts lines by the line height the rule sets where lh is unknown', () => {
		expect(build('.a { min-height: 3lh; font: var(--type-meta) }')).toBe(
			tidy(
				'.a { min-height: 3lh; @supports not (height: 1lh) { min-height: 4.14em } font: var(--type-meta) }'
			)
		);
		expect(
			build('.a { font: var(--type-body); max-height: calc(var(--rows) * 1lh + 20px) }')
		).toContain('@supports not (height: 1lh) { max-height: calc(var(--rows) * 1.5em + 20px) }');
		expect(build('.a { font: var(--type-body); line-height: 1.2; height: 0.5lh }')).toContain(
			'@supports not (height: 1lh) { height: 0.6em }'
		);
		// Behind the value for browsers that know lh but no window heights, which it would lose to.
		expect(build('.a { line-height: 2; height: calc(50dvh - 1lh) }')).toMatch(
			/not \(height: 1dvh\).*not \(height: 1lh\) \{ height: calc\(calc\(50 \* .+\) - 2em\) \}/
		);
		// An inherited font, or a line height in another unit: not known here, and not guessed.
		for (const unknown of ['.a { height: 1lh }', '.a { line-height: 20px; height: 1lh }'])
			expect(build(unknown)).toBe(tidy(unknown));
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

	it('applies a narrow container query where container queries are unknown', () => {
		expect(build('@container page (width < 860px) { .a { order: -1 } }')).toBe(
			tidy(
				'@container page (width < 860px) { .a { order: -1 } } @supports not (container-type: inline-size) { .a { order: -1 } }'
			)
		);
		for (const kept of [
			'@container page (width >= 860px) { .a { order: -1 } }',
			'@container (width < 360px) { .a { order: -1 } }',
			'@container (width < 860px) and (height > 1px) { .a { order: -1 } }'
		])
			expect(build(kept)).toBe(tidy(kept));
	});

	it('gives a mixed colour the one that weighs more where color-mix() is unknown', () => {
		expect(
			build(
				'.today { background: color-mix(in oklch, var(--accent) calc(var(--f, 1) * 100%), transparent) }'
			)
		).toBe(
			tidy(
				'.today { background: color-mix(in oklch, var(--accent) calc(var(--f, 1) * 100%), transparent); @supports not (color: color-mix(in srgb, red, red)) { background: var(--accent) } }'
			)
		);
		expect(build('.a { color: red }')).toBe(tidy('.a { color: red }'));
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

describe('unmixed', () => {
	it('keeps the colour with the greater weight, the first when they are even or not numbers', () => {
		expect(unmixed('color-mix(in oklch, var(--heat) 70%, var(--surface))')).toBe('var(--heat)');
		expect(unmixed('color-mix(in oklch, var(--surface), var(--text) 12%)')).toBe('var(--surface)');
		expect(unmixed('color-mix(in oklch, var(--surface), 60% var(--text))')).toBe('var(--text)');
		expect(unmixed('color-mix(in oklch, red, blue)')).toBe('red');
		expect(unmixed('color-mix(in oklch, var(--a) calc(var(--f) * 100%), var(--b))')).toBe(
			'var(--a)'
		);
	});

	it('never makes a mix with transparent transparent, in either order', () => {
		// A disabled button's label: the text at 40%, as tokens.css gives it to Chrome 91, in each scheme.
		const label = 'light-dark(rgba(27, 23, 23, 0.4), rgba(242, 238, 238, 0.4))';
		expect(unmixed('color-mix(in oklch, var(--text) 40%, transparent)')).toBe(label);
		expect(unmixed('color-mix(in oklch, transparent, var(--text) 40%)')).toBe(label);
		expect(unmixed('color-mix(in oklch, transparent 60%, var(--text))')).toBe(label);
		// A veil over what is under it stays a veil.
		expect(unmixed('color-mix(in oklch, var(--surface) 55%, transparent)')).toBe(
			'light-dark(rgba(255, 255, 255, 0.55), rgba(27, 24, 24, 0.55))'
		);
		// A palette's colour, unknown here: a grey at that alpha below 50%.
		expect(unmixed('color-mix(in oklch, var(--accent) 22%, transparent)')).toBe(
			'rgba(128, 128, 128, 0.22)'
		);
		// A hover tint stays a tint; a shadow stays dark.
		expect(unmixed('color-mix(in oklch, currentColor 8%, transparent)')).toBe(
			'rgba(128, 128, 128, 0.08)'
		);
		expect(unmixed('color-mix(in oklch, var(--shadow-color) 6%, transparent)')).toBe(
			'rgba(0, 0, 0, 0.06)'
		);
		// Mostly the colour: the colour.
		expect(unmixed('color-mix(in oklch, var(--accent) 80%, transparent)')).toBe('var(--accent)');
		expect(
			unmixed('color-mix(in oklch, var(--accent) calc(var(--f, 1) * 100%), transparent)')
		).toBe('var(--accent)');
		// A colour written out: at the mix's alpha.
		expect(unmixed('color-mix(in srgb, white 20%, transparent)')).toBe('rgba(255, 255, 255, 0.2)');
		expect(unmixed('color-mix(in srgb, #d81648 25%, transparent)')).toBe('rgba(216, 22, 72, 0.25)');
		expect(unmixed('color-mix(in srgb, rgb(1 2 3), transparent)')).toBe('rgba(1, 2, 3, 0.5)');
		for (const value of [
			'color-mix(in oklch, var(--x) 1%, transparent)',
			'color-mix(in srgb, transparent, black 2%)',
			'color-mix(in oklch, transparent 99%, currentColor)'
		])
			expect(unmixed(value)).not.toMatch(/transparent|, 0\)$/);
	});

	it('reads the colours that are the same in every palette from tokens.css', () => {
		expect(PLAIN_TOKENS.get('--surface')).toEqual(['#ffffff', '#1b1818']);
		expect(PLAIN_TOKENS.has('--text')).toBe(true);
		expect(PLAIN_TOKENS.has('--accent')).toBe(false);
	});

	it('takes mixes inside others and among other values', () => {
		expect(
			unmixed('color-mix(in srgb, color-mix(in srgb, #f3e7e9 20%, #d81648) 70%, transparent)')
		).toBe('rgba(216, 22, 72, 0.7)');
		expect(
			unmixed(
				'0 1px color-mix(in oklch, var(--x) 6%, transparent), 0 2px color-mix(in oklch, red 60%, blue)'
			)
		).toBe('0 1px rgba(128, 128, 128, 0.06), 0 2px red');
		expect(
			unmixed('linear-gradient(color-mix(in srgb, var(--h) 50%, transparent) 38px, red)')
		).toBe('linear-gradient(var(--h) 38px, red)');
	});
});
