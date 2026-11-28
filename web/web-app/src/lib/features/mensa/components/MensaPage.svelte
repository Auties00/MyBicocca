<script lang="ts">
	import IconBasket from '~icons/ph/basket';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconHeart from '~icons/ph/heart';
	import IconInfo from '~icons/ph/info';
	import IconPlus from '~icons/ph/plus';
	import IconSignOut from '~icons/ph/sign-out';
	import IconStar from '~icons/ph/star';
	import IconX from '~icons/ph/x';
	import {
		CompassFavoriteAction,
		CompassError,
		type CompassDayMenu,
		type CompassMenuDish,
		type CompassTakeawayService
	} from '@mybicocca/data-api/compass';
	import { accountStore } from '#lib/data/accountStore.ts';
	import { accountKey } from '#lib/data/keys.ts';
	import { invalidate, query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import Button from '#lib/ui/Button.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import type {
		CompassAllergen,
		CompassDishDetail,
		CompassTakeawayReservation
	} from '@mybicocca/data-api/compass';
	import { signInMensa, signOutMensa, withMensaAuth } from '../api.ts';
	import AllergenIcons from './AllergenIcons.svelte';
	import { allergenIconUrl, dishIllustrationUrl } from '../artwork.ts';
	import {
		accountOptions,
		allergensOptions,
		dateKey,
		menuOptions,
		parseMensaDate,
		reservationOptions,
		scheduleOptions,
		serviceOptions
	} from '../queries.ts';

	const scope = $derived(session.current);
	function mensaError(error: unknown, fallback = m.mensa_order_failed()): string {
		return error instanceof CompassError && error.serverMessage?.trim()
			? error.serverMessage.trim()
			: fallback;
	}
	const menus = query(() => (scope ? menuOptions(scope) : undefined));
	const allergens = query(() => (scope ? allergensOptions(scope) : undefined));
	const account = query(() => (scope ? accountOptions(scope) : undefined));
	let menuId = $state<number | undefined>(400);
	type PlaceId = 'canteen-u12' | 'canteen-u6' | 'bar-u3' | 'bar-u6' | 'bar-u12';
	const places: Array<{ id: PlaceId; label: string; menuIds: number[]; lunchOnly: boolean }> = [
		{ id: 'canteen-u12', label: 'Mensa U12', menuIds: [400, 598], lunchOnly: false },
		{ id: 'canteen-u6', label: 'Mensa U6', menuIds: [400, 598], lunchOnly: true },
		{ id: 'bar-u3', label: 'Bar U3', menuIds: [701], lunchOnly: true },
		{ id: 'bar-u6', label: 'Bar U6', menuIds: [712], lunchOnly: true },
		{ id: 'bar-u12', label: 'Bar U12', menuIds: [709], lunchOnly: true }
	];
	let placeId = $state<PlaceId>('canteen-u12');
	const schedule = query(() =>
		scope && menuId !== undefined ? scheduleOptions(scope, menuId) : undefined
	);
	const services = query(() => (scope && account.data ? serviceOptions(scope) : undefined));
	const orders = query(() => (scope && account.data ? reservationOptions(scope) : undefined));

	let view = $state<'menu' | 'orders' | 'preferences'>('menu');
	let date = $state('');
	let mealId = $state<number | undefined>();
	let courseFilter = $state<number | undefined>();
	let detailDishId = $state<number | undefined>();
	let orderOpen = $state(false);
	let cart = $state<Record<number, number>>({});
	let orderNote = $state('');
	let selectedSlot = $state<number | undefined>();
	let selectedPlace = $state<number | undefined>();
	let total = $state<number | undefined>();
	let signingIn = $state(false);
	let placingOrder = $state(false);
	let loginError = $state('');
	let orderError = $state('');
	let notice = $state('');
	let email = $state('');
	let password = $state('');
	let allergenIds = $state<number[]>([]);
	let favoriteDishIds = $state<number[]>([]);
	let selectedDetail = $state<CompassDishDetail | undefined>();
	function defaultMenuId(): number | undefined {
		const available = menus.data ?? [];
		return (
			available.find((menu) => {
				const normalized = menu.name
					.normalize('NFD')
					.replace(/[\u0300-\u036f]/g, '')
					.toLocaleLowerCase();
				return !normalized.includes('senza glutine');
			}) ?? available[0]
		)?.id;
	}
	// Keep Compass's API identifiers in the data layer; present the same names the Android
	// MensaMenuIdentity uses so implementation details like “U6PT” never leak into the UI.
	function menuDisplayName(menu: { id: number; shortName?: string | null; name: string }): string {
		switch (menu.id) {
			case 400:
				return 'Menù Bicocca';
			case 598:
				return 'Senza glutine';
			case 701:
				return 'Bar U3';
			case 709:
				return 'Bar U12';
			case 712:
				return 'Bar U6';
			default:
				return menu.shortName || menu.name;
		}
	}
	function menuKindLabel(menuId: number | undefined): string {
		return menuId === 701 || menuId === 709 || menuId === 712 ? 'Bar' : 'Mensa';
	}
	function firstMealOrder(meals: Array<{ order: number | null }>): number {
		return Math.min(...meals.map((meal) => meal.order ?? 0));
	}
	const selectedPlaceOption = $derived(places.find((place) => place.id === placeId)!);
	const menusForPlace = $derived(
		(menus.data ?? []).filter((menu) => selectedPlaceOption.menuIds.includes(menu.id))
	);
	function choosePlace(place: (typeof places)[number]) {
		placeId = place.id;
		if (menuId === undefined || !place.menuIds.includes(menuId)) menuId = place.menuIds[0];
		date = '';
		mealId = undefined;
		courseFilter = undefined;
	}
	function chooseMenu(id: number) {
		menuId = id;
		date = '';
		mealId = undefined;
		courseFilter = undefined;
	}
	function chooseMenuForPlace(id: number) {
		const place = places.find((candidate) => candidate.menuIds.includes(id));
		if (place) placeId = place.id;
		chooseMenu(id);
	}

	$effect(() => {
		if (menus.data?.length && menuId === undefined) menuId = defaultMenuId();
		if (menus.data && menuId !== undefined && !menus.data.some((menu) => menu.id === menuId))
			menuId = defaultMenuId();
	});
	$effect(() => {
		const days = schedule.data ?? [];
		if (days.length && !days.some((day) => dateKey(parseMensaDate(day.date)) === date))
			date = dateKey(parseMensaDate(days[0].date));
		const selected = days.find((day) => dateKey(parseMensaDate(day.date)) === date);
		const meals = selected?.mealTypes.filter(
			(meal) => !selectedPlaceOption.lunchOnly || meal.order === firstMealOrder(selected.mealTypes)
		);
		if (meals?.length && !meals.some((meal) => meal.id === mealId)) mealId = meals[0].id;
	});
	$effect(() => {
		if (courseFilter !== undefined && !courses.some((course) => course.id === courseFilter))
			courseFilter = undefined;
	});
	$effect(() => {
		const accountId = scope?.account.id;
		if (!accountId) return;
		let live = true;
		void accountStore.secrets(accountId).then((secrets) => {
			if (!live) return;
			allergenIds = secrets.mensaAllergenIds ?? [];
			favoriteDishIds = secrets.mensaFavoriteDishIds ?? [];
		});
		return () => (live = false);
	});
	$effect(() => {
		if (detailDishId === undefined || !scope) {
			selectedDetail = undefined;
			return;
		}
		let live = true;
		void scope.api.compass.menu
			.getDishDetails(detailDishId)
			.then((detail) => {
				if (live) selectedDetail = detail;
			})
			.catch(() => {
				if (live) selectedDetail = undefined;
			});
		return () => (live = false);
	});

	const currentMenu = $derived(menus.data?.find((item) => item.id === menuId));
	const currentDay: CompassDayMenu | undefined = $derived(
		schedule.data?.find((day) => dateKey(parseMensaDate(day.date)) === date)
	);
	const visibleMeals = $derived(
		currentDay?.mealTypes.filter(
			(meal) =>
				!selectedPlaceOption.lunchOnly || meal.order === firstMealOrder(currentDay.mealTypes)
		) ?? []
	);
	const currentMeal = $derived(visibleMeals.find((meal) => meal.id === mealId));
	const courses = $derived(currentMeal?.dishTypes ?? []);
	const visibleCourses = $derived(
		courseFilter === undefined ? courses : courses.filter((course) => course.id === courseFilter)
	);
	const dishCount = $derived(courses.reduce((count, course) => count + course.dishes.length, 0));
	const featuredDish = $derived(courses.flatMap((course) => course.dishes)[0]);
	const currentDish:
		Pick<CompassMenuDish, 'name' | 'majorAllergens' | 'traceAllergens'> | undefined = $derived(
		currentDay?.mealTypes
			.flatMap((meal) => meal.dishTypes)
			.flatMap((course) => course.dishes)
			.find((dish) => dish.id === detailDishId) ??
			(selectedDetail
				? {
						name: selectedDetail.name,
						majorAllergens: selectedDetail.majorAllergens,
						traceAllergens: selectedDetail.traceAllergens
					}
				: undefined)
	);
	const currentService: CompassTakeawayService | undefined = $derived(
		services.data?.find((service) => service.menu?.id === menuId)
	);
	const dates = $derived(
		(schedule.data ?? []).map((day) => ({ day, key: dateKey(parseMensaDate(day.date)) }))
	);
	const currentOrderMeal = $derived.by(() => {
		if (!currentService || !date) return undefined;
		const entry = Object.entries(currentService.mealTypes).find(
			([key]) => dateKey(parseMensaDate(key)) === date
		)?.[1];
		return entry?.find((meal) => meal.id === mealId);
	});
	const turns = $derived(currentOrderMeal?.turns.flatMap((group) => group.data) ?? []);
	const pickupPlaces = $derived(
		currentService?.locationDelivery?.enabled === false
			? []
			: (currentService?.locationDelivery?.groups.flatMap((group) => group.locations) ?? [])
	);
	$effect(() => {
		if (!turns.some((slot) => slot.id === selectedSlot && slot.bookable))
			selectedSlot = turns.find((slot) => slot.bookable)?.id;
		if (!pickupPlaces.some((place) => place.id === selectedPlace))
			selectedPlace = pickupPlaces[0]?.id;
	});
	const selectedDishCount = $derived(
		Object.values(cart).reduce((sum, quantity) => sum + quantity, 0)
	);
	const strings = $derived(getLocale() === 'it' ? 'it-IT' : 'en-GB');
	const formattedDate = (raw: string) => {
		const parsed = parseMensaDate(raw);
		return parsed
			? new Intl.DateTimeFormat(strings, { weekday: 'long', day: 'numeric', month: 'long' }).format(
					parsed
				)
			: raw;
	};
	const weekday = (raw: string) => {
		const parsed = parseMensaDate(raw);
		return parsed ? new Intl.DateTimeFormat(strings, { weekday: 'short' }).format(parsed) : '';
	};
	const dayNumber = (raw: string) => {
		const parsed = parseMensaDate(raw);
		return parsed ? new Intl.DateTimeFormat(strings, { day: 'numeric' }).format(parsed) : '';
	};
	const allergenNames = (items: CompassAllergen[]) =>
		items.map((item) => item.shortName || item.name).join(', ');
	const hasAllergen = (dish: CompassMenuDish) =>
		dish.majorAllergens.some((item) => allergenIds.includes(item.id)) ||
		dish.traceAllergens.some((item) => allergenIds.includes(item.id));
	const itemsInCart = () =>
		currentDay?.mealTypes
			.flatMap((meal) => meal.dishTypes)
			.flatMap((course) => course.dishes)
			.filter((dish) => cart[dish.id]) ?? [];
	const money = (value: number) =>
		new Intl.NumberFormat(strings, { style: 'currency', currency: 'EUR' }).format(value);

	async function login(event: SubmitEvent) {
		event.preventDefault();
		if (!scope) return;
		signingIn = true;
		loginError = '';
		try {
			await signInMensa(scope, email, password);
			await account.refresh();
			password = '';
		} catch (error) {
			loginError = mensaError(error, m.mensa_sign_in_failed());
		} finally {
			signingIn = false;
		}
	}

	async function logout() {
		if (!scope) return;
		await signOutMensa(scope);
		invalidate(accountKey(scope.account, 'mensa'));
		cart = {};
		view = 'menu';
	}

	async function toggleFavorite(service: CompassTakeawayService) {
		if (!scope) return;
		orderError = '';
		try {
			await withMensaAuth(scope, (auth) =>
				scope.api.compass.takeaway.editFavoriteService(
					service.id,
					service.isFavorite ? CompassFavoriteAction.Remove : CompassFavoriteAction.Add,
					auth
				)
			);
			await services.refresh();
		} catch (error) {
			orderError = mensaError(error);
		}
	}

	async function toggleDishFavorite(dishId: number) {
		const next = favoriteDishIds.includes(dishId)
			? favoriteDishIds.filter((id) => id !== dishId)
			: [...favoriteDishIds, dishId];
		favoriteDishIds = next;
		if (scope)
			await accountStore.updateSecrets(scope.account.id, (saved) => ({
				...saved,
				mensaFavoriteDishIds: next
			}));
	}

	async function saveAllergens() {
		if (!scope) return;
		await accountStore.updateSecrets(scope.account.id, (saved) => ({
			...saved,
			mensaAllergenIds: allergenIds
		}));
		notice = m.mensa_saved();
		setTimeout(() => (notice = ''), 2400);
	}

	function addDish(id: number, delta: number) {
		const count = (cart[id] ?? 0) + delta;
		const next = { ...cart };
		if (count <= 0) delete next[id];
		else next[id] = Math.min(count, 99);
		cart = next;
	}

	async function reviewOrder() {
		if (!scope || !account.data || !currentService || selectedDishCount === 0) return;
		orderError = '';
		orderOpen = true;
		selectedPlace ??= pickupPlaces[0]?.id;
		const menuDishes = JSON.stringify(cart);
		try {
			const price = await withMensaAuth(scope, (auth) =>
				scope.api.compass.takeaway.calculateTemporaryCost(currentService.id, menuDishes, auth)
			);
			total = price.total?.value ?? undefined;
		} catch {
			total = undefined;
		}
	}

	async function placeOrder() {
		if (
			!scope ||
			!currentService ||
			!currentOrderMeal ||
			selectedDishCount === 0 ||
			selectedSlot === undefined
		)
			return;
		placingOrder = true;
		orderError = '';
		try {
			const result = await withMensaAuth(scope, (auth) =>
				scope.api.compass.takeaway.submitTakeawayOrder(
					selectedSlot!,
					date,
					currentService.menu?.id ?? menuId!,
					JSON.stringify(cart),
					auth,
					{
						mealTypeId: currentOrderMeal.id,
						serviceId: currentService.id,
						placeId: selectedPlace,
						userNote: orderNote.trim() || undefined
					}
				)
			);
			if (
				result.status &&
				result.status.toLowerCase() !== 'success' &&
				result.reservationId == null
			)
				throw new Error(result.messaggio || m.mensa_order_failed());
			cart = {};
			orderNote = '';
			orderOpen = false;
			notice = m.mensa_order_sent();
			await orders.refresh();
			setTimeout(() => (notice = ''), 3500);
		} catch (error) {
			orderError = mensaError(error);
		} finally {
			placingOrder = false;
		}
	}

	async function cancelOrder(order: CompassTakeawayReservation) {
		if (!scope || !account.data || !order.status?.deletable || !confirm(m.mensa_cancel_confirm()))
			return;
		orderError = '';
		try {
			await withMensaAuth(scope, (auth) =>
				scope.api.compass.takeaway.cancelTakeawayOrder(order.id, auth)
			);
			await orders.refresh();
			notice = m.mensa_cancelled();
			setTimeout(() => (notice = ''), 2400);
		} catch (error) {
			orderError = mensaError(error);
		}
	}
