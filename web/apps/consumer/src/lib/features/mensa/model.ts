import type {
	CompassAllergen,
	CompassDayMealType,
	CompassDayMenu,
	CompassMenuDish,
	CompassTakeawayMealType,
	CompassTakeawayReservation,
	CompassTakeawayService
} from '@mybicocca/data-api/compass';

export type PlaceId = 'canteen-u12' | 'canteen-u6' | 'bar-u3' | 'bar-u6' | 'bar-u12';

export interface MensaPlace {
	id: PlaceId;
	label: string;
	building: string;
	isCanteen: boolean;
	menuIds: number[];
	lunchOnly: boolean;
}

export const MENSA_PLACES: readonly MensaPlace[] = [
	{
		id: 'canteen-u12',
		label: 'Mensa U12',
		building: 'U12',
		isCanteen: true,
		menuIds: [400, 598],
		lunchOnly: false
	},
	{
		id: 'canteen-u6',
		label: 'Mensa U6',
		building: 'U6',
		isCanteen: true,
		menuIds: [400, 598],
		lunchOnly: true
	},
	{
		id: 'bar-u3',
		label: 'Bar U3',
		building: 'U3',
		isCanteen: false,
		menuIds: [701],
		lunchOnly: true
	},
	{
		id: 'bar-u6',
		label: 'Bar U6',
		building: 'U6',
		isCanteen: false,
		menuIds: [712],
		lunchOnly: true
	},
	{
		id: 'bar-u12',
		label: 'Bar U12',
		building: 'U12',
		isCanteen: false,
		menuIds: [709],
		lunchOnly: true
	}
];

export const MENSA_MAX_CART_QUANTITY = 20;

export type MensaMenuKind = 'canteen' | 'gluten_free' | 'bar';

export function resolveMenuKind(menuId: number | undefined, rawName = ''): MensaMenuKind {
	const lower = rawName.toLowerCase();
	if (menuId === 598 || lower.includes('glutine')) return 'gluten_free';
	if (menuId === 701 || menuId === 709 || menuId === 712 || lower.includes('complementare')) {
		return 'bar';
	}
	return 'canteen';
}

/** Canteen and gluten-free menus accept at most one dish per course; campus bars allow multiples. */
export function isOnePerCourse(menuId: number | undefined, rawName = ''): boolean {
	return resolveMenuKind(menuId, rawName) !== 'bar';
}

export type DishAvailability =
	{ kind: 'orderable' } | { kind: 'only_at'; building: string } | { kind: 'not_for_takeaway' };

const ONLY_AT_NOTE = /\(\s*solo\s+in\s+mensa\s+([^)]+?)\s*\)/i;

/** Building restriction extracted from notes like `(SOLO IN MENSA U12)` or `(solo in mensa U6-1)`. */
export function mensaDishOnlyAt(name: string): string | null {
	return ONLY_AT_NOTE.exec(name)?.[1]?.trim().toUpperCase() ?? null;
}

/** Dish title without Compass's inline `(solo in mensa ...)` building note. */
export function stripDishPlaceNote(name: string): string {
	return name
		.replace(ONLY_AT_NOTE, '')
		.replace(/\s{2,}/g, ' ')
		.trim();
}

function refusesCourseForKind(kind: MensaMenuKind, courseName: string): boolean {
	const course = courseName.trim().toLowerCase();
	if (kind === 'canteen') return course.startsWith('pizz');
	if (kind === 'gluten_free') {
		return (
			course.startsWith('piatto unico') ||
			course.startsWith('insalaton') ||
			course.startsWith('dessert') ||
			course.startsWith('pane')
		);
	}
	return false;
}

/** Whether a dish can go into a takeaway order from the selected menu and building. */
export function dishAvailabilityAt(
	dishName: string,
	courseName: string | undefined,
	menuId: number | undefined,
	menuName: string | undefined,
	place: MensaPlace | undefined
): DishAvailability {
	const onlyAt = mensaDishOnlyAt(dishName);
	if (onlyAt && place && onlyAt.split('-')[0] !== place.building.toUpperCase()) {
		return { kind: 'only_at', building: onlyAt };
	}
	if (
		menuId !== undefined &&
		courseName &&
		refusesCourseForKind(resolveMenuKind(menuId, menuName), courseName)
	) {
		return { kind: 'not_for_takeaway' };
	}
	return { kind: 'orderable' };
}

