import type {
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
	| { kind: 'orderable' }
	| { kind: 'only_at'; building: string }
	| { kind: 'not_for_takeaway' };

const ONLY_AT_NOTE = /\(\s*solo\s+in\s+mensa\s+([^)]+?)\s*\)/i;

/** Building restriction extracted from notes like `(SOLO IN MENSA U12)` or `(solo in mensa U6-1)`. */
export function mensaDishOnlyAt(name: string): string | null {
	return ONLY_AT_NOTE.exec(name)?.[1]?.trim().toUpperCase() ?? null;
}

/** Dish title without Compass's inline `(solo in mensa ...)` building note. */
export function stripDishPlaceNote(name: string): string {
	return name.replace(ONLY_AT_NOTE, '').replace(/\s{2,}/g, ' ').trim();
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
	if (menuId !== undefined && courseName && refusesCourseForKind(resolveMenuKind(menuId, menuName), courseName)) {
		return { kind: 'not_for_takeaway' };
	}
	return { kind: 'orderable' };
}

export interface PickupLocationOption {
	id: number;
	name: string;
	groupName: string;
}

export function allPickupLocations(service: CompassTakeawayService | undefined): PickupLocationOption[] {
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
	if (!place || !place.isCanteen) return locations[0];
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
export function reservationBarcodeValue(order: Pick<CompassTakeawayReservation, 'id' | 'code'>): string {
	if (order.id > 0) return `P-${order.id}`;
	return order.code?.trim() || `P-${order.id}`;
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
			const live = Boolean(order.status?.active || order.status?.deletable) && !order.status?.provided;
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

/** Keeps Compass's actionable first paragraph without multi-paragraph rules boilerplate. */
export function cleanServerMessage(raw: string | null | undefined): string {
	const text = raw?.trim();
	if (!text) return '';
	return text.split(/\r?\n\s*\r?\n/)[0]?.trim() || text;
}
