import { CONTROL, DIFF_OP, STREAM } from '@full-self-browsing/phantom-stream/protocol';
import {
	createViewer,
	type ViewerHandle,
	type ViewerOptions
} from '@full-self-browsing/phantom-stream/renderer';
import {
	ALLOWED_CONTROL_KEYS,
	MIRROR_ASSET_PREFIX,
	unpackAssetFrame,
	type ClientBrowserMessage,
	type PhantomStreamControlType,
	type ServerBrowserMessage
} from '@mybicocca/relay/browser-protocol';

const ASSET_URL_CALL_RE = /url\(\s*(["'])__mb_asset__:([^"']+)\1\s*\)/g;
const FONT_FACE_ASSET_RE =
	/url\(\s*(["'])__mb_asset__:([^"']+)\1\s*\)((?:\s*(?:format|tech)\([^)]*\))*)/gi;
const FONT_FACE_BLOCK_RE = /@font-face\s*\{[^}]*\}/gi;
const TRANSPARENT_GIF_DATA_URL =
	'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const INTERACTIVE_HOVER_SELECTOR =
	'a, button, [role="button"], [role="menuitem"], [aria-haspopup], .dropdown, .spid-idp-button, summary';

interface SrcsetEntry {
	url: string;
	descriptor: string;
}

interface StyleSourceLike {
	sourceId?: string;
	scope?: { kind?: string; hostNid?: string; frameNid?: string };
	mbSheetHref?: string;
}

interface ShadowRootLike {
	hostNid?: string;
	nodeIds?: unknown[];
	styleSources?: StyleSourceLike[];
}

interface FramePayloadLike {
	frameNid?: string;
	kind?: string;
	nodeIds?: unknown[];
	shadowRoots?: ShadowRootLike[];
	frames?: FramePayloadLike[];
	styleSources?: StyleSourceLike[];
}

interface SnapshotPayloadLike {
	nodeIds?: unknown[];
	styleSources?: StyleSourceLike[];
	shadowRoots?: ShadowRootLike[];
	frames?: FramePayloadLike[];
}

type StylesheetMsg = Extract<ServerBrowserMessage, { type: 'dom_stylesheet' }>;

export interface DomMirrorControllerOptions {
	container: HTMLElement;
	onCommand: (cmd: ClientBrowserMessage) => void;
	onFirstPaint?: () => void;
}

function isElementNode(node: unknown): node is Element {
	return typeof node === 'object' && node !== null && (node as Node).nodeType === 1;
}

export function elementOfTarget(target: EventTarget | null): Element | null {
	if (isElementNode(target)) return target;
	if (typeof target === 'object' && target !== null && 'parentElement' in target) {
		const parent = (target as Node).parentElement;
		return isElementNode(parent) ? parent : null;
	}
	return null;
}

/**
 * Feature-detects WebKit's strict sandbox event-listener policy: Safari (desktop & iOS) checks
 * `canExecuteScripts()` on the event target's document (`iframe.contentDocument`) before invoking
 * ANY listener — even parent-realm listeners attached via `doc.addEventListener(...)`.
 *
 * Returns `true` when parent-attached listeners on `sandbox="allow-same-origin"` are blocked
 * (WebKit/Safari), and `false` on Chromium/Firefox where strict `sandbox="allow-same-origin"`
 * works unmodified.
 */
export function probeSandboxBlocksParentListeners(iframe: HTMLIFrameElement): boolean {
	try {
		const doc = iframe.contentDocument;
		if (!doc) return false;
		let fired = false;
		const onProbe = () => {
			fired = true;
		};
		doc.addEventListener('__mb_sandbox_probe__', onProbe);
		doc.dispatchEvent(new Event('__mb_sandbox_probe__'));
		doc.removeEventListener('__mb_sandbox_probe__', onProbe);
		return !fired;
	} catch {
		return false;
	}
}

/**
 * Puts the still empty frame in anew around `fill`, which gives it its first page: a frame's first page
 * is no entry in the tab's history. In Firefox 115 a page set on a frame that had already loaded empty
 * is one, and the first Back emptied the frame, leaving a white page, where it should leave the sign-in.
 * Later pages take the place of the one before in every browser. The frame gets another window and
 * document here: nothing may have taken hold of its first ones. Only for a frame that has loaded empty
 * (`#emptyDocument`).
 */
export function fillAnew(frame: HTMLIFrameElement, fill: () => void): void {
	const parent = frame.parentNode;
	if (!parent) return fill();
	const next = frame.nextSibling;
	frame.remove();
	try {
		fill();
	} finally {
		parent.insertBefore(frame, next);
	}
}

function tagOf(node: unknown): string {
	return isElementNode(node) ? node.tagName.toLowerCase() : '';
}

function isEditableTarget(el: Element): boolean {
	const tag = el.tagName.toLowerCase();
	if (tag === 'textarea') return true;
	if (tag === 'input') {
		const type = ((el as HTMLInputElement).type || 'text').toLowerCase();
		return (
			type !== 'checkbox' &&
			type !== 'radio' &&
			type !== 'button' &&
			type !== 'submit' &&
			type !== 'reset' &&
			type !== 'image' &&
			type !== 'file'
		);
	}
	return Boolean((el as HTMLElement).isContentEditable);
}

/**
 * A sign-in's fields hold names and codes, not words: a phone's keyboard leaves them as typed, as in the
 * app's own (OnboardingModals.svelte). Gboard in Italian made "mi.rossi99" of "m.rossi99", and the
 * university refused the name. What the page itself says of a field stays.
 */
const AS_TYPED = { autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' } as const;

function keepAsTyped(field: Element): void {
	for (const [name, value] of Object.entries(AS_TYPED))
		if (!field.hasAttribute(name)) field.setAttribute(name, value);
}

function bytesToDataUrl(mime: string, bytes: Uint8Array): string {
	let bin = '';
	// Keep apply chunk size well below JavaScriptCore's argument/stack limit on iOS Safari.
	for (let i = 0; i < bytes.length; i += 0x2000) {
		bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x2000) as unknown as number[]);
	}
	return `data:${mime};base64,${btoa(bin)}`;
}

function elementsInSubtree(root: ParentNode | Element): Element[] {
	const out: Element[] = [];
	if (isElementNode(root)) out.push(root);
	if ('querySelectorAll' in root && typeof root.querySelectorAll === 'function') {
		const descendants = root.querySelectorAll('*');
		for (let i = 0; i < descendants.length; i++) out.push(descendants[i]);
	}
	return out;
}

/**
 * Sandboxed DOM mirror client powered by PhantomStream (`createViewer` with strict
 * `sandbox="allow-same-origin"` — ZERO `allow-scripts` — and `mediaMode: 'off'`).
 *
 * Hydrates streamed binary image/font assets as `data:` URIs (100% compatible with
 * PhantomStream's strict `CSP_META` and issuing zero external client requests), mounts
 * CDP-extracted stylesheets into PhantomStream's ordered `<head>` slots, renders live
 * `<canvas>` QR updates, delegates link/form navigations remotely, and relays whitelisted
 * DOM actions back over WebSocket.
 */
export class DomMirrorController {
	readonly #container: HTMLElement;
	readonly #onCommand: (cmd: ClientBrowserMessage) => void;
	readonly #onFirstPaint: (() => void) | undefined;
	readonly #viewer: ViewerHandle;
	readonly #iframe: HTMLIFrameElement | null;
	/**
	 * The frame's document as it was put in, until its first page. Another one before that tells that the
	 * browser has loaded the empty frame as a page of its own (Firefox 115), after which the next is an
	 * entry in the history. The others keep the one they put in; none to be seen is no answer.
	 */
	#emptyDocument: Document | null = null;
	#dispatchToViewer: ((type: string, payload: Record<string, unknown>) => void) | null = null;

	// PhantomStream element <-> nid identity index mirrored in lockstep with `createViewer`.
	readonly #nidToNode = new Map<string, Element>();
	#nodeToNid = new WeakMap<Element, string>();

	// Streamed binary asset cache (`url -> data:<mime>;base64,...`) & reactive hydration maps.
	readonly #assetUrls = new Map<string, string>();
	readonly #pendingImgBindings = new Map<string, Set<Element>>();
	readonly #pendingCssBindings = new Map<string, Set<HTMLStyleElement>>();
	readonly #pendingStyleAttrBindings = new Map<string, Set<HTMLElement>>();
	readonly #dirtyStyleElements = new Set<HTMLStyleElement>();
	readonly #styleTemplates = new WeakMap<HTMLStyleElement, string>();
	readonly #inlineStyleTemplates = new WeakMap<HTMLElement, string>();
	#styleFlushRaf: number | undefined;

	readonly #docStylesheets = new Map<string, StylesheetMsg>();
	readonly #queuedCanvases: Array<{ docSeq: number; nodeId: string; dataUrl: string }> = [];
	readonly #pendingPostSnapshot: Array<{
		docSeq: number;
		psType: string;
		payload: Record<string, unknown>;
	}> = [];
	readonly #detachFrameListeners: Array<() => void> = [];

	#currentDocSeq = 0;
	#loadedDocSeq = 0;
	#lastSnapshot: SnapshotPayloadLike | null = null;
	#snapshotLoading = false;
	#hasPainted = false;
	#destroyed = false;
	#sandboxBlocksParentListeners = false;
	#detachDocListeners: (() => void) | null = null;

	// Local focused-input & scroll reconciliation so remote echoes never fight user input.
	#focusedInputNid: string | null = null;
	#pendingInput: {
		docSeq: number;
		nodeId: string;
		value: string;
		timer: ReturnType<typeof setTimeout>;
	} | null = null;
	#lastHoverNid = '';
	#hoverTimer: ReturnType<typeof setTimeout> | undefined;
	#scrollTimer: ReturnType<typeof setTimeout> | undefined;
	#lastLocalScrollAt = 0;
	#lastLocalScroll = { x: 0, y: 0 };

	readonly #onIframeLoad = () => {
		if (!this.#destroyed) this.#handleSnapshotLoaded();
	};

	constructor(options: DomMirrorControllerOptions) {
		this.#container = options.container;
		this.#onCommand = options.onCommand;
		this.#onFirstPaint = options.onFirstPaint;

		const silentLogger = {
			info() {},
			warn() {},
			error() {}
		};

		const viewerOptions: ViewerOptions & { mediaMode?: 'off' | 'poster' | 'reference' } = {
			container: options.container,
			mediaMode: 'off',
			logger: silentLogger,
			transport: {
				send: (type, payload) => {
					if (this.#destroyed || this.#currentDocSeq <= 0) return;
					if (type !== CONTROL.START && type !== CONTROL.SUBTREE_REQUEST) return;
					this.#onCommand({
						type: 'ps_control',
						docSeq: this.#currentDocSeq,
						psType: type as PhantomStreamControlType,
						payload: (payload ?? {}) as Record<string, unknown>
					});
				},
				onMessage: (handler) => {
					this.#dispatchToViewer = handler as (
						type: string,
						payload: Record<string, unknown>
					) => void;
					return () => {
						this.#dispatchToViewer = null;
					};
				}
			}
		};

		this.#viewer = createViewer(viewerOptions);
		this.#iframe = options.container.querySelector<HTMLIFrameElement>(
			'[data-phantomstream-ui="viewer"] > iframe'
		);
		if (this.#iframe) {
			this.#emptyDocument = this.#iframe.contentDocument;
			this.#iframe.setAttribute('title', 'UniMiB sign-in');
			// Feature-detect Safari/WebKit where `sandbox="allow-same-origin"` blocks parent-realm
			// DOM event listeners on `iframe.contentDocument`. On WebKit only, add `allow-scripts`
			// BEFORE any `srcdoc` is written so our parent event listeners execute; untrusted scripts
			// remain 100% blocked by PhantomStream's first-in-`<head>` `CSP_META` (`default-src 'none'`)
			// plus server & post-parse sanitization, and forms/popups/top-navigation remain sandboxed.
			this.#sandboxBlocksParentListeners = probeSandboxBlocksParentListeners(this.#iframe);
			if (this.#sandboxBlocksParentListeners) {
				this.#iframe.setAttribute('sandbox', 'allow-same-origin allow-scripts');
			}
			// Registered AFTER `createViewer`'s own load listeners so PhantomStream finishes
			// `sanitizeFragment`, `resetIdentityIndex`, `installStyleSources`, `installShadowRoots`,
			// and `installFrames` before our hydration & event listeners run.
			this.#iframe.addEventListener('load', this.#onIframeLoad);
		}
	}

	/** Feeds a sanitized PhantomStream message from the remote browser into `createViewer`. */
	applyPhantomStreamMessage(
		docSeq: number,
		psType: string,
		payload: Record<string, unknown>
	): void {
		if (this.#destroyed || docSeq < this.#currentDocSeq) return;

		if (docSeq > this.#currentDocSeq) {
			this.#currentDocSeq = docSeq;
			this.#clearPerDocState();
		}

		if (psType === STREAM.SNAPSHOT) {
			this.#clearPendingInput(false);
			this.#focusedInputNid = null;
			this.#lastHoverNid = '';
			this.#pendingPostSnapshot.length = 0;
			this.#nidToNode.clear();
			this.#nodeToNid = new WeakMap();
			this.#lastSnapshot = payload as SnapshotPayloadLike;
			this.#snapshotLoading = true;
			const show = () => this.#dispatchToViewer?.(psType, payload);
			/* Never filled, it is empty and hidden still: nobody types in it or reads it. */
			const before = this.#emptyDocument;
			const now = before && this.#iframe?.contentDocument;
			this.#emptyDocument = null;
			if (this.#iframe && now && now !== before) fillAnew(this.#iframe, show);
			else show();
			return;
		}

		// Queue mutations/scrolls/subtree responses until the newly written `srcdoc` finishes loading
		// so diffs from a new navigation never collide with the previous page's dying DOM.
		if (this.#snapshotLoading) {
			if (this.#pendingPostSnapshot.length < 128) {
				this.#pendingPostSnapshot.push({ docSeq, psType, payload });
			}
			return;
		}

		this.#deliverLiveMessage(psType, payload);
	}

	/** Applies a CDP-extracted external/mutated CSS stylesheet to the mirrored document. */
	applyStylesheet(msg: StylesheetMsg): void {
		if (this.#destroyed || msg.docSeq < this.#currentDocSeq) return;
		if (msg.docSeq > this.#currentDocSeq) {
			this.#currentDocSeq = msg.docSeq;
			this.#clearPerDocState();
		}
		this.#docStylesheets.set(msg.sheetId, msg);
		const doc = this.#iframe?.contentDocument;
		if (!doc?.head || this.#loadedDocSeq !== msg.docSeq) {
			return;
		}
		this.#mountStylesheet(doc, msg);
	}

	/** Draws a remote `<canvas>` PNG snapshot (e.g. SPID/CIE QR code) onto the mirrored node. */
	applyCanvasSnapshot(docSeq: number, nodeId: string, dataUrl: string): void {
		if (this.#destroyed || docSeq < this.#currentDocSeq) return;
		const node = this.#nidToNode.get(nodeId);
		if (!node || (tagOf(node) !== 'canvas' && tagOf(node) !== 'img')) {
			if (this.#queuedCanvases.length < 32) {
				this.#queuedCanvases.push({ docSeq, nodeId, dataUrl });
			}
			return;
		}
		this.#applyCanvasToElement(node, dataUrl);
	}

	/** Registers a streamed binary image/font asset as a `data:` URI and hydrates pending nodes. */
	applyAssetFrame(buffer: ArrayBuffer): void {
		if (this.#destroyed) return;
		const unpacked = unpackAssetFrame(buffer);
		if (!unpacked) return;
		const { header, bytes } = unpacked;

		const freshUrls = header.urls.filter((u) => !this.#assetUrls.has(u));
		if (freshUrls.length === 0) return;

		// Use `data:<mime>;base64,...` (not `blob:`) so every image and @font-face complies with
		// PhantomStream's built-in `CSP_META` (`img-src ... data:; font-src ... data:`).
		const dataUrl = bytesToDataUrl(header.mime, bytes);
		for (const url of header.urls) {
			this.#assetUrls.set(url, dataUrl);
		}

		for (const url of header.urls) {
			const imgNodes = this.#pendingImgBindings.get(url);
			if (imgNodes) {
				this.#pendingImgBindings.delete(url);
				for (const el of imgNodes) {
					if (el.isConnected) this.#bindElementMedia(el);
				}
			}

			const styleEls = this.#pendingCssBindings.get(url);
			if (styleEls) {
				this.#pendingCssBindings.delete(url);
				for (const styleEl of styleEls) {
					if (styleEl.isConnected) this.#dirtyStyleElements.add(styleEl);
				}
				this.#scheduleStyleFlush();
			}

			const inlineEls = this.#pendingStyleAttrBindings.get(url);
			if (inlineEls) {
				this.#pendingStyleAttrBindings.delete(url);
				for (const el of inlineEls) {
					if (el.isConnected) this.#resolveInlineStyle(el);
				}
			}
		}
	}

	/** Cleans up PhantomStream viewer, iframe listeners, timers, and cached assets. */
	destroy(): void {
		if (this.#destroyed) return;
		this.#destroyed = true;
		this.#clearPendingInput(false);
		clearTimeout(this.#hoverTimer);
		clearTimeout(this.#scrollTimer);
		if (this.#styleFlushRaf !== undefined) {
			cancelAnimationFrame(this.#styleFlushRaf);
			this.#styleFlushRaf = undefined;
		}
		this.#dirtyStyleElements.clear();
		this.#detachDocListeners?.();
		this.#detachDocListeners = null;
		this.#clearFrameListeners();
		this.#iframe?.removeEventListener('load', this.#onIframeLoad);
		try {
			this.#viewer.destroy();
		} catch {
			// Ignore teardown errors.
		}
		this.#container.replaceChildren();
		this.#nidToNode.clear();
		this.#assetUrls.clear();
		this.#pendingImgBindings.clear();
		this.#pendingCssBindings.clear();
		this.#pendingStyleAttrBindings.clear();
		this.#pendingPostSnapshot.length = 0;
	}

	#clearPerDocState(): void {
		this.#clearPendingInput(false);
		this.#focusedInputNid = null;
		this.#lastHoverNid = '';
		this.#lastLocalScrollAt = 0;
		this.#lastLocalScroll = { x: 0, y: 0 };
		this.#snapshotLoading = false;
		this.#lastSnapshot = null;
		this.#nidToNode.clear();
		this.#nodeToNid = new WeakMap();
		this.#pendingImgBindings.clear();
		this.#pendingCssBindings.clear();
		this.#pendingStyleAttrBindings.clear();
		this.#dirtyStyleElements.clear();
		this.#docStylesheets.clear();
		this.#queuedCanvases.length = 0;
		this.#pendingPostSnapshot.length = 0;
		this.#clearFrameListeners();
	}

	#clearFrameListeners(): void {
		for (const detach of this.#detachFrameListeners.splice(0)) {
			try {
				detach();
			} catch {
				// Ignore detached frame cleanup errors.
			}
		}
	}

	#handleSnapshotLoaded(): void {
		const doc = this.#iframe?.contentDocument;
		const snapshot = this.#lastSnapshot;
		if (!doc?.body || !snapshot) return;
		if (doc.URL && !doc.URL.startsWith('about:')) return;

		this.#snapshotLoading = false;
		this.#loadedDocSeq = this.#currentDocSeq;
		this.#clearFrameListeners();

		// 1. Remove PhantomStream's `body { overflow: hidden }` / transparent selection reset so
		//    long login & SPID pages scroll natively and input text selection works naturally.
		if (doc.head) {
			const styles = doc.head.querySelectorAll('style:not([data-ps-style-source-id])');
			for (let i = styles.length - 1; i >= 0; i--) {
				const text = styles[i].textContent ?? '';
				if (text.includes('overflow: hidden') && text.includes('::-webkit-scrollbar')) {
					styles[i].remove();
					break;
				}
			}
		}

		// 2. Mirror PhantomStream's positional `nodeIds` index so UI interactions resolve exact `nid`s.
		this.#nidToNode.clear();
		this.#nodeToNid = new WeakMap();
		this.#pairElements(Array.from(doc.body.querySelectorAll('*')), snapshot.nodeIds);

		// 3. Stamp `data-mb-sheet-href` onto PhantomStream's ordered `<link>` style placeholders
		//    and hydrate any inline `<style>` tags carrying `__mb_asset__:` tokens.
		this.#wireStyleSourceSlots(doc, snapshot.styleSources);
		this.#hydrateSubtree(doc.documentElement);

		// 4. Index & hydrate open shadow roots and same-origin frames.
		this.#syncShadowRoots(snapshot.shadowRoots);
		this.#syncFrames(snapshot.frames);

		// 5. Mount all CDP stylesheets recorded for this document into their exact `<head>` slots.
		for (const sheet of this.#docStylesheets.values()) {
			if (sheet.docSeq === this.#currentDocSeq) this.#mountStylesheet(doc, sheet);
		}

		// 6. Attach capturing interaction listeners on the mirrored document.
		this.#attachDocumentListeners(doc);

		// 7. Apply any queued `<canvas>` snapshots.
		const canvases = this.#queuedCanvases.splice(0);
		for (const c of canvases) {
			if (c.docSeq !== this.#currentDocSeq) continue;
			const node = this.#nidToNode.get(c.nodeId);
			if (node) this.#applyCanvasToElement(node, c.dataUrl);
		}

		// 8. Drain any mutations/scrolls that arrived while `srcdoc` was parsing.
		const queued = this.#pendingPostSnapshot.splice(0);
		for (const item of queued) {
			if (item.docSeq === this.#currentDocSeq) {
				this.#deliverLiveMessage(item.psType, item.payload);
			}
		}

		if (!this.#hasPainted) {
			this.#hasPainted = true;
			this.#onFirstPaint?.();
		}
	}

	#deliverLiveMessage(psType: string, payload: Record<string, unknown>): void {
		if (psType === STREAM.SCROLL) {
			// Avoid remote scroll echoes fighting active user scrolling.
			if (Date.now() - this.#lastLocalScrollAt < 500) return;
			this.#dispatchToViewer?.(psType, payload);
			return;
		}

		if (psType === STREAM.SUBTREE_RESPONSE) {
			const nid = payload.nid != null ? String(payload.nid) : '';
			const target = nid ? this.#nidToNode.get(nid) : undefined;
			const parent = target?.parentElement ?? null;
			const nextSib = target?.nextElementSibling ?? null;
			this.#dispatchToViewer?.(psType, payload);
			if (payload.status === 'ok' && parent) {
				if (target) this.#removeIndexedSubtree(target);
				const imported = nextSib ? nextSib.previousElementSibling : parent.lastElementChild;
				if (imported && imported !== target) {
					this.#indexSubtree(imported, payload.nodeIds);
					this.#hydrateSubtree(imported);
					this.#syncShadowRoots(payload.shadowRoots as ShadowRootLike[] | undefined);
					this.#syncFrames(payload.frames as FramePayloadLike[] | undefined);
				}
			}
			this.#preserveLocalScroll();
			return;
		}

		if (psType !== STREAM.MUTATIONS || !Array.isArray(payload.mutations)) {
			this.#dispatchToViewer?.(psType, payload);
			return;
		}

		const rawOps = payload.mutations as Array<Record<string, unknown>>;
		const filteredOps: Array<Record<string, unknown>> = [];
		for (const op of rawOps) {
			if (op.op === DIFF_OP.VALUE) {
				const nid = op.nid != null ? String(op.nid) : '';
				if (nid && nid === this.#focusedInputNid) continue;
				const el = nid ? this.#nidToNode.get(nid) : undefined;
				if (
					el &&
					tagOf(el) === 'input' &&
					((el as HTMLInputElement).type || '').toLowerCase() === 'password'
				) {
					continue;
				}
			}
			filteredOps.push(op);
		}
		if (filteredOps.length === 0) return;

		const hasStructuralOp = filteredOps.some(
			(op) =>
				op.op === DIFF_OP.ADD ||
				op.op === DIFF_OP.REMOVE ||
				op.op === DIFF_OP.SHADOW_ROOT ||
				op.op === DIFF_OP.FRAME
		);

		if (!hasStructuralOp) {
			this.#dispatchToViewer?.(STREAM.MUTATIONS, { ...payload, mutations: filteredOps });
			this.#hydrateAfterNonStructuralOps(filteredOps);
			this.#preserveLocalScroll();
			return;
		}

		// Dispatch structural batches op-by-op so our client `nid <-> Element` map stays 100%
		// synchronized with `createViewer`'s internal index (including nested parent->child ADDs).
		for (const op of filteredOps) {
			this.#deliverSingleMutationOp(payload, op);
		}
		this.#preserveLocalScroll();
	}

	#deliverSingleMutationOp(
		batchPayload: Record<string, unknown>,
		op: Record<string, unknown>
	): void {
		switch (op.op) {
			case DIFF_OP.ADD: {
				const parentNid = op.parentNid != null ? String(op.parentNid) : '';
				const beforeNid = op.beforeNid != null ? String(op.beforeNid) : '';
				const parent = parentNid ? this.#nidToNode.get(parentNid) : undefined;
				const before = beforeNid ? (this.#nidToNode.get(beforeNid) ?? null) : null;
				const prevAnchor = before
					? before.previousElementSibling
					: (parent?.lastElementChild ?? null);

				this.#dispatchToViewer?.(STREAM.MUTATIONS, { ...batchPayload, mutations: [op] });

				if (parent) {
					const inserted = before ? before.previousElementSibling : parent.lastElementChild;
					if (inserted && inserted !== prevAnchor && !this.#nodeToNid.has(inserted)) {
						this.#indexSubtree(inserted, op.nodeIds);
						this.#hydrateSubtree(inserted);
						this.#syncShadowRoots(op.shadowRoots as ShadowRootLike[] | undefined);
						this.#syncFrames(op.frames as FramePayloadLike[] | undefined);
					}
				}
				return;
			}

			case DIFF_OP.REMOVE: {
				const nid = op.nid != null ? String(op.nid) : '';
				const target = nid ? this.#nidToNode.get(nid) : undefined;
				if (target) this.#removeIndexedSubtree(target);
				this.#dispatchToViewer?.(STREAM.MUTATIONS, { ...batchPayload, mutations: [op] });
				return;
			}

			case DIFF_OP.SHADOW_ROOT: {
				this.#dispatchToViewer?.(STREAM.MUTATIONS, { ...batchPayload, mutations: [op] });
				this.#syncShadowRoots([op as ShadowRootLike]);
				return;
			}

			case DIFF_OP.FRAME: {
				this.#dispatchToViewer?.(STREAM.MUTATIONS, { ...batchPayload, mutations: [op] });
				if (op.frame && typeof op.frame === 'object') {
					this.#syncFrames([op.frame as FramePayloadLike]);
				}
				return;
			}

			default: {
				this.#dispatchToViewer?.(STREAM.MUTATIONS, { ...batchPayload, mutations: [op] });
				this.#hydrateAfterNonStructuralOps([op]);
				return;
			}
		}
	}

	#hydrateAfterNonStructuralOps(ops: Array<Record<string, unknown>>): void {
		const doc = this.#iframe?.contentDocument;
		for (const op of ops) {
			if (op.op === DIFF_OP.ATTR) {
				const nid = op.nid != null ? String(op.nid) : '';
				const el = nid ? this.#nidToNode.get(nid) : undefined;
				if (el) this.#hydrateElement(el);
			} else if (op.op === DIFF_OP.TEXT) {
				const nid = op.nid != null ? String(op.nid) : '';
				const el = nid ? this.#nidToNode.get(nid) : undefined;
				if (el && tagOf(el) === 'style') this.#hydrateElement(el);
			} else if (op.op === DIFF_OP.STYLE_SOURCE && doc) {
				const source = op.source as StyleSourceLike | undefined;
				if (source?.sourceId) {
					this.#wireStyleSourceSlots(doc, [source]);
					const el = doc.querySelector<HTMLStyleElement>(
						`style[data-ps-style-source-id="${CSS.escape(source.sourceId)}"]`
					);
					if (el) this.#hydrateElement(el);
				}
			}
		}
	}

	#preserveLocalScroll(): void {
		if (Date.now() - this.#lastLocalScrollAt >= 800) return;
		try {
			this.#iframe?.contentWindow?.scrollTo(this.#lastLocalScroll.x, this.#lastLocalScroll.y);
		} catch {
			// Ignore scroll restore errors.
		}
	}

	#pairElements(elements: Element[], nodeIds: unknown): void {
		if (!Array.isArray(nodeIds)) return;
		const len = Math.min(elements.length, nodeIds.length);
		for (let i = 0; i < len; i++) {
			const raw = nodeIds[i];
			if (raw === undefined || raw === null) continue;
			const nid = String(raw);
			this.#nidToNode.set(nid, elements[i]);
			this.#nodeToNid.set(elements[i], nid);
		}
	}

	#indexSubtree(root: Element, nodeIds: unknown): void {
		this.#pairElements(elementsInSubtree(root), nodeIds);
	}

	#removeIndexedSubtree(root: Element): void {
		for (const el of elementsInSubtree(root)) {
			const nid = this.#nodeToNid.get(el);
			if (nid && this.#nidToNode.get(nid) === el) this.#nidToNode.delete(nid);
			this.#nodeToNid.delete(el);
		}
	}

	#syncShadowRoots(shadowRoots: ShadowRootLike[] | undefined): void {
		if (!Array.isArray(shadowRoots)) return;
		for (const sr of shadowRoots) {
			if (!sr?.hostNid) continue;
			const host = this.#nidToNode.get(String(sr.hostNid));
			const root = host?.shadowRoot;
			if (!root) continue;
			this.#pairElements(Array.from(root.querySelectorAll('*')), sr.nodeIds);
			for (const el of root.querySelectorAll('*')) {
				this.#hydrateElement(el);
			}
		}
	}

	#syncFrames(frames: FramePayloadLike[] | undefined): void {
		if (!Array.isArray(frames)) return;
		for (const frame of frames) {
			if (!frame?.frameNid || frame.kind !== 'same-origin') continue;
			const frameEl = this.#nidToNode.get(String(frame.frameNid)) as HTMLIFrameElement | undefined;
			if (!frameEl || tagOf(frameEl) !== 'iframe') continue;

			const bindFrameDoc = () => {
				try {
					const fDoc = frameEl.contentDocument;
					if (!fDoc?.body) return;
					this.#pairElements(Array.from(fDoc.body.querySelectorAll('*')), frame.nodeIds);
					this.#wireStyleSourceSlots(fDoc, frame.styleSources);
					this.#hydrateSubtree(fDoc.documentElement);
					this.#syncShadowRoots(frame.shadowRoots);
					this.#syncFrames(frame.frames);
					this.#detachFrameListeners.push(this.#bindListenersOnDocument(fDoc));
				} catch {
					// Ignore inaccessible frame documents.
				}
			};

			frameEl.addEventListener('load', bindFrameDoc);
			this.#detachFrameListeners.push(() => frameEl.removeEventListener('load', bindFrameDoc));
			if (
				this.#sandboxBlocksParentListeners &&
				frameEl.getAttribute('sandbox') === 'allow-same-origin' &&
				frameEl.hasAttribute('srcdoc')
			) {
				frameEl.setAttribute('sandbox', 'allow-same-origin allow-scripts');
				const currentSrcdoc = frameEl.getAttribute('srcdoc');
				if (currentSrcdoc !== null) {
					frameEl.setAttribute('srcdoc', currentSrcdoc);
					continue;
				}
			}
			bindFrameDoc();
		}
	}

	#wireStyleSourceSlots(doc: Document, styleSources: StyleSourceLike[] | undefined): void {
		if (!Array.isArray(styleSources) || !doc.head) return;
		for (const source of styleSources) {
			if (!source?.sourceId) continue;
			const el = doc.head.querySelector<HTMLStyleElement>(
				`style[data-ps-style-source-id="${CSS.escape(String(source.sourceId))}"]`
			);
			if (!el) continue;
			if (source.mbSheetHref) {
				el.setAttribute('data-mb-sheet-href', source.mbSheetHref);
				for (const sheet of this.#docStylesheets.values()) {
					if (
						sheet.docSeq === this.#currentDocSeq &&
						(sheet.href === source.mbSheetHref || sheet.aliases?.includes(source.mbSheetHref))
					) {
						this.#mountStylesheet(doc, sheet);
						break;
					}
				}
			}
		}
	}

	#mountStylesheet(doc: Document, msg: StylesheetMsg): void {
		const head = doc.head ?? doc.documentElement;
		if (!head) return;

		// Update existing CDP stylesheet in place on `CSS.styleSheetChanged`.
		let styleEl = doc.querySelector<HTMLStyleElement>(
			`style[data-mb-cdp-sheet="${CSS.escape(msg.sheetId)}"]`
		);

		if (!styleEl && (msg.href || msg.aliases?.length)) {
			const candidateHrefs = [...(msg.href ? [msg.href] : []), ...(msg.aliases ?? [])];
			for (const candidate of candidateHrefs) {
				const existingStyle = doc.querySelector<HTMLStyleElement>(
					`style[data-mb-sheet-href="${CSS.escape(candidate)}"]`
				);
				if (existingStyle) {
					styleEl = existingStyle;
					styleEl.setAttribute('data-mb-cdp-sheet', msg.sheetId);
					break;
				}
			}
		}

		if (!styleEl) {
			styleEl = doc.createElement('style');
			styleEl.setAttribute('data-mb-cdp-sheet', msg.sheetId);
			if (msg.href) styleEl.setAttribute('data-mb-sheet-href', msg.href);
			if (msg.media) styleEl.setAttribute('media', msg.media);
			head.appendChild(styleEl);
		}

		styleEl.disabled = Boolean(msg.disabled);
		this.#styleTemplates.set(styleEl, msg.css);
		this.#resolveStyleElement(styleEl);
	}

	#hydrateSubtree(root: Element | null): void {
		if (!root) return;
		for (const el of elementsInSubtree(root)) {
			this.#hydrateElement(el);
		}
	}

	#hydrateElement(el: Element): void {
		const tag = tagOf(el);
		if (tag === 'style') {
			const styleEl = el as HTMLStyleElement;
			const raw = styleEl.textContent ?? '';
			if (raw.includes(MIRROR_ASSET_PREFIX)) {
				this.#styleTemplates.set(styleEl, raw);
				this.#resolveStyleElement(styleEl);
			}
			return;
		}

		if (isEditableTarget(el)) keepAsTyped(el);

		if (
			el.hasAttribute('data-mb-img') ||
			el.hasAttribute('data-mb-inline-img') ||
			el.hasAttribute('data-mb-imgset') ||
			el.hasAttribute('data-mb-svg-url') ||
			el.hasAttribute('data-mb-inline-svg-url')
		) {
			this.#bindElementMedia(el);
		}

		const inlineStyle = el.getAttribute('style');
		if (inlineStyle && inlineStyle.includes(MIRROR_ASSET_PREFIX)) {
			const htmlEl = el as HTMLElement;
			this.#inlineStyleTemplates.set(htmlEl, inlineStyle);
			this.#resolveInlineStyle(htmlEl);
		}
	}

	#bindElementMedia(el: Element): void {
		const inlineSrc = el.getAttribute('data-mb-inline-img');
		if (inlineSrc) {
			const attr = tagOf(el) === 'video' ? 'poster' : 'src';
			if (el.getAttribute(attr) !== inlineSrc) el.setAttribute(attr, inlineSrc);
		}

		const srcUrl = el.getAttribute('data-mb-img');
		if (srcUrl) {
			const dataUrl = this.#assetUrls.get(srcUrl);
			if (dataUrl) {
				const attr = tagOf(el) === 'video' ? 'poster' : 'src';
				if (el.getAttribute(attr) !== dataUrl) el.setAttribute(attr, dataUrl);
			} else {
				this.#registerPending(this.#pendingImgBindings, srcUrl, el);
			}
		}

		const rawSrcset = el.getAttribute('data-mb-imgset');
		if (rawSrcset) {
			try {
				const entries = JSON.parse(rawSrcset) as SrcsetEntry[];
				const resolvedParts: string[] = [];
				for (const entry of entries) {
					if (entry.url.startsWith('data:')) {
						resolvedParts.push(entry.descriptor ? `${entry.url} ${entry.descriptor}` : entry.url);
					} else {
						const dataUrl = this.#assetUrls.get(entry.url);
						if (dataUrl) {
							resolvedParts.push(entry.descriptor ? `${dataUrl} ${entry.descriptor}` : dataUrl);
						} else {
							this.#registerPending(this.#pendingImgBindings, entry.url, el);
						}
					}
				}
				if (resolvedParts.length > 0) {
					el.setAttribute('srcset', resolvedParts.join(', '));
				}
			} catch {
				// Ignore malformed srcset JSON.
			}
		}

		const inlineSvgHref = el.getAttribute('data-mb-inline-svg-url');
		if (inlineSvgHref) {
			el.setAttribute('href', inlineSvgHref);
		}

		const svgHref = el.getAttribute('data-mb-svg-url');
		if (svgHref) {
			const hashIdx = svgHref.indexOf('#');
			const clean = hashIdx === -1 ? svgHref : svgHref.slice(0, hashIdx);
			const frag = hashIdx === -1 ? '' : svgHref.slice(hashIdx);
			const dataUrl = this.#assetUrls.get(clean);
			if (dataUrl) {
				el.setAttribute('href', `${dataUrl}${frag}`);
			} else {
				this.#registerPending(this.#pendingImgBindings, clean, el);
			}
		}
	}

	#scheduleStyleFlush(): void {
		if (this.#styleFlushRaf !== undefined) return;
		this.#styleFlushRaf = requestAnimationFrame(() => {
			this.#styleFlushRaf = undefined;
			if (this.#destroyed) return;
			const batch = [...this.#dirtyStyleElements];
			this.#dirtyStyleElements.clear();
			for (const styleEl of batch) {
				if (styleEl.isConnected) this.#resolveStyleElement(styleEl);
			}
		});
	}

	#resolveAssetCalls(
		css: string,
		isFontFace: boolean,
		onPending: (cleanUrl: string) => void
	): string {
		if (isFontFace) {
			return css.replace(FONT_FACE_ASSET_RE, (_full, _q, rawRef: string, trailing: string) => {
				const hashIdx = rawRef.indexOf('#');
				const clean = hashIdx === -1 ? rawRef : rawRef.slice(0, hashIdx);
				const frag = hashIdx === -1 ? '' : rawRef.slice(hashIdx);
				const dataUrl = this.#assetUrls.get(clean);
				if (dataUrl) return `url("${dataUrl}${frag}")${trailing}`;
				onPending(clean);
				// Omit trailing `format(...)`/`tech(...)` because CSS forbids them after `local(...)`;
				// leaving them would invalidate the entire comma-separated `@font-face` `src` list.
				return 'local("__mb_pending__")';
			});
		}
		return css.replace(ASSET_URL_CALL_RE, (_full, _q, rawRef: string) => {
			const hashIdx = rawRef.indexOf('#');
			const clean = hashIdx === -1 ? rawRef : rawRef.slice(0, hashIdx);
			const frag = hashIdx === -1 ? '' : rawRef.slice(hashIdx);
			const dataUrl = this.#assetUrls.get(clean);
			if (dataUrl) return `url("${dataUrl}${frag}")`;
			onPending(clean);
			return `url("${TRANSPARENT_GIF_DATA_URL}")`;
		});
	}

	#resolveStyleElement(styleEl: HTMLStyleElement): void {
		const template = this.#styleTemplates.get(styleEl);
		if (template === undefined) return;
		const register = (clean: string) =>
			this.#registerPending(this.#pendingCssBindings, clean, styleEl);
		let resolved = '';
		let lastIndex = 0;
		FONT_FACE_BLOCK_RE.lastIndex = 0;
		for (const match of template.matchAll(FONT_FACE_BLOCK_RE)) {
			const start = match.index ?? 0;
			if (start > lastIndex) {
				resolved += this.#resolveAssetCalls(template.slice(lastIndex, start), false, register);
			}
			resolved += this.#resolveAssetCalls(match[0], true, register);
			lastIndex = start + match[0].length;
		}
		if (lastIndex < template.length) {
			resolved += this.#resolveAssetCalls(template.slice(lastIndex), false, register);
		}
		if (styleEl.textContent !== resolved) {
			styleEl.textContent = resolved;
		}
	}

	#resolveInlineStyle(el: HTMLElement): void {
		const template = this.#inlineStyleTemplates.get(el);
		if (template === undefined) return;
		const resolved = this.#resolveAssetCalls(template, false, (clean) =>
			this.#registerPending(this.#pendingStyleAttrBindings, clean, el)
		);
		if (el.getAttribute('style') !== resolved) {
			el.setAttribute('style', resolved);
		}
	}

	#applyCanvasToElement(el: Element, dataUrl: string): void {
		if (tagOf(el) === 'img') {
			el.setAttribute('src', dataUrl);
			return;
		}
		const canvas = el as HTMLCanvasElement;
		const img = new Image();
		img.onload = () => {
			if (this.#destroyed || !canvas.isConnected) return;
			const ctx = canvas.getContext('2d');
			if (!ctx) return;
			if (canvas.width === 0 || canvas.height === 0) {
				canvas.width = img.naturalWidth;
				canvas.height = img.naturalHeight;
			}
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
		};
		img.src = dataUrl;
	}

	#registerPending<T>(map: Map<string, Set<T>>, url: string, item: T): void {
		let set = map.get(url);
		if (!set) {
			set = new Set();
			map.set(url, set);
		}
		set.add(item);
	}

	#getNodeId(node: Node | null): string | null {
		let cur: Node | null = node;
		while (cur) {
			if (isElementNode(cur)) {
				const nid = this.#nodeToNid.get(cur);
				if (nid) return nid;
			}
			cur = cur.parentNode;
		}
		return null;
	}

	#flushPendingInput(): void {
		if (!this.#pendingInput) return;
		const item = this.#pendingInput;
		clearTimeout(item.timer);
		this.#pendingInput = null;
		this.#onCommand({
			type: 'dom_input',
			docSeq: item.docSeq,
			nodeId: item.nodeId,
			value: item.value
		});
	}

	#clearPendingInput(flush: boolean): void {
		if (flush) {
			this.#flushPendingInput();
			return;
		}
		if (this.#pendingInput) {
			clearTimeout(this.#pendingInput.timer);
			this.#pendingInput = null;
		}
	}

	#attachDocumentListeners(doc: Document): void {
		this.#detachDocListeners?.();
		this.#detachDocListeners = this.#bindListenersOnDocument(doc);
	}

	#bindListenersOnDocument(doc: Document): () => void {
		const onClick = (e: MouseEvent) => {
			const rawTarget = elementOfTarget(e.target);
			if (!rawTarget) return;

			// Request truncated subtree expansion if user clicks a PhantomStream truncation marker.
			const truncMarker = rawTarget.closest('[data-phantomstream-truncated="true"]');
			if (truncMarker) {
				const truncNid = this.#getNodeId(truncMarker);
				if (truncNid) this.#viewer.requestSubtree(truncNid, { reason: 'user-click' });
				return;
			}

			// Always prevent default navigation on links and form submit controls so navigation is
			// delegated strictly to the remote Chromium browser.
			const anchor = rawTarget.closest('a, area');
			if (anchor) e.preventDefault();

			const submitControl = rawTarget.closest(
				'button[type="submit"], input[type="submit"], input[type="image"], button:not([type])'
			);
			if (submitControl && submitControl.closest('form')) {
				e.preventDefault();
			}

			// Avoid double-toggling checkboxes/radios (label click synthesizes a second click on input):
			// let local browser toggle checked state and relay once via `change` -> `dom_check`.
			if (tagOf(rawTarget) === 'input') {
				const inputType = ((rawTarget as HTMLInputElement).type || '').toLowerCase();
				if (inputType === 'checkbox' || inputType === 'radio') return;
			}
			const label = rawTarget.closest('label') as HTMLLabelElement | null;
			const labelCtrl = label?.control ?? null;
			if (tagOf(labelCtrl) === 'input') {
				const ctrlType = ((labelCtrl as HTMLInputElement).type || '').toLowerCase();
				if (ctrlType === 'checkbox' || ctrlType === 'radio') return;
			}

			// Clicking a `<select>` opens the native OS picker locally; sync on `change` -> `dom_select`.
			if (rawTarget.closest('select')) return;

			this.#flushPendingInput();

			const clickEl = anchor ?? submitControl ?? rawTarget;
			const nodeId = this.#getNodeId(clickEl);
			if (!nodeId) return;

			const rect = clickEl.getBoundingClientRect();
			const hasPointerCoords = e.detail > 0 && (e.clientX !== 0 || e.clientY !== 0);
			const rx =
				hasPointerCoords && rect.width > 0
					? Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width))
					: 0.5;
			const ry =
				hasPointerCoords && rect.height > 0
					? Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height))
					: 0.5;
			const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left';

			this.#onCommand({
				type: 'dom_click',
				docSeq: this.#currentDocSeq,
				nodeId,
				rx,
				ry,
				button,
				clickCount: Math.max(1, Math.min(3, e.detail || 1))
			});
		};

		const onAuxClick = (e: MouseEvent) => {
			const rawTarget = elementOfTarget(e.target);
			if (rawTarget?.closest('a, area')) e.preventDefault();
		};

		const onSubmit = (e: SubmitEvent) => {
			e.preventDefault();
			this.#flushPendingInput();
			const form = tagOf(e.target) === 'form' ? (e.target as HTMLFormElement) : null;
			if (!form) return;
			const nodeId = this.#getNodeId(form);
			if (!nodeId) return;
			const submitterId = e.submitter ? this.#getNodeId(e.submitter) : null;
			this.#onCommand({
				type: 'dom_submit',
				docSeq: this.#currentDocSeq,
				nodeId,
				...(submitterId ? { submitterId } : {})
			});
		};

		const onInput = (e: Event) => {
			if (!isElementNode(e.target) || !isEditableTarget(e.target)) return;
			const target = e.target;
			const nodeId = this.#getNodeId(target);
			if (!nodeId) return;

			const value = (target as HTMLElement).isContentEditable
				? (target.textContent ?? '')
				: ((target as HTMLInputElement | HTMLTextAreaElement).value ?? '');
			const clamped = value.slice(0, 512);

			// If switching to a different input while a previous debounce is pending, flush the old one first.
			if (this.#pendingInput && this.#pendingInput.nodeId !== nodeId) {
				this.#flushPendingInput();
			} else if (this.#pendingInput) {
				clearTimeout(this.#pendingInput.timer);
			}

			const docSeq = this.#currentDocSeq;
			const timer = setTimeout(() => {
				if (this.#pendingInput?.nodeId === nodeId && this.#pendingInput.docSeq === docSeq) {
					this.#pendingInput = null;
					this.#onCommand({ type: 'dom_input', docSeq, nodeId, value: clamped });
				}
			}, 35);
			this.#pendingInput = { docSeq, nodeId, value: clamped, timer };
		};

		const onChange = (e: Event) => {
			if (!isElementNode(e.target)) return;
			const target = e.target;
			const tag = tagOf(target);
			if (tag === 'input') {
				const inputEl = target as HTMLInputElement;
				const inputType = (inputEl.type || '').toLowerCase();
				if (inputType === 'checkbox' || inputType === 'radio') {
					this.#flushPendingInput();
					const nodeId = this.#getNodeId(inputEl);
					if (nodeId) {
						this.#onCommand({
							type: 'dom_check',
							docSeq: this.#currentDocSeq,
							nodeId,
							checked: Boolean(inputEl.checked)
						});
					}
				}
				return;
			}

			if (tag === 'select') {
				this.#flushPendingInput();
				const selectEl = target as HTMLSelectElement;
				const nodeId = this.#getNodeId(selectEl);
				if (nodeId) {
					const indices: number[] = [];
					for (let i = 0; i < selectEl.options.length; i++) {
						if (selectEl.options[i].selected) indices.push(i);
					}
					this.#onCommand({
						type: 'dom_select',
						docSeq: this.#currentDocSeq,
						nodeId,
						indices
					});
				}
			}
		};

		const onKeyDown = (e: KeyboardEvent) => {
			const target = elementOfTarget(e.target);
			const tag = tagOf(target);

			// Pressing Enter inside a text/password input submits the surrounding form remotely
			// (since `sandbox="allow-same-origin"` intentionally omits `allow-forms` for safety).
			if (e.key === 'Enter' && tag === 'input' && target) {
				const inputEl = target as HTMLInputElement;
				const inputType = (inputEl.type || 'text').toLowerCase();
				if (inputType !== 'button' && inputType !== 'submit' && inputType !== 'reset') {
					e.preventDefault();
					this.#flushPendingInput();
					const form = inputEl.form ?? inputEl.closest('form');
					const formId = form ? this.#getNodeId(form) : null;
					const inputId = this.#getNodeId(inputEl);
					if (formId) {
						this.#onCommand({ type: 'dom_submit', docSeq: this.#currentDocSeq, nodeId: formId });
					} else if (inputId) {
						this.#onCommand({
							type: 'dom_key',
							docSeq: this.#currentDocSeq,
							nodeId: inputId,
							key: 'Enter',
							code: 'Enter',
							keyCode: 13
						});
					}
					return;
				}
			}

			const isTextField = target ? isEditableTarget(target) : false;
			if (e.key === 'Escape' || (!isTextField && ALLOWED_CONTROL_KEYS.has(e.key))) {
				if (e.key === 'Tab') return;
				const nodeId = target ? this.#getNodeId(target) : null;
				this.#flushPendingInput();
				this.#onCommand({
					type: 'dom_key',
					docSeq: this.#currentDocSeq,
					...(nodeId ? { nodeId } : {}),
					key: e.key,
					code: e.code,
					keyCode: e.keyCode
				});
			}
		};

		const onFocusIn = (e: FocusEvent) => {
			const target = elementOfTarget(e.target);
			if (!target) return;
			const nodeId = this.#getNodeId(target);
			if (!nodeId) return;
			if (isEditableTarget(target)) {
				this.#focusedInputNid = nodeId;
			}
			this.#onCommand({ type: 'dom_focus', docSeq: this.#currentDocSeq, nodeId });
		};

		const onFocusOut = (e: FocusEvent) => {
			const target = elementOfTarget(e.target);
			if (!target) return;
			const nodeId = this.#getNodeId(target);
			if (nodeId && nodeId === this.#focusedInputNid) {
				this.#flushPendingInput();
				this.#focusedInputNid = null;
			}
			if (nodeId) {
				this.#onCommand({ type: 'dom_blur', docSeq: this.#currentDocSeq, nodeId });
			}
		};

		const onMouseOver = (e: MouseEvent) => {
			const target = elementOfTarget(e.target);
			const interactive = target?.closest(INTERACTIVE_HOVER_SELECTOR) ?? null;
			if (!interactive) return;
			const nodeId = this.#getNodeId(interactive);
			if (!nodeId || nodeId === this.#lastHoverNid) return;
			this.#lastHoverNid = nodeId;
			clearTimeout(this.#hoverTimer);
			this.#hoverTimer = setTimeout(() => {
				this.#onCommand({ type: 'dom_hover', docSeq: this.#currentDocSeq, nodeId });
			}, 80);
		};

		const onScroll = (e: Event) => {
			const target = e.target;
			const isDoc = target === doc || target === doc.documentElement || target === doc.body;
			const nodeId = isDoc ? '0' : isElementNode(target) ? this.#getNodeId(target) : null;
			if (!nodeId) return;
			const top = isDoc
				? (doc.defaultView?.scrollY ?? doc.documentElement.scrollTop)
				: (target as Element).scrollTop;
			const left = isDoc
				? (doc.defaultView?.scrollX ?? doc.documentElement.scrollLeft)
				: (target as Element).scrollLeft;
			if (isDoc) {
				this.#lastLocalScrollAt = Date.now();
				this.#lastLocalScroll = { x: left, y: top };
			}
			clearTimeout(this.#scrollTimer);
			this.#scrollTimer = setTimeout(() => {
				this.#onCommand({
					type: 'dom_scroll',
					docSeq: this.#currentDocSeq,
					nodeId,
					top: Math.round(top),
					left: Math.round(left)
				});
			}, 120);
		};

		doc.addEventListener('click', onClick, true);
		doc.addEventListener('auxclick', onAuxClick, true);
		doc.addEventListener('submit', onSubmit, true);
		doc.addEventListener('input', onInput, true);
		doc.addEventListener('change', onChange, true);
		doc.addEventListener('keydown', onKeyDown, true);
		doc.addEventListener('focusin', onFocusIn, true);
		doc.addEventListener('focusout', onFocusOut, true);
		doc.addEventListener('mouseover', onMouseOver, true);
		doc.addEventListener('scroll', onScroll, true);

		return () => {
			doc.removeEventListener('click', onClick, true);
			doc.removeEventListener('auxclick', onAuxClick, true);
			doc.removeEventListener('submit', onSubmit, true);
			doc.removeEventListener('input', onInput, true);
			doc.removeEventListener('change', onChange, true);
			doc.removeEventListener('keydown', onKeyDown, true);
			doc.removeEventListener('focusin', onFocusIn, true);
			doc.removeEventListener('focusout', onFocusOut, true);
			doc.removeEventListener('mouseover', onMouseOver, true);
			doc.removeEventListener('scroll', onScroll, true);
		};
	}
}
