import { traceKey } from '#lib/data/localTraces.ts';
import { MENSA_PLACES, type MensaPlace } from './model.ts';

export interface PlaceAndMenu {
	place: MensaPlace['id'];
	menu: number;
}

const storageKey = (accountId: string) => traceKey('mensa-place', accountId);

/** Remembers where the student chose to eat, whose menu the page then opens with. */
export function rememberPlace(accountId: string, { place, menu }: PlaceAndMenu): void {
	try {
		localStorage.setItem(storageKey(accountId), `${place} ${menu}`);
	} catch {
		// Without storage the page opens with the U12 canteen.
	}
}

/** The place and the menu chosen last, if that place still has that menu. */
export function lastPlace(accountId: string): PlaceAndMenu | undefined {
	try {
		const [id, menu] = (localStorage.getItem(storageKey(accountId)) ?? '').split(' ');
		const place = MENSA_PLACES.find((one) => one.id === id && one.menuIds.includes(Number(menu)));
		return place && { place: place.id, menu: Number(menu) };
	} catch {
		return undefined;
	}
}
