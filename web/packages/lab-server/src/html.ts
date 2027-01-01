/**
 * What an announcement may look like: a small part of HTML. It is always read into the blocks below and
 * written again from them, so whatever else was sent, pasted or typed in Firebase is gone, and the apps
 * only have to know these: `p`, `h3`, `ul` and `ol` of `li`, and `img` between them; in their text
 * `strong`, `em`, `u`, `a` and `br`.
 */

import {
	ANNOUNCEMENT_IMAGES,
	MAX_ANNOUNCEMENT,
	MAX_ANNOUNCEMENT_IMAGES,
	MAX_IMAGE_TEXT
} from './protocol.ts';

/** Some text that looks the same throughout; "\n" is a line break. */
export interface Run {
	text: string;
	strong: boolean;
	em: boolean;
	u: boolean;
	href: string | null;
}

export interface ImageBlock {
	kind: 'img';
	src: string;
	/** For those who can't see it. */
	alt: string;
	width: number;
	height: number;
}

export type Block =
	{ kind: 'p' | 'h3'; runs: Run[] } | { kind: 'ul' | 'ol'; items: Run[][] } | ImageBlock;

/** Gives the address under which an image is kept, or null to leave the image out. */
export type ImageAddress = (src: string) => string | null;

// A name is only tried as a whole: trying its parts as well takes forever on a very long one.
const TOKENS =
	/<!--[\s\S]*?(?:-->|$)|<(\/?)([a-z][a-z0-9]*)(?![a-z0-9])((?:"[^"]*"|'[^']*'|[^'"<>])*)>|[^<]+|</gi;
const ATTRIBUTES =
	/(?<![a-z-])([a-z][a-z-]*)(?![a-z-])\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const INLINE = ['a', 'b', 'em', 'font', 'i', 'ins', 'span', 'strong', 'u'];
