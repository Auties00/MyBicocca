// What a PDF a browser printed holds, read without a PDF library: how many pages it has, and its text.
//
// unpdf (MIT, 3.1.1, on Mozilla's PDF.js) was held against this on 83 prints of 17 browsers (1 Jan 2027). It gives
// the same pages, and the same letters in 69 of them. In the 14 others, of Chrome and Edge 91 to 109, it loses what
// Skia drew in another shape and named beside it (`/ActualText`): the "fi" of "modificarlo" and the digits of the
// tables, up to 54 signs a print. Those browsers are among the oldest supported, so this stays. Where a print keeps its
// pages in another order than they are read (the quiz's review), this gives them in the file's order, unpdf in the reader's.
import { inflateSync } from 'node:zlib';

/** A page object's type, not the page tree's (`/Pages`). */
const PAGE = /\/Type\s*\/Page(?![A-Za-z0-9])/g;
/** A stream object's dictionary and where its data starts: `obj << … >> stream` and its line end. */
const STREAM = /\bobj\s*<<((?:(?!endobj|stream)[^])*)>>\s*stream\r?\n/g;

/**
 * The page objects of a PDF: in its plain text, and in its object streams (PDF 1.5 and later), where
 * a writer may keep them compressed, as cairo does (Firefox on Linux, before Skia's PDF).
 */
export function pdfPages(pdf: Buffer): number {
	const text = pdf.toString('latin1');
	let pages = text.match(PAGE)?.length ?? 0;
	for (const stream of text.matchAll(STREAM)) {
		const dictionary = stream[1];
		if (!/\/Type\s*\/ObjStm\b/.test(dictionary) || !/\/FlateDecode\b/.test(dictionary)) continue;
		const start = stream.index + stream[0].length;
		const end = text.indexOf('endstream', start);
		if (end < 0) continue;
		try {
			pages += inflateSync(pdf.subarray(start, end)).toString('latin1').match(PAGE)?.length ?? 0;
		} catch {
			// A stream that does not inflate holds no page this can read.
		}
	}
	return pages;
}

/** An object of a PDF: what is written before its data, and its data where it is a stream, unpacked. */
interface PdfObject {
	body: string;
	data?: string;
}

/** Every object of a PDF by its number, those kept in object streams too. */
function objects(pdf: Buffer): Map<number, PdfObject> {
	const text = pdf.toString('latin1');
	const all = new Map<number, PdfObject>();
	const packed: PdfObject[] = [];
	const starts = /(?:^|[\s>])(\d+)\s+\d+\s+obj\b/g;
	for (let start = starts.exec(text); start; start = starts.exec(text)) {
		const from = start.index + start[0].length;
		const ends = text.indexOf('endobj', from);
		const stream = /\bstream\r?\n/g;
		stream.lastIndex = from;
		const opens = stream.exec(text);
		if (!opens || (ends >= 0 && opens.index > ends)) {
			all.set(Number(start[1]), { body: text.slice(from, ends < 0 ? undefined : ends) });
			if (ends >= 0) starts.lastIndex = ends;
			continue;
		}
		const body = text.slice(from, opens.index);
		const at = opens.index + opens[0].length;
		// Its own length where it is written there: the data may hold any bytes, "endstream" among them.
		const length = /\/Length\s+(\d+)\b(?!\s+\d+\s+R)/.exec(body);
		const closes = text.indexOf('endstream', length ? at + Number(length[1]) : at);
		const end = closes < 0 ? text.length : closes;
		const object: PdfObject = { body };
		if (/\/FlateDecode\b/.test(body))
			try {
				object.data = inflateSync(pdf.subarray(at, end)).toString('latin1');
			} catch {
				// Data this cannot unpack (a font, a picture) holds no text it could read.
			}
		else if (!/\/Filter\b/.test(body)) object.data = text.slice(at, end);
		all.set(Number(start[1]), object);
		if (/\/Type\s*\/ObjStm\b/.test(body)) packed.push(object);
		starts.lastIndex = end;
	}
	for (const { body, data } of packed) {
		const first = Number(/\/First\s+(\d+)/.exec(body)?.[1]);
		if (!data || !first) continue;
		const numbers = data.slice(0, first).trim().split(/\s+/).map(Number);
		for (let i = 0; i < numbers.length; i += 2)
			all.set(numbers[i], { body: data.slice(first + numbers[i + 1], i + 3 < numbers.length ? first + numbers[i + 3] : undefined) });
	}
	return all;
}

