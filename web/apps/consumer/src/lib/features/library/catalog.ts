import { traceKey } from '#lib/data/localTraces.ts';
import type { Career } from '#lib/data/account.ts';
import { preselectedCareerId } from '#lib/data/account.ts';
import { m } from '#lib/paraglide/messages.js';
import type { ExternalHref } from '#lib/ui/types.ts';
import { buildingReference, type Library, type Reservation, type ZoneColor } from './model.ts';

/*
 * What Affluences leaves out about the university's two libraries, as Android's catalogue has it:
 * the campus, the floor, the building on the map and the short name. A site it doesn't know keeps what Affluences says.
 */

export type LibraryCampus = 'milano' | 'monza';

interface KnownLibrary {
	id: string;
	/** For tight places: "Centrale". A proper name, the same in every language. */
	shortName: string;
	campus: LibraryCampus;
	floor: () => string;
	/** Its code on the campus map. */
	building: string;
}

const CENTRALE: KnownLibrary = {
	id: '4912615d-501b-4c4e-a2a7-ccaec81c5429',
	shortName: 'Centrale',
	campus: 'milano',
	floor: m.library_floor_second,
	building: 'U06'
};

const MEDICINA: KnownLibrary = {
	id: '455e0d1d-2236-4e49-8e76-f1b931b08974',
	shortName: 'Medicina',
	campus: 'monza',
	floor: m.library_floor_ground,
	building: 'U08'
};

const knownLibrary = (id: string) => [CENTRALE, MEDICINA].find((library) => library.id === id);

/** The degree programmes taught in Monza; every other one is in Milan. */
const MONZA_PROGRAMMES = [
	'medicina e chirurgia',
	'medicine and surgery',
	'odontoiatria e protesi dentaria',
	'fisioterapia',
	'igiene dentale',
	'infermieristica',
	'ostetricia',
	'tecniche di laboratorio biomedico',
	'tecniche di radiologia medica',
	'terapia della neuro e psicomotricita',
	'biotecnologie mediche',
	'scienze infermieristiche e ostetriche'
];

/** The words of a name in plain lower-case letters, each between spaces. */
function words(...texts: (string | null | undefined)[]): string {
	const plain = texts
		.filter(Boolean)
		.join(' ')
		.toLowerCase()
		.normalize('NFD')
		.replace(/\p{Mn}+/gu, '')
		.replace(/[^\p{L}\p{Nd}]+/gu, ' ')
		.trim();
	return plain && ` ${plain} `;
}

/** "Ed. U6 Agorà · II piano". */
export function buildingLine(library: Pick<Library, 'id' | 'place'>): string | null {
	return [library.place, knownLibrary(library.id)?.floor()].filter(Boolean).join(' · ') || null;
}

/** The library's building as the map looks it up. */
export function libraryBuilding(siteId: string, place: string | null): string | undefined {
	return knownLibrary(siteId)?.building ?? buildingReference(place);
}

/** The university's own page on its libraries, rather than the site root Affluences has. */
export function libraryWebsite(
	siteId: string,
	url: string | null | undefined
): { href: ExternalHref; label: string } | undefined {
	if (knownLibrary(siteId)) {
		return {
			href: 'https://www.biblio.unimib.it/it/chi-siamo/sedi-e-orari',
			label: 'biblio.unimib.it'
		};
	}
	if (!url || !/^https?:\/\//.test(url)) return undefined;
	return {
		href: url as ExternalHref,
		label: url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')
	};
}

/** The library of a booking, which names it but carries no site id. */
function bookedLibrary({ library, place }: Reservation): KnownLibrary | undefined {
	const text = words(library, place);
	if (/ (?:medicina|asclepio|u0?8) /.test(text)) return MEDICINA;
	return / (?:centrale|agora|u0?6) /.test(text) ? CENTRALE : undefined;
}

/** "Ed. U6 Agorà · II piano", of a booking's library. */
export function bookingPlace(reservation: Reservation): string | null {
	return (
		[reservation.place, bookedLibrary(reservation)?.floor()].filter(Boolean).join(' · ') || null
	);
}

export function bookingBuilding(reservation: Reservation): string | undefined {
	return bookedLibrary(reservation)?.building ?? buildingReference(reservation.place);
}

const SEAT_ZONES: Record<string, ZoneColor> = {
	R: 'red',
	G: 'yellow',
	V: 'green',
	L: 'lilac',
	B: 'blue',
	A: 'orange'
};

/** The zone of a booked seat: only the main library's seats carry it, as the letter of "R 42". */
export function bookingZone(reservation: Reservation): ZoneColor | undefined {
	if (bookedLibrary(reservation) !== CENTRALE) return undefined;
	const letter = /^([RGVLBA])(?:\s|\d|-|$)/i.exec(reservation.seatShort)?.[1];
	return letter ? SEAT_ZONES[letter.toUpperCase()] : undefined;
}

/** "Centrale" for "Biblioteca Centrale"; the whole name of a library the app doesn't know. */
export function compactLibraryName(reservation: Reservation): string {
	return bookedLibrary(reservation)?.shortName ?? reservation.library;
}

const storageKey = (accountId: string) => traceKey('library-last', accountId);

/** Remembers the library the student opened or booked last, whose campus then comes first. */
export function rememberLibrary(accountId: string, siteId: string): void {
	if (!knownLibrary(siteId)) return;
	try {
		localStorage.setItem(storageKey(accountId), siteId);
	} catch {
		// Without storage the degree programme decides.
	}
}

function lastLibrary(accountId: string): KnownLibrary | undefined {
	try {
		return knownLibrary(localStorage.getItem(storageKey(accountId)) ?? '');
	} catch {
		return undefined;
	}
}

/** The campus whose libraries come first: the last one used, else the degree programme's. */
export function preferredCampus(account: {
	id: string;
	careers: readonly Career[];
}): LibraryCampus | undefined {
	const last = lastLibrary(account.id);
	if (last) return last.campus;
	if (account.careers.length === 0) return undefined;
	const current = preselectedCareerId(account.careers);
	const programme = words(account.careers.find((career) => career.id === current)?.description);
	if (programme === '') return undefined;
	return MONZA_PROGRAMMES.some((name) => programme.includes(` ${name} `)) ? 'monza' : 'milano';
}

/** The campus's libraries first, the main one before the others. */
export function sortForCampus(
	libraries: readonly Library[],
	campus: LibraryCampus = 'milano'
): Library[] {
	const rank = (library: Library) =>
		(knownLibrary(library.id)?.campus === campus ? 0 : 2) + (library.id === CENTRALE.id ? 0 : 1);
	return [...libraries].sort((a, b) => rank(a) - rank(b));
}
