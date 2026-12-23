/** The blocks `Prose` lets scroll sideways when they are wider than the page. */
const BLOCKS = 'table, pre';
const FOCUSABLE =
	'a[href], button:enabled, input:enabled, select:enabled, textarea:enabled, [tabindex="0"]';

/**
 * Lets a keyboard reach the tables and code of a rich text that scroll sideways: a block cut by its
 * box takes a tab stop, so the arrow keys scroll it. One that fits needs none, nor does one with a
 * control inside, which brings it into view; a block inside a link, a button or a details' summary
 * (pressed as a whole, its contents no stop of their own) cannot have one.
 */
export function scrollByKeyboard(root: HTMLElement): () => void {
	const stops = new Set<HTMLElement>();
	const update = () => {
		for (const block of root.querySelectorAll<HTMLElement>(BLOCKS)) {
			// The stop this gave is not the teacher's own markup: only that one is taken back.
			const needed =
				block.scrollWidth > block.clientWidth &&
				!block.querySelector(FOCUSABLE) &&
				!block.closest('a[href], button, summary');
			if (needed && !block.hasAttribute('tabindex')) {
				block.tabIndex = 0;
				stops.add(block);
			} else if (!needed && stops.delete(block)) block.removeAttribute('tabindex');
		}
	};
	const sizes = new ResizeObserver(update);
	const watch = () => {
		sizes.disconnect();
		sizes.observe(root);
		// The block keeps its own size as its content grows wider (a column filled in, a font
		// arriving): its rows, cells and lines are watched too.
		for (const block of root.querySelectorAll(BLOCKS)) {
			sizes.observe(block);
			for (const inner of block.querySelectorAll(':scope > *, :scope > * > *, :scope > * > * > *'))
				sizes.observe(inner);
		}
	};
	const content = new MutationObserver(() => {
		watch();
		update();
	});
	// `disabled` too: a quiz locks its fields once it is submitted.
	content.observe(root, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true,
		attributeFilter: ['disabled']
	});
	watch();
	return () => {
		sizes.disconnect();
		content.disconnect();
	};
}
