// Self-contained: runs inside the page, on computers and, through the probe, on phones.
// Scrolls to every control a student can use and checks that a finger would reach it there, that no
// text is cut off without an ellipsis, and that the end of the page is not under a fixed bar.

/** Any element that can be pressed, with what a field has where it is one. */
type Control = Element & Partial<Pick<HTMLInputElement, 'labels' | 'disabled' | 'name' | 'type'>>;

export async function auditPage(scope?: string) {
	const problems: string[] = [];
	const vv = window.visualViewport;
	// Zoomed in, the rest of the page is a pan away: what counts is the page's own window.
	const view = () =>
		vv && vv.width > innerWidth - 2
			? { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height }
			: { left: 0, top: 0, width: innerWidth, height: innerHeight };
	const name = (e: Control) => {
		const label =
			e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.textContent || e.name || '';
		const cls = (e.getAttribute('class') || '').replace(/\S*svelte-\S+/g, '').trim();
		return (
			e.tagName.toLowerCase() +
			(cls ? '.' + cls.split(/\s+/).join('.') : '') +
			' "' +
			label.trim().replace(/\s+/g, ' ').slice(0, 50) +
			'"'
		);
	};
	// Older browsers know an open popover only through the polyfill's class.
	const popped = (e: Element) => {
		// :popover-open from Chrome 114, :open in Chrome 112 and 113, else the polyfill's class.
		for (const selector of [':popover-open', ':open'])
			try {
				return e.matches(selector);
			} catch {
				// Not a selector this browser knows: try the next.
			}
		return e.matches('.\\:popover-open');
	};
	// A dialog opened from a menu stands above it, even where the menu is not closed for it.
	const dialog = [...document.querySelectorAll('dialog[open]')].pop();
	const root = scope
		? document.querySelector(scope)
		: [...document.querySelectorAll('[popover]:not([role="tooltip"],.toaster)')].find(
				(e) => popped(e) && (!dialog || dialog.contains(e))
			) ||
			dialog ||
			document.body;
	if (!root) return ['Missing ' + scope];
	const html = document.documentElement;
	if (html.scrollWidth > html.clientWidth + 1) {
		const wide = [...document.querySelectorAll('body *')].find(
			(e) => e.getBoundingClientRect().right > html.clientWidth + 1
		);
		problems.push(
			'Horizontal page overflow ' +
				html.scrollWidth +
				' > ' +
				html.clientWidth +
				(wide ? ' at ' + name(wide) : '')
		);
	}
	const shown = (e: Element) => {
		if (e.closest('[inert],[aria-hidden="true"],[hidden]')) return false;
		// The content of a closed section keeps its boxes while it is not rendered.
		const closed = e.closest('details:not([open])');
		if (closed && !e.closest('summary')) return false;
		const style = getComputedStyle(e);
		const r = e.getBoundingClientRect();
		return (
			style.visibility === 'visible' &&
			style.display !== 'none' &&
			// Faded out and let through on purpose.
			style.pointerEvents !== 'none' &&
			r.width > 1 &&
			r.height > 1
		);
	};
	const home = [scrollX, scrollY];
	const handle = [...root.querySelectorAll('button.handle[aria-expanded]')].find(shown);
	const sheet = handle?.closest('.sheet');
	const controls =
		'a[href],button,input,select,textarea,summary,[contenteditable="true"],[role="button"]';
	const belongs = (hit: Element | null, e: Element) =>
		!!hit &&
		(e.contains(hit) ||
			hit.contains(e) ||
			// A card whose link is stretched over it, or a label that stands for its field.
			hit.closest('label')?.control === e);
	/** Scrolls a control into view and says what keeps a finger from it, if anything. */
	const look = (e: Control, target: Element, explain = false) => {
		target.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
		const boxes = [...target.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
		if (!boxes.length) return;
		const v = view();
		const r = boxes.sort((a, b) => b.width * b.height - a.width * a.height)[0];
		const left = Math.max(r.left, v.left),
			right = Math.min(r.right, v.left + v.width),
			top = Math.max(r.top, v.top),
			bottom = Math.min(r.bottom, v.top + v.height);
		if (right - left < Math.min(r.width, 24) - 1 || bottom - top < Math.min(r.height, 24) - 1) {
			return 'Cannot be scrolled into view: ' + name(e);
		}
		const x = (left + right) / 2,
			y = (top + bottom) / 2;
		const hit = document.elementFromPoint(x, y);
		if (!belongs(hit, target) && !belongs(hit, e)) {
			// A larger control may hold smaller ones of its own: look for any spot that still works.
			const spots = [0.08, 0.25, 0.75, 0.92].flatMap((f) => [
				[left + (right - left) * f, y],
				[x, top + (bottom - top) * f]
			]);
			if (!spots.some(([a, b]) => belongs(document.elementFromPoint(a, b), target))) {
				// Where it was and how far the page could go, the first time: what cannot be scrolled clear.
				const where = !explain
					? ''
					: ` (at ${Math.round(y)} of ${Math.round(v.height)}, scrolled ${Math.round(scrollY)} of ${
							document.documentElement.scrollHeight - innerHeight
						}${hit ? ', its top at ' + Math.round(hit.getBoundingClientRect().top) : ''})`;
				return 'Covered: ' + name(e) + ' by ' + (hit ? name(hit) : 'nothing') + where;
			}
		}
	};
	const later: [Control, Element][] = [];
	for (const e of root.querySelectorAll<Control>(controls)) {
		if (e.disabled || e.type === 'hidden') continue;
		const popover = e.closest('[popover]');
		if (popover && !popped(popover)) continue;
		// The map pans: its pins pass under the panels, which is how a map works.
		if (e.closest('.maplibregl-map, .pin-layer')) continue;
		// For the keyboard only: it waits above the page until it has the focus.
		if (e.matches('.skip')) continue;
		// What a half-open sheet holds is reached by opening it, what it hides by closing it.
		if (
			sheet &&
			e !== handle &&
			sheet.contains(e) !== (handle!.getAttribute('aria-expanded') === 'true')
		)
			continue;
		// The fields a design draws itself are invisible: their label is what is pressed.
		let target = e;
		const own = e.getBoundingClientRect();
		const clipped = getComputedStyle(e).clipPath !== 'none' || getComputedStyle(e).opacity === '0';
		if ((own.width < 4 || own.height < 4 || clipped) && e.labels?.[0]) target = e.labels[0];
		if (!shown(target)) continue;
		const found = look(e, target);
		if (found?.startsWith('Covered')) later.push([e, target]);
		else if (found) problems.push(found);
	}
	// A bar that follows the scroll learns of a jump a few frames late. What still covers a control
	// once the page has caught up covers it.
	for (const [e, target] of later) {
		look(e, target);
		await new Promise((done) =>
			requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 150)))
		);
		const found = look(e, target, !problems.some((p) => p.startsWith('Covered')));
		if (found) problems.push(found);
	}
	// A box narrower than one of its words splits it over lines, a letter a line at worst. Long
	// tokens (addresses, file names) may break; ordinary words may not. The browser says which lines
	// each word lies on.
	const range = document.createRange();
	const splits = (e: Element) => {
		const style: CSSStyleDeclaration & { webkitHyphens?: string } = getComputedStyle(e);
		if (
			/nowrap|pre/.test(style.whiteSpace) ||
			[style.hyphens, style.webkitHyphens].includes('auto')
		)
			return false;
		// Long names (packages, addresses) may break anywhere on purpose.
		if (style.overflowWrap === 'anywhere' || style.wordBreak === 'break-all') return false;
		if (style.clipPath !== 'none' || style.visibility !== 'visible') return false;
		// Hidden for the eye by a box a pixel wide that cuts off what it holds; or clamped, where the
		// ellipsis cuts the last word shown and the rest of it lies on a line that is not.
		for (let p: Element | null = e; p; p = p.parentElement) {
			const look = getComputedStyle(p);
			if (look.overflow !== 'visible' && p.clientWidth < 4) return false;
			if (
				(look.webkitLineClamp && look.webkitLineClamp !== 'none') ||
				look.textOverflow === 'ellipsis'
			)
				return false;
		}
		for (const node of e.childNodes) {
			if (node.nodeType !== 3) continue;
			for (const word of (node as Text).data.matchAll(/[^\s\u00a0/\u2010-\u2015-]+/g)) {
				if (word[0].length < 2 || word[0].length > 16) continue;
				range.setStart(node, word.index);
				range.setEnd(node, word.index + word[0].length);
				// One word may come in more than one box on its line: it is split when a box lies wholly
				// below another.
				const boxes = [...range.getClientRects()].filter((r) => r.width > 2 && r.height > 2);
				const split = boxes.some((a) => boxes.some((b) => b.top >= a.bottom - 1));
				// Safari 15 adds a box on the next line to some whole words: one box holding most of the
				// word means it lies on one line.
				const widest = Math.max(0, ...boxes.map((r) => r.width));
				const whole = boxes.reduce((sum, r) => sum + r.width, 0);
				if (split && widest < whole * 0.8) return true;
			}
		}
		return false;
	};
	for (const e of root.querySelectorAll('*')) {
		if (!shown(e) || e.closest('svg, .maplibregl-map')) continue;
		if (splits(e)) problems.push('A word split over lines: ' + name(e));
	}
	for (const e of root.querySelectorAll('*')) {
		if (![...e.childNodes].some((n) => n.nodeType === 3 && (n as Text).data.trim())) continue;
		const style = getComputedStyle(e);
		if (!/hidden|clip/.test(style.overflow) || style.textOverflow === 'ellipsis') continue;
		if (style.webkitLineClamp !== 'none' && style.webkitLineClamp) continue;
		if (style.clipPath !== 'none' || !shown(e)) continue;
		const r = e.getBoundingClientRect();
		if (r.width < 4 || r.height < 4) continue;
		if (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 4)
			problems.push('Cut off text: ' + name(e));
	}
	if (root === document.body) {
		scrollTo({ top: html.scrollHeight, behavior: 'instant' });
		const bar = [...document.querySelectorAll('[data-shell-tabbar]')].find(shown);
		const main = document.querySelector('main');
		const texts = main
			? [...main.querySelectorAll('*')].filter(
					(e) =>
						shown(e) &&
						!/fixed|sticky/.test(getComputedStyle(e).position) &&
						// What a fixed sheet holds (the agenda over the month) is the sheet's, not the page's end.
						!e.closest('[data-no-pull]') &&
						[...e.childNodes].some((n) => n.nodeType === 3 && (n as Text).data.trim()) &&
						!e.closest('dialog,[popover],.maplibregl-map')
				)
			: [];
		const last = texts.pop();
		if (bar && last && html.scrollHeight > innerHeight + 1) {
			const limit = bar.getBoundingClientRect().top;
			if (last.getBoundingClientRect().bottom > limit + 1)
				problems.push('The end of the page stays under the tab bar: ' + name(last));
		}
	}
	scrollTo({ left: home[0], top: home[1], behavior: 'instant' });
	return [...new Set(problems)];
}
