import { MIRROR_ASSET_PREFIX } from './protocol.ts';

/** rrweb NodeType constants (matches `rrweb-snapshot`). */
const RR_NODE_DOCUMENT = 0;
const RR_NODE_ELEMENT = 2;
const RR_NODE_TEXT = 3;

/** rrweb EventType & IncrementalSource constants (matches `@rrweb/types`). */
export const RR_EVENT_FULL_SNAPSHOT = 2;
export const RR_EVENT_INCREMENTAL_SNAPSHOT = 3;
export const RR_INC_MUTATION = 0;
export const RR_INC_MOUSE_MOVE = 1;
export const RR_INC_MOUSE_INTERACTION = 2;
export const RR_INC_INPUT = 5;
export const RR_INC_TOUCH_MOVE = 6;
export const RR_INC_STYLE_SHEET_RULE = 8;
export const RR_INC_STYLE_DECLARATION = 13;
export const RR_INC_ADOPTED_STYLE_SHEET = 14;

const STRIPPED_TAGS: ReadonlySet<string> = new Set([
	'script',
	'noscript',
	'object',
	'embed',
	'applet',
	'base'
]);

const SKIPPED_LINK_RELS: ReadonlySet<string> = new Set([
	'preload',
	'prefetch',
	'modulepreload',
	'dns-prefetch',
	'preconnect',
	'icon',
	'shortcut icon',
	'apple-touch-icon',
	'manifest',
	'canonical',
	'alternate',
	'pingback',
	'search'
]);

/** Resolves `rawUrl` against `baseUrl`, returning an `http:`/`https:` URL or `null`. */
export function resolveHttpUrl(rawUrl: string, baseUrl: string): string | null {
	const trimmed = rawUrl.trim();
	if (!trimmed || trimmed.startsWith('#')) return null;
	const lower = trimmed.toLowerCase();
	if (
		lower.startsWith('data:') ||
		lower.startsWith('blob:') ||
		lower.startsWith('javascript:') ||
		lower.startsWith('vbscript:') ||
		lower.startsWith('about:') ||
		lower.startsWith('mailto:') ||
		lower.startsWith('tel:') ||
		trimmed.startsWith(MIRROR_ASSET_PREFIX)
	) {
		return null;
	}
	try {
		const parsed = new URL(trimmed, baseUrl);
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
		return parsed.href;
	} catch {
		return null;
	}
}

/** Strips fragment `#...` from an HTTP(S) URL so asset deduplication matches the network resource. */
export function stripUrlFragment(url: string): { clean: string; fragment: string } {
	const hash = url.indexOf('#');
	if (hash === -1) return { clean: url, fragment: '' };
	return { clean: url.slice(0, hash), fragment: url.slice(hash) };
}

/**
 * Rewrites CSS `@import` rules (inlining already-captured stylesheets) and `url(...)` references
 * into `__mb_asset__:<canonicalUrl>` placeholders so the sandboxed client iframe never makes
 * external network requests and renders cookie-gated images/fonts from streamed binary blobs.
 */
