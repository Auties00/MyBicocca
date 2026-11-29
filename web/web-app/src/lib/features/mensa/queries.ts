import { accountKey, publicKey } from '#lib/data/keys.ts';
import { policies, type QueryOptions } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type {
	CompassDayMenu,
	CompassDishDetail,
	CompassMenuSummary
} from '@mybicocca/data-api/compass';
import {
	fetchAllUniversityDishes,
	mensaAccount,
	reservations,
	takeawayServices,
	walletBalance
} from './api.ts';

export function menuOptions(scope: SessionScope): QueryOptions<CompassMenuSummary[]> {
	return {
		key: publicKey('mensa', 'menus', 'v2'),
		policy: policies.shared(30),
		load: async () => {
			const menus = (await scope.api.compass.menu.getMenusFrontend()).menus;
			return menus
				.filter((menu) => menu.visible !== false && menu.active !== false)
				.sort(
					(a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)
				);
		}
	};
}

export function scheduleOptions(
	scope: SessionScope,
	menuId: number
): QueryOptions<CompassDayMenu[]> {
	return {
		key: publicKey('mensa', 'schedule', menuId),
		policy: policies.shared(20),
		load: async () => {
			const result = await scope.api.compass.menu.getMenuDishes(menuId);
			return Object.values(result.dates)
				.filter((day) => day.active !== false)
				.sort((a, b) => dateValue(a.date) - dateValue(b.date));
		}
	};
}

export function allergensOptions(scope: SessionScope) {
	return {
		key: publicKey('mensa', 'allergens', 'v2'),
		policy: policies.shared(1440),
		load: async () => (await scope.api.compass.contract.getRequiredAllergens()).requiredAllergens
	} satisfies QueryOptions<
		Awaited<ReturnType<typeof scope.api.compass.contract.getRequiredAllergens>>['requiredAllergens']
	>;
}

export function dishDetailOptions(
	scope: SessionScope,
	dishId: number
): QueryOptions<CompassDishDetail> {
	return {
		key: publicKey('mensa', 'dish', dishId),
		policy: policies.shared(1440),
		load: () => scope.api.compass.menu.getDishDetails(dishId)
	};
}

export function accountOptions(
	scope: SessionScope
): QueryOptions<Awaited<ReturnType<typeof mensaAccount>>> {
	return {
		key: accountKey(scope.account, 'mensa', 'account'),
		load: () => mensaAccount(scope)
	};
}

export function serviceOptions(scope: SessionScope) {
	return {
		key: accountKey(scope.account, 'mensa', 'services'),
		load: () => takeawayServices(scope)
	} satisfies QueryOptions<Awaited<ReturnType<typeof takeawayServices>>>;
}

export function reservationOptions(scope: SessionScope) {
	return {
		key: accountKey(scope.account, 'mensa', 'reservations'),
		load: () => reservations(scope)
	} satisfies QueryOptions<Awaited<ReturnType<typeof reservations>>>;
}

export function walletOptions(scope: SessionScope) {
	return {
		key: accountKey(scope.account, 'mensa', 'wallet'),
		load: () => walletBalance(scope)
	} satisfies QueryOptions<Awaited<ReturnType<typeof walletBalance>>>;
}

export function catalogOptions(scope: SessionScope) {
	return {
		key: publicKey('mensa', 'catalog', 'v1'),
		policy: policies.shared(30),
		load: () => fetchAllUniversityDishes(scope)
	} satisfies QueryOptions<Awaited<ReturnType<typeof fetchAllUniversityDishes>>>;
}

function dateValue(raw: string): number {
	const date = parseMensaDate(raw);
	return date?.getTime() ?? Number.MAX_SAFE_INTEGER;
}

export function parseMensaDate(raw: string | null | undefined): Date | undefined {
	const value = raw?.trim();
	if (!value) return undefined;
	if (/^\d{9,}$/.test(value)) return new Date(Number(value) * 1000);
	const italian = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
	if (italian) return new Date(Number(italian[3]), Number(italian[2]) - 1, Number(italian[1]));
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

export function dateKey(date: Date | undefined): string {
	if (!date) return '';
	const parts = new Intl.DateTimeFormat('en-CA', {
		timeZone: 'Europe/Rome',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).formatToParts(date);
	const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
	return `${values.year}-${values.month}-${values.day}`;
}
