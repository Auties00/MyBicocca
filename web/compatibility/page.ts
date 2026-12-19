// What runs inside the page. Each function stands alone: WebDriver sends its source to a desktop
// browser, and on phones the probe imports this file and calls it by name.

/** Any control a step may press: what a field has, where the element is one. */
type Control = HTMLElement & Partial<Pick<HTMLInputElement, 'labels' | 'disabled' | 'value'>>;

/** In the page: finds what a step is about and marks it for the driver. Self-contained. */
export function seek({ css, text }: { css: string; text?: string }) {
	for (const old of document.querySelectorAll('[data-ci-target]'))
		old.removeAttribute('data-ci-target');
	const wanted = text?.toLocaleLowerCase();
	const found: [Control, HTMLElement][] = [];
	let blocked = false;
	for (const e of document.querySelectorAll<Control>(css)) {
		const label = (e.getAttribute('aria-label') || '') + ' ' + (e.textContent || '');
		if (wanted && !label.replace(/\s+/g, ' ').toLocaleLowerCase().includes(wanted)) continue;
		// A field the design draws itself is pressed through its label.
		const r = e.getBoundingClientRect();
		const look = getComputedStyle(e);
		const hidden = r.width < 4 || r.height < 4 || look.opacity === '0' || look.clipPath !== 'none';
		const target = hidden && e.labels?.[0] ? e.labels[0] : e;
		const box = target.getBoundingClientRect();
		if (e !== document.documentElement && (box.width < 1 || box.height < 1)) continue;
		if (getComputedStyle(target).visibility !== 'visible' || target.closest('[inert]')) continue;
		// A bar that fades in later holds a second, invisible copy of some controls.
		let faded = getComputedStyle(target).pointerEvents === 'none';
		for (let p: HTMLElement | null = target; p && !faded; p = p.parentElement) {
			const style = getComputedStyle(p);
			// Firefox paints an open popover and goes on reporting the opacity it faded in from. Where the
			// browser knows :popover-open it is shown. Elsewhere the report is what tells a menu that
			// opened invisible.
			let open = false;
			try {
				open = p.matches(':popover-open') && CSS.supports('selector(:popover-open)');
			} catch {
				// An older browser: the selector itself is an error.
			}
			// A fixed bar waiting outside the window cannot be scrolled to either.
			faded = (style.opacity === '0' && !open) || (style.position === 'fixed' && box.bottom <= 0);
		}
		if (faded) continue;
		// Inside a collapsed section the boxes remain but nothing is drawn. Before Chrome 105 there is
		// no checkVisibility: what is hidden until found is looked for by hand.
		if (target.checkVisibility && !target.checkVisibility()) continue;
		let skipped = !!target.parentElement?.closest('[hidden]');
		for (let p = target.parentElement; p && !skipped; p = p.parentElement)
			skipped = getComputedStyle(p).contentVisibility === 'hidden';
		if (skipped) continue;
		if (e.disabled) {
			blocked = true;
			continue;
		}
		found.push([e, target]);
	}
	if (!found.length) return blocked ? 'disabled' : 'missing';
	// Some controls have a twin parked out of sight, in a bar that slides in as the page scrolls. A
	// person presses the one in reach, and scrolls only when there is none.
	const within = ([, target]: [Control, HTMLElement]) => {
		const r = target.getBoundingClientRect();
		const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
		return !!hit && (target.contains(hit) || hit.contains(target));
	};
	const scrolled = (one: [Control, HTMLElement]) => {
		one[1].scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
		return within(one);
	};
	const one = (found.length > 1 && (found.find(within) || found.find(scrolled))) || found[0];
	// A banner or bar over the only one: a person scrolls it clear first.
	if (found.length === 1 && !within(one)) scrolled(one);
	const [, target] = one;
	target.setAttribute('data-ci-target', '');
	return 'found';
}

/** In the page: how many layers are open, one above the other. */
export const depth = () =>
	document.querySelectorAll('dialog[open]').length +
	[...document.querySelectorAll('[popover]:not([role="tooltip"],.toaster)')].filter((e) => {
		// :popover-open from Chrome 114, :open in Chrome 112 and 113, else the polyfill's class.
		for (const selector of [':popover-open', ':open'])
			try {
				return e.matches(selector);
			} catch {
				// Not a selector this browser knows: try the next.
			}
		return e.matches('.\\:popover-open');
	}).length;

/** In the page: what layer is open on top. Self-contained. */
export function layer() {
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
	const popover = [...document.querySelectorAll('[popover]:not([role="tooltip"],.toaster)')].find(
		(e) => popped(e) && (!dialog || dialog.contains(e))
	);
	if (popover) return 'popover';
	return dialog ? 'dialog' : null;
}

