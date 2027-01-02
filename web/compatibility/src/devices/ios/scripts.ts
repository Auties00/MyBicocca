// The only scripts the iOS device sends to a page: fixed strings that reach `window.__ci` and read
// the document's state (address, readyState, viewport, media queries, the focused field's value). No
// function source is ever sent.

import { TARGET } from '../../page/contract.ts';

/**
 * Reaches `window.__ci` and starts a call; an answer that is a promise is kept for polling. An error is
 * given with its own words: Safari's stack does not hold them, as Chromium's does.
 */
export const START = `var id = arguments[0], name = arguments[1], args = arguments[2];
if (!window.__ci || typeof window.__ci[name] !== 'function') return { missing: true };
var calls = window.__ciCalls || (window.__ciCalls = {});
var call = calls[id] = { done: false };
var answer;
var say = function (e) { var s = e && e.stack; return String(!s ? e : s.indexOf(e.message) < 0 ? e + '\\n' + s : s); };
try { answer = window.__ci[name].apply(window.__ci, args); }
catch (e) { delete calls[id]; return { done: true, error: say(e) }; }
if (answer && typeof answer.then === 'function') {
  answer.then(function (v) { call.done = true; call.value = v === undefined ? null : v; },
    function (e) { call.done = true; call.error = say(e); });
  return { pending: true };
}
delete calls[id];
return { done: true, value: answer === undefined ? null : answer };`;
/** Reads a pending call; a document that unloaded no longer has it. */
export const POLL = `var calls = window.__ciCalls, call = calls && calls[arguments[0]];
if (!call) return { gone: true };
if (!call.done) return { pending: true };
delete calls[arguments[0]];
return call;`;
/** The document: its address, a token of its own (a new document has a new one), its state. */
export const DOC = `if (!window.__ciDoc) window.__ciDoc = Math.random().toString(36).slice(2);
return { url: location.href, token: window.__ciDoc, ready: document.readyState };`;
/** The viewport, its visible part placed as page/dom.ts \`visibleOffset\` places it (Safari's offsetTop is not where it starts). */
export const VIEWPORT = `var v = window.visualViewport;
return { innerWidth: innerWidth, innerHeight: innerHeight, devicePixelRatio: devicePixelRatio,
  visual: v ? { offsetLeft: v.pageLeft - scrollX, offsetTop: v.pageTop - scrollY, width: v.width, height: v.height, scale: v.scale }
    : { offsetLeft: 0, offsetTop: 0, width: innerWidth, height: innerHeight, scale: 1 },
  scrollX: scrollX, scrollY: scrollY };`;
/**
 * Whether the page lies on its side, whatever covers it: the keyboard makes innerHeight smaller on an iPad,
 * and an upright page is then wider than it is high (810x781, iPadOS 15.5). Firefox on iOS 27.2 lays the page
 * itself out above the keyboard, and the media query says "landscape" of an upright iPhone (402x324): a device
 * that says it stands upright, with a page no wider than its short side (`screen` never turns on iOS), does.
 */
export const LANDSCAPE = `if (!matchMedia('(orientation: landscape)').matches) return false;
if (window.orientation % 180 !== 0) return true;
var zoom = window.visualViewport ? Math.max(1, visualViewport.scale) : 1;
return innerWidth * zoom > Math.min(screen.width, screen.height) + 1;`;
/** Whether the control the press was aimed at is a field to type in and has the focus, a same-origin frame's too. */
export const MARKED_FOCUSED = `var e = document.activeElement;
while (e && e.contentDocument && e.contentDocument.activeElement) e = e.contentDocument.activeElement;
if (!e || !e.hasAttribute('${TARGET}') || e.readOnly || e.disabled) return false;
return e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && /^(text|search|url|tel|email|password|number)$/.test(e.type));`;
/** What the page sees of the settings, to prove them. */
export const SEES = `var text = document.createElement('span');
text.style.font = '-apple-system-body';
document.documentElement.appendChild(text);
var bodyText = parseFloat(getComputedStyle(text).fontSize);
document.documentElement.removeChild(text);
return { bodyText: bodyText, dark: matchMedia('(prefers-color-scheme: dark)').matches,
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };`;
/**
 * The focused field's text: a form field's value, or what an editable element (a rich text editor,
 * `contenteditable`) shows, without a last line break (an editor's closing `<br>`). A field in a
 * same-origin frame (the mirrored sign-in page) is found through the frame, which is what the page
 * itself has focused. Null when nothing that takes text has the focus.
 */