export interface PickupLocationOption {
	id: number;
	name: string;
	groupName: string;
}

export function allPickupLocations(
	service: CompassTakeawayService | undefined
): PickupLocationOption[] {
	if (!service || service.locationDelivery?.enabled === false) return [];
	return (service.locationDelivery?.groups ?? []).flatMap((group) =>
		group.locations.map((loc) => ({
			id: loc.id,
			name: loc.name,
			groupName: group.name
		}))
	);
}

/** Matches a takeaway service's pickup location to the user's selected campus building. */
export function pickupLocationForPlace(
	service: CompassTakeawayService | undefined,
	place: MensaPlace | undefined
): PickupLocationOption | undefined {
	const locations = allPickupLocations(service);
	if (!locations.length) return undefined;
	if (!place) return locations[0];
	const buildingPattern = new RegExp(`\\b${place.building}\\b`, 'i');
	return locations.find((loc) => buildingPattern.test(loc.name)) ?? locations[0];
}

export function isPickupLunchOnly(location: PickupLocationOption | undefined): boolean {
	return Boolean(location && /solo pranzo/i.test(location.name));
}

export type OrderAvailability =
	| { kind: 'signed_out' }
	| { kind: 'checking' }
	| { kind: 'services_error' }
	| { kind: 'already_booked'; reservation: CompassTakeawayReservation }
	| { kind: 'unavailable' }
	| { kind: 'available'; service: CompassTakeawayService; meal: CompassTakeawayMealType };

function normalizeText(value: string | null | undefined): string {
	return (value ?? '').trim().toLowerCase();
}

export function isUpcomingReservation(
	order: CompassTakeawayReservation,
	todayDateKey: string,
	parseDate: (raw: string | null | undefined) => Date | undefined,
	formatDateKey: (date: Date | undefined) => string
): boolean {
	const active = Boolean(order.status?.active || order.status?.deletable);
	if (!active || order.status?.provided) return false;
	const orderKey = formatDateKey(parseDate(order.date));
	if (!orderKey) return true;
	return orderKey >= todayDateKey;
}

export function partitionReservations(
	orders: readonly CompassTakeawayReservation[],
	todayDateKey: string,
	parseDate: (raw: string | null | undefined) => Date | undefined,
	formatDateKey: (date: Date | undefined) => string
): {
	active: CompassTakeawayReservation[];
	history: CompassTakeawayReservation[];
} {
	const active: CompassTakeawayReservation[] = [];
	const history: CompassTakeawayReservation[] = [];
	for (const order of orders) {
		if (isUpcomingReservation(order, todayDateKey, parseDate, formatDateKey)) {
			active.push(order);
		} else {
			history.push(order);
		}
	}
	const timeOf = (order: CompassTakeawayReservation) =>
		parseDate(order.date)?.getTime() ?? Number.MAX_SAFE_INTEGER;
	active.sort((a, b) => timeOf(a) - timeOf(b));
	history.sort((a, b) => timeOf(b) - timeOf(a));
	return { active, history };
}

/** Value encoded into the scannable till barcode (matches Android `P-{id}`). */
export function reservationBarcodeValue(
	order: Pick<CompassTakeawayReservation, 'id' | 'code'>
): string {
	if (order.id > 0) return `P-${order.id}`;
	return order.code?.trim() || `P-${order.id}`;
}

/** Only live uncollected reservations can present a valid till pickup barcode. */
export function canShowReservationBarcode(
	order: Pick<CompassTakeawayReservation, 'status'>
): boolean {
	return Boolean((order.status?.active || order.status?.deletable) && !order.status?.provided);
}

