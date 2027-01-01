// The app's own messages (toasts.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browser, call, inBrowsers, open } from './fixtures/inBrowsers.ts';

inBrowsers(() => {
	test('toastOver names a toast that keeps a finger from the marked control, and only that', async () => {
		await open('checks');
		await browser.execute(() => {
			const add = (id: string, text: string, css: string) => {
				const b = Object.assign(document.createElement('button'), { id, textContent: text });
				b.style.cssText = 'position:fixed;height:40px;width:160px;' + css;
				document.body.append(b);
			};
			add('tag', 'Collega tag', 'left:20px;bottom:20px');
			add('corner', 'Angolo', 'left:310px;bottom:60px');
			add('twin-free', 'Gemello', 'left:20px;top:20px');
			add('twin-under', 'Gemello', 'left:200px;bottom:20px');
			const toaster = Object.assign(document.createElement('section'), { className: 'toaster' });
			toaster.innerHTML = '<ol style="margin:0;padding:0"><li class="toast success">Tag <b>scollegato.</b> <button aria-label="Chiudi">x</button></li></ol>';
			toaster.style.cssText = 'position:fixed;left:0;width:420px;bottom:16px;height:56px;z-index:10;background:#fff';
			document.body.append(toaster);
		});
		assert.equal(await call('seek', { css: '#tag' }), 'found');
		assert.equal(await call('toastOver'), 'Tag scollegato. x', 'a toast over the whole control');
		assert.equal(await call('seek', { css: '.toaster button[aria-label=Chiudi]' }), 'found');
		assert.equal(await call('toastOver'), null, "the toast's own button is pressed at once");
		assert.equal(await call('seek', { css: '#corner' }), 'found');
		assert.equal(await call('toastOver'), null, 'a toast over a corner leaves a column to press');
		assert.equal(await call('seek', { css: 'button', text: 'Gemello' }), 'found');
		assert.equal(await call('toastOver'), null, 'the free one of two matches is the one marked');
		await browser.execute(() => (document.querySelector<HTMLElement>('.toast')!.style.opacity = '0'));
		assert.equal(await call('seek', { css: '#tag' }), 'found');
		assert.equal(await call('toastOver'), null, 'a toast faded out');
		await browser.execute(() => document.querySelector('.toaster')!.remove());
		assert.equal(await call('toastOver'), null, 'no toast');
	});

	test('keepToast keeps a message up from the moment it comes, also where the focus is taken from it, until letToastGo', async () => {
		await open('checks');
		// As the app's: gone 600 ms after nothing in it has the focus any more.
		const shows = (text: string) =>
			browser.execute((text) => {
				const toaster = Object.assign(document.createElement('section'), { className: 'toaster' });
				toaster.innerHTML = '<ol><li class="toast"><p class="message"></p><button aria-label="Ignora">x</button></li></ol>';
				toaster.querySelector('p')!.textContent = text;
				let timer = setTimeout(() => toaster.remove(), 600);
				toaster.addEventListener('focusin', () => clearTimeout(timer));
				toaster.addEventListener('focusout', () => (timer = setTimeout(() => toaster.remove(), 600)));
				document.body.append(toaster);
			}, text);
		const there = () => browser.execute(() => !!document.querySelector('.toaster'));
		const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
		assert.equal(await call('letToastGo'), null, 'nothing was kept');
		await call('keepToast', 'Giulia aggiunto');
		await shows('Tag scollegato');
		await wait(1500);
		assert.equal(await there(), false, 'another message goes by itself');
		await shows('Calendario di Giulia aggiunto');
		await wait(500);
		await browser.execute(() => (document.activeElement as HTMLElement).blur());
		await wait(1500);
		assert.equal(await there(), true, 'kept, and given back the focus it lost');
		const kept = await call('letToastGo');
		assert.equal(kept?.said, 'Calendario di Giulia aggiuntox');
		assert.ok(kept.ms >= 1500, String(kept.ms));
		await wait(1500);
		assert.equal(await there(), false, 'its time runs on once it is let go');
		await call('keepToast', 'Giulia aggiunto');
		await shows('Calendario di Giulia aggiunto');
		await wait(500);
		await call('letToastGo', true);
		await wait(1500);
		assert.equal(await browser.execute(() => document.activeElement?.getAttribute('aria-label')), 'Ignora', 'kept for its own button');
		await browser.execute(() => document.querySelector('.toaster')!.remove());
	});

	test('holdToast gives a message\u2019s own button the focus, and nothing else', async () => {
		await open('checks');
		await browser.execute(() => {
			const toaster = Object.assign(document.createElement('section'), { className: 'toaster' });
			toaster.innerHTML = '<ol><li class="toast">Tag <b>aggiunto</b> <button class="let-go" aria-label="Ignora"></button></li></ol>';
			document.body.append(toaster, Object.assign(document.createElement('button'), { className: 'let-go', id: 'elsewhere' }));
		});
		const focused = () => browser.execute(() => document.activeElement?.getAttribute('aria-label') ?? null);
		assert.equal(await call('holdToast', '#elsewhere'), null, 'a control of the page');
		assert.equal(await call('holdToast', '.toaster .missing'), null, 'no such control');
		assert.equal(await focused(), null);
		assert.equal(await call('holdToast', '.let-go'), 'Tag aggiunto');
		assert.equal(await focused(), 'Ignora');
		await browser.execute(() => {
			document.querySelector<HTMLElement>('.toaster .let-go')!.blur();
			document.querySelector<HTMLButtonElement>('.toaster .let-go')!.disabled = true;
		});
		assert.equal(await call('holdToast', '.let-go'), null, 'a button that takes no focus');
		await browser.execute(() => {
			document.querySelector('.toaster')!.remove();
			document.querySelector('#elsewhere')!.remove();
		});
	});
});
