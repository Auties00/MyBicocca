import { MIRROR_ASSET_PREFIX } from './protocol.ts';

/** PhantomStream wire message types (mirrors `@full-self-browsing/phantom-stream/protocol`). */
export const PS_STREAM = {
	SNAPSHOT: 'ext:dom-snapshot',
	MUTATIONS: 'ext:dom-mutations',
	SCROLL: 'ext:dom-scroll',
	OVERLAY: 'ext:dom-overlay',
	DIALOG: 'ext:dom-dialog',
	READY: 'ext:dom-ready',
	REQUEST_SNAPSHOT: 'ext:request-snapshot',
	STATE: 'ext:stream-state',
	SUBTREE_RESPONSE: 'ext:ps-subtree-response',
	MEDIA: 'ext:dom-media',
	MEDIA_HINT: 'ext:dom-media-hint'
} as const;

export const PS_CONTROL = {
	START: 'dash:dom-stream-start',
	SUBTREE_REQUEST: 'dash:ps-subtree-request'
} as const;

export const PS_DIFF_OP = {
	ADD: 'add',
	REMOVE: 'rm',
	ATTR: 'attr',
	TEXT: 'text',
	VALUE: 'value',
	SHADOW_ROOT: 'shadow-root',
	FRAME: 'frame',
	STYLE_SOURCE: 'style-source'
} as const;

const DROPPED_STREAM_TYPES: ReadonlySet<string> = new Set([
	PS_STREAM.OVERLAY,
	PS_STREAM.READY,
	PS_STREAM.MEDIA,
	PS_STREAM.MEDIA_HINT
]);