const BLOCKS = [
	...['address', 'article', 'aside', 'blockquote', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure'],
	...['footer', 'header', 'hr', 'main', 'nav', 'p', 'pre', 'section', 'table', 'tr']
];
/** Gone with everything inside them. */
const HIDDEN = [
	...['audio', 'canvas', 'head', 'iframe', 'math', 'noscript', 'object', 'script', 'select'],
	...['style', 'svg', 'template', 'textarea', 'title', 'video']
];
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const MAX_ADDRESS = 2000;
const MAX_SIDE = 10_000;
/** Of elements in each other that change how text looks; only the innermost count beyond that. */
const MAX_LOOKS = 100;

const decoded = (text: string) =>
	text.replaceAll(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (all, dec, hex, name) => {
		if (name) return name === 'nbsp' ? ' ' : (ENTITIES[name as string] ?? (all as string));
		const code = dec ? Number(dec) : parseInt(hex as string, 16);
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
	});

const escaped = (text: string) =>
	text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const quoted = (text: string) => `"${escaped(text).replaceAll('"', '&quot;')}"`;

/** On one line, without what nobody can see. */
const oneLine = (text: string) =>
	text.replaceAll(/[\s\u00a0]+/g, ' ').replaceAll(/[\p{Cc}\u200b\ufeff]/gu, '');

function attributesOf(written: string): Record<string, string> {
	const found: Record<string, string> = {};
	for (const [, name, double, single, bare] of written.matchAll(ATTRIBUTES))
		found[name.toLowerCase()] ??= decoded(double ?? single ?? bare);
	return found;
}

function linkTo(address: string | undefined): string | null {
	if (!address || !/^\s*(?:https?:\/\/|mailto:)/i.test(address)) return null;
	const url = URL.parse(address);
	return url && url.href.length <= MAX_ADDRESS ? url.href : null;
}

/** An element that changes how the text in it looks. What it says nothing about stays as it was. */
type Look = { tag: string } & Partial<Omit<Run, 'text'>>;

function lookOf(tag: string, attributes: Record<string, string>): Look {
	const look: Look = { tag };
	if (tag === 'a') look.href = linkTo(attributes.href);
	if (tag === 'b' || tag === 'strong') look.strong = true;
	if (tag === 'i' || tag === 'em') look.em = true;
	if (tag === 'u' || tag === 'ins') look.u = true;
	// Pasted documents say it in styles, and browsers undo it in them.
	const { style = '' } = attributes;
	const weight = /font-weight:\s*(\w+)/i.exec(style)?.[1].toLowerCase();
	if (weight) look.strong = weight === 'bold' || Number(weight) >= 600;
	const slant = /font-style:\s*(\w+)/i.exec(style)?.[1].toLowerCase();
	if (slant) look.em = slant === 'italic';
	if (tag !== 'a' && /text-decoration(?:-line)?:[^;:]*underline/i.test(style)) look.u = true;
	return look;
}

class Reader {
	readonly blocks: Block[] = [];
	readonly #address: ImageAddress;
	#looks: Look[] = [];
	#runs: Run[] = [];
	/** The last letter of the runs, as finding it in a long text each time is slow. */
	#last = '';
	#heading = false;
	#list: { kind: 'ul' | 'ol'; items: Run[][] } | null = null;
	/** How many lists it is in; one inside another joins it. */
	#depth = 0;
	/** Images of a list come after it. */
	#waiting: ImageBlock[] = [];

	constructor(address: ImageAddress) {
		this.#address = address;
	}

	open(tag: string, attributes: Record<string, string>): void {
		if (INLINE.includes(tag)) {
			this.#looks.push(lookOf(tag, attributes));
			if (this.#looks.length > MAX_LOOKS) this.#looks.shift();
		} else if (tag === 'br') this.#break();
		else if (tag === 'img') this.#image(attributes);
		else if (tag === 'td' || tag === 'th') this.text(' ');
		else if (tag === 'li') this.#end();
		else if (tag === 'ul' || tag === 'ol') {
			this.#end();
			if (this.#depth++ === 0) this.#list = { kind: tag, items: [] };
		} else if (/^h[1-6]$/.test(tag)) {
			this.#edge();
			this.#heading = this.#list === null;
		} else if (BLOCKS.includes(tag)) this.#edge();
	}

	close(tag: string): void {
		if (INLINE.includes(tag)) {
			const last = this.#looks.findLastIndex((look) => look.tag === tag);
			if (last >= 0) this.#looks.splice(last, 1);
		} else if (tag === 'li') this.#end();
		else if ((tag === 'ul' || tag === 'ol') && this.#depth > 0) {
			this.#end();
			if (--this.#depth === 0) this.#endList();
		} else if (/^h[1-6]$/.test(tag) || BLOCKS.includes(tag)) this.#edge();
	}

	text(written: string): void {
		let text = oneLine(written);
		if (' \n'.includes(this.#last)) text = text.trimStart();
		if (text) this.#add(text);
	}

	finish(): Block[] {
		this.#end();
		this.#endList();
		return this.blocks;
	}

	#add(text: string): void {
		const look: Look = Object.assign({ tag: '' }, ...this.#looks) as Look;
		const { strong = false, em = false, u = false, href = null } = look;
		// Headings are bold anyway.
		const run: Run = { text, strong: strong && !this.#heading, em, u, href };
		const last = this.#runs.at(-1);
		if (last && alike(last, run)) last.text += text;
		else this.#runs.push(run);
		this.#last = text.at(-1) ?? '';
	}

	#trimEnd(letters: string): void {
		for (let run = this.#runs.at(-1); run && letters.includes(this.#last);) {
			run.text = run.text.slice(0, -1);
			if (!run.text) {
				this.#runs.pop();
				run = this.#runs.at(-1);
			}
			this.#last = run?.text.at(-1) ?? '';
		}
	}

	/** Two in a row are how some people start a new paragraph. */
	#break(): void {
		this.#trimEnd(' ');
		if (!this.#last) return;
		if (this.#last !== '\n') this.#add('\n');
		else if (!this.#list) this.#end();
	}

	/** Where a block starts or ends: in an item of a list that is only a new line. */
	#edge(): void {
		if (!this.#list) this.#end();
		else if (this.#last !== '\n') this.#break();
	}

	#end(): void {
		this.#trimEnd(' \n');
		const runs = this.#runs;
		if (runs.length > 0) {
			if (this.#list) this.#list.items.push(runs);
			else this.blocks.push({ kind: this.#heading ? 'h3' : 'p', runs });
		}
		this.#runs = [];
		this.#last = '';
		this.#heading = false;
	}

	#endList(): void {
		if (this.#list && this.#list.items.length > 0) this.blocks.push(this.#list);
		this.blocks.push(...this.#waiting);
		this.#list = null;
		this.#depth = 0;
		this.#waiting = [];
	}

	#image(attributes: Record<string, string>): void {
		const src = this.#address(attributes.src ?? '');
		const [width, height] = [Number(attributes.width), Number(attributes.height)];
		if (!src || ![width, height].every((v) => Number.isInteger(v) && v > 0 && v <= MAX_SIDE))
			return;
		const alt = oneLine(attributes.alt ?? '').trim();
		const image: ImageBlock = { kind: 'img', src, alt, width, height };
		if (this.#list) this.#waiting.push(image);
		else {
			this.#end();
			this.blocks.push(image);
		}
	}
}

const alike = (a: Run, b: Run) =>
	a.strong === b.strong && a.em === b.em && a.u === b.u && a.href === b.href;

/** Everything in `html` that an announcement may hold. */
export function readHtml(html: string, address: ImageAddress): Block[] {
	const reader = new Reader(address);
	let hidden: string | null = null;
	for (const [all, slash, name, attributes] of html.matchAll(TOKENS)) {
		const tag = name?.toLowerCase();
		if (hidden) {
			if (slash && tag === hidden) hidden = null;
		} else if (!tag) {
			if (!all.startsWith('<!--')) reader.text(decoded(all));
		} else if (slash) reader.close(tag);
		else if (HIDDEN.includes(tag)) hidden = attributes.endsWith('/') ? null : tag;
		else reader.open(tag, attributesOf(attributes));
	}
	return reader.finish();
}

/** The blocks of a plain text, where an empty line starts a new paragraph. */
export function readText(text: string): Block[] {
	const paragraphs = text.split(/\n[^\S\n]*\n/).map((p) => escaped(p).replaceAll('\n', '<br>'));
	return readHtml(paragraphs.map((p) => `<p>${p}</p>`).join(''), () => null);
}

/** Runs next to each other that lead to the same address. */
function byLink(runs: readonly Run[]): { href: string | null; runs: Run[] }[] {
	const links: { href: string | null; runs: Run[] }[] = [];
	for (const run of runs) {
		const last = links.at(-1);
		if (last && last.href === run.href) last.runs.push(run);
		else links.push({ href: run.href, runs: [run] });
	}
	return links;
}

function writeRuns(all: readonly Run[]): string {
	const look = (run: Run) => {
		let html = escaped(run.text).replaceAll('\n', '<br>');
		for (const tag of ['u', 'em', 'strong'] as const)
			if (run[tag]) html = `<${tag}>${html}</${tag}>`;
		return html;
	};
	return byLink(all)
		.map(({ href, runs }) => {
			const html = runs.map(look).join('');
			return href === null ? html : `<a href=${quoted(href)}>${html}</a>`;
		})
		.join('');
}

export function writeHtml(blocks: readonly Block[]): string {
	return blocks
		.map((block) => {
			switch (block.kind) {
				case 'img': {
					const { src, alt, width, height } = block;
					return `<img src=${quoted(src)} alt=${quoted(alt)} width="${width}" height="${height}">`;
				}
				case 'ul':
				case 'ol': {
					const items = block.items.map((runs) => `<li>${writeRuns(runs)}</li>`).join('');
					return `<${block.kind}>${items}</${block.kind}>`;
				}
				default:
					return `<${block.kind}>${writeRuns(block.runs)}</${block.kind}>`;
			}
		})
		.join('');
}

const isImage = (block: Block) => block.kind === 'img';

/**
 * The same as plain text, for versions of the app from before there was any HTML. Links can't be
 * followed there, so their addresses are written out. Images are left out, unless there is nothing else.
 */
export function writeText(blocks: readonly Block[]): string {
	const plain = (all: readonly Run[]) =>
		byLink(all)
			.map(({ href, runs }) => {
				const text = runs.map((run) => run.text).join('');
				if (href === null) return text;
				const bare = (address: string) =>
					address.replace(/^(?:https?:\/\/|mailto:)/i, '').replace(/\/$/, '');
				return bare(text.trim()) === bare(href)
					? text
					: `${text} (${href.replace(/^mailto:/, '')})`;
			})
			.join('');
	const only = blocks.every(isImage);
	return blocks
		.flatMap((block) => {
			switch (block.kind) {
				case 'img':
					return only ? block.alt : [];
				case 'ul':
					return block.items.map((runs) => `• ${plain(runs)}`).join('\n');
				case 'ol':
					return block.items.map((runs, i) => `${i + 1}. ${plain(runs)}`).join('\n');
				default:
					return plain(block.runs);
			}
		})
		.join('\n\n');
}

/** How many letters someone has to read. */
export const lettersIn = (blocks: readonly Block[]): number =>
	blocks
		.flatMap((b) => (b.kind === 'img' ? [] : 'items' in b ? b.items.flat() : b.runs))
		.reduce((sum, run) => sum + run.text.length, 0);

/** Why these can't be shown to anyone, in words that end a sentence; null if they can. */
export function whyNot(blocks: readonly Block[]): string | null {
	const images = blocks.filter(isImage) as ImageBlock[];
	if (blocks.length === 0) return 'a text is needed';
	if (lettersIn(blocks) > MAX_ANNOUNCEMENT)
		return `the text has more than ${MAX_ANNOUNCEMENT} letters`;
	if (images.length > MAX_ANNOUNCEMENT_IMAGES)
		return `there are more than ${MAX_ANNOUNCEMENT_IMAGES} images`;
	if (images.some(({ alt }) => !alt)) return 'every image needs a description';
	if (images.some(({ alt }) => alt.length > MAX_IMAGE_TEXT))
		return `a description has more than ${MAX_IMAGE_TEXT} letters`;
	return null;
}

const IMAGE_ADDRESS = new RegExp(`^https?://[^/]+${ANNOUNCEMENT_IMAGES}([0-9a-f]{64})$`);

/** The hash that an image of ours is named by; null for any other address. */
export const imageAt = (src: string): string | null => IMAGE_ADDRESS.exec(src)?.[1] ?? null;
