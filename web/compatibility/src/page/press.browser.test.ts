// What a press brings (press.ts), and where the page goes after it (history.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { browser, call, inBrowsers, open } from './fixtures/inBrowsers.ts';

inBrowsers(() => {
	test('pressArm says where a click went that is not the marked control: the page moved under the finger', async () => {
		await open('controls');
		assert.equal(await call('seek', { css: '#save' }), 'found');
		// On the control: nothing to say.
		await call('pressArm');
		await browser.execute(() => document.querySelector<HTMLElement>('#save')!.click());
		assert.equal((await call('pressSeen'))?.away, null);
		// Where the finger came down: on the control, or on a layer laid over it (iOS 26's lost first tap is
		// made again only for the former, devices/ios/firstTap.ts).
		const down = (css: string) =>
			browser.execute((css) => {
				const at = document.querySelector<HTMLElement>('#save')!.getBoundingClientRect();
				const point = { bubbles: true, clientX: at.left + at.width / 2, clientY: at.top + at.height / 2 };
				document.querySelector(css)!.dispatchEvent(new PointerEvent('pointerdown', point));
			}, css);
		await call('pressArm');
		await down('#save');
		assert.equal((await call('pressSeen'))?.downOnControl, true);
		await browser.execute(() => document.body.append(Object.assign(document.createElement('div'), { id: 'over-save', className: 'backdrop' })));
		await call('pressArm');
		await down('#over-save');
		assert.equal((await call('pressSeen'))?.downOnControl, false);
		await browser.execute(() => document.querySelector('#over-save')!.remove());
		// On a paragraph where the control stood a moment before (Firefox 122, CI run 51915312630).
		await call('pressArm');
		await browser.execute(() => {
			const text = Object.assign(document.createElement('p'), { id: 'moved-under', textContent: 'Accedi direttamente su UniMiB' });
			document.body.append(text);
			text.click();
		});
		const seen = await call('pressSeen');
		assert.match(seen?.away ?? '', /^p "Accedi direttamente su UniMiB"/, JSON.stringify(seen));
		assert.match(seen?.click ?? '', /^p /);
		// How long the page had stood still when the press was armed, and a scroll after it: moved under the finger.
		await browser.execute(() => {
			document.body.style.minHeight = '300vh';
			scrollTo(0, 40);
		});
		await browser.pause(700);
		const rested = await call('sinceScroll');
		assert.ok(rested !== null && rested >= 500, 'no scroll for the pause: ' + rested);
		await call('pressArm');
		await browser.execute(() => scrollTo(0, 0));
		await browser.pause(200);
		const since = await call('sinceScroll');
		assert.ok(since !== null && since < rested, 'the scroll after it is the last: ' + since);
		const moved = await call('pressSeen');
		assert.ok((moved?.stillFor ?? 0) >= 500, 'still for the pause before the press: ' + JSON.stringify(moved));
		assert.ok(moved?.movedAfter !== null && (moved?.movedAfter ?? -1) >= 0, 'the scroll after it is seen: ' + JSON.stringify(moved));
		await browser.execute(() => {
			document.body.style.minHeight = '';
			scrollTo(0, 0);
		});
		// The app's own clicks inside a good press: a button that clicks a hidden file input, judged by the first.
		await browser.execute(() => {
			const box = Object.assign(document.createElement('div'), { id: 'own-clicks' });
			box.innerHTML =
				'<button id="attach" style="height:40px">Allega</button><input id="file" type="file" hidden>' +
				'<label id="agree" style="display:block;height:40px"><input id="agree-box" type="checkbox"> Accetto</label>' +
				'<div id="press-card" style="padding:30px;background:#eee"><button id="in-card" style="height:40px">Apri</button></div>';
			document.body.append(box);
			document.getElementById('attach')!.addEventListener('click', () => (document.getElementById('file') as HTMLInputElement).click());
		});
		assert.equal(await call('seek', { css: '#attach' }), 'found');
		await call('pressArm');
		await browser.execute(() => document.getElementById('attach')!.click());
		assert.equal((await call('pressSeen'))?.away, null, 'the file input the button clicks is the app\'s, not the finger\'s');
		// A label that is the control: the browser clicks its box after it.
		assert.equal(await call('seek', { css: '#agree' }), 'found');
		await call('pressArm');
		await browser.execute(() => document.getElementById('agree')!.click());
		assert.equal((await call('pressSeen'))?.away, null, 'the label pressed, its box clicked by the browser');
		// A finger on the card that holds the button, beside the button: the page moved to a gap. And on main.
		assert.equal(await call('seek', { css: '#in-card' }), 'found');
		for (const css of ['#press-card', 'main, body']) {
			await call('pressArm');
			await browser.execute((sel: string) => {
				const around = document.querySelector(sel)!;
				const button = document.getElementById('in-card')!.getBoundingClientRect();
				around.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: button.left + 2, clientY: button.top - 10 }));
			}, css);
			const beside = await call('pressSeen');
			assert.match(beside?.away ?? '', css === '#press-card' ? /^div/ : /^(main|body)/, `a click on ${css} beside the button: ${JSON.stringify(beside)}`);
		}
		// The same box, clicked where the button is drawn: the button's.
		await call('pressArm');
		await browser.execute(() => {
			const button = document.getElementById('in-card')!.getBoundingClientRect();
			document.getElementById('press-card')!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: button.left + 5, clientY: button.top + 5 }));
		});
		assert.equal((await call('pressSeen'))?.away, null, 'the card clicked at a point of the button');
		// Armed before the seek, as the desktop once did: the control marked after the arm is the one judged.
		assert.equal(await call('seek', { css: '#attach' }), 'found');
		await call('pressArm');
		assert.equal(await call('seek', { css: '#in-card' }), 'found');
		await browser.execute(() => document.getElementById('in-card')!.click());
		assert.equal((await call('pressSeen'))?.away, null, 'the control marked when the click came');
		// No control marked any more: nothing to judge by.
		await call('seek', { css: '#nothing-like-this' });
		await call('pressArm');
		await browser.execute(() => document.getElementById('moved-under')!.click());
		assert.equal((await call('pressSeen'))?.away, null);
	});

	test('pressSeen tells a mouseup before the finger\u2019s lift, and whether anything of the page changed since', async () => {
		await open('controls');
		const doc = await call('pressArm');
		// As Safari gave it with no click after (three presses in CI): down, the mouse's down and up, then the lift.
		await browser.execute(() => {
			const button = document.querySelector('#save')!;
			button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
			button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
			button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
			button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		});
		let seen = await call('pressSeen');
		assert.deepEqual([seen?.doc, seen?.mouseBeforeUp, seen?.changedSinceMouseUp, seen?.click], [doc, true, false, null]);
		// Anything of the page that changes after: a node, an attribute, a text, a scroll.
		for (const change of ['node', 'attribute', 'text', 'scroll'] as const) {
			await call('pressArm');
			await browser.execute(() => {
				const button = document.querySelector('#save')!;
				button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
				button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
				button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
			});
			assert.equal((await call('pressSeen'))?.changedSinceMouseUp, false, change + ': nothing yet');
			await browser.execute((what: string) => {
				const button = document.querySelector('#save')!;
				if (what === 'node') document.body.append(document.createElement('span'));
				if (what === 'attribute') button.setAttribute('data-busy', '');
				if (what === 'text') {
					const text = [...button.childNodes].find((n) => n.nodeType === Node.TEXT_NODE) as Text | undefined;
					if (text) text.data += ' ';
					else button.textContent += ' ';
				}
				if (what === 'scroll') {
					document.body.style.minHeight = '300vh';
					scrollBy(0, 40);
				}
			}, change);
			await browser.pause(100);
			seen = await call('pressSeen');
			assert.equal(seen?.changedSinceMouseUp, true, change);
			assert.match(seen?.change ?? '', { node: /^body.*: span put in$/, attribute: /Save.*: its data-busy$/, text: /Save.*: (its text|#text put in)/, scroll: /style$|^a scroll$/ }[change], change);
		}
		// What changed before the mouseup, in its very task, is none; the change named is the one after it.
		await call('pressArm');
		await browser.execute(() => {
			const button = document.querySelector('#save')!;
			button.setAttribute('data-before', '');
			button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
			button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
			button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
		});
		seen = await call('pressSeen');
		assert.deepEqual([seen?.changedSinceMouseUp, seen?.change], [false, undefined]);
		await browser.execute(() => document.querySelector('#save')!.setAttribute('data-after', ''));
		await browser.pause(100);
		assert.match((await call('pressSeen'))?.change ?? '', /: its data-after$/);
		// A file the page starts to load ahead is none; a style sheet is.
		for (const rel of ['modulepreload', 'stylesheet']) {
			await call('pressArm');
			await browser.execute((rel: string) => {
				const button = document.querySelector('#save')!;
				button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
				button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
				button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
				document.head.append(Object.assign(document.createElement('link'), { rel, href: 'data:text/javascript,' }));
			}, rel);
			await browser.pause(100);
			assert.equal((await call('pressSeen'))?.changedSinceMouseUp, rel === 'stylesheet', rel);
		}
		// Put in and taken out at once, as the app measures its text size after each touch: nothing of it is left.
		for (const at of ['head', 'body', 'moved', 'own'] as const) {
			await call('pressArm');
			await browser.execute(() => {
				const button = document.querySelector('#save')!;
				button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
				button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
				button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
			});
			await browser.execute((where: string) => {
				// The page's own element, moved and then taken out: the page lost it.
				const own = where === 'own' ? document.querySelector('#save')! : null;
				const probe = own ?? document.createElement('div');
				if (own) Object.assign(window, { taken: own });
				const parent = where === 'head' ? document.head : document.body;
				parent.appendChild(probe);
				probe.getBoundingClientRect();
				parent.removeChild(probe);
				// One that stays counts, wherever it stood in between.
				if (where === 'moved') document.head.appendChild(probe);
			}, at);
			await browser.pause(100);
			assert.equal((await call('pressSeen'))?.changedSinceMouseUp, at === 'moved' || at === 'own', at);
			await browser.execute(() => void document.body.append(...[(window as { taken?: Element }).taken ?? []].flat()));
		}
		// The usual order, the mouse's events after the lift: no such sign.
		await call('pressArm');
		await browser.execute(() => {
			const button = document.querySelector('#save')!;
			for (const type of ['pointerdown', 'pointerup']) button.dispatchEvent(new PointerEvent(type, { bubbles: true }));
			for (const type of ['mousedown', 'mouseup']) button.dispatchEvent(new MouseEvent(type, { bubbles: true }));
		});
		seen = await call('pressSeen');
		assert.deepEqual([seen?.mouseBeforeUp, seen?.changedSinceMouseUp], [false, undefined]);
	});

	test('pressArm counts what a press brings, a click that comes late too, a frame\u2019s as well', async () => {
		await open('controls');
		const doc = await call('pressArm');
		const armed = await call('pressSeen');
		assert.deepEqual(
			{ ...armed, held: 0, stillFor: 0 },
			{ doc, down: null, downOnControl: null, up: null, cancelled: false, click: null, away: null, stillFor: 0, movedAfter: null, twoPlaces: null, prevented: false, mouseBeforeUp: false, heldFor: null, mouse: false, held: 0 }
		);
		assert.equal(typeof armed?.held, 'number', 'how long the thread was held, measured');
		// The finger down and up, the click not yet: as Firefox gives it, after the next step could scroll.
		await browser.execute(() => {
			const button = document.querySelector('#save')!;
			for (const type of ['pointerdown', 'pointerup']) button.dispatchEvent(new PointerEvent(type, { bubbles: true }));
		});
		let seen = await call('pressSeen');
		assert.match(seen?.down ?? '', /Save/);
		assert.match(seen?.up ?? '', /Save/);
		assert.equal(seen?.click, null, 'no click yet');
		assert.equal(typeof seen?.heldFor, 'number', 'how long the finger was down, measured');
		assert.equal(seen?.mouse, false, 'no mouse event yet');
		await browser.execute(() => document.querySelector('#save')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
		assert.equal((await call('pressSeen'))?.mouse, true);
		await browser.execute(() => document.querySelector<HTMLElement>('#save')!.click());
		seen = await call('pressSeen');
		assert.match(seen?.click ?? '', /Save/, 'the late click counted');
		// A press the browser cancelled; one whose touch the page kept from clicking.
		await call('pressArm');
		await browser.execute(() => document.querySelector('#save')!.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })));
		assert.equal((await call('pressSeen'))?.cancelled, true);
		await call('pressArm');
		await browser.execute(() => {
			const button = document.querySelector('#save')!;
			button.addEventListener('touchend', (event) => event.preventDefault(), { once: true });
			button.dispatchEvent(new Event('touchend', { bubbles: true, cancelable: true }));
		});
		assert.equal((await call('pressSeen'))?.prevented, true);
		// A real click through the driver.
		await call('pressArm');
		await browser.$('#save').click();
		assert.match((await call('pressSeen'))?.click ?? '', /Save/);
		// The app's own listener on the window, in the capture phase, that stops the click (a tap beside
		// an open menu, the turned phone's cover): registered after the bundle's, it cannot keep it from us.
		await browser.execute(() =>
			addEventListener('click', (event) => event.stopImmediatePropagation(), { capture: true, once: true })
		);
		await call('pressArm');
		await browser.$('#save').click();
		assert.match((await call('pressSeen'))?.click ?? '', /Save/, 'heard before the app stopped it');
		// A button in a same-origin frame with no scripts of its own (a mirrored sign-in page).
		await open('frames');
		await call('pressArm');
		await browser.execute(() => {
			const frame = document.querySelector<HTMLIFrameElement>('#mirror')!;
			frame.contentDocument!.querySelector<HTMLElement>('#inner')!.click();
		});
		assert.match((await call('pressSeen'))?.click ?? '', /Accedi/, 'the frame\u2019s click counted');
		// A page given back by Back, from the back/forward cache where the browser keeps it: its old count
		// is armed anew and hears the click, under the id it had (a page loaded again has a new one).
		await open('controls');
		const before = await call('pressArm');
		await browser.execute(() => {
			addEventListener('pageshow', (event) => ((window as Window & { __restored?: boolean }).__restored = event.persisted));
		});
		await open('clean');
		await browser.back();
		await browser.waitUntil(async () => (await browser.getUrl()).includes('/controls.html'), { timeout: 10000 });
		const restored = await browser.execute(() => (window as Window & { __restored?: boolean }).__restored === true);
		const again = await call('pressArm');
		assert.equal(again === before, restored, restored ? 'restored: the same id' : 'loaded again: a new id');
		await browser.$('#save').click();
		const after = await call('pressSeen');
		assert.equal(after?.doc, again);
		assert.match(after?.click ?? '', /Save/, `the click counted on the page ${restored ? 'restored' : 'loaded again'}`);
	});

	test('addresses keeps a path the page left by itself, from `keep` to `drop` only', async () => {
		await open('controls');
		const stand = (path: string) => browser.execute((to) => history.replaceState({}, '', to), path).then(() => delay(500));
		await stand('/before');
		assert.deepEqual(await call('addresses', 'keep'), ['/before']);
		await stand('/email');
		await stand('/bookings');
		assert.deepEqual(await call('addresses', 'read'), ['/before', '/email', '/bookings']);
		assert.deepEqual(await call('addresses', 'drop'), []);
		await stand('/later');
		await stand('/last');
		assert.deepEqual(await call('addresses', 'read'), ['/last'], 'nothing is kept once dropped');
	});

	test('historyMoves tells the app\u2019s own history.back from a Back of the browser\u2019s', async () => {
		await open('controls');
		await browser.execute(() => {
			history.pushState({}, '', '#one');
			history.pushState({}, '', '#two');
		});
		const before = await call('historyMoves');
		// The app going back itself, as a dialog closing by Back does.
		await browser.execute(() => history.back());
		await browser.waitUntil(async () => (await call('historyMoves')).own > before.own, { timeout: 5000 });
		assert.equal((await call('historyMoves')).outside, before.outside, 'not the browser\u2019s Back');
		// A popstate with no call of the app's before it, as the browser's Back gives (geckodriver's own
		// back() waits for a load that a same-document entry never makes: the event is given instead).
		await new Promise((resolve) => setTimeout(resolve, 1100));
		await browser.execute(() => dispatchEvent(new PopStateEvent('popstate', { state: null })));
		assert.equal((await call('historyMoves')).outside, before.outside + 1);
		assert.equal((await call('historyMoves')).own, before.own + 1);
	});
});
