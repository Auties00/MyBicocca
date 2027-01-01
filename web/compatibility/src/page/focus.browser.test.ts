// Where the focus goes, and the ring that shows it (focus.ts, obscured.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walkDialog } from '../suite/focusWalk.ts';
import { browser, browserName, call, inBrowsers, open } from './fixtures/inBrowsers.ts';

inBrowsers(() => {
	test('the focus moves into a layer, stays inside, and returns to its opener', async () => {
		await open('checks');
		assert.equal(await call('seek', { css: '#opener' }), 'found');
		assert.equal(await call('markOpener'), true);
		await browser.$('[data-ci-target]').click();
		await browser.waitUntil(async () => (await call('layer')) === 'dialog');
		let focus = await call('focusState');
		assert.equal(focus.layer, 'dialog');
		assert.equal(focus.inside, true, 'focus moved in');
		assert.equal(focus.stops, 2);
		for (let i = 0; i < focus.stops; i++) {
			await browser.keys('Tab');
			focus = await call('focusState');
			assert.equal(focus.inside, true, 'Tab stays inside');
		}
		assert.equal(focus.ring.visible, true, focus.ring.how);
		await browser.keys('Escape');
		await browser.waitUntil(async () => (await call('layer')) === null);
		focus = await call('focusState');
		assert.equal(focus.opener, true, 'back on the opener: ' + focus.active);
	});

	test('the keyboard walk around a dialog: round inside both ways, every stop reached, never out', async () => {
		const walk = async (which: string) => {
			await open('walk');
			await browser.$(`#open-${which}`).click();
			await browser.waitUntil(async () => (await call('layer')) === 'dialog');
			// Shift+Tab as the desktop device sends it (devices/desktop/input.ts `chord`): Shift held down.
			const shiftTab = async () => {
				await browser.performActions([
					{
						type: 'key',
						id: 'keyboard',
						actions: [
							{ type: 'keyDown', value: '\uE008' },
							{ type: 'keyDown', value: '\uE004' },
							{ type: 'keyUp', value: '\uE004' },
							{ type: 'keyUp', value: '\uE008' }
						]
					}
				]);
				await browser.releaseActions();
			};
			const walker = {
				key: (key: 'Tab' | 'Shift+Tab') => (key === 'Tab' ? browser.keys('Tab') : shiftTab()),
				focus: () => call('focusState')
			};
			const walked = await walkDialog(walker, await call('focusState'));
			// A dialog Tab leaves takes the focus into the browser's own interface, where WebDriver's
			// keys, clicks and new documents never fetch it: switching to the window again does (the
			// desktop reset does the same between scenarios). Left there, every later test's page had
			// no focus (Firefox: from this test to the end of the run). Chrome 160 and later take it
			// back only by DevTools' bringToFront, as the desktop reset asks them too.
			if (!walked.inside) {
				await browser.switchToWindow(await browser.getWindowHandle());
				if (browserName !== 'firefox') await browser.sendCommandAndGetResult('Page.bringToFront', {});
			}
			return walked;
		};
		const good = await walk('good');
		assert.deepEqual(good.problems, [], 'the good dialog');
		assert.equal(good.inside, true, 'the good dialog ends inside');
		const early = await walk('early');
		assert.match(early.problems.join(' | '), /^Tab left the dialog for .*, in the page behind it, from button[^,|]*Terzo/, 'the dialog Tab leaves for the page behind');
		const unreachable = await walk('unreachable');
		assert.deepEqual(unreachable.problems.length, 1, unreachable.problems.join(' | '));
		assert.match(unreachable.problems[0]!, /^Tab went round the dialog without reaching: button "Nascosto"$/, 'the dialog with a control Tab never reaches');
		const leaky = await walk('leaky');
		assert.match(leaky.problems.join(' | '), /^Tab left the dialog for the browser's interface, from button[^,|]*Ultimo/, 'the modal dialog Tab leaves for the browser');
		assert.equal(leaky.inside, false, 'nothing more is pressed into the browser');
		// Traps that keep Tab inside the wrong way.
		assert.deepEqual((await walk('order')).problems, ['Tab went from button "A" to button "C", not to button "B"', 'Shift+Tab went from button "D" to button "B", not to button "C"'], 'a wrong order both ways');
		assert.deepEqual((await walk('back-order')).problems, ['Shift+Tab went from button "D" to button "B", not to button "C"'], 'a wrong order with Shift+Tab only');
		assert.match((await walk('first-last')).problems.join(' | '), /^Tab went from dialog[^|]* to button "D", not to button "A"/, 'a first Tab to the last stop');
		assert.match((await walk('shift-leak')).problems.join(' | '), /^Shift\+Tab left the dialog for the browser's interface, from button "B"/, 'Shift+Tab out from the second stop');
		assert.match((await walk('resting')).problems.join(' | '), /^Tab left the focus on span[^|]*, no stop of the dialog, from button "D"/, 'the focus resting on no stop');
		// The page has its focus back for the tests after this one, on a new document as well.
		await open('walk');
		assert.equal(await browser.execute(() => document.hasFocus()), true, 'the page has the focus again after the walks');
	});

	test('a dialog opened from a menu that closed may return the focus to the menu\u2019s button alone', async () => {
		await open('checks');
		assert.equal(await call('seek', { css: '#menu-button' }), 'found');
		await browser.$('[data-ci-target]').click();
		assert.equal(await call('markTrigger', 0), true);
		await browser.waitUntil(async () => (await call('layer')) === 'popover');
		assert.equal(await call('seek', { css: '#menu-open' }), 'found');
		assert.equal(await call('markOpener'), true);
		assert.equal(await call('exists', '#menu-button[data-ci-trigger]'), true, 'the button that opened the menu is its trigger');
		await browser.$('[data-ci-target]').click();
		await browser.waitUntil(async () => (await call('layer')) === 'dialog');
		await browser.keys('Escape');
		await browser.waitUntil(async () => (await call('layer')) === null);
		let focus = await call('focusState');
		assert.equal(focus.opener, false, 'the menu item is hidden');
		assert.equal(focus.trigger, true, 'back on the menu\u2019s button: ' + focus.active);
		// Anywhere else is neither.
		await browser.$('#boxed').click();
		focus = await call('focusState');
		assert.equal(focus.trigger, false);
		assert.equal(focus.opener, false);
	});

	test('of two controls of one name, the opener is the one that was pressed', async () => {
		await open('checks');
		await browser.execute(() => {
			for (const id of ['first', 'second', 'neighbour']) {
				const button = document.createElement('button');
				button.id = id;
				button.className = 'twin';
				button.textContent = id === 'neighbour' ? 'Neighbour' : 'Twin';
				document.body.prepend(button);
			}
		});
		assert.equal(await call('seek', { css: '#first' }), 'found');
		assert.equal(await call('markOpener'), true);
		assert.equal(await call('openerPressed'), null, 'the same one pressed: nothing to say');
		assert.equal(await call('seek', { css: '#second' }), 'found');
		assert.match((await call('openerPressed'))!, /^Another button\.twin "Twin" was pressed/);
		await browser.execute(() => document.querySelector<HTMLElement>('#second')!.focus());
		assert.equal((await call('focusState')).opener, true, 'back on the one pressed');
		await browser.execute(() => document.querySelector<HTMLElement>('#first')!.focus());
		assert.equal((await call('focusState')).opener, false, 'the other one is not the opener');
		// A finger that came down beside the one meant opened the neighbour's menu: the focus goes back there.
		await browser.execute(() => document.querySelector<HTMLElement>('#neighbour')!.focus());
		assert.equal((await call('focusState')).opener, false, 'what was hit instead is not the opener');
		assert.equal(await call('seek', { css: '#neighbour' }), 'found');
		assert.equal(await call('openerPressed'), null, 'one of another name never takes its place');
		assert.equal((await call('focusState')).opener, false);
	});

	test('a control pressed that opened no layer under the opener is no trigger', async () => {
		await open('checks');
		assert.equal(await call('seek', { css: '#menu-button' }), 'found');
		assert.equal(await call('markTrigger', 0), true);
		assert.equal(await call('seek', { css: '#opener' }), 'found');
		assert.equal(await call('markOpener'), true);
		assert.equal(await call('exists', '[data-ci-trigger]'), false, 'the opener sits in no layer');
	});

	test('a ring drawn by the field\u2019s box counts, a hairline it always has does not', async () => {
		await open('checks');
		await browser.$('#boxed').click();
		const boxed = await call('focusState');
		assert.equal(boxed.ring.visible, true, boxed.ring.how);
		assert.match(boxed.ring.how, /outline 2px solid .* on div\.box/);
		await browser.$('#bare').click();
		const bare = await call('focusState');
		assert.equal(bare.ring.visible, false, 'no ring: ' + bare.ring.how);
	});

	// Safari's date field matches :focus alone while one of its parts has the focus; here the field is made to.
	test('a date field that is not :focus-visible has a ring where the focus puts one, and only there', async () => {
		await open('checks');
		await browser.execute(() => {
			const style = document.createElement('style');
			style.textContent =
				'.date{margin:8px;padding:4px}.date input{outline:none}' +
				'#by-box:focus-within,#text-box:focus-within{outline:2px solid #06c}#by-shadow:focus-within{box-shadow:0 0 0 2px #06c}#by-itself input:focus{outline:2px solid #06c}' +
				'#always{outline:2px solid #888;box-shadow:inset 0 0 0 1px #888}#recoloured{outline:2px solid #888}#recoloured:focus-within{outline-color:#999;border-color:#06c}' +
				'#own-always input{outline:2px solid #888}' +
				// The frame is there all the time, and the focus rule takes a ring away.
				'#own-kept input{outline:2px solid #888}.date input:focus{outline:none}#shadow-kept{box-shadow:0 0 0 2px #888}.date:focus-within{box-shadow:none}';
			document.body.prepend(style);
			for (const id of ['by-box', 'by-shadow', 'by-itself', 'none', 'always', 'recoloured', 'own-always', 'own-kept', 'shadow-kept', 'text-box']) {
				const box = Object.assign(document.createElement('div'), { id, className: 'date' });
				const input = Object.assign(document.createElement('input'), { type: id === 'text-box' ? 'text' : 'date' });
				Object.assign(input, { matches: (selector: string) => !selector.includes(':focus-visible') && Element.prototype.matches.call(input, selector) });
				box.append(input);
				document.body.prepend(box);
			}
		});
		const ring = async (id: string) => {
			await browser.execute((id: string) => document.querySelector<HTMLElement>(`#${id} input`)!.focus(), id);
			return (await call('focusState')).ring;
		};
		for (const [id, how] of [['by-box', /outline 2px solid .* on div/], ['by-shadow', /box-shadow .* on div/], ['by-itself', /outline 2px solid .* on input/]] as const) {
			const shown = await ring(id);
			assert.equal(shown.visible, true, `${id}: ${shown.how}`);
			assert.match(shown.how, how, id);
		}
		for (const id of ['none', 'always', 'recoloured', 'own-always', 'own-kept', 'shadow-kept', 'text-box']) {
			const shown = await ring(id);
			assert.equal(shown.visible, false, `${id}: ${shown.how}`);
		}
	});

	test('the focus in the field of a saved password is told from the one in a PIN\u2019s', async () => {
		await open('checks');
		const saved = (type: string, autocomplete: string) =>
			browser.execute(
				(type: string, autocomplete: string) => {
					const input = document.createElement('input');
					input.type = type;
					input.setAttribute('autocomplete', autocomplete);
					document.body.prepend(input);
					input.focus();
				},
				type,
				autocomplete
			).then(async () => (await call('focusState')).password);
		assert.equal(await saved('password', 'current-password'), true);
		assert.equal(await saved('password', 'new-password'), false);
		assert.equal(await saved('password', 'one-time-code'), false, 'a PIN');
		assert.equal(await saved('password', 'off'), false);
		assert.equal(await saved('text', 'current-password'), false, 'shown in the clear');
	});

	test('the focus back on the field of a label counts as back on the opener', async () => {
		await open('checks');
		assert.equal(await call('seek', { css: '#lock-art' }), 'found');
		assert.equal(await call('markOpener'), true);
		assert.equal(await call('exists', '#lock-art[data-ci-opener]'), true, 'the picture is the opener');
		await browser.$('[data-ci-target]').click();
		await browser.waitUntil(async () => (await call('layer')) === 'dialog');
		await browser.keys('Escape');
		await browser.waitUntil(async () => (await call('layer')) === null);
		const focus = await call('focusState');
		assert.match(focus.active ?? '', /^input/, 'the checkbox has the focus');
		assert.equal(focus.opener, true);
		// Elsewhere it is not.
		await browser.$('#boxed').click();
		assert.equal((await call('focusState')).opener, false);
	});

	test('keysSeen counts the keys the page has had, whoever stops them', async () => {
		await open('controls');
		const before = await call('keysSeen');
		await browser.execute(() => addEventListener('keydown', (e) => e.stopImmediatePropagation(), true));
		await browser.keys(['Tab']);
		await browser.keys(['Tab']);
		assert.equal((await call('keysSeen')) - before, 2);
		// One a frame has is the page's too, or an Escape it had would be pressed again.
		await open('frames');
		await browser.waitUntil(() => browser.execute(() => !!document.querySelector('iframe')?.contentWindow?.document.querySelector('button, input')));
		const outside = await call('keysSeen');
		await browser.execute(() => {
			const view = document.querySelector('iframe')!.contentWindow! as Window & typeof globalThis;
			view.document.querySelector('button, input')!.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		});
		assert.equal((await call('keysSeen')) - outside, 1, 'in a frame');
	});

	test('focusObscured names the bar that hides the focused control in full, and only then', async () => {
		await open('checks');
		await browser.execute(() => {
			const bar = Object.assign(document.createElement('nav'), { id: 'obscuring-bar' });
			bar.style.cssText = 'position:fixed;left:0;right:0;top:0;height:80px;background:#334;z-index:10';
			const under = Object.assign(document.createElement('button'), { id: 'under', textContent: 'Sotto' });
			under.style.cssText = 'position:absolute;left:20px;top:20px;height:40px;width:120px';
			const partly = Object.assign(document.createElement('button'), { id: 'partly', textContent: 'In parte' });
			partly.style.cssText = 'position:absolute;left:200px;top:60px;height:40px;width:120px';
			document.body.append(under, partly, bar);
			scrollTo(0, 0);
		});
		assert.equal(await call('focusObscured'), null, 'nothing has the focus');
		await browser.execute(() => document.querySelector<HTMLElement>('#under')!.focus({ preventScroll: true }));
		assert.match(String(await call('focusObscured')), /^button "Sotto" under nav/);
		await browser.execute(() => document.querySelector<HTMLElement>('#partly')!.focus({ preventScroll: true }));
		assert.equal(await call('focusObscured'), null, 'half of it shows below the bar');
	});

	test('focusOn puts the focus on a control where it stands, and says when it cannot', async () => {
		await open('checks');
		await browser.execute(() => {
			const far = Object.assign(document.createElement('button'), { id: 'far', textContent: 'Lontano' });
			far.style.cssText = 'position:absolute;left:0;top:4000px';
			const off = Object.assign(document.createElement('button'), { id: 'off', textContent: 'Spento', disabled: true });
			document.body.append(far, off);
			scrollTo(0, 0);
		});
		assert.equal(await call('focusOn', '#far'), true);
		const after = await browser.execute(() => [document.activeElement?.id, scrollY]);
		assert.deepEqual(after, ['far', 0]);
		assert.equal(await call('focusOn', '#off'), false, 'a disabled control');
		assert.equal(await call('focusOn', '#nowhere'), false, 'no such control');
	});

	test('focusTooltip says whether the focused control\u2019s tooltip stands next to it', async () => {
		await open('checks');
		await browser.execute(() => {
			const button = Object.assign(document.createElement('button'), { id: 'told', textContent: 'x' });
			button.setAttribute('aria-label', 'Chiudi');
			button.style.cssText = 'position:fixed;left:200px;top:200px;height:40px;width:40px';
			const tip = Object.assign(document.createElement('div'), { id: 'told-tip', textContent: 'Chiudi Esc' });
			tip.setAttribute('role', 'tooltip');
			tip.style.cssText = 'position:fixed;left:180px;top:248px;height:30px;width:80px;pointer-events:none';
			document.body.append(button, tip);
		});
		const place = (left: number, top: number) =>
			browser.execute((x, y) => {
				const tip = document.querySelector<HTMLElement>('#told-tip')!;
				tip.style.left = `${x}px`;
				tip.style.top = `${y}px`;
			}, left, top);
		assert.equal(await call('focusTooltip'), null, 'nothing has the focus');
		await browser.execute(() => document.querySelector<HTMLElement>('#told')!.focus());
		assert.equal((await call('focusTooltip'))?.next, true, '8 px below it');
		await place(248, 205);
		assert.equal((await call('focusTooltip'))?.next, true, '8 px beside it');
		await place(0, 0);
		const corner = await call('focusTooltip');
		assert.equal(corner?.next, false, 'in the corner');
		assert.match(corner!.how, /^"Chiudi Esc" at 0, 0 for button "Chiudi" at 200, 200$/);
		await place(190, 210);
		assert.equal((await call('focusTooltip'))?.next, false, 'over the control');
		await browser.execute(() => (document.querySelector('#told-tip')!.textContent = 'Altro'));
		assert.equal(await call('focusTooltip'), null, 'another control\u2019s tooltip');
		await browser.execute(() => Object.assign(document.querySelector<HTMLElement>('#told-tip')!, { hidden: true, textContent: 'Chiudi' }));
		assert.equal(await call('focusTooltip'), null, 'one that is not drawn');
	});

	test('a choice its label draws: the picture beside its control does not take the press, and the ring of an unseen control is none', async () => {
		await open('checks');
		await browser.execute(() => {
			const style = document.createElement('style');
			style.textContent =
				'.pick{position:relative;isolation:isolate;display:block;width:200px;height:80px}' +
				'.pick input{position:absolute;inset:0;z-index:1;width:100%;height:100%;margin:0;opacity:0;outline:2px solid #06c}' +
				'.pick .art{display:block;height:40px}#ringed:focus-within{outline:2px solid #06c}';
			const pick = (id: string) => `<label class="pick" id="${id}"><input type="radio" name="pick" value="${id}"><span class="art"></span><span class="words">${id}</span></label>`;
			document.body.prepend(style, ...[pick('ringed'), pick('bare')].map((html) => new DOMParser().parseFromString(html, 'text/html').body.firstElementChild!));
		});
		for (const css of ['#bare input', '#bare']) {
			assert.equal(await call('seek', { css }), 'found', css);
			assert.equal(await call('aimed'), null, css);
		}
		for (const css of ['#bare .art', '#bare .words']) {
			assert.equal(await call('seek', { css }), 'found', css);
			assert.match(String(await call('aimed')), /^input/, css);
		}
		const ring = async (id: string) => {
			await browser.execute((id: string) => document.querySelector<HTMLElement>(`#${id} input`)!.focus(), id);
			return (await call('focusState')).ring;
		};
		assert.equal((await ring('bare')).visible, false, 'its outline is as unseen as the control');
		assert.match((await ring('ringed')).how, /on label/, 'the card draws it');
	});
});
