import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bringIntoView } from './messageInSight.ts';
import { noticeInSight } from './noticeInSight.ts';

vi.mock('./messageInSight.ts', () => ({ bringIntoView: vi.fn() }));

let win: Window & typeof globalThis;
let leave: () => void;
/** What the observer is told, while it listens. */
let tell: ((changes: Partial<MutationRecord>[]) => void) | null;
const get = (id: string) => win.document.getElementById(id) as unknown as HTMLElement;
const press = (id: string) => get(id).dispatchEvent(new win.Event('click', { bubbles: true }));

/** Puts `html` at the top of the form, and tells what observes the dialog. */
function put(html: string) {
	const box = win.document.createElement('div');
	box.innerHTML = html;
	get('form').prepend(box);
	tell?.([{ target: get('form'), addedNodes: [box] as unknown as NodeList }]);
	return box.querySelector('[role="alert"]');
}
const BANNER = '<div role="alert"><p>Not saved</p></div>';

beforeEach(() => {
	win = parseHTML(
		`<html><body><dialog id="dialog" open><form id="form"><input id="input"><button id="more" type="button">+</button>
			<button id="send" type="submit">Send</button></form><footer class="foot"><button id="act"><b id="word">Order</b></button></footer></dialog></body></html>`
	) as unknown as Window & typeof globalThis;
	tell = null;
	vi.stubGlobal('document', { activeElement: null, body: win.document.body });
	vi.stubGlobal('Element', win.Element);
	vi.stubGlobal('HTMLElement', win.HTMLElement);
	vi.stubGlobal(
		'MutationObserver',
		class {
			constructor(private readonly heard: (changes: MutationRecord[]) => void) {}
			observe() {
				tell = (changes) => this.heard(changes as MutationRecord[]);
			}
			disconnect() {
				tell = null;
			}
		}
	);
	vi.mocked(bringIntoView).mockClear();
	leave = noticeInSight(get('dialog')) as () => void;
});
afterEach(() => vi.unstubAllGlobals());

it.each(['act', 'word', 'send'])(
	'shows the banner that answers a press on an action (%s)',
	(id) => {
		press(id);
		const banner = put(BANNER);
		expect(bringIntoView).toHaveBeenCalledExactlyOnceWith(banner);
		put(BANNER);
		expect(bringIntoView).toHaveBeenCalledOnce();
	}
);

it('knows a banner put in the page by itself, without a box round it', () => {
	const banner = win.document.createElement('p');
	banner.setAttribute('role', 'alert');
	banner.textContent = 'Not saved';
	press('act');
	get('form').prepend(banner);
	tell?.([{ target: get('form'), addedNodes: [banner] as unknown as NodeList }]);
	expect(bringIntoView).toHaveBeenCalledExactlyOnceWith(banner);
});

it('shows it for a form sent with Enter', () => {
	get('form').dispatchEvent(new win.Event('submit', { bubbles: true }));
	put(BANNER);
	expect(bringIntoView).toHaveBeenCalledOnce();
});

/** Sends the form as Enter does, the focus being on `on` as the refusal comes. */
function refused(on: string | null) {
	const focus = vi.fn();
	get('send').focus = focus;
	const event = new win.Event('submit', { bubbles: true });
	get('form').dispatchEvent(Object.assign(event, { submitter: get('send') }));
	vi.stubGlobal('document', {
		activeElement: on ? get(on) : win.document.body,
		body: win.document.body
	});
	put(BANNER);
	return focus;
}

it('gives the focus lost with the disabled field to the button that sends the form', () => {
	expect(refused(null)).toHaveBeenCalledExactlyOnceWith({ preventScroll: true });
});

it.each(['input', 'act'])('leaves the focus where it still is (%s)', (id) => {
	expect(refused(id)).not.toHaveBeenCalled();
});

it('a later press on another action does not send the focus to the form', () => {
	const focus = vi.fn();
	get('send').focus = focus;
	const event = new win.Event('submit', { bubbles: true });
	get('form').dispatchEvent(Object.assign(event, { submitter: get('send') }));
	press('act');
	vi.stubGlobal('document', { activeElement: win.document.body, body: win.document.body });
	put(BANNER);
	expect(focus).not.toHaveBeenCalled();
});

it('moves nothing for a banner that comes by itself, or after another press', () => {
	put(BANNER);
	press('act');
	press('more');
	put(BANNER);
	expect(bringIntoView).not.toHaveBeenCalled();
});

it('goes on waiting after a tap on an empty part of the dialog', () => {
	press('act');
	press('form');
	put(BANNER);
	expect(bringIntoView).toHaveBeenCalledOnce();
});

it('waits past other changes, and an alert still empty, for the words', () => {
	press('act');
	put('<span>Sending</span>');
	const alert = put('<p role="alert"></p>')!;
	expect(bringIntoView).not.toHaveBeenCalled();
	alert.textContent = 'Refused';
	tell?.([{ target: alert.firstChild!, addedNodes: [] as unknown as NodeList }]);
	expect(bringIntoView).toHaveBeenCalledExactlyOnceWith(alert);
});

it('lets go of the dialog', () => {
	press('act');
	leave();
	expect(tell).toBeNull();
	press('act');
	get('form').dispatchEvent(new win.Event('submit', { bubbles: true }));
	expect(tell).toBeNull();
});

it.each(['Dialog.svelte', 'Overlay.svelte'])('%s has it while it is open', (component) => {
	const source = readFileSync(new URL(component, import.meta.url), 'utf8');
	expect(source).toContain('{@attach open ? noticeInSight : undefined}');
	expect(source).toMatch(/<footer class=(?:"|\{\[')foot['"]/);
});