export const MENSA_PASSWORD_SPECIALS = '!*(),.?';
export type MensaPasswordRule = 'length' | 'case' | 'digit' | 'special' | 'allowed';

const ALLOWED_PASSWORD_CHARS = /^[A-Za-z0-9_\s!*(),.?]*$/;

/** Mirrors Android `MensaPasswordRule.broken`: rules `password` still breaks for Compass sign-up. */
export function passwordRuleViolations(password: string): MensaPasswordRule[] {
	const broken: MensaPasswordRule[] = [];
	if (password.length < 8) broken.push('length');
	if (!(/[a-z]/.test(password) && /[A-Z]/.test(password))) broken.push('case');
	if (!/\d/.test(password)) broken.push('digit');
	if (![...password].some((ch) => MENSA_PASSWORD_SPECIALS.includes(ch))) broken.push('special');
	if (!ALLOWED_PASSWORD_CHARS.test(password)) broken.push('allowed');
	return broken;
}

export function resolveOrderAvailability(input: {
	hasAccount: boolean;
	servicesLoading: boolean;
	servicesError: boolean;
	services: readonly CompassTakeawayService[] | undefined;
	reservations: readonly CompassTakeawayReservation[] | undefined;
	place: MensaPlace | undefined;
	menuId: number | undefined;
	dateKey: string;
	mealId: number | undefined;
	mealName: string | undefined;
	parseDate: (raw: string | null | undefined) => Date | undefined;
	formatDateKey: (date: Date | undefined) => string;
}): OrderAvailability {
	if (!input.hasAccount) return { kind: 'signed_out' };
	if (input.servicesError && !input.services) return { kind: 'services_error' };
	if (input.servicesLoading || !input.services) return { kind: 'checking' };

	if (input.dateKey && input.reservations?.length) {
		const normalizedMeal = normalizeText(input.mealName);
		const booked = input.reservations.find((order) => {
			const live =
				Boolean(order.status?.active || order.status?.deletable) && !order.status?.provided;
			if (!live) return false;
			if (input.formatDateKey(input.parseDate(order.date)) !== input.dateKey) return false;
			if (order.mealType?.id !== undefined && order.mealType.id === input.mealId) return true;
			return Boolean(normalizedMeal && normalizeText(order.mealType?.name) === normalizedMeal);
		});
		if (booked) return { kind: 'already_booked', reservation: booked };
	}

	const service = input.services.find((candidate) => candidate.menu?.id === input.menuId);
	if (!service || !input.dateKey || input.mealId === undefined) return { kind: 'unavailable' };

	const dayEntry = Object.entries(service.mealTypes).find(
		([key]) => input.formatDateKey(input.parseDate(key)) === input.dateKey
	)?.[1];
	if (!dayEntry?.length) return { kind: 'unavailable' };

	const pickup = pickupLocationForPlace(service, input.place);
	const lunchOnly = Boolean(input.place?.lunchOnly || isPickupLunchOnly(pickup));
	const offeredMeals = lunchOnly ? [dayEntry[0]] : dayEntry;
	const meal = offeredMeals.find((candidate) => candidate.id === input.mealId);
	if (!meal) return { kind: 'unavailable' };

	const hasBookableSlot = meal.turns.some((group) => group.data.some((slot) => slot.bookable));
	if (!hasBookableSlot) return { kind: 'unavailable' };

	return { kind: 'available', service, meal };
}

/**
 * Returns selected dishes strictly for the active meal, deduplicated by `dish.id` so a dish shared
 * across Lunch and Dinner (or duplicated inside courses) never triggers duplicate-key crashes.
 */
export function selectedCartDishes(
	meal: CompassDayMealType | undefined,
	cart: Readonly<Record<number, number>>
): CompassMenuDish[] {
	if (!meal) return [];
	const seen = new Set<number>();
	const result: CompassMenuDish[] = [];
	for (const course of meal.dishTypes) {
		for (const dish of course.dishes) {
			if ((cart[dish.id] ?? 0) > 0 && !seen.has(dish.id)) {
				seen.add(dish.id);
				result.push(dish);
			}
		}
	}
	return result;
}

