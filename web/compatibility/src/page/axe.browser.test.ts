// axe on a page (axe.ts): what it loads, leaves behind and finds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browser, call, inBrowsers, open } from './fixtures/inBrowsers.ts';

/** Scrolls so the element's top is `top` px down the viewport, and says how much of it the bar leaves visible. */
const under = (css: string, top: number) =>
	browser.execute(
		(css, top) => {
			const e = document.querySelector(css)!;
			scrollBy(0, e.getBoundingClientRect().top - top);
			const box = e.getBoundingClientRect();
			const bar = document.querySelector('header')!.getBoundingClientRect();
			return { visible: box.bottom - Math.max(box.top, bar.bottom), scroll: scrollY };
		},
		css,
		top
	);

inBrowsers(() => {
	test('axe loads on demand and runs WCAG 2.2', async () => {
		await open('checks');
		const result = await call('axe');
		const rules = result.violations.map((v) => v.rule);
		assert.ok(rules.includes('button-name'), rules.join(', '));
		assert.equal(result.dark, (await call('appearance')).dark, 'the theme the system gives');
		assert.equal(typeof result.inert, 'boolean');
	});

	test('axe measures rows content-visibility skips at their real size, and leaves them as they were', async () => {
		await open('checks');
		await browser.execute(() => {
			const list = document.createElement('div');
			list.id = 'skipped';
			list.style.marginTop = '3000px';
			for (let i = 0; i < 4; i++) {
				const row = document.createElement('div');
				row.className = 'row';
				row.style.cssText = 'content-visibility: auto; contain-intrinsic-size: auto 10px';
				row.innerHTML = '<button style="display:block;width:200px;height:60px">Row ' + i + '</button>';
				list.append(row);
			}
			document.body.append(list);
		});
		const result = await call('axe', '#skipped');
		assert.deepEqual(result.violations.filter((v) => v.rule === 'target-size'), [], 'no row overlaps another');
		const after = await browser.execute(() =>
			[...document.querySelectorAll<HTMLElement>('#skipped .row')].map((row) => row.style.getPropertyValue('content-visibility'))
		);
		assert.deepEqual(after, ['auto', 'auto', 'auto', 'auto']);
	});

	test('axe judges a target under a sticky bar again scrolled clear of it: of good size, it passes', async () => {
		await open('bars');
		const { visible, scroll } = await under('#good', 40);
		assert.ok(visible > 0 && visible < 24, `the bar leaves ${visible}px of the link visible, too little as it is scrolled`);
		const result = await call('axe', '#good-row');
		assert.deepEqual(result.violations.filter((v) => v.rule === 'target-size'), []);
		assert.equal(await browser.execute(() => scrollY), scroll, 'the page scrolled back as it was');
	});

	test('axe judges a target under a sticky bar again scrolled clear of it: too small there, it fails', async () => {
		await open('bars');
		const { visible } = await under('#small', 70);
		assert.ok(visible > 0 && visible < 16, `the bar covers part of the link (${visible}px visible)`);
		const sized = (await call('axe', '#smalls')).violations.find((v) => v.rule === 'target-size');
		assert.ok(sized?.nodes.some((n) => n.target === '#small'), JSON.stringify(sized));
		// Why axe judged it so, for the report: its check, with figures, at most 300 characters.
		const why = sized!.nodes.find((n) => n.target === '#small')!.why;
		assert.match(why, /target-(size|offset)/);
		assert.ok(why.length <= 300, why);
	});

	test('axe judges a target right below a sticky bar again scrolled clear of it, but not one beside another of the page, nor one in a bar of its own', async () => {
		await open('bars');
		await browser.execute(() => {
			const link = (id: string) => `<a id="${id}" href="#${id}" style="display:block;width:200px;height:20px;line-height:20px">${id}</a>`;
			const rows = document.createElement('div');
			rows.innerHTML = `<p id="lone-row" style="margin:400px 0">${link('lone')}</p><p id="pair-row" style="margin:400px 0">${link('first')}${link('second')}</p><nav id="second-bar" style="position:sticky;top:80px;z-index:1;margin-top:400px">${link('stuck')}</nav>`;
			document.body.append(...rows.children, Object.assign(document.createElement('div'), { className: 'gap' }));
		});
		for (const [id, row, small] of [['lone', '#lone-row', false], ['first', '#pair-row', true], ['stuck', '#second-bar', true]] as const) {
			const { visible } = await under('#' + id, 80);
			assert.ok(Math.abs(visible - 20) < 1, `the whole link is below the bar (${visible}px)`);
			const sized = (await call('axe', row)).violations.find((v) => v.rule === 'target-size');
			assert.equal(sized?.nodes.some((n) => n.target === '#' + id) ?? false, small, id + ': ' + JSON.stringify(sized));
		}
	});

	test('axe takes nothing outside a modal sheet for covering its button, and a finding of the sheet\'s own stays', async () => {
		await open('bars');
		await browser.execute(() => {
			// The fixture's pinned row (fixed at the foot) is taken away: the sheet's foot is the sheet's alone.
			document.getElementById('pinned-row')?.remove();
			const sheet = document.createElement('dialog');
			sheet.id = 'covered-sheet';
			sheet.style.cssText = 'position:fixed;inset:auto 0 0;width:auto;max-width:none;margin:0;border:0;padding:0';
			// A small button of the sheet 2 px above a link of the sheet: too small and too close, the sheet's own
			// finding, which stays. Last, at the foot, a full-width "Apri corso" with the sheet's own "Maps" 2 px
			// above it, as in the app's lesson sheet.
			sheet.innerHTML =
				'<div style="position:relative;height:66px"><button id="neighbour" style="position:absolute;left:0;top:0;width:20px;height:12px;margin:0;padding:0;font-size:8px">n</button>' +
				'<a id="below-neighbour" href="#d" style="position:absolute;left:0;right:0;top:14px;display:block;height:52px">Mappa</a></div>' +
				'<a id="maps" href="#m" style="display:block;height:52px;margin-bottom:2px">Maps</a>' +
				'<a id="over-bar" href="#c" style="display:block;height:52px">Apri corso</a>';
			document.body.append(sheet);
			sheet.showModal();
			// A bar from outside the sheet drawn over the foot of "Apri corso": shown after the sheet, it stands over
			// it in the top layer, inert as all outside a modal dialog is, so a press there meets the button, as
			// Safari 15.5 lets the tab bar behind a sheet count as over its button ("axe layer event").
			const over = document.getElementById('over-bar')!.getBoundingClientRect();
			const bar = Object.assign(document.createElement('div'), { id: 'outside-bar' });
			bar.innerHTML = '<a href="#t" style="display:block;height:100%">Tab</a>';
			bar.setAttribute('popover', 'manual');
			bar.style.cssText = `position:fixed;margin:0;inset:auto;left:0;right:0;top:${over.top + 12}px;height:40px;background:#eee`;
			document.body.append(bar);
			(bar as HTMLElement & { showPopover(): void }).showPopover();
		});
		const reached = await browser.execute(() => {
			const box = document.getElementById('over-bar')!.getBoundingClientRect();
			return document.getElementById('over-bar')!.contains(document.elementFromPoint(box.left + box.width / 2, box.bottom - 8));
		});
		assert.ok(reached, 'a press on the bar over the button meets the button: the bar is inert');
		const sized = (await call('axe', '#covered-sheet')).violations.find((v) => v.rule === 'target-size');
		const targets = sized?.nodes.map((n) => n.target) ?? [];
		assert.ok(!targets.includes('#over-bar'), 'the bar from outside covers nothing, and Maps above is far enough from the whole button: ' + JSON.stringify(sized));
		assert.ok(!targets.includes('#maps'), 'Maps itself stands: ' + JSON.stringify(sized));
		assert.ok(targets.includes('#neighbour'), "the sheet's own small button next to its link stays: " + JSON.stringify(sized));
	});

	test('axe says why, the dialog on top first, also with long selectors and a browser that cannot tell :modal', async () => {
		await open('bars');
		await browser.execute(() => {
			const sheet = document.createElement('dialog');
			sheet.id = 'why-sheet';
			// Selectors as long as the app's: deep, with long classes.
			let inner = '<a id="why-a" class="small" href="#a">a</a><a id="why-b" class="small" href="#b">b</a>';
			for (let i = 0; i < 6; i++) inner = `<div class="a-rather-long-class-name-of-the-app-${i}">${inner}</div>`;
			sheet.innerHTML = inner;
			document.body.append(sheet);
			sheet.showModal();
			// Safari before 15.6 does not know :modal.
			const matches = Element.prototype.matches;
			(Element.prototype as { matches: (selector: string) => boolean }).matches = function (this: Element, selector: string) {
				if (selector === ':modal') throw new SyntaxError("':modal' is not a valid selector");
				return matches.call(this, selector);
			};
		});
		const sized = (await call('axe', '#why-sheet')).violations.find((v) => v.rule === 'target-size');
		const node = sized?.nodes.find((n) => n.target.includes('why-a'));
		assert.ok(node, JSON.stringify(sized));
		assert.match(node!.why, /^dialog on top modal not known to this browser, holding it; /);
		assert.match(node!.why, /target-(size|offset)/);
		assert.ok(node!.why.length <= 300, node!.why);
	});

	test('axe judges a card longer than the window, under a bar wherever it is, by the part a person can press', async () => {
		await open('bars');
		const { scroll } = await under('#card', 70);
		const sized = async (scope: string) => (await call('axe', scope)).violations.find((v) => v.rule === 'target-size');
		assert.equal(await sized('#card-pile'), undefined, 'its 24 px show whole a little lower');
		assert.equal(await browser.execute(() => scrollY), scroll, 'the page scrolled back as it was');
		for (const thin of ['short', 'sliver']) {
			await under('#' + thin, 70);
			const found = await sized(`#${thin}-pile`);
			assert.ok(found?.nodes.some((n) => n.target === '#' + thin), thin + ': ' + JSON.stringify(found));
		}
	});

	test("axe judges a card in a box that scrolls by itself by the part a person can scroll clear of the box's head", async () => {
		await open('bars');
		const place = (css: string) =>
			browser.execute((css) => {
				const box = document.querySelector(css)!.closest('.box')!;
				box.scrollIntoView({ block: 'center' });
				box.scrollTop = 40;
				return { window: scrollY, box: box.scrollTop, under: document.querySelector(css)!.getBoundingClientRect().top - box.getBoundingClientRect().top };
			}, css);
		const sized = async (scope: string) => (await call('axe', scope)).violations.find((v) => v.rule === 'target-size');
		const before = await place('#boxed');
		assert.equal(before.under, 40, "the card's top, 24 px of it to press, is under the head");
		assert.equal(await sized('#boxed-pile'), undefined, 'its 24 px show whole with the box scrolled back');
		const after = await browser.execute(() => ({ window: scrollY, box: document.querySelector('#boxed')!.closest('.box')!.scrollTop }));
		assert.deepEqual(after, { window: before.window, box: before.box }, 'the box and the page scrolled back as they were');
		await place('#boxed-sliver');
		const found = await sized('#boxed-sliver-pile');
		assert.ok(found?.nodes.some((n) => n.target === '#boxed-sliver'), '12 px stay too little: ' + JSON.stringify(found));
	});

	test('axe fails a target under a fixed bar wherever the page is scrolled', async () => {
		await open('bars');
		const sized = (await call('axe', '#pinned-row')).violations.find((v) => v.rule === 'target-size');
		assert.ok(sized?.nodes.some((n) => n.target === '#pinned'), JSON.stringify(sized));
	});

	test('axe takes what lies behind a modal sheet for no neighbour, and what is in it for one', async () => {
		await open('bars');
		await browser.execute(() => {
			const sheet = document.createElement('dialog');
			sheet.id = 'sheet';
			sheet.style.cssText = 'position:fixed;inset:auto 0 0;width:auto;max-width:none;margin:0;border:0;padding:0';
			// The last row's link stands 10 px into the banner behind, as a sheet's last row over a tab bar;
			// the pair is clear of all that is behind.
			sheet.innerHTML =
				'<a id="pair" class="small" href="#pair">a</a><a class="small" href="#other">b</a>' +
				'<a id="last" href="#last" style="display:block;width:120px;height:20px;margin:140px 0 30px">Last</a>';
			document.body.append(sheet);
			sheet.showModal();
			// Safari 15.5 lists what is behind a modal dialog too, so axe does not see that it is modal.
			document.elementsFromPoint = (x, y) =>
				[...document.querySelectorAll('*')].reverse().filter((e) => {
					const box = e.getBoundingClientRect();
					return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
				});
		});
		const sized = (await call('axe', '#sheet')).violations.find((v) => v.rule === 'target-size');
		const targets = sized?.nodes.map((n) => n.target) ?? [];
		assert.ok(!targets.includes('#last'), 'the banner behind is no neighbour: ' + targets.join(', '));
		assert.ok(targets.includes('#pair'), 'two small links side by side in the sheet: ' + targets.join(', '));
	});

	test('axe leaves the page\u2019s builtins as they were, and tells the theme shown', async () => {
		const builtins = () => browser.execute('return window.builtins()') as Promise<Record<string, boolean>>;
		await open('axe-realm');
		const before = await builtins();
		assert.equal(before.hasOwn, false, 'the fixture took Object.hasOwn away');
		const dark = await call('axe');
		assert.deepEqual(await builtins(), before, 'axe\u2019s polyfills taken back out');
		assert.equal(dark.dark, true);
		for (const text of ['Pasta', 'Prezzo', 'Low contrast by itself'])
			assert.ok(dark.violations.find((i) => i.rule === 'color-contrast')?.nodes.some((n) => n.html.includes(text)), JSON.stringify(dark.violations));
		await open('axe-realm', {}, '?light');
		const light = await call('axe');
		assert.equal(light.dark, false);
		assert.ok(light.violations.find((i) => i.rule === 'color-contrast')?.nodes.some((n) => n.html.includes('Pasta')));
		assert.deepEqual(await builtins(), before);
	});
});
