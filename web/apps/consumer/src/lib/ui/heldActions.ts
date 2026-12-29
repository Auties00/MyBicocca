/** What a header's group of actions holds: nothing, icon buttons alone (and their menus), or more. */
export type Held = 'nothing' | 'icons' | 'more';

function heldActions(group: Element): Held {
	const held = [...group.children];
	if (!held.length) return 'nothing';
	const alone = held.every((e) => e.matches('.icon-only, [popover]'));
	return alone && held.some((e) => e.matches('.icon-only')) ? 'icons' : 'more';
}

/**
 * Tells what the group holds, now and whenever a child comes or goes: a page may add its buttons once
 * it has read the account. The styles cannot ask with :has(): Safari 15.5 does not draw by such a rule
 * again when a child comes later (the library's buttons stayed away), and Chrome before 105 and Firefox
 * before 121 lack it.
 */
export function followHeld(group: Element, tell: (held: Held) => void): () => void {
	const read = () => tell(heldActions(group));
	read();
	const observer = new MutationObserver(read);
	observer.observe(group, { childList: true });
	return () => observer.disconnect();
}