/** Visible meals for a day constrained by the place/pickup lunch-only setting. */
export function mealsForPlace(
	day: CompassDayMenu | undefined,
	place: MensaPlace | undefined,
	pickup: PickupLocationOption | undefined
): CompassDayMealType[] {
	const meals = day?.mealTypes ?? [];
	if (!meals.length) return [];
	if (!place?.lunchOnly && !isPickupLunchOnly(pickup)) return meals;
	const firstOrder = Math.min(...meals.map((meal) => meal.order ?? 0));
	return meals.filter((meal) => (meal.order ?? 0) === firstOrder);
}

/** Updates cart quantities, enforcing one-dish-per-course swaps on canteen menus. */
export function updateCartDish(
	cart: Readonly<Record<number, number>>,
	dishId: number,
	delta: number,
	options: {
		onePerCourse: boolean;
		meal: CompassDayMealType | undefined;
	}
): Record<number, number> {
	const next = { ...cart };
	if (options.onePerCourse && delta > 0) {
		const course = options.meal?.dishTypes.find((c) => c.dishes.some((d) => d.id === dishId));
		if (course) {
			for (const candidate of course.dishes) {
				if (candidate.id !== dishId) delete next[candidate.id];
			}
		}
		next[dishId] = 1;
		return next;
	}
	const count = (next[dishId] ?? 0) + delta;
	if (count <= 0) delete next[dishId];
	else next[dishId] = Math.min(count, options.onePerCourse ? 1 : MENSA_MAX_CART_QUANTITY);
	return next;
}

/** Completes bare Bicocca usernames (`l.lupi3` -> `l.lupi3@campus.unimib.it`), keeping full emails as typed. */
export function asMensaLoginEmail(raw: string): string {
	const trimmed = raw.trim();
	if (!trimmed || trimmed.includes('@')) return trimmed;
	return `${trimmed}@campus.unimib.it`;
}

const KNOWN_GLUTEN_ALLERGEN_IDS = new Set([37, 46, 47, 48, 49, 50]);

/** Whether the user selected any gluten/cereal allergen (suggesting menu 598 Senza glutine). */
export function avoidsGluten(
	selectedIds: readonly number[],
	allergens: readonly CompassAllergen[] = []
): boolean {
	if (!selectedIds.length) return false;
	const glutenIds = new Set(KNOWN_GLUTEN_ALLERGEN_IDS);
	for (const allergen of allergens) {
		if (allergen.name.toLowerCase().includes('glutine')) glutenIds.add(allergen.id);
	}
	return selectedIds.some((id) => glutenIds.has(id));
}

/** Current hour (0–23) in Europe/Rome wall clock time. */
export function romeHour(now = new Date()): number {
	const hourPart = new Intl.DateTimeFormat('en-GB', {
		timeZone: 'Europe/Rome',
		hour: '2-digit',
		hour12: false
	})
		.formatToParts(now)
		.find((part) => part.type === 'hour')?.value;
	return Number(hourPart ?? now.getHours()) % 24;
}

/** First scheduled day `>= todayDateKey`, falling back to the last available day if all are in the past. */
export function pickBestDateKey(
	days: ReadonlyArray<Pick<CompassDayMenu, 'date'>>,
	todayDateKey: string,
	parseDate: (raw: string | null | undefined) => Date | undefined,
	formatDateKey: (date: Date | undefined) => string
): string {
	const keys = days.map((day) => formatDateKey(parseDate(day.date))).filter(Boolean);
	if (!keys.length) return '';
	return keys.find((key) => key >= todayDateKey) ?? keys[keys.length - 1];
}

/** Picks Dinner when `hour >= 15` and multiple meals exist, otherwise the first meal (Lunch). */
export function pickDefaultMealId(
	meals: ReadonlyArray<Pick<CompassDayMealType, 'id'>>,
	hour: number
): number | undefined {
	if (!meals.length) return undefined;
	if (meals.length > 1 && hour >= 15) return meals[meals.length - 1].id;
	return meals[0].id;
}

