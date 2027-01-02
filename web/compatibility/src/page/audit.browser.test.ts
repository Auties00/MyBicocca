// The layout audit (audit.ts) and the text spacing it is run with (spacing.ts): faults planted in small pages, and sound ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sentence } from './findings.ts';
import type { PageApi } from './index.ts';
import { browser, call, inBrowsers, open } from './fixtures/inBrowsers.ts';

/** What the audit finds, in the words people read. */
const audited = async (...asked: Parameters<PageApi['audit']>) => (await call('audit', ...asked)).map(sentence);

inBrowsers(() => {
	test('the audit finds a covered control and an overflow', async () => {
		await open('audit');
		const problems = await audited();
		assert.ok(problems.some((p) => /^Horizontal page overflow 3000 > \d+ at div\.wide ""$/.test(p)), problems.join(' | '));
		assert.ok(
			problems.some((p) => /^Covered: button "Hidden behind" by div\.overlay "Overlay" \(at \d+ of \d+, scrolled \d+ of -?\d+, its top at 0\)$/.test(p)),
			problems.join(' | ')
		);
		assert.deepEqual(await audited('#nowhere'), ['Missing #nowhere']);
		await open('clean');
		assert.deepEqual(await audited(), []);
		// One pushed out of every scroll's reach, and a word wider than the box that hides its end.
		await browser.execute(() => {
			document.querySelector('main')!.insertAdjacentHTML(
				'beforeend',
				'<button id="away" style="position:fixed;left:0;top:-400px;margin:0;min-width:0;width:100px;height:40px">Away</button><p class="short" style="overflow:hidden;width:60px;white-space:nowrap;font:20px sans-serif">Programmazione</p>'
			);
		});
		const planted = await audited();
		assert.ok(planted.some((p) => /^Cannot be scrolled into view: button "Away" \(at 0,-400 100x40; shown 0,0 \d+x\d+; scrolled to \d+\)$/.test(p)), planted.join(' | '));
		assert.ok(planted.includes('Cut off text: p.short "Programmazione"'), planted.join(' | '));
	});

	test('the audit finds a word whose last letters stand on another line', async () => {
		await open('clean');
		/**
		 * The word in a box as wide as `share` of it, between two others, which stay whole: the box is never
		 * narrower than they are ("Linguaggi" is wider than half a blank in Linux's DejaVu Sans, and was the
		 * word found split). `lines`: over how many lines the word lies, as the browser drew it.
		 */
		let lines = 0;
		const problems = async (share: number, word = 'Programmazione') => {
			lines = await browser.execute((share: number, word: string) => {
				document.querySelector('.told')?.remove();
				const p = document.createElement('p');
				p.className = 'told';
				p.style.cssText = 'overflow-wrap:break-word;font:20px sans-serif;width:max-content';
				document.querySelector('main')!.append(p);
				const wide = (text: string) => ((p.textContent = text), p.getBoundingClientRect().width);
				p.style.width = Math.max(wide(word) * share, wide('Linguaggi') + 1) + 'px';
				p.textContent = `Linguaggi di ${word} 2`;
				const range = document.createRange();
				range.setStart(p.firstChild!, 'Linguaggi di '.length);
				range.setEnd(p.firstChild!, 'Linguaggi di '.length + word.length);
				return new Set([...range.getClientRects()].filter((r) => r.width > 2).map((r) => Math.round(r.top))).size;
			}, share, word);
			return (await audited()).filter((p) => p.startsWith('A word split'));
		};
		assert.deepEqual(await problems(1.02), [], 'whole');
		assert.equal(lines, 1);
		for (const share of [0.9, 0.5]) {
			const found = await problems(share);
			assert.equal(found.length, 1, `${share}: ${found.join(' | ')}`);
			assert.match(found[0]!, /^A word split over lines: p\.told/);
			assert.ok(lines > 1, 'the browser drew it so');
		}
		assert.deepEqual(await problems(0.5, '________________'), [], 'a blank to fill in');
		assert.ok(lines > 1, 'the blank goes on in the next line');
		// Safari 15 (no `overflow: clip`) gives some whole words a box on the next line too.
		await browser.execute(() => {
			const w = window as unknown as Record<string, unknown>;
			const { supports } = CSS;
			const { getClientRects } = Range.prototype;
			CSS.supports = (...a: string[]) => a[1] !== 'clip' && (supports as (...a: string[]) => boolean).apply(CSS, a);
			Range.prototype.getClientRects = function () {
				const boxes = [...getClientRects.call(this)];
				const r = boxes[0];
				const text = this.toString();
				if (r && text.length > 1) boxes.push(new DOMRect(r.x, r.bottom + 2, 3, r.height));
				// And its first and its last letter one on the line before, the last letter's an empty one.
				const width = { P: 3, e: 0 }[text];
				if (r && width !== undefined) boxes.unshift(new DOMRect(r.x + 90, r.top - r.height - 2, width, r.height));
				return boxes as unknown as DOMRectList;
			};
			w.asItWas = () => {
				CSS.supports = supports;
				Range.prototype.getClientRects = getClientRects;
			};
		});
		assert.deepEqual(await problems(1.02), [], 'whole, with a box too many');
		assert.equal((await problems(0.9)).length, 1, 'its last letters below');
		await browser.execute(() => (window as unknown as { asItWas(): void }).asItWas());
		await browser.execute(() => document.querySelector('.told')?.remove());
	});

	test('the audit says a page laid out wider than the screen shows at the scale it asked, not one a little zoomed', async () => {
		await open('clean');
		// The visible part as a phone reports it: a stand-in, the window's own being the whole window. `as`: the
		// browser as the page sees it (its user agent, touch points), the width laid out and the viewport's width.
		type As = { agent?: string; touch?: number; laid?: number; width?: string; ratio?: number };
		const fake = (scale: number, asked: number, short: number, as: As = {}) =>
			browser.execute(
				(scale, asked, short, as: As) => {
					if (as.agent) Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => as.agent });
					if (as.touch !== undefined) Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => as.touch });
					if (as.ratio) Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => as.ratio });
					if (as.laid) Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => as.laid });
					let meta = document.querySelector('meta[name="viewport"]');
					if (!meta) document.head.append((meta = Object.assign(document.createElement('meta'), { name: 'viewport' })));
					meta.setAttribute('content', `width=${as.width ?? 'device-width'}, initial-scale=${asked}`);
					const laid = document.documentElement.clientWidth;
					const width = ((laid - short) * asked) / scale;
					const real = window.visualViewport!;
					Object.defineProperty(window, 'visualViewport', {
						configurable: true,
						value: {
							width,
							height: real.height,
							scale,
							offsetLeft: 0,
							offsetTop: 0,
							pageLeft: scrollX,
							pageTop: scrollY,
							addEventListener: () => {},
							removeEventListener: () => {}
						}
					});
				},
				scale,
				asked,
				short,
				as
			);
		const wider = async () => (await audited()).filter((p) => p.startsWith('The page is laid out'));
		await fake(0.975, 0.975, 76);
		assert.match((await wider()).join(' | '), /^The page is laid out 76 px wider than the screen shows: \d+ px at scale 0\.975, \d+ shown at the scale asked \(0\.975\)$/);
		await fake(1.015, 1, 0);
		assert.deepEqual(await wider(), [], 'zoomed a little past the scale asked, all of it shown');
		await fake(0.862, 0.843, 0);
		assert.deepEqual(await wider(), [], 'Firefox a little off the scale asked, all of it shown');
		await fake(1.5, 1, 300);
		assert.deepEqual(await wider(), [], 'a page the person zoomed');
		// The fault the check was made for, planted again: the page laid out 569 wide at 0.975, 450 shown
		// (31-phone-firefox-1 and 29-phone-chrome-1), also where the browser asks as a desktop.
		const firefoxDesktop = 'Mozilla/5.0 (X11; Linux x86_64; rv:152.0) Gecko/20100101 Firefox/152.0';
		const planted = /^The page is laid out 119 px wider than the screen shows: 569 px at scale 0\.975, 450 shown at the scale asked \(0\.975\)$/;
		await fake(0.975, 0.975, 119, { laid: 569, width: '569' });
		assert.match((await wider()).join(' | '), planted);
		await fake(0.975, 0.975, 119, { laid: 569, width: '569', agent: firefoxDesktop, touch: 5 });
		assert.match((await wider()).join(' | '), planted, 'the desktop agent alone skips nothing');
		// The desktop site Firefox for Android asks for on an unfolded foldable, zoomed to a field to scale 1: 846 of
		// its 980 px shown (android-35-foldable-firefox-3). Said as a note, not as a problem.
		const site = { laid: 980, agent: firefoxDesktop, touch: 5 };
		await fake(1, 1, 134, site);
		assert.deepEqual(await wider(), [], 'the desktop site zoomed by the browser');
		const zoomed = (await audited()).filter((p) => p.startsWith('The desktop site, zoomed by the browser: '));
		assert.deepEqual(zoomed, ['The desktop site, zoomed by the browser: 134 px a pan away, 980 px at scale 1.000, 846 shown at the scale asked (1)']);
		// Zoomed by the system's text size, that site is wider or narrower than 980 px: 85 % and 115 % on a phone, 85 % on
		// an unfolded foldable (android-28-phone-firefox-1 and -3, android-35-foldable-firefox-2).
		for (const [laid, short, ratio] of [[1143, 723, 60 / 35], [871, 487, 60 / 16], [1150, 322, 60 / 27]]) {
			await fake(1, 1, short, { ...site, laid, ratio });
			assert.deepEqual(await wider(), [], `the desktop site ${laid} px wide`);
			// Another width at that pixel ratio, or that width at another one, is none Firefox lays out.
			await fake(1, 1, short, { ...site, laid: laid + 12, ratio });
			assert.equal((await wider()).length, 1, `${laid + 12} px`);
		}
		// A tablet's at text 300 %: all of it on the screen at a scale a little under the one asked, nothing to say; zoomed
		// to a field, the note. The same numbers of another browser with part of it out of sight: the fault.
		await fake(0.612, 0.625, 7, { ...site, laid: 327, ratio: 6 });
		assert.deepEqual((await audited()).filter((p) => /laid out|^The desktop site/.test(p)), []);
		await fake(0.625, 0.625, 60, { ...site, laid: 327, ratio: 6 });
		assert.deepEqual(await wider(), [], 'the desktop site at text 300 %, zoomed');
		await fake(0.625, 0.625, 60, { ...site, laid: 312, ratio: 60 / 7 });
		assert.deepEqual(await wider(), [], 'the same on a screen of 440 dpi');
		await fake(0.625, 0.625, 60, { laid: 327, ratio: 6, touch: 5, agent: 'Mozilla/5.0 (Android 11; Mobile; rv:152.0) Gecko/152.0 Firefox/152.0' });
		assert.match((await wider()).join(' | '), /^The page is laid out 60 px wider than the screen shows: 327 px/);
		await fake(1, 1, 134, { ratio: 1, agent: firefoxDesktop });
		// The same numbers anywhere else are still the fault: no touch screen, a phone's agent, another width.
		for (const as of [{ ...site, touch: 0 }, { ...site, agent: 'Mozilla/5.0 (Android 15; Mobile; rv:152.0) Gecko/152.0 Firefox/152.0' }, { ...site, laid: 1000 }, { ...site, laid: 1143 }, { ...site, laid: 1960 }])
			assert.match((await (await fake(1, 1, 134, as), wider())).join(' | '), /^The page is laid out \d+ px wider than the screen shows/, JSON.stringify(as));
		// Skipped there, an open dialog and its buttons are judged against what the screen shows: whole inside, nothing
		// said; reaching past its right side, the dialog and its button are.
		const place = (left: number) =>
			browser.execute((left: number) => {
				document.getElementById('far')?.remove();
				const dialog = Object.assign(document.createElement('dialog'), { id: 'far' });
				dialog.style.cssText = `position:fixed;margin:0;left:${left}px;top:40px;width:200px;height:100px;padding:0`;
				const close = Object.assign(document.createElement('button'), { textContent: 'Chiudi' });
				close.style.marginLeft = '150px';
				dialog.append(close);
				document.body.append(dialog);
				dialog.show();
			}, left);
		const off = async () => (await audited()).filter((p) => / off what the screen shows: /.test(p));
		await place(100);
		await fake(1, 1, 134, site);
		assert.deepEqual(await off(), [], 'a dialog whole inside');
		await place(760);
		await fake(1, 1, 134, site);
		const outside = await off();
		assert.ok(outside.some((p) => /^A dialog off what the screen shows: dialog "Chiudi" \(-?\d+ to -?\d+ across, -?\d+ to -?\d+ down of -?\d+ to -?\d+ across, -?\d+ to -?\d+ down shown\)$/.test(p)), outside.join(' | '));
		assert.ok(outside.some((p) => /^A button off what the screen shows: button "Chiudi" \(-?\d+ to -?\d+ across, -?\d+ to -?\d+ down of -?\d+ to -?\d+ across, -?\d+ to -?\d+ down shown\)$/.test(p)), outside.join(' | '));
		// Each side by its own number: where the dialog and its button stand, and what the screen shows.
		const sides = await browser.execute(() => {
			const whole = (r: { left: number; right: number; top: number; bottom: number }) => ({ left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom) });
			const { offsetLeft: left, offsetTop: top, width, height } = visualViewport!;
			const [dialog, button] = ['#far', '#far button'].map((css) => whole(document.querySelector(css)!.getBoundingClientRect()));
			return { dialog, button, seen: whole({ left, top, right: left + width, bottom: top + height }) };
		});
		const placed = (await call('audit')).flatMap((found) => (found.rule === 'off-screen' ? [[found.what, found.edges, found.seen]] : []));
		assert.deepEqual(placed, [['dialog', sides.dialog, sides.seen], ['button', sides.button, sides.seen]]);
		// An open popover (a menu) a pan away is said the same way; one whole inside is not.
		const menu = (left: number) =>
			browser.execute((left: number) => {
				document.getElementById('far')?.remove();
				document.getElementById('menu-far')?.remove();
				const pop = Object.assign(document.createElement('div'), { id: 'menu-far' });
				pop.setAttribute('popover', '');
				pop.style.cssText = `position:fixed;margin:0;inset:auto;left:${left}px;top:40px;width:200px;height:100px;padding:0`;
				pop.append(Object.assign(document.createElement('button'), { textContent: 'Rinomina' }));
				document.body.append(pop);
				pop.showPopover();
			}, left);
		await menu(100);
		await fake(1, 1, 134, site);
		assert.deepEqual(await off(), [], 'a menu whole inside');
		await menu(760);
		await fake(1, 1, 134, site);
		const away = await off();
		assert.ok(away.some((p) => /^A popover off what the screen shows: div "Rinomina" \(-?\d+ to -?\d+ across, -?\d+ to -?\d+ down of -?\d+ to -?\d+ across, -?\d+ to -?\d+ down shown\)$/.test(p)), away.join(' | '));
	});

	test('the audit reaches a stepped card by its strip, not one covered whole or to a sliver', async () => {
		await open('stacked');
		const problems = await audited();
		const covered = (label: string) => problems.some((p) => p.startsWith(`Covered: button.card "${label}"`));
		assert.equal(covered('Earlier'), false, problems.join(' | '));
		assert.equal(covered('Later'), false, problems.join(' | '));
		assert.equal(covered('Led'), false, problems.join(' | '));
		assert.equal(covered('Hidden'), true, problems.join(' | '));
		assert.equal(covered('Sliver'), true, problems.join(' | '));
		assert.deepEqual(
			problems.filter((p) => /Pile|Over it/.test(p)).map((p) => /"(.+?)"/.exec(p)![1]),
			['Pile sliver'],
			problems.join(' | ')
		);
		// Narrower than a finger: its whole width must be free, and the line says that the rule was used.
		const narrow = problems.filter((p) => p.startsWith('Narrow, reached by its free strip: '));
		assert.deepEqual(narrow, ['Narrow, reached by its free strip: button.card "Thin", 7 px wide']);
		assert.equal(covered('Thin'), false, problems.join(' | '));
		assert.equal(covered('Thin sliver'), true, problems.join(' | '));
		assert.equal(covered('Thin half'), true, problems.join(' | '));
		assert.equal(await call('exists', '.card span'), false, 'no probe left in a card');
	});

	test('the audit reaches a head that sticks inside a scrolled box, not one covered there', async () => {
		await open('sticky');
		const problems = await audited();
		assert.equal(problems.some((p) => p.includes('"Monday"')), false, problems.join(' | '));
		assert.ok(problems.some((p) => p.startsWith('Covered: button "Buried day"')), problems.join(' | '));
	});

	test('the audit scrolls a control from under a button floating in the middle, not one that stays there', async () => {
		await open('floating');
		const problems = await audited();
		const covered = (label: string) => problems.some((p) => p.startsWith('Covered: button') && p.includes(`"${label}"`));
		assert.equal(covered('Star'), false, problems.join(' | '));
		assert.equal(covered('Under a later card'), false, problems.join(' | '));
		assert.equal(covered('Round'), false, problems.join(' | '));
		assert.equal(covered('Round and half covered'), true, problems.join(' | '));
		assert.equal(covered('Pill at the edge'), false, problems.join(' | '));
		assert.equal(covered('Never clear'), true, problems.join(' | '));
		assert.equal(covered('Covered whole'), true, problems.join(' | '));
		assert.equal(await browser.execute(() => scrollY), 0, 'scrolled back');
	});

	test('the audit scrolls the box a control stands in from under a floating button, where the page does not scroll', async () => {
		// The calendar's day in a low window: a box of hours, and a button floating over its middle.
		const covered = async (end: number) => {
			await open('clean');
			await browser.execute((end: number) => {
				document.body.style.margin = '0';
				document.body.innerHTML = `<div id="hours" style="position:fixed;inset:0;overflow-y:auto">
					<div style="position:relative;height:calc(100vh + ${end}px)"><button style="position:absolute;left:0;bottom:${end}px;width:200px;height:24px">Last of the day</button></div></div>
					<button style="position:fixed;left:0;top:calc(50vh - 30px);width:200px;height:60px">Over it</button>
					<button style="position:fixed;left:0;bottom:0;width:200px;height:calc(50vh - 40px)">Below it</button>`;
			}, end);
			assert.ok(await browser.execute(() => document.documentElement.scrollHeight <= innerHeight), 'the page does not scroll');
			return (await audited()).filter((p) => p.startsWith('Covered: button "Last of the day"'));
		};
		// Room below it, so that it comes above the button; and none: it stays under the lower one.
		const height = await browser.execute(() => innerHeight);
		assert.deepEqual(await covered(height), [], 'scrolled above the button');
		assert.equal((await covered(8)).length, 1, 'no room to bring it out: covered');
	});

	test('the audit reaches a stepped card by its strip in a box under a header, a button floating over its middle', async () => {
		// The calendar's week in a page zoomed to 200 %, cards narrower than a finger: the later one lies `step` px down over the first one.
		const covered = async (step: number) => {
			await open('clean');
			await browser.execute((step: number) => {
				document.body.style.margin = '0';
				document.body.innerHTML = `<div style="position:relative;z-index:1;height:80px;background:#fff">Header</div>
					<div style="height:calc(100vh - 80px);overflow-y:auto"><div style="position:relative;height:300vh">
					<button style="position:absolute;left:40px;top:calc(50vh - 140px);width:12px;min-width:0;height:120px;padding:0;overflow:hidden">First card</button>
					<button style="position:absolute;left:40px;top:calc(50vh - 140px + ${step}px);width:12px;min-width:0;height:120px;padding:0;overflow:hidden">Later card</button></div></div>
					<button style="position:fixed;left:0;top:calc(50vh - 20px);width:300px;height:100px">Over it</button>`;
			}, step);
			return (await audited()).filter((p) => p.startsWith('Covered: button "First card"'));
		};
		assert.deepEqual(await covered(40), [], 'its upper strip is free above the button');
		assert.equal((await covered(8)).length, 1, 'too low a strip for a finger');
	});

	test('the audit finds a sheet\u2019s button under a message that stays, and none once it is clear', async () => {
		await open('clean');
		// In the dialog: outside of it a modal dialog makes the message inert, and a press goes through.
		await browser.execute(() => {
			const box = 'position: fixed; inset: auto; left: 0; bottom: 0; margin: 0; width: 100%; max-width: none; border: 0; padding: 0;';
			document.body.insertAdjacentHTML(
				'beforeend',
				`<dialog class="sheet" style="${box} height: 200px"><button style="position: absolute; bottom: 0; left: 0; width: 100%; height: 48px">Confirm</button>
				<div class="toaster" popover="manual" style="${box} height: 60px">Saved <button>Undo</button></div></dialog>`
			);
			document.querySelector<HTMLDialogElement>('dialog.sheet')!.showModal();
			document.querySelector<HTMLElement>('.toaster')!.showPopover();
		});
		const covered = async () => (await audited()).filter((p) => p.startsWith('Covered'));
		const found = await covered();
		assert.equal(found.length, 1, found.join(' | '));
		assert.match(found[0]!, /^Covered: button "Confirm" by (div\.toaster|button "Undo")/);
		// Above the button, as the app shows its messages.
		await browser.execute(() => (document.querySelector<HTMLElement>('.toaster')!.style.bottom = '56px'));
		assert.deepEqual(await covered(), []);
		await browser.execute(() => {
			const message = document.querySelector<HTMLElement>('.toaster')!;
			message.style.bottom = '0';
			message.hidePopover();
		});
		assert.deepEqual(await covered(), []);
	});

	test('the audit finds what is fixed to the page instead of the window', async () => {
		await open('adrift');
		const BARE_TOO = ' (a bare box beside the body moved along too)';
		const adrift = async (...asked: Parameters<PageApi['audit']>) => (await audited(...asked)).filter((p) => p.startsWith('Fixed to the page'));
		const problems = await adrift();
		assert.equal(problems.length, 1, problems.join(' | '));
		assert.match(problems[0]!, /^Fixed to the page, not to the window: button\.held "Book"$/);
		assert.ok(!problems[0]!.endsWith(BARE_TOO), problems[0]);
		// One look at the window, which scrolls nothing (suite/safariShift.ts).
		const seen = await browser.execute(() => [innerWidth, innerHeight, scrollY, document.querySelector('.held')!.getBoundingClientRect().top]);
		const { width, inner, shown, top } = await call('windowShown', '.held');
		assert.deepEqual([width, inner, top], [seen[0], seen[1], seen[3]]);
		assert.ok(Math.abs(inner - shown) < 20, `${shown} of ${inner}`);
		assert.equal(await browser.execute(() => scrollY), seen[2]);
		// With the bare box for Safari on iOS 26.0: caught by the body, it is the page's fault still; only where
		// nothing at all is held did the box move too. Without it the audit never speaks of one.
		const caught = (what: 'body' | 'documentElement') =>
			browser.execute((what) => {
				for (const e of [document.body, document.documentElement]) e.style.transform = e === document[what] ? 'translateY(0)' : '';
			}, what);
		await caught('body');
		const byBody = await adrift(null, true);
		assert.ok(byBody.length && byBody.every((p) => !p.endsWith(BARE_TOO)), byBody.join(' | '));
		await caught('documentElement');
		const byAll = await adrift(null, true);
		assert.ok(byAll.some((p) => p.endsWith(BARE_TOO)), byAll.join(' | '));
		const usual = await adrift();
		assert.ok(usual.length && usual.every((p) => !p.endsWith(BARE_TOO)), usual.join(' | '));
		await browser.execute(() => document.documentElement.removeAttribute('style'));
		// On a page no longer than its window as well.
		await browser.execute(() => document.querySelector('.text')?.remove());
		assert.equal((await adrift()).length, 1);
		assert.equal((await adrift(null, true)).length, 1);
		await browser.execute(() => document.querySelector('.held')?.remove());
		assert.deepEqual(await adrift(), []);
		assert.equal(await call('exists', 'html i'), false, 'no probe left');
	});

	test('the audit wants the tab bar\u2019s names whole, all of them or none', async () => {
		await open('clean');
		const problems = async (width: number, change = '') => {
			await browser.execute(
				(width: number, change: string) => {
					document.querySelector('[data-shell-tabbar]')?.remove();
					const bar = document.createElement('nav');
					bar.setAttribute('data-shell-tabbar', '');
					bar.style.cssText = `position:absolute;top:0;left:0;display:grid;grid-template-columns:repeat(2,${width}px)`;
					const label =
						'display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:16px sans-serif;max-width:100%';
					bar.innerHTML = ['Calendario', 'Mappa']
						.map(
							(t) =>
								`<a href="#${t}" style="min-width:0;min-height:44px"><span style="${label}">${t}</span></a>`
						)
						.join('');
					for (const name of bar.querySelectorAll('span'))
						if (change.startsWith('all ') || name.textContent === 'Mappa')
							name.style.cssText += ';' + change.replace(/^all /, '');
					if (change.startsWith('bar ')) bar.style.cssText += ';' + change.slice(4);
					document.body.prepend(bar);
				},
				width,
				change
			);
			return (await audited()).filter((p) => /tab/i.test(p));
		};
		// Tabs with room for the shorter name alone, in the font this browser draws them in.
		const [longer, shorter] = await browser.execute(() =>
			['Calendario', 'Mappa'].map((text) => {
				const name = Object.assign(document.createElement('span'), { textContent: text });
				name.style.cssText = 'position:absolute;white-space:nowrap;font:16px sans-serif';
				document.body.append(name);
				const { width } = name.getBoundingClientRect();
				name.remove();
				return width;
			})
		) as [number, number];
		assert.ok(longer < 120 && shorter + 4 < longer, `${longer}, ${shorter}`);
		const narrow = Math.ceil(shorter) + 1;
		assert.deepEqual(await problems(120), [], 'whole');
		const cut = await problems(narrow);
		assert.equal(cut.length, 1, cut.join(' | '));
		assert.match(cut[0]!, /^A tab\u2019s name cut short: a "Calendario"/);
		assert.deepEqual(await problems(narrow, 'all opacity:0'), [], 'none drawn, all read out');
		const out = await problems(120, 'bar width:200px');
		assert.equal(out.length, 1, out.join(' | '));
		assert.match(out[0]!, /^A tab out of its bar: a "Mappa"/);
		assert.match(
			(await problems(120, 'opacity:0')).join(),
			/^Tabs with a name beside tabs without: a "Mappa"$/
		);
		assert.match(
			(await problems(narrow, 'all visibility:hidden')).join(),
			/^A tab without a name: a "Calendario",A tab without a name: a "Mappa"$/
		);
	});

	test('the audit measures the tab bar\u2019s names in their box when a translator wrapped them', async () => {
		await open('clean');
		const cut = async (width: number) => {
			await browser.execute((width: number) => {
				document.querySelector('[data-shell-tabbar]')?.remove();
				const bar = document.createElement('nav');
				bar.setAttribute('data-shell-tabbar', '');
				bar.style.cssText = `position:absolute;top:0;left:0;display:grid;grid-template-columns:${width}px`;
				bar.innerHTML =
					'<a href="#c" style="min-width:0;min-height:44px"><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:16px sans-serif">' +
					'<font style="vertical-align:inherit"><font style="vertical-align:inherit">Calendariocale</font></font></span></a>';
				document.body.prepend(bar);
			}, width);
			return (await audited()).filter((p) => /tab/i.test(p));
		};
		assert.deepEqual(await cut(200), [], 'whole');
		assert.deepEqual(await cut(60), ['A tab\u2019s name cut short: a "Calendariocale"']);
	});

	test('the audit finds an open menu that lies under the sheet it was opened in', async () => {
		await open('clean');
		/** The menu stands inside the sheet or at the end of the page, as the app put it; what is opened last lies on top. */
		const under = async (menuIn: 'dialog' | 'body', openerIn: 'dialog' | 'body', last: 'menu' | 'sheet') => {
			await browser.execute(
				(menuIn: string, openerIn: string, last: string) => {
					document.querySelectorAll('dialog, .menu-test').forEach((e) => e.remove());
					const dialog = document.createElement('dialog');
					dialog.style.cssText = 'width:300px;height:300px';
					document.body.append(dialog);
					const menu = document.createElement('div');
					menu.className = 'menu-test';
					menu.id = 'menu-test';
					menu.popover = 'manual';
					menu.innerHTML = '<button style="width:100px;height:60px">Rinomina</button>';
					document.querySelector(menuIn)!.append(menu);
					const button = document.createElement('button');
					button.className = 'menu-test';
					button.setAttribute('aria-controls', menu.id);
					button.textContent = 'Menu';
					document.querySelector(openerIn)!.append(button);
					if (last === 'sheet') menu.showPopover();
					dialog.showModal();
					if (last === 'menu') menu.showPopover();
				},
				menuIn,
				openerIn,
				last
			);
			return (await audited()).filter((p) => p.startsWith('An open menu'));
		};
		assert.deepEqual(await under('dialog', 'dialog', 'menu'), [], 'on top');
		assert.match(
			(await under('body', 'dialog', 'sheet')).join(' | '),
			/^An open menu under something else: div\.menu-test "Rinomina" under dialog "Menu"$/
		);
		assert.deepEqual(await under('body', 'body', 'sheet'), [], 'the menu the sheet was opened from');
		await browser.execute(() => document.querySelectorAll('dialog, .menu-test').forEach((e) => e.remove()));
	});

	test('the audit finds a button off the side of its sheet, though it can be scrolled to', async () => {
		await open('clean');
		const problems = async (columns: string, row = '') => {
			await browser.execute(
				(columns: string, row: string) => {
					document.querySelector('dialog')?.remove();
					const dialog = document.createElement('dialog');
					dialog.style.cssText = 'box-sizing:border-box;width:200px;padding:0;border:0;overflow:hidden';
					// Beside a row that is swept, something else too wide: else the sheet is not looked at.
					dialog.innerHTML =
						'<div class="body" style="overflow:auto;max-height:200px">' +
						(row && '<i style="display:block;width:230px;height:1px"></i>') +
						`<div style="${row}">` +
						`<div style="display:grid;grid-template-columns:${columns}"><button style="justify-self:start;min-width:0;width:44px;height:44px">Vai</button>` +
						'<button style="min-width:0;width:44px;height:44px">Menu</button></div></div></div>';
					document.body.append(dialog);
					dialog.showModal();
				},
				columns,
				row
			);
			return (await audited()).filter((p) => /sheet/.test(p));
		};
		assert.deepEqual(await problems('1fr auto'), [], 'inside');
		const off = await problems('190px auto');
		assert.equal(off.length, 1, off.join(' | '));
		assert.match(off[0]!, /^A button off the side of its sheet: button "Menu" \(190 to 234 of \d+\)$/);
		assert.deepEqual(await problems('190px auto', 'overflow-x:auto'), [], 'in a row that is swept aside');
		await browser.execute(() => document.querySelector('dialog')?.remove());
	});

	test('a sheet that is not raised keeps its list from being the end of the page, one that is does not', async () => {
		await open('ends');
		// The map on a tablet on its side: its bars let go, so the page scrolls, the bar at its end.
		await browser.execute(() => {
			const list = document.querySelector<HTMLElement>('.list')!;
			list.style.overflow = 'hidden';
			const sheet = document.createElement('div');
			sheet.className = 'sheet';
			sheet.style.height = '100%';
			list.style.height = 'calc(100% - 50px)';
			sheet.innerHTML = '<button class="handle" aria-expanded="false" style="width:60px;height:44px" aria-label="Raise"></button>';
			list.replaceWith(sheet);
			sheet.append(list);
			sheet.insertAdjacentHTML('afterend', '<p style="position:absolute;top:0;margin:0">No map can be drawn here</p>');
			document.querySelector('main')!.style.paddingBottom = '0';
		});
		const under = async () => (await audited()).filter((p) => p.startsWith('The end of the page'));
		const raised = (is: boolean) => browser.execute((is) => document.querySelector('.handle')!.setAttribute('aria-expanded', String(is)), is);
		assert.deepEqual(await under(), [], 'the last row waits for the sheet to be raised');
		// The row the sheet happens to end at, whole and under the bar: the map half raised in Firefox.
		await browser.execute(() => document.querySelectorAll<HTMLElement>('.list li').forEach((li) => (li.style.height = '20px')));
		await browser.execute(() => {
			document.querySelector<HTMLElement>('.sheet')!.style.position = 'relative';
			document.querySelector<HTMLElement>('.list')!.style.cssText = 'overflow:hidden;position:absolute;inset:auto 0 0;height:100px';
		});
		assert.deepEqual(await under(), [], 'nor is the row the sheet is cut at the end');
		await browser.execute(() => {
			for (const li of document.querySelectorAll<HTMLElement>('.list li')) li.style.height = '';
			document.querySelector<HTMLElement>('.list')!.style.cssText = 'overflow:hidden;height:calc(100% - 50px)';
		});
		assert.equal(await call('sheetRaised'), false, 'not raised');
		await raised(true);
		await browser.execute(() => (document.querySelector<HTMLElement>('.sheet')!.style.transform = 'translateY(40px)'));
		assert.equal(await call('sheetRaised'), false, 'on its way up');
		await browser.execute(() => {
			const main = document.querySelector('main')!;
			main.style.overflow = 'hidden';
			main.scrollTop = 40;
		});
		assert.equal(await call('sheetRaised'), false, 'on its way up, the box round it scrolled');
		await browser.execute(() => {
			const main = document.querySelector('main')!;
			main.scrollTop = 0;
			main.style.overflow = '';
		});
		await browser.execute(() => (document.querySelector<HTMLElement>('.sheet')!.style.transform = ''));
		assert.equal(await call('sheetRaised'), true);
		assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'raised, and nothing scrolls to it');
		// One that shows all it has, under the bar, is said.
		await raised(false);
		await browser.execute(() => {
			document.querySelector<HTMLElement>('.list')!.style.overflow = 'visible';
			document.querySelector<HTMLElement>('.list')!.style.height = 'auto';
		});
		assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'in sight under the bar');
	});

	test('a page\'s end is looked at where a finger left it, with what a bar at the foot of the window covers', async () => {
		await open('clean');
		const left = async (scrolled: number, bar: string) => {
			await browser.execute(
				(scrolled, bar) => {
					document.querySelector('.foot')?.remove();
					const main = document.querySelector('main')!;
					main.innerHTML = '<p style="height:2000px;margin:0">Long</p><a href="#end" style="display:block;width:200px;height:20px">The last words</a>';
					document.body.style.margin = '0';
					main.style.cssText = 'margin:0;padding:0 0 100px';
					const foot = Object.assign(document.createElement('nav'), { className: 'foot', textContent: 'Foot' });
					foot.style.cssText = 'height:50px;bottom:0;background:#fff;' + bar;
					(bar.includes('sticky') ? main : document.body).append(foot);
					const end = document.querySelector('main a')!.getBoundingClientRect().bottom + scrollY;
					// Scrolled so that the last words end `scrolled` px above the window's foot.
					scrollTo({ top: end - innerHeight + scrolled, behavior: 'instant' });
				},
				scrolled,
				bar
			);
			return call('endAsLeft');
		};
		const fixed = 'position:fixed;left:0;right:0';
		const under = await left(40, fixed);
		assert.deepEqual(under.under, { at: 'a "The last words"', by: 'nav.foot "Foot"', px: 10 });
		assert.equal(under.scrolled, await browser.execute(() => Math.round(scrollY)), 'nothing was scrolled');
		assert.ok(under.kept <= 1, 'no bar of the browser over a page in a desktop window');
		assert.equal((await left(60, fixed)).under, undefined, 'clear of it');
		assert.equal((await left(40, 'position:fixed;left:300px;right:0')).under, undefined, 'beside it');
		assert.equal((await left(40, 'position:sticky')).under?.by, 'nav.foot "Foot"', 'a bar that sticks');
		await open('clean');
	});

	test('the audit looks at the buttons of the map without scrolling the box round its lowered sheet', async () => {
		await open('ends');
		await browser.execute(() => {
			document.querySelector('main')!.innerHTML =
				'<div class="view" style="position:relative;overflow:hidden;height:300px"><button class="zoom" style="position:absolute;top:220px;width:60px;height:44px">Zoom</button>' +
				'<div class="sheet" style="position:absolute;top:270px;width:100%;height:300px"><button class="handle" aria-expanded="false" style="width:60px;height:30px" aria-label="Raise"></button>' +
				'<a href="#row" class="row" style="position:absolute;top:200px">Row</a></div></div>';
			const box = document.querySelector<HTMLElement>('.view')!;
			box.addEventListener('scroll', () => (box.dataset.scrolled = 'yes'));
		});
		const scrolled = () => browser.execute(async () => {
			await new Promise((done) => setTimeout(done, 300));
			const box = document.querySelector<HTMLElement>('.view')!;
			return [box.scrollTop > 0, box.dataset.scrolled ?? 'no'];
		});
		await audited();
		await call('center', '.zoom');
		const [at] = await scrolled();
		assert.equal(at, false, 'the box is where it was');
		// A row of the sheet itself is still brought into sight as the browser does it: the app then raises the sheet.
		await call('center', '.row');
		assert.deepEqual(await scrolled(), [true, 'yes']);
	});

	test('on iOS the audit never asks for a place past the ends of the page, and still sees its end', async () => {
		await open('ends');
		// What it asks the browser for, and the browser taken for one of iOS where `ios` says so.
		const asked = async (ios: boolean) => {
			const { found, ...tops } = await browser.execute(async (ios) => {
				const tops: number[] = [];
				const { scrollTo } = window;
				const { supports } = CSS;
				window.scrollTo = ((to: ScrollToOptions) => {
					tops.push(to.top!);
					Reflect.apply(scrollTo, window, [to]);
				}) as typeof window.scrollTo;
				CSS.supports = ((...of: [string, string]) => (of[0] === '-webkit-touch-callout' ? ios : Reflect.apply(supports, CSS, of))) as typeof CSS.supports;
				try {
					const found = await window.__ci!.audit();
					const last = document.documentElement.scrollHeight - document.documentElement.clientHeight;
					return { most: Math.max(...tops), least: Math.min(...tops), last, found };
				} finally {
					Object.assign(window, { scrollTo });
					CSS.supports = supports;
				}
			}, ios);
			return { ...tops, end: found.map(sentence).filter((p) => p.startsWith('The end of the page')) };
		};
		// Safari's bars folded: 100 px more show, and `clientHeight` knows nothing of it.
		const fold = () => browser.execute(() => {
			const high = innerHeight + 100;
			Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => high });
			Object.defineProperty(visualViewport!, 'height', { configurable: true, get: () => high });
		});
		// A page longer than its window, its last words under the bar: seen only from its very end.
		await browser.execute(() => {
			document.querySelector('main')!.style.cssText = 'height: auto; padding-bottom: 0';
		});
		const long = await asked(true);
		assert.ok(long.last > 0, 'the page is longer than its window');
		assert.equal(long.most, long.last, 'to its end and no further');
		assert.equal(long.least, 0);
		assert.match(long.end.join(' | '), /^The end of the page stays under the tab bar: li "Six"/);
		await fold();
		assert.equal((await asked(true)).most, long.last - 100, 'to the end there is with the bars folded');
		await open('ends');
		// One that all fits has no other place than its top.
		await browser.execute(() => {
			const main = document.querySelector('main')!;
			main.style.cssText = 'height: 40px';
			main.innerHTML = '<p>Six</p>';
		});
		const short = await asked(true);
		assert.deepEqual([short.most, short.least, short.last], [0, 0, 0]);
		// Nor with the bars folded, where its end reckons to 100 px above its top.
		await fold();
		const folded = await asked(true);
		assert.deepEqual([folded.most, folded.least], [0, 0], 'no place above the top');
		// The others stop by themselves, and are asked as before: none of them takes itself for iOS.
		assert.ok((await asked(false)).most > 0);
		assert.equal(await browser.execute(() => CSS.supports('-webkit-touch-callout', 'none')), false);
	});

	test('the audit finds what sticks to a box that does not scroll, and not where only paint is contained', async () => {
		await open('held');
		const names = () =>
			browser.execute(() =>
				['.hidden .name', '.cured .name', '.cured'].map((css) =>
					Math.round(document.querySelector(css)!.getBoundingClientRect().top)
				)
			);
		// The card starts at 100: its name is due 6 px under that, then under the days at 106.
		assert.deepEqual(await names(), [206, 106, 100]);
		await browser.execute(() => scrollTo(0, 150));
		assert.deepEqual(await names(), [56, 106, -50]);
		const stuck = (await audited()).filter((p) => p.startsWith('Sticks to a box'));
		assert.equal(stuck.length, 1, stuck.join(' | '));
		assert.match(stuck[0]!, /^Sticks to a box that does not scroll: span\.name "Algorithms"$/);
	});

	test('the audit finds the end of a page under the tab bar, not a list that scrolls above it', async () => {
		await open('ends');
		const under = async () => (await audited()).filter((p) => p.startsWith('The end of the page'));
		assert.deepEqual(await under(), [], 'the list is scrolled in its box, which ends above the bar');
		await browser.execute(() => (document.querySelector<HTMLElement>('main')!.style.paddingBottom = '0'));
		assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'its box ends under the bar');
		assert.equal(await browser.execute(() => document.querySelector('.list')!.scrollTop), 0, 'and is put back');
		await browser.execute(() => {
			document.querySelector('main')!.style.paddingBottom = '';
			document.querySelector<HTMLElement>('.list')!.style.overflow = 'visible';
		});
		assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'a list that does not scroll');
		// The map in a low window, once: cut off, with nothing to scroll it.
		await browser.execute(() => (document.querySelector<HTMLElement>('.list')!.style.overflow = 'hidden'));
		assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'a list cut off');
		await browser.execute(() => {
			const list = document.querySelector<HTMLElement>('.list')!;
			list.style.overflow = '';
			list.style.height = '8px';
		});
		assert.match((await under()).join(' | '), /^The end of the page is cut off by its box: li "Six"/, 'a list squeezed above the bar');
		const lastIn = (css: string) =>
			browser.execute((css) => {
				document.querySelector<HTMLElement>('.list')!.style.height = '';
				document.querySelector('.list li:last-child')!.innerHTML = `<p style="margin: 0; overflow: hidden; ${css}"><span>Six</span></p>`;
			}, css);
		await lastIn('font: 14px/1 sans-serif');
		assert.deepEqual(await under(), [], 'a line no higher than its letters');
		await lastIn('width: 1px; height: 1px');
		assert.deepEqual(await under(), [], 'a text for screen readers');
		// Hours with events placed among them: the lowest is the end, not the one that comes last.
		const hours = (free: number) =>
			browser.execute((free: number) => {
				const event = (at: string, text: string) => `<p style="position: absolute; margin: 0; ${at}; font: 14px/20px sans-serif">${text}</p>`;
				document.querySelector('.list')!.innerHTML =
					`<div style="position: relative; height: 300vh">${event(`bottom: ${free}px`, 'Evening')}${event('top: 0', 'Night')}</div>`;
				document.querySelector('main')!.style.paddingBottom = '0';
			}, free);
		await hours(80);
		assert.deepEqual(await under(), [], 'the last event is the first of the day');
		await hours(0);
		assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: p "Evening"/);
	});

	test('the audit finds a page that ends before its content', async () => {
		await open('short');
		const ends = async () => (await audited()).filter((p) => p.startsWith('The page ends'));
		const problems = await ends();
		assert.equal(problems.length, 1, problems.join(' | '));
		assert.match(problems[0]!, /^The page ends \d+px before its content: p\.last "Services"/);
		// What scrolls in a box of its own is reached there, though it is longer than the page.
		await browser.execute(() => document.querySelector('.last')?.remove());
		assert.deepEqual(await ends(), []);
		// On a page no longer than its window as well.
		await browser.execute(() => {
			document.querySelector('main')!.style.cssText = 'height: 40px';
			document.querySelector('.text')!.remove();
		});
		assert.equal((await ends()).length, 1);
	});

	test('the audit lets a fixed bar stand under the end of its page, but not under the window', async () => {
		await open('short');
		const ends = async () => (await audited()).filter((p) => p.startsWith('The page ends'));
		// The end of a page in Firefox on Android once its own bars are gone: the window goes on below it.
		await browser.execute(() => {
			const main = document.querySelector('main')!;
			main.style.cssText = 'height: 40px';
			main.innerHTML =
				'<p style="margin: 0">Paths</p>' +
				'<div class="steps" style="position: fixed; inset: auto 0 10px"><p style="margin: 0"><span class="count">Step 1</span></p></div>';
		});
		assert.deepEqual(await ends(), []);
		await browser.execute(() => (document.querySelector<HTMLElement>('.steps')!.style.bottom = '-40px'));
		assert.match((await ends()).join(' | '), /^The page ends \d+px before its content: span\.count "Step 1"$/, 'under the window');
		const past = await browser.execute(() => Math.round(document.querySelector('.count')!.getBoundingClientRect().bottom - innerHeight));
		assert.ok(past > 1, `${past}`);
		assert.match((await ends())[0]!, new RegExp(`^The page ends ${past}px before`), 'by as much');
		// Firefox on Android: a window's height told late, less than the part of the page on the screen.
		await browser.execute(() => {
			const real = innerHeight;
			const own = Object.getOwnPropertyDescriptor(window, 'innerHeight')!;
			Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => real - 38 });
			Object.assign(window, { ownHeight: () => Object.defineProperty(window, 'innerHeight', own) });
			document.querySelector<HTMLElement>('.steps')!.style.bottom = '10px';
		});
		assert.deepEqual(await ends(), [], 'in the window, whose height is told late');
		await browser.execute(() => (document.querySelector<HTMLElement>('.steps')!.style.bottom = '-40px'));
		assert.equal((await ends()).length, 1, 'under the window, whose height is told late');
		await browser.execute(() => void (window as unknown as { ownHeight(): void }).ownHeight());
		// Firefox's desktop site on a tablet: a script scrolls further than a finger comes, and the part on the screen
		// then starts above the window, what is fixed drawn as much too low. Judged where a finger leaves the page.
		const desktopSite = (stays: boolean) =>
			browser.execute((stays: boolean) => {
				const main = document.querySelector<HTMLElement>('main')!;
				main.style.height = innerHeight + 104 + 'px';
				document.querySelector<HTMLElement>('.steps')!.style.bottom = '10px';
				const real = innerHeight;
				const above = () => (stays ? -104 : Math.min(0, document.documentElement.scrollHeight - real - 104 - scrollY));
				Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => real - 66 });
				Object.defineProperty(visualViewport!, 'height', { configurable: true, get: () => real });
				Object.defineProperty(visualViewport!, 'offsetTop', { configurable: true, get: above });
			}, stays);
		await desktopSite(false);
		assert.deepEqual(await ends(), [], 'where a finger leaves the page');
		await browser.execute(() => (document.querySelector<HTMLElement>('.steps')!.style.bottom = '-40px'));
		assert.equal((await ends()).length, 1, 'under the screen, where a finger leaves the page');
		await desktopSite(true);
		assert.equal((await ends()).length, 1, 'too low wherever the page stands');
		await browser.execute(() => {
			const main = document.querySelector<HTMLElement>('main')!;
			main.style.height = '40px';
			Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => document.documentElement.clientHeight });
			for (const name of ['height', 'offsetTop']) delete (visualViewport as unknown as Record<string, unknown>)[name];
		});
		// The same words in the page itself are past its end.
		await browser.execute(() => (document.querySelector<HTMLElement>('.steps')!.style.cssText = 'margin-top: 60px'));
		assert.match((await ends()).join(' | '), /^The page ends \d+px before its content: span\.count "Step 1"$/, 'not fixed');
	});

	test('the audit finds the last words of a page under a fixed bar', async () => {
		await open('short');
		const under = async (room: string, bar = '') => {
			await browser.execute(
				(room: string, bar: string) => {
					const main = document.querySelector('main')!;
					main.style.cssText = `height: auto; padding-bottom: ${room}`;
					main.innerHTML =
						'<div style="height: 150vh">Library</div><p class="end" style="margin: 0">The last path</p>' +
						`<div class="steps" style="position: fixed; inset: auto 0 0; height: 60px; background: #fff; ${bar}"><p style="margin: 0"><span>Step 1</span></p></div>`;
				},
				room,
				bar
			);
			return (await audited()).filter((p) => /^The (page ends|end of the page)/.test(p));
		};
		assert.deepEqual(await under('60px'), [], 'clear of the bar');
		assert.deepEqual(await under('10px'), ['The end of the page stays under a fixed bar: p.end "The last path" under div.steps "Step 1"']);
		const hidden = ['The end of the page stays under a fixed bar: p.end "The last path" under div.steps "Step 1"'];
		const wide = await browser.execute(() => {
			const range = document.createRange();
			range.selectNodeContents(document.querySelector('.end')!);
			return range.getBoundingClientRect().width;
		});
		assert.deepEqual(await under('10px', `left: ${wide * 0.05}px`), hidden, 'a letter left free by a round end');
		assert.deepEqual(await under('52px'), hidden, 'the lower part of the line');
		assert.deepEqual(await under('10px', `left: ${wide * 0.4}px`), [], 'a round button over a part of the line');
		assert.deepEqual(await under('10px', 'pointer-events: none; visibility: hidden'), [], 'a bar that is not drawn');
		// The page's own box throws right after: what was found stays.
		await browser.execute(() =>
			Object.defineProperty(document.querySelector('main')!, 'getBoundingClientRect', {
				value: () => {
					throw TypeError('no box');
				}
			})
		);
		assert.deepEqual(await under('10px'), hidden, 'beside what cannot be read');
		assert.ok((await audited()).some((p) => /^The audit could not read .*: TypeError: no box$/.test(p)));
	});

	test('the audit finds a fixed heading and its lines that lie under another fixed part for good', async () => {
		await open('headed');
		const covered = async () => (await audited()).filter((p) => p.includes('that cannot be scrolled clear'));
		assert.deepEqual(await covered(), [
			'A heading that cannot be scrolled clear: h2 "Wednesday 30 September" under button.add "Add"',
			'Part of a line by a heading that cannot be scrolled clear: p.count "2 appointments" under nav.tabs "Calendar"'
		]);
		await browser.execute(() => document.querySelector<HTMLElement>('.add')?.style.setProperty('width', '20px'));
		await browser.execute(() => document.querySelector<HTMLElement>('.count')?.style.setProperty('visibility', 'hidden'));
		assert.deepEqual(await covered(), []);
	});

	test('the audit finds a small day that answers in a part of its square only', async () => {
		await open('squares');
		const dead = async () => (await audited()).filter((p) => p.startsWith('A day answers'));
		assert.deepEqual(await dead(), ['A day answers in a part of its square only: button.low "2", 46x13 of 46x48']);
		await browser.execute(() => document.querySelector('.low')?.classList.remove('low'));
		assert.deepEqual(await dead(), []);
	});

	test('the audit finds a colour the browser threw away', async () => {
		await open('lost-colours');
		const lost = async () => (await audited()).filter((p) => p.startsWith('A colour'));
		assert.deepEqual(await lost(), [
			'A colour the browser threw away: background: tint(40% 20) on p.fill "Fill"',
			'A colour the browser threw away: background-color: tint(90% 20) on ::before of p.mark "Mark"',
			'A colour the browser threw away: box-shadow: 0 0 4px tint(40% 20) on p.shade "Shade"'
		]);
		// The page is left as it was, and nothing on it moves.
		const after = await browser.execute(() => ({
			styled: document.querySelectorAll('[style]:not([style=""])').length,
			sheets: document.querySelectorAll('style').length,
			moving: document.getAnimations().length,
			shadow: getComputedStyle(document.querySelector('.shade')!).boxShadow
		}));
		assert.deepEqual(after, { styled: 0, sheets: 1, moving: 0, shadow: 'none' });
		await browser.execute(() => {
			for (const e of document.querySelectorAll('.fill, .mark, .shade')) e.remove();
		});
		assert.deepEqual(await lost(), []);
	});

	test('the audit passes over a formula without a style of its own', async () => {
		await open('lost-colours');
		const box = await browser.execute(() => {
			// In Chrome 90 a formula's elements have no `style`: this one stands for them, before the first fill.
			document.querySelector('main')!.insertAdjacentHTML('afterbegin', '<math class="fill"><mi>x</mi><mo>+</mo><mn>1</mn></math>');
			const formula = document.querySelector('math')!;
			Object.defineProperty(formula, 'style', { value: undefined });
			const { width, height } = formula.getBoundingClientRect();
			return { width, height };
		});
		assert.ok(box.width > 1 && box.height > 1, 'the formula is drawn: ' + JSON.stringify(box));
		const problems = await audited();
		assert.equal(problems.filter((p) => p.startsWith('A colour')).length, 3, problems.join(' | '));
		assert.ok(problems.includes('A colour the browser threw away: background: tint(40% 20) on p.fill "Fill"'));
		assert.deepEqual(problems.filter((p) => p.startsWith('The audit could not read')), []);
	});

	test('the audit tells what it could not read, beside all it found', async () => {
		await open('lost-colours');
		// One of the three, and two buttons of the page, throw at every look: the others are still told.
		await browser.execute(() => {
			const button = Object.assign(document.createElement('button'), { textContent: 'Broken' });
			const mark = document.querySelector('.mark')!;
			mark.after(button);
			for (const e of [mark, button])
				Object.defineProperty(e, 'getBoundingClientRect', {
					value: () => {
						throw TypeError('no box');
					}
				});
			const lone = Object.assign(document.createElement('button'), { textContent: 'Lone' });
			button.after(lone);
			Object.defineProperty(lone, 'closest', {
				value: () => {
					throw TypeError('nothing around it');
				}
			});
		});
		const problems = await audited();
		assert.deepEqual(problems.filter((p) => p.startsWith('A colour')), [
			'A colour the browser threw away: background: tint(40% 20) on p.fill "Fill"',
			'A colour the browser threw away: box-shadow: 0 0 4px tint(40% 20) on p.shade "Shade"'
		]);
		const unread = problems.filter((p) => p.startsWith('The audit could not read'));
		assert.equal(unread.length, 2, problems.join(' | '));
		assert.match(unread[0]!, /^The audit could not read button "Broken" and \d+ more: TypeError: no box$/);
		assert.match(unread[1]!, /^The audit could not read button "Lone" and \d+ more: TypeError: nothing around it$/);
	});

	test('text spacing (WCAG 1.4.12): text in a box of fixed height is cut off, and the style comes away again', async () => {
		await open('checks');
		await browser.execute(() => {
			const box = Object.assign(document.createElement('div'), { id: 'spacing-case' });
			// One word, one line high exactly: line height 1.5 makes it 30 px in a 20 px box.
			const cut = Object.assign(document.createElement('div'), { id: 'cut', textContent: 'Orario' });
			cut.style.cssText = 'height:20px;overflow:hidden;font-size:20px;line-height:20px;width:300px';
			const host = Object.assign(document.createElement('div'), { id: 'shadow-host' });
			host.attachShadow({ mode: 'open' }).innerHTML = '<p style="font-size:20px">Esami</p>';
			box.append(cut, host);
			document.body.append(box);
		});
		const cutOff = (problems: string[]) => problems.some((p) => p.startsWith('Cut off text: div') && p.includes('Orario'));
		assert.ok(!cutOff(await audited('#spacing-case')), 'the word fits its box without the style');
		const put = await call('textSpacing', true);
		assert.equal(put.off, null, 'every text has the four values');
		assert.ok(put.roots >= 2, `the page and the shadow root: ${put.roots}`);
		const inShadow = await browser.execute(() => {
			const p = document.querySelector('#shadow-host')!.shadowRoot!.querySelector('p')!;
			const s = getComputedStyle(p);
			return [s.letterSpacing, s.wordSpacing, s.lineHeight, s.marginBottom].map((v) => Math.round(parseFloat(v) * 100) / 100);
		});
		assert.deepEqual(inShadow, [2.4, 3.2, 30, 40], 'the style reaches inside the shadow root');
		assert.equal((await call('textSpacing', true)).roots, put.roots, 'put in once per root, asked twice');
		const problems = await audited('#spacing-case');
		assert.ok(cutOff(problems), `the box of fixed height cuts its text: ${problems.join(' | ')}`);
		await call('textSpacing', false);
		const left = await browser.execute(
			() =>
				document.querySelectorAll('style[data-ci-spacing]').length +
				document.querySelector('#shadow-host')!.shadowRoot!.querySelectorAll('style[data-ci-spacing]').length
		);
		assert.equal(left, 0, 'taken away from the page and the shadow root');
		assert.ok(!cutOff(await audited('#spacing-case')), 'the word fits again');
	});

	test('a scrollWidth alone cuts no text: it is looked at where it stands', async () => {
		await open('checks');
		const cuts = (width: string, told: number | undefined, inner: string) =>
			browser
				.execute(
					(width, told, inner) => {
						document.querySelector('#stands-case')?.remove();
						const box = Object.assign(document.createElement('div'), { id: 'stands-case' });
						const text = Object.assign(document.createElement('div'), { innerHTML: inner });
						text.style.cssText = `overflow:hidden;white-space:nowrap;font-size:20px;line-height:30px;width:${width}`;
						// Safari 17.5's word: wider than the box, whatever stands in it.
						if (told) Object.defineProperty(text, 'scrollWidth', { get: () => text.clientWidth + told });
						box.append(text);
						document.body.append(box);
					},
					width,
					told,
					inner
				)
				.then(() => audited('#stands-case'))
				.then((problems) => problems.some((p) => p.startsWith('Cut off text')));
		assert.ok(!(await cuts('300px', 5, 'supporto.')), 'whole, whatever the browser says of its width');
		assert.ok(await cuts('60px', undefined, 'supporto.'), 'its last letters are outside the box');
		assert.ok(await cuts('60px;transform:scale(0.5);transform-origin:0 0', undefined, 'supporto.'), 'drawn smaller, they still are');
		assert.ok(await cuts('60px;transform:rotate(90deg)', undefined, 'supporto.'), 'turned, too');
		assert.ok(await cuts('60px;direction:rtl', undefined, 'supporto.'), 'its first letters, where text ends at the left');
		assert.ok(await cuts('300px;height:35px;white-space:normal', undefined, 'uno<br>due'), 'a last line half gone, by its height');
		assert.ok(await cuts('60px', undefined, 'di <b>supporto</b>'), 'so are those of an element in it');
		assert.ok(await cuts('60px', undefined, 'di <i><b style="display:inline-block">supporto</b></i>'), 'however deep');
		assert.ok(await cuts('60px', undefined, 'di <q style="quotes:\'supporto\' \'\'">di</q>'), 'and words of the style sheet');
		assert.ok(await cuts('60px', undefined, 'a <span style="display:inline-block;width:80px;height:9px"></span>'), 'and an element without a letter');
	});

	test('a text in a box that is just opening is looked at once it stands open', async () => {
		await open('checks');
		const opening = (to: string) =>
			browser
				.execute((to) => {
					document.querySelector('#opening-case')?.remove();
					const box = Object.assign(document.createElement('div'), { id: 'opening-case' });
					const text = Object.assign(document.createElement('div'), { textContent: 'Presenza' });
					text.style.cssText = 'overflow:hidden;white-space:nowrap;font-size:20px;line-height:30px;width:20px';
					box.append(text);
					document.body.append(box);
					text.animate([{ width: '20px' }, { width: to }], { duration: 1200, fill: 'forwards' });
				}, to)
				.then(() => audited('#opening-case'))
				.then((problems) => problems.some((p) => p.startsWith('Cut off text')));
		assert.ok(!(await opening('300px')), 'whole at rest');
		assert.ok(await opening('50px'), 'cut off at rest');
	});

	test('text spacing (WCAG 1.4.12): cut text is lost where nothing opens it and it stands whole nowhere, only noted in a link', async () => {
		await open('checks');
		await browser.execute(() => {
			const box = Object.assign(document.createElement('div'), { id: 'cut-case' });
			// Each text on one line ending in an ellipsis, as wide as it is and 4 px more: whole until
			// letter and word spacing widen it.
			const line = (id: string, text: string) => {
				const span = Object.assign(document.createElement('span'), { id, textContent: text });
				span.style.cssText = 'display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:16px;width:max-content';
				return span;
			};
			const row = document.createElement('label');
			row.append(line('in-label', 'Attivo di default, cancella il codice'), Object.assign(document.createElement('input'), { type: 'checkbox' }));
			const toggle = Object.assign(document.createElement('button'), { type: 'button' });
			toggle.setAttribute('role', 'switch');
			toggle.setAttribute('aria-checked', 'false');
			toggle.append(line('in-switch', 'Notifiche delle scadenze'));
			const submit = Object.assign(document.createElement('button'), { type: 'submit' });
			submit.append(line('in-submit', 'Collega le prenotazioni'));
			const link = Object.assign(document.createElement('a'), { href: '#course' });
			link.append(line('in-link', 'Algoritmi e Strutture Dati'));
			const notice = Object.assign(document.createElement('p'), { id: 'notice' });
			notice.append(line('in-notice', 'Il pagamento scade il 23 novembre'));
			// A top bar's title cut to one line, whose words stand whole in the page's heading.
			const bar = line('in-bar', 'Probabilità e Statistica');
			const heading = Object.assign(document.createElement('h2'), { textContent: 'Probabilità e Statistica' });
			// Cut before the style already: in a notice it says nothing whole at any spacing; in a link
			// that opens the thing, it is the design's.
			const before = line('cut-before', 'Un testo lungo tagliato comunque');
			const linked = Object.assign(document.createElement('a'), { href: '#long' });
			linked.append(line('cut-before-link', 'Un titolo lungo tagliato apposta'));
			// Copies that excuse nothing: hidden for screen readers only, behind an inert page, cut themselves.
			const srOnly = Object.assign(document.createElement('div'), { textContent: 'Sede di Monza' });
			srOnly.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
			const inert = Object.assign(document.createElement('div'), { textContent: 'Sede di Milano' });
			inert.inert = true;
			box.append(row, toggle, submit, link, notice, bar, heading, before, linked);
			box.append(line('by-sr-only', 'Sede di Monza'), srOnly, line('by-inert', 'Sede di Milano'), inert);
			box.append(line('cut-twice-1', 'Sede di Bergamo, edificio U7'), line('cut-twice-2', 'Sede di Bergamo, edificio U7'));
			// The same twice with the words in a span inside the cut one: the span is cut by what holds it.
			for (const id of ['cut-inner-1', 'cut-inner-2']) {
				const outer = line(id, '');
				outer.append(Object.assign(document.createElement('span'), { textContent: 'Sede di Lecco, aula 3' }));
				box.append(outer);
			}
			// A clamped heading that holds its link, as a course card's title: the link opens the course.
			const cardTitle = line('card-title', '');
			cardTitle.append(Object.assign(document.createElement('a'), { href: '#card', textContent: 'Reti di Calcolatori' }));
			box.append(cardTitle);
			document.body.append(box);
			for (const span of box.querySelectorAll<HTMLElement>('span[id]')) span.style.width = span.getBoundingClientRect().width + 4 + 'px';
			for (const id of ['#cut-before', '#cut-before-link']) document.querySelector<HTMLElement>(id)!.style.width = '60px';
		});
		const put = await call('textSpacing', true);
		const named = (list: string[], text: string) => list.some((entry) => entry.includes(text));
		for (const text of ['Attivo di default', 'Notifiche delle scadenze', 'Collega le prenotazioni', 'Il pagamento scade'])
			assert.ok(named(put.lost, text), `${text}: ${put.lost.join(' | ')}`);
		assert.ok(named(put.lost, 'Un testo lungo tagliato comunque" (cut already without the spacing)'), `cut before, in a notice: ${put.lost.join(' | ')}`);
		for (const text of ['Sede di Monza', 'Sede di Milano'])
			assert.ok(named(put.lost, text), `${text}: its whole copy is not shown: ${put.lost.join(' | ')}`);
		assert.equal(put.lost.filter((entry) => entry.includes('edificio U7')).length, 2, 'two cut copies excuse neither');
		assert.ok(named(put.lost, 'Sede di Lecco, aula 3'), `two copies cut by what holds them: ${put.lost.join(' | ')}`);
		assert.ok(!named(put.lost, 'Reti di Calcolatori'), 'a heading opened by the link it holds');
		assert.ok(named(put.noted, 'Reti di Calcolatori'), `noted with its link: ${put.noted.join(' | ')}`);
		assert.ok(!named(put.lost, 'Algoritmi'), 'a link opens the course, where its whole name stands');
		assert.ok(named(put.noted, 'Algoritmi e Strutture Dati'), `noted in the link: ${put.noted.join(' | ')}`);
		assert.ok(!named([...put.lost, ...put.noted], 'Probabilità'), 'whole in the heading on the same page');
		assert.ok(!named([...put.lost, ...put.noted], 'Un titolo lungo'), 'cut before, in a link: the design\u2019s');
		assert.deepEqual((await call('textSpacing', true)).lost, [], 'asked again: nothing new to say');
		await call('textSpacing', false);
		assert.equal(await browser.execute(() => document.querySelectorAll('[data-ci-cut]').length), 0, 'the marks taken away too');
		// Room to spare: the same texts, wide enough with the spacing too, lose nothing.
		await browser.execute(() => {
			for (const span of document.querySelectorAll<HTMLElement>('#cut-case span[id]')) span.style.width = '600px';
		});
		const roomy = await call('textSpacing', true);
		assert.deepEqual([roomy.lost, roomy.noted], [[], []]);
		await call('textSpacing', false);
	});

	test('the audit finds what a program writes for a value it does not have, in all a person reads or hears', async () => {
		await open('words');
		const words = async (scope?: string) => (await audited(...(scope ? [scope] : []))).filter((p) => p.startsWith('A value the app did not have: ')).map((p) => p.slice(30));
		assert.deepEqual(await words(), [], 'none in a page as it should be');
		const plant = (html: string) => browser.execute((html: string) => void (document.getElementById('planted')!.innerHTML = html), html);
		for (const [html, found] of [
			['<p>NaN\u00a0€</p>', /^"NaN" in p "NaN €"/],
			['<p>Voto: undefined/30</p>', /^"undefined" in p/],
			['<p>12 <b>null</b> CFU</p>', /^"null" in b/],
			['<p>Entro il Invalid Date</p>', /^"Invalid Date" in p/],
			['<p>[object Object]</p>', /^"\[object Object\]" in p/],
			['<p>(undefined)</p>', /^"undefined" in p/],
			['<p>30NaN</p>', /^"NaN" in p/],
			['<p class="sr">Pagato: null</p>', /^"null" in p/],
			['<button aria-label="Paga NaN €">Paga</button>', /^"NaN" in the aria-label of button/],
			['<img alt="Foto di undefined" width="40" height="40">', /^"undefined" in the alt of img/],
			['<input value="undefined" aria-label="Nome">', /^"undefined" in the value of input/],
			['<textarea aria-label="Nota">Voto: null</textarea>', /^"null" in the value of textarea/],
			['<b id="by" hidden>null</b><button aria-labelledby="by">Paga</button>', /^"null" in the aria-labelledby of button/],
			['<svg width="40" height="40"><title>undefined</title><rect width="40" height="40" /></svg>', /^"undefined" in title/]
		] as [string, RegExp][]) {
			await plant(html);
			const problems = await words();
			assert.equal(problems.length, 1, `${html}: ${problems.join(' | ') || 'nothing found'}`);
			assert.match(problems[0], found);
		}
		await plant('');
		await browser.execute(() => void (document.title = 'undefined · MyBicocca'));
		assert.match((await words())[0] ?? '', /^"undefined" in the title of the page/);
		assert.equal((await words('main button')).length, 1, 'the title of the page counts whatever is looked at');
	});
});
