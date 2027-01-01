// axe-core, injected directly (its WebdriverIO wrapper does not work with WebdriverIO 10): loaded from
// the site only when asked for, run for WCAG 2.2 A and AA (target size included), with low contrast
// that the design chose kept on a stored list.
//
// axe polyfills builtins as it loads (Object.hasOwn and Object.values on Chrome 91). Left in place
// they would hide the app's own use of them for the rest of the document, so what axe changes is put
// back as it was, and given to axe again only while it runs.
import type { AxeResults, ElementContext, NodeResult, Result, RunOptions } from 'axe-core';
// The JSON is read by esbuild at bundle time: no import attribute reaches a browser.
// eslint-disable-next-line es-x/no-json-modules, es-x/no-import-attributes
import allowList from './contrast-allow.json' with { type: 'json' };
import { AXE_PATH } from './options.ts';
import { belongs, message, reveal, scrollWindow, still, styleOf } from './dom.ts';

interface Axe {
	run(context: ElementContext, options: RunOptions): Promise<AxeResults>;
}

/** One rule's findings, JSON-safe. */
export interface AxeIssue {
	rule: string;
	impact: string | null;
	help: string;
	tags: string[];
	/**
	 * Each element: axe's selector, the start of its markup, and why axe judged it so: the checks that
	 * failed with their figures and the elements they name, and, where a dialog is open, whether the one on
	 * top is modal and holds the element (cut at 300 characters).
	 */
	nodes: { target: string; html: string; why: string }[];
}

type Theme = 'light' | 'dark';

export interface Allowed {
	rule: string;
	theme: Theme | 'any';
	selector: string;
	reason: string;
}

/** WCAG 2.0, 2.1 and 2.2 at levels A and AA. */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];

/** One property axe changed: how it was before, and how axe left it. */
interface Change {
	target: object;
	key: PropertyKey;
	before?: PropertyDescriptor;
	after?: PropertyDescriptor;
}

/**
 * Where axe's polyfills go: builtins and prototypes in full; on `window`, only the names of builtins,
 * so a global the app adds meanwhile is never touched.
 */
const watched = (): [object, PropertyKey[] | null][] => [
	[Object, null],
	[Object.prototype, null],
	[Array, null],
	[Array.prototype, null],
	[String, null],
	[String.prototype, null],
	[Function.prototype, null],
	[Number, null],
	[Math, null],
	[Promise, null],
	[Symbol, null],
	[Uint32Array.prototype, null],
	[Element.prototype, null],
	[Node.prototype, null],
	[window, ['Promise', 'Uint32Array', 'WeakMap', 'Map', 'Set', 'Symbol', 'structuredClone', 'CSS']]
];

type Snapshot = Map<object, Map<PropertyKey, PropertyDescriptor | undefined>>;

function snapshot(): Snapshot {
	const taken: Snapshot = new Map();
	for (const [target, names] of watched()) {
		const own = new Map<PropertyKey, PropertyDescriptor | undefined>();
		for (const key of names ?? Reflect.ownKeys(target)) own.set(key, Object.getOwnPropertyDescriptor(target, key));
		taken.set(target, own);
	}
	return taken;
}

const same = (a?: PropertyDescriptor, b?: PropertyDescriptor) =>
	a === b ||
	(!!a &&
		!!b &&
		a.value === b.value &&
		a.get === b.get &&
		a.set === b.set &&
		a.writable === b.writable &&
		a.enumerable === b.enumerable &&
		a.configurable === b.configurable);

/** What differs from a snapshot. */
function changedSince(before: Snapshot): Change[] {
	const changes: Change[] = [];
	for (const [target, names] of watched()) {
		const was = before.get(target) ?? new Map<PropertyKey, PropertyDescriptor | undefined>();
		for (const key of new Set([...was.keys(), ...(names ?? Reflect.ownKeys(target))])) {
			const now = Object.getOwnPropertyDescriptor(target, key);
			if (!same(was.get(key), now)) changes.push({ target, key, before: was.get(key), after: now });
		}
	}
	return changes;
}

/** Puts every changed property as it was (`before`) or as axe left it (`after`). */
function put(changes: Change[], which: 'before' | 'after') {
	for (const change of changes) {
		const descriptor = change[which];
		try {
			if (descriptor) Object.defineProperty(change.target, change.key, descriptor);
			else Reflect.deleteProperty(change.target, change.key);
		} catch {
			// A property axe made unchangeable stays as it is.
		}
	}
}

