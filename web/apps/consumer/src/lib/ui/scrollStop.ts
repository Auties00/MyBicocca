import type { Attachment } from 'svelte/attachments';

/*
 * An area that scrolls (a dialog's body on a small screen or at a large text size) must be scrollable
 * from the keyboard. Arrow keys scroll the area around the focus, so one with a control in it needs
 * nothing more; one with only text gets a Tab stop of its own, named for screen readers, for as long
 * as it really scrolls and has no control. Otherwise it is no stop, in any browser.
 */

/** What Tab can stop on inside it, by which the keyboard can scroll it already. */
const CONTROL =
	'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, ' +
	'audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), [tabindex]';

/** What can change whether a control in it takes the focus, or whether it scrolls, with no change of size. */
const ATTRIBUTES = ['disabled', 'inert', 'hidden', 'class', 'style', 'tabindex', 'open', 'href'];

/** How long after its key a Tab press may still move the focus: some tasks, in Firefox for Android. */
const PRESS_MS = 400;

/** Whether `area` overflows in a direction it scrolls in. */
export function scrolls(area: Element): boolean {
	const down = area.scrollHeight > area.clientHeight + 1;
	const across = area.scrollWidth > area.clientWidth + 1;
	if (!down && !across) return false;
	const { overflowX, overflowY } = getComputedStyle(area);
	return (down && /auto|scroll/.test(overflowY)) || (across && /auto|scroll/.test(overflowX));
}

/** Whether a control inside `area` takes the focus with Tab, by which arrow keys scroll it already. */
export function hasControl(area: Element): boolean {
	return [...area.querySelectorAll<HTMLElement>(CONTROL)].some(
		(element) =>
			element.tabIndex >= 0 &&
			element.getAttribute('tabindex') !== '-1' &&
			!element.matches(':disabled') &&
			!element.closest('[inert]') &&
			element.getClientRects().length > 0
	);
}

/** Calls `later` whenever something changed that may make `area` scroll, or no longer. */
function follow(area: HTMLElement, later: () => void): () => void {
	const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
	resize?.observe(area);
	for (const child of area.children) resize?.observe(child);
	const mutation = new MutationObserver(() => {
		for (const child of area.children) resize?.observe(child);
		later();
	});
	/*
	 * A control that only changes state (enabled, disabled, made inert, hidden) changes whether the
	 * area needs a stop with no change of size. The area's own tabindex, which scrollStop gives and takes, is
	 * among these: one more check, which changes nothing, and it settles.
	 */
	mutation.observe(area, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true,
		attributeFilter: ATTRIBUTES
	});
	window.addEventListener('resize', later);
	return () => {
		resize?.disconnect();
		mutation.disconnect();
		window.removeEventListener('resize', later);
	};
}

/** Tells whether the area scrolls, at once and each time that changes, and gives it no stop: for one with an order of its own. */
export function whetherScrolls(onscrolls: (scrolling: boolean) => void): Attachment<HTMLElement> {
	return (area) => {
		let scrolling: boolean | undefined;
		let frame = 0;
		const check = () => {
			const now = scrolls(area);
			if (now !== scrolling) onscrolls((scrolling = now));
		};
		check();
		const left = follow(area, () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(check);
		});
		return () => {
			cancelAnimationFrame(frame);
			left();
		};
	};
}

/**
 * Gives `area` a Tab stop, named by the element `labelledby` names (the dialog's title), while it
 * scrolls with no control inside; takes it away when that ends, unless it has the focus then.
 * `onscrolls` hears whether it scrolls, with or without a control, each time that changes.
 */
export function scrollStop(
	labelledby: () => string | undefined,
	onscrolls?: (scrolling: boolean) => void
): Attachment<HTMLElement> {
	return (area) => {
		let given = false;
		let scrolling = false;
		/* Out of the order for the Tab press going on. */
		let passed = false;
		let pressing: ReturnType<typeof setTimeout> | undefined;
		const give = () => {
			area.setAttribute('tabindex', '0');
			area.setAttribute('role', 'region');
			const label = labelledby();
			if (label) area.setAttribute('aria-labelledby', label);
			given = true;
			passed = false;
		};
		const take = () => {
			area.removeAttribute('tabindex');
			area.removeAttribute('role');
			area.removeAttribute('aria-labelledby');
			given = false;
		};
		const check = () => {
			const now = scrolls(area);
			if (now !== scrolling) onscrolls?.((scrolling = now));
			const needs = now && !hasControl(area);
			if (needs && !given) give();
			/* Not while it has the focus: taking the stop away then would drop the focus to the page. */
			else if (!needs && given && document.activeElement !== area) take();
		};
		/*
		 * Firefox stops on every area that scrolls, by a single pixel or with controls in it, and its own
		 * stop goes, with the focus on it, once the area no longer scrolls. Out of the order only for the
		 * press: with a tabindex all the time, a click on its text would focus it and not the dialog.
		 */
		const press = (event: KeyboardEvent) => {
			if (event.key !== 'Tab') return;
			if (!given && !area.hasAttribute('tabindex')) {
				area.setAttribute('tabindex', '-1');
				passed = true;
			}
			pressedSoon();
		};
		const pressedSoon = () => {
			clearTimeout(pressing);
			pressing = setTimeout(() => {
				if (!passed || document.activeElement === area) return;
				area.removeAttribute('tabindex');
				passed = false;
			}, PRESS_MS);
		};
		let frame = 0;
		const later = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(check);
		};

		check();
		const unfollow = follow(area, later);
		const left = () => {
			later();
			if (passed) pressedSoon();
		};
		area.addEventListener('focusout', left);
		/* Before the dialog's own keydown, which asks what Tab may stop on (tabWrap). */
		document.addEventListener('keydown', press, true);
		return () => {
			cancelAnimationFrame(frame);
			unfollow();
			clearTimeout(pressing);
			area.removeEventListener('focusout', left);
			document.removeEventListener('keydown', press, true);
			if (given || passed) take();
		};
	};
}