export const FOCUSED_VALUE = `var e = document.activeElement;
while (e && e.contentDocument && e.contentDocument.activeElement) e = e.contentDocument.activeElement;
if (!e) return null;
if ('value' in e) return String(e.value);
return e.isContentEditable ? String(e.innerText).replace(/\\n$/, '') : null;`;
/**
 * Takes the focus from the focused field, inside the same-origin frames too, as a tap beside it
 * would: the on-screen keyboard goes down with it.
 */
export const BLUR = `var e = document.activeElement;
while (e && e.contentDocument && e.contentDocument.activeElement) e = e.contentDocument.activeElement;
if (e && e.blur && e !== e.ownerDocument.body) e.blur();
return null;`;
/**
 * Whether the focused field takes text from a keyboard (a same-origin frame's too), and the page's visible
 * room without its pinch zoom: a page zoomed shows less of itself on the same screen (sheetKeys.ts).
 */
export const TYPING_ROOM = `var e = document.activeElement;
while (e && e.contentDocument && e.contentDocument.activeElement) e = e.contentDocument.activeElement;
var tag = e ? String(e.tagName).toLowerCase() : '';
var text = tag === 'textarea' || (tag === 'input' && /^(text|search|url|tel|email|password|number)$/.test(e.type));
var v = window.visualViewport;
return { typing: text ? !e.readOnly && !e.disabled : !!e && !!e.isContentEditable,
  width: v ? v.width * v.scale : innerWidth, height: v ? v.height * v.scale : innerHeight, ratio: devicePixelRatio };`;
/** Whether a field has the focus (as TYPING_ROOM), and how much of the page's window is not to be seen, in its px. */
export const FIELD_COVER = `var room = (function () { ${TYPING_ROOM} })();
return { typing: room.typing, missing: innerHeight - room.height };`;
export const USER_AGENT = 'return navigator.userAgent';
/**
 * Keeps the window the page opens next, as `window.open` gives it, passed on untouched to the page:
 * how its tab is reached where the web inspector does not list it (windows.ts `openedTab`).
 */
export const KEEP_OPENED = `window.__ciTab = null;
if (!window.__ciOpen) {
  window.__ciOpen = window.open;
  window.open = function () { return window.__ciTab = window.__ciOpen.apply(window, arguments); };
}
return true;`;
/** The address of the window kept last; null for none, a closed one, or one of another origin. */
export const OPENED_URL = `try { return window.__ciTab && !window.__ciTab.closed ? window.__ciTab.location.href : null; } catch (e) { return null; }`;
/** A script run in the window kept last, from the page that opened it: its names are that window's. */
export const inOpened = (source: string) => `var __ciOpened = window.__ciTab;
if (!__ciOpened || __ciOpened.closed) throw Error('The tab the page opened is closed');
with (__ciOpened) { return (function () {
${source}
}).apply(__ciOpened, arguments); }`;

/** What START and POLL give back. */
export type Answer = { missing?: true; pending?: true; gone?: true; done?: true; value?: unknown; error?: string };
/** What DOC gives back. */
export type Doc = { url: string; token: string; ready: string };
/** What TYPING_ROOM gives back. */
export type TypingRoom = { typing: boolean; width: number; height: number; ratio: number };
/** What SEES gives back. */
export type Sees = { bodyText: number; dark: boolean; reducedMotion: boolean; timeZone: string };
