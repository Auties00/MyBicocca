import { Replayer } from '@rrweb/replay';
import { EventType, IncrementalSource, ReplayerEvents, type eventWithTime } from '@rrweb/types';
import {
	ALLOWED_CONTROL_KEYS,
	MIRROR_ASSET_PREFIX,
	unpackAssetFrame,
	type ClientBrowserMessage,
	type ServerBrowserMessage
} from '@mybicocca/relay/browser-protocol';

const SANDBOX_CSP =
	"default-src 'none'; style-src 'unsafe-inline' blob: data:; img-src blob: data:; font-src blob: data:; connect-src 'none'; form-action 'none'; object-src 'none'; frame-src 'none'; base-uri 'none';";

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

type StylesheetMsg = Extract<ServerBrowserMessage, { type: 'dom_stylesheet' }>;

export interface DomMirrorControllerOptions {
	container: HTMLElement;
	onCommand: (cmd: ClientBrowserMessage) => void;
	onFirstPaint?: () => void;
}

function isElementNode(node: unknown): node is Element {
	return typeof node === 'object' && node !== null && (node as Node).nodeType === 1;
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
 * Pure Option 2 client renderer powered by `@rrweb/replay` (`Replayer` in `liveMode` with
 * `sandbox="allow-same-origin"` — ZERO `allow-scripts`).
 *
 * Hydrates binary image/font blobs streamed from Cloudflare Browser Run, injects strict CSP inside
 * the mirrored document, renders live `<canvas>` QR snapshots directly from the parent context,
 * delegates all link/form navigations remotely, and relays whitelisted DOM actions back over WS.
 */
export class DomMirrorController {
	readonly #container: HTMLElement;
	readonly #onCommand: (cmd: ClientBrowserMessage) => void;
	readonly #onFirstPaint: (() => void) | undefined;
	readonly #replayer: Replayer;

	readonly #assetUrls = new Map<string, string>();
	readonly #createdBlobUrls: string[] = [];
	readonly #pendingImgBindings = new Map<string, Set<Element>>();
	readonly #pendingCssBindings = new Map<string, Set<HTMLStyleElement>>();
	readonly #pendingStyleAttrBindings = new Map<string, Set<HTMLElement>>();
	readonly #dirtyStyleElements = new Set<HTMLStyleElement>();
	readonly #styleTemplates = new WeakMap<HTMLStyleElement, string>();
	readonly #inlineStyleTemplates = new WeakMap<HTMLElement, string>();
	#styleFlushRaf: number | undefined;

	readonly #docStylesheets = new Map<string, StylesheetMsg>();
	readonly #queuedCanvases: Array<{ docSeq: number; nodeId: number; dataUrl: string }> = [];

	#currentDocSeq = 0;
	#rebuiltDocSeq = 0;
	#lastEventTs = 0;
	#hasPainted = false;
	#destroyed = false;
	#detachDocListeners: (() => void) | null = null;

	// Local focused-input reconciliation so remote echoes never fight user typing.
	#focusedInputId: number | null = null;
	#pendingInput: {
		docSeq: number;
		nodeId: number;
		value: string;
		timer: ReturnType<typeof setTimeout>;
	} | null = null;
	#lastHoverId = -1;
	#hoverTimer: ReturnType<typeof setTimeout> | undefined;
	#scrollTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(options: DomMirrorControllerOptions) {
		this.#container = options.container;
		this.#onCommand = options.onCommand;
		this.#onFirstPaint = options.onFirstPaint;

		this.#replayer = new Replayer([], {
			root: options.container,
			liveMode: true,
			useVirtualDom: false,
			mouseTail: false,
			showWarning: false,
			showDebug: false,
			triggerFocus: false,
			UNSAFE_replayCanvas: false,
			pauseAnimation: false,
			loadTimeout: 0,
			plugins: [
				{
					onBuild: (node) => {
						if (!this.#destroyed) this.#hydrateBuiltNode(node);
					}
				}
			]
		});

		this.#replayer.enableInteract();
		this.#replayer.iframe.setAttribute('title', 'UniMiB sign-in');
		this.#replayer.on(ReplayerEvents.FullsnapshotRebuilded, () => {
			if (!this.#destroyed) this.#onFullSnapshotRebuilt();
		});

		const now = Date.now();
		this.#lastEventTs = now - 50;
		this.#replayer.startLive(now);
	}

	/** Feeds a sanitized `rrweb` event from the remote browser into `Replayer` for immediate rendering. */
	applyRrwebEvent(docSeq: number, rawEvent: Record<string, unknown>): void {
		if (this.#destroyed) return;
		if (docSeq < this.#currentDocSeq) return;

		if (docSeq > this.#currentDocSeq) {
			this.#currentDocSeq = docSeq;
			this.#clearPerDocState();
		}

		const ev = rawEvent as unknown as eventWithTime;

		// Suppress echoed remote input mutations for the input currently being typed into locally.
		if (
			ev.type === EventType.IncrementalSnapshot &&
			ev.data.source === IncrementalSource.Input &&
			typeof ev.data.id === 'number' &&
			ev.data.id === this.#focusedInputId
		) {
			return;
		}

		// Normalize timestamp strictly monotonic & slightly behind `playheadTimestamp` so Replayer
		// applies every live snapshot/mutation synchronously with zero clock-skew delay.
		const targetTs = Date.now() - 10;
		const nextTs = targetTs > this.#lastEventTs ? targetTs : this.#lastEventTs;
		this.#lastEventTs = nextTs;
		ev.timestamp = nextTs;

		try {
			this.#replayer.addEvent(ev);
		} catch {
			// Ignore malformed partial mutation during rapid navigation.
		}

		// Re-hydrate style mutations that may have inserted new `__mb_asset__:` tokens.
		if (
			ev.type === EventType.IncrementalSnapshot &&
			ev.data.source === IncrementalSource.Mutation
		) {
			this.#refreshMutatedAttributes(ev.data);
		}

		if (ev.type === EventType.FullSnapshot && !this.#hasPainted) {
			this.#hasPainted = true;
			this.#onFirstPaint?.();
		}
	}

	/** Applies a CDP-extracted external/mutated CSS stylesheet to the mirrored document. */
	applyStylesheet(msg: StylesheetMsg): void {
		if (this.#destroyed || msg.docSeq < this.#currentDocSeq) return;
		if (msg.docSeq > this.#currentDocSeq) {
			this.#currentDocSeq = msg.docSeq;
			this.#clearPerDocState();
		}
		this.#docStylesheets.set(msg.sheetId, msg);
		const doc = this.#replayer.iframe.contentDocument;
		if (!doc?.head || this.#rebuiltDocSeq !== msg.docSeq) {
			return;
		}
		this.#mountStylesheet(doc, msg);
	}

	/** Draws a remote `<canvas>` PNG snapshot (e.g. SPID/CIE QR code) onto the mirrored `<canvas>`. */
	applyCanvasSnapshot(docSeq: number, nodeId: number, dataUrl: string): void {
		if (this.#destroyed || docSeq < this.#currentDocSeq) return;
		const mirror = this.#replayer.getMirror();
		const node = mirror.getNode(nodeId);
		if (!node || tagOf(node) !== 'canvas') {
			if (this.#queuedCanvases.length < 32) {
				this.#queuedCanvases.push({ docSeq, nodeId, dataUrl });
			}
			return;
		}
		this.#drawCanvasDataUrl(node as HTMLCanvasElement, dataUrl);
	}

	/** Registers a streamed binary image/font asset as a local `blob:` URL and hydrates pending nodes. */
	applyAssetFrame(buffer: ArrayBuffer): void {
		if (this.#destroyed) return;
		const unpacked = unpackAssetFrame(buffer);
		if (!unpacked) return;
		const { header, bytes } = unpacked;

		const freshUrls = header.urls.filter((u) => !this.#assetUrls.has(u));
		if (freshUrls.length === 0) return;

		const copy = new Uint8Array(bytes.byteLength);
		copy.set(bytes);
		const blobUrl = URL.createObjectURL(new Blob([copy], { type: header.mime }));
		this.#createdBlobUrls.push(blobUrl);

		for (const url of header.urls) {
			this.#assetUrls.set(url, blobUrl);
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

	/** Cleans up Replayer, iframe listeners, timers, and all allocated `blob:` URLs. */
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
		try {
			this.#replayer.destroy();
		} catch {
			// Ignore teardown errors.
		}
		this.#container.replaceChildren();
		for (const url of this.#createdBlobUrls) {
			URL.revokeObjectURL(url);
		}
		this.#createdBlobUrls.length = 0;
		this.#assetUrls.clear();
		this.#pendingImgBindings.clear();
		this.#pendingCssBindings.clear();
		this.#pendingStyleAttrBindings.clear();
	}

	#clearPerDocState(): void {
		this.#clearPendingInput(false);
		this.#focusedInputId = null;
		this.#lastHoverId = -1;
		this.#pendingImgBindings.clear();
		this.#pendingCssBindings.clear();
		this.#pendingStyleAttrBindings.clear();
		this.#dirtyStyleElements.clear();
		this.#docStylesheets.clear();
		this.#queuedCanvases.length = 0;
	}

	#onFullSnapshotRebuilt(): void {
		const doc = this.#replayer.iframe.contentDocument;
		if (!doc) return;
		this.#rebuiltDocSeq = this.#currentDocSeq;

		// 1. Enforce strict CSP inside the mirrored document (zero scripts, zero network exfiltration).
		const head = doc.head ?? doc.documentElement;
		if (head && !doc.querySelector('meta[data-mb-csp]')) {
			const meta = doc.createElement('meta');
			meta.setAttribute('http-equiv', 'Content-Security-Policy');
			meta.setAttribute('content', SANDBOX_CSP);
			meta.setAttribute('data-mb-csp', '1');
			head.insertBefore(meta, head.firstChild);
		}

		// 2. Keep CSS animations running (Replayer adds `.rrweb-paused` outside "playing" state).
		doc.documentElement?.classList.remove('rrweb-paused');

		// 3. Re-attach capturing interaction listeners on the rebuilt document.
		this.#attachDocumentListeners(doc);

		// 4. Mount all CDP stylesheets recorded for this document (survives both pre-snapshot arrival and checkouts).
		for (const sheet of this.#docStylesheets.values()) {
			if (sheet.docSeq === this.#currentDocSeq) this.#mountStylesheet(doc, sheet);
		}

		const canvases = this.#queuedCanvases.splice(0);
		const mirror = this.#replayer.getMirror();
		for (const c of canvases) {
			if (c.docSeq !== this.#currentDocSeq) continue;
			const node = mirror.getNode(c.nodeId);
			if (tagOf(node) === 'canvas') {
				this.#drawCanvasDataUrl(node as HTMLCanvasElement, c.dataUrl);
			}
		}

		if (!this.#hasPainted) {
			this.#hasPainted = true;
			this.#onFirstPaint?.();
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
			let existingLink: HTMLElement | null = null;
			for (const candidate of candidateHrefs) {
				existingLink = doc.querySelector<HTMLElement>(
					`link[data-mb-sheet-href="${CSS.escape(candidate)}"]`
				);
				if (existingLink) break;
			}
			if (existingLink) {
				styleEl = doc.createElement('style');
				styleEl.setAttribute('data-mb-cdp-sheet', msg.sheetId);
				styleEl.setAttribute(
					'data-mb-sheet-href',
					msg.href || existingLink.getAttribute('data-mb-sheet-href') || ''
				);
				const media = existingLink.getAttribute('media') || msg.media;
				if (media) styleEl.setAttribute('media', media);
				existingLink.replaceWith(styleEl);
			} else {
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

	#hydrateBuiltNode(node: unknown): void {
		if (!isElementNode(node)) return;
		const tag = node.tagName.toLowerCase();

		if (tag === 'style') {
			const styleEl = node as HTMLStyleElement;
			const raw = styleEl.textContent ?? '';
			if (raw.includes(MIRROR_ASSET_PREFIX)) {
				this.#styleTemplates.set(styleEl, raw);
				this.#resolveStyleElement(styleEl);
			}
			return;
		}

		if (
			node.hasAttribute('data-mb-src') ||
			node.hasAttribute('data-mb-srcset') ||
			node.hasAttribute('data-mb-svg-href')
		) {
			this.#bindElementMedia(node);
		}

		const inlineStyle = node.getAttribute('style');
		if (inlineStyle && inlineStyle.includes(MIRROR_ASSET_PREFIX)) {
			const htmlEl = node as HTMLElement;
			this.#inlineStyleTemplates.set(htmlEl, inlineStyle);
			this.#resolveInlineStyle(htmlEl);
		}
	}

	#refreshMutatedAttributes(mutationData: {
		attributes?: Array<{ id: number; attributes: Record<string, unknown> }>;
		texts?: Array<{ id: number; value: string | null }>;
	}): void {
		const mirror = this.#replayer.getMirror();
		if (Array.isArray(mutationData.attributes)) {
			for (const mut of mutationData.attributes) {
				const node = mirror.getNode(mut.id);
				if (isElementNode(node)) this.#hydrateBuiltNode(node);
			}
		}
		if (Array.isArray(mutationData.texts)) {
			for (const t of mutationData.texts) {
				const node = mirror.getNode(t.id);
				const parent = node?.parentElement;
				if (parent && parent.tagName.toLowerCase() === 'style') {
					this.#hydrateBuiltNode(parent);
				}
			}
		}
	}

	#bindElementMedia(el: Element): void {
		const srcUrl = el.getAttribute('data-mb-src');
		if (srcUrl) {
			const blob = this.#assetUrls.get(srcUrl);
			if (blob) {
				const attr = el.tagName.toLowerCase() === 'video' ? 'poster' : 'src';
				if (el.getAttribute(attr) !== blob) el.setAttribute(attr, blob);
			} else {
				this.#registerPending(this.#pendingImgBindings, srcUrl, el);
			}
		}

		const rawSrcset = el.getAttribute('data-mb-srcset');
		if (rawSrcset) {
			try {
				const entries = JSON.parse(rawSrcset) as SrcsetEntry[];
				const resolvedParts: string[] = [];
				for (const entry of entries) {
					if (entry.url.startsWith('data:')) {
						resolvedParts.push(entry.descriptor ? `${entry.url} ${entry.descriptor}` : entry.url);
					} else {
						const blob = this.#assetUrls.get(entry.url);
						if (blob) {
							resolvedParts.push(entry.descriptor ? `${blob} ${entry.descriptor}` : blob);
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

		const svgHref = el.getAttribute('data-mb-svg-href');
		if (svgHref) {
			const hashIdx = svgHref.indexOf('#');
			const clean = hashIdx === -1 ? svgHref : svgHref.slice(0, hashIdx);
			const frag = hashIdx === -1 ? '' : svgHref.slice(hashIdx);
			const blob = this.#assetUrls.get(clean);
			if (blob) {
				el.setAttribute('href', `${blob}${frag}`);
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
				const blob = this.#assetUrls.get(clean);
				if (blob) return `url("${blob}${frag}")${trailing}`;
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
			const blob = this.#assetUrls.get(clean);
			if (blob) return `url("${blob}${frag}")`;
			onPending(clean);
			return `url("${TRANSPARENT_GIF_DATA_URL}")`;
		});
	}

	#resolveStyleElement(styleEl: HTMLStyleElement): void {
		const template = this.#styleTemplates.get(styleEl);
		if (template === undefined) return;
		const register = (clean: string) =>
			this.#registerPending(this.#pendingCssBindings, clean, styleEl);
		// Resolve `@font-face` blocks with `local(...)` fallbacks so unresolved fonts never trigger CSP/decode warnings.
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

	#drawCanvasDataUrl(canvas: HTMLCanvasElement, dataUrl: string): void {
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

	#getNodeId(node: Node | null): number {
		const mirror = this.#replayer.getMirror();
		let cur: Node | null = node;
		while (cur) {
			const id = mirror.getId(cur);
			if (typeof id === 'number' && id > 0) return id;
			cur = cur.parentNode;
		}
		return -1;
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

		const onClick = (e: MouseEvent) => {
			const rawTarget = isElementNode(e.target) ? e.target : null;
			if (!rawTarget) return;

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
			if (nodeId <= 0) return;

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

		const onSubmit = (e: SubmitEvent) => {
			e.preventDefault();
			this.#flushPendingInput();
			const form = tagOf(e.target) === 'form' ? (e.target as HTMLFormElement) : null;
			if (!form) return;
			const nodeId = this.#getNodeId(form);
			if (nodeId <= 0) return;
			const submitterId = e.submitter ? this.#getNodeId(e.submitter) : -1;
			this.#onCommand({
				type: 'dom_submit',
				docSeq: this.#currentDocSeq,
				nodeId,
				...(submitterId > 0 ? { submitterId } : {})
			});
		};

		const onInput = (e: Event) => {
			if (!isElementNode(e.target) || !isEditableTarget(e.target)) return;
			const target = e.target;
			const nodeId = this.#getNodeId(target);
			if (nodeId <= 0) return;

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
					if (nodeId > 0) {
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
				if (nodeId > 0) {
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
			const target = isElementNode(e.target) ? e.target : null;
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
					const formId = form ? this.#getNodeId(form) : -1;
					const inputId = this.#getNodeId(inputEl);
					if (formId > 0) {
						this.#onCommand({ type: 'dom_submit', docSeq: this.#currentDocSeq, nodeId: formId });
					} else if (inputId > 0) {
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

			// Forward Escape / dropdown navigation keys when relevant.
			const isTextField = target ? isEditableTarget(target) : false;

			if (e.key === 'Escape' || (!isTextField && ALLOWED_CONTROL_KEYS.has(e.key))) {
				if (e.key === 'Tab') return; // Keep native local Tab focus navigation smooth!
				const nodeId = target ? this.#getNodeId(target) : -1;
				this.#flushPendingInput();
				this.#onCommand({
					type: 'dom_key',
					docSeq: this.#currentDocSeq,
					...(nodeId > 0 ? { nodeId } : {}),
					key: e.key,
					code: e.code,
					keyCode: e.keyCode
				});
			}
		};

		const onFocusIn = (e: FocusEvent) => {
			const target = isElementNode(e.target) ? e.target : null;
			if (!target) return;
			const nodeId = this.#getNodeId(target);
			if (nodeId <= 0) return;
			if (isEditableTarget(target)) {
				this.#focusedInputId = nodeId;
			}
			this.#onCommand({ type: 'dom_focus', docSeq: this.#currentDocSeq, nodeId });
		};

		const onFocusOut = (e: FocusEvent) => {
			const target = isElementNode(e.target) ? e.target : null;
			if (!target) return;
			const nodeId = this.#getNodeId(target);
			if (nodeId === this.#focusedInputId) {
				this.#flushPendingInput();
				this.#focusedInputId = null;
			}
			if (nodeId > 0) {
				this.#onCommand({ type: 'dom_blur', docSeq: this.#currentDocSeq, nodeId });
			}
		};

		const onMouseOver = (e: MouseEvent) => {
			const target = isElementNode(e.target) ? e.target : null;
			const interactive = target?.closest(INTERACTIVE_HOVER_SELECTOR) ?? null;
			if (!interactive) return;
			const nodeId = this.#getNodeId(interactive);
			if (nodeId <= 0 || nodeId === this.#lastHoverId) return;
			this.#lastHoverId = nodeId;
			clearTimeout(this.#hoverTimer);
			this.#hoverTimer = setTimeout(() => {
				this.#onCommand({ type: 'dom_hover', docSeq: this.#currentDocSeq, nodeId });
			}, 80);
		};

		const onScroll = (e: Event) => {
			const target = e.target;
			const isDoc = target === doc || target === doc.documentElement || target === doc.body;
			const nodeId = isDoc ? 0 : isElementNode(target) ? this.#getNodeId(target) : -1;
			if (nodeId < 0) return;
			const top = isDoc
				? (doc.defaultView?.scrollY ?? doc.documentElement.scrollTop)
				: (target as Element).scrollTop;
			const left = isDoc
				? (doc.defaultView?.scrollX ?? doc.documentElement.scrollLeft)
				: (target as Element).scrollLeft;
			clearTimeout(this.#scrollTimer);
			this.#scrollTimer = setTimeout(() => {
				this.#onCommand({
					type: 'dom_scroll',
					docSeq: this.#currentDocSeq,
					nodeId,
					top: Math.round(top),
					left: Math.round(left)
				});
			}, 150);
		};

		doc.addEventListener('click', onClick, true);
		doc.addEventListener('submit', onSubmit, true);
		doc.addEventListener('input', onInput, true);
		doc.addEventListener('change', onChange, true);
		doc.addEventListener('keydown', onKeyDown, true);
		doc.addEventListener('focusin', onFocusIn, true);
		doc.addEventListener('focusout', onFocusOut, true);
		doc.addEventListener('mouseover', onMouseOver, true);
		doc.addEventListener('scroll', onScroll, true);

		this.#detachDocListeners = () => {
			doc.removeEventListener('click', onClick, true);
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