/** Compass publishes "Contiene ingredienti surgelati/congelati" (id 19) inside allergens; exclude it. */
export function isFrozenNotice(
	allergen: Pick<CompassAllergen, 'id' | 'name' | 'shortName'>
): boolean {
	if (allergen.id === 19) return true;
	const combined = `${allergen.name} ${allergen.shortName ?? ''}`.toLowerCase();
	return combined.includes('surgelat') || combined.includes('congelat');
}

export function allergenKind(
	allergen: Pick<CompassAllergen, 'id' | 'type' | 'name'>
): 'allergen' | 'content' {
	if (allergen.id === 18) return 'content';
	if ((allergen.type ?? '').toLowerCase().includes('contenut')) return 'content';
	return 'allergen';
}

const HTML_ENTITIES: Record<string, string> = {
	amp: '&',
	lt: '<',
	gt: '>',
	quot: '"',
	apos: "'",
	nbsp: ' ',
	agrave: 'à',
	egrave: 'è',
	eacute: 'é',
	igrave: 'ì',
	ograve: 'ò',
	ugrave: 'ù',
	Agrave: 'À',
	Egrave: 'È',
	deg: '°',
	euro: '€'
};

function decodeHtmlEntities(text: string): string {
	if (!text.includes('&')) return text;
	return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, body: string) => {
		if (body.startsWith('#x')) {
			const code = Number.parseInt(body.slice(2), 16);
			return Number.isNaN(code) ? full : String.fromCodePoint(code);
		}
		if (body.startsWith('#')) {
			const code = Number.parseInt(body.slice(1), 10);
			return Number.isNaN(code) ? full : String.fromCodePoint(code);
		}
		return HTML_ENTITIES[body] ?? full;
	});
}

/**
 * Strips Compass's simple HTML formatting tags (`<p>`, `<strong>`, `<br>`, `<span>`) while
 * keeping bare comparison operators like `>10 mg/l` intact.
 */
export function plainMensaHtml(raw: string | null | undefined): string {
	if (!raw) return '';
	const withoutTags = raw.replace(/<\/?[a-zA-Z][a-zA-Z0-9]*[^>]*\/?>/g, ' ');
	return decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim();
}

export function cleanAllergenLabel(raw: string): string {
	const plain = plainMensaHtml(raw)
		.replace(/^contiene\s+/i, '')
		.trim();
	if (!plain) return '';
	return plain.charAt(0).toUpperCase() + plain.slice(1);
}

const GENERIC_DESCRIPTION_FRAGMENTS = ['inostrichefnellelaborarelericette', 'prodottopronto'];

/** Returns clean text when a dish has an actual description, hiding Compass's generic HACCP boilerplate. */
export function cleanDishDescription(raw: string | null | undefined): string | null {
	const plain = plainMensaHtml(raw);
	if (!plain) return null;
	const normalized = plain.toLowerCase().replace(/[^a-z0-9]/g, '');
	if (!normalized || GENERIC_DESCRIPTION_FRAGMENTS.some((frag) => normalized.includes(frag))) {
		return null;
	}
	return plain;
}

/** Major-allergen hiding keeps trace-only and frozen-notice dishes visible. */
export function shouldHideDishForAllergens(
	dish: Pick<CompassMenuDish, 'majorAllergens'>,
	selectedAllergenIds: readonly number[],
	hideMatchingDishes: boolean
): boolean {
	if (!hideMatchingDishes || !selectedAllergenIds.length) return false;
	const selected = new Set(selectedAllergenIds);
	return (dish.majorAllergens ?? []).some((item) => !isFrozenNotice(item) && selected.has(item.id));
}

export function normalizedForSearch(raw: string): string {
	return raw
		.toLocaleLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.trim();
}

export const COURSE_ORDER = [1, 2, 14, 17, 12, 13, 4, 6, 7, 9];

export function courseRank(courseId: number | null | undefined): number {
	if (courseId == null) return Number.MAX_SAFE_INTEGER;
	const idx = COURSE_ORDER.indexOf(courseId);
	return idx < 0 ? Number.MAX_SAFE_INTEGER : idx;
}

