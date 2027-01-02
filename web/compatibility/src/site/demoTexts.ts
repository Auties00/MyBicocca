// Node side: the texts the demo's university answers with (course names, a teacher's words, the dishes),
// read from the demo's own files so that they cannot drift: what a page that shows its data holds, and
// neither a message of the interface nor the student's name and careers do.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { transform } from 'esbuild';
import { APP_DIR } from '../config/app.ts';
import { catalogue, texts } from './strings.ts';

/** Shorter texts are codes and marks ("GET", "it", "30L") that could stand anywhere. */
const LEAST = 5;

/** As two texts are compared: the app gives Esse3's capitals their case, and a page breaks its lines as it likes. */
export const plain = (text: string) =>
	text
		.normalize('NFKC')
		.replace(/<[^>]*>/g, ' ')
		.replace(/&\w+;/g, ' ')
		.replace(/[\u00ad\u200b]/g, '')
		.replace(/['\u2019]/g, "'")
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase();

/** A string or a template of plain JavaScript, comments and patterns passed over. */
const LITERAL = /\/\/[^\n]*|\/\*[^]*?\*\/|"((?:\\[^]|[^"\\\n])*)"|'((?:\\[^]|[^'\\\n])*)'|`((?:\\[^]|[^`\\])*)`/g;

/** A literal's text: its line breaks as spaces, its characters by number, the rest as it stands. */
const unescaped = (literal: string) =>
	literal.replace(/\\(?:u([0-9a-f]{4})|x([0-9a-f]{2})|([^]))/gi, (_, four?: string, two?: string, one?: string) =>
		one === undefined ? String.fromCharCode(parseInt(four ?? two!, 16)) : /[nrt\n]/.test(one) ? ' ' : one
	);

/** The strings of a source file: each literal, and a template's fixed parts. */
async function literals(source: string): Promise<string[]> {
	const { code } = await transform(source, { loader: 'ts', charset: 'utf8' });
	const found: string[] = [];
	for (const [, double, single, template] of code.matchAll(LITERAL)) {
		if (template !== undefined) found.push(...template.split(/\$\{[^}]*\}/).map(unescaped));
		else if (double !== undefined || single !== undefined) found.push(unescaped(double ?? single));
	}
	return found;
}

/**
 * The signed-in student's own texts: name, address, careers. They come with the sign-in and stand on every
 * page of Esse3's, one whose own request failed too: "Informatica" over "Riprova" is no data of the page's.
 */
async function student(demo: string): Promise<string[]> {
	const persona = /export const DemoStudent = \{[^]*?\n\} as const;/.exec((await readFile(join(demo, 'persona.ts'), 'utf8')).replaceAll('\r\n', '\n'))?.[0];
	if (!persona) throw Error('No DemoStudent in the demo\u2019s persona.ts');
	return literals(persona);
}

/** Every text in a JSON file. */
const values = (json: unknown): string[] =>
	typeof json === 'string' ? [json] : json !== null && typeof json === 'object' ? Object.values(json).flatMap(values) : [];

async function read(): Promise<string[]> {
	const lib = join(APP_DIR, 'src/lib');
	const files = [
		...(await readdir(join(lib, 'demo'), { recursive: true })).map((file) => join(lib, 'demo', file)),
		...(await readdir(join(lib, 'features'), { recursive: true })).filter((file) => /(^|[\\/])demo[^\\/]*\.ts$/.test(file)).map((file) => join(lib, 'features', file))
	].filter((file) => /\.(ts|json)$/.test(file) && !/\.test\.ts$/.test(file));
	const all: string[] = [];
	for (const file of files) {
		const source = await readFile(file, 'utf8');
		all.push(...(file.endsWith('.json') ? values(JSON.parse(source)) : await literals(source)));
	}
	// What the interface says too, or what is the student's on every page, is no sign of a page's data.
	const own = [...Object.values(await catalogue('it')).flatMap(texts), ...(await student(join(lib, 'demo')))].map(plain).join('\n');
	const found = new Set(all.map(plain).filter((text) => text.length >= LEAST && /\p{L}{3}/u.test(text) && !/^[\w./:?=&%#-]*[/_=?#][\w./:?=&%#-]*$/.test(text) && !own.includes(text)));
	return [...found].sort();
}

let once: Promise<string[]> | undefined;
/** The demo's own texts, as `plain` gives them. */
export const demoTexts = () => (once ??= read());

/** The texts of the demo a page's texts hold: `known`, from `demoTexts`. */
export function fromTheDemo(page: readonly string[], known: readonly string[]): string[] {
	const all = page.map(plain).join('\n');
	return known.filter((text) => all.includes(text));
}
