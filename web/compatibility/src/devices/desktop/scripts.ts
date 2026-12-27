// The only scripts besides the page's bundle that the desktop device sends to a page: fixed strings,
// never built from source code. Arguments travel as JSON.
//   CALL         calls window.__ci[name] in one document (CDP and BiDi, which await promises)
//   START, POLL  the same as a job and its polling (classic WebDriver: Safari, Firefox before 128),
//                so that no HTTP request waits minutes and an abandoned call holds nothing
//   ABORT        ends every call still running in the page (a lease abandoned)
//   ORIGIN       which document this is
//   RELOAD, DOCUMENT  a reload through the page, and the document that follows it
//   PLACE        a new tab's document, waited for until interactive
//   METRICS      the window's sizes, pixel ratio and screen (scaling checks, Safari's windows)
//   SCROLL_BAR   the room a scroll bar takes (Safari's windows)
//   FIREFOX_FRAME  Firefox before 128 sizes its page's frame in its chrome context

/**
 * Which document this is: an id it keeps on its window, which comes back with it from the
 * back-forward cache. Not performance.timeOrigin: WebKit computes that again on every read, from the
 * wall clock and rounded to a millisecond, so a call long enough to see the clock move or the rounding
 * jitter took its own document for another (Safari's widths sweeps, on CI).
 */
const DOC = '(window.__ciDoc || (window.__ciDoc = Math.random().toString(36).slice(2) + Date.now().toString(36)))';
export const ORIGIN = `return ${DOC}`;

/**
 * `[innerWidth, innerHeight, devicePixelRatio, screen.width, screen.height]`, and the screen less
 * the taskbar, Dock or menu bar: `screen.availWidth`, `availHeight`, `availLeft`, `availTop` (the
 * last two Chromium's, Firefox's and WebKit's own: 0 where missing).
 */
const METRICS =
	'return [innerWidth, innerHeight, devicePixelRatio, screen.width, screen.height, screen.availWidth, screen.availHeight, screen.availLeft || 0, screen.availTop || 0]';

/** The width of a scroll bar on this machine: 0 where it is drawn over the page. */
const SCROLL_BAR = `var box = document.createElement('div');
box.style.cssText = 'all: initial; position: fixed; width: 100px; height: 100px; overflow: scroll; visibility: hidden';
document.documentElement.appendChild(box);
var bar = box.offsetWidth - box.clientWidth;
box.remove();
return bar`;

/**
 * The call itself, after `name`, `args` and `timeout` are declared: `work` settles with
 * `{ value }`. It ends itself at its deadline, so that no driver waits on a promise that never
 * settles, and every running call is kept where ABORT finds it.
 */
const RUNNER = `var ci = window.__ci;
if (!ci) return { missing: true, state: document.readyState };
if (typeof ci[name] !== 'function') throw new Error('window.__ci.' + name + ' is not a function');
var pending = window.__ciPending || (window.__ciPending = []);
if (!window.__ciAbort)
	window.__ciAbort = function () {
		var all = pending.splice(0);
		for (var i = 0; i < all.length; i++) all[i](new Error('abandoned'));
	};
var work = new Promise(function (resolve, reject) {
	var timer = setTimeout(function () {
		fail(new Error('window.__ci.' + name + ' timed out'));
	}, timeout);
	function done() {
		clearTimeout(timer);
		var at = pending.indexOf(fail);
		if (at >= 0) pending.splice(at, 1);
	}
	function fail(error) {
		done();
		reject(error);
	}
	pending.push(fail);
	Promise.resolve()
		.then(function () {
			return ci[name].apply(ci, args);
		})
		.then(function (value) {
			done();
			resolve({ value: value === undefined ? null : value });
		}, fail);
});`;

/**
 * `(name, args, expected, timeout)`: `{ value }`, `{ missing }` when the document has no bundle, or
 * `{ moved }` when it is not the document `expected` (ORIGIN's id; null: any).
 */
export const CALL = `var name = arguments[0], args = arguments[1], expected = arguments[2], timeout = arguments[3];
if (expected !== null && ${DOC} !== expected) return { moved: true };
${RUNNER}
return work;`;

/** `(name, args, timeout, id)`: starts the call as job `id`; `{ started, origin }` or `{ missing }`. */
export const START = `var name = arguments[0], args = arguments[1], timeout = arguments[2], id = arguments[3];
${RUNNER}
var jobs = window.__ciJobs || (window.__ciJobs = {});
var job = (jobs[id] = { done: false });
work.then(
	function (result) {
		job.done = true;
		job.value = result.value;
	},
	function (error) {
		job.done = true;
		job.error = String((error && error.message) || error);
	}
);
return { started: true, origin: ${DOC} };`;

