// What the page says of itself and lets be done to it (state.ts, layers.ts, textSize.ts, features.ts, drawn.ts, words.ts, inspect.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { PageApi } from './index.ts';
import { WEB, browser, browserName, call, inBrowsers, open, site } from './fixtures/inBrowsers.ts';

/** The part of a component of the app that styles it, as a plain style sheet. */
const styleOf = async (component: string) =>
	/<style>([^]*)<\/style>/.exec(await readFile(join(WEB, 'apps/consumer/src/lib', component), 'utf8'))![1]!.replace(/:global\((.*?)\)/g, '$1');

inBrowsers(() => {
	test("a catalogue row's button of other editions stands 12 px and more from the middle of the programme's link above it", async () => {
		await open('checks');
		const styles = await Promise.all([
			...['tokens.css', 'base.css'].map((file) => readFile(join(WEB, 'packages/styles/src', file), 'utf8')),
			...['ui/Pieces.svelte', 'features/elearning/components/catalog/SearchResults.svelte'].map(styleOf)
		]);
		const near: string[] = [];
		for (const text of [100, 112.5, 130, 200]) {
			const found = await browser.execute(
				async (html: string) => {
					const frame = document.createElement('iframe');
					frame.style.cssText = 'position: fixed; inset: 0 auto auto 0; border: 0; width: 320px; height: 300px';
					frame.srcdoc = html;
					await new Promise((loaded) => {
						frame.onload = loaded;
						document.body.append(frame);
					});
					const box = (css: string) => frame.contentDocument!.querySelector(css)!.getBoundingClientRect();
					const [link, button] = [box('.programme'), box('.editions-toggle')];
					frame.remove();
					return { below: button.top - (link.top + link.height / 2), under: button.left < link.right && button.bottom > link.bottom, high: button.height };
				},
				`<!doctype html><html style="font-size: ${text}%"><style>${styles.join('\n')}</style><body>
				<div class="texts" style="width: 150px"><span class="facts apart"><span class="pieces"><span class="run">
				<span class="piece"><span><a class="programme" href="#p">Informatica</a></span> </span>
				<span class="piece"><button type="button" class="editions-toggle">+1 altra edizione</button> </span></span></span></span></div>`
			);
			if (!found.under || found.below < 12 || found.high < 24) near.push(`text at ${text}%: ${JSON.stringify(found)}`);
		}
		assert.deepEqual(near, []);
	});

	test('the quiz’s bar shows its saving sign and its time whole beside a long name', async () => {
		await open('short');
		const styles = await Promise.all([
			...['tokens.css', 'base.css'].map((file) => readFile(join(WEB, 'packages/styles/src', file), 'utf8')),
			...['AttemptBar', 'SaveStatus', 'Timer'].map((name) => styleOf(`features/quiz/components/${name}.svelte`))
		]);
		const icon = '<svg viewBox="0 0 256 256" width="1.2em" height="1.2em"><path d="M0 0h256v256H0z"/></svg>';
		const long = 'Algoritmi e strutture dati: esercitazione sulla programmazione dinamica';
		const wrong: string[] = [];
		for (const state of ['saving', 'pending', 'offline', 'error'])
			for (const width of [320, 390])
				for (const text of [100, 200]) {
					const found = await browser.execute(
						async (html: string, width: number) => {
							const frame = document.createElement('iframe');
							frame.style.cssText = `position: fixed; inset: 0 auto auto 0; border: 0; width: ${width}px; height: 300px`;
							frame.srcdoc = html;
							await new Promise((loaded) => {
								frame.onload = loaded;
								document.body.append(frame);
							});
							const page = frame.contentDocument!;
							const box = (css: string) => page.querySelector(css)!.getBoundingClientRect();
							const [bar, name, sign, timer, clock] = ['.bar', '.name', '.save svg', '.timer', '.clock'].map(box) as DOMRect[];
							const padding = parseFloat(frame.contentWindow!.getComputedStyle(page.querySelector('.timer')!).paddingRight);
							frame.remove();
							return {
								sign: [sign!.width, sign!.height],
								beside: name!.right <= sign!.left && sign!.right <= timer!.left && timer!.right <= bar!.right,
								time: clock!.right <= timer!.right - padding + 0.5
							};
						},
						`<!doctype html><html style="font-size: ${text}%"><style>${styles.join('\n')}</style><body>
						<header class="bar"><button style="flex: none; width: 40px; height: 40px"></button>
						<div class="titles"><p class="course">${long}</p><p class="name">${long}</p></div>
						<span class="save ${state}" role="status">${icon}<span class="text">Non salvato</span>${state === 'error' ? '<button class="retry">Riprova</button>' : ''}</span>
						<span class="timer calm" role="timer">${icon}<span class="clock">29:46</span></span></header>`,
						width
					);
					if (found.sign.some((side) => Math.abs(side - 18) > 0.5) || !found.beside || !found.time)
						wrong.push(`${state}, ${width} px, text at ${text}%: ${JSON.stringify(found)}`);
				}
		assert.deepEqual(wrong, []);
	});

	test('the bare clip of the lessons\' encoding decodes where the browser says it plays the lessons, and no player is said to have given up', async () => {
		await open('bars');
		assert.equal(await call('playerFailed'), null);
		const clip = await call('decodesClip');
		// Firefox on Linux plays H.264 through the system's FFmpeg: the target jobs install it (devices/desktop/
		// provision.ts), the machine these tests run on may have none. Then both must say so, and not with a
		// decode error, which alone counts as the device's (suite/videoHere.ts). Edge brings its own decoder.
		const plays = await call('playsVideo');
		if (browserName !== 'firefox') assert.ok(plays);
		assert.deepEqual([clip.decoded, clip.code], plays ? [true, null] : [false, 4], JSON.stringify(clip));
		// The player's error view, as Player.svelte draws it, with a media error of its own element.
		const failed = await browser.execute(() => {
			const box = document.createElement('div');
			box.innerHTML = '<video></video><div class="overlay error" role="alert"><p>Impossibile caricare il video.</p><button>Riprova</button></div>';
			document.body.append(box);
			return true;
		});
		assert.ok(failed);
		const shown = await call('playerFailed');
		assert.equal(shown?.text, 'Impossibile caricare il video. Riprova');
		assert.equal(shown?.code, null);
	});

	test('error and empty states, hover-only controls and Italian words', async () => {
		await open('checks');
		await browser.execute(() => document.body.append(Object.assign(document.createElement('span'), { className: 'empty', textContent: '29' })));
		const states = await call('states');
		assert.equal(states.errors.length, 1);
		assert.match(states.errors[0], /Could not load the exams/);
		assert.deepEqual(states.empties, ['No exams planned.']);
		const hover = await call('hoverOnly');
		assert.ok(hover.some((h) => h.includes('"Delete"')), hover.join(' | '));
		// A rule for screens without hover counts only where the browser says it cannot hover, as a
		// headless one on Linux does.
		const noHover = await browser.execute(() => matchMedia('(hover: none)').matches);
		assert.equal(
			hover.some((h) => h.includes('Hidden on mice')),
			noHover,
			`(hover: none) ${noHover ? 'matches' : 'does not match'}: ${hover.join(' | ')}`
		);
		const english = await call('englishUi');
		assert.equal(english.lang, 'en');
		// An interface string left in Italian, from the app's catalogue.
		assert.ok(english.italian.some((w) => w.startsWith('"Prenota" in button')), english.italian.join(' | '));
		// University data in Italian, and a string marked translate=no, are not the interface's.
		assert.ok(!english.italian.some((w) => /Analisi|ottobre|lunedì|Annulla/.test(w)), english.italian.join(' | '));
		// Nor is content marked with another language (Italian, or one the app does not know); what
		// is marked with the page's own, by its primary subtag in any case, is looked at like the rest.
		assert.deepEqual(
			english.italian.filter((w) => w.startsWith('"Prenota"')).sort(),
			[
				'"Prenota" in button "Prenota"',
				'"Prenota" in p.notes "Prenota"',
				'"Prenota" in p.regional "Prenota"',
				'"Prenota" in span.reinstated "Prenota"'
			],
			english.italian.join(' | ')
		);
		// A title piece the page shows as content is content; the rest of the title is looked at.
		await browser.execute(() => (document.title = 'Prenota · Checks'));
		assert.ok(!(await call('englishUi')).italian.some((w) => w.includes('the title')));
		await browser.execute(() => {
			for (const content of document.querySelectorAll('main [lang]')) content.remove();
			document.title = 'Prenota · Checks';
		});
		assert.ok((await call('englishUi')).italian.includes('"Prenota" in the title'));
		// Without the strings to compare against it fails rather than passing.
		site.strings = false;
		try {
			await open('checks');
			await assert.rejects(call('englishUi'), /interface strings could not be read/);
		} finally {
			site.strings = true;
		}
		await open('checks');
		const paint = await call('paintFailures', 2000);
		assert.ok(paint.images.some((i) => i.includes('/missing.png')), paint.images.join(' | '));
		// A web font that is not there fails; a face of local() fonts this system lacks gives way.
		assert.deepEqual(paint.fonts, ['CI Missing Web Font normal normal']);
	});

	test('the lines a picture must show: through what paints nothing, not under what covers them', async () => {
		const lines = async (which: string) => {
			await open('drawn', {}, `?case=${which}`);
			const got = await call('textBoxes', 24);
			return { texts: got.boxes.map((b) => b.text), main: got.boxes.filter((b) => b.main).map((b) => b.text), below: got.below, covered: got.covered };
		};
		// A line hidden on purpose, for screen readers only, is none the picture must show; one a box cuts short still is.
		const heading = await lines('hidden-heading');
		assert.ok(!heading.texts.includes('A heading only read aloud'), heading.texts.join(' | '));
		// A screen reader's words beside a line (an sr-only span, clipped to a pixel), which Chrome's hit test does not miss.
		assert.ok(!heading.texts.includes(', words only read aloud'), heading.texts.join(' | '));
		assert.ok(heading.main.includes('A line shown') && heading.main.includes('A line its box cuts short'), heading.texts.join(' | '));
		// What the browser does not show is left out and counted: a closed details' words, the clamped lines of a
		// preview; a label cut to an ellipsis counts as far as its box shows it. An open details' words count.
		await open('drawn', {}, '?case=cut');
		const cut = await call('textBoxes', 24);
		const texts = cut.boxes.map((b) => b.text);
		assert.ok(!texts.includes('Words of a closed details'), texts.join(' | '));
		assert.ok(texts.includes('About the forum') && texts.includes('Words of an open details'), texts.join(' | '));
		// The preview's lines as far as its two lines show them: none below them (Chrome lays the clamped ones out over the second).
		const preview = cut.boxes.filter((b) => b.text.startsWith('First line of a preview'));
		const twoLines = preview.length ? Math.min(...preview.map((b) => b.top)) + 48 + 1 : 0;
		assert.ok(preview.length >= 2 && preview.every((b) => b.top + b.height <= twoLines), 'the preview as its two lines show it: ' + JSON.stringify(preview));
		// A box one line high: its other lines lie wholly outside it, left out and counted.
		assert.ok(texts.includes('A box one line high') && !texts.includes('Its second line hidden') && !texts.includes('Its third line hidden'), texts.join(' | '));
		const label = cut.boxes.find((b) => b.text.startsWith('A label far longer'));
		assert.ok(label && label.width <= 120.5, 'the label as far as its box shows it: ' + JSON.stringify(label));
		// Safari gives a closed details' words rects, and they are counted as left out; Chrome lays out none.
		assert.ok(cut.leftOut.closed <= 1 && cut.leftOut.clipped >= 2, JSON.stringify(cut.leftOut));
		// So does a clip-path: a line below the cut is none the picture must show, one it shortens counts as far as it shows.
		await open('drawn', {}, '?case=inset');
		const inset = await call('textBoxes', 24);
		assert.deepEqual(inset.boxes.map((b) => b.text).sort(), ['A line above the cut', 'A line the cut shortens'], JSON.stringify(inset));
		const shortened = inset.boxes.find((b) => b.text === 'A line the cut shortens');
		assert.ok(shortened && shortened.height < 11, JSON.stringify(shortened));
		assert.equal(inset.leftOut.clipped, 1);
		// Parts closed until found: the browser skips their words, or gives them no box where it does not know the word
		// (Firefox before 139, Safari before 26.2). Left out and counted, and the chosen part's words judged.
		await open('drawn', {}, '?case=parts');
		const knows = await browser.execute(() => getComputedStyle(document.querySelector('li')!).display !== 'none');
		const parts = await call('textBoxes', 24);
		assert.deepEqual(parts.boxes.map((b) => b.text).sort(), ['Closed', 'Words of the chosen part'], JSON.stringify(parts.leftOut));
		assert.equal(parts.leftOut.untilFound, knows ? 5 : 0);
		// Nor do they reach a screen reader's or a keyboard's user: no part of theirs takes the focus.
		assert.equal(await browser.execute(() => (document.querySelector<HTMLElement>('#folded button')!.focus(), document.activeElement === document.body)), true);
		// What ought to show and does not is still a line the picture must show, and is found blank there: a part whose
		// button says it is open, a list whose open part is missing or empty, words skipped by a style and no word of the app.
		await open('drawn', {}, '?case=parts-broken');
		const broken = (await call('textBoxes', 24)).boxes.map((b) => b.text);
		const skipped = ['Under a button saying open', 'First of a list, none open', 'Second of a list, none open', 'Beside an open part, empty'];
		for (const words of [...(knows ? skipped : []), 'Skipped by a style alone', 'A row that shows']) assert.ok(broken.includes(words), words + ' in ' + broken.join(' | '));
		// A box round a line clips only what it holds: a box fallen to nothing one way is a fault and its words count
		// (judged, and blank), a fixed line beyond the box and a modal dialog opened from inside it count whole.
		await open('drawn', {}, '?case=escaped');
		const escaped = (await call('textBoxes', 24)).boxes.map((b) => b.text);
		for (const words of ['Words of a box fallen to nothing', 'Words of a fixed line beyond its box']) assert.ok(escaped.includes(words.slice(0, 30)), words + ' in ' + escaped.join(' | '));
		await browser.execute(() => (document.getElementById('inside') as HTMLDialogElement).showModal());
		const opened = (await call('textBoxes', 24)).boxes.map((b) => b.text);
		assert.ok(opened.includes('Words of a dialog opened from a small box'.slice(0, 30)), opened.join(' | '));
		// A see-through label or link stretched over a row or a card lets its text count.
		assert.ok((await lines('label')).main.includes('Row under a label'));
		const link = await lines('link');
		assert.ok(link.main.includes('Card under a link') && link.main.includes('Open'), link.texts.join(' | '));
		// A sheet, a ::before that paints and a picture cover it.
		for (const [which, text] of [
			['sheet', 'Row under a sheet'],
			['before', 'Row under a white before'],
			['image', 'Row under an image']
		]) {
			const got = await lines(which);
			assert.ok(!got.texts.includes(text), `${which}: ${text} counted`);
			// And named as covered, with what covers it and how high that is.
			const cover = got.covered.find((c) => c.text === text);
			assert.ok(cover && cover.by && cover.high > 0, `${which}: ${JSON.stringify(got.covered)}`);
		}
		// A sheet with words of its own over the line: the cover named is the sheet, as high as it, not its words.
		const words = await lines('sheet-words');
		const sheet = words.covered.find((c) => c.text === 'Row under a sheet with words');
		assert.ok(sheet && /div\b/.test(sheet.by) && sheet.high >= 100, JSON.stringify(words.covered));
		// The page's own text below the view is counted there; a heading clipped to a pixel is not.
		const below = await lines('below');
		assert.deepEqual([below.main.length, below.below], [0, 2]);
		assert.equal((await lines('hidden-below')).below, 0);
		// The Profile's pane over the page is its own part, the page under its backdrop not; any other dialog is not.
		const pane = await lines('pane');
		assert.ok(pane.main.includes('The pane over the page') && pane.main.includes('Its own text'), pane.texts.join(' | '));
		assert.ok(!pane.texts.includes('Calendar under the pane'), 'the page under the backdrop counted');
		assert.deepEqual((await lines('error')).main, [], 'another dialog over the page passed for the page');
		const shown = await lines('open-dialog');
		assert.ok(shown.texts.includes('The pane over the page') && !shown.main.includes('The pane over the page'), shown.texts.join(' | '));
		assert.ok(shown.main.includes('Row beside a dialog'), shown.texts.join(' | '));
	});

	test('still waits out an animation that ends, and not one that never does', async () => {
		await open('checks');
		await browser.execute(() => {
			document.getElementById('opener')!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 });
			document.getElementById('unnamed')!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, iterations: Infinity });
		});
		const started = Date.now();
		assert.equal(await call('still'), true);
		const waited = Date.now() - started;
		assert.ok(waited >= 300 && waited < 2500, `waited ${waited} ms`);
		const running = await browser.execute(() => document.getAnimations().filter((a) => a.playState === 'running').length);
		assert.equal(running, 1, 'only the endless one runs on');
	});

	test('still names what is moving when its time runs out, and catches a transition started a frame late', async () => {
		await open('checks');
		await browser.execute(() => {
			document.getElementById('opener')!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 5000 });
		});
		const started = Date.now();
		const late = await call('still', 300);
		assert.ok(Date.now() - started < 2000, 'not waited out');
		assert.equal(typeof late, 'string');
		assert.match(late as string, /^still moving after 300 ms: an animation on button/);
		await browser.execute(() => document.getAnimations().forEach((a) => a.cancel()));
		// A transition the next frame starts: two frames go by before the page is looked at.
		const result = await browser.execute(async () => {
			const opener = document.getElementById('opener')!;
			opener.style.transition = 'opacity 400ms';
			// Its style as it is now, so that the change in the next frame transitions from it.
			void getComputedStyle(opener).opacity;
			requestAnimationFrame(() => (opener.style.opacity = '0.5'));
			const start = performance.now();
			const rest = await (window as unknown as { __ci: PageApi }).__ci.still();
			const waited = performance.now() - start;
			return rest === true && waited >= 300 ? true : `${String(rest)} after ${Math.round(waited)} ms`;
		});
		assert.equal(result, true);
	});

	test('source gives the page as HTML', async () => {
		await open('controls');
		const html = await call('source');
		assert.match(html, /^<html lang="en">/);
		assert.match(html, /<button id="save"/);
		assert.match(html, /<\/html>$/);
	});

	test('layout shift: not measured, none, and only what came after a reset', async () => {
		await open('shift');
		if (browserName === 'firefox') {
			const none = await call('layoutShift');
			assert.equal(none.supported, false);
			assert.equal(none.measured, false, 'nothing measured where shifts are not reported');
			return;
		}
		await browser.waitUntil(async () => (await call('layoutShift')).measured, { timeout: 10000 });
		await delay(2500);
		const still = await call('layoutShift');
		assert.equal(still.measured, true);
		assert.equal(still.value, 0, 'a page that does not move');
		await open('shift', {}, '?shift');
		await call('layoutShiftReset');
		await delay(3000);
		const moved = await call('layoutShift');
		assert.equal(moved.measured, true);
		assert.ok(moved.value > 0.1, 'a banner coming in moves the page: ' + JSON.stringify(moved));
		assert.ok(moved.largest, 'names what moved');
		await call('layoutShiftReset');
		assert.equal((await call('layoutShift')).value, 0, 'shifts before the reset are left out');
		assert.ok((await call('layoutShift', { since: 0 })).value > 0.1, 'the whole document still has them');
	});

	test('iconSize: the first icon shown and the size of its chip, or none', async () => {
		await open('checks');
		await browser.execute(() => {
			const main = document.querySelector('main') ?? document.body.appendChild(document.createElement('main'));
			main.insertAdjacentHTML(
				'afterbegin',
				'<ul id="hidden-list" style="display:none"><li><span class="chip sm"><svg width="16" height="16"></svg></span></li></ul>' +
					'<div><span class="chip md"><svg style="width:20px;height:20px"></svg></span></div>' +
					'<div><span class="chip"><svg id="no-size" style="width:24px;height:24px"></svg></span></div>'
			);
		});
		const first = await call('iconSize', 'main .chip svg');
		assert.equal(first?.chip, 'md', 'the hidden sm chip is passed over');
		assert.equal(first?.width, 20);
		assert.equal((await call('iconSize', '#no-size'))?.chip, null, 'a chip without a size');
		assert.equal(await call('iconSize', '#hidden-list svg'), null, 'none shows');
	});

	test('textSize: the median height main\u2019s text is drawn at, a visually hidden heading left out', async () => {
		await open('checks');
		await browser.execute(() => {
			document.body.innerHTML =
				'<main><h1 style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);font-size:40px">Servizi</h1>' +
				'<p style="font-size:1rem">Esami e appelli</p><p style="font-size:1rem">Tasse</p><span style="font-size:0.75rem">nota</span></main>';
			document.documentElement.style.fontSize = '16px';
		});
		const small = await call('textSize');
		assert.ok(small !== null && small >= 14 && small <= 24, `the paragraphs' line, not the hidden 40 px heading: ${small}`);
		await browser.execute(() => (document.documentElement.style.fontSize = '24px'));
		const large = await call('textSize');
		assert.ok(large !== null && large > small! * 1.3, `text set in rem follows the root size: ${small} to ${large}`);
		await browser.execute(() => (document.body.innerHTML = '<main><div style="width:10px;height:10px"></div></main>'));
		assert.equal(await call('textSize'), null, 'no text to measure');
	});

	test('smallTexts: the text set under a size, hidden from screen readers or not, pictures left out', async () => {
		await open('checks');
		await browser.execute(() => {
			document.documentElement.style.fontSize = '16px';
			document.body.innerHTML =
				'<main><p style="font-size:0.6875rem">Undici</p><p style="font-size:0.625rem">Dieci <b>grassetto</b></p>' +
				'<span aria-hidden="true" style="font-size:9px">Nove</span><p style="font-size:9px;visibility:hidden">Nascosto</p>' +
				'<div class="preview" data-palette="x" style="font-size:8px">28,4</div></main>';
		});
		assert.deepEqual(await call('smallTexts', 11), ['10.0px p "Dieci grassetto"', '10.0px b "grassetto"', '9.0px span "Nove"']);
	});

	test('pageGrip: a finger that is to scroll the page starts above a box that scrolls and beside no bar', async () => {
		const grip = async (top: number, bar: number) => {
			await open('clean');
			await browser.execute((top: number, bar: number) => {
				document.body.style.margin = '0';
				document.body.innerHTML = `<div style="height:150vh"><div style="height:${top}vh">Days</div>
					<div style="height:${100 - top}vh;overflow-y:auto"><div style="height:200vh">Hours</div></div></div>
					<nav style="position:fixed;left:0;right:0;bottom:0;height:${bar}vh">Bar</nav>`;
			}, top, bar);
			return call('pageGrip', 0.7);
		};
		assert.equal(await grip(90, 10), 0.7, 'nothing in the way');
		const above = await grip(52, 10);
		assert.ok(above !== null && above > 0.4 && above < 0.52, `above the hours: ${above}`);
		assert.equal(await grip(42, 10), 0.4, 'the highest place');
		const over = await grip(90, 35);
		assert.ok(over !== null && over > 0.55 && over < 0.65, `above the bar: ${over}`);
		assert.equal(await grip(20, 10), null, 'the hours nearly all of it');
	});

	test('scrollTold: where the page stands once it was told of its scroll, and not before; one that cannot move is told at once', async () => {
		await open('checks');
		await browser.execute(() => {
			document.body.style.minHeight = '5000px';
			scrollTo(0, 0);
		});
		await delay(200);
		// In one step of the page's own: no event can have come in between.
		const inOneStep = await browser.execute(() => {
			const ci = (window as unknown as { __ci: PageApi }).__ci;
			return [ci.scrollPlace(300), ci.scrollTold()];
		});
		assert.deepEqual(inOneStep, [300, null]);
		const told = async () => {
			for (let i = 0; i < 40; i++) {
				const at = await call('scrollTold');
				if (at !== null) return at;
				await delay(50);
			}
			return null;
		};
		assert.equal(await told(), 300);
		// A second scroll is not taken for told by the first one's word; and while the page's own listeners hear of it, it is
		// not told yet: the app answers a scroll first.
		const second = await browser.execute(async () => {
			const ci = (window as unknown as { __ci: PageApi }).__ci;
			const heard = new Promise((resolve) => addEventListener('scroll', () => resolve(ci.scrollTold()), { once: true }));
			return [ci.scrollPlace(120), ci.scrollTold(), await heard];
		});
		assert.deepEqual(second, [120, null, null]);
		assert.equal(await told(), 120);
		await call('scrollPlace', 300);
		assert.equal(await told(), 300);
		// Where it stands already nothing moves, and no event comes.
		assert.equal(await call('scrollPlace', 300), 300);
		assert.equal(await told(), 300);
	});

	test('turnMessage: the message alone, under an open modal dialog, missing, and with a control showing through', async () => {
		await open('checks');
		const none = await call('turnMessage');
		assert.equal(none.marked, false);
		assert.equal(none.message, false);
		await browser.execute(() => {
			document.documentElement.setAttribute('data-phone-turned', '');
			const message = document.createElement('div');
			message.className = 'message';
			message.setAttribute('data-turn-message', '');
			message.setAttribute('role', 'alertdialog');
			message.textContent = 'Ruota il telefono';
			message.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#fff';
			document.body.append(message);
			for (const e of document.body.children) if (e !== message) (e as HTMLElement).style.visibility = 'hidden';
		});
		const alone = await call('turnMessage');
		assert.equal(alone.marked, true);
		assert.equal(alone.role, 'alertdialog');
		assert.equal(alone.words, 'Ruota il telefono');
		assert.equal(alone.fills, true);
		assert.deepEqual(alone.through, []);
		assert.deepEqual(alone.reachable, []);
		await browser.execute(() => {
			const dialog = document.createElement('dialog');
			dialog.id = 'turned-sheet';
			dialog.innerHTML = '<input id="kept" value="2468">';
			document.body.append(dialog);
			dialog.showModal();
			document.querySelector<HTMLInputElement>('#kept')!.focus();
			dialog.style.visibility = 'hidden';
			const hidden = document.createElement('span');
			hidden.setAttribute('data-turn-message', '');
			hidden.textContent = 'Ruota il telefono';
			dialog.append(hidden);
		});
		const modal = await call('turnMessage');
		assert.equal(modal.message, true, 'the visible message, not the one for screen readers in the dialog');
		assert.deepEqual(modal.through, [], 'what is inert under the modal dialog does not show through: ' + modal.through.join(', '));
		assert.equal((await call('fieldKept', '#kept'))?.value, '2468', 'the value kept');
		await browser.execute(() => {
			// The fixture has a closed dialog of its own before it.
			document.querySelector<HTMLDialogElement>('#turned-sheet')!.close();
			const button = Object.assign(document.createElement('button'), { id: 'through', textContent: 'Avanti' });
			button.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:30vh;z-index:2147483647;visibility:visible';
			document.body.append(button);
		});
		const through = await call('turnMessage');
		const hitThere = await browser.execute(() => {
			const e = document.elementFromPoint(innerWidth / 10, innerHeight / 10);
			return e ? `${e.localName}#${e.id} ${getComputedStyle(e).visibility}` : 'nothing';
		});
		assert.ok(through.through.some((e) => e.includes('Avanti')), `a control over the message shows through: ${JSON.stringify(through)}; hit at 10 %: ${hitThere}`);
		assert.ok(through.reachable.some((e) => e.includes('Avanti')), 'and can be reached');
		assert.equal(await call('fieldKept', '#missing'), null);
	});

	test('drawn waits for the page\u2019s next frames, and says where none came', async () => {
		await open('checks');
		assert.equal(await call('drawn'), true);
		// The frames of a busy machine, 700 ms late; then none at all.
		const at = await browser.execute(() => {
			const own = window.requestAnimationFrame.bind(window);
			Object.assign(window, { ownFrames: own, late: false });
			window.requestAnimationFrame = (then) => window.setTimeout(() => own(then), 700);
			window.requestAnimationFrame(() => Object.assign(window, { late: true }));
			return (window as unknown as { late: boolean }).late;
		});
		assert.equal(at, false);
		assert.equal(await call('drawn'), true);
		assert.equal(await browser.execute(() => (window as unknown as { late: boolean }).late), true, 'what the page put off to its next frame has run');
		// The clock stands still too: a timer that ends before the clock has come so far is no frame.
		await browser.execute(() => {
			const now = performance.now();
			window.requestAnimationFrame = () => 0;
			Object.assign(performance, { now: () => now });
		});
		assert.equal(await call('drawn', 300), false);
		await browser.execute(() => delete (performance as Partial<Performance>).now);
		await browser.execute(() => (window.requestAnimationFrame = (window as unknown as { ownFrames: typeof requestAnimationFrame }).ownFrames));
	});

	test('attach gives a file field a file and says so to the page, and nothing to another field', async () => {
		await open('checks');
		await browser.execute(() => {
			const form = Object.assign(document.createElement('form'), { id: 'files' });
			form.innerHTML = '<input type="file" hidden><input type="text"><input type="file" class="off" disabled>';
			form.addEventListener('change', (event) => {
				const [file] = (event.target as HTMLInputElement).files ?? [];
				void file.text().then((text) => (form.title = `${file.name} ${file.type} ${text}`));
			});
			document.body.append(form);
		});
		assert.equal(await call('attach', '#files input', 'relazione.pdf', 'application/pdf', '%PDF'), true);
		await browser.waitUntil(() => browser.execute(() => document.querySelector<HTMLElement>('#files')!.title === 'relazione.pdf application/pdf %PDF'));
		for (const css of ['#files input[type=text]', '#files .off', '#files .missing']) assert.equal(await call('attach', css, 'a', 'b', 'c'), false, css);
		await browser.execute(() => document.querySelector('#files')!.remove());
	});

	test('layers: depth, lowest, closer and where the dialog\u2019s parts are', async () => {
		await open('checks');
		assert.equal(await call('depth'), 0);
		assert.equal(await call('lowest'), null);
		assert.equal(await call('closer'), null);
		await call('seek', { css: '#opener' });
		await browser.$('[data-ci-target]').click();
		await browser.waitUntil(async () => (await call('depth')) === 1);
		assert.equal(await call('lowest'), '[data-ci-lowest]');
		assert.equal(await call('exists', '#close[data-ci-lowest]'), true, 'the button nearest the bottom');
		assert.ok(await call('saying', '[data-ci-lowest]'));
		assert.equal(await call('saying', '#none'), null);
		assert.equal(await call('closer'), '[data-ci-closer]');
		assert.equal(await call('exists', '#close[data-ci-closer]'), true);
		const places = await call('dialogPlaces');
		assert.deepEqual(await call('dialogPlaces'), places, 'a still dialog is in the same place');
		assert.ok(places.parts.length >= 3, 'the dialog, its heading and buttons');
		const stands = await call('standing');
		assert.deepEqual(await call('standing'), stands, 'a still page is in the same place');
		assert.equal(stands.dialog, true);
		assert.ok(stands.over[0].right > stands.over[0].left && stands.over[0].radius >= 0, 'the dialog stands over the page');
		const added = (opacity: string, times = 0) =>
			browser.execute((opacity: string, times: number) => {
				document.getElementById('ci-added')?.remove();
				const bar = document.createElement('div');
				bar.id = 'ci-added';
				bar.style.cssText = `position: fixed; left: 7px; top: 9px; width: 11px; height: 3px; opacity: ${opacity}`;
				bar.append(document.createElement('i'));
				document.body.append(bar);
				// -1: without an end (a script's answer cannot carry Infinity).
				if (times) bar.animate?.([{ transform: 'none' }, { transform: 'translateX(40px)' }], { duration: 60_000, iterations: times < 0 ? Infinity : times });
				return { sees: !!bar.checkVisibility, animates: !!document.getAnimations };
			}, opacity, times);
		if ((await added('0')).sees) assert.deepEqual(await call('standing'), stands, 'what is not drawn does not count');
		await added('1');
		assert.notDeepEqual(await call('standing'), stands, 'what is drawn does');
		if ((await added('1', -1)).animates) assert.deepEqual(await call('standing'), stands, 'nor what never rests, nor what is in it');
		await added('1', 1);
		assert.notDeepEqual(await call('standing'), stands, 'a movement that ends does');
		await browser.execute(() => document.getElementById('ci-added')?.remove());
	});

	test('mainTexts: what the page shows besides its heading', async () => {
		await open('words');
		const texts = await call('mainTexts');
		assert.ok(texts.includes('Paga') && texts.some((text) => text.startsWith('Annullato')), texts.join(' | '));
		assert.ok(!texts.includes('Tasse') && !texts.includes('NaN €'), 'neither its heading nor what is hidden');
		await browser.execute(() => {
			for (const e of document.querySelectorAll<HTMLElement>('main > :not(h1)')) e.style.setProperty('display', 'none', 'important');
		});
		assert.deepEqual(await call('mainTexts'), [], 'nothing where only the heading is left');
	});

	test('plainTexts: what any print holds as text, with how far down it stands', async () => {
		await open('words');
		const html = `<style>main p { font: 400 16px 'Instrument Sans Variable', sans-serif; margin: 0 }</style><p>Prima <b style="font-weight: 700">forte</b> dopo</p>
			<p style="font-weight: 600">Titolo</p><p style="font-style: italic">Corsivo</p><p style="font-family: Newsreader Variable">Voto</p><p hidden>Nascosto</p><p>Ultima</p>`;
		await browser.execute((html) => void (document.querySelector('main')!.innerHTML = html), html);
		const texts = await call('plainTexts');
		assert.deepEqual(texts.map(({ text }) => text), ['Prima', 'dopo', 'Ultima']);
		await browser.execute(() => {
			const style = document.createElement('style');
			style.textContent = '@media screen, print { .no { display: none } } @media print { @supports (display: grid) { .cancel { display: none } } }';
			document.querySelector('main')!.append(style);
			document.querySelector('main > p:last-of-type')!.innerHTML = 'Ultima<span class="cancel"> Puoi annullarla</span>';
		});
		assert.deepEqual((await call('plainTexts')).map(({ text }) => text), ['Prima', 'dopo', 'Ultima'], 'without what the app hides on paper');
		await browser.execute(() => {
			document.querySelector('main')!.insertAdjacentHTML('afterbegin', '<h1>Piano  di <b>studi</b></h1>');
		});
		assert.equal(await call('mainHeading'), 'Piano di studi');
		await browser.execute(() => {
			document.querySelector('main h1')!.setAttribute('style', 'position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden');
		});
		assert.equal(await call('mainHeading'), '', 'none where it is for screen readers alone');
		assert.ok(texts[2].bottom > texts[0].bottom, JSON.stringify(texts));
	});

	test('contentTexts: what stands below the heading and what is around it, heard or only seen', async () => {
		await open('words');
		const html = `<header><a href="#">Tasse</a><h1>Terza rata</h1><p>Contributo</p></header>
			<article><header><b>PS</b></header><span class="sr">Probabilit\u00e0</span><i role="img" aria-label="Pagata">.</i></article>`;
		await browser.execute((html: string) => void (document.querySelector('main')!.innerHTML = html), html);
		assert.deepEqual(await call('contentTexts', false), ['PS', '.']);
		assert.deepEqual(await call('contentTexts', true), ['PS', 'Probabilit\u00e0', '.', 'Pagata']);
		await browser.execute(() => document.querySelector('article')!.remove());
		assert.deepEqual(await call('contentTexts', true), [], 'none where the head alone is left');
		// A booking in its pane over the bookings: its own words are the page's, never the list's behind it.
		await browser.execute(() => {
			document.querySelector('main')!.insertAdjacentHTML('beforeend', '<ul><li>Fisica</li></ul><dialog open class="wide-side"><header><h2>Analisi</h2></header><div>Aula <b>U4</b></div></dialog>');
		});
		assert.deepEqual(await call('contentTexts', false), ['Aula', 'U4']);
		assert.deepEqual(await call('mainTexts'), ['Analisi', 'Aula', 'U4']);
		await browser.execute(() => document.querySelector('main dialog')!.removeAttribute('open'));
		assert.deepEqual(await call('contentTexts', false), ['Fisica'], 'closed, the list');
	});

	test('lowest: a menu\u2019s last control too, as open for the page and not drawn as any other', async (t) => {
		await open('checks');
		const has = await browser.execute(() => {
			if (!('showPopover' in HTMLElement.prototype)) return false;
			const menu = document.createElement('div');
			menu.popover = 'auto';
			menu.innerHTML = '<button id="first" style="display:block;height:40px;width:120px">Uno</button><button id="last" style="display:block;height:40px;width:120px">Due</button>';
			document.body.append(menu);
			menu.showPopover();
			return true;
		});
		if (!has) return t.skip('This browser has no popover of its own');
		assert.equal(await call('lowest'), '[data-ci-lowest]');
		assert.equal(await call('exists', '#last[data-ci-lowest]'), true, 'the menu\u2019s last');
		assert.equal(await call('closer'), null, 'and a menu has no close button');
		assert.equal(await call('seek', { css: '[data-ci-lowest]' }), 'found');
		await browser.execute(() => {
			document.querySelector('[data-ci-lowest]')!.parentElement!.style.opacity = '0';
		});
		// Firefox goes on reporting the opacity a menu faded in from.
		const unseen = browserName === 'firefox' ? 'found' : 'missing';
		assert.equal(await call('seek', { css: '[data-ci-lowest]' }), unseen, 'a menu that opened invisible');
	});

	test('closer: the close button in sight, rounded or not, over one half scrolled away', async () => {
		await open('checks');
		await browser.execute(() => {
			const dialog = document.createElement('dialog');
			dialog.innerHTML =
				'<div style="height:120px;width:200px;overflow:auto"><button id="cut" aria-label="Chiudi" style="display:block;height:40px;width:40px;border-radius:20px">x</button><div style="height:400px"></div></div>' +
				'<button id="plain" style="height:40px;width:120px;border-radius:20px">Annulla</button>';
			document.body.append(dialog);
			dialog.showModal();
		});
		await call('closer');
		assert.equal(await call('exists', '#cut[data-ci-closer]'), true, 'both in sight: the first');
		await browser.execute(() => (document.querySelector('#cut')!.parentElement!.scrollTop = 20));
		await call('closer');
		assert.equal(await call('exists', '#plain[data-ci-closer]'), true, 'the first half away: the other');
		// In a sheet that can go back, Cancel leads to the page before and closes nothing.
		await browser.execute(() => {
			const back = Object.assign(document.createElement('button'), { textContent: 'x' });
			back.setAttribute('aria-label', 'Indietro');
			document.querySelector('#plain')!.before(back);
		});
		await call('closer');
		assert.equal(await call('exists', '#cut[data-ci-closer]'), true, 'the close button, scrolled to as it is pressed');
		await browser.execute(() => document.querySelector('[aria-label=Indietro]')!.remove());
	});

	test('closer: on a page the browser zoomed, the one in the part that shows', async () => {
		await open('checks');
		// The part that shows begins at the close button's middle, as a stand-in: the window's own shows all of it.
		const zoom = (scale: number, asked: number) =>
			browser.execute(
				(scale, asked) => {
					let meta = document.querySelector('meta[name="viewport"]');
					if (!meta) document.head.append((meta = Object.assign(document.createElement('meta'), { name: 'viewport' })));
					meta.setAttribute('content', `width=device-width, initial-scale=${asked}`);
					const cut = document.querySelector('#cut')!.getBoundingClientRect();
					const top = (cut.top + cut.bottom) / 2;
					Object.defineProperty(window, 'visualViewport', {
						configurable: true,
						value: {
							width: innerWidth,
							height: innerHeight - top,
							scale,
							offsetLeft: 0,
							offsetTop: top,
							pageLeft: scrollX,
							pageTop: scrollY + top
						}
					});
				},
				scale,
				asked
			);
		await browser.execute(() => {
			const dialog = document.createElement('dialog');
			dialog.innerHTML =
				'<button id="cut" aria-label="Chiudi" style="display:block;height:40px;width:40px">x</button>' +
				'<p style="height:80px">Codice di validazione</p><button id="plain" style="height:40px;width:120px">Annulla</button>';
			document.body.append(dialog);
			dialog.showModal();
		});
		await zoom(1, 1);
		await call('closer');
		assert.equal(await call('exists', '#cut[data-ci-closer]'), true, 'at the scale asked, the window shows all: the first');
		await zoom(0.65, 0.45);
		await call('closer');
		assert.equal(await call('exists', '#plain[data-ci-closer]'), true, 'zoomed, the first cut by the top of what shows: the other');
		await zoom(0.46, 0.45);
		await call('closer');
		assert.equal(await call('exists', '#cut[data-ci-closer]'), true, 'within 0.02 of the scale asked: the first again');
	});

	test('the window: reachable, center, a keyboard over the page, go', async () => {
		await open('controls');
		assert.equal(await call('reachable', '#save'), true);
		assert.equal(await call('reachable', '#far'), false, 'far below the window');
		assert.equal(await call('center', '#nothing'), false);
		assert.equal(await call('center', '#far'), true);
		assert.equal(await call('reachable', '#far'), true);
		assert.equal(await call('fakeKeyboard', { height: 200, offsetTop: 0 }), true);
		assert.equal((await call('viewport')).visual.height, 200);
		assert.equal(await call('reachable', '#far'), false, 'under the keyboard');
		await call('fakeKeyboard', null);
		assert.notEqual((await call('viewport')).visual.height, 200);
		assert.equal(await call('reachable', '#far'), true);
		await call('go', '/fixtures/clean.html');
		await browser.waitUntil(async () => /\/fixtures\/clean\.html$/.test(await browser.getUrl()));
		// Loaded again in place: another document, a reload by the browser's word, what the page kept for the entry there.
		await browser.execute(() => {
			history.replaceState({ kept: 7 }, '', '#part');
			Object.assign(window, { old: true });
		});
		await call('loadAgain');
		await browser.waitUntil(() => browser.execute(() => !('old' in window) && document.readyState === 'complete'));
		assert.deepEqual(await browser.execute(() => [location.hash, (history.state as { kept: number }).kept, (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type]), ['#part', 7, 'reload']);
	});

	test('the service worker and the map say what became of them', async () => {
		await open('clean');
		const worker = await call('workerState');
		assert.ok(!('controlled' in worker) || worker.controlled === false);
		assert.notEqual(worker.error, '', 'why no worker runs: ' + JSON.stringify(worker));
		// Each worker by its own state.
		await browser.execute(() => {
			const registration = { installing: null, waiting: { state: 'installed' }, active: { state: 'activated' } };
			Object.defineProperty(navigator.serviceWorker, 'getRegistrations', { configurable: true, value: async () => [registration] });
		});
		assert.deepEqual((await call('workerState')).states, [{ installing: null, waiting: 'installed', active: 'activated' }]);
		await open('map', { noWebGL: true });
		const fallback = await call('map');
		assert.equal(fallback.webgl2, false);
		assert.equal(fallback.draws, 0);
		assert.equal(fallback.drawn, false);
		assert.equal(fallback.fallback, 'The map cannot be drawn on this device.');
		await open('map');
		const drawn = await call('map');
		// Where this browser draws WebGL the fixture draws; elsewhere it shows the fallback.
		if (drawn.draws > 0) {
			assert.equal(drawn.drawn, true);
			assert.equal(drawn.fallback, null);
		} else assert.equal(drawn.fallback, 'The map cannot be drawn on this device.');
	});

	test('a page with the map is finished once the map is ready, or says it cannot be drawn', async () => {
		// The fixture's own end first: its map drawn, or its note.
		await open('map');
		assert.equal(await call('pending'), true);
		await open('map', { noWebGL: true });
		assert.equal(await call('pending'), true, 'the note is there, the map never is ready');
		const canvas = (classes: string) =>
			browser.execute((to: string) => {
				document.querySelector('.failed')?.remove();
				document.getElementById('canvas')!.className = to;
			}, classes);
		// Before the map's code has loaded the container has the app's class alone.
		await canvas('canvas');
		assert.equal(await call('pending'), 'the map is not ready');
		await canvas('canvas maplibregl-map');
		assert.equal(await call('pending'), 'the map is not ready');
		// Ready, the app's classes replace MapLibre's.
		await canvas('canvas ready');
		assert.equal(await call('pending'), true);
	});

	test('a page with a lesson player is finished once its bar or its failure notice is there', async () => {
		await open('clean');
		assert.equal(await call('pending'), true);
		const player = (inside: string) =>
			browser.execute((html: string) => {
				document.querySelector('.stage')?.remove();
				document.body.insertAdjacentHTML('beforeend', `<div class="stage"><video></video>${html}</div>`);
			}, inside);
		await player('<div class="overlay" role="status"></div>');
		assert.equal(await call('pending'), 'the lesson player shows neither its bar nor its failure notice yet');
		assert.equal(await call('pending', false), true, 'a caller that waits for the controls itself');
		await player('<div class="center"></div><div class="controls"><input class="scrub" type="range"></div>');
		assert.equal(await call('pending'), true);
		await player('<div class="overlay error" role="alert"><p class="error-title">Video non disponibile</p></div>');
		assert.equal(await call('pending'), true);
		assert.equal((await call('states')).errors.length, 1, 'the notice is an error of the page');
		assert.deepEqual((await call('states', '.stage > .overlay.error')).errors, [], 'but the one let through');
	});

	test('inspect, layout shift and the rest answer JSON', async () => {
		await open('controls');
		const state = await call('inspect', '#save');
		assert.equal(state.violation, undefined, JSON.stringify(state));
		assert.equal(state.selector, '#save');
		assert.equal((await call('inspect', '#nothing')).violation, 'Missing #nothing');
		// Covered: the point and what lies there, top first, with their boxes.
		await browser.execute(() => {
			const r = document.getElementById('save')!.getBoundingClientRect();
			const cover = document.createElement('div');
			cover.className = 'cover';
			cover.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;z-index:9`;
			document.body.append(cover);
		});
		const covered = await call('inspect', '#save');
		assert.match(covered.violation ?? '', /^Control covered by DIV cover$/);
		assert.equal(covered.point?.length, 2);
		assert.match(covered.under?.[0] ?? '', /^DIV cover \[[\d.-]+,[\d.-]+,[\d.-]+,[\d.-]+\]$/);
		assert.ok((covered.under ?? []).some((e) => e.startsWith('BUTTON')), JSON.stringify(covered.under));
		await browser.execute(() => document.querySelector('.cover')!.remove());
		const shift = await call('layoutShift');
		assert.equal(typeof shift.value, 'number');
		assert.equal(shift.supported, browserName !== 'firefox');
		assert.equal(await call('pending'), true);
		assert.equal(await call('frame'), true);
		assert.match(await call('url'), /\/fixtures\/controls\.html$/);
		assert.equal(typeof (await call('map')).webgl2, 'boolean');
		assert.deepEqual(site.errors.filter((e) => e.kind === 'setup'), []);
	});
});
