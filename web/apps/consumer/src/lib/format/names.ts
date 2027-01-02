/** Articles, prepositions and conjunctions that stay lowercase unless they open the title. */
const MINOR = new Set(
	[
		'di a da in con su per tra fra e ed o od',
		'il lo la i gli le un uno una',
		'del dello della dei degli delle',
		'al allo alla ai agli alle',
		'dal dallo dalla dai dagli dalle',
		'nel nello nella nei negli nelle',
		'sul sullo sulla sui sugli sulle'
	].flatMap((words) => words.split(' '))
);

/** A roman numeral up to 49 of more than one letter: single letters are ordinary words ("i", "e"). */
const ROMAN = /^(?=..)(?:xl|x{0,3})(?:ix|iv|v?i{0,3})$/i;

/** Elided articles and prepositions before an apostrophe: "l'Informatica", "dell'Ambiente". */
const ELIDED = new Set(['l', 'un', 'd', 'dell', 'all', 'dall', 'nell', 'sull']);

const ACCENTED: Record<string, string> = { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù' };

/** The first character in upper case, the rest as written: "lunedì 2" → "Lunedì 2". */
export function capitalize(text: string): string {
	return text.charAt(0).toLocaleUpperCase('it-IT') + text.slice(1);
}

/** A word's first letter in upper case, past any leading punctuation: "(a)" → "(A)". */
function capitalizeWord(word: string): string {
	const index = word.search(/\p{L}/u);
	if (index < 0) return word;
	return word.slice(0, index) + capitalize(word.slice(index));
}

/** Whether `word`, lower-cased, stands for a roman numeral at that place. */
const isRoman = (word: string, first: boolean, last: boolean) =>
	ROMAN.test(word) || (last && !first && /^[ivx]$/.test(word));

/** `beforeWord`: another word follows, as after an article, a preposition or a conjunction. */
function caseWord(word: string, first: boolean, beforeWord: boolean): string {
	const elision = /^(\p{L}+)['’](.+)$/u.exec(word);
	if (elision && ELIDED.has(elision[1])) {
		const article = first ? capitalizeWord(elision[1]) : elision[1];
		return `${article}'${capitalizeWord(elision[2])}`;
	}
	// A lone letter that no word follows is a name: "Fisica I", "Turno E (mattina)".
	if (!first && MINOR.has(word) && (beforeWord || word.length > 1)) return word;
	return capitalizeWord(word);
}

/**
 * A person's name as Esse3 stores it ("MARIA D'ANGELO-ROSSI"), capitalized part by part
 * ("Maria D'Angelo-Rossi"): unlike titles, names keep every word, particle and elision capital.
 */
export function personName(text: string): string {
	return text
		.trim()
		.toLocaleLowerCase('it-IT')
		.replace(
			/(^|[\s'’-])(\p{L})/gu,
			(_, before: string, letter: string) => before + letter.toLocaleUpperCase('it-IT')
		);
}

/** Esse3's final apostrophe turned back into an accent; one that closes a quote stays. */
const accented = (word: string) =>
	/^['’‘]/.test(word)
		? word
		: word.replace(/([aeiou])['’]$/u, (_, vowel: string) => ACCENTED[vowel]);

/** Lower-case words, their accents as people write them. */
function lowerWords(text: string): string[] {
	return text
		.toLocaleLowerCase('it-IT')
		.trim()
		.split(/\s+/)
		.filter((word) => word !== '')
		.map(accented);
}

/** A word in capitals in small letters, but for roman numerals and for letters that name something ("E-O"). */
const lowered = (word: string) =>
	accented(
		word.replace(/\p{L}+/gu, (letters, at: number) =>
			ROMAN.test(letters) || (letters.length === 1 && /[-/]/.test(word.charAt(at - 1)))
				? letters
				: letters.toLocaleLowerCase('it-IT')
		)
	);

/**
 * A name typed in small letters: most of its letters are, and it doesn't open with a word in capitals,
 * after an article or not ("L'INFORMATICA nella scuola").
 */
const isSmall = (text: string) =>
	!/^[^\p{L}]*(?:\p{Lu}{1,3}['’\s]+)*\p{Lu}{4}/u.test(text) &&
	text.replace(/\P{Ll}/gu, '').length >= text.replace(/\P{Lu}/gu, '').length;

/**
 * For each word, whether it stands in a part of the name (between brackets, colons or dashes) of two
 * words or more, all in capitals: written so for no other reason than that Esse3 does.
 */
function inCapitals(words: readonly string[]): boolean[] {
	const parts: string[][] = [[]];
	const part = words.map((word) => {
		if (word.startsWith('(')) parts.push([]);
		const at = parts.length - 1;
		if (/[\p{L}\p{N}]/u.test(word)) parts[at].push(word);
		if (/^[-–—]+$|[:)]$/.test(word)) parts.push([]);
		return at;
	});
	return part.map((at) => parts[at].length > 1 && !/\p{Ll}/u.test(parts[at].join('')));
}

/**
 * An Esse3 name, which comes in capitals ("ALGORITMI E STRUTTURE DATI"), in Italian title case
 * ("Algoritmi e Strutture Dati"). Esse3 writes final accents as an apostrophe
 * ("AFFIDABILITA'"), which becomes the accented vowel.
 *
 * What someone typed in small letters stays so, and so do capitals that say something: a word of a
 * name otherwise in small letters ("Programmazione in MATLAB"), a short one alone in brackets
 * ("(AI)"), a roman numeral, the letter of a group ("Turno E").
 */
export function italianTitleCase(text: string): string {
	const words = text.split(/\s+/).filter((word) => word !== '');
	const small = isSmall(text);
	const capitals = inCapitals(words);
	return words
		.map((word, index) => {
			const first = index === 0;
			if (/^\(\p{Lu}{1,3}\)\p{P}?$/u.test(word)) return word;
			if (!/\p{Lu}/u.test(word)) return first ? capitalizeWord(accented(word)) : accented(word);
			if (small && !capitals[index]) return word;
			// "ALGORITMI-compitino": the part in capitals alone.
			if (/\p{Ll}/u.test(word))
				return word.replace(/\p{L}{2,}/gu, (part) =>
					/\p{Ll}/u.test(part) || ROMAN.test(part)
						? part
						: capitalize(part.toLocaleLowerCase('it-IT'))
				);
			const beforeWord = /^['’"“«]?[\p{L}\p{N}]/u.test(words[index + 1] ?? '');
			return caseWord(lowered(word), first, beforeWord);
		})
		.join(' ');
}

/** A programme name as the app shows it: "INFORMATICA" becomes "Informatica", mixed case stays. */
export function careerTitle(career: { description: string }): string {
	return /\p{Ll}/u.test(career.description)
		? career.description
		: italianTitleCase(career.description);
}

/**
 * A short label in sentence case: one in capitals ("II APPELLO") is lowered but for its roman
 * numerals ("II appello"); one a person typed in mixed case ("compitino") only gets a capital.
 */
export function sentenceCase(text: string): string {
	const trimmed = text.trim().replace(/\s+/g, ' ');
	if (/\p{Ll}/u.test(trimmed)) return capitalizeWord(trimmed);
	const words = lowerWords(trimmed);
	return capitalizeWord(
		words
			.map((word, index) =>
				isRoman(word, index === 0, index === words.length - 1)
					? word.toLocaleUpperCase('it-IT')
					: word
			)
			.join(' ')
	);
}