/** `(id, origin)`: `{ pending }`, `{ value }`, `{ error }`, or `{ moved }` once that document is gone. */
export const POLL = `var id = arguments[0], origin = arguments[1];
if (${DOC} !== origin) return { moved: true };
var job = (window.__ciJobs || {})[id];
if (!job) return { moved: true };
if (!job.done) return { pending: true };
delete window.__ciJobs[id];
return job.error !== undefined ? { error: job.error } : { value: job.value };`;

export const ABORT = 'if (window.__ciAbort) window.__ciAbort(); return null;';

/**
 * Reloads as a student does, through the page (the service worker answers, as for the reload
 * button), once the script has returned; answers the time origin of the document it leaves.
 */
export const RELOAD = `setTimeout(function () { location.reload(); }, 0); return ${DOC};`;

/** `[id, readyState]` of the document now in the window (ORIGIN's id). */
export const DOCUMENT = `return [${DOC}, document.readyState];`;

/** Before Back or Forward without WebdriverIO's events: answers this document's id, and notes a move told to it. */
export const LEAVING = `window.__ciMoved = false;
addEventListener('popstate', function () { window.__ciMoved = true; }, { capture: true, once: true });
return ${DOC};`;

/** `[id, readyState, told]`: the document now in the window, and whether it was told of the move since LEAVING. */
export const ARRIVED = `return [${DOC}, document.readyState, window.__ciMoved === true];`;

/** `[readyState, href]` of the document in a window: a new tab's first page, once it is interactive. */
export const PLACE = 'return [document.readyState, location.href];';

/** Firefox before 128: the page's frame takes any size, as in its Responsive Design Mode. */
export const FIREFOX_FRAME = `const [width, height, scale] = arguments;
if (scale === 1) Services.prefs.clearUserPref('layout.css.devPixelsPerPx');
else Services.prefs.setStringPref('layout.css.devPixelsPerPx', String(scale));
const frame = gBrowser.selectedBrowser;
for (const [side, length] of [['width', width], ['height', height]])
	for (const bound of ['', 'min-', 'max-']) {
		if (length) frame.style.setProperty(bound + side, length + 'px', 'important');
		else frame.style.removeProperty(bound + side);
	}
if (width) frame.style.setProperty('flex', 'none', 'important');
else frame.style.removeProperty('flex');`;

/** WebDriver's key codes for the keys scenarios press by name. */
const KEYS: Record<string, string> = {
	Enter: '\uE007',
	Escape: '\uE00C',
	Tab: '\uE004',
	Backspace: '\uE003',
	Delete: '\uE017',
	Space: ' ',
	ArrowLeft: '\uE012',
	ArrowUp: '\uE013',
	ArrowRight: '\uE014',
	ArrowDown: '\uE015',
	Home: '\uE011',
	End: '\uE010',
	PageUp: '\uE00E',
	PageDown: '\uE00F',
	Shift: '\uE008',
	Alt: '\uE00A'
};

/**
 * The keys a person presses to move the focus, for a browser's engine. Safari's plain Tab leaves out
 * the links and buttons, until "Press Tab to highlight each item" is turned on, which it is not by
 * default; its users press Option+Tab, which goes round every control. Measured on Safari 27.3.1, macOS 26.7.5 (rented
 * Mac, 24 Dec 2026): in the sign-out, quiz-start, exam-book, pin-create and folder dialogs Tab went from
 * the first button to Chiudi and stayed there, and Option+Tab went round all of each dialog's stops, in
 * order. Other keys, and other engines, are pressed as asked; `Plain Tab` is Tab by itself in Safari too.
 */
export function focusKey(engine: string, key: string): string {
	if (key === 'Plain Tab') return 'Tab';
	if (engine !== 'safari') return key;
	if (key === 'Tab') return 'Alt+Tab';
	if (key === 'Shift+Tab') return 'Shift+Alt+Tab';
	return key;
}

export function keyCode(key: string): string {
	const code = KEYS[key] ?? ([...key].length === 1 ? key : undefined);
	if (code === undefined) throw Error(`No such key: ${key}`);
	return code;
}

export const scrollBar = (s: WebdriverIO.Browser): Promise<number> => s.executeScript(SCROLL_BAR, []);

/** What METRICS reads, by name. */
export async function metrics(session: WebdriverIO.Browser) {
	const [width, height, ratio, screenWidth, screenHeight, availWidth, availHeight, availLeft, availTop] =
		(await session.executeScript(METRICS, [])) as number[];
	return { width, height, ratio, screenWidth, screenHeight, availWidth, availHeight, availLeft, availTop };
}

/** The id in a WebDriver element reference. */
export function elementId(reference: object): string {
	return (reference as Record<string, string>)['element-6066-11e4-a52e-4f735466cecf'];
}