/** The dictionary at a key, written there or in the object it refers to. */
function dictionary(all: Map<number, PdfObject>, body: string, key: string): string {
	const found = new RegExp(`/${key}\\s*(?:(\\d+)\\s+\\d+\\s+R|(?=<<))`).exec(body);
	if (!found) return '';
	if (found[1]) return all.get(Number(found[1]))?.body ?? '';
	const start = found.index + found[0].length;
	let depth = 0;
	for (const mark of body.slice(start).matchAll(/<<|>>/g)) {
		depth += mark[0] === '<<' ? 1 : -1;
		if (!depth) return body.slice(start, start + mark.index + 2);
	}
	return body.slice(start);
}

/** How a font's codes are read: how many bytes each has, and the text of each. */
interface Font {
	bytes: number;
	text: Map<number, string>;
	/** The codes of a font that says no text for them are letters by themselves. */
	plain: boolean;
}

const utf16 = (hex: string) => (hex.match(/.{4}/g) ?? [hex]).map((unit) => String.fromCharCode(parseInt(unit, 16))).join('');

/** A font by its object: its `ToUnicode` map (a CMap's `bfchar` and `bfrange`). */
function font(all: Map<number, PdfObject>, body: string): Font {
	const map = all.get(Number(/\/ToUnicode\s+(\d+)/.exec(body)?.[1]))?.data;
	const text = new Map<number, string>();
	const wide = /\/Subtype\s*\/Type0\b/.test(body);
	if (!map) return { bytes: wide ? 2 : 1, text, plain: !wide && !/\/Subtype\s*\/Type3\b/.test(body) };
	const code = /begincodespacerange\s*<([0-9a-f]+)>/i.exec(map)?.[1].length ?? 4;
	for (const [, list] of map.matchAll(/beginbfchar([^]*?)endbfchar/g))
		for (const [, from, to] of list.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]*)>/gi)) text.set(parseInt(from, 16), utf16(to));
	for (const [, list] of map.matchAll(/beginbfrange([^]*?)endbfrange/g))
		for (const [, from, to, first, each] of list.matchAll(/<([0-9a-f]+)>\s*<([0-9a-f]+)>\s*(?:<([0-9a-f]+)>|\[([^\]]*)\])/gi)) {
			const start = parseInt(from, 16);
			const many = Math.min(parseInt(to, 16) - start, 0xffff);
			if (each) [...each.matchAll(/<([0-9a-f]*)>/gi)].forEach(([, one], i) => text.set(start + i, utf16(one)));
			else {
				const base = utf16(first);
				const last = base.charCodeAt(base.length - 1);
				for (let i = 0; i <= many; i++) text.set(start + i, base.slice(0, -1) + String.fromCharCode(last + i));
			}
		}
	return { bytes: Math.max(1, code / 2), text, plain: false };
}

/** A text of a PDF's own (`/ActualText`): UTF-16 behind its mark, or a sign a byte. */
const ownText = (data: string) => (data.startsWith('\xfe\xff') ? utf16(Buffer.from(data.slice(2), 'latin1').toString('hex')) : data);

