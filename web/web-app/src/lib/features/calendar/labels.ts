const BRACKETS = /\([^)]*\)|\[[^\]]*\]/g;
/** The apostrophe split turns "l'Ingegneria" into an article the stop words drop. */
const SEPARATORS = /[\s/'’–—-]+/;
const EDGE_PUNCTUATION = /^[.,;:·"«»]+|[.,;:·"«»]+$/g;
const ROMAN: Readonly<Record<string, string>> = {
	I: '1',
	II: '2',
	III: '3',
	IV: '4',
	V: '5',
	VI: '6',
	VII: '7',
	VIII: '8',
	IX: '9',
	X: '10'
};
const STOP_WORDS = new Set(
	(
		'il lo la i gli le l del dello della dei degli delle al allo alla ai agli alle dal dallo ' +
		'dalla dai dagli dalle nel nello nella nei negli nelle sul sullo sulla sui sugli sulle col ' +
		'coi di a ad da in con su per tra fra e ed o od un uno una che non of the and for on to an ' +
		'or by with'
	).split(' ')
);

/** A trailing number, Roman numeral (as digits) or short code such as "B2"; null for a word. */
function suffixOf(token: string): string | null {
	if (/^\d+$/.test(token)) return token;
	if (ROMAN[token]) return ROMAN[token];
	if (token.length >= 2 && token.length <= 4 && /\d/.test(token) && /\p{L}/u.test(token)) {
		return token.toUpperCase();
	}
	return null;
}

function titlePrefix(word: string): string {
	const prefix = word.slice(0, 4).toLowerCase();
	return prefix.charAt(0).toUpperCase() + prefix.slice(1);
}

/**
 * A 3–5 letter label for narrow cells, ported from Android: "Algoritmi e Strutture Dati" → "ASD",
 * "Analisi Matematica I" → "AM1", "Programmazione 1" → "Prog1", "Lingua Inglese B2" → "LIB2".
 * Null when the name yields nothing.
 */
export function shortLabelFor(name: string): string | null {
	const cleaned = name.replace(BRACKETS, ' ').trim();
	const tokens = cleaned
		.split(SEPARATORS)
		.map((token) => token.trim().replace(EDGE_PUNCTUATION, ''))
		.filter((token) => token !== '');
	if (tokens.length === 0) return null;

	const suffix = suffixOf(tokens[tokens.length - 1]);
	const body = suffix === null ? tokens : tokens.slice(0, -1);
	const content = body.filter((token) => !STOP_WORDS.has(token.toLowerCase()));
	if (content.length === 0) return suffix || titlePrefix(body[0] ?? tokens[tokens.length - 1]);
	if (content.length === 1) return titlePrefix(content[0]) + (suffix ?? '');
	return (
		content
			.slice(0, 5)
			.map((word) => word.charAt(0).toUpperCase())
			.join('') + (suffix ?? '')
	);
}