export interface EligibilityRule {
	id: 'full' | 'reduced' | 'salad' | 'single' | 'box_sandwich' | 'box_pizza';
	priceCents: number;
}

export const MENSA_ELIGIBILITY_RULES: readonly EligibilityRule[] = [
	{ id: 'full', priceCents: 660 },
	{ id: 'reduced', priceCents: 550 },
	{ id: 'salad', priceCents: 660 },
	{ id: 'single', priceCents: 660 },
	{ id: 'box_sandwich', priceCents: 750 },
	{ id: 'box_pizza', priceCents: 800 }
];

const DISH_UPPER_CODES = /\b(s\/g|s\/glut|sg|igp|dop|u12|u6|u3|pt)\b/g;
const DISH_LITRES = /(\d\s?)l\b/g;

/** Formats Compass's ALL-CAPS dish names into sentence case while preserving food/place codes. */
export function formatDishName(raw: string): string {
	const trimmed = stripDishPlaceNote(raw);
	if (!trimmed) return '';
	const parenIdx = trimmed.indexOf('(');
	const head = (parenIdx >= 0 ? trimmed.slice(0, parenIdx) : trimmed).trimEnd();
	const tail = parenIdx >= 0 ? ` ${trimmed.slice(parenIdx).trim()}` : '';
	const formattedHead = /[a-zà-ü]/.test(head)
		? head.charAt(0).toUpperCase() + head.slice(1)
		: head
				.toLowerCase()
				.replace(/^./, (ch) => ch.toUpperCase())
				.replace(DISH_UPPER_CODES, (code) => code.toUpperCase())
				.replace(DISH_LITRES, '$1L');
	return `${formattedHead}${tail}`;
}

/** Filters Compass `no_picture` placeholder URLs so dishes fall back cleanly to vector illustrations. */
export function realDishImageUrl(
	image: { url?: string | null; thumb?: string | null } | null | undefined,
	preferThumb = false
): string | null {
	if (!image) return null;
	const candidates = preferThumb ? [image.thumb, image.url] : [image.url, image.thumb];
	for (const candidate of candidates) {
		const trimmed = candidate?.trim();
		if (!trimmed) continue;
		if (trimmed.toLowerCase().includes('/no_picture')) continue;
		return trimmed;
	}
	return null;
}

/** Returns calorie label and safe hex dot color, suppressing placeholder `"0 Kcal"` labels. */
export function visibleCaloricInfo(
	caloricIcon: { description?: string | null; color?: string | null } | null | undefined,
	fallbackColor?: string | null
): { text: string; color: string | null } | null {
	const desc = caloricIcon?.description?.trim();
	if (!desc || /^0(\s|$)/i.test(desc)) return null;
	const rawColor = (caloricIcon?.color ?? fallbackColor)?.trim();
	const color = rawColor && /^#[0-9a-fA-F]{3,8}$/.test(rawColor) ? rawColor : null;
	return { text: desc.replace(/kcal\b/i, 'kcal'), color };
}

export function formatNutritionAmount(
	value: number | null | undefined,
	unit: string | null | undefined
): string {
	if (value == null || Number.isNaN(value)) return '—';
	const formatted = Number.isInteger(value) ? String(value) : value.toFixed(1);
	const cleanUnit = unit?.trim();
	return cleanUnit ? `${formatted} ${cleanUnit}` : formatted;
}

export function userRequestsEnabled(service: CompassTakeawayService | undefined): boolean {
	if (!service?.userRequests) return false;
	return (service.userRequests.enabled ?? service.userRequests.enabledPascal) === true;
}

export type DishAllergens = Pick<CompassMenuDish, 'majorAllergens' | 'traceAllergens'> & {
	/** By `dishAllergens`: one of the lists it was put together from was missing or unreadable. */
	allergensMissing?: boolean;
};
export type KnownAllergens = DishAllergens & {
	majorAllergens: CompassAllergen[];
	traceAllergens: CompassAllergen[];
};

