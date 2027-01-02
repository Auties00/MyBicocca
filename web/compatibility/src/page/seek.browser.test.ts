// Finding the control a person would press (seek.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { assertMarks, browser, call, inBrowsers, open, screenshot } from './fixtures/inBrowsers.ts';

inBrowsers(() => {
	test('seek finds the control a person would press', async () => {
		await open('controls');
		assert.equal(await call('seek', { css: 'button', text: 'save' }), 'found');
		// Of the two "Save" buttons, the visible one: its twin sits in a bar faded out.
		assert.equal(await call('exists', '#save[data-ci-target]'), true);
		assert.equal(await call('exists', '#twin[data-ci-target]'), false);
		assert.equal(await call('seek', { css: '#off' }), 'disabled');
		assert.equal(await call('exists', '[data-ci-target]'), false, 'an older mark is cleared');
		assert.equal(await call('seek', { css: '#nothing' }), 'missing');
		// A field the design draws itself is pressed through its label.
		assert.equal(await call('seek', { css: '#pick' }), 'found');
		assert.equal(await call('exists', '#pick-label[data-ci-target]'), true);
		// One out of reach is scrolled to.
		assert.equal(await call('seek', { css: '#far' }), 'found');
		const far = await call('target');
		assert.ok(far);
		assert.ok(far.rect.y >= 0 && far.rect.y + far.rect.height <= far.viewport.innerHeight, 'scrolled into view');
		// So is one whose middle is inside the window by less than a pixel.
		await browser.execute(() => {
			document.body.style.minHeight = '300vh';
			scrollTo(0, 0);
			const edge = Object.assign(document.createElement('button'), { id: 'edge', textContent: 'Edge' });
			edge.style.cssText = `position:absolute;box-sizing:border-box;z-index:9;left:0;height:40px;margin:0;top:${innerHeight - 20.4}px`;
			document.documentElement.append(edge);
		});
		assert.equal(await call('seek', { css: '#edge' }), 'found');
		const edge = await call('target');
		assert.ok(edge && edge.rect.y + edge.rect.height / 2 + 1 < edge.viewport.innerHeight, 'its middle in the window: ' + JSON.stringify(edge));
		await browser.execute(() => {
			document.getElementById('edge')!.remove();
			document.body.style.minHeight = '';
			scrollTo(0, 0);
		});
	});

	test('seek finds a title a fixed dialog\u2019s own scrolling took above the window, and scrolls it back', async () => {
		await open('fixed-scroll');
		assert.equal(await call('seek', { css: '#sheet-title', text: 'Confirm the PIN' }), 'found');
		const title = await call('target');
		assert.ok(title);
		assert.ok(title.rect.y >= 0, `scrolled back into the dialog: at y ${title.rect.y}`);
		// A box that scrolls inside a fixed bar parked above the window brings nothing of it in reach.
		assert.equal(await call('seek', { css: '#parked-title' }), 'missing');
	});

	test('seek: busy for a control busy with what it started, and while a view transition runs', async () => {
		await open('frames');
		assert.equal(await call('seek', { css: '#busy' }), 'busy');
		assert.equal(await call('seek', { css: '#page-button' }), 'found');
		// A sheet sliding away: not gone before it has closed, though nothing in it can be pressed.
		await browser.execute(() => {
			const sheet = Object.assign(document.createElement('dialog'), { id: 'leaving', innerHTML: '<button>Close</button>' });
			document.body.append(sheet);
			sheet.showModal();
			sheet.setAttribute('inert', '');
		});
		assert.equal(await call('seek', { css: 'dialog[open]' }), 'busy');
		assert.equal(await call('seek', { css: 'dialog[open] button' }), 'missing');
		await browser.execute(() => document.querySelector<HTMLDialogElement>('#leaving')!.close());
		assert.equal(await call('seek', { css: 'dialog[open]' }), 'missing');
		await browser.execute(() => document.querySelector('#leaving')!.remove());
		const supported = await browser.execute(() => 'startViewTransition' in document);
		if (!supported) return;
		await browser.execute(() => {
			(document as Document & { startViewTransition(f: () => void): unknown }).startViewTransition(() => {
				document.body.dataset.changed = '1';
			});
		});
		await browser.waitUntil(async () => (await call('seek', { css: '#page-button' })) === 'busy', {
			timeout: 1000,
			timeoutMsg: 'busy as the transition runs'
		});
		assert.equal(await call('target'), null, 'nothing marked under a transition');
		await browser.waitUntil(async () => (await call('seek', { css: '#page-button' })) === 'found', {
			timeout: 5000,
			timeoutMsg: 'found once it is over'
		});
	});

	test('inReach: the sheet\'s foot button and title in the two recorded layouts of calendar-menu-beside, and neither under one menu over both', async () => {
		await open('clean');
		// The layouts as recorded (CSS px of the window): Android 10 Firefox at 200 % text, 320 x 575, the menu over the
		// title (first wave); the 17.5 iPhone SE with large text, 375 x 538, the menu over the foot's button (the rented Mac).
		type Box = number[];
		const lay = (menu: Box, title: Box, button: Box) =>
			browser.execute(
				(menu: Box, title: Box, button: Box) => {
					document.getElementById('sheet')?.remove();
					document.getElementById('menu')?.remove();
					const at = (e: HTMLElement, box: Box) => {
						const [l, t, r, b] = box as [number, number, number, number];
						e.style.cssText = `position:fixed;margin:0;padding:0;border:0;left:${l}px;top:${t}px;width:${r - l}px;height:${b - t}px`;
					};
					const sheet = Object.assign(document.createElement('dialog'), { id: 'sheet' });
					sheet.style.cssText = 'position:fixed;inset:0;margin:0;padding:0;border:0;width:100%;height:100%;background:transparent';
					const h2 = Object.assign(document.createElement('h2'), { textContent: 'Calendari' });
					const foot = document.createElement('footer');
					const go = Object.assign(document.createElement('button'), { textContent: 'Segui un corso di studi' });
					at(h2, title);
					at(go, button);
					foot.append(go);
					sheet.append(h2, foot);
					document.body.append(sheet);
					sheet.show();
					const list = Object.assign(document.createElement('div'), { id: 'menu' });
					list.setAttribute('popover', 'manual');
					at(list, menu);
					list.style.background = '#fff';
					document.body.append(list);
					list.showPopover();
				},
				menu,
				title,
				button
			);
		const button = 'dialog[open] footer button';
		const title = 'dialog[open] h2';
		const reach = async () => [await call('inReach', button), await call('inReach', title)];
		// The middle a press aims at, outside the menu: the free one is pressed where the menu is not.
		const outside = (css: string) =>
			browser.execute((css: string) => {
				const r = document.querySelector(css)!.getBoundingClientRect();
				const m = document.getElementById('menu')!.getBoundingClientRect();
				const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
				return x < m.left || x > m.right || y < m.top || y > m.bottom;
			}, css);
		await lay([5, 37, 295, 293], [16, 48, 140, 80], [16, 483, 304, 558]);
		assert.deepEqual(await reach(), [true, false], 'Android at 200 %: the button free, the title under the menu');
		assert.equal(await outside(button), true);
		await lay([81, 325, 354, 528], [16, 50, 160, 87], [16, 474, 359, 522]);
		assert.deepEqual(await reach(), [false, true], 'the iPhone SE: the button under the menu, the title free');
		assert.equal(await outside(title), true);
		// Chrome on the foldable, CI run 52878852159: the menu over the button's upper third, its middle free.
		await lay([345, 214, 563, 410], [44, 25, 124, 60], [386, 404, 578, 450]);
		assert.deepEqual(await reach(), [false, true], 'the button partly under the menu: a press of it fails at its marks');
		await lay([5, 30, 370, 530], [16, 50, 160, 87], [16, 474, 359, 522]);
		assert.deepEqual(await reach(), [false, false], 'one menu over both: neither, and the step fails');
		await browser.execute(() => (document.getElementById('menu')?.remove(), document.getElementById('sheet')?.remove()));
	});

	test('seek scrolls to a control its sheet cuts off, though what holds it is met beside it', async () => {
		await open('cut-sheet');
		assert.equal(await call('seek', { css: '#low' }), 'found');
		const low = await call('target');
		assert.ok(low);
		const bottom = (low.viewport.innerHeight + 280) / 2;
		assert.ok(low.rect.y + low.rect.height <= bottom + 0.5, `the button ends at ${low.rect.y + low.rect.height}, the sheet at ${bottom}`);
		await call('paint');
		assertMarks(await screenshot(), low.rect, low.rect.x + low.rect.width / 2, low.viewport.devicePixelRatio);
		await call('erase');
	});

	test('a control at the foot of the page is lifted clear of the bottom edge where the page scrolls, not where it cannot', async () => {
		await open('bars');
		const placed = await browser.execute(() => {
			const tall = Object.assign(document.createElement('div'), { id: 'lift-page' });
			tall.style.cssText = `position:relative;height:${innerHeight * 3}px`;
			const button = Object.assign(document.createElement('button'), { id: 'lift-me', textContent: 'Scollega tag' });
			button.style.cssText = `position:absolute;left:10px;top:${scrollY + innerHeight - 20}px;height:36px;margin:0`;
			tall.append(button);
			document.body.append(tall);
			// A fixed bar at the foot: nothing around it scrolls.
			const bar = Object.assign(document.createElement('div'), { id: 'lift-fixed' });
			bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:40px;z-index:5';
			bar.innerHTML = '<button id="lift-stuck" style="height:36px;margin:0">Fermo</button>';
			document.body.append(bar);
			button.setAttribute('data-ci-target', '');
			return { bottom: button.getBoundingClientRect().bottom, view: innerHeight };
		});
		assert.ok(placed.bottom > placed.view, 'the button runs past the bottom: ' + JSON.stringify(placed));
		const by = await call('liftFromBottom', 48);
		const after = await browser.execute(() => document.getElementById('lift-me')!.getBoundingClientRect().bottom);
		assert.ok(by > 0 && after <= placed.view - 48 + 1, `lifted by ${by}, its foot at ${after} of ${placed.view}`);
		// Already clear: nothing moves.
		assert.equal(await call('liftFromBottom', 48), 0);
		// In a fixed bar nothing can scroll it: it stays, and the press fails as before.
		await browser.execute(() => {
			document.getElementById('lift-me')!.removeAttribute('data-ci-target');
			document.getElementById('lift-stuck')!.setAttribute('data-ci-target', '');
		});
		const stuckBefore = await browser.execute(() => document.getElementById('lift-stuck')!.getBoundingClientRect().bottom);
		assert.equal(await call('liftFromBottom', 48), 0);
		assert.equal(await browser.execute(() => document.getElementById('lift-stuck')!.getBoundingClientRect().bottom), stuckBefore);
	});

	test('seek scrolls a control out from under an open menu, and leaves in the middle one no place clears', async () => {
		await open('sticky');
		const lay = (menu: string, fixed: boolean) =>
			browser.execute(
				(menu: string, fixed: boolean) => {
					document.getElementById('row')?.remove();
					document.getElementById('menu')?.remove();
					const row = Object.assign(document.createElement('button'), { id: 'row', textContent: 'Materiale' });
					row.style.cssText = fixed ? 'position: fixed; top: 45vh; left: 20px' : 'position: absolute; top: 150vh; left: 20px';
					const list = Object.assign(document.createElement('div'), { id: 'menu' });
					list.style.cssText = 'position: fixed; left: 0; right: 0; z-index: 9; background: #fff; ' + menu;
					document.body.append(row, list);
					scrollTo(0, 0);
				},
				menu,
				fixed
			);
		const at = () =>
			browser.execute(() => {
				const { top, bottom, left } = document.getElementById('row')!.getBoundingClientRect();
				return { top, clear: document.elementFromPoint(left + 9, (top + bottom) / 2)?.id === 'row', scrolled: scrollY };
			});
		await lay('top: 40vh; height: 20vh', false);
		assert.equal(await call('seek', { css: '#row' }), 'found');
		const beside = await at();
		assert.ok(beside.clear && beside.top >= 56, 'above the menu, clear of the bar: ' + JSON.stringify(beside));
		await lay('top: 0; height: 100vh', false);
		assert.equal(await call('seek', { css: '#row' }), 'found');
		const under = await at();
		await browser.execute(() => document.getElementById('row')!.scrollIntoView({ block: 'center' }));
		assert.ok(!under.clear && Math.abs(under.top - (await at()).top) < 2, 'under one over all of the window, in the middle: ' + JSON.stringify(under));
		await lay('top: 40vh; height: 20vh', true);
		await call('seek', { css: '#row' });
		assert.deepEqual([(await at()).clear, (await at()).scrolled], [false, 0], 'one the page does not carry stays, and so does the page');
	});

	test('a low window: a control cut by its bottom edge is scrolled until its middle is in it', async () => {
		await browser.setWindowSize(1024, 420);
		try {
			await open('checks');
			await browser.execute(() => {
				const art = Object.assign(document.createElement('button'), { id: 'art', textContent: 'PIN' });
				// Its top shows, its middle is below the window, as the PIN switch's picture on a 300 px window.
				art.style.cssText = `position:absolute;left:20px;top:${innerHeight - 60}px;width:300px;height:200px`;
				const room = document.createElement('div');
				room.style.cssText = `position:absolute;left:0;top:0;width:1px;height:${innerHeight + 1500}px`;
				document.body.append(room, art);
				scrollTo(0, 0);
			});
			assert.equal(await call('seek', { css: '#art' }), 'found');
			const t = (await call('target'))!;
			const middle = t.rect.y + t.rect.height / 2;
			assert.ok(middle > 0 && middle < t.viewport.innerHeight, `its middle in the window: ${JSON.stringify(t.rect)} in ${t.viewport.innerHeight}`);
			assert.equal(await call('aimed'), null);
		} finally {
			await browser.setWindowSize(1024, 900);
		}
	});

	test('a control whose lower edge is under a floating bar is scrolled clear, not taken where it is', async () => {
		await open('checks');
		await browser.execute(() => {
			const bar = document.createElement('nav');
			bar.id = 'floating';
			bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:80px;background:#334;z-index:10';
			const button = Object.assign(document.createElement('button'), { id: 'edge', textContent: 'Accetta' });
			// Its middle just above the bar, its lower half under it; the page long enough to scroll it up.
			button.style.cssText = `position:absolute;left:20px;top:${innerHeight - 120}px;height:60px;width:200px`;
			const room = Object.assign(document.createElement('div'));
			room.style.cssText = `position:absolute;left:0;top:0;width:1px;height:${innerHeight + 1500}px`;
			document.body.append(room, button, bar);
			scrollTo(0, 0);
		});
		assert.equal(await call('seek', { css: '#edge' }), 'found');
		const shown = await call('target');
		assert.ok(shown);
		const barTop = shown.viewport.visual.height - 80;
		assert.ok(shown.rect.y + shown.rect.height < barTop, `scrolled clear of the bar: ${JSON.stringify(shown.rect)}`);
		assert.equal(await call('aimed'), null, 'the page agrees a press there meets it');
		// Its last 3 px under the bar: the middle of the lowest mark is free, its foot is not.
		await call('erase');
		await browser.execute(() => {
			document.getElementById('edge')!.style.top = `${innerHeight - 137}px`;
			scrollTo(0, 0);
		});
		assert.equal(await call('seek', { css: '#edge' }), 'found');
		const foot = await call('target');
		assert.ok(foot && foot.rect.y + foot.rect.height < barTop, `scrolled clear of the bar: ${JSON.stringify(foot?.rect)}`);
	});

	test('a control under a keyboard that is going waits for it, and is not scrolled to', async () => {
		// The onboarding's next step: a page longer than the window, its button in a bar at the lower edge.
		await open('clean');
		await browser.execute(() => {
			document.body.innerHTML =
				'<main style="height: 250vh"></main><input id="typed"><div style="position: sticky; bottom: 0; height: 60px; background: #fff"><button id="go-on" style="height: 48px">Go on</button></div>';
			scrollTo(0, 0);
		});
		const look = async () => [await call('seek', { css: '#go-on' }), (await browser.execute(() => Math.round(scrollY))) > 0];
		assert.deepEqual(await look(), ['found', false], 'no keyboard');
		await call('fakeKeyboard', { height: 200, offsetTop: 0 });
		assert.deepEqual(await look(), ['busy', false], 'going');
		assert.deepEqual(await look(), ['busy', false], 'still going');
		await call('fakeKeyboard', null);
		assert.deepEqual(await look(), ['found', false], 'gone');
		// One that stays with nobody typing: a person scrolls after all.
		await call('fakeKeyboard', { height: 200, offsetTop: 0 });
		assert.deepEqual(await look(), ['busy', false], 'a second one has its own time');
		await delay(3200);
		assert.deepEqual(await look(), ['found', true], 'it stays');
		// Its time does not count for the next keyboard, though the control was in reach in between.
		await call('fakeKeyboard', null);
		await browser.execute(() => scrollTo(0, 0));
		assert.deepEqual(await look(), ['found', false], 'gone, in reach');
		await call('fakeKeyboard', { height: 200, offsetTop: 0 });
		assert.deepEqual(await look(), ['busy', false], 'a third one waits again');
		// While someone types it stays as well: no wait.
		await call('fakeKeyboard', null);
		await browser.execute(() => {
			(document.querySelector('#typed') as HTMLElement).focus({ preventScroll: true });
			scrollTo(0, 0);
		});
		await look();
		await browser.execute(() => scrollTo(0, 0));
		await call('fakeKeyboard', { height: 200, offsetTop: 0 });
		assert.deepEqual(await look(), ['found', true], 'typing');
		await call('fakeKeyboard', null);
		// A browser that makes the window itself lower for the keyboard.
		await browser.execute(() => {
			(document.activeElement as HTMLElement).blur();
			scrollTo(0, 0);
		});
		const size = await browser.getWindowSize();
		assert.deepEqual(await look(), ['found', false], 'the whole window');
		// The button leaves the window, as under a keyboard: at the page's end, and no longer in a bar.
		await browser.execute(() => ((document.querySelector('#go-on') as HTMLElement).parentElement!.style.position = 'static'));
		await browser.setWindowSize(size.width, size.height - 250);
		assert.deepEqual(await look(), ['busy', false], 'a lower window');
		await browser.setWindowSize(size.width, size.height);
		assert.deepEqual(await look(), ['found', true], 'the whole window again');
	});
});
