/* eslint-disable svelte/prefer-svelte-reactivity -- the map here is replaced whole, never changed in place */
import { untrack } from 'svelte';
import type { CompassDayMenu, CompassDishDetail } from '@mybicocca/data-api/compass';
import type { DataError } from '#lib/data/errors.ts';
import { cache } from '#lib/data/query.svelte.ts';
import { keyString, type QuerySnapshot } from '#lib/data/queryCache.ts';
import { QueryGroup } from '#lib/data/queryGroup.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import {
	dishAllergens,
	isFrozenNotice,
	type DetailState,
	type DishAllergens,
	type KnownAllergens
} from './model.ts';
import { dishDetailOptions } from './queries.ts';

type Dish = DishAllergens & { id: number };

interface Asks {
	scope: () => SessionScope | undefined;
	/** The dishes whose details are loaded: those of an order, and the one that is open. */
	wanted: () => readonly number[];
	/** The others on the page: only what the device kept of their details counts, without a request. */
	shown: () => readonly number[];
}

/**
 * The dishes' own details, which can name an allergen the menu's entry doesn't. Every dish on the canteen's
 * page goes through `joined`, so that the menu, the order and the dish itself tell the same of it.
 */
export class DishDetails {
	#known = $state.raw<ReadonlyMap<number, CompassDishDetail>>(new Map());
	readonly #asks: Asks;
	readonly #group: QueryGroup<CompassDishDetail>;

	constructor(asks: Asks) {
		this.#asks = asks;
		this.#group = new QueryGroup(() => {
			const scope = asks.scope();
			return scope ? asks.wanted().map((id) => dishDetailOptions(scope, id)) : [];
		});
		// Known from then on, though its dish leaves the order.
		$effect(() => {
			const read = asks.wanted().map((id) => [id, this.#asked(id)?.data] as const);
			untrack(() => this.#add(read));
		});
		const shown = $derived([...new Set(asks.shown())].join());
		$effect(() => {
			const scope = asks.scope();
			if (!scope || !shown) return;
			let live = true;
			const kept = shown.split(',').map(async (part) => {
				const { key, policy } = dishDetailOptions(scope, Number(part));
				return [Number(part), policy && (await cache.peekStored(key, policy))] as const;
			});
			void Promise.all(kept).then((read) => {
				// What was asked for meanwhile is newer.
				if (live) this.#add(read.filter(([id]) => !this.#known.has(id)));
			});
			return () => {
				live = false;
			};
		});
	}

	#add(read: readonly (readonly [number, CompassDishDetail | undefined])[]): void {
		const fresh = read.filter(([id, detail]) => detail && this.#known.get(id) !== detail);
		if (fresh.length === 0) return;
		this.#known = new Map([...this.#known, ...(fresh as [number, CompassDishDetail][])]);
	}

	#asked(id: number): QuerySnapshot<CompassDishDetail> | undefined {
		const scope = this.#asks.scope();
		return scope && this.#group.snapshots.get(keyString(dishDetailOptions(scope, id).key));
	}

	get(id: number): CompassDishDetail | undefined {
		return this.#asked(id)?.data ?? this.#known.get(id);
	}

	/** What is known of a dish's details; undefined where nobody asked for them. */
	state(id: number): DetailState | undefined {
		if (this.get(id)) return 'read';
		if (!this.#asks.wanted().includes(id)) return undefined;
		return this.error(id) ? 'failed' : 'loading';
	}

	/** Why they couldn't be loaded, unless they are being asked for again. */
	error(id: number): DataError | undefined {
		const asked = this.#asked(id);
		return asked?.refreshing ? undefined : asked?.error;
	}

	/** The dish with every allergen its entry or its details name. */
	joined<T extends Dish>(dish: T): T & KnownAllergens {
		return { ...dish, ...dishAllergens(dish, this.get(dish.id)) };
	}

	/**
	 * A dish of an order already placed. Whether the canteen sends the lists there isn't known: where they are
	 * absent, the dish's own details tell.
	 */
	joinedPlaced<T extends Dish>(dish: T): T & KnownAllergens {
		const { majorAllergens, traceAllergens } = dish;
		if (!this.get(dish.id)) return this.joined(dish);
		return this.joined({
			...dish,
			majorAllergens: majorAllergens ?? [],
			traceAllergens: traceAllergens ?? []
		});
	}

	/**
	 * What a dish's page says beside the allergens that are named. "None" needs all there is to go by: the last
	 * request for the details brought them, no list is missing in them or in `entry`, and no ingredient refers
	 * to one, the lists' own note on frozen food aside. 'failed' is an old copy that couldn't be renewed and
	 * names none: only the menu tells then. Undefined where nothing is to be said, or the details are still out.
	 */
	remark(entry: Dish): 'none' | 'missing' | 'failed' | undefined {
		const asked = this.#asked(entry.id);
		const detail = this.get(entry.id);
		if (!detail || !asked || asked.refreshing || (!asked.data && !asked.error)) return undefined;
		const named = (dish: DishAllergens) => {
			const { majorAllergens, traceAllergens } = dishAllergens(dish);
			return [...majorAllergens, ...traceAllergens];
		};
		if (asked.error) return named(detail).every(isFrozenNotice) ? 'failed' : undefined;
		const all = [...named(entry), ...named(detail)];
		if (!all.every(isFrozenNotice)) return undefined;
		const notes = all.map(({ id }) => id);
		const known = detail.ingredients?.every(({ allergensIds }) =>
			allergensIds?.every((id) => notes.includes(id))
		);
		return known && !dishAllergens(entry, detail).allergensMissing ? 'none' : 'missing';
	}

	joinedDay(day: CompassDayMenu): CompassDayMenu {
		return {
			...day,
			mealTypes: day.mealTypes.map((meal) => ({
				...meal,
				dishTypes: meal.dishTypes.map((course) => ({
					...course,
					dishes: course.dishes.map((dish) => this.joined(dish))
				}))
			}))
		};
	}

	/** Asks again for those that failed. */
	retry(): void {
		const scope = this.#asks.scope();
		if (!scope) return;
		for (const id of this.#asks.wanted())
			if (this.state(id) === 'failed') void cache.refresh(dishDetailOptions(scope, id).key);
	}
}
