// The marks on a control, and where they are drawn (marks.ts, place.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { look } from '../devices/native.ts';
import { MARKERS } from './contract.ts';
import { assertMarks, browser, browserName, call, inBrowsers, markersIn, open, screenshot } from './fixtures/inBrowsers.ts';

/** How many marks the page still holds: none once `erase` ran. */
const marksLeft = () => browser.execute(() => document.querySelectorAll('[data-ci-marker]').length);

inBrowsers(() => {
	test('seek, target, written, paint and erase reach a same-origin frame, its box in the page\u2019s viewport', async () => {
		await open('frames');
		const user = { css: 'input[name=j_username]' };
		assert.equal(await call('seek', { ...user, within: 'page' }), 'missing', 'not in the page itself');
		assert.equal(await call('seek', { ...user, within: '#nothing' }), 'missing', 'nor in a frame not named');
		assert.equal(await call('seek', { ...user, within: '#mirror' }), 'found', 'in the frame named');
		assert.equal(await call('seek', user), 'found', 'and by default, the page having none');
		const found = await call('target');
		assert.ok(found);
		await browser.execute(() => {
			dispatchEvent(new Event('resize'));
			document.body.dispatchEvent(new Event('resize', { bubbles: true }));
		});
		assert.equal((await call('target'))?.resizes, found.resizes + 1, 'a change of the window\u2019s size is counted');
		// The frame's box, border (5) and padding (7), then the field's own place in the frame.
		const expected = await browser.execute(() => {
			const frame = document.getElementById('mirror') as HTMLIFrameElement;
			const outer = frame.getBoundingClientRect();
			const inner = frame.contentDocument!.querySelector('input[name=j_username]')!.getBoundingClientRect();
			return { x: outer.left + 12 + inner.left, y: outer.top + 12 + inner.top, width: inner.width };
		});
		assert.equal(Math.round(found.rect.x), Math.round(expected.x));
		assert.equal(Math.round(found.rect.x), 40 + 5 + 7 + 20, 'left of the page by the frame and its form');
		assert.equal(Math.round(found.rect.y), Math.round(expected.y));
		assert.equal(Math.round(found.rect.width), Math.round(expected.width));

		// A control in both: the page's own is the one a person sees first.
		assert.equal(await call('seek', { css: '#both' }), 'found');
		assert.equal(await call('exists', '#both[data-ci-target]'), true);
		const inFrame = () =>
			browser.execute(() => {
				const doc = (document.getElementById('mirror') as HTMLIFrameElement).contentDocument!;
				return { target: doc.querySelectorAll('[data-ci-target]').length, marks: doc.querySelectorAll('[data-ci-marker]').length };
			});
		assert.equal((await inFrame()).target, 0, 'the frame\u2019s twin left unmarked');

		// What a field in the frame holds, and the marks drawn there and taken away.
		await browser.execute(() => {
			const doc = (document.getElementById('mirror') as HTMLIFrameElement).contentDocument!;
			doc.querySelector<HTMLInputElement>('input[name=j_password]')!.value = 'segreta';
		});
		assert.equal(await call('written', 'input[name=j_password]'), 'segreta');
		assert.equal(await call('inSignIn', 'input[name=j_password]'), true, 'a sign-in form in the frame');
		assert.equal(await call('inSignIn', 'input[name=nowhere]'), false);
		await browser.execute(() => {
			const form = Object.assign(document.createElement('form'), { id: 'search-only' });
			form.append(Object.assign(document.createElement('input'), { name: 'q' }));
			document.body.append(form);
		});
		assert.equal(await call('inSignIn', '#search-only input[name=q]'), false, 'a form without a password');
		await browser.execute(() => document.getElementById('search-only')!.remove());
		assert.equal(await call('seek', { css: '#inner' }), 'found');
		await call('paint');
		assert.ok((await inFrame()).marks > 0, 'marks drawn in the frame');
		await call('erase');
		assert.deepEqual(await inFrame(), { target: 1, marks: 0 });
		assert.equal(await call('seek', { css: '.error', within: 'page' }), 'missing', 'a frame\u2019s text is not the page\u2019s');
	});

	test('target, paint and erase', async () => {
		await open('controls');
		assert.equal(await call('target'), null, 'nothing marked yet');
		await call('seek', { css: '#save' });
		const found = await call('target');
		assert.ok(found);
		assert.equal(Math.round(found.rect.width), 160);
		assert.equal(Math.round(found.rect.height), 48);
		const scale = found.viewport.devicePixelRatio;
		await call('paint');
		assertMarks(await screenshot(), found.rect, found.rect.x + found.rect.width / 2, scale);
		await call('erase');
		await call('erase');
		assert.equal(await call('exists', '[data-ci-marker]'), false);
		assert.equal(await browser.$('#save').getAttribute('style'), 'color: rgb(1, 2, 3)', 'its own style back');
		assert.ok(markersIn(await screenshot()).every((m) => m === null), 'no mark left on screen');
	});

	test('paint in a layer of its own draws the same marks, and a real cover over any of them still hides it', async () => {
		await open('controls');
		assert.equal(await call('seek', { css: '#save' }), 'found');
		const found = await call('target');
		assert.ok(found);
		const plain = await call('paint');
		const seen = markersIn(await screenshot());
		assert.deepEqual(await call('paint', false, true), plain, 'the same places');
		const fresh = markersIn(await screenshot());
		fresh.forEach((mark, i) => assert.ok(mark && seen[i] && Math.abs(mark.x - seen[i].x) <= 1 && Math.abs(mark.y - seen[i].y) <= 1, `mark ${i} where it was`));
		await call('erase');
		assert.equal(await call('exists', '[data-ci-marker]'), false);
		// A bar of the page's over the top, the middle or the foot mark, as over the control: hidden in the fresh layer too.
		for (const [i, down] of plain.entries()) {
			await browser.execute((y: number) => {
				const bar = Object.assign(document.createElement('div'), { id: 'mark-cover' });
				bar.style.cssText = `position:fixed;left:0;right:0;top:${y - 6}px;height:12px;background:#800;z-index:2147483647`;
				document.body.append(bar);
			}, down);
			await call('paint', false, true);
			assert.equal(markersIn(await screenshot())[i], null, `mark ${i} under the bar`);
			await call('erase');
			await browser.execute(() => document.getElementById('mark-cover')?.remove());
		}
	});

	test('paint draws its line with the marks where asked, down the window’s side, and erase takes it away', async () => {
		await open('controls');
		assert.equal(await call('seek', { css: '#save' }), 'found');
		const plain = await call('paint');
		assert.equal(look(await screenshot()).current, true, 'the marks say so');
		await call('erase');
		const untouched = await browser.execute(() => document.body.outerHTML);
		assert.deepEqual(await call('paint', false, false, true), plain, 'the marks in the same places');
		const found = await call('target');
		assert.ok(found);
		assertMarks(await screenshot(), found.rect, found.rect.x + found.rect.width / 2, found.viewport.devicePixelRatio);
		// The control hidden whole by a bar of the page's: the line alone says that the picture is of now.
		await browser.execute((r: { y: number; height: number }) => {
			const bar = Object.assign(document.createElement('div'), { id: 'mark-cover' });
			bar.style.cssText = `position:fixed;left:0;right:0;top:${r.y - 4}px;height:${r.height + 8}px;background:#800;z-index:2147483647`;
			document.body.append(bar);
		}, found.rect);
		const hidden = look(await screenshot());
		assert.ok(hidden.markers.kind === 'missing' && hidden.current, JSON.stringify(hidden));
		await browser.execute(() => document.getElementById('mark-cover')?.remove());
		await call('erase');
		assert.equal(await marksLeft(), 0);
		assert.equal(look(await screenshot()).current, false);
		assert.equal(await browser.execute(() => document.body.outerHTML), untouched);
	});

	test('panFrom gives a place whose touches the page leaves to the browser', async () => {
		await open('controls');
		const { width, height } = (await call('viewport')).visual;
		const as = (agent: string, laid: number) =>
			browser.execute(
				(agent, laid) => {
					Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => agent });
					Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => 5 });
					Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => laid });
				},
				agent,
				laid
			);
		// A page the app laid out wider than the phone shows, 569 px of which 450: a fault, and nothing to pan.
		await as('Mozilla/5.0 (Android 12; Mobile; rv:152.0) Gecko/152.0 Firefox/152.0', 569);
		assert.equal(await call('panFrom'), null);
		const desktop = 'Mozilla/5.0 (X11; Linux x86_64; rv:152.0) Gecko/20100101 Firefox/152.0';
		await as(desktop, 1000);
		assert.equal(await call('panFrom'), null, 'a width Firefox does not lay its desktop site out at');
		await as(desktop, 980);
		assert.deepEqual(await call('panFrom'), { x: width / 2, y: height / 2 });
		// The page's own in the middle: beside it. All of it its own: none.
		const own = (inset: string) =>
			browser.execute((inset: string) => {
				document.getElementById('own')?.remove();
				const box = Object.assign(document.createElement('div'), { id: 'own' });
				box.style.cssText = `position:fixed;inset:${inset};touch-action:pan-y`;
				document.body.append(box);
			}, inset);
		await own('0 40%');
		assert.deepEqual(await call('panFrom'), { x: width / 4, y: height / 2 });
		await own('0');
		assert.equal(await call('panFrom'), null);
	});

	test('erase takes every mark away; repaintOver leaves the page as it was, inside a dialog too', async () => {
		await open('controls');
		const page = () => browser.execute(() => document.body.outerHTML);
		assert.equal(await call('seek', { css: '#save' }), 'found');
		await call('paint');
		assert.equal(await marksLeft(), 4, 'the box and its three marks');
		await call('erase');
		assert.equal(await marksLeft(), 0);
		const untouched = await page();
		await call('repaintOver');
		assert.equal(await page(), untouched, 'no element of the page touched, none left behind');
		assert.equal(await marksLeft(), 0);
		// In an open dialog the box goes into the dialog, where the control is, and away again.
		await browser.execute(() => {
			const dialog = document.createElement('dialog');
			dialog.id = 'repaint-dialog';
			dialog.innerHTML = '<button id="in-dialog" type="button">Connetti</button>';
			document.body.append(dialog);
			dialog.showModal();
		});
		assert.equal(await call('seek', { css: '#in-dialog' }), 'found');
		const inDialog = await browser.execute(() => document.getElementById('repaint-dialog')!.outerHTML);
		await call('repaintOver');
		assert.equal(await browser.execute(() => document.getElementById('repaint-dialog')!.outerHTML), inDialog);
		// While it stands it lies over all of the control and of its layer: the window, or a moved dialog's own box
		// (fixed is relative to its padding box).
		for (const transform of ['none', 'translate(13px, 40px)']) {
			await browser.execute((moved) => {
				const dialog = document.getElementById('repaint-dialog')!;
				dialog.style.transform = moved as string;
				const w = window as unknown as { laid?: number[] };
				w.laid = undefined;
				new MutationObserver((records, observer) => {
					const box = records.flatMap((r) => [...r.addedNodes])[0] as HTMLElement | undefined;
					if (!box) return;
					observer.disconnect();
					const [b, c, d] = [box, document.getElementById('in-dialog')!, dialog].map((e) => e.getBoundingClientRect());
					const root = document.documentElement;
					const inside = { left: d.left + dialog.clientLeft, top: d.top + dialog.clientTop };
					const pad = { ...inside, right: inside.left + dialog.clientWidth, bottom: inside.top + dialog.clientHeight };
					const layer = dialog.style.transform === 'none' ? { left: 0, top: 0, right: root.clientWidth, bottom: root.clientHeight } : pad;
					// How far the box falls short of the control and of the layer, each side: none.
					w.laid = [b.left - c.left, b.top - c.top, c.right - b.right, c.bottom - b.bottom].map((n) => Math.max(0, n)).concat(
						[b.left - layer.left, b.top - layer.top, layer.right - b.right, layer.bottom - b.bottom].map((n) => Math.abs(n))
					);
				}).observe(dialog, { childList: true });
			}, transform);
			await call('repaintOver');
			const laid = await browser.execute(() => (window as unknown as { laid?: number[] }).laid);
			assert.ok(laid?.every((d) => Math.abs(d) < 1), `${transform}: ${laid}`);
		}
		await browser.execute(() => document.getElementById('repaint-dialog')!.remove());
	});

	test('fillWindow lays one colour over the whole window and leaves nothing behind', async () => {
		await open('controls');
		const page = () => browser.execute(() => document.body.outerHTML);
		const untouched = await page();
		await call('fillWindow', '#00ff00');
		const { data, width, height } = PNG.sync.read(await screenshot());
		const green = (x: number, y: number) => data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3).join() === '0,255,0';
		for (const [x, y] of [[2, 2], [width >> 1, height >> 1], [2, height - 3]]) assert.ok(green(x, y), `${x},${y}`);
		await call('fillWindow', null);
		assert.equal(await page(), untouched);
	});

	test('paint puts a field’s marks in its parent, over the field', async () => {
		await open('controls');
		assert.equal(await call('seek', { css: '#name' }), 'found');
		const field = await call('target');
		assert.ok(field);
		await call('paint');
		assert.equal(await call('exists', '#field > [data-ci-marker]'), true);
		assertMarks(await screenshot(), field.rect, field.rect.x + field.rect.width / 2, field.viewport.devicePixelRatio);
		await call('erase');
		assert.equal(await browser.$('#field').getAttribute('style'), null, 'no style attribute left behind');
	});

	test('a tall control under a fixed part of the page is marked in its free stretch, if that is at least 28 px', async () => {
		await open('controls');
		const place = (free: number) =>
			browser.execute((free: number) => {
				document.getElementById('tall-card')?.remove();
				document.getElementById('tall-cover')?.remove();
				const card = Object.assign(document.createElement('button'), { id: 'tall-card', textContent: 'Basi di Dati' });
				card.style.cssText = 'position:fixed;left:40px;top:40px;width:80px;height:200px;margin:0';
				// A round button and a bar fixed over all of the card but its top `free` px.
				const cover = Object.assign(document.createElement('div'), { id: 'tall-cover' });
				cover.style.cssText = `position:fixed;left:20px;top:${40 + free}px;width:200px;height:${200 - free + 20}px;background:#800;z-index:5`;
				document.body.append(card, cover);
			}, free);
		await place(60);
		assert.equal(await call('seek', { css: '#tall-card' }), 'found');
		const downs = await call('paint');
		for (const down of downs) assert.ok(down >= 40 && down <= 100, `a mark at ${down} px, outside the free 40-100`);
		assert.equal(await call('aimed'), null, 'the page agrees a press in the free stretch meets the card');
		assert.ok(markersIn(await screenshot()).every((m) => m !== null), 'the screen shows the whole set');
		await call('erase');
		// A bar that comes over the point to be pressed after the marks were drawn is met there: the press goes
		// where the middle mark was, not into a stretch that is free by then. With 140 px free, a bar over the
		// middle leaves free stretches of more than 28 px on both sides of it.
		await place(140);
		assert.equal(await call('seek', { css: '#tall-card' }), 'found');
		const wide = await call('paint');
		await call('erase');
		const middle = wide[1]!;
		await browser.execute((y: number) => {
			const bar = Object.assign(document.createElement('div'), { id: 'tall-bar' });
			bar.style.cssText = `position:fixed;left:0;right:0;top:${y - 15}px;height:30px;background:#080;z-index:6`;
			document.body.append(bar);
		}, middle);
		const said = String(await call('aimed'));
		assert.ok(said.startsWith('div'), 'the bar over the drawn point takes the press: ' + said);
		// The point, the column and the box come with it, and what lies there top down, the bar first.
		assert.match(said, /^div "" \(point \d+,\d+; the control .*; column 0\.5, the control's box \d+,\d+,\d+,\d+; there: div "" \(pe auto\) > /);
		await browser.execute(() => document.getElementById('tall-bar')?.remove());
		// Free for 16 px only: less than a finger. The marks stay where they were, and the screen shows the card covered.
		await place(16);
		assert.equal(await call('seek', { css: '#tall-card' }), 'found');
		await call('paint');
		assert.ok(markersIn(await screenshot()).some((m) => m === null), 'a mark under the cover');
		await call('erase');
	});

	test('paint marks a control in the band of the window the screen showed, and one covered there stays covered', async () => {
		await open('band');
		// The page shows from 0 to 140 px only (iOS 15's keys, whose part the page places wrong):
		// the marks go in the part of the control above 140, where the screen shows them whole.
		assert.equal(await call('seek', { css: '#half' }), 'found');
		const downs = await call('paint', [0, 140]);
		assert.equal(downs.length, 3);
		for (const down of downs) assert.ok(down >= 100 && down <= 140, `a mark at ${down} px, outside 100-140`);
		const marks = markersIn(await screenshot());
		marks.forEach((mark, i) => assert.ok(mark && Math.abs(mark.y - downs[i]!) <= 1, `mark ${i} drawn where paint says`));
		assert.equal(await call('aimed'), null, 'the page agrees a press there meets the control');
		await call('erase');
		// Without the band, a mark falls under the keys: the screen shows no whole set.
		await call('paint');
		assert.ok(markersIn(await screenshot()).some((mark) => mark === null), 'a mark hidden under the keys');
		await call('erase');
		// Covered inside the band by a bar of the page: still covered, whatever the band.
		assert.equal(await call('seek', { css: '#covered' }), 'found');
		await call('paint', [0, 600]);
		assert.ok(markersIn(await screenshot()).every((mark) => mark === null), 'no mark shows over the bar');
		assert.ok((await call('aimed'))?.startsWith('div'), 'the page says the bar takes the press');
		await call('erase');
	});

	test('paint marks a control of a modal dialog on it, whatever part of the window the page’s own box covers', async () => {
		await open('short-body');
		assert.equal(await call('seek', { css: '#low' }), 'found');
		const low = await call('target');
		assert.ok(low);
		assert.ok(low.viewport.scrollY > 0, 'the page behind is scrolled, its box ending above the control');
		await call('paint');
		assertMarks(await screenshot(), low.rect, low.rect.x + low.rect.width / 2, low.viewport.devicePixelRatio);
		assert.equal(await call('aimed'), null, 'the page agrees a press there meets the control');
		await call('erase');
	});

	test('paint marks a tall card around the middle of what shows', async () => {
		await open('controls');
		await call('seek', { css: '#card' });
		const card = await call('target');
		assert.ok(card);
		await call('paint');
		const marks = markersIn(await screenshot());
		const middle = card.rect.y + card.rect.height / 2;
		for (const mark of marks) assert.ok(mark && Math.abs(mark.y - middle) <= 30, 'near the middle');
		await call('erase');
	});

	test('a control in the full-screen element is marked on itself, not clipped by the page behind it', async () => {
		await open('bars');
		await browser.execute(() => {
			// The page behind: a box that clips, 80 px high at the top, holding the player.
			const behind = Object.assign(document.createElement('div'), { id: 'fs-behind' });
			behind.style.cssText = 'position:relative;height:80px;overflow:hidden';
			const stage = Object.assign(document.createElement('div'), { id: 'fs-stage' });
			stage.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;overflow:hidden;background:#123;z-index:9';
			stage.innerHTML = '<button id="fs-exit" style="position:absolute;right:12px;bottom:8px;width:40px;height:40px;margin:0">x</button>';
			behind.append(stage);
			document.body.append(behind);
			// What the browser says while the stage is shown in full screen (a real one needs a person's gesture).
			Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.getElementById('fs-stage') });
		});
		try {
			assert.equal(await call('seek', { css: '#fs-exit' }), 'found');
			const downs = await call('paint');
			const box = await browser.execute(() => document.getElementById('fs-exit')!.getBoundingClientRect().toJSON() as DOMRect);
			for (const down of downs) assert.ok(down >= box.top && down <= box.bottom, `a mark at ${down} px, off the button at ${box.top}-${box.bottom}`);
			assert.ok(markersIn(await screenshot()).every((m) => m !== null), 'all three marks on screen');
			await call('erase');
			assert.equal(await call('aimed'), null, 'the page agrees a press there meets the button');
		} finally {
			await browser.execute(() => {
				delete (document as { fullscreenElement?: unknown }).fullscreenElement;
				document.getElementById('fs-behind')?.remove();
			});
		}
	});

	test('the placing marks show where the page is, over a modal dialog too, and go with erase', async () => {
		await open('drawn', {}, '?case=sheet');
		const ratio = await browser.execute(() => devicePixelRatio);
		const check = async (what: string) => {
			const at = await call('placeMarks');
			const seen = markersIn(await screenshot());
			assert.equal(at.length, 3);
			at.forEach((p, i) => {
				const mark = seen[i];
				assert.ok(mark, `${what}: marker ${MARKERS[i]} drawn`);
				assert.ok(Math.abs(mark.x / ratio - p.x) <= 1 && Math.abs(mark.y / ratio - p.y) <= 1, `${what}: marker ${i} at ${mark.x / ratio},${mark.y / ratio}, not ${p.x},${p.y}`);
			});
			await call('erase');
			assert.ok(markersIn(await screenshot()).every((m) => m === null), `${what}: no mark left on screen`);
			// Nothing of them left in the page for what comes next: no element, no popover open.
			const left = await browser.execute(() => [document.querySelectorAll('[data-ci-marker]').length, document.querySelectorAll('[popover]').length]);
			assert.deepEqual(left, [0, 0], `${what}: marks left in the page`);
		};
		await check('the page');
		// A modal dialog over the whole window, opened after the page: the marks still show over it.
		await browser.execute(() => {
			const d = document.createElement('dialog');
			d.style.cssText = 'width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#fff';
			d.textContent = 'A sheet over everything';
			document.body.appendChild(d);
			d.showModal();
		});
		await check('a modal dialog');
		// Without popovers of the browser's own (Safari before 17, where the app's polyfill gives a showPopover
		// whose popovers stand under a modal dialog) the marks go in the modal dialog: a sheet over the lower
		// part of the window, moved into place by a transform (so it holds what is fixed in it) and clipping
		// what lies outside it, as the app's sheets on iOS 15.5 (paint trial, elearning/5101/content?folder=510113).
		await browser.execute(() => {
			document.querySelector('dialog')?.remove();
			(HTMLElement.prototype as { showPopover?: unknown }).showPopover = function (this: HTMLElement) {
				this.style.zIndex = '2147483647';
			};
			const supports = CSS.supports.bind(CSS);
			CSS.supports = ((...args: [string, string?]) => (args[0] === 'selector(:popover-open)' ? false : supports(...(args as [string])))) as typeof CSS.supports;
			const d = document.createElement('dialog');
			d.style.cssText = 'position:fixed;inset:auto 0 0 0;width:100vw;height:60vh;max-width:none;max-height:none;margin:0;padding:0;border:0;overflow:hidden;transform:translateY(0);background:#222;color:#fff';
			d.textContent = 'A sheet over the lower part';
			document.body.appendChild(d);
			d.showModal();
		});
		await check('a sheet without popovers');
	});

	test('onePlace puts together a page Firefox draws in one place and tells of in another, and no page with a keyboard or enlarged', async () => {
		await open('sticky');
		const stands = (pageTop: number, height = 0, width = 0) =>
			browser.execute(
				(pageTop: number, height: number, width: number) => {
					scrollTo(0, 93);
					const v = window.visualViewport!;
					Object.defineProperties(v, {
						pageTop: { configurable: true, get: () => pageTop },
						height: { configurable: true, get: () => innerHeight - height },
						width: { configurable: true, get: () => innerWidth - width }
					});
				},
				pageTop,
				height,
				width
			);
		const place = () => browser.execute(() => Math.round(scrollY));
		await stands(173);
		assert.deepEqual([await call('onePlace'), await place()], browserName === 'firefox' ? [{ scrollY: 93, pageTop: 173 }, 173] : [null, 93]);
		for (const [what, ...part] of [['the keyboard up', 173, 300], ['enlarged', 173, 0, 200], ['one place', 93]] as [string, number, number?, number?][]) {
			await stands(...part);
			assert.deepEqual([await call('onePlace'), await place()], [null, 93], what);
		}
	});

	test('onePlaceStill waits until Firefox has corrected a scroll to the page\'s end, and nowhere else', async () => {
		await open('sticky');
		// The end as a script reaches it, and the browser's own correction a moment later.
		const scrolled = (back: number, top?: number) =>
			browser.execute(
				(back: number, top?: number) => {
					scrollTo(0, top ?? document.documentElement.scrollHeight);
					const from = Math.round(scrollY);
					setTimeout(() => scrollTo(0, from - back), 200);
					return from;
				},
				back,
				top
			);
		const from = await scrolled(57);
		const went = await call('onePlaceStill');
		if (browserName !== 'firefox') assert.equal(went, null);
		else {
			assert.deepEqual([went?.from, went?.to, went?.still], [from, from - 57, true]);
			assert.ok(went!.ms > 0 && went!.ms < 2000, `${went!.ms} ms`);
		}
		await browser.pause(300);
		await scrolled(0);
		assert.equal(await call('onePlaceStill'), null, 'the end, and it stays');
		await scrolled(0, 20);
		assert.equal(await call('onePlaceStill'), null, 'not at the end');
	});

	test('paint marks a control cut by the window\u2019s edge within what shows', async () => {
		await open('controls');
		assert.equal(await call('seek', { css: '#cut' }), 'found');
		const cut = await call('target');
		assert.ok(cut);
		const edge = cut.viewport.visual.offsetTop + cut.viewport.visual.height;
		assert.ok(cut.rect.y + cut.rect.height > edge, 'its middle reachable, so not scrolled');
		await call('paint');
		const scale = cut.viewport.devicePixelRatio;
		const marks = markersIn(await screenshot());
		marks.forEach((mark, i) => assert.ok(mark && mark.y / scale < edge, `marker ${i} drawn above the edge`));
		assert.ok(marks[0]!.y < marks[1]!.y && marks[1]!.y < marks[2]!.y);
		await call('erase');
	});

	test('a control taller than the room the window leaves is taken around its middle, never pressed outside it', async () => {
		await open('checks');
		await browser.execute(() => {
			const tall = Object.assign(document.createElement('button'), { id: 'tall', textContent: 'Lunga' });
			tall.style.cssText = `position:absolute;left:20px;top:${innerHeight - 100}px;width:300px;height:${innerHeight * 2}px`;
			const room = document.createElement('div');
			room.style.cssText = `position:absolute;left:0;top:0;width:1px;height:${innerHeight * 4}px`;
			document.body.append(room, tall);
			scrollTo(0, 0);
		});
		assert.equal(await call('seek', { css: '#tall' }), 'found');
		const t = (await call('target'))!;
		const middle = t.rect.y + t.rect.height / 2;
		assert.ok(middle > 0 && middle < t.viewport.innerHeight, `its middle in the window: ${JSON.stringify(t.rect)}`);
		await call('paint');
		const scale = t.viewport.devicePixelRatio;
		const marks = markersIn(await screenshot());
		marks.forEach((mark, i) => assert.ok(mark && mark.y / scale > 0 && mark.y / scale < t.viewport.innerHeight, `marker ${i} in the window`));
		await call('erase');
		assert.equal(await call('aimed'), null);
	});

	test('a control a few pixels of whose edge are under a bar is scrolled clear: its mark there would be cut', async () => {
		await open('bars');
		const place = (top: number) =>
			browser.execute((top) => {
				scrollBy(0, document.querySelector('#good')!.getBoundingClientRect().top - top);
				return document.querySelector('#good')!.getBoundingClientRect().top;
			}, top);
		// The bar is 80 px high; the upper mark's middle is 4 px in, and 6 px high.
		await place(77);
		assert.equal(await call('seek', { css: '#good' }), 'found');
		assert.ok((await call('target'))!.rect.y >= 80, 'clear of the bar');
		const stands = await place(80);
		assert.equal(await call('seek', { css: '#good' }), 'found');
		assert.equal((await call('target'))!.rect.y, stands, 'one right below the bar stays where it is');
	});

	test('aimed gives the figures when the visible part the browser reports runs past the window', async () => {
		await open('checks');
		await browser.execute(() => {
			const button = Object.assign(document.createElement('button'), { id: 'low', textContent: 'Accedi' });
			// Half below the window's bottom edge, where nothing takes a press.
			button.style.cssText = `position:fixed;left:20px;top:${innerHeight - 30}px;height:60px;width:200px`;
			document.body.append(button);
		});
		assert.equal(await call('seek', { css: '#low' }), 'found');
		assert.equal(await call('aimed'), null, 'pressed in the half the window shows');
		// As Firefox on Android once reported it, the keyboard just gone: the visible part from 10 px
		// above the window's bottom edge down past it (android-34-phone-firefox-2).
		const sized = await browser.execute(() => {
			const kept = Object.getOwnPropertyDescriptor(globalThis, 'visualViewport');
			Object.assign(globalThis, { ciKeptViewport: kept });
			const reported = { offsetLeft: 0, offsetTop: innerHeight - 10, pageLeft: 0, pageTop: innerHeight - 10, width: innerWidth, height: 300, scale: 1 };
			Object.defineProperty(globalThis, 'visualViewport', { configurable: true, value: reported });
			return { width: innerWidth, height: innerHeight };
		});
		try {
			const said = String(await call('aimed'));
			const { width, height } = sized;
			assert.equal(
				said,
				`nothing (outside the window: point 120,${height + 10}; the control ${height - 30} to ${height + 30}; ` +
					`the window ${width}x${height}; the visible part ${width}x300 at 0,${height - 10} (page top ${height - 10}); scrolled 0)`
			);
		} finally {
			await browser.execute(() => {
				const kept = (globalThis as { ciKeptViewport?: PropertyDescriptor }).ciKeptViewport;
				if (kept) Object.defineProperty(globalThis, 'visualViewport', kept);
				else delete (globalThis as { visualViewport?: unknown }).visualViewport;
			});
		}
	});

	test('paint marks the column of a card a floating button leaves free; aimed says who takes the tap', async () => {
		await open('checks');
		await browser.execute(() => {
			const card = Object.assign(document.createElement('button'), { id: 'card', textContent: 'Basi di Dati' });
			card.style.cssText = 'position:fixed;left:20px;top:100px;width:300px;height:100px';
			// Over the card's middle column, as "Vedi calendari" is over the calendar's first event.
			const fab = Object.assign(document.createElement('div'), { id: 'fab' });
			fab.style.cssText = 'position:fixed;left:140px;top:90px;width:60px;height:120px;background:#a00;z-index:5';
			document.body.append(card, fab);
		});
		assert.equal(await call('seek', { css: '#card' }), 'found');
		await call('paint');
		const column = await browser.execute(() => document.querySelector('#card')!.getAttribute('data-ci-column'));
		assert.equal(column, '0.25', 'the first free column, a quarter in');
		const scale = (await call('target'))!.viewport.devicePixelRatio;
		const marks = markersIn(await screenshot());
		marks.forEach((mark, i) => assert.ok(mark && mark.x / scale < 140, `marker ${i} drawn left of the button: ${JSON.stringify(mark)}`));
		await call('erase');
		assert.equal(await call('aimed'), null);
		// Covered all across: no column is free, and the page names what takes the tap.
		await browser.execute(() => {
			const fab = document.querySelector<HTMLElement>('#fab')!;
			fab.style.left = '0px';
			fab.style.width = '400px';
		});
		assert.equal(await call('seek', { css: '#card' }), 'found', 'shown, so found: covered is for the press to say');
		await call('paint');
		await call('erase');
		assert.match(String(await call('aimed')), /^div/, 'the covering element, named');
	});
});