let loading: Promise<{ engine: Axe; changes: Change[] }> | undefined;

/** Loads axe-core from the site once per document, and takes its polyfills back out. */
function load() {
	loading ??= new Promise((resolve, reject) => {
		const before = snapshot();
		const script = document.createElement('script');
		script.src = AXE_PATH;
		script.async = true;
		const timer = setTimeout(() => fail(Error('axe-core did not load in 30 s')), 30000);
		function fail(error: Error) {
			clearTimeout(timer);
			loading = undefined;
			script.remove();
			reject(error);
		}
		script.onload = () => {
			clearTimeout(timer);
			const changes = changedSince(before);
			put(changes, 'before');
			const engine = (window as Window & { axe?: Axe }).axe;
			if (engine) resolve({ engine, changes });
			else fail(Error('axe-core loaded but did not define window.axe'));
		};
		script.onerror = () => fail(Error('axe-core could not be loaded from ' + AXE_PATH));
		(document.head ?? document.documentElement).appendChild(script);
	});
	return loading;
}

/**
 * While axe runs: what it polyfilled, and a `structuredClone` where the browser has none (Chrome 91):
 * axe's colour maths clones number matrices with it.
 */
function lend(changes: Change[]): Change[] {
	const lent = [...changes];
	if (!('structuredClone' in window))
		lent.push({
			target: window,
			key: 'structuredClone',
			after: {
				value: <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
				writable: true,
				configurable: true
			}
		});
	return lent;
}