const MAX_INLINE_CSS_ASSET_SCAN_BYTES = 64_000;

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
 * external network requests and renders cookie-gated images/fonts from streamed binary assets.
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
	let i = 0;
	while (i < srcset.length) {
		while (i < srcset.length && /[\s,]/.test(srcset.charAt(i))) i++;
		if (i >= srcset.length) break;
		const urlStart = i;
		const isData = srcset.slice(i, i + 5).toLowerCase() === 'data:';
		const isAbs = /^[a-z][a-z0-9+.-]*:\/\//i.test(srcset.slice(i));
		while (
			i < srcset.length &&
			!/\s/.test(srcset.charAt(i)) &&
			(isData || isAbs || srcset.charAt(i) !== ',')
		) {
			i++;
		}
		const rawUrl = srcset.slice(urlStart, i);
		while (i < srcset.length && /\s/.test(srcset.charAt(i))) i++;
		const descStart = i;
		while (i < srcset.length && srcset.charAt(i) !== ',') i++;
		const descriptor = srcset.slice(descStart, i).trim();
		if (i < srcset.length && srcset.charAt(i) === ',') i++;
		if (!rawUrl) continue;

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

export interface TransformPhantomStreamOptions {
	baseUrl: string;
	/** Lookup previously captured CDP stylesheet CSS text by absolute href. */
	lookupStylesheet: (absHref: string) => string | undefined;
	/** Set of PhantomStream `nid`s known to be `<input type="password">` in the current document. */
	passwordNodeIds: Set<string>;
}

export interface TransformPhantomStreamResult {
	psType: string;
	/** Sanitized payload ready to send to the client, or `null` if the message should be dropped. */
	payload: Record<string, unknown> | null;
	/** Asset URLs (images/fonts) referenced by this message that should be streamed as binary assets. */
	referencedUrls: string[];
	/** External stylesheet URLs deferred to CDP `dom_stylesheet`. */
	missingStylesheetHrefs: string[];
}

interface TransformCtx {
	baseUrl: string;
	lookupStylesheet: (href: string) => string | undefined;
	passwordNodeIds: Set<string>;
	refs: Set<string>;
	missingSheets: Set<string>;
}

interface ParsedAttr {
	name: string;
	lower: string;
	value: string | null;
}

function stripLowChars(val: string): string {
	let out = '';
	for (let i = 0; i < val.length; i++) {
		if (val.charCodeAt(i) > 0x20) out += val.charAt(i);
	}
	return out;
}

function isDangerousValue(val: string): boolean {
	const compact = stripLowChars(val).toLowerCase();
	return (
		compact.startsWith('javascript:') ||
		compact.startsWith('vbscript:') ||
		compact.startsWith('data:text/html')
	);
}

function decodeHtmlEntities(input: string): string {
	if (!input.includes('&')) return input;
	return input.replace(
		/&(?:#x([0-9a-fA-F]+)|#(\d+)|(amp|quot|apos|lt|gt));/g,
		(full, hex, dec, named) => {
			if (hex) {
				const code = Number.parseInt(hex, 16);
				return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
			}
			if (dec) {
				const code = Number.parseInt(dec, 10);
				return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : full;
			}
			switch (named) {
				case 'amp':
					return '&';
				case 'quot':
					return '"';
				case 'apos':
					return "'";
				case 'lt':
					return '<';
				case 'gt':
					return '>';
				default:
					return full;
			}
		}
	);
}

function escapeHtmlAttr(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/"/g, '&quot;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;');
}

function findStartTagEnd(html: string, from: number): number {
	let quote: string | null = null;
	for (let i = from; i < html.length; i++) {
		const ch = html.charAt(i);
		if (quote !== null) {
			if (ch === quote) quote = null;
			continue;
		}
		if (ch === '"' || ch === "'") {
			quote = ch;
			continue;
		}
		if (ch === '>') return i;
	}
	return -1;
}

function parseAttributes(blob: string): { attrs: ParsedAttr[]; selfClosing: boolean } {
	let end = blob.length;
	while (end > 0 && /\s/.test(blob.charAt(end - 1))) end--;
	let selfClosing = false;
	if (end > 0 && blob.charAt(end - 1) === '/') {
		selfClosing = true;
		end--;
	}

	const attrs: ParsedAttr[] = [];
	let i = 0;
	while (i < end) {
		while (i < end && /[\s/]/.test(blob.charAt(i))) i++;
		if (i >= end) break;
		const nameStart = i;
		while (i < end && !/[\s=/>]/.test(blob.charAt(i))) i++;
		const name = blob.slice(nameStart, i);
		if (!name) {
			i++;
			continue;
		}
		while (i < end && /\s/.test(blob.charAt(i))) i++;
		let value: string | null = null;
		if (i < end && blob.charAt(i) === '=') {
			i++;
			while (i < end && /\s/.test(blob.charAt(i))) i++;
			if (i < end) {
				const q = blob.charAt(i);
				if (q === '"' || q === "'") {
					i++;
					const valStart = i;
					while (i < end && blob.charAt(i) !== q) i++;
					value = decodeHtmlEntities(blob.slice(valStart, i));
					if (i < end && blob.charAt(i) === q) i++;
				} else {
					const valStart = i;
					while (i < end && !/\s/.test(blob.charAt(i))) i++;
					value = decodeHtmlEntities(blob.slice(valStart, i));
				}
			} else {
				value = '';
			}
		}
		attrs.push({ name, lower: name.toLowerCase(), value });
	}
	return { attrs, selfClosing };
}

function rewriteStartTag(
	rawTagName: string,
	attrBlob: string,
	nid: string | undefined,
	ctx: TransformCtx
): { markup: string; selfClosing: boolean } {
	const tag = rawTagName.toLowerCase();
	const { attrs, selfClosing } = parseAttributes(attrBlob);

	const outMap = new Map<string, { name: string; value: string | null }>();
	for (const a of attrs) {
		outMap.set(a.lower, { name: a.name, value: a.value });
	}

	const setAttr = (name: string, value: string | null) => {
		outMap.set(name.toLowerCase(), { name, value });
	};
	const delAttr = (name: string) => {
		outMap.delete(name.toLowerCase());
	};

	// Track password inputs so neither snapshot nor incremental diffs ever leak password values.
	if (tag === 'input') {
		const inputType = (outMap.get('type')?.value ?? 'text').toLowerCase();
		if (inputType === 'password') {
			if (nid) ctx.passwordNodeIds.add(nid);
			delAttr('value');
		} else if (nid && ctx.passwordNodeIds.has(nid)) {
			delAttr('value');
		}
		delAttr('formaction');
	}

	if (tag === 'form') {
		delAttr('action');
		delAttr('target');
	}

	if (tag === 'button') {
		delAttr('formaction');
		delAttr('formtarget');
	}

	if (tag === 'iframe') {
		const iframeSrc = outMap.get('src')?.value;
		if (iframeSrc) {
			const abs = resolveHttpUrl(iframeSrc, ctx.baseUrl);
			if (abs) setAttr('data-mb-iframe-src', abs);
		}
		delAttr('src');
		delAttr('srcdoc');
	}

	// Promote PhantomStream's negotiated `data-ps-currentsrc` onto `src` before rewriting.
	if (tag === 'img') {
		const pinned = outMap.get('data-ps-currentsrc')?.value;
		if (pinned) {
			setAttr('src', pinned);
			delAttr('srcset');
			delAttr('sizes');
			delAttr('data-ps-currentsrc');
		}
	}

	for (const lowerKey of [...outMap.keys()]) {
		const entry = outMap.get(lowerKey);
		if (!entry) continue;
		const val = entry.value;

		// Strip inline JS handlers (`onclick`, `onerror`, `onload`, etc.) and `autofocus`.
		if (lowerKey.startsWith('on') || lowerKey === 'autofocus') {
			delAttr(lowerKey);
			continue;
		}

		if (val === null) continue;

		if (isDangerousValue(val)) {
			delAttr(lowerKey);
			continue;
		}

		if (lowerKey === 'style') {
			const rewritten = rewriteCssUrls(val, ctx.baseUrl, ctx.lookupStylesheet);
			setAttr('style', rewritten.css);
			for (const r of rewritten.referencedUrls) ctx.refs.add(r);
			continue;
		}

		if ((tag === 'a' || tag === 'area') && lowerKey === 'href') {
			if (!val.trim().startsWith('#')) {
				const abs = resolveHttpUrl(val, ctx.baseUrl);
				if (abs) setAttr('data-mb-href', abs);
				setAttr('href', '#');
			}
			delAttr('target');
			delAttr('ping');
			continue;
		}

		if (
			(tag === 'img' ||
				tag === 'input' ||
				tag === 'source' ||
				tag === 'video' ||
				tag === 'audio') &&
			(lowerKey === 'src' || lowerKey === 'poster')
		) {
			const abs = resolveHttpUrl(val, ctx.baseUrl);
			if (abs) {
				const { clean } = stripUrlFragment(abs);
				ctx.refs.add(clean);
				// Note: attribute names intentionally avoid `src`/`srcset`/`poster` substrings because
				// PhantomStream's `gateSnapshotAssets` `readTagAttr` matches attribute names without
				// a leading word boundary.
				setAttr('data-mb-img', clean);
				delAttr(lowerKey);
			} else if (val.trim().toLowerCase().startsWith('data:image/')) {
				// Route inline `data:image/*` (including canvas snapshots) through `data-mb-inline-img`
				// so PhantomStream's `mediaMode: 'off'` fetch gate never replaces the `<img>` with a
				// blocked-origin placeholder while keeping zero external network requests.
				setAttr('data-mb-inline-img', val.trim());
				delAttr(lowerKey);
			} else {
				delAttr(lowerKey);
			}
			continue;
		}

		if ((tag === 'img' || tag === 'source') && lowerKey === 'srcset') {
			const parsed = rewriteSrcset(val, ctx.baseUrl);
			for (const r of parsed.referencedUrls) ctx.refs.add(r);
			if (parsed.entries.length > 0) {
				setAttr('data-mb-imgset', JSON.stringify(parsed.entries));
			}
			delAttr(lowerKey);
			continue;
		}

		if ((tag === 'image' || tag === 'use') && (lowerKey === 'href' || lowerKey === 'xlink:href')) {
			if (!val.trim().startsWith('#')) {
				const abs = resolveHttpUrl(val, ctx.baseUrl);
				if (abs) {
					const { clean, fragment } = stripUrlFragment(abs);
					ctx.refs.add(clean);
					setAttr('data-mb-svg-url', `${clean}${fragment}`);
					delAttr(lowerKey);
				} else if (val.trim().toLowerCase().startsWith('data:image/')) {
					setAttr('data-mb-inline-svg-url', val.trim());
					delAttr(lowerKey);
				} else {
					delAttr(lowerKey);
				}
			}
		}
	}

	let serialized = `<${rawTagName}`;
	for (const { name, value } of outMap.values()) {
		if (value === null) {
			serialized += ` ${name}`;
		} else {
			serialized += ` ${name}="${escapeHtmlAttr(value)}"`;
		}
	}
	serialized += selfClosing ? '/>' : '>';
	return { markup: serialized, selfClosing };
}

/**
 * Quote-aware single-pass HTML attribute rewriter that NEVER adds or removes elements,
 * preserving PhantomStream's 1:1 positional `nodeIds[]` alignment while ensuring the
 * sandboxed mirror iframe issues zero external network requests.
 */
export function rewriteHtmlForMirror(html: string, nodeIds: unknown, ctx: TransformCtx): string {
	if (!html) return html;
	const ids = Array.isArray(nodeIds) ? nodeIds : [];
	let out = '';
	let cursor = 0;
	let elementIndex = 0;

	while (cursor < html.length) {
		const lt = html.indexOf('<', cursor);
		if (lt === -1) {
			out += html.slice(cursor);
			break;
		}
		out += html.slice(cursor, lt);

		if (html.startsWith('<!--', lt)) {
			const commentEnd = html.indexOf('-->', lt + 4);
			if (commentEnd === -1) {
				out += html.slice(lt);
				break;
			}
			out += html.slice(lt, commentEnd + 3);
			cursor = commentEnd + 3;
			continue;
		}

		const nextChar = html.charAt(lt + 1);
		if (nextChar === '/' || nextChar === '!' || nextChar === '?') {
			const gt = html.indexOf('>', lt + 2);
			if (gt === -1) {
				out += html.slice(lt);
				break;
			}
			out += html.slice(lt, gt + 1);
			cursor = gt + 1;
			continue;
		}

		const tagMatch = /^<([a-zA-Z][a-zA-Z0-9:-]*)(?=[\s/>])/.exec(html.slice(lt));
		if (!tagMatch) {
			out += '<';
			cursor = lt + 1;
			continue;
		}

		const rawTagName = tagMatch[1];
		const attrsStart = lt + 1 + rawTagName.length;
		const tagEnd = findStartTagEnd(html, attrsStart);
		if (tagEnd === -1) {
			out += html.slice(lt);
			break;
		}

		const nid =
			elementIndex < ids.length && ids[elementIndex] != null
				? String(ids[elementIndex])
				: undefined;
		elementIndex++;

		const { markup, selfClosing } = rewriteStartTag(
			rawTagName,
			html.slice(attrsStart, tagEnd),
			nid,
			ctx
		);
		out += markup;
		cursor = tagEnd + 1;

		const lowerTag = rawTagName.toLowerCase();
		if (!selfClosing && (lowerTag === 'style' || lowerTag === 'textarea' || lowerTag === 'title')) {
			const closeRe = new RegExp(`</${lowerTag}\\s*>`, 'i');
			const closeMatch = closeRe.exec(html.slice(cursor));
			if (closeMatch) {
				const body = html.slice(cursor, cursor + closeMatch.index);
				if (lowerTag === 'style') {
					const rewritten = rewriteCssUrls(body, ctx.baseUrl, ctx.lookupStylesheet);
					out += rewritten.css;
					if (body.length <= MAX_INLINE_CSS_ASSET_SCAN_BYTES) {
						for (const r of rewritten.referencedUrls) ctx.refs.add(r);
					}
				} else {
					out += body;
				}
				out += closeMatch[0];
				cursor += closeMatch.index + closeMatch[0].length;
			}
		}
	}

	return out;
}

function transformStyleSources(
	sources: unknown[],
	ctx: TransformCtx
): Array<Record<string, unknown>> {
	const next: Array<Record<string, unknown>> = [];
	for (const item of sources) {
		if (!item || typeof item !== 'object') continue;
		const src = { ...(item as Record<string, unknown>) };
		const ownerKind = typeof src.ownerKind === 'string' ? src.ownerKind : '';
		const rawHref = typeof src.href === 'string' ? src.href : '';

		// Drop PhantomStream's synthetic `computed-fallback` (`* { width:...; height:... }`)
		// generated whenever a page contains an empty `<style></style>` tag.
		if (ownerKind === 'fallback') {
			continue;
		}

		if (ownerKind === 'link' || rawHref) {
			const absHref = rawHref ? resolveHttpUrl(rawHref, ctx.baseUrl) : null;
			if (absHref) {
				ctx.missingSheets.add(absHref);
				src.mbSheetHref = absHref;
			}
			// Keep `href: null` and empty `cssText` so PhantomStream renders an empty `<style>` slot
			// in exact cascade order with zero external `<link>` requests; CDP `dom_stylesheet` fills it.
			src.href = null;
			src.cssText = '';
			next.push(src);
			continue;
		}

		src.href = null;
		if (typeof src.cssText === 'string' && src.cssText) {
			const rewritten = rewriteCssUrls(src.cssText, ctx.baseUrl, ctx.lookupStylesheet);
			src.cssText = rewritten.css;
			if (rewritten.css.length <= MAX_INLINE_CSS_ASSET_SCAN_BYTES) {
				for (const r of rewritten.referencedUrls) ctx.refs.add(r);
			}
		}
		next.push(src);
	}
	return next;
}

function sanitizeShellAttrs(raw: unknown): Record<string, unknown> {
	if (!raw || typeof raw !== 'object') return {};
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
		const lower = k.toLowerCase();
		if (lower.startsWith('on') || lower === 'autofocus') continue;
		if (typeof v === 'string' && isDangerousValue(v)) continue;
		out[k] = v;
	}
	return out;
}

function transformShadowRoots(shadowRoots: unknown, ctx: TransformCtx): unknown[] {
	if (!Array.isArray(shadowRoots)) return [];
	return shadowRoots.map((entry) => {
		if (!entry || typeof entry !== 'object') return entry;
		const sr = { ...(entry as Record<string, unknown>) };
		if (typeof sr.html === 'string') {
			sr.html = rewriteHtmlForMirror(sr.html, sr.nodeIds, ctx);
		}
		if (Array.isArray(sr.styleSources)) {
			sr.styleSources = transformStyleSources(sr.styleSources, ctx);
		}
		return sr;
	});
}

function transformFramePayload(
	frame: Record<string, unknown>,
	ctx: TransformCtx
): Record<string, unknown> {
	const next = { ...frame };
	if (next.kind === 'same-origin') {
		const frameBase =
			typeof next.url === 'string' && /^https?:/i.test(next.url) ? next.url : ctx.baseUrl;
		const frameCtx: TransformCtx = { ...ctx, baseUrl: frameBase };
		return transformSnapshotLike(next, frameCtx);
	}
	if (typeof next.src === 'string' && isDangerousValue(next.src)) {
		next.src = '';
	}
	return next;
}

function transformFrames(frames: unknown, ctx: TransformCtx): unknown[] {
	if (!Array.isArray(frames)) return [];
	return frames.map((entry) => {
		if (!entry || typeof entry !== 'object') return entry;
		return transformFramePayload(entry as Record<string, unknown>, ctx);
	});
}

function transformSnapshotLike(
	rawPayload: Record<string, unknown>,
	ctx: TransformCtx
): Record<string, unknown> {
	const next: Record<string, unknown> = { ...rawPayload };

	if (Array.isArray(next.stylesheets)) {
		for (const rawHref of next.stylesheets) {
			if (typeof rawHref === 'string') {
				const abs = resolveHttpUrl(rawHref, ctx.baseUrl);
				if (abs) ctx.missingSheets.add(abs);
			}
		}
		// Never emit raw `<link rel="stylesheet" href="https://...">` into srcdoc.
		next.stylesheets = [];
	}

	if (Array.isArray(next.styleSources) && next.styleSources.length > 0) {
		next.styleSources = transformStyleSources(next.styleSources, ctx);
		// Inline `<head> <style>` tags are already represented in `styleSources`; omit `inlineStyles`
		// so `buildSnapshotHtml` does not duplicate them.
		next.inlineStyles = [];
	} else if (Array.isArray(next.inlineStyles)) {
		next.inlineStyles = next.inlineStyles.map((css) => {
			if (typeof css !== 'string') return '';
			const rewritten = rewriteCssUrls(css, ctx.baseUrl, ctx.lookupStylesheet);
			if (css.length <= MAX_INLINE_CSS_ASSET_SCAN_BYTES) {
				for (const r of rewritten.referencedUrls) ctx.refs.add(r);
			}
			return rewritten.css;
		});
	}

	if (typeof next.htmlStyle === 'string' && next.htmlStyle) {
		const rewritten = rewriteCssUrls(next.htmlStyle, ctx.baseUrl, ctx.lookupStylesheet);
		next.htmlStyle = rewritten.css;
		for (const r of rewritten.referencedUrls) ctx.refs.add(r);
	}
	if (typeof next.bodyStyle === 'string' && next.bodyStyle) {
		const rewritten = rewriteCssUrls(next.bodyStyle, ctx.baseUrl, ctx.lookupStylesheet);
		next.bodyStyle = rewritten.css;
		for (const r of rewritten.referencedUrls) ctx.refs.add(r);
	}

	next.htmlAttrs = sanitizeShellAttrs(next.htmlAttrs);
	next.bodyAttrs = sanitizeShellAttrs(next.bodyAttrs);

	if (typeof next.html === 'string') {
		next.html = rewriteHtmlForMirror(next.html, next.nodeIds, ctx);
	}

	if (Array.isArray(next.shadowRoots)) {
		next.shadowRoots = transformShadowRoots(next.shadowRoots, ctx);
	}
	if (Array.isArray(next.frames)) {
		next.frames = transformFrames(next.frames, ctx);
	}
	return next;
}

/**
 * Sanitizes and rewrites a PhantomStream message (`STREAM.SNAPSHOT`, `STREAM.MUTATIONS`,
 * `STREAM.SUBTREE_RESPONSE`, `STREAM.SCROLL`, `STREAM.DIALOG`, `STREAM.STATE`) before
 * forwarding it over WebSocket to the client:
 * - Drops overlay/media/ready side-channels unused by UniMiB login mirroring
 * - Defers external stylesheets to CDP `dom_stylesheet` while preserving exact `<head>` order
 * - Rewrites all external image/SVG/CSS asset URLs into `__mb_asset__:` / `data-mb-*` tokens
 *   so the sandboxed viewer issues ZERO external network requests
 * - Routes inline `data:image/*` (including canvas snapshots) safely past `mediaMode: 'off'`
 * - Never echoes password input values or `on*` handlers / `form action`s
 */
export function transformPhantomStreamMessage(
	psType: string,
	rawPayload: Record<string, unknown>,
	options: TransformPhantomStreamOptions
): TransformPhantomStreamResult {
	if (DROPPED_STREAM_TYPES.has(psType)) {
		return { psType, payload: null, referencedUrls: [], missingStylesheetHrefs: [] };
	}

	const refs = new Set<string>();
	const missingSheets = new Set<string>();
	const ctx: TransformCtx = {
		baseUrl: options.baseUrl,
		lookupStylesheet: options.lookupStylesheet,
		passwordNodeIds: options.passwordNodeIds,
		refs,
		missingSheets
	};

	if (psType === PS_STREAM.SNAPSHOT) {
		const payload = transformSnapshotLike(rawPayload, ctx);
		return {
			psType,
			payload,
			referencedUrls: [...refs],
			missingStylesheetHrefs: [...missingSheets]
		};
	}

	if (psType === PS_STREAM.SUBTREE_RESPONSE) {
		const next = { ...rawPayload };
		if (next.status === 'ok') {
			if (typeof next.html === 'string') {
				next.html = rewriteHtmlForMirror(next.html, next.nodeIds, ctx);
			}
			if (Array.isArray(next.shadowRoots)) {
				next.shadowRoots = transformShadowRoots(next.shadowRoots, ctx);
			}
			if (Array.isArray(next.frames)) {
				next.frames = transformFrames(next.frames, ctx);
			}
			if (Array.isArray(next.styleSources)) {
				next.styleSources = transformStyleSources(next.styleSources, ctx);
			}
		}
		return {
			psType,
			payload: next,
			referencedUrls: [...refs],
			missingStylesheetHrefs: [...missingSheets]
		};
	}

	if (psType === PS_STREAM.MUTATIONS && Array.isArray(rawPayload.mutations)) {
		const nextOps: Array<Record<string, unknown>> = [];

		for (const item of rawPayload.mutations) {
			if (!item || typeof item !== 'object') continue;
			const op = { ...(item as Record<string, unknown>) };

			switch (op.op) {
				case PS_DIFF_OP.ADD: {
					if (typeof op.html === 'string') {
						op.html = rewriteHtmlForMirror(op.html, op.nodeIds, ctx);
					}
					if (Array.isArray(op.shadowRoots)) {
						op.shadowRoots = transformShadowRoots(op.shadowRoots, ctx);
					}
					if (Array.isArray(op.frames)) {
						op.frames = transformFrames(op.frames, ctx);
					}
					nextOps.push(op);
					break;
				}

				case PS_DIFF_OP.SHADOW_ROOT: {
					if (typeof op.html === 'string') {
						op.html = rewriteHtmlForMirror(op.html, op.nodeIds, ctx);
					}
					if (Array.isArray(op.styleSources)) {
						op.styleSources = transformStyleSources(op.styleSources, ctx);
					}
					nextOps.push(op);
					break;
				}

				case PS_DIFF_OP.FRAME: {
					if (op.frame && typeof op.frame === 'object') {
						op.frame = transformFramePayload(op.frame as Record<string, unknown>, ctx);
					}
					nextOps.push(op);
					break;
				}

				case PS_DIFF_OP.STYLE_SOURCE: {
					if (op.action !== 'remove' && op.source && typeof op.source === 'object') {
						const rawSource = op.source as Record<string, unknown>;
						// External `<link>` stylesheets are owned by CDP `dom_stylesheet`; never let
						// PhantomStream's `queueStyleScopeReplacement` overwrite them with empty `<style>` tags.
						if (
							rawSource.ownerKind === 'link' ||
							rawSource.ownerKind === 'fallback' ||
							(typeof rawSource.href === 'string' && rawSource.href.length > 0)
						) {
							break;
						}
						const [transformed] = transformStyleSources([op.source], ctx);
						if (transformed) op.source = transformed;
					}
					nextOps.push(op);
					break;
				}

				case PS_DIFF_OP.VALUE: {
					const nid = op.nid != null ? String(op.nid) : '';
					if (nid && ctx.passwordNodeIds.has(nid)) {
						// Never echo password values (or mask asterisks) back into the user's password input.
						break;
					}
					nextOps.push(op);
					break;
				}

				case PS_DIFF_OP.ATTR: {
					const nid = op.nid != null ? String(op.nid) : '';
					const attrLower = typeof op.attr === 'string' ? op.attr.toLowerCase() : '';
					if (
						!attrLower ||
						attrLower.startsWith('on') ||
						attrLower === 'autofocus' ||
						attrLower === 'action' ||
						attrLower === 'formaction' ||
						attrLower === 'formtarget' ||
						attrLower === 'srcdoc' ||
						attrLower === 'target' ||
						attrLower === 'ping'
					) {
						break;
					}

					if (
						attrLower === 'type' &&
						typeof op.val === 'string' &&
						op.val.toLowerCase() === 'password'
					) {
						if (nid) ctx.passwordNodeIds.add(nid);
					}
					if (attrLower === 'value' && nid && ctx.passwordNodeIds.has(nid)) {
						break;
					}

					if (op.val === null) {
						nextOps.push(op);
						break;
					}
					if (typeof op.val !== 'string') {
						nextOps.push(op);
						break;
					}
					if (isDangerousValue(op.val)) {
						break;
					}

					if (attrLower === 'style') {
						const rewritten = rewriteCssUrls(op.val, ctx.baseUrl, ctx.lookupStylesheet);
						op.val = rewritten.css;
						for (const r of rewritten.referencedUrls) ctx.refs.add(r);
						nextOps.push(op);
					} else if (attrLower === 'src' || attrLower === 'poster') {
						const abs = resolveHttpUrl(op.val, ctx.baseUrl);
						if (abs) {
							const { clean } = stripUrlFragment(abs);
							ctx.refs.add(clean);
							nextOps.push({ ...op, attr: 'data-mb-img', val: clean });
						} else if (op.val.trim().toLowerCase().startsWith('data:image/')) {
							nextOps.push({ ...op, attr: 'data-mb-inline-img', val: op.val.trim() });
						} else {
							nextOps.push({ ...op, val: null });
						}
					} else if (attrLower === 'srcset') {
						const parsed = rewriteSrcset(op.val, ctx.baseUrl);
						for (const r of parsed.referencedUrls) ctx.refs.add(r);
						if (parsed.entries.length > 0) {
							nextOps.push({ ...op, attr: 'data-mb-imgset', val: JSON.stringify(parsed.entries) });
						} else {
							nextOps.push({ ...op, val: null });
						}
					} else if (attrLower === 'href' && !op.val.trim().startsWith('#')) {
						const abs = resolveHttpUrl(op.val, ctx.baseUrl);
						if (abs) nextOps.push({ ...op, attr: 'data-mb-href', val: abs });
						nextOps.push({ ...op, attr: 'href', val: '#' });
					} else if (attrLower === 'xlink:href' && !op.val.trim().startsWith('#')) {
						const abs = resolveHttpUrl(op.val, ctx.baseUrl);
						if (abs) {
							const { clean, fragment } = stripUrlFragment(abs);
							ctx.refs.add(clean);
							nextOps.push({ ...op, attr: 'data-mb-svg-url', val: `${clean}${fragment}` });
						}
					} else {
						nextOps.push(op);
					}
					break;
				}

				default:
					nextOps.push(op);
					break;
			}
		}

		if (nextOps.length === 0) {
			return { psType, payload: null, referencedUrls: [], missingStylesheetHrefs: [] };
		}

		return {
			psType,
			payload: { ...rawPayload, mutations: nextOps },
			referencedUrls: [...refs],
			missingStylesheetHrefs: [...missingSheets]
		};
	}

	return {
		psType,
		payload: rawPayload,
		referencedUrls: [...refs],
		missingStylesheetHrefs: [...missingSheets]
	};
}
