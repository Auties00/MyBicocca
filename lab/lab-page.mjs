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
writeFileSync(D + 'turnMessage.ts', t);
const F = D + 'index.ts';
let i = readFileSync(F, 'utf8');
i = i.replace('import { fieldKept, pressMeets,', 'import { fieldKept, lab, labTaps, labWatch, pressMeets,').replace(/(\r?\n\t)fieldKept,(\r?\n\tscrollPlace,)/, '$1fieldKept,$1lab,$1labTaps,$1labWatch,$2');
if (!/\n\s*lab,\s*\n/.test(i)) throw Error('not in the index');
writeFileSync(F, i);