</script>

<svelte:head>
	<title>{m.mensa_title()} · {m.app_name()}</title>
</svelte:head>

<Page width="dashboard">
	<PageHeader
		title={m.mensa_title()}
		subtitle={m.mensa_subtitle()}
		back={{ href: shellHref('services'), label: m.shell_services() }}
	>
		{#snippet actions()}
			{#if selectedDishCount > 0 && view === 'menu'}
				<Button variant="solid" icon={IconBasket} onclick={reviewOrder}
					>{m.mensa_review_order()} · {selectedDishCount}</Button
				>
			{/if}
		{/snippet}
	</PageHeader>

	<nav class="tabs" aria-label={m.mensa_title()}>
		<button class:active={view === 'menu'} onclick={() => (view = 'menu')}>{m.mensa_menu()}</button>
		<button class:active={view === 'orders'} onclick={() => (view = 'orders')}
			>{m.mensa_orders()}</button
		>
		<button class:active={view === 'preferences'} onclick={() => (view = 'preferences')}
			>{m.mensa_preferences()}</button
		>
	</nav>

	{#if notice}<p class="notice" role="status">{notice}</p>{/if}
	{#if orderError}<p class="error" role="alert">{orderError}</p>{/if}

	{#if menus.error}
		<EmptyState icon={IconInfo} title={m.mensa_load_failed()} />
		<Button variant="outline" onclick={() => menus.refresh()}>{m.mensa_refresh()}</Button>
	{:else if !menus.data}
		<div class="loading" aria-busy="true"><p>{m.mensa_loading()}</p></div>
	{:else if view === 'menu'}
		<div class="workspace">
			<section class="menu-column" aria-label={m.mensa_menu()}>
				<section class="selection-step">
					<h2>{m.mensa_choose_place()}</h2>
					<nav class="place-picker" aria-label={m.mensa_choose_place()}>
						{#each places as place (place.id)}<button
								class:active={placeId === place.id}
								aria-pressed={placeId === place.id}
								onclick={() => choosePlace(place)}
								><span class="place-icon" aria-hidden="true"
									>{place.label.startsWith('Mensa') ? 'M' : 'B'}</span
								><span
									><strong>{place.label}</strong><small
										>{place.lunchOnly ? m.mensa_lunch_only() : m.mensa_lunch_and_dinner()}</small
									></span
								></button
							>{/each}
					</nav>
				</section>

				{#if menusForPlace.length > 1}
					<section class="selection-step">
						<h2>{m.mensa_pick_menu()}</h2>
						<nav class="submenu-picker" aria-label={m.mensa_pick_menu()}>
							{#each menusForPlace as menu (menu.id)}<button
									class:active={menuId === menu.id}
									aria-pressed={menuId === menu.id}
									onclick={() => chooseMenu(menu.id)}>{menuDisplayName(menu)}</button
								>{/each}
						</nav>
					</section>
				{/if}

				{#if dates.length}
					<section class="selection-step">
						<h2>{m.mensa_pick_day()}</h2>
						<nav class="day-strip" aria-label={m.mensa_pick_day()}>
							{#each dates as item (item.key)}<button
									class:active={date === item.key}
									aria-pressed={date === item.key}
									onclick={() => (date = item.key)}
									><span>{weekday(item.day.date)}</span><strong>{dayNumber(item.day.date)}</strong
									><small
										>{item.day.mealTypes
											.filter(
												(meal) =>
													!selectedPlaceOption.lunchOnly ||
													meal.order === firstMealOrder(item.day.mealTypes)
											)
											.map((meal) => meal.name)
											.join(' · ')}</small
									></button
								>{/each}
						</nav>
					</section>
				{/if}
				{#if visibleMeals.length > 1}
					<section class="selection-step meal-step">
						<h2>{m.mensa_pick_meal()}</h2>
						<div class="meal-tabs" role="tablist" aria-label={m.mensa_pick_meal()}>
							{#each visibleMeals as meal (meal.id)}<button
									class:active={meal.id === mealId}
									role="tab"
									aria-selected={meal.id === mealId}
									onclick={() => (mealId = meal.id)}>{meal.name}</button
								>{/each}
						</div>
					</section>
				{/if}

				{#if schedule.error}
					<EmptyState icon={IconInfo} title={m.mensa_load_failed()} />
					<Button variant="outline" onclick={() => schedule.refresh()}>{m.mensa_refresh()}</Button>
				{:else if !currentDay}
					<EmptyState icon={IconBasket} title={m.mensa_no_menu()} body={m.mensa_no_menu_hint()} />
				{:else}
					<section class="menu-intro">
						<div class="intro-copy">
							<p class="eyebrow">{menuKindLabel(currentMenu?.id)}</p>
							<h2>{currentMenu ? menuDisplayName(currentMenu) : m.mensa_title()}</h2>
							<p class="intro-date">{formattedDate(currentDay.date)} · {currentMeal?.name}</p>
							<div class="menu-stats">
								<span>{m.mensa_course_count({ count: courses.length })}</span>
								<span>{m.mensa_dish_count({ count: dishCount })}</span>
							</div>
						</div>
						<div class="intro-photo">
							{#if featuredDish?.image?.url || featuredDish?.image?.thumb}
								<img
									src={featuredDish.image.url || featuredDish.image.thumb || ''}
									alt=""
									loading="eager"
									decoding="async"
								/>
							{:else}
								<img class="dish-illustration hero-illustration" src={dishIllustrationUrl(featuredDish?.id ?? 0, featuredDish?.name ?? '', courses[0]?.id)} alt="" />
							{/if}
							<div class="photo-label">
								<span>{m.mensa_today_on_menu()}</span><strong
									>{featuredDish?.shortName || featuredDish?.name}</strong
								>
							</div>
						</div>
					</section>
					<article class="paper">
						<header class="paper-heading">
							<p class="paper-kicker">
								{currentMenu ? menuKindLabel(currentMenu.id) : m.mensa_title()}
							</p>
							<h2>
								{currentMeal?.name ||
									(currentMenu ? menuDisplayName(currentMenu) : m.mensa_title())}
							</h2>
							<p>
								{formattedDate(currentDay.date)}{#if currentDay.name}
									· {currentDay.name}{/if}
							</p>
						</header>
						<nav class="course-filter" aria-label={m.mensa_course()}>
							<button
								class:active={courseFilter === undefined}
								onclick={() => (courseFilter = undefined)}
								>{m.mensa_all_courses()} <small>{dishCount}</small></button
							>
							{#each courses as course (course.id)}<button
									class:active={courseFilter === course.id}
									onclick={() => (courseFilter = course.id)}
									>{course.name}<small>{course.dishes.length}</small></button
								>{/each}
						</nav>
						<div class="course-grid">
							{#each visibleCourses as course (course.id)}
								<section class="course">
									<header class="course-heading">
										<h3>{course.name}</h3>
										<span>{course.dishes.length}</span>
									</header>
									<ul>
										{#each course.dishes as dish (dish.id)}
											<li
												class:allergen-warning={hasAllergen(dish)}
												class:selected={detailDishId === dish.id}
											>
												<button
													class="dish-photo"
													aria-label={`${m.mensa_dish_details()}: ${dish.name}`}
													onclick={() =>
														(detailDishId = detailDishId === dish.id ? undefined : dish.id)}
												>
													{#if dish.image?.thumb || dish.image?.url}
														<img
															src={dish.image.thumb || dish.image.url || ''}
															alt=""
															loading="lazy"
															decoding="async"
														/>
													{:else}
									<img class="dish-illustration" src={dishIllustrationUrl(dish.id, dish.name, course.id)} alt="" loading="lazy" />
													{/if}
												</button>
												<button
													class="dish-name"
													onclick={() =>
														(detailDishId = detailDishId === dish.id ? undefined : dish.id)}
												>
													<strong>{dish.shortName || dish.name}</strong>
													{#if dish.caloricIcon?.description}<small class="dish-kcal"
															>{dish.caloricIcon.description}</small
														>{/if}
													{#if dish.customLetters.length}<small
															>{dish.customLetters.map((letter) => letter.label).join(' · ')}</small
														>{/if}
													{#if hasAllergen(dish)}<small class="warning"
															>{allergenNames(
																dish.majorAllergens.filter((item) => allergenIds.includes(item.id))
															) ||
																allergenNames(
																	dish.traceAllergens.filter((item) =>
																		allergenIds.includes(item.id)
																	)
																)}</small
														>{/if}
									{#if dish.majorAllergens.length}<span class="allergen-list"><small>{m.mensa_allergens()}:</small><AllergenIcons items={dish.majorAllergens} compact /></span>{/if}
												</button>
												<div class="dish-actions">
													{#if currentService && account.data}<button
															class="icon-action"
															aria-label={m.mensa_add_order()}
															onclick={() => addDish(dish.id, cart[dish.id] ? -1 : 1)}
															>{#if cart[dish.id]}<span>{cart[dish.id]}</span><IconX
																/>{:else}<IconPlus />{/if}</button
														>{/if}
													{#if account.data}<button
															class="icon-action"
															aria-label={favoriteDishIds.includes(dish.id)
																? m.mensa_unsave_dish()
																: m.mensa_save_dish()}
															onclick={() => toggleDishFavorite(dish.id)}
															><IconStar
																style={favoriteDishIds.includes(dish.id)
																	? 'color:var(--accent-text);fill:currentColor'
																	: undefined}
															/></button
														>{/if}
												</div>
											</li>
										{/each}
									</ul>
								</section>
							{/each}
						</div>
					</article>
				{/if}
			</section>

			<aside class="side-column">
				{#if detailDishId && currentDish}
					<section class="panel dish-detail">
						<div class="panel-heading">
							<h2>{m.mensa_dish_details()}</h2>
							<button
								class="icon-action"
								aria-label={m.ui_close()}
								onclick={() => (detailDishId = undefined)}><IconX /></button
							>
						</div>
						<h3>{currentDish.name}</h3>
						<img
								class:detail-art={!selectedDetail?.image?.url && !selectedDetail?.image?.thumb}
								class="detail-photo"
								src={selectedDetail?.image?.url || selectedDetail?.image?.thumb || dishIllustrationUrl(detailDishId, currentDish.name)}
								alt={currentDish.name}
								loading="lazy"
								decoding="async"
							/>
						{#if selectedDetail?.description}<p>{selectedDetail.description}</p>{/if}
						{#if currentDish.majorAllergens.length}<div class="detail-allergens"><strong>{m.mensa_allergens()}</strong><AllergenIcons items={currentDish.majorAllergens} /></div>{/if}
						{#if currentDish.traceAllergens.length}<div class="detail-allergens"><strong>{m.mensa_traces()}</strong><AllergenIcons items={currentDish.traceAllergens} /></div>{/if}
						{#if selectedDetail?.ingredients.length}<h4>{m.mensa_ingredients()}</h4>
							<ul>
								{#each selectedDetail.ingredients as ingredient (`${ingredient.id}-${ingredient.name}`)}<li
									>
										{ingredient.cleanName ||
											ingredient.name}{#if ingredient.cleanQuantity || ingredient.quantity}
											· {ingredient.cleanQuantity || ingredient.quantity}{/if}
									</li>{/each}
							</ul>{/if}
						{#if selectedDetail?.displayNutritionalValues && selectedDetail.nutritionalValues?.data.length}<h4
							>
								{m.mensa_nutrition()}
							</h4>
							<dl>
								{#each selectedDetail.nutritionalValues.data as row (row.field || row.name)}<div>
										<dt>{row.name}</dt>
										<dd>{row.rawPortionValue ?? row.raw100gValue ?? '—'} {row.unit}</dd>
									</div>{/each}
							</dl>{/if}
					</section>
				{/if}

				{#if account.data}
					<section class="panel account-card">
						<div class="panel-heading">
							<div>
								<p class="eyebrow">{m.mensa_account()}</p>
								<h2>{account.data.name}</h2>
							</div>
							<button class="icon-action" aria-label={m.mensa_sign_out()} onclick={logout}
								><IconSignOut /></button
							>
						</div>
						<p>{account.data.email}</p>
						{#if account.data.barcode}<code>{account.data.barcode}</code>{/if}
					</section>
				{:else}
					<section class="panel login-card">
						<h2>{m.mensa_sign_in()}</h2>
						{#if loginError}<p class="error" role="alert">{loginError}</p>{/if}
						<form onsubmit={login}>
							<label
								>{m.mensa_email()}<input
									type="email"
									bind:value={email}
									autocomplete="username"
									required
								/></label
							>
							<label
								>{m.mensa_password()}<input
									type="password"
									bind:value={password}
									autocomplete="current-password"
									required
								/></label
							>
							<Button variant="solid" type="submit" disabled={signingIn}
								>{signingIn ? m.mensa_signing_in() : m.mensa_sign_in()}</Button
							>
						</form>
						{#if __DEMO__}<p class="muted">{m.mensa_demo_sign_in_hint()}</p>{/if}
						<div class="register-link">
							<p>{m.mensa_register_hint()}</p>
							<a
								href="https://unibicocca.compasscloud.it/api/apps/v1/mylunch/auth/getToken"
								target="_blank"
								rel="noopener noreferrer"
								>{m.mensa_register()}</a
							>
						</div>
					</section>
				{/if}

				{#if account.data && services.data?.length}
					<section class="panel favorites-card">
						<div class="panel-heading">
							<h2>{m.mensa_favorites()}</h2>
							<IconHeart />
						</div>
						{#each services.data.filter((service) => service.isFavorite) as service (service.id)}
							<button
								class="favorite-row"
								onclick={() => {
									if (service.menu?.id !== undefined) chooseMenuForPlace(service.menu.id);
									view = 'menu';
								}}><span>{service.name}</span><span aria-hidden="true">↗</span></button
							>
						{/each}
						{#if !services.data.some((service) => service.isFavorite)}<p class="muted">
								{m.mensa_no_favorites()}
							</p>{/if}
						<div class="all-services">
							{#each services.data as service (service.id)}
								<button
									class="favorite-toggle"
									aria-label={service.isFavorite ? m.mensa_unfavorite() : m.mensa_favorite()}
									onclick={() => toggleFavorite(service)}
									><IconStar
										style={service.isFavorite
											? 'color:var(--accent-text);fill:currentColor'
											: undefined}
									/>
									{service.name}</button
								>
							{/each}
						</div>
					</section>
				{/if}

				{#if selectedDishCount > 0}
					<section class="panel cart-card">
						<div class="panel-heading">
							<h2>{m.mensa_order_heading()}</h2>
							<IconBasket />
						</div>
						{#each itemsInCart() as dish (dish.id)}<div class="cart-row">
								<span>{dish.name}</span>
								<div>
									<button aria-label={m.mensa_remove_order()} onclick={() => addDish(dish.id, -1)}
										>−</button
									><b>{cart[dish.id]}</b><button
										aria-label={m.mensa_add_order()}
										onclick={() => addDish(dish.id, 1)}>+</button
									>
								</div>
							</div>{/each}
						<Button variant="solid" onclick={reviewOrder}>{m.mensa_review_order()}</Button>
					</section>
				{/if}
			</aside>
		</div>
	{:else if view === 'preferences'}
		<div class="preference-layout">
			<section class="panel preferences-panel">
				<div class="preference-heading">
					<h2>{m.mensa_preferences()}</h2>
					<p>{m.mensa_preferences_hint()}</p>
				</div>
				{#if allergens.data}
					<div class="allergen-grid">
						{#each allergens.data as allergen (allergen.id)}<label class="allergen-option"
								><input type="checkbox" bind:group={allergenIds} value={allergen.id} /><img class="allergen-option-icon" src={allergenIconUrl(allergen.id)} alt="" /><span
									>{allergen.shortName || allergen.name}</span
								></label
							>{/each}
					</div>
				{:else}<p class="muted">{m.mensa_loading()}</p>{/if}
				<Button variant="solid" onclick={saveAllergens}>{m.mensa_save_preferences()}</Button>
			</section>
			{#if account.data && favoriteDishIds.length}
				<section class="panel preferences-panel">
					<SectionHeader title={m.mensa_favorite_dishes()} />
					{#each favoriteDishIds as dishId (dishId)}<button
							class="favorite-row"
							onclick={() => {
								detailDishId = dishId;
								view = 'menu';
							}}>{m.mensa_dish_details()} #{dishId}<IconArrowRight /></button
						>{/each}
				</section>
			{/if}
		</div>
	{:else}
		{#if !account.data}
			<EmptyState icon={IconInfo} title={m.mensa_sign_in()} body={m.mensa_sign_in_required()} />
		{:else if orders.data}
			<section class="orders-panel">
				<SectionHeader title={m.mensa_reservations()} />
				{#if orders.data.length === 0}<EmptyState
						icon={IconBasket}
						title={m.mensa_no_reservations()}
						body={m.mensa_order_empty_hint()}
					/>
				{:else}<div class="order-list">
						{#each orders.data as order (order.id)}<article class="panel reservation-card">
								<div class="panel-heading">
									<div>
										<p class="eyebrow">
											{order.service?.canteen || order.service?.shift || m.mensa_title()}
										</p>
										<h2>
											{(order.menu && menuDisplayName(order.menu)) ||
												order.mealType?.name ||
												m.mensa_order_heading()}
										</h2>
									</div>
									<span class="status"
										>{order.status?.statusDescription ||
											(order.status?.confirmed ? m.mensa_order_sent() : m.mensa_status())}</span
									>
								</div>
								<p>
									{formattedDate(order.date || '')}{#if order.mealType?.name}
										· {order.mealType.name}{/if}
								</p>
								<ul class="reservation-dishes">
									{#each order.dishes as dish (`${order.id}-${dish.id}`)}<li>{dish.name}</li>{/each}
								</ul>
								{#if order.code}<p>
										<span class="muted">{m.mensa_order_code()}</span> <code>{order.code}</code>
									</p>{/if}{#if order.status?.deletable}<Button
										variant="outline"
										onclick={() => cancelOrder(order)}>{m.mensa_cancel()}</Button
									>{/if}
							</article>{/each}
					</div>{/if}
			</section>
		{:else}<div class="loading" aria-busy="true"><p>{m.mensa_loading()}</p></div>{/if}
	{/if}
</Page>

{#if orderOpen && currentService}
	<div
		class="scrim"
		role="presentation"
		onclick={(event) => {
			if (event.target === event.currentTarget) orderOpen = false;
		}}
	>
		<div
			class="order-sheet"
			role="dialog"
			aria-modal="true"
			aria-labelledby="order-title"
			tabindex="-1"
		>
			<div class="panel-heading">
				<h2 id="order-title">{m.mensa_review_order()}</h2>
				<button class="icon-action" aria-label={m.ui_close()} onclick={() => (orderOpen = false)}
					><IconX /></button
				>
			</div>
			{#each itemsInCart() as dish (dish.id)}<div class="cart-row">
					<span>{dish.name}</span>
					<div>
						<button aria-label={m.mensa_remove_order()} onclick={() => addDish(dish.id, -1)}
							>−</button
						><b>{cart[dish.id]}</b><button
							aria-label={m.mensa_add_order()}
							onclick={() => addDish(dish.id, 1)}>+</button
						>
					</div>
				</div>{/each}
			<label class="select-control"
				><span>{m.mensa_pickup_time()}</span><select bind:value={selectedSlot}
					>{#each turns as slot (slot.id)}<option value={slot.id} disabled={!slot.bookable}
							>{slot.name || m.mensa_pickup_time()}{!slot.bookable ? ' · —' : ''}</option
						>{/each}</select
				></label
			>
			{#if pickupPlaces.length}<label class="select-control"
					><span>{m.mensa_pickup_place()}</span><select bind:value={selectedPlace}
						>{#each pickupPlaces as place (place.id)}<option value={place.id}>{place.name}</option
							>{/each}</select
					></label
				>{/if}
			<label class="select-control"
				><span>{m.mensa_order_note()}</span><textarea
					bind:value={orderNote}
					rows="3"
					maxlength="300"></textarea></label
			>
			{#if total !== undefined}<p class="total">
					<span>{m.mensa_price()}</span><strong>{money(total)}</strong>
				</p>{/if}
			{#if orderError}<p class="error" role="alert">{orderError}</p>{/if}
			<Button
				variant="solid"
				disabled={placingOrder ||
					selectedSlot === undefined ||
					!turns.some((slot) => slot.id === selectedSlot && slot.bookable)}
				onclick={placeOrder}>{placingOrder ? m.mensa_signing_in() : m.mensa_place_order()}</Button
			>
		</div>
	</div>
{/if}

<style>
	.tabs {
		display: flex;
		gap: var(--sp-2);
		border-bottom: 1px solid var(--line);
		overflow-x: auto;
	}
	.tabs button,
	.meal-tabs button {
		border: 0;
		padding: var(--sp-3) var(--sp-4);
		color: var(--text-muted);
		background: transparent;
		font: var(--type-label);
		cursor: pointer;
		white-space: nowrap;
	}
	.tabs button.active,
	.meal-tabs button.active {
		color: var(--accent-text);
		box-shadow: inset 0 -2px var(--accent);
	}
	.notice {
		position: sticky;
		inset-block-start: var(--shell-inset-top);
		z-index: 2;
		padding: var(--sp-3) var(--sp-4);
		border-radius: var(--r-md);
		background: var(--success-container);
		color: var(--success);
	}
	.workspace {
		display: grid;
		grid-template-columns: minmax(0, 1.55fr) minmax(280px, 0.75fr);
		align-items: start;
		gap: var(--sp-6);
	}
	.menu-column {
		grid-template-columns: minmax(0, 1fr);
		grid-column: 1;
		grid-row: 1;
	}
	.side-column {
		grid-column: 2;
		grid-row: 1;
		align-self: stretch;
		align-content: start;
		grid-auto-rows: max-content;
		min-width: 0;
	}
	.selection-step {
		display: grid;
		gap: var(--sp-2);
		min-width: 0;
	}
	.selection-step > h2 {
		margin: 0;
		font: var(--type-heading);
	}
	.place-picker {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		gap: var(--sp-2);
	}
	.place-picker button {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		min-width: 0;
		padding: var(--sp-3);
		border: 1px solid var(--line);
		border-radius: var(--r-md);
		background: var(--surface-raised);
		color: var(--text);
		text-align: start;
		cursor: pointer;
	}
	.place-picker button.active,
	.submenu-picker button.active {
		border-color: var(--accent);
		background: var(--accent-container);
		color: var(--accent-text);
	}
	.place-icon {
		display: grid;
		flex: 0 0 38px;
		width: 38px;
		aspect-ratio: 1;
		place-items: center;
		border-radius: var(--r-sm);
		background: var(--container);
		font: var(--type-title-m);
		font-family: var(--font-display);
	}
	.place-picker button > span:last-child {
		display: grid;
		min-width: 0;
		gap: 2px;
	}
	.place-picker strong {
		overflow: hidden;
		font: var(--type-label);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.place-picker small {
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.submenu-picker {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}
	.submenu-picker button {
		min-height: 42px;
		padding: var(--sp-2) var(--sp-4);
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface-raised);
		color: var(--text);
		font: var(--type-label);
		cursor: pointer;
	}
	.menu-intro {
		position: relative;
		display: block;
		box-sizing: border-box;
		width: 100%;
		max-width: 100%;
		min-inline-size: 0;
		min-block-size: 210px;
		overflow: hidden;
		border: 1px solid var(--line);
		border-radius: var(--r-lg);
		background:
			radial-gradient(
				ellipse at 15% 115%,
				color-mix(in oklch, var(--accent) 18%, transparent),
				transparent 55%
			),
			linear-gradient(125deg, var(--surface-raised), var(--container));
		box-shadow: var(--elev-1);
	}
	.intro-copy {
		align-content: center;
		box-sizing: border-box;
		width: calc(100% - 240px);
		min-width: 0;
		min-height: 210px;
		padding: clamp(var(--sp-5), 3vw, var(--sp-8));
	}
	.intro-copy .eyebrow {
		margin: 0;
	}
	.intro-copy h2 {
		max-width: 16ch;
		margin: var(--sp-2) 0;
		font: var(--type-display-m);
		font-family: var(--font-display);
	}
	.intro-date {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-label);
		text-transform: capitalize;
	}
	.menu-stats {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
		margin-block-start: var(--sp-4);
	}
	.menu-stats span {
		padding: var(--sp-1) var(--sp-3);
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface-raised);
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.intro-photo {
		position: absolute;
		top: var(--sp-3);
		right: var(--sp-3);
		bottom: var(--sp-3);
		width: min(30%, 220px);
		min-block-size: 210px;
		margin: 0;
		overflow: hidden;
		border-radius: calc(var(--r-lg) - var(--sp-1));
		background: var(--surface-sunken);
	}
	.intro-photo > img {
		width: 100%;
		height: 100%;
		min-block-size: 210px;
		object-fit: cover;
	}
	.dish-illustration {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: contain;
		padding: var(--sp-2);
		background: var(--container);
	}
	.hero-illustration { object-fit: contain; padding: var(--sp-4); }
	.photo-label {
		position: absolute;
		inset-inline: var(--sp-3);
		inset-block-end: var(--sp-3);
		display: grid;
		gap: 2px;
		padding: var(--sp-3) var(--sp-4);
		border: 1px solid color-mix(in srgb, white 25%, transparent);
		border-radius: var(--r-md);
		background: color-mix(in srgb, black 64%, transparent);
		color: white;
		backdrop-filter: blur(10px);
	}
	.photo-label span {
		font: var(--type-meta);
		opacity: 0.8;
	}
	.photo-label strong {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font: var(--type-label);
	}
	.day-strip {
		display: flex;
		gap: var(--sp-2);
		overflow-x: auto;
		padding: 2px 1px var(--sp-1);
		scrollbar-width: thin;
	}
	.day-strip button {
		display: grid;
		flex: 1 0 132px;
		gap: 2px;
		min-width: 0;
		padding: var(--sp-3) var(--sp-4);
		border: 1px solid var(--line);
		border-radius: var(--r-md);
		background: var(--surface-raised);
		color: var(--text);
		text-align: start;
		cursor: pointer;
		transition:
			border-color 120ms ease,
			background 120ms ease,
			transform 120ms ease;
	}
	.day-strip button:hover {
		transform: translateY(-1px);
		border-color: var(--accent);
	}
	.day-strip button.active {
		border-color: var(--accent);
		background: var(--container);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.day-strip button > span {
		color: var(--text-muted);
		font: var(--type-meta);
		text-transform: capitalize;
	}
	.day-strip button > strong {
		font: var(--type-title-l);
		font-family: var(--font-display);
	}
	.day-strip button > small {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.menu-column,
	.side-column,
	.preference-layout {
		display: grid;
		gap: var(--sp-4);
		min-inline-size: 0;
	}
	.select-control {
		display: grid;
		gap: var(--sp-2);
		min-inline-size: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.select-control select,
	.select-control textarea,
	.login-card input {
		inline-size: 100%;
		border: 1px solid var(--line);
		border-radius: var(--r-md);
		padding: var(--sp-3);
		background: var(--surface);
		color: var(--text);
		font: var(--type-body);
	}
	.select-control select {
		max-inline-size: 360px;
	}
	.icon-action {
		display: inline-grid;
		place-items: center;
		min-inline-size: 38px;
		min-block-size: 38px;
		border: 0;
		border-radius: var(--r-sm);
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
	}
	.icon-action:hover {
		background: var(--surface-hover);
		color: var(--text);
	}
	.meal-tabs {
		display: flex;
		gap: var(--sp-2);
		border-bottom: 1px solid var(--line);
		overflow-x: auto;
	}
	.paper {
		padding: clamp(var(--sp-5), 3vw, var(--sp-9));
		border: 1px solid var(--line);
		border-radius: var(--r-lg);
		background:
			repeating-linear-gradient(
				0deg,
				transparent 0 37px,
				color-mix(in srgb, var(--line) 30%, transparent) 38px
			),
			var(--surface-raised);
		box-shadow: var(--elev-1);
	}
	.paper-heading {
		padding-block-end: var(--sp-5);
		border-bottom: 1px solid var(--line);
		text-align: start;
	}
	.paper-heading h2 {
		margin: var(--sp-2) 0;
		font: var(--type-display);
		font-family: var(--font-display, inherit);
	}
	.paper-heading p {
		margin: 0;
		color: var(--text-muted);
	}
	.paper-kicker,
	.eyebrow {
		color: var(--accent-text) !important;
		font: var(--type-meta);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.course-filter {
		display: flex;
		gap: var(--sp-2);
		margin-block: var(--sp-4);
		overflow-x: auto;
		scrollbar-width: thin;
	}
	.course-filter button {
		display: inline-flex;
		align-items: center;
		gap: var(--sp-2);
		flex: 0 0 auto;
		padding: var(--sp-2) var(--sp-3);
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-muted);
		font: var(--type-meta);
		cursor: pointer;
	}
	.course-filter button.active {
		border-color: var(--accent);
		background: var(--container);
		color: var(--accent-text);
	}
	.course-filter small {
		font-variant-numeric: tabular-nums;
		opacity: 0.75;
	}
	.course-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--sp-3);
		align-items: start;
	}
	.course {
		min-width: 0;
		padding: var(--sp-4);
		border: 1px solid var(--line);
		border-radius: var(--r-md);
		background: color-mix(in srgb, var(--surface-raised) 92%, var(--container));
	}
	.course-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-2);
		margin-block-end: var(--sp-3);
		padding-block-end: var(--sp-2);
		border-block-end: 1px dashed var(--line);
	}
	.course h3 {
		margin: 0;
		color: var(--accent-text);
		font: var(--type-label);
		text-transform: uppercase;
		letter-spacing: 0.06em;
	}
	.course-heading > span {
		display: grid;
		place-items: center;
		min-width: 26px;
		min-height: 26px;
		padding-inline: var(--sp-2);
		border-radius: 50%;
		background: var(--container);
		color: var(--accent-text);
		font: var(--type-meta);
	}
	.course ul {
		display: grid;
		gap: var(--sp-1);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.course li {
		display: grid;
		grid-template-columns: 58px minmax(0, 1fr) auto;
		align-items: center;
		gap: var(--sp-2);
		padding: var(--sp-2);
		border: 1px solid transparent;
		border-radius: var(--r-sm);
	}
	.course li:hover {
		border-color: var(--line);
		background: var(--surface);
	}
	.course li.selected {
		background: var(--container);
	}
	.course li.allergen-warning {
		border-inline-start: 3px solid var(--warning);
	}
	.dish-name {
		display: grid;
		flex: 1;
		min-width: 0;
		gap: 3px;
		padding: var(--sp-1) 0;
		border: 0;
		text-align: start;
		background: transparent;
		color: var(--text);
		font: var(--type-body);
		cursor: pointer;
	}
	.dish-name strong {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font-weight: 620;
	}
	.dish-photo {
		display: grid;
		place-items: center;
		width: 58px;
		height: 58px;
		padding: 0;
		overflow: hidden;
		border: 0;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		cursor: pointer;
	}
	.dish-photo img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 200ms ease;
	}
	.dish-photo .dish-illustration { padding: 4px; }
	.dish-photo:hover img {
		transform: scale(1.08);
	}
	.dish-kcal {
		font-variant-numeric: tabular-nums;
	}
	.dish-name small {
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.allergen-list { display: flex; align-items: center; flex-wrap: wrap; gap: var(--sp-1); }
	.allergen-list > small { color: var(--text-muted); font: var(--type-meta); }
	.dish-name small.warning {
		color: var(--warning);
		font-weight: 700;
	}
	.dish-actions {
		display: flex;
		gap: 2px;
	}
	.dish-actions .icon-action {
		min-inline-size: 32px;
		min-block-size: 32px;
	}
	.panel {
		display: grid;
		gap: var(--sp-3);
		padding: var(--sp-5);
		border: 1px solid var(--line);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
	}
	.panel h2,
	.panel h3,
	.panel h4 {
		margin: 0;
	}
	.panel p {
		margin: 0;
		color: var(--text-muted);
	}
	.panel-heading {
		display: flex;
		align-items: start;
		justify-content: space-between;
		gap: var(--sp-3);
	}
	.panel-heading h2 {
		font: var(--type-heading);
	}
	.panel-heading .eyebrow {
		margin-block-end: var(--sp-1);
	}
	.total {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding-block-start: var(--sp-3);
		border-top: 1px solid var(--line);
	}
	.total span {
		color: var(--text-muted);
	}
	.account-card code,
	code {
		inline-size: fit-content;
		padding: var(--sp-2) var(--sp-3);
		border-radius: var(--r-sm);
		background: var(--surface);
		color: var(--text);
		font: var(--type-meta);
	}
	.login-card form {
		display: grid;
		gap: var(--sp-3);
	}
	.login-card label {
		display: grid;
		gap: var(--sp-2);
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.register-link {
		padding-block-start: var(--sp-3);
		border-top: 1px solid var(--line);
	}
	.register-link a {
		color: var(--accent-text);
		font-weight: 650;
	}
	.favorite-row,
	.favorite-toggle {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		width: 100%;
		padding: var(--sp-3);
		border: 0;
		border-radius: var(--r-sm);
		background: transparent;
		color: var(--text);
		text-align: start;
		font: var(--type-body);
		cursor: pointer;
	}
	.favorite-row:hover,
	.favorite-toggle:hover {
		background: var(--surface-hover);
	}
	.all-services {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-1);
		border-top: 1px solid var(--line);
		padding-block-start: var(--sp-2);
	}
	.favorite-toggle {
		width: auto;
		font: var(--type-meta);
	}
	.cart-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		padding-block: var(--sp-2);
		border-bottom: 1px solid var(--line);
	}
	.cart-row > div {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
	}
	.cart-row button {
		inline-size: 30px;
		block-size: 30px;
		border: 1px solid var(--line);
		border-radius: 50%;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	.dish-detail h3 {
		font: var(--type-heading);
	}
	.dish-detail {
		position: sticky;
		top: calc(var(--shell-inset-top) + var(--sp-4));
		z-index: 2;
		max-block-size: calc(100dvh - var(--shell-inset-top) - var(--sp-8));
		overflow: auto;
		overscroll-behavior: contain;
	}
	.detail-photo {
		width: 100%;
		max-height: 240px;
		object-fit: cover;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}
	.detail-photo.detail-art { max-height: 220px; object-fit: contain; padding: var(--sp-4); }
	.detail-allergens { display: grid; gap: var(--sp-2); }
	.detail-allergens > strong { font: var(--type-label); }
	.dish-detail h4 {
		margin-block-start: var(--sp-2);
	}
	.dish-detail ul {
		margin: 0;
		padding-inline-start: var(--sp-5);
	}
	.dish-detail dl {
		display: grid;
		gap: var(--sp-2);
		margin: 0;
	}
	.dish-detail dl div {
		display: flex;
		justify-content: space-between;
		gap: var(--sp-3);
	}
	.dish-detail dd {
		margin: 0;
	}
	.preference-layout {
		grid-template-columns: minmax(0, 1.4fr) minmax(260px, 1fr);
		align-items: start;
	}
	.preferences-panel :global(.page-header) {
		padding: 0;
	}
	.allergen-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 210px), 1fr));
		gap: var(--sp-2);
	}
	.allergen-option {
		display: flex;
		align-items: center;
		gap: var(--sp-3);
		padding: var(--sp-3);
		border: 1px solid var(--line);
		border-radius: var(--r-md);
		color: var(--text);
	}
	.allergen-option input {
		accent-color: var(--accent);
	}
	.allergen-option-icon { width: 26px; height: 26px; object-fit: contain; }
	.orders-panel {
		display: grid;
		gap: var(--sp-4);
	}
	.order-list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
		gap: var(--sp-3);
	}
	.reservation-card .status {
		padding: var(--sp-1) var(--sp-2);
		border-radius: var(--r-sm);
		background: var(--container);
		color: var(--accent-text);
		font: var(--type-meta);
	}
	.reservation-dishes {
		margin: 0;
		padding-inline-start: var(--sp-5);
	}
	.muted {
		color: var(--text-muted);
	}
	.error {
		color: var(--danger) !important;
	}
	.loading {
		min-block-size: 220px;
		display: grid;
		place-items: center;
		color: var(--text-muted);
	}
	.scrim {
		position: fixed;
		z-index: 30;
		inset: 0;
		display: grid;
		place-items: center;
		padding: var(--sp-4);
		background: color-mix(in srgb, black 45%, transparent);
	}
	.order-sheet {
		display: grid;
		gap: var(--sp-4);
		width: min(100%, 520px);
		max-block-size: min(90dvh, 900px);
		overflow: auto;
		padding: var(--sp-6);
		border: 1px solid var(--line);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
		box-shadow: var(--elev-3);
	}
	@media (width < 780px) {
		.dish-detail { position: static; max-block-size: none; overflow: visible; }
		.workspace,
		.preference-layout {
			grid-template-columns: minmax(0, 1fr);
		}
		.side-column {
			grid-column: 1;
			grid-row: 2;
		}
		.menu-column {
			grid-column: 1;
			grid-row: 1;
		}
		.place-picker {
			grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
		}
		.menu-intro {
			min-block-size: 180px;
		}
		.intro-copy {
			width: calc(100% - 190px);
			min-height: 180px;
			padding: var(--sp-4);
		}
		.intro-copy h2 {
			font: var(--type-title-l);
		}
		.intro-photo,
		.intro-photo > img {
			min-block-size: 140px;
		}
		.photo-label {
			inset-inline: var(--sp-2);
			inset-block-end: var(--sp-2);
			padding: var(--sp-2);
		}
		.course-grid {
			grid-template-columns: minmax(0, 1fr);
		}
		.paper {
			padding: var(--sp-4);
		}
	}
	@media (width < 460px) {
		.menu-intro {
			padding-bottom: 0;
		}
		.intro-copy {
			width: 100%;
			min-height: 0;
			padding-bottom: var(--sp-3);
		}
		.intro-photo,
		.intro-photo > img {
			min-block-size: 190px;
		}
		.intro-photo {
			position: relative;
			inset: auto;
			width: auto;
			height: 190px;
			margin: 0 var(--sp-3) var(--sp-3);
		}
	}
</style>