/* In the page: what is still on its way. The error page may give way to the page again: the app
   reloads once when its code fails to load as it starts. */
export const pending = () => {
	const heading = document.querySelector('main h1, h1');
	if (heading?.textContent.trim() === '500')
		return 'the app shows its error page. ' + (window.__ciTrace ?? []).join('; ');
	if (!heading) return 'no heading yet';
	return document.querySelector('.sk, .maplibregl-map:not(.ready)') ? 'still loading' : true;
};

/* In the page: signs the demo out of all it remembers, so no scenario meets another's bookings. */
export async function forget() {
	const theme = localStorage.getItem('mybicocca:theme');
	sessionStorage.clear();
	localStorage.clear();
	if (theme) localStorage.setItem('mybicocca:theme', theme);
	for (const name of ['mybicocca-demo', 'mybicocca'])
		await new Promise((done) => {
			const request = indexedDB.deleteDatabase(name);
			request.onsuccess = request.onerror = request.onblocked = done;
		});
}

/* In the page: the sheet a phone shows half open over the map and the month. */
export const openSheet = () => {
	const handle = document.querySelector<HTMLElement>('.sheet button.handle[aria-expanded="false"]');
	if (!handle?.getBoundingClientRect().width) return false;
	handle.click();
	return true;
};

export const closeSheet = () =>
	document.querySelector<HTMLElement>('.sheet button.handle')?.click();
/* In the page: what a field holds. */
/** In the page: what a field holds, a text editor's words included. */
export const written = (selector: string) => {
	const field = document.querySelector<Control>(selector);
	if (!field) return undefined;
	if (field.value !== undefined) return field.value;
	return field.isContentEditable ? field.innerText.replace(/\s+/g, ' ').trim() : undefined;
};
export const focused = (selector: string) =>
	!!document.activeElement?.closest(selector) ||
	!!document.querySelector(selector)?.contains(document.activeElement);
/* In the page: what the map's drawing looks like, for a failure to explain itself. */
export const mapState = () => {
	const gl = document.createElement('canvas').getContext('webgl2');
	return {
		draws: window.__ciDraws,
		classes:
			document.querySelector('.maplibregl-canvas')?.closest('.canvas')?.className ?? 'no canvas',
		webgl2: !!gl,
		renderer: gl?.getParameter(gl.RENDERER)
	};
};
/* In the page: whether the map drew itself, rather than its fallback or nothing. */
export const mapDrawn = () =>
	window.__ciDraws > 0 && !!document.querySelector('.canvas.ready:not(.blank) .maplibregl-canvas');
/* In the page: what became of the service worker, for an offline check that waited in vain. */
export async function workerState() {
	if (!('serviceWorker' in navigator)) return 'no service worker in this browser';
	const regs = await navigator.serviceWorker.getRegistrations();
	const states = regs.map((r) =>
		(['installing', 'waiting', 'active'] as const)
			.map((k) => k + ':' + (r[k]?.state ?? '-'))
			.join(' ')
	);
	let error = '';
	if (!regs.length)
		error = await navigator.serviceWorker.register('/service-worker.js', { type: 'module' }).then(
			() => 'registers when asked',
			(e) => String(e?.name) + ': ' + String(e?.message)
		);
	// How far the install got: what each of its caches holds by now.
	const cached: Record<string, number> = {};
	for (const name of (await globalThis.caches?.keys()) ?? [])
		cached[name] = (await (await caches.open(name)).keys()).length;
	return { controlled: !!navigator.serviceWorker.controller, states, error, cached };
}
export const blur = () => (document.activeElement as HTMLElement | null)?.blur();

/** In the page: whether this browser can play the lessons. Chromium's own builds lack the codec. */
export const playsVideo = () =>
	!!document.createElement('video').canPlayType('application/vnd.apple.mpegurl') ||
	!!window.MediaSource?.isTypeSupported('video/mp4; codecs="avc1.4d401f,mp4a.40.2"');

/** In the page: whether a finger or a mouse would reach the middle of it as things stand. */
export const reachable = (selector: string) => {
	const target = document.querySelector(selector);
	if (!target) return false;
	const r = target.getBoundingClientRect();
	const x = r.left + r.width / 2,
		y = r.top + r.height / 2;
	// A keyboard laid over the page hides what the page itself still counts as in view.
	const seen = window.visualViewport;
	if (seen && (y < seen.offsetTop || y > seen.offsetTop + seen.height)) return false;
	const hit = document.elementFromPoint(x, y);
	return !!hit && (target.contains(hit) || hit.contains(target));
};

/** In the page: whether there is a camera to scan with. The app offers no scanner without one. */
export const hasCamera = async () =>
	((await navigator.mediaDevices?.enumerateDevices()) ?? []).some((d) => d.kind === 'videoinput');
