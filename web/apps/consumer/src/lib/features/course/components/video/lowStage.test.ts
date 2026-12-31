import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync(new URL('./Player.svelte', import.meta.url), 'utf8')
	.split('<style>')[1]
	.replaceAll(/\/\*[^]*?\*\//g, '')
	.replaceAll(/\s+/g, ' ');

/** A block's rules by what opens it, whatever blocks stand in it. */
function block(opens: string): string {
	const from = css.indexOf(opens) + opens.length;
	let depth = 1;
	let at = from;
	for (; depth > 0; at++) depth += css[at] === '{' ? 1 : css[at] === '}' ? -1 : 0;
	return css.slice(from, at - 1);
}
const px = (pattern: RegExp, from: string) => Number(pattern.exec(from)![1]);

/*
 * An Android tablet on its side with its text twice as large: Firefox's window is 330 px high. The bar
 * kept 20 px there, with the round play button 20 px away.
 */
it('gives the time bar a finger’s 24 px on a wide stage, however low the window', () => {
	const at = css.indexOf('@container (width >= 480px) { .scrub {');
	expect(at).toBeGreaterThan(0);
	const before = css.slice(0, at);
	// In no other query: as many blocks closed before it as opened.
	expect(before.split('{').length).toBe(before.split('}').length);
	expect(px(/^ block-size: (\d+)px;/, block('@container (width >= 480px) { .scrub {'))).toBe(24);
});

it('keeps play and the bar one above the other on the lowest stage', () => {
	const low = block('@media (max-height: 500px) {');
	const stage = px(/min-block-size: max\((\d+)px,/, low);
	const play = px(/\.big \{ inline-size: \d+px; block-size: (\d+)px;/, low);
	const up = px(/\.center \{ margin-block-start: -(\d+)px;/, low);
	const controls = block('.controls { position: absolute;');
	const [, gap, foot] = /gap: (\d+)px; padding: \d+px \d+px (\d+)px;/.exec(controls)!.map(Number);
	const row = px(/block-size: (\d+)px;/, block(' .control {'));
	const bar = block('@container (width >= 480px) { .scrub {');
	const aside = px(/margin: -(\d+)px 0;/, bar);
	const top = stage - foot - row - gap - px(/block-size: (\d+)px;/, bar) + aside;
	expect(stage / 2 - up + play / 2).toBeLessThanOrEqual(top);
	// The bar reaches no further than the gap above its row of buttons.
	expect(aside).toBeLessThanOrEqual(gap);
});

/*
 * Android phones 427 px wide with their text twice as large: beside six buttons the row had no room for
 * "04:14 / 10:35", and the lesson's length was left out. Measured there, the time's letters take 6.2 times
 * their size.
 */
it('leaves an enlarged time the room for the lesson’s length, whatever a phone’s width', () => {
	const enlarged = css.split(':global(html[data-large-text]) .skip { display: none; }');
	expect(enlarged.length).toBe(3);
	const until = px(/@container \(width < (\d+)px\) \{ $/, enlarged[0]);
	expect(enlarged[1]).toMatch(new RegExp(`@media \\(width < ${until + 40}px\\) \\{ $`));
	const time = px(/\.time \{ font-size: min\(0\.75rem, (\d+)vw\);/, css) / 100;
	// A button is 46 px there: its icon half as large again (iconGrowth.test.ts), 8 px at its sides.
	const room = (width: number, buttons: number) =>
		width - 2 * 12 - buttons * 46 - (buttons + 1) * 2 - 8;
	for (let width = 360; width < 600; width++)
		expect(room(width, width < until ? 4 : 6), `${width} px`).toBeGreaterThanOrEqual(
			6.2 * time * width
		);
});
