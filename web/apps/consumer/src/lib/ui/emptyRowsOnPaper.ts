/*
 * Chrome before 108 and Edge 109, the last for Windows 7 and 8.1, print sheet after sheet, or hang, for a
 * flexible row that holds nothing and has a gap between its lines: it takes a height without bound on
 * paper, never on the screen. Such rows are common (a list row without badges, a heading without actions),
 * and which are empty depends on the student's data. So for the time of printing no flexible box of one
 * item or none has that gap, which shows nowhere there. A column's neither: on paper, of another width
 * than the window, it may be a row.
 */

type StyleOf = (element: Element) => CSSStyleDeclaration;

/** Whether a box lays out two things or more: not blank text, nor what is hidden or out of its flow. */
function holdsTwo(box: Element, styleOf: StyleOf): boolean {
	let count = 0;
	const add = (holder: Element) => {
		for (let node = holder.firstChild; node && count < 2; node = node.nextSibling) {
			if (node.nodeType === 3) {
				if (node.textContent?.trim()) count++;
			} else if (node.nodeType === 1) {
				const { display, position } = styleOf(node as Element);
				if (display === 'contents') add(node as Element);
				else if (display !== 'none' && position !== 'absolute' && position !== 'fixed') count++;
			}
		}
	};
	add(box);
	return count > 1;
}

/** The flexible boxes of one item or none. */
export function nearlyEmpty(
	root: ParentNode,
	styleOf: StyleOf = (element) => getComputedStyle(element)
): HTMLElement[] {
	return [...root.querySelectorAll<HTMLElement>('*')].filter((element) => {
		const { display } = styleOf(element);
		return (display === 'flex' || display === 'inline-flex') && !holdsTwo(element, styleOf);
	});
}

/**
 * Takes those gaps away for as long as the page is printed, by the app's own button or the browser's
 * command, and gives them back. The page can go on changing under an open print window, which draws it
 * again with every setting changed there: boxes that come or empty meanwhile lose theirs too.
 * `broken`: every Chromium before 111, the first with `oklch()`.
 */
export function installEmptyRowsOnPaper(broken = !CSS.supports('color', 'oklch(50% 0 0)')): void {
	if (!broken) return;
	/** The boxes without their gap, each with the one of its own `style`, if it had any. */
	const taken = new Map<HTMLElement, string>();

	const giveBack = (row: HTMLElement) => {
		const own = taken.get(row);
		taken.delete(row);
		if (own) row.style.setProperty('row-gap', own);
		else row.style.removeProperty('row-gap');
		if (!row.getAttribute('style')) row.removeAttribute('style');
	};
	const take = () => {
		const now = new Set(nearlyEmpty(document.body));
		for (const row of [...taken.keys()]) if (!now.has(row)) giveBack(row);
		for (const row of now) {
			if (taken.has(row)) continue;
			taken.set(row, row.style.getPropertyValue('row-gap'));
			row.style.setProperty('row-gap', '0', 'important');
		}
	};

	const changes = new MutationObserver(take);
	window.addEventListener('beforeprint', () => {
		take();
		changes.observe(document.body, {
			subtree: true,
			childList: true,
			characterData: true,
			attributeFilter: ['class', 'hidden']
		});
	});
	window.addEventListener('afterprint', () => {
		changes.disconnect();
		for (const row of [...taken.keys()]) giveBack(row);
	});
}