/** The theme the page shows: the app's own setting, else the system's. */
function theme(): Theme {
	const set = document.documentElement.dataset.theme;
	if (set === 'dark' || set === 'light') return set;
	return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Whether a finding is on the list: same rule, same theme, and the element matches exactly. */
function listed(entries: readonly Allowed[], rule: string, shown: Theme, node: NodeResult) {
	const element = node.element;
	return (
		!!element &&
		entries.some((entry) => {
			if (entry.rule !== rule || (entry.theme !== 'any' && entry.theme !== shown)) return false;
			try {
				return element.matches(entry.selector);
			} catch {
				return false;
			}
		})
	);
}

function issue(result: Result, nodes: NodeResult[]): AxeIssue {
	return {
		rule: result.id,
		impact: result.impact ?? null,
		help: result.help,
		tags: result.tags,
		nodes: nodes.map((n) => ({
			target: n.target.map(String).join(' '),
			html: n.html.replace(/\s+/g, ' ').slice(0, 160),
			why: why(n)
		}))
	};
}

/** The end of a selector, where its own element is named, within `most` characters. */
const tail = (selector: string, most: number) => (selector.length <= most ? selector : '…' + selector.slice(-(most - 1)));

/**
 * Why axe judged an element so, for the report: first the open dialog on top (modal or not, whether it
 * holds the element; Safari before 15.6 cannot tell `:modal`, and says so), then the failed checks with
 * their figures and the ends of the selectors they name, cut to what is left of 300 characters.
 */
function why(n: NodeResult): string {
	const dialog = [...document.querySelectorAll('dialog[open]')].pop();
	let top = '';
	if (dialog) {
		let state: string;
		try {
			state = dialog.matches(':modal') ? 'modal' : 'not modal';
		} catch {
			state = 'modal not known to this browser';
		}
		top = `dialog on top ${state}, ${n.element && dialog.contains(n.element) ? 'holding it' : 'not holding it'}; `;
	}
	const checks = [...n.any, ...n.all, ...n.none].map((check) => {
		const figures = check.data && typeof check.data === 'object' ? JSON.stringify(check.data).slice(0, 80) : String(check.data ?? '');
		const named = (check.relatedNodes ?? []).slice(0, 2).map((r) => tail(r.target.map(String).join(' '), 40));
		return `${check.id}${figures ? ' ' + figures : ''}${named.length ? ' near ' + named.join(', ') : ''}`;
	});
	return (top + checks.join('; ')).slice(0, 300);
}

/**
 * Renders what `content-visibility: auto` skips while it is off screen, until the returned function puts
 * it back. Skipped, an element keeps a placeholder box (its `contain-intrinsic-size`) that axe would
 * measure as its real one: rows of 60px placeholders where the real ones are 82 to 202px tall "overlap"
 * for target-size, and their text has no colours to compare. Set inline on those elements alone, and
 * only while axe runs, so the page's own choice (kept for speed) is undone for nothing else; nothing
 * scrolls, as rendering them by scrolling each into view would.
 */
function renderSkipped(root: ParentNode): () => void {
	const forced: { e: HTMLElement; value: string; priority: string }[] = [];
	for (const e of root.querySelectorAll<HTMLElement>('*')) {
		if (!e.style || styleOf(e).contentVisibility !== 'auto') continue;
		forced.push({ e, value: e.style.getPropertyValue('content-visibility'), priority: e.style.getPropertyPriority('content-visibility') });
		e.style.setProperty('content-visibility', 'visible', 'important');
	}
	return () => {
		for (const { e, value, priority } of forced)
			if (value) e.style.setProperty('content-visibility', value, priority);
			else e.style.removeProperty('content-visibility');
	};
}

/**
 * Runs axe on the page, or within `scope` (with `list` in place of the stored list: tests), once what animates has come to rest (a page fading in
 * after a resize is measured mid-fade otherwise: its colours are not yet the ones it settles on), with
 * what `content-visibility` skips rendered. `violations` holds every finding not on the stored list;
 * `listed` the ones that are. `dark` says whether the dark theme was shown, `inert` whether the
 * browser knows `inert` (before it, what is hidden with it stays in the keyboard's way), and
 * `unsettled` what was still moving when axe ran, if anything was.
 */
export async function axe(scope?: string, list: readonly Allowed[] = allowList.entries as Allowed[]) {
	const { engine, changes } = await load();
	const context: ElementContext = scope ? scope : document;
	const restore = renderSkipped((scope && document.querySelector(scope)) || document);
	// After the rendering: what starts animating as it first renders comes to rest too. What never
	// did is said with the result: its colours may be measured mid-way.
	const rest = await still();
	const lent = lend(changes);
	let results: AxeResults;
	put(lent, 'after');
	try {
		results = await engine.run(context, {
			runOnly: { type: 'tag', values: TAGS },
			// Off by default in axe; tagged WCAG 2.2 AA (2.5.8).
			rules: { 'target-size': { enabled: true } },
			resultTypes: ['violations'],
			elementRef: true
		});
		// A target partly under a fixed or sticky bar, or right beside one, is small only where the page happens to be
		// scrolled: a person scrolls. It is judged again scrolled clear of every bar; still too small
		// there, or never clear of one, it fails as it did.
		const sized = results.violations.find((r) => r.id === 'target-size');
		if (sized) sized.nodes = await judgedClear(engine, sized.nodes.filter(crowded));
	} catch (error) {
		throw Error('axe failed: ' + message(error));
	} finally {
		put(lent, 'before');
		restore();
	}
	const shown = theme();
	const violations: AxeIssue[] = [];
	const allowed: AxeIssue[] = [];
	for (const result of results.violations) {
		const ok = result.nodes.filter((n) => listed(list, result.id, shown, n));
		const bad = result.nodes.filter((n) => !ok.includes(n));
		if (bad.length) violations.push(issue(result, bad));
		if (ok.length) allowed.push(issue(result, ok));
	}
	return {
		dark: shown === 'dark',
		inert: 'inert' in HTMLElement.prototype,
		unsettled: rest === true ? undefined : rest,
		violations,
		listed: allowed
	};
}

/**
 * What covers an element at each of a grid of points of its box inside the viewport: the fixed or
 * sticky element (a bar) that what is drawn there is, or is inside, when it does not hold the element
 * itself; null where the element shows, or something else does. No points: none inside the viewport.
 */
export function barsOver(e: Element): (Element | null)[] {
	const box = e.getBoundingClientRect();
	const width = document.documentElement.clientWidth;
	const height = document.documentElement.clientHeight;
	const found: (Element | null)[] = [];
	for (let i = 0; i < 5; i++)
		for (let j = 0; j < 5; j++) {
			const x = box.left + 1 + ((box.width - 2) * i) / 4;
			const y = box.top + 1 + ((box.height - 2) * j) / 4;
			if (x < 0 || y < 0 || x >= width || y >= height) continue;
			const hit = document.elementFromPoint(x, y);
			let bar: Element | null = null;
			if (hit && hit !== e && !e.contains(hit))
				for (let n: Element | null = hit; n && !n.contains(e) && !bar; n = n.parentElement) {
					const position = styleOf(n).position;
					if (position === 'fixed' || position === 'sticky') bar = n;
				}
			found.push(bar);
		}
	return found;
}

/** Whether a bar covers an element somewhere in its box (`barsOver`). */
export function underBar(e: Element): boolean {
	return barsOver(e).some(Boolean);
}

/**
 * Whether a target is too close only to what a bar holds: right below a course's tabs a row's name, 20 px high
 * and with nothing else near it, was 21 px from the tab over it ("axe elearning/5101/content?folder=510113", Edge on
 * Windows, CI run 52738710207). As under the bar, a person scrolls. A neighbour in the page itself keeps the finding,
 * and so does a target that is itself in a bar: bars that stop one right below the other stay so however far a person scrolls.
 */
function besideBar(node: NodeResult): boolean {
	const near = node.any.find((check) => check.id === 'target-offset')?.relatedNodes ?? [];
	const inBar = (e: Element, other: Element) => {
		for (let n: Element | null = e; n && !n.contains(other); n = n.parentElement)
			if (/fixed|sticky/.test(styleOf(n).position)) return true;
		return false;
	};
	return near.length > 0 && near.every(({ element }) => !!element && inBar(element, node.element!) && !inBar(node.element!, element));
}

/**
 * Whether a target-size finding stands, for a target in a modal dialog. What lies behind a modal dialog can
 * neither be pressed nor cover anything a person sees there, but axe takes it for both: it learns that a
 * dialog is modal from what is at a point 10 px outside it, and a phone's sheet, as wide as the screen, has
 * none there. Safari 15.5 lists the tab bar behind an open sheet over its full-width button, which axe then
 * measured at 16.7 of its 343 px, and next to that sliver it found the sheet's own button above too close
 * ("axe layer event", the upright iPhone 15.5, CI run axe0-155-1, 26 Dec 2026). So the two checks are judged
 * apart, as axe accepts a target where either passes:
 * - its size: where everything axe names as covering it lies outside the dialog, the target's own box is
 *   measured against axe's least size; big enough, the finding goes;
 * - its neighbours: where every one axe names lies outside the dialog, none can be pressed, and it goes.
 * Anything of the dialog's own covering it, or too close to it, keeps the finding as axe made it, unless every
 * neighbour axe names lies outside the dialog: axe names only the neighbours it can see.
 */
export function crowded(node: NodeResult): boolean {
	const dialog = [...document.querySelectorAll('dialog[open]')].pop();
	if (!dialog || !node.element || !dialog.contains(node.element) || !modal(dialog)) return true;
	const outside = (related: NodeResult['any'][number]['relatedNodes'] = []) =>
		related.length > 0 && related.every(({ element }) => !!element && !dialog.contains(element));
	const size = node.any.find((check) => check.id === 'target-size');
	if (size && outside(size.relatedNodes)) {
		const least = typeof size.data?.minSize === 'number' ? size.data.minSize : 24;
		const box = node.element.getBoundingClientRect();
		if (box.width >= least && box.height >= least) return false;
	}
	const offset = node.any.find((check) => check.id === 'target-offset');
	return !offset || !outside(offset.relatedNodes);
}

/** Whether an open dialog is modal; Safari before 15.6 cannot say, and the app opens no other kind. */
function modal(dialog: Element): boolean {
	try {
		return dialog.matches(':modal');
	} catch {
		return true;
	}
}

/** The scroll offsets of an element's scrolling ancestors and the window, to be put back. */
function scrolls(e: Element): () => void {
	const kept: { box: Element; top: number; left: number }[] = [];
	for (let n = e.parentElement; n; n = n.parentElement)
		if (n.scrollHeight > n.clientHeight || n.scrollWidth > n.clientWidth) kept.push({ box: n, top: n.scrollTop, left: n.scrollLeft });
	const top = scrollY;
	const left = scrollX;
	return () => {
		for (const k of kept) {
			k.box.scrollTop = k.top;
			k.box.scrollLeft = k.left;
		}
		scrollWindow({ top, left });
	};
}

/** A target's least size (WCAG 2.5.8), in px. */
const TARGET = 24;

/** Whether a square of a target's least size, somewhere in the element, is all its own to press. */
function squareFree(e: Element): boolean {
	const box = e.getBoundingClientRect();
	const right = Math.min(box.right, document.documentElement.clientWidth);
	const bottom = Math.min(box.bottom, document.documentElement.clientHeight);
	const left = Math.max(box.left, 0);
	const room = right - left - TARGET;
	if (room < 0) return false;
	// Its last whole pixel, not its edge: Chrome takes a point 0.1 px short of the next element for that one's.
	const at = [TARGET - 1, TARGET / 2, 0.1];
	const columns = [left + room / 2, left, left + room];
	const own = (x: number, y: number) => at.every((dx) => belongs(document.elementFromPoint(x + dx, y), e));
	for (let y = Math.max(box.top, 0); y + TARGET <= bottom; ) {
		// Its lowest row first: covered in every column, no square that holds that row will do.
		const open = columns.filter((x) => own(x, y + at[0]));
		if (open.some((x) => at.every((dy) => own(x, y + dy)))) return true;
		y += open.length ? 1 : TARGET;
	}
	return false;
}

/**
 * Scrolls the page until `squareFree`: in a low window a card longer than what the bars leave is never
 * clear of them all, and a person scrolls to the part they press. Of a small phone on its side 208 px
 * show, 78 of them free, and a library's card in the week is 148 (Android 13, CI run 51780356296).
 * What scrolls may be a box of the page's own, the window hardly or not at all: a phone's week scrolls in
 * its grid, and the same card, its top under the day's head, failed in every low window (Opera on Android 11
 * and Firefox on the Android 14 foldable, CI run 52878852159). The inner boxes first, the window last.
 */
function revealPart(e: Element): boolean {
	const boxes: Element[] = [];
	for (let n = e.parentElement; n && n !== document.body; n = n.parentElement)
		if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(styleOf(n).overflowY)) boxes.push(n);
	for (const box of [...boxes, undefined]) {
		reveal(e, 'center', 'nearest');
		const { top: at, height } = e.getBoundingClientRect();
		const start = (box ? box.scrollTop : scrollY) + at;
		for (let top = -height; top < document.documentElement.clientHeight; top += TARGET / 3) {
			if (box) box.scrollTo({ top: start - top, behavior: 'instant' });
			else scrollWindow({ top: start - top });
			if (squareFree(e)) return true;
		}
	}
	return false;
}

