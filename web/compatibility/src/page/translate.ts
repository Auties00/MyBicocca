// A stand-in for a page translator (Chrome's, Safari's, Edge's): the page's text rewritten in place
// as Google Translate does it. Each text node is swapped for two nested <font> elements holding
// longer words (a German translation runs about 40% longer), the root is marked `translated-ltr` with
// the new language, and text the app adds later is rewritten as it comes. The app must keep working:
// its own references to the text nodes it rendered now point at nodes outside the document.

/** Elements whose text a translator leaves alone. */
const KEEP = 'script,style,noscript,template,textarea,svg,[translate="no"],.notranslate,[contenteditable="true"]';

const ours = new WeakSet<Node>();
let observer: MutationObserver | undefined;
let stretch = 1.4;

/** A word made `stretch` times as long, the same each time. */
const lengthen = (text: string) =>
	text.replace(/\p{L}{2,}/gu, (word) => {
		const extra = Math.ceil(word.length * (stretch - 1));
		let tail = '';
		while (tail.length < extra) tail += word.toLocaleLowerCase();
		return word + tail.slice(0, extra);
	});

function rewrite(node: Text): boolean {
	const parent = node.parentElement;
	if (!parent || ours.has(node) || !node.data.trim() || parent.closest(KEEP)) return false;
	const outer = document.createElement('font');
	const inner = document.createElement('font');
	outer.style.verticalAlign = inner.style.verticalAlign = 'inherit';
	const text = document.createTextNode(lengthen(node.data));
	for (const one of [outer, inner, text]) ours.add(one);
	inner.appendChild(text);
	outer.appendChild(inner);
	parent.replaceChild(outer, node);
	return true;
}

function rewriteAll(root: Node): number {
	if (root.nodeType === Node.TEXT_NODE) return rewrite(root as Text) ? 1 : 0;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const nodes: Text[] = [];
	for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
	return nodes.filter(rewrite).length;
}

/**
 * Translates the page as a translator would and keeps translating what the app adds. Returns how many
 * text nodes were rewritten now. `stretch`: how much longer each word gets.
 */
export function translate(options: { stretch?: number; language?: string } = {}): number {
	stretch = Math.max(1, options.stretch ?? 1.4);
	const html = document.documentElement;
	html.classList.add('translated-ltr');
	html.lang = options.language ?? 'de';
	const count = rewriteAll(document.body);
	if (!observer) {
		observer = new MutationObserver((changes) => {
			for (const change of changes)
				for (const added of change.addedNodes) if (!ours.has(added)) rewriteAll(added);
		});
		observer.observe(document.body, { childList: true, subtree: true });
	}
	return count;
}
