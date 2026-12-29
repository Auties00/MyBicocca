import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { messageInSight } from './messageInSight.ts';

let win: Window & typeof globalThis;
let frames: (() => void)[];
let focused: Element | null;
let scrollTop: number;
/** The scroller's box on the screen, how tall its content is, and which part of the dialog scrolls. */
let bounds: { top: number; bottom: number };
let content: number;
let scrolls: string;
const get = (id: string) => win.document.getElementById(id) as unknown as HTMLElement;

/** `id` stands from `top` to `end` in the scroller's content. */
const place = (id: string, top: number, end: number) =>
	(get(id).getBoundingClientRect = () =>
		({ top: bounds.top + top - scrollTop, bottom: bounds.top + end - scrollTop }) as DOMRect);
const paint = () => {
	for (const frame of frames.splice(0)) frame();
};
const come = (...ids: string[]) => {
	for (const id of ids) messageInSight(() => 'some text')(get(id));
	paint();
};

beforeEach(() => {
	win = parseHTML(
		`<html><body><dialog id="dialog" open><div id="content"><div id="body">
			<form id="form"><div id="field" data-field-box><input id="input"><div id="message"><p>4 to 8 digits</p></div></div>
			<div id="field2" data-field-box><input id="input2"><div id="message2"><p>Not the same</p></div></div></form>
		</div></div></dialog><div data-field-box><p id="page"></p></div></body></html>`
	) as unknown as Window & typeof globalThis;
	frames = [];
	focused = null;
	scrollTop = 0;
	bounds = { top: 16, bottom: 426 };
	content = 700;
	scrolls = 'content';
	Object.defineProperty(win.document, 'activeElement', { configurable: true, get: () => focused });
	vi.stubGlobal('document', win.document);
	vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
	vi.stubGlobal('getComputedStyle', (part: HTMLElement) => ({
		overflowY: part.id === scrolls ? 'auto' : 'visible'
	}));
	for (const id of ['dialog', 'content', 'body']) {
		const part = get(id);
		Object.defineProperty(part, 'scrollHeight', { get: () => content });
		Object.defineProperty(part, 'clientHeight', { get: () => bounds.bottom - bounds.top });
		Object.defineProperty(part, 'scrollTop', {
			get: () => (id === scrolls ? scrollTop : 0),
			set: (to: number) => {
				if (id === scrolls) scrollTop = to;
			}
		});
		part.getBoundingClientRect = () => bounds as DOMRect;
	}
	place('field', 300, 560);
	place('input', 340, 396);
	place('message', 470, 560);
	place('field2', 580, 700);
	place('message2', 660, 700);
});
afterEach(() => vi.unstubAllGlobals());

it.each(['dialog', 'content', 'body'])(
	'shows a message below the edge, where the %s scrolls',
	(part) => {
		scrolls = part;
		come('message');
		expect(scrollTop).toBe(560 + 4 - 410);
	}
);

it('leaves alone what is already in sight, field and all', () => {
	scrollTop = 200;
	come('message');
	expect(scrollTop).toBe(200);
});

it('scrolls back up to the field of a message above', () => {
	scrollTop = 520;
	come('message');
	expect(scrollTop).toBe(296);
});

it('shows the message where its field does not fit with it, from its first line if too tall', () => {
	bounds = { top: 16, bottom: 216 };
	come('message');
	expect(scrollTop).toBe(560 + 4 - 200);
	scrollTop = 0;
	bounds = { top: 16, bottom: 76 };
	come('message');
	expect(scrollTop).toBe(470 - 4);
});

it('keeps the input being typed in, and shows what fits of the message under it', () => {
	bounds = { top: 16, bottom: 216 };
	focused = get('input');
	come('message');
	expect(scrollTop).toBe(340 - 4);
	come('message');
	expect(scrollTop).toBe(340 - 4);
	/* Its form sent and refused, which puts the focus back in the input: the whole message counts. */
	get('form').dispatchEvent(new win.Event('submit'));
	paint();
	expect(scrollTop).toBe(560 + 4 - 200);
});

it('shows one of several: the one of the field being filled in, else the first', () => {
	come('message2', 'message');
	expect(scrollTop).toBe(560 + 4 - 410);
	scrollTop = 0;
	focused = get('input2');
	come('message', 'message2');
	expect(scrollTop).toBe(700 + 4 - 410);
});

it('does nothing outside a dialog, in one that does not scroll, or once the message is gone', () => {
	messageInSight(() => 'some text')(get('page'));
	expect(frames).toHaveLength(0);
	content = 410;
	come('message');
	content = 700;
	messageInSight(() => 'gone')(get('message'));
	get('message').remove();
	paint();
	expect(scrollTop).toBe(0);
	messageInSight(() => 'another')(get('message2'));
	const gone = get('field');
	messageInSight(() => 'gone')(gone);
	gone.remove();
	paint();
	expect(scrollTop).toBe(700 + 4 - 410);
});

it('shows the first again each time the form is sent, wherever the focus is', () => {
	come('message', 'message2');
	scrollTop = 0;
	focused = get('input2');
	const send = () => get('form').dispatchEvent(new win.Event('submit'));
	send();
	paint();
	expect(scrollTop).toBe(560 + 4 - 410);
	get('message').replaceChildren();
	send();
	paint();
	expect(scrollTop).toBe(700 + 4 - 410);
	scrollTop = 0;
	get('message2').replaceChildren();
	send();
	paint();
	expect(scrollTop).toBe(0);
});

it('no longer hears the form once its field is gone', () => {
	const leave = messageInSight(() => undefined)(get('message'));
	if (leave) leave();
	get('form').dispatchEvent(new win.Event('submit'));
	expect(frames).toHaveLength(0);
});

it("every field's message has it", () => {
	const source = readFileSync(new URL('Field.svelte', import.meta.url), 'utf8');
	expect(source).toMatch(/<div class="field" data-field-box>/);
	expect(source).toMatch(/'alerts'[^>]*\{@attach messageInSight\(\(\) => error\)\}/);
});
