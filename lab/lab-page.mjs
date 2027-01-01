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
i = i.replace('import { fieldKept, pressMeets,', 'import { fieldKept, lab, labBarMake, labBarSay, labBarTaps, labBarWatch, labCss, labHeights, labHeightsSaid, labLock, labOff, labTop, labTaps, labWatch, pressMeets,').replace(/(\r?\n\t)fieldKept,(\r?\n\tscrollPlace,)/, '$1fieldKept,$1lab,$1labBarMake,$1labBarSay,$1labBarTaps,$1labBarWatch,$1labCss,$1labHeights,$1labHeightsSaid,$1labLock,$1labOff,$1labTop,$1labTaps,$1labWatch,$2');
if (!/\n\s*lab,\s*\n/.test(i)) throw Error('not in the index');
writeFileSync(F, i);