/** How far a dish's own details are: its allergens may be told by the menu alone until they are read. */
export type DetailState = 'read' | 'loading' | 'failed';

/** That of several dishes told of together: one that failed, or is still to come, counts for all. */
export function detailStateOf(
	states: readonly (DetailState | undefined)[]
): DetailState | undefined {
	return (['failed', 'loading', 'read'] as const).find((state) => states.includes(state));
}

/**
 * What a dish holds by all that is known of it, the menu's entry and the dish's own details: where
 * they differ, an allergen only one of them names is still named. Contained in one, it is contained. A list
 * the canteen didn't send, or sent damaged, is null and not empty: `allergensMissing` says so.
 */
export function dishAllergens(...sources: readonly (DishAllergens | undefined)[]): KnownAllergens {
	const contained = new Map<number, CompassAllergen>();
	const traces = new Map<number, CompassAllergen>();
	for (const source of sources)
		for (const item of source?.majorAllergens ?? [])
			if (!contained.has(item.id)) contained.set(item.id, item);
	for (const source of sources)
		for (const item of source?.traceAllergens ?? [])
			if (!contained.has(item.id) && !traces.has(item.id)) traces.set(item.id, item);
	const missing = sources.some(
		(source) =>
			source && (source.allergensMissing || !source.majorAllergens || !source.traceAllergens)
	);
	return {
		majorAllergens: [...contained.values()],
		traceAllergens: [...traces.values()],
		...(missing && { allergensMissing: true })
	};
}

/** Every one of the person's own allergens a dish holds: those it contains and those it may have traces of. */
export function dishAllergenMatches(
	dish: DishAllergens,
	selectedAllergenIds: readonly number[]
): { contains: CompassAllergen[]; traces: CompassAllergen[] } {
	const own = (item: CompassAllergen) =>
		!isFrozenNotice(item) && selectedAllergenIds.includes(item.id);
	const { majorAllergens, traceAllergens } = dishAllergens(dish);
	return { contains: majorAllergens.filter(own), traces: traceAllergens.filter(own) };
}

export type AllergenSeverity = 'contains' | 'trace' | 'none';

export function dishAllergenSeverity(
	dish: DishAllergens,
	selectedAllergenIds: readonly number[]
): AllergenSeverity {
	if (!selectedAllergenIds.length) return 'none';
	const selected = new Set(selectedAllergenIds);
	if (dish.majorAllergens?.some((item) => !isFrozenNotice(item) && selected.has(item.id))) {
		return 'contains';
	}
	if (dish.traceAllergens?.some((item) => !isFrozenNotice(item) && selected.has(item.id))) {
		return 'trace';
	}
	return 'none';
}

/** Returns `'today'`, `'tomorrow'`, or `null` comparing two `YYYY-MM-DD` keys safely across timezones. */
export function relativeDayKind(dateKey: string, todayKey: string): 'today' | 'tomorrow' | null {
	if (!dateKey || !todayKey) return null;
	if (dateKey === todayKey) return 'today';
	const a = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
	const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayKey);
	if (!a || !b) return null;
	const diffDays =
		(Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3])) -
			Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]))) /
		86_400_000;
	return diffDays === 1 ? 'tomorrow' : null;
}

/** Scheduled date keys (`YYYY-MM-DD`) that have at least one bookable takeaway slot for the active place/menu. */
export function bookableDateKeys(
	services: readonly CompassTakeawayService[] | undefined,
	place: MensaPlace | undefined,
	menuId: number | undefined,
	parseDate: (raw: string | null | undefined) => Date | undefined,
	formatDateKey: (date: Date | undefined) => string
): Set<string> {
	const result = new Set<string>();
	if (!services?.length || menuId === undefined) return result;
	const service = services.find((candidate) => candidate.menu?.id === menuId);
	if (!service) return result;
	const pickup = pickupLocationForPlace(service, place);
	const lunchOnly = Boolean(place?.lunchOnly || isPickupLunchOnly(pickup));
	for (const [rawKey, meals] of Object.entries(service.mealTypes)) {
		if (!meals.length) continue;
		const offered = lunchOnly ? [meals[0]] : meals;
		const hasSlot = offered.some((meal) =>
			meal.turns.some((group) => group.data.some((slot) => slot.bookable))
		);
		if (!hasSlot) continue;
		const key = formatDateKey(parseDate(rawKey));
		if (key) result.add(key);
	}
	return result;
}

