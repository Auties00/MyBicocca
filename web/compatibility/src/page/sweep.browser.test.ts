// The width sweep (sweep.ts) on sound and broken pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browser, call, inBrowsers, open } from './fixtures/inBrowsers.ts';

inBrowsers(() => {
	test('the width sweep sees a broken page and passes a sound one', async () => {
		await open('clean');
		const broken = await call('sweep', { route: '/fixtures/wide.html', from: 480, to: 520 });
		assert.ok('bad' in broken, JSON.stringify(broken));
		assert.equal(broken.widths, 41);
		assert.equal(broken.bad[0][0], 480);
		assert.ok([498, 499].includes(broken.bad[broken.bad.length - 1][0]), JSON.stringify(broken.bad));
		const sound = await call('sweep', { route: '/fixtures/clean.html', from: 320, to: 400 });
		assert.deepEqual(sound, { bad: [], widths: 81 });
		const rows = await call('sweep', { route: '/fixtures/rows.html', from: 320, to: 400 });
		assert.ok('bad' in rows, JSON.stringify(rows));
		// A row's name beside a word of state, 270 px: every fourth width, until there is room for it in the
		// font this browser draws it in.
		const word = await browser.execute(() => {
			const name = Object.assign(document.createElement('span'), { textContent: 'Programming' });
			name.style.cssText = 'position:absolute;font:16px sans-serif';
			document.body.append(name);
			const { width } = name.getBoundingClientRect();
			name.remove();
			return width;
		});
		const split = Array.from({ length: 21 }, (_, i) => 320 + 4 * i).filter((width) => width - 270 < word - 0.05);
		assert.ok(split.length > 0 && split.length < 21, `some widths and not all: the word is ${word} px`);
		assert.deepEqual(rows.bad, split.map((width) => [width, 'a word of "Programming" split over lines']));
	});

	test('the width sweep sees a column nothing stands in, and no hole in a bar or a set of cards', async () => {
		await open('clean');
		const found = await call('sweep', { route: '/fixtures/columns.html', from: 580, to: 720 });
		assert.ok('bad' in found, JSON.stringify(found));
		assert.deepEqual([found.bad[0]?.[0], found.bad.at(-1)?.[0], found.bad.length], [600, 696, 25]);
		assert.match(found.bad[0][1], /^nothing stands in column 2 of div\.split "IndexList" \(400px empty of 200 \+ 400\)$/);
	});

	test('the width sweep sees a main part under its least width, and one that is not there', async () => {
		await open('clean');
		const job = { route: '/fixtures/columns.html', from: 700, to: 720 };
		const narrow = await call('sweep', { ...job, least: { css: '.split .list', from: 704, width: 510 } });
		assert.ok('bad' in narrow, JSON.stringify(narrow));
		assert.deepEqual(narrow.bad.map(([width]) => width), [704, 705, 706, 707, 708]);
		assert.match(narrow.bad[0][1], /^\.split \.list is under 510px wide \(504px\)$/);
		const lost = await call('sweep', { ...job, least: { css: '.nowhere', from: 720, width: 1 } });
		assert.deepEqual(lost, { bad: [[720, 'lost .nowhere']], widths: 21 });
	});

	test('the width sweep waits for the whole page before its first width', async () => {
		await open('clean');
		const late = await call('sweep', { route: '/fixtures/late-wide.html?halves', from: 480, to: 520 });
		assert.ok('bad' in late, JSON.stringify(late));
		assert.equal(late.bad[0]?.[0], 480, JSON.stringify(late));
	});
});