const ESCAPES: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };
/** What a content stream holds that counts for its text: strings, names, numbers and operators. */
const TOKENS = /\((?:\\[^]|[^\\()])*\)|<([0-9a-f\s]*)>|\/([^\s/<>[\]()]+)|[A-Za-z'"*]+|\[|\]/gi;

/** The bytes of a string of a content stream, `(…)` or `<…>`. */
function bytes(token: string): string {
	if (token.startsWith('<')) return (token.replace(/[<>\s]/g, '').match(/../g) ?? []).map((b) => String.fromCharCode(parseInt(b, 16))).join('');
	return token.slice(1, -1).replace(/\\([0-7]{1,3}|\r?\n|[^])/g, (_, what: string) =>
		/^[0-7]/.test(what) ? String.fromCharCode(parseInt(what, 8) & 0xff) : /[\r\n]/.test(what) ? '' : (ESCAPES[what] ?? what)
	);
}

/**
 * The text a PDF shows, page after page as its writer drew it, with no sign of where one piece ends and
 * the next begins; how many signs it shows whose text its fonts do not say; and whether cairo wrote it
 * (Firefox up to 157), which draws the letters of a variable font as shapes, but for its default weight.
 */
export function pdfText(pdf: Buffer): { text: string; unknown: number; shapes: boolean } {
	const all = objects(pdf);
	const fonts = new Map<number, Font>();
	let text = '';
	let unknown = 0;
	const read = (data: string, resources: string) => {
		const named = new Map([...dictionary(all, resources, 'Font').matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)].map((m) => [m[1], Number(m[2])]));
		let now: Font | undefined;
		let name = '';
		let strings: string[] = [];
		// The text a marked piece says it shows (Skia, of a ligature or a digit's other shape), up to its end.
		let own: string | undefined;
		let marks = 0;
		let within = 0;
		for (const [token, , given] of data.matchAll(TOKENS)) {
			if (given !== undefined) name = given;
			else if (token.startsWith('(') || token.startsWith('<')) {
				strings.push(bytes(token));
				if (name === 'ActualText') own = ownText(strings.at(-1)!);
				name = '';
			}
			else if (token === 'Tf') {
				const number = named.get(name);
				if (number !== undefined && !fonts.has(number)) fonts.set(number, font(all, all.get(number)?.body ?? ''));
				now = number === undefined ? undefined : fonts.get(number);
			} else if (token !== '[' && token !== ']') {
				if (token === 'BDC' || token === 'BMC') {
					marks++;
					if (own !== undefined && !within) {
						within = marks;
						text += own;
					}
					own = undefined;
				} else if (token === 'EMC') {
					if (marks === within) within = 0;
					marks--;
				} else if (!within && /^(Tj|TJ|'|")$/.test(token))
					for (const string of strings)
						for (let i = 0; i < string.length; i += now?.bytes ?? 1) {
							let code = 0;
							for (let j = 0; j < (now?.bytes ?? 1); j++) code = code * 256 + string.charCodeAt(i + j);
							const said = now?.text.get(code) ?? (now?.plain ? String.fromCharCode(code) : undefined);
							if (said === undefined) unknown++;
							else text += said;
						}
				strings = [];
			}
		}
	};
	for (const { body, data } of all.values()) {
		if (/\/Type\s*\/Page(?![A-Za-z0-9])/.test(body)) {
			let resources = dictionary(all, body, 'Resources');
			// Kept once for all pages, in the page tree.
			for (let up = body, i = 0; !resources && i < 10; i++) {
				up = all.get(Number(/\/Parent\s+(\d+)/.exec(up)?.[1]))?.body ?? '';
				resources = dictionary(all, up, 'Resources');
			}
			const contents = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(body)?.[1] ?? '';
			read([...contents.matchAll(/(\d+)\s+\d+\s+R/g)].map((m) => all.get(Number(m[1]))?.data ?? '').join('\n'), resources);
		} else if (data && /\/Subtype\s*\/Form\b/.test(body)) read(data, dictionary(all, body, 'Resources'));
	}
	return { text, unknown, shapes: [...all.values()].some(({ body }) => /\/Producer\s*\(cairo\b/.test(body)) };
}

/** As a page's words are looked for in a print: a word's case is the page's style, and it may go on in the next line. */
const joined = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** Whether a print holds a text of the page, whole. */
export const printHolds = (text: string, print: string) => joined(print).includes(joined(text));

/** Which of the page's words (four letters or more, each once) a print holds, and which it does not. */
export function printedWords(page: readonly string[], print: string): { held: string[]; lost: string[] } {
	const all = joined(print);
	const words = new Set(page.flatMap((text) => text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []));
	const held = [...words].filter((word) => all.includes(word));
	return { held, lost: [...words].filter((word) => !held.includes(word)) };
}

/** How many of a page's lowest texts its print must hold, and by how many of its first letters each is looked for: on paper it may be cut short. */
const LOWEST = 3;
const LETTERS = 16;

/**
 * Which of the page's lowest texts its print lacks, with how often each stands on the page and in the
 * print: the rows of a list say the same, and a print that ends too soon holds only the first of them.
 */
export function lostAtTheEnd(page: readonly { text: string; bottom: number }[], print: string): { text: string; page: number; print: number }[] {
	const starts = page.map(({ text, bottom }) => ({ text, bottom, start: joined(text).slice(0, LETTERS) })).filter(({ start }) => start.length >= 4);
	const printed = joined(print);
	return starts
		.sort((a, b) => b.bottom - a.bottom)
		.slice(0, LOWEST)
		.filter(({ start }, i, all) => all.findIndex((other) => other.start === start) === i)
		.map(({ text, start }) => ({ text, page: starts.filter((other) => other.start === start).length, print: printed.split(start).length - 1 }))
		.filter((each) => each.print < each.page);
}