const ALLERGEN_LABELS_BY_ID: Readonly<Record<number, { en: string; it: string }>> = {
	2: { en: 'Crustaceans', it: 'Crostacei' },
	3: { en: 'Eggs', it: 'Uova' },
	4: { en: 'Fish', it: 'Pesce' },
	5: { en: 'Peanuts', it: 'Arachidi' },
	6: { en: 'Soy', it: 'Soia' },
	7: { en: 'Milk', it: 'Latte' },
	9: { en: 'Celery', it: 'Sedano' },
	10: { en: 'Mustard', it: 'Senape' },
	11: { en: 'Sesame', it: 'Sesamo' },
	13: { en: 'Lupin', it: 'Lupini' },
	14: { en: 'Molluscs', it: 'Molluschi' },
	18: { en: 'Pork', it: 'Maiale' },
	24: { en: 'Sulphites', it: 'Solfiti' },
	37: { en: 'Wheat', it: 'Grano' },
	38: { en: 'Pistachio', it: 'Pistacchio' },
	39: { en: 'Macadamia nuts', it: 'Noci di Macadamia' },
	40: { en: 'Pecans', it: 'Noci Pecan' },
	41: { en: 'Brazil nuts', it: 'Noci del Brasile' },
	42: { en: 'Cashews', it: 'Noce di Acagiù' },
	43: { en: 'Walnuts', it: 'Noci' },
	44: { en: 'Hazelnuts', it: 'Nocciole' },
	45: { en: 'Almonds', it: 'Mandorle' },
	46: { en: 'Spelt', it: 'Farro' },
	47: { en: 'Khorasan wheat', it: 'Grano Khorasan' },
	48: { en: 'Rye', it: 'Segale' },
	49: { en: 'Barley', it: 'Orzo' },
	50: { en: 'Oats', it: 'Avena' }
};

/** Returns a clean, untruncated, locale-aware label for a Compass allergen or dietary item. */
export function localizeAllergenLabel(
	allergen: Pick<CompassAllergen, 'id' | 'name' | 'shortName'>,
	locale: string
): string {
	const mapped = ALLERGEN_LABELS_BY_ID[allergen.id];
	if (mapped) return locale.toLowerCase().startsWith('en') ? mapped.en : mapped.it;
	const full = cleanAllergenLabel(allergen.name);
	if (full.includes(':')) {
		const specific = full.slice(full.indexOf(':') + 1).trim();
		if (specific) return specific.charAt(0).toUpperCase() + specific.slice(1);
	}
	return cleanAllergenLabel(allergen.shortName || allergen.name);
}

/** Maps raw Italian Compass reservation status text to English when `locale` starts with `en`. */
export function localizeReservationStatus(
	status:
		| {
				statusDescription?: string | null;
				confirmed?: boolean | null;
				provided?: boolean | null;
				active?: boolean | null;
		  }
		| null
		| undefined,
	locale: string,
	fallbacks: { confirmed: string; status: string }
): string {
	const raw = status?.statusDescription?.trim();
	if (!raw) return status?.confirmed ? fallbacks.confirmed : fallbacks.status;
	if (!locale.toLowerCase().startsWith('en')) return raw;
	const lower = raw.toLowerCase();
	if (lower.includes('confermat')) return 'Confirmed';
	if (lower.includes('annullat') || lower.includes('cancellat')) return 'Cancelled';
	if (lower.includes('ritirat') || lower.includes('erogat') || status?.provided) return 'Collected';
	if (lower.includes('scadut')) return 'Expired';
	if (lower.includes('attes')) return 'Pending';
	return raw;
}
