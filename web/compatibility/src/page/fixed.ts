// What the layout audit says of the page's fixed parts: that they stay in the window, and lie over no heading (audit.ts).
import { collect, describe, frames, ownText, pause, scrollWindow, shown, styleOf } from './dom.ts';
import type { AuditFinding } from './findings.ts';

/** What is left of a rectangle once the boxes that hide their overflow, up to `part`, have cut it. */
export function uncut(r: DOMRect, e: Element, part: Element) {
	let { left, right, top, bottom } = r;
	for (let a: Element | null = e; a; a = a === part ? null : a.parentElement) {
		const { overflowX, overflowY } = styleOf(a);
		const box = a.getBoundingClientRect();
		if (overflowX !== 'visible') [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
		if (overflowY !== 'visible') [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
	}
	return { left, top, bottom, width: right - left, height: bottom - top };
}

/**
 * What is `position: fixed` without staying in the window: in Chrome 120, Firefox 115 and Safari 17.5
 * a size container holds what is fixed inside it, and the page is one, so its main button stood at the
 * page's end. The controls' own check never met that, as it scrolls to each control first. Asked in two ways:
 * a box fixed beside it must stand where one in the body does (it needs no page longer than the
 * window), and with the page scrolled to the middle it must not have moved along. `bareBox` is for Safari on
 * iOS 26.0 alone (suite/safariShift.ts): a bare box beside the body is compared with and scrolled along, and
 * where it moved too the finding says so (`bareToo`).
 */
export function* adrift(bareBox: boolean): Generator<AuditFinding> {
	const fixed = [...document.body.querySelectorAll('*')].filter((e) => {
		const style = styleOf(e);
		if (style.position !== 'fixed' || style.display === 'none' || style.visibility !== 'visible') return false;
		return !e.closest('dialog,[popover],.maplibregl-map') && e.getClientRects().length > 0;
	});
	if (!fixed.length) return;
	const boxIn = (parent: Element) => {
		const box = document.createElement('i');
		box.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;margin:0;visibility:hidden';
		parent.append(box);
		return box;
	};
	const corner = (parent: Element) => {
		const box = boxIn(parent);
		const { left, top } = box.getBoundingClientRect();
		box.remove();
		return { left, top };
	};
	const html = document.documentElement;
	const free = corner(bareBox ? html : document.body);
	const lost = (e: Element, bareToo?: true): AuditFinding => ({ rule: 'adrift', at: describe(e), bareToo });
	for (const e of fixed) {
		const at = corner(e.parentElement ?? document.body);
		if (Math.abs(at.left - free.left) > 1.5 || Math.abs(at.top - free.top) > 1.5) yield lost(e);
	}
	const bare = bareBox ? boxIn(html) : undefined;
	const parts = bare ? [bare, ...fixed] : fixed;
	const tops = () => parts.map((e) => e.getBoundingClientRect().top);
	scrollWindow({ top: 0 });
	const from = scrollY;
	const before = tops();
	scrollWindow({ top: (html.scrollHeight - innerHeight) / 2 });
	const by = scrollY - from;
	const now = tops();
	const along = parts.filter((_, i) => Math.abs(before[i]! - now[i]! - by) < 2);
	bare?.remove();
	if (by <= 50) return;
	for (const e of along) if (e !== bare) yield lost(e, bare && along.includes(bare) ? true : undefined);
}

/** The highest fixed ancestor of an element, or itself; nothing for what scrolls with the page. */
export function fixedPart(e: Element): Element | undefined {
	let part: Element | undefined;
	for (let a: Element | null = e; a; a = a.parentElement) if (styleOf(a).position === 'fixed') part = a;
	return part;
}

/** Whether a box between the element and its fixed part scrolls, so that a person can move it. */
function moves(e: Element, part: Element): boolean {
	for (let a: Element | null = e; a; a = a === part ? null : a.parentElement)
		if (/auto|scroll/.test(styleOf(a).overflowY) && a.scrollHeight > a.clientHeight + 1) return true;
	return false;
}

/**
 * The text of a fixed part's heading, and of the lines right beside or under it, with another fixed part
 * over it: no scrolling moves one clear of the other. The heading must stand whole; such a line whole, or
 * out of sight altogether. On a low phone the month's button lay over the longest dates of the folded
 * agenda, and the tab bar over half of the line that counts the day's events. Text that stands in a child of
 * the heading or of a line is not looked at, and what lies over it in a popover (a toast) goes by itself.
 */
function* covered(): Generator<AuditFinding> {
	const range = document.createRange();
	for (const heading of document.body.querySelectorAll('h1,h2,h3')) {
		if (!shown(heading) || !ownText(heading) || heading.closest('dialog,[popover],.maplibregl-map')) continue;
		const part = fixedPart(heading);
		if (!part || moves(heading, part)) continue;
		const block = heading.parentElement!;
		const lines = block === part ? [heading] : [...block.children, block.nextElementSibling];
		for (const e of lines) {
			if (!e || !part.contains(e) || !shown(e) || !ownText(e)) continue;
			range.selectNodeContents(e);
			let free = false;
			let over: Element | undefined;
			for (const rect of range.getClientRects()) {
				const r = uncut(rect, e, part);
				if (r.width < 3 || r.height < 5) continue;
				// Read a few pixels apart along the line, both ends included, at its top, middle and foot.
				const steps = Math.max(1, Math.ceil((r.width - 2) / 4));
				for (const y of [r.top + 2, (r.top + r.bottom) / 2, r.bottom - 2])
					for (let i = 0; i <= steps; i++) {
						const hit = document.elementFromPoint(r.left + 1 + ((r.width - 2) * i) / steps, y);
						if (!hit) continue;
						if (hit === e) free = true;
						else if (!part.contains(hit) && !hit.closest('[popover]')) over ??= fixedPart(hit);
					}
			}
			if (!over || (e !== heading && !free)) continue;
			yield { rule: 'heading-covered', what: e === heading ? 'heading' : 'line', at: describe(e), by: describe(over) };
		}
	}
}

/** Equal for two findings that say the same. */
export const same = (finding: AuditFinding) => JSON.stringify(finding);

/** What is covered now and still is once the bars that follow the scroll have caught up with the page. */
export async function headingsCovered(): Promise<AuditFinding[]> {
	const first = collect('the fixed headings', covered);
	if (!first.length) return [];
	await frames(2);
	await pause(150);
	const still = collect('the fixed headings', covered).map(same);
	return first.filter((finding) => still.includes(same(finding)));
}