export function rewriteCssUrls(
	css: string,
	baseUrl: string,
	resolveImport?: (absUrl: string) => string | undefined,
	depth = 0,
	seenImports?: Set<string>
): { css: string; referencedUrls: string[] } {
	const refs = new Set<string>();
	const visited = seenImports ?? new Set<string>();

	// 1. Resolve and inline `@import` rules (or strip unresolvable external imports).
	let out = css.replace(
		/@import\s+(?:url\(\s*(?:(['"])([^'"]*)\1|([^)\s]+))\s*\)|(['"])([^'"]*)\4)([^;]*);/gi,
		(_match, _q1, u1, u2, _q2, u3, media: string) => {
			const raw = (u1 ?? u2 ?? u3 ?? '').trim();
			const abs = resolveHttpUrl(raw, baseUrl);
			if (!abs || depth >= 4 || visited.has(abs)) return '';
			const imported = resolveImport?.(abs);
			if (!imported) return '';
			visited.add(abs);
			const nested = rewriteCssUrls(imported, abs, resolveImport, depth + 1, visited);
			for (const r of nested.referencedUrls) refs.add(r);
			const mediaTrimmed = media.trim();
			return mediaTrimmed ? `@media ${mediaTrimmed} {\n${nested.css}\n}` : nested.css;
		}
	);

	// 2. Rewrite `url(...)` tokens (keeping `data:`, `blob:`, and `#fragment` SVG filters intact).
	out = out.replace(
		/url\(\s*(?:(['"])([^'"]*)\1|([^)'"\s]+))\s*\)/gi,
		(full, _quote, quoted: string | undefined, unquoted: string | undefined) => {
			const raw = (quoted ?? unquoted ?? '').trim();
			if (!raw) return full;
			const lower = raw.toLowerCase();
			if (lower.startsWith('data:text/html') || lower.startsWith('javascript:')) {
				return 'url("")';
			}
			if (
				raw.startsWith('#') ||
				lower.startsWith('data:') ||
				lower.startsWith('blob:') ||
				raw.startsWith(MIRROR_ASSET_PREFIX)
			) {
				return full;
			}
			const abs = resolveHttpUrl(raw, baseUrl);
			if (!abs) return full;
			const { clean, fragment } = stripUrlFragment(abs);
			refs.add(clean);
			const escaped = `${MIRROR_ASSET_PREFIX}${clean}${fragment}`.replace(/"/g, '\\"');
			return `url("${escaped}")`;
		}
	);

	return { css: out, referencedUrls: [...refs] };
}

/** Resolves all candidate URLs in an HTML `srcset` attribute and returns canonical URLs + descriptors. */
export function rewriteSrcset(
	srcset: string,
	baseUrl: string
): { entries: Array<{ url: string; descriptor: string }>; referencedUrls: string[] } {
	const refs = new Set<string>();
	const entries: Array<{ url: string; descriptor: string }> = [];
	for (const part of srcset.split(',')) {
		const trimmed = part.trim();
		if (!trimmed) continue;
		const spaceIdx = trimmed.search(/\s/);
		const rawUrl = spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx);
		const descriptor = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx).trim();
		const abs = resolveHttpUrl(rawUrl, baseUrl);
		if (abs) {
			const { clean } = stripUrlFragment(abs);
			refs.add(clean);
			entries.push({ url: clean, descriptor });
		} else if (rawUrl.toLowerCase().startsWith('data:image/')) {
			entries.push({ url: rawUrl, descriptor });
		}
	}
	return { entries, referencedUrls: [...refs] };
}

export interface TransformRrwebOptions {
	baseUrl: string;
	/** Lookup previously captured CDP stylesheet CSS text by absolute href. */
	lookupStylesheet: (absHref: string) => string | undefined;
	/** Set of rrweb node IDs known to be `<input type="password">` in the current document. */
	passwordNodeIds: Set<number>;
	/** Set of rrweb text node IDs living inside `<style>` elements (for CSS text mutations). */
	styleTextNodeIds: Set<number>;
}

export interface TransformRrwebResult {
	/** Sanitized event ready to send to the client, or `null` if the event should be dropped. */
	event: Record<string, unknown> | null;
	/** Asset URLs (images/fonts) referenced by this event that should be streamed as binary blobs. */
	referencedUrls: string[];
	/** External stylesheet URLs missing from CDP cache (client will attach them once `dom_stylesheet` arrives). */
	missingStylesheetHrefs: string[];
}

interface SerializedNodeLike {
	id?: number;
	type?: number;
	tagName?: string;
	isSVG?: boolean;
	textContent?: string;
	attributes?: Record<string, unknown>;
	childNodes?: SerializedNodeLike[];
	rootId?: number;
	isStyle?: boolean;
}

function isDangerousValue(val: string): boolean {
	const trimmed = val.trim().toLowerCase();
	return (
		trimmed.startsWith('javascript:') ||
		trimmed.startsWith('vbscript:') ||
		trimmed.startsWith('data:text/html')
	);
}

function transformAttributes(
	tag: string,
	attrs: Record<string, unknown>,
	nodeId: number | undefined,
	ctx: {
		baseUrl: string;
		lookupStylesheet: (href: string) => string | undefined;
		passwordNodeIds: Set<number>;
		refs: Set<string>;
		missingSheets: Set<string>;
	}
): boolean {
	// Return false if this element should be completely removed (e.g. meta refresh / skipped link).
	if (tag === 'meta') {
		const httpEquiv = String(attrs['http-equiv'] ?? '').toLowerCase();
		if (httpEquiv === 'refresh' || httpEquiv === 'content-security-policy') {
			return false;
		}
	}

	if (tag === 'link') {
		const rel = String(attrs.rel ?? '')
			.trim()
			.toLowerCase();
		const isStylesheet = rel.split(/\s+/).includes('stylesheet');
		if (!isStylesheet) {
			if (SKIPPED_LINK_RELS.has(rel) || typeof attrs.href === 'string') {
				return false;
			}
		} else {
			const rawHref = typeof attrs.href === 'string' ? attrs.href : '';
			const absHref = rawHref ? resolveHttpUrl(rawHref, ctx.baseUrl) : null;
			if (typeof attrs._cssText === 'string') {
				const rewritten = rewriteCssUrls(
					attrs._cssText,
					absHref ?? ctx.baseUrl,
					ctx.lookupStylesheet
				);
				attrs._cssText = rewritten.css;
			} else if (absHref) {
				// External stylesheets are streamed once via `dom_stylesheet` and matched in-place
				// via `data-mb-sheet-href` (and redirect `aliases`) so `FullSnapshot` stays compact
				// and never duplicates multi-megabyte bundles or triggers unused CSS asset fetches.
				ctx.missingSheets.add(absHref);
			}
			// Always remove external `href` so the sandboxed iframe never issues network requests.
			if (absHref) attrs['data-mb-sheet-href'] = absHref;
			delete attrs.href;
			delete attrs.integrity;
			delete attrs.crossorigin;
		}
	}

	// Track password inputs so neither snapshot nor incremental input mutations ever leak values.
	if (tag === 'input') {
		const inputType = String(attrs.type ?? 'text').toLowerCase();
		if (inputType === 'password') {
			if (typeof nodeId === 'number') ctx.passwordNodeIds.add(nodeId);
			delete attrs.value;
		} else if (typeof nodeId === 'number' && ctx.passwordNodeIds.has(nodeId) && 'type' in attrs) {
			// Still keep tracked in passwordNodeIds if an input ever toggles show/hide password!
			delete attrs.value;
		}
		delete attrs.formaction;
	}

	if (tag === 'form') {
		delete attrs.action;
		delete attrs.target;
	}

	if (tag === 'button') {
		delete attrs.formaction;
		delete attrs.formtarget;
	}

	if (tag === 'iframe') {
		// Prevent sandboxed child iframes from issuing direct network requests.
		if (typeof attrs.src === 'string') {
			const abs = resolveHttpUrl(attrs.src, ctx.baseUrl);
			if (abs) attrs['data-mb-iframe-src'] = abs;
			delete attrs.src;
		}
		delete attrs.srcdoc;
	}

	for (const key of Object.keys(attrs)) {
		const lowerKey = key.toLowerCase();
		const rawVal = attrs[key];

		// Strip inline JS handlers (`onclick`, `onerror`, `onload`, etc.) and `autofocus` (blocked in sandboxed frames).
		if (lowerKey.startsWith('on') || lowerKey === 'autofocus') {
			delete attrs[key];
			continue;
		}

		if (typeof rawVal !== 'string') continue;

		if (isDangerousValue(rawVal)) {
			delete attrs[key];
			continue;
		}

		if (lowerKey === 'style') {
			const rewritten = rewriteCssUrls(rawVal, ctx.baseUrl, ctx.lookupStylesheet);
			attrs[key] = rewritten.css;
			for (const r of rewritten.referencedUrls) ctx.refs.add(r);
			continue;
		}

		if (lowerKey === '_csstext') {
			const rewritten = rewriteCssUrls(rawVal, ctx.baseUrl, ctx.lookupStylesheet);
			attrs[key] = rewritten.css;
			for (const r of rewritten.referencedUrls) ctx.refs.add(r);
			continue;
		}

		// Delegate link navigation to the remote browser.
		if ((tag === 'a' || tag === 'area') && lowerKey === 'href') {
			if (!rawVal.trim().startsWith('#')) {
				const abs = resolveHttpUrl(rawVal, ctx.baseUrl);
				if (abs) attrs['data-mb-href'] = abs;
				attrs[key] = '#';
			}
			delete attrs.target;
			delete attrs.ping;
			continue;
		}

		// Rewrite external media/image sources to `data-mb-src` (hydrated from streamed blobs).
		if (
			(tag === 'img' ||
				tag === 'input' ||
				tag === 'source' ||
				tag === 'video' ||
				tag === 'audio') &&
			(lowerKey === 'src' || lowerKey === 'poster')
		) {
			const abs = resolveHttpUrl(rawVal, ctx.baseUrl);
			if (abs) {
				const { clean } = stripUrlFragment(abs);
				ctx.refs.add(clean);
				attrs['data-mb-src'] = clean;
				delete attrs[key];
			} else if (!rawVal.trim().toLowerCase().startsWith('data:image/')) {
				delete attrs[key];
			}
			continue;
		}

		if ((tag === 'img' || tag === 'source') && lowerKey === 'srcset') {
			const parsed = rewriteSrcset(rawVal, ctx.baseUrl);
			for (const r of parsed.referencedUrls) ctx.refs.add(r);
			if (parsed.entries.length > 0) {
				attrs['data-mb-srcset'] = JSON.stringify(parsed.entries);
			}
			delete attrs[key];
			continue;
		}

		// SVG `<image href=...>` / `<use href=...>` external references.
		if ((tag === 'image' || tag === 'use') && (lowerKey === 'href' || lowerKey === 'xlink:href')) {
			if (!rawVal.trim().startsWith('#')) {
				const abs = resolveHttpUrl(rawVal, ctx.baseUrl);
				if (abs) {
					const { clean, fragment } = stripUrlFragment(abs);
					ctx.refs.add(clean);
					attrs['data-mb-svg-href'] = `${clean}${fragment}`;
					delete attrs[key];
				} else if (!rawVal.trim().toLowerCase().startsWith('data:image/')) {
					delete attrs[key];
				}
			}
		}
	}

	return true;
}

function transformNode(
	node: SerializedNodeLike,
	ctx: {
		baseUrl: string;
		lookupStylesheet: (href: string) => string | undefined;
		passwordNodeIds: Set<number>;
		styleTextNodeIds: Set<number>;
		refs: Set<string>;
		missingSheets: Set<string>;
	}
): SerializedNodeLike | null {
	if (!node || typeof node !== 'object') return null;

	if (node.type === RR_NODE_ELEMENT) {
		const tag = String(node.tagName ?? '').toLowerCase();
		if (STRIPPED_TAGS.has(tag)) return null;

		if (node.attributes && typeof node.attributes === 'object') {
			const keep = transformAttributes(tag, node.attributes, node.id, ctx);
			if (!keep) return null;
		}

		if (tag === 'style' && Array.isArray(node.childNodes)) {
			for (const child of node.childNodes) {
				if (child.type === RR_NODE_TEXT && typeof child.textContent === 'string') {
					if (typeof child.id === 'number') ctx.styleTextNodeIds.add(child.id);
					const rewritten = rewriteCssUrls(child.textContent, ctx.baseUrl, ctx.lookupStylesheet);
					child.textContent = rewritten.css;
					for (const r of rewritten.referencedUrls) ctx.refs.add(r);
				}
			}
		}
	}

	if (node.type === RR_NODE_TEXT && node.isStyle && typeof node.textContent === 'string') {
		if (typeof node.id === 'number') ctx.styleTextNodeIds.add(node.id);
		const rewritten = rewriteCssUrls(node.textContent, ctx.baseUrl, ctx.lookupStylesheet);
		node.textContent = rewritten.css;
		for (const r of rewritten.referencedUrls) ctx.refs.add(r);
	}

	if (Array.isArray(node.childNodes)) {
		const nextKids: SerializedNodeLike[] = [];
		for (const child of node.childNodes) {
			const transformed = transformNode(child, ctx);
			if (transformed) nextKids.push(transformed);
		}
		node.childNodes = nextKids;
	}

	if (node.type === RR_NODE_DOCUMENT && Array.isArray(node.childNodes)) {
		return node;
	}

	return node;
}

/**
 * Sanitizes and rewrites a single `rrweb` event before streaming it over WebSocket to the client:
 * - Drops mouse-move / mouse-interaction replay noise
 * - Strips scripts, inline handlers, form actions, and external link targets
 * - Never leaks password input values
 * - Inlines CORS stylesheets via CDP cache and rewrites CSS/image URLs for binary blob hydration
 */
export function sanitizeAndRewriteRrwebEvent(
	rawEvent: Record<string, unknown>,
	options: TransformRrwebOptions
): TransformRrwebResult {
	const refs = new Set<string>();
	const missingSheets = new Set<string>();
	const ctx = {
		baseUrl: options.baseUrl,
		lookupStylesheet: options.lookupStylesheet,
		passwordNodeIds: options.passwordNodeIds,
		styleTextNodeIds: options.styleTextNodeIds,
		refs,
		missingSheets
	};

	const eventType = rawEvent.type;
	const data = rawEvent.data as Record<string, unknown> | undefined;

	if (eventType === RR_EVENT_FULL_SNAPSHOT && data?.node && typeof data.node === 'object') {
		transformNode(data.node as SerializedNodeLike, ctx);
		return {
			event: rawEvent,
			referencedUrls: [...refs],
			missingStylesheetHrefs: [...missingSheets]
		};
	}

	if (eventType === RR_EVENT_INCREMENTAL_SNAPSHOT && data) {
		const source = data.source;

		// Never stream remote ghost pointer movements or clicks back to the client.
		if (
			source === RR_INC_MOUSE_MOVE ||
			source === RR_INC_MOUSE_INTERACTION ||
			source === RR_INC_TOUCH_MOVE
		) {
			return { event: null, referencedUrls: [], missingStylesheetHrefs: [] };
		}

		// Never echo password values over the wire.
		if (source === RR_INC_INPUT) {
			const id = typeof data.id === 'number' ? data.id : -1;
			if (ctx.passwordNodeIds.has(id)) {
				return { event: null, referencedUrls: [], missingStylesheetHrefs: [] };
			}
			return { event: rawEvent, referencedUrls: [], missingStylesheetHrefs: [] };
		}

		if (source === RR_INC_MUTATION) {
			if (Array.isArray(data.texts)) {
				for (const textMut of data.texts) {
					const item = textMut as { id?: number; value?: string | null };
					if (
						typeof item?.id === 'number' &&
						typeof item.value === 'string' &&
						ctx.styleTextNodeIds.has(item.id)
					) {
						const rewritten = rewriteCssUrls(item.value, ctx.baseUrl, ctx.lookupStylesheet);
						item.value = rewritten.css;
						for (const r of rewritten.referencedUrls) ctx.refs.add(r);
					}
				}
			}
			if (Array.isArray(data.adds)) {
				const filteredAdds: unknown[] = [];
				for (const add of data.adds) {
					const item = add as { node?: SerializedNodeLike };
					if (!item?.node) continue;
					const transformed = transformNode(item.node, ctx);
					if (transformed) {
						item.node = transformed;
						filteredAdds.push(item);
					}
				}
				data.adds = filteredAdds;
			}
			if (Array.isArray(data.attributes)) {
				for (const attrMut of data.attributes) {
					const item = attrMut as { id?: number; attributes?: Record<string, unknown> };
					if (!item?.attributes || typeof item.attributes !== 'object') continue;
					// Attribute mutations don't carry tagName; sanitize generically + enforce password rules.
					const id = typeof item.id === 'number' ? item.id : undefined;
					if (id !== undefined && ctx.passwordNodeIds.has(id)) {
						delete item.attributes.value;
					}
					if (String(item.attributes.type ?? '').toLowerCase() === 'password' && id !== undefined) {
						ctx.passwordNodeIds.add(id);
						delete item.attributes.value;
					}
					for (const key of Object.keys(item.attributes)) {
						const lower = key.toLowerCase();
						const val = item.attributes[key];
						if (lower.startsWith('on') || lower === 'action' || lower === 'formaction') {
							delete item.attributes[key];
							continue;
						}
						if (typeof val !== 'string') continue;
						if (isDangerousValue(val)) {
							delete item.attributes[key];
							continue;
						}
						if (lower === 'style') {
							const rewritten = rewriteCssUrls(val, ctx.baseUrl, ctx.lookupStylesheet);
							item.attributes[key] = rewritten.css;
							for (const r of rewritten.referencedUrls) ctx.refs.add(r);
						} else if (lower === 'src' || lower === 'poster') {
							const abs = resolveHttpUrl(val, ctx.baseUrl);
							if (abs) {
								const { clean } = stripUrlFragment(abs);
								ctx.refs.add(clean);
								item.attributes['data-mb-src'] = clean;
								delete item.attributes[key];
							} else if (!val.trim().toLowerCase().startsWith('data:image/')) {
								delete item.attributes[key];
							}
						} else if (lower === 'srcset') {
							const parsed = rewriteSrcset(val, ctx.baseUrl);
							for (const r of parsed.referencedUrls) ctx.refs.add(r);
							if (parsed.entries.length > 0) {
								item.attributes['data-mb-srcset'] = JSON.stringify(parsed.entries);
							}
							delete item.attributes[key];
						} else if (lower === 'href' && !val.trim().startsWith('#')) {
							const abs = resolveHttpUrl(val, ctx.baseUrl);
							if (abs) item.attributes['data-mb-href'] = abs;
							item.attributes[key] = '#';
						}
					}
				}
			}
			return {
				event: rawEvent,
				referencedUrls: [...refs],
				missingStylesheetHrefs: [...missingSheets]
			};
		}

		if (source === RR_INC_STYLE_SHEET_RULE && Array.isArray(data.adds)) {
			for (const add of data.adds) {
				const item = add as { rule?: string };
				if (typeof item?.rule === 'string') {
					const rewritten = rewriteCssUrls(item.rule, ctx.baseUrl, ctx.lookupStylesheet);
					item.rule = rewritten.css;
					for (const r of rewritten.referencedUrls) ctx.refs.add(r);
				}
			}
			return {
				event: rawEvent,
				referencedUrls: [...refs],
				missingStylesheetHrefs: [...missingSheets]
			};
		}

		if (source === RR_INC_STYLE_DECLARATION && data.set && typeof data.set === 'object') {
			const setObj = data.set as { value?: string };
			if (typeof setObj.value === 'string') {
				const rewritten = rewriteCssUrls(setObj.value, ctx.baseUrl, ctx.lookupStylesheet);
				setObj.value = rewritten.css;
				for (const r of rewritten.referencedUrls) ctx.refs.add(r);
			}
			return {
				event: rawEvent,
				referencedUrls: [...refs],
				missingStylesheetHrefs: [...missingSheets]
			};
		}

		if (source === RR_INC_ADOPTED_STYLE_SHEET && Array.isArray(data.styles)) {
			for (const style of data.styles) {
				const s = style as { rules?: Array<{ rule?: string }> };
				if (!Array.isArray(s?.rules)) continue;
				for (const r of s.rules) {
					if (typeof r?.rule === 'string') {
						const rewritten = rewriteCssUrls(r.rule, ctx.baseUrl, ctx.lookupStylesheet);
						r.rule = rewritten.css;
						for (const u of rewritten.referencedUrls) ctx.refs.add(u);
					}
				}
			}
			return {
				event: rawEvent,
				referencedUrls: [...refs],
				missingStylesheetHrefs: [...missingSheets]
			};
		}
	}

	return { event: rawEvent, referencedUrls: [], missingStylesheetHrefs: [] };
}
