// Gives the suite's page one more function, for the lab alone.
import { readFileSync, writeFileSync } from 'node:fs';
const D = process.argv[2] + '/web/compatibility/src/page/';
let t = readFileSync(D + 'turnMessage.ts', 'utf8');
t += `
export function lab(css: string, text: string, over: string): string {
	const n = (v: number) => Math.round(v * 10) / 10;
	const e = [...document.querySelectorAll<HTMLElement>(css)].find((b) => (b.textContent ?? '').includes(text));
	const o = [...document.querySelectorAll<HTMLElement>(over)].find((b) => b.getClientRects().length);
	const vv = window.visualViewport!;
	const root = document.documentElement;
	const said = 'scrolled ' + n(scrollY) + ', window ' + innerHeight + ', visual ' + n(vv.height) + ' at ' + n(vv.offsetTop) + ', page ' + root.scrollHeight + '/' + root.clientHeight;
	if (!e) return said + ', no control';
	const r = e.getBoundingClientRect();
	const f = o?.getBoundingClientRect();
	const name = (at: Element | null) => (at ? (e.contains(at) || at.contains(e) && at === e ? 'control' : at.tagName.toLowerCase() + '.' + String(at.getAttribute('class')).split(' ')[0]) : 'nothing');
	const hits = [r.top + 3, (r.top + r.bottom) / 2, r.bottom - 3].map((y) => name(document.elementFromPoint(r.left + 16, y)) + '/' + name(document.elementFromPoint(r.left + r.width / 2, y)));
	return said + ', wide ' + innerWidth + ', control ' + n(r.top) + ' to ' + n(r.bottom) + ', over it ' + (f ? n(f.top) + ' to ' + n(f.bottom) : 'none') + ', meets ' + hits.join(' ');
}
const taps: string[] = [];
export function labWatch(variant: string): string {
	taps.length = 0;
	for (const kind of ['pointerdown', 'click'])
		addEventListener(kind, (e) => {
			const at = e.target as Element, b = at.closest('button');
			taps.push(kind + ' ' + Math.round((e as MouseEvent).clientY) + ' ' + (b ? 'button ' + (b.textContent ?? '').trim().slice(0, 14) : at.tagName.toLowerCase() + '.' + at.getAttribute('class')));
		}, true);
	const dock = document.querySelector<HTMLElement>('main .dock-wrap') ?? document.querySelector<HTMLElement>('.dock-wrap')!;
	const root = document.documentElement;
	if (variant === 'fixed') dock.style.cssText = 'position:fixed;inset-inline:0;inset-block-end:0;margin:0;padding-inline:16px';
	if (variant.startsWith('offset')) addEventListener('resize', () => { dock.style.insetBlockEnd = Math.min(0, root.clientHeight - innerHeight) + 'px'; if (variant === 'offset kept') dock.style.willChange = 'transform'; });
	return 'watching';
}
export function labTaps(): string {
	return taps.join(', ') || 'none';
}
`;
// lab6 begin
t += `
const barTaps: string[] = [];
/** The first css that is drawn, painted so that a picture shows where it is drawn. */
function labBarAt(css: string): HTMLElement | undefined {
	return [...document.querySelectorAll<HTMLElement>(css)].find((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden');
}
export function labBarMake(length: string, end: string): string {
	if (!document.querySelector('meta[name=viewport]')) {
		const meta = document.createElement('meta');
		meta.name = 'viewport';
		meta.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
		document.head.append(meta);
	}
	document.documentElement.style.cssText = 'margin:0';
	document.body.style.cssText = 'margin:0;display:block';
	document.body.innerHTML = '';
	const rows = document.createElement('div');
	const bar = document.createElement('div');
	bar.className = 'made-bar';
	bar.style.cssText = 'position:sticky;bottom:' + end + 'px;height:60px;box-sizing:border-box;margin:0 10px';
	rows.style.cssText = 'height:' + (Number(length) - 60) + 'px;background:repeating-linear-gradient(#fff 0 40px,#dde 40px 80px)';
	document.body.append(rows, bar);
	return labBarSay('.made-bar');
}
export function labBarWatch(css: string): string {
	barTaps.length = 0;
	const bar = labBarAt(css);
	if (!bar) return 'no bar';
	bar.style.background = '#ff00ff';
	bar.style.backdropFilter = 'none';
	for (const inside of bar.querySelectorAll<HTMLElement>('*')) inside.style.background = '#ff00ff';
	for (const kind of ['pointerdown', 'click'])
		addEventListener(kind, (e) => {
			const at = e.target as Element;
			const b = at.closest('button, a, label');
			barTaps.push(kind + ' ' + Math.round((e as MouseEvent).clientY) + (labBarAt(css)?.contains(at) ? ' BAR ' : ' page ') + (b ? b.tagName.toLowerCase() + ' ' + (b.textContent ?? '').trim().slice(0, 18) : at.tagName.toLowerCase()));
			if (kind === 'click') { e.preventDefault(); e.stopImmediatePropagation(); }
		}, true);
	return labBarSay(css);
}
export function labBarSay(css: string): string {
	const bar = labBarAt(css);
	if (!bar) return JSON.stringify({ none: true });
	const n = (v: number) => Math.round(v * 10) / 10;
	const r = bar.getBoundingClientRect(), root = document.documentElement, s = getComputedStyle(bar);
	return JSON.stringify({ y: n(scrollY), window: innerHeight, client: root.clientHeight, page: root.scrollHeight, wide: innerWidth, top: n(r.top), bottom: n(r.bottom), position: s.position, end: s.bottom, marks: bar.getAttributeNames().filter((a) => a.startsWith('data-')).join(' ') });
}
export function labBarTaps(): string {
	return barTaps.splice(0).join(', ') || 'none';
}
/** What stands at the page's end as it is scrolled now: the heights, the bar of ours over it, and what lies under that. */
export function labEnd(): string {
	const n = (v: number) => Math.round(v * 10) / 10;
	const root = document.documentElement, vv = visualViewport!, main = document.querySelector('main') ?? document.body;
	const unit = (css: string) => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;visibility:hidden;height:' + css; root.append(e); const h = e.getBoundingClientRect().height; e.remove(); return n(h); };
	const held = (e: Element) => { for (let a: Element | null = e; a && a !== document.body; a = a.parentElement) if (/fixed|sticky/.test(getComputedStyle(a).position)) return a; return undefined; };
	const foot = vv.offsetTop + vv.height;
	const bars = new Map<Element, DOMRect>();
	for (let x = 0.1; x < 1; x += 0.1) for (const up of [6, 30, 60]) { const at = document.elementFromPoint(innerWidth * x, foot - up); const h = at && held(at); if (h) bars.set(h, h.getBoundingClientRect()); }
	const list = [...bars].filter(([e, r]) => r.height < vv.height * 0.6 && r.height > 20);
	const top = list.length ? Math.min(...list.map(([, r]) => r.top)) : undefined;
	const under: string[] = [];
	if (top !== undefined) for (const e of main.querySelectorAll('a,button,input,label,p,span,h2,h3')) {
		if (held(e) || !e.getClientRects().length || getComputedStyle(e).visibility !== 'visible') continue;
		const r = e.getBoundingClientRect();
		// cut off by a box of its own: a closed fold, a list that scrolls
		let cut = false;
		for (let b = e.parentElement; b && b !== document.body; b = b.parentElement) { const o = getComputedStyle(b); if (o.overflowY !== 'visible' || o.contentVisibility === 'hidden') { const q = b.getBoundingClientRect(); if (q.bottom < r.top + r.height / 2) cut = true; } }
		if (cut) continue;
		const control = e.matches('a,button,input,label');
		if (!control && ![...e.childNodes].some((c) => c.nodeType === 3 && c.textContent!.trim())) continue;
		const beside = list.every(([, b]) => r.right <= b.left || r.left >= b.right);
		if (r.height > 1 && r.width > 1 && r.bottom > top + 0.5 && !beside) under.push((control ? 'CONTROL ' : 'text ') + (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 28) + ' ' + n(r.top) + '-' + n(r.bottom) + ' (' + n(r.bottom - top) + ' of ' + n(r.height) + ')');
	}
	return JSON.stringify({ pad: getComputedStyle(document.body).paddingBottom + ' (' + document.body.style.cssText + ')', y: n(scrollY), most: n(root.scrollHeight - innerHeight), page: root.scrollHeight, inner: innerHeight, client: root.clientHeight, vv: n(vv.height) + '@' + n(vv.offsetTop), svh: unit('100svh'), dvh: unit('100dvh'), lvh: unit('100lvh'), bar: top === undefined ? null : n(top), under: under.slice(0, 5) });
}
/** The page made \`more\` px longer than the window. */
export function labTall(more: string): string {
	const main = document.querySelector('main')!, root = document.documentElement;
	main.innerHTML = '<div style="background:linear-gradient(#08f,#f80)">made</div>';
	const made = main.firstElementChild as HTMLElement;
	made.style.height = '100px';
	for (let i = 0; i < 60 && root.scrollHeight < innerHeight + Number(more); i++) made.style.height = Math.max(0, made.offsetHeight + innerHeight + Number(more) - root.scrollHeight) + 'px';
	return 'scrollHeight ' + root.scrollHeight + ' in ' + innerHeight;
}
/** A dialog in a page Firefox zoomed: where the page says it is, and where its window is. */
export function labZoomed(): string {
	const n = (v: number) => Math.round(v * 10) / 10;
	const vv = visualViewport!, dialog = document.querySelector('dialog[open]');
	const box = (e: Element | null | undefined) => { if (!e) return null; const q = e.getBoundingClientRect(); return [n(q.left), n(q.top), n(q.right), n(q.bottom)].join(' '); };
	const x = dialog?.querySelector('button.icon-only');
	const fixed = document.createElement('i'); fixed.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden'; document.body.append(fixed); const at = box(fixed); fixed.remove();
	return JSON.stringify({ seen: (globalThis as { ciSeen?: string[] }).ciSeen?.slice(-6).join(" ; "),  vv: [n(vv.width), n(vv.height), n(vv.offsetLeft), n(vv.offsetTop), n(vv.pageLeft), n(vv.pageTop), vv.scale.toFixed(3)].join(' '), y: n(scrollY), inner: innerWidth + 'x' + innerHeight, client: document.documentElement.clientWidth + 'x' + document.documentElement.clientHeight, dialog: box(dialog), x: box(x), fixed: at, marks: dialog ? dialog.getAttributeNames().filter((a) => a.startsWith('data-')).join(' ') + ' ' + dialog.getAttribute('style') : '' });
}
/** Things a page could do itself to have Firefox draw its fixed parts where they are. */
export async function labNudge(how: string): Promise<string> {
	const root = document.documentElement, frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
	if (how === 'scroll') {
		const was = document.body.style.paddingBottom;
		document.body.style.paddingBottom = '40px';
		scrollTo(0, 2); await frame(); scrollTo(0, 0); await frame();
		document.body.style.paddingBottom = was;
	} else if (how === 'instant') scrollTo({ left: 0, top: 0, behavior: 'instant' });
	else if (how === 'overflow') { root.style.overflow = 'hidden'; await frame(); root.style.overflow = ''; }
	await frame();
	return how + ' done, scrolled ' + scrollY;
}
/** The page's viewport line changed, and how wide the browser lays the page out then. */
export async function labMeta(content: string): Promise<string> {
	let meta = document.querySelector<HTMLMetaElement>('meta[name=viewport]');
	const was = meta?.content ?? 'none';
	if (content === 'none') meta?.remove();
	else if (content !== 'as it is') { if (!meta) { meta = document.createElement('meta'); meta.name = 'viewport'; document.head.append(meta); } meta.content = content; }
	await new Promise((done) => setTimeout(done, 1200));
	return JSON.stringify({ was, now: content, laid: innerWidth, scale: visualViewport!.scale.toFixed(3), ratio: devicePixelRatio, screen: screen.width, desktop: !/Android/.test(navigator.userAgent) });
}
/** Where the page has the button at its foot, how high it takes its window for, and what it finds under the button. */
export function labDock(): string {
	const n = (v: number) => Math.round(v * 10) / 10, root = document.documentElement, vv = visualViewport!;
	const probe = document.createElement('div');
	probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none';
	document.body.append(probe);
	const fixed = probe.getBoundingClientRect();
	probe.remove();
	const button = [...document.querySelectorAll<HTMLElement>('main button')].find((b) => /Continua/.test(b.textContent ?? '') && b.getClientRects().length);
	const b = button?.getBoundingClientRect();
	const hit = b && document.elementFromPoint(b.left + 20, b.top + b.height / 2);
	return JSON.stringify({ inner: innerHeight, client: root.clientHeight, vv: [n(vv.height), n(vv.offsetTop), n(vv.pageTop), vv.scale].join(' '), y: n(scrollY), most: root.scrollHeight - innerHeight, fixed: n(fixed.top) + ' ' + n(fixed.bottom), button: b ? n(b.top) + ' ' + n(b.bottom) : 'none', hit: hit ? hit.localName + '.' + hit.className : 'none', step: new URLSearchParams(location.search).get('step') });
}
export function labLock(): string {
	sessionStorage.removeItem('mybicocca:app-lock-active');
	return 'said';
}
export function labOff(off: string): string {
	if (off) localStorage.setItem('labOff', off);
	else localStorage.removeItem('labOff');
	return 'said';
}
export function labCss(css: string): string {
	const style = document.createElement('style');
	style.textContent = css;
	document.head.append(style);
	return 'said';
}
export function labTop(y: string): string {
	scrollTo(0, Number(y));
	return 'said';
}

let labLogged: string[] = [], labLast = '';
/** What the heights are, each time one changes, and the events between. */
export function labHeights(): string {
	const t0 = Date.now(), root = document.documentElement;
	labLogged = []; labLast = '';
	const probe = document.createElement('div');
	probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1';
	document.body.append(probe);
	const at = () => {
		const now = innerHeight + '/' + root.clientHeight + '/' + Math.round(probe.getBoundingClientRect().height) + '/' + Math.round(visualViewport!.height) + ' ' + (labBarAt('.bar') ? getComputedStyle(labBarAt('.bar')!).position : 'none');
		if (now !== labLast) labLogged.push(Date.now() - t0 + ':' + now);
		labLast = now;
	};
	const said = (name: string) => () => labLogged.push(Date.now() - t0 + ' ' + name);
	addEventListener('resize', said('resize')); addEventListener('scroll', said('scroll')); visualViewport!.addEventListener('resize', said('vv'));
	setInterval(at, 40);
	return 'set';
}
export function labHeightsSaid(): string { return labLogged.join(' | '); }
`;
// lab6 end
writeFileSync(D + 'turnMessage.ts', t);
const F = D + 'index.ts';
let i = readFileSync(F, 'utf8');
i = i.replace('import { fieldKept, pressMeets,', 'import { fieldKept, lab, labBarMake, labBarSay, labBarTaps, labBarWatch, labCss, labHeights, labHeightsSaid, labDock, labMeta, labZoomed, labNudge, labEnd, labTall, labLock, labOff, labTop, labTaps, labWatch, pressMeets,').replace(/(\r?\n\t)fieldKept,(\r?\n\tscrollPlace,)/, '$1fieldKept,$1lab,$1labBarMake,$1labBarSay,$1labBarTaps,$1labBarWatch,$1labCss,$1labHeights,$1labHeightsSaid,$1labDock,$1labMeta,$1labZoomed,$1labNudge,$1labEnd,$1labTall,$1labLock,$1labOff,$1labTop,$1labTaps,$1labWatch,$2');
if (!/\n\s*lab,\s*\n/.test(i)) throw Error('not in the index');
writeFileSync(F, i);