/**
 * The target-size findings that stand: each one under a bar, or beside one, is scrolled clear of every bar (centred,
 * then at the top, the bottom, the nearest edge, or as much of it as a target needs: that first for one
 * longer than the window, of which `underBar` looks at too few points) and target-size runs again on it
 * alone. Clear and then of good size, it passes; still too small, or under a bar wherever it is
 * scrolled, it stays. The page is scrolled back as it was.
 */
async function judgedClear(engine: Axe, nodes: NodeResult[]): Promise<NodeResult[]> {
	const standing: NodeResult[] = [];
	for (const node of nodes) {
		const e = node.element;
		if (!e || !(underBar(e) || besideBar(node))) {
			standing.push(node);
			continue;
		}
		const back = scrolls(e);
		try {
			const ways = (['center', 'start', 'end', 'nearest'] as const).map((block) => () => {
				reveal(e, block, 'nearest');
				return !underBar(e);
			});
			const long = e.getBoundingClientRect().height > document.documentElement.clientHeight;
			ways.splice(long ? 0 : ways.length, 0, () => revealPart(e));
			if (!ways.some((way) => way())) {
				standing.push(node);
				continue;
			}
			const again = await engine.run(e, {
				runOnly: { type: 'rule', values: ['target-size'] },
				resultTypes: ['violations'],
				elementRef: true
			});
			// Still too small: with the figures of this run, the target clear of the bars.
			const second = again.violations.flatMap((r) => r.nodes).find((n) => n.element === e);
			if (second) standing.push({ ...node, any: second.any, all: second.all, none: second.none });
		} finally {
			back();
		}
	}
	return standing;
}
