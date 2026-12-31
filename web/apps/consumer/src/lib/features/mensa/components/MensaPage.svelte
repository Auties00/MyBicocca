<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconBarcode from '~icons/ph/barcode';
	import IconBasket from '~icons/ph/basket';
	import IconCaretLeft from '~icons/ph/caret-left';
	import IconCaretRight from '~icons/ph/caret-right';
	import IconEnvelope from '~icons/ph/envelope-simple';
	import IconInfo from '~icons/ph/info';
	import IconLeaf from '~icons/ph/leaf';
	import IconMinus from '~icons/ph/minus';
	import IconPlus from '~icons/ph/plus';
	import IconCheck from '~icons/ph/check-bold';
	import IconStar from '~icons/ph/star';
	import IconStarFill from '~icons/ph/star-fill';
	import IconWarning from '~icons/ph/warning';
	import IconTrash from '~icons/ph/trash';
	import IconUser from '~icons/ph/user';
	import IconX from '~icons/ph/x';
	import {
		CompassFavoriteAction,
		type CompassCfpCalculatedData,
		type CompassDayMenu,
		type CompassMenuDish,
		type CompassTakeawayReservation,
		type CompassTakeawayService
	} from '@mybicocca/data-api/compass';
	import { atMost } from '#lib/data/accountWrites.ts';
	import { accountStore, type Secrets } from '#lib/data/accountStore.ts';
	import { errorMessage } from '#lib/data/errorMessage.ts';
	import { accountKey } from '#lib/data/keys.ts';
	import { invalidate, query } from '#lib/data/query.svelte.ts';
	import { storageAnswered } from '#lib/data/idb.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
	import { silent } from '#lib/data/silent.ts';
	import { tellUnsaved } from '#lib/data/unsaved.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import { telemetry } from '#lib/telemetry/index.ts';
	import ActionBar from '#lib/ui/ActionBar.svelte';
	import Banner from '#lib/ui/Banner.svelte';
	import Button from '#lib/ui/Button.svelte';
	import ConfirmDialog from '#lib/ui/ConfirmDialog.svelte';
	import Dialog from '#lib/ui/Dialog.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import FilterChip from '#lib/ui/FilterChip.svelte';
	import { holdPage } from '#lib/ui/holdPage.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import { compact, expanded } from '#lib/ui/media.ts';
	import Outcome from '#lib/ui/Outcome.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import { LoadingGate } from '#lib/ui/loadingGate.svelte.ts';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PasswordField from '#lib/ui/PasswordField.svelte';
	import { hasMod, isTypingTarget } from '#lib/ui/platform.ts';
	import PullToRefresh from '#lib/ui/PullToRefresh.svelte';
	import RadioGroup from '#lib/ui/RadioGroup.svelte';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
	import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';
	import { pressOver } from '#lib/ui/steady.svelte.ts';
	import Switch from '#lib/ui/Switch.svelte';
	import Tabs from '#lib/ui/Tabs.svelte';
	import TextField from '#lib/ui/TextField.svelte';
	import { signInMensa, signOutMensa } from '../api.ts';
	import {
		allergenIconUrl,
		dishIllustrationUrl,
		MENSA_BAG_ART,
		MENSA_TRAY_ART,
		menuCardArtUrl
	} from '../artwork.ts';
	import {
		allPickupLocations,
		allergenKind,
		avoidsGluten,
		bookableDateKeys,
		canShowReservationBarcode,
		cleanDishDescription,
		detailStateOf,
		dishAllergens,
		dishAllergenSeverity,
		dishAvailabilityAt,
		formatDishName,
		formatNutritionAmount,
		isFrozenNotice,
		isOnePerCourse,
		localizeAllergenLabel,
		localizeReservationStatus,
		mealsForPlace,
		MENSA_PLACES,
		partitionReservations,
		pickBestDateKey,
		pickDefaultMealId,
		pickupLocationForPlace,
		plainMensaHtml,
		realDishImageUrl,
		relativeDayKind,
		reservationBarcodeValue,
		resolveOrderAvailability,
		romeHour,
		selectedCartDishes,
		shouldHideDishForAllergens,
		stripDishPlaceNote,
		updateCartDish,
		userRequestsEnabled,
		type MensaPlace
	} from '../model.ts';
	import {
		accountOptions,
		allergensOptions,
		catalogOptions,
		dateKey,
		menuOptions,
		parseMensaDate,
		reservationOptions,
		scheduleOptions,
		serviceOptions
	} from '../queries.ts';
	import { DishDetails } from '../dishDetails.svelte.ts';
	import { followLink, isLinkEnded, withMensaAuth } from '../link.ts';
	import {
		orders as sentOrders,
		placeOrder as sendOrder,
		settleOrders,
		type OrderOutcome,
		type OrderSummary
	} from '../order.ts';
	import { CourseFolds } from '../courseFolds.svelte.ts';
	import { mensaErrorText, refusedOrder, type OrderFailure } from '../errorText.ts';
	import { lastPlace, rememberPlace } from '../lastPlace.ts';
	import { swipeSteps } from '../swipeSteps.ts';
	import AccountManageDialog from './AccountManageDialog.svelte';
	import AllergenIcons from './AllergenIcons.svelte';
	import AllergenWarnings from './AllergenWarnings.svelte';
	import BarcodeCard from './BarcodeCard.svelte';
	import CatalogView from './CatalogView.svelte';
	import DishCourses from './DishCourses.svelte';
	import DishRow from './DishRow.svelte';
	import SignUpDialog from './SignUpDialog.svelte';
	import Pieces from '#lib/ui/Pieces.svelte';
	import ReloadButton from '#lib/ui/ReloadButton.svelte';

	interface FavoriteDish {
		id: number;
		name: string;
	}

	const scope = $derived(session.current);
	const mensaError = mensaErrorText;

	/* Where the student ate last, read once: the menu never changes by itself. */
	const last = untrack(() => scope && lastPlace(scope.account.id));
	let menuId = $state<number | undefined>(last?.menu ?? 400);
	let placeId = $state<MensaPlace['id']>(last?.place ?? 'canteen-u12');
	let userPickedMenu = $state(last !== undefined);
	const VIEWS = ['menu', 'catalog', 'orders', 'preferences'] as const;
	type View = (typeof VIEWS)[number];
	/** The view the address names (`?view=orders`), so that a link or a reload opens it. */
	const viewInAddress = (): View =>
		VIEWS.find((name) => name === page.url.searchParams.get('view')) ?? 'menu';
	let view = $state<View>(untrack(viewInAddress));
	let ordersTab = $state<'active' | 'history'>('active');
	let date = $state('');
	let mealId = $state<number | undefined>();
	const folds = new CourseFolds((index) => index === 0);
	let detailDishId = $state<number | undefined>();
	let catalogDishFallback = $state<CompassMenuDish | null>(null);
	let catalogDishSequence = $state<readonly CompassMenuDish[]>([]);
	let orderOpen = $state(false);
	/** The account's window: the code for the till, and what else belongs to the account. */
	let accountOpen = $state(false);
	let manageAccountOpen = $state(false);
	let signUpOpen = $state(false);
	let signInOpen = $state(false);
	let placesOpen = $state(false);
	let cart = $state<Record<number, number>>({});
	let orderNote = $state('');
	let selectedSlot = $state<number | undefined>();
	let selectedPlace = $state<number | undefined>();
	let total = $state<number | undefined>();
	let cfpSummary = $state<CompassCfpCalculatedData | null>(null);
	let pricingBusy = $state(false);
	let cartPricingError = $state.raw<OrderFailure>();
	let signingIn = $state(false);
	let placingOrder = $state(false);
	let loginError = $state('');
	let orderError = $state.raw<OrderFailure>();
	let notice = $state('');
	let placedOrderId = $state<number | null>(null);
	let email = $state('');
	let password = $state('');
	let allergenIds = $state<number[]>([]);
	let hideMatchingDishes = $state(false);
	let favoriteDishes = $state<FavoriteDish[]>([]);
	/** The preferences above were read: until then nothing chosen is written over what is stored. */
	let preferencesRead = $state(false);
	/** Reads them again; how many times the student changed them; and the changes still being kept. */
	let readPreferences: () => Promise<void> = async () => undefined;
	let changes = 0;
	let keeping = 0;
	/** One was not known to be kept: read again once none is under way. */
	let readAgain = false;
	let pickupPoints = $state<Record<number, string>>({});
	let detailOrderOpen = $state(false);
	let activeOrderDetailId = $state<number | null>(null);
	let cancelCandidate = $state<CompassTakeawayReservation | null>(null);
	let cancelDialogOpen = $state(false);
	let signOutConfirmOpen = $state(false);
	let isNarrow = $state(!expanded.current);

	const menus = query(() => (scope ? menuOptions(scope) : undefined));
	const allergens = query(() => (scope ? allergensOptions(scope) : undefined));
	const account = query(() => (scope ? accountOptions(scope) : undefined));
	const services = query(() => (scope && account.data ? serviceOptions(scope) : undefined));
	const orders = query(() => (scope && account.data ? reservationOptions(scope) : undefined));
	const ended = $derived(isLinkEnded(account.error));
	const offline = $derived(account.error?.kind === 'offline');
	/** The student chose to link the account again, though it isn't sure that the link has ended. */
	let relinking = $state(false);
	/** Without a link that works nothing can be ordered or changed; what was last read stays. */
	const linked = $derived(Boolean(account.data) && !ended);

	/* The sign-in form gives way to the account in a page still scrolled for the keyboard. */
	let hadAccount: boolean | undefined;
	$effect.pre(() => {
		const now = !!account.data;
		if (now && hadAccount === false) holdPage();
		hadAccount = now;
	});

	$effect(() => (scope ? followLink(scope) : undefined));
	$effect(() => {
		if (!account.error) relinking = false;
	});

	/** Orders that got no answer, until the canteen's list shows them or their day is over. */
	let unclear = $state.raw<readonly Sent<OrderSummary>[]>([]);
	/** The order dialog shows what may have been sent, in place of the order. */
	let unclearShown = $state(false);
	/** One was under way elsewhere: another can't be sent anyway. */
	let underway = $state(false);
	/** What it shows: only these the student was told of. */
	let shown = $state.raw<readonly Sent<OrderSummary>[]>([]);

	/** What the canteen said of it, in its own words. */
	let said = $state<string>();
	/** One reading after the other: each settles what the next must not find again. */
	let reading: Promise<unknown> = Promise.resolve();
	/** The account whose last order was sent from the open dialog, while the list is asked about it. */
	let asking: string | undefined;

	/** Reads the orders without an answer again, and settles those the canteen's list tells of. */
	function readUnclear(id: string): Promise<void> {
		const read = async () => {
			const open = await sentOrders.unanswered(id);
			if (id !== scope?.account.id) return;
			const { data, updatedAt } = orders;
			const fates =
				data && updatedAt !== undefined
					? await settleOrders(id, open, data, updatedAt, (raw) => dateKey(parseMensaDate(raw)))
					: [];
			await pressOver();
			if (id !== scope?.account.id) return;
			unclear = open.filter((sent) => !fates.some((fate) => fate.sent === sent));
			for (const { sent, order } of fates) {
				// The bag is that order's only while the student is still at it.
				const inBag = asking === id ? sent === open[open.length - 1] : orderOpen && unclearShown;
				if (order) orderPlaced(order.id, sent.what.place, inBag);
			}
			if (unclear.length === 0) unclearShown = false;
		};
		const next = reading.then(read).catch(() => undefined);
		reading = next;
		return next;
	}

	$effect(() => {
		void scope?.account.id;
		unclear = [];
		unclearShown = false;
	});

	$effect(() => {
		const id = scope?.account.id;
		void orders.updatedAt;
		if (id !== undefined) untrack(() => void readUnclear(id));
	});

	const catalog = query(() => (scope && view === 'catalog' ? catalogOptions(scope) : undefined));
	const schedule = query(() =>
		scope && menuId !== undefined ? scheduleOptions(scope, menuId) : undefined
	);

	const details = new DishDetails({
		scope: () => scope,
		wanted: () => [
			...(detailDishId === undefined ? [] : [detailDishId]),
			// An order tells of the person's own allergens only: for one who chose none there is nothing to ask.
			...(allergenIds.length === 0
				? []
				: [
						...Object.keys(cart).map(Number),
						...(unclearShown ? shown.flatMap(({ what }) => what.held ?? []) : []).map(
							({ id }) => id
						),
						...(view === 'orders' ? reservationGroups.active : [])
							.concat(activeOrderDetail ?? [])
							.flatMap((order) => order.dishes.map((dish) => dish.id))
					])
		],
		shown: () =>
			view === 'catalog'
				? (catalog.data ?? []).map((dish) => dish.id)
				: (scheduledDay?.mealTypes ?? [])
						.flatMap((meal) => meal.dishTypes)
						.flatMap((course) => course.dishes)
						.map((dish) => dish.id)
	});

	const menusGate = new LoadingGate(() => !menus.data && !menus.error);
	const scheduleGate = new LoadingGate(() => !schedule.data && !schedule.error);
	/** The menu and all that comes with it, at once: the pickers alone pushed the loading cards down. */
	const scheduleReady = $derived(!!schedule.data && !scheduleGate.visible);
	const ordersGate = new LoadingGate(() => !orders.data && !orders.error);

	/** The side column's own width in the style: under it two columns of dishes would not fit beside it. */
	const TWO_COL_MIN = 1000;

	function measurePage(node: HTMLElement) {
		const observer = new ResizeObserver(([entry]) => {
			isNarrow = entry.contentRect.width < TWO_COL_MIN;
			if (!isNarrow) placesOpen = false;
		});
		observer.observe(node);
		return () => observer.disconnect();
	}

	function clearCart() {
		cart = {};
		total = undefined;
		cfpSummary = null;
		cartPricingError = undefined;
		pricingBusy = false;
	}

	function defaultMenuId(): number | undefined {
		const available = menus.data ?? [];
		const glutenPreferred = avoidsGluten(allergenIds, allergens.data ?? []);
		if (glutenPreferred) {
			const gf = available.find(
				(menu) =>
					menu.id === 598 ||
					menu.name
						.normalize('NFD')
						.replace(/[\u0300-\u036f]/g, '')
						.toLocaleLowerCase()
						.includes('senza glutine')
			);
			if (gf) return gf.id;
		}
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

	const selectedPlaceOption = $derived(
		MENSA_PLACES.find((place) => place.id === placeId) ?? MENSA_PLACES[0]
	);
	const placeMeals = (place: MensaPlace) =>
		place.lunchOnly ? m.mensa_lunch_only() : m.mensa_lunch_and_dinner();
	const menusForPlace = $derived(
		(menus.data ?? []).filter((menu) => selectedPlaceOption.menuIds.includes(menu.id))
	);

	function show(next: View) {
		if (view === next) return;
		view = next;
		const url = new URL(page.url.href);
		if (next === 'menu') url.searchParams.delete('view');
		else url.searchParams.set('view', next);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page's own address
		replaceState(url, page.state);
	}

	function selectView(next: View) {
		if (view === next) return;
		show(next);
		detailDishId = undefined;
		catalogDishFallback = null;
		catalogDishSequence = [];
	}

	/* A link to another view of the page while it is open. */
	afterNavigate(({ type }) => {
		if (type !== 'enter') view = viewInAddress();
	});

	let viewTabs = $state<HTMLElement>();

	/** A swipe goes to the tab beside; from far down, back up to where the new view starts. */
	function swipeView(step: 1 | -1) {
		const next = VIEWS[VIEWS.indexOf(view) + step];
		if (!next) return;
		selectView(next);
		if (viewTabs && viewTabs.getBoundingClientRect().top < 0)
			viewTabs.scrollIntoView({ block: 'start', behavior: 'instant' });
	}

	function rememberChoice() {
		if (scope && menuId !== undefined)
			rememberPlace(scope.account.id, { place: placeId, menu: menuId });
	}

	function choosePlace(place: MensaPlace) {
		userPickedMenu = true;
		if (place.id === placeId) return rememberChoice();
		placeId = place.id;
		clearCart();
		if (menuId === undefined || !place.menuIds.includes(menuId)) {
			const preferGf =
				avoidsGluten(allergenIds, allergens.data ?? []) && place.menuIds.includes(598);
			menuId = preferGf ? 598 : place.menuIds[0];
		}
		rememberChoice();
		date = '';
		mealId = undefined;
	}

	function chooseMenu(id: number) {
		userPickedMenu = true;
		if (menuId !== id) clearCart();
		menuId = id;
		rememberChoice();
		date = '';
		mealId = undefined;
	}

	function chooseMenuForPlace(service: CompassTakeawayService) {
		userPickedMenu = true;
		const targetMenuId = service.menu?.id;
		const upper = service.name.toUpperCase();
		const matchingPlace =
			MENSA_PLACES.find((candidate) => {
				if (targetMenuId === undefined || !candidate.menuIds.includes(targetMenuId)) return false;
				if (!candidate.isCanteen) return true;
				if (upper.includes(candidate.building)) return true;
				return candidate.id === placeId;
			}) ??
			MENSA_PLACES.find(
				(candidate) => targetMenuId !== undefined && candidate.menuIds.includes(targetMenuId)
			);
		if (matchingPlace) {
			if (matchingPlace.id !== placeId) clearCart();
			placeId = matchingPlace.id;
		}
		if (targetMenuId !== undefined) chooseMenu(targetMenuId);
	}

	function selectDate(nextDate: string) {
		if (date === nextDate) return;
		clearCart();
		date = nextDate;
		mealId = undefined;
	}

	function selectMeal(nextMealId: number) {
		if (mealId === nextMealId) return;
		clearCart();
		mealId = nextMealId;
	}

	const currentMenu = $derived(menus.data?.find((item) => item.id === menuId));
	const scheduledDay: CompassDayMenu | undefined = $derived(
		schedule.data?.find((day) => dateKey(parseMensaDate(day.date)) === date)
	);
	/** With what the dishes' own details add: the menu, its filter and the order all tell of these. */
	const currentDay = $derived(scheduledDay && details.joinedDay(scheduledDay));
	const catalogDishes = $derived(catalog.data?.map((dish) => details.joined(dish)));
	const rawService = $derived(services.data?.find((service) => service.menu?.id === menuId));
	const matchedPickup = $derived(pickupLocationForPlace(rawService, selectedPlaceOption));
	const visibleMeals = $derived(mealsForPlace(currentDay, selectedPlaceOption, matchedPickup));
	const currentMeal = $derived(visibleMeals.find((meal) => meal.id === mealId));
	/**
	 * Whether the menu shows a dish. One that is open or in the order stays, with its warning: its details may
	 * name a hidden allergen only now, and it mustn't go under the student's hand.
	 */
	const isListed = (dish: CompassMenuDish) =>
		dish.id === detailDishId ||
		(cart[dish.id] ?? 0) > 0 ||
		!shouldHideDishForAllergens(dish, allergenIds, hideMatchingDishes);
	/* What the person's allergens leave of each kind. */
	const courses = $derived(
		(currentMeal?.dishTypes ?? [])
			.map((course) => ({
				...course,
				dishes: course.dishes.filter(isListed)
			}))
			.filter((course) => course.dishes.length > 0)
	);
	const totalMealDishCount = $derived(
		(currentMeal?.dishTypes ?? []).reduce((count, course) => count + course.dishes.length, 0)
	);
	const dishCount = $derived(courses.reduce((count, course) => count + course.dishes.length, 0));
	const hiddenMenuDishCount = $derived(totalMealDishCount - dishCount);
	const onePerCourse = $derived(isOnePerCourse(menuId, currentMenu?.name));

	const selectedItems = $derived(selectedCartDishes(currentMeal, cart));
	const selectedDishCount = $derived(
		selectedItems.reduce((sum, dish) => sum + (cart[dish.id] ?? 0), 0)
	);

	const orderAllergens = $derived(dishAllergens(...selectedItems));
	const orderDetails = $derived(detailStateOf(selectedItems.map((dish) => details.state(dish.id))));
	/** What the canteen is asked the price of. The same text while only the dishes' allergens change. */
	const orderPayload = $derived(
		JSON.stringify(Object.fromEntries(selectedItems.map((dish) => [dish.id, cart[dish.id] ?? 1])))
	);

	const orderAvailability = $derived(
		resolveOrderAvailability({
			hasAccount: Boolean(account.data),
			servicesLoading: services.status === 'pending' && !services.data,
			servicesError: Boolean(services.error),
			services: services.data,
			reservations: orders.data,
			place: selectedPlaceOption,
			menuId,
			dateKey: date,
			mealId,
			mealName: currentMeal?.name,
			parseDate: parseMensaDate,
			formatDateKey: dateKey
		})
	);

	const currentService: CompassTakeawayService | undefined = $derived(
		orderAvailability.kind === 'available' ? orderAvailability.service : rawService
	);
	const currentOrderMeal = $derived(
		orderAvailability.kind === 'available' ? orderAvailability.meal : undefined
	);
	const canBuildOrder = $derived(orderAvailability.kind === 'available');
	const turns = $derived(currentOrderMeal?.turns.flatMap((group) => group.data) ?? []);
	const pickupPlaces = $derived(allPickupLocations(currentService));
	/** The canteen still offers what the open dialog would send. */
	const sendable = $derived(currentOrderMeal !== undefined && selectedSlot !== undefined);

	const favoriteDishIds = $derived(favoriteDishes.map((dish) => dish.id));

	const todayDateKey = $derived(dateKey(new Date()));
	const reservationGroups = $derived(
		partitionReservations(orders.data ?? [], todayDateKey, parseMensaDate, dateKey)
	);
	const activeOrderDetail = $derived(
		activeOrderDetailId !== null
			? ((orders.data ?? []).find((item) => item.id === activeOrderDetailId) ?? null)
			: null
	);
	const justPlacedOrder = $derived(
		placedOrderId !== null
			? (orders.data ?? []).find((item) => item.id === placedOrderId)
			: undefined
	);

	const savedFavoriteFallbackName = $derived(
		detailDishId !== undefined
			? favoriteDishes.find((item) => item.id === detailDishId)?.name
			: undefined
	);

	const browsableMenuDishes = $derived(courses.flatMap((course) => course.dishes));
	const activeDishList = $derived(
		view === 'catalog' && catalogDishSequence.length > 0 ? catalogDishSequence : browsableMenuDishes
	);
	const activeDishIndex = $derived(
		detailDishId !== undefined
			? activeDishList.findIndex((candidate) => candidate.id === detailDishId)
			: -1
	);
	const prevDish = $derived(activeDishIndex > 0 ? activeDishList[activeDishIndex - 1] : null);
	const nextDish = $derived(
		activeDishIndex >= 0 && activeDishIndex < activeDishList.length - 1
			? activeDishList[activeDishIndex + 1]
			: null
	);

	function stepDish(target: CompassMenuDish) {
		detailDishId = target.id;
		if (view === 'catalog') catalogDishFallback = target;
	}

	const currentDishMealEntry = $derived.by(() => {
		if (detailDishId === undefined || !currentMeal) return null;
		for (const course of currentMeal.dishTypes) {
			const found = course.dishes.find((d) => d.id === detailDishId);
			if (found) return { dish: found, courseId: course.id, courseName: course.name };
		}
		return null;
	});

	const currentDishAvailability = $derived(
		currentDishMealEntry
			? dishAvailabilityAt(
					currentDishMealEntry.dish.name,
					currentDishMealEntry.courseName,
					menuId,
					currentMenu?.name,
					selectedPlaceOption
				)
			: null
	);

	const selectedDetail = $derived(
		detailDishId === undefined ? undefined : details.get(detailDishId)
	);
	const detailState = $derived(
		detailDishId === undefined ? undefined : details.state(detailDishId)
	);
	const detailError = $derived.by(() => {
		const error = detailDishId === undefined ? undefined : details.error(detailDishId);
		return error && detailState === 'failed' ? mensaError(error, m.mensa_dish_load_failed()) : '';
	});

	/** The dish as a menu has it; none for a saved one that is on no menu here. */
	const currentDishEntry: CompassMenuDish | undefined = $derived(
		currentDishMealEntry?.dish ??
			currentDay?.mealTypes
				.flatMap((meal) => meal.dishTypes)
				.flatMap((course) => course.dishes)
				.find((dish) => dish.id === detailDishId) ??
			activeDishList.find((dish) => dish.id === detailDishId) ??
			(catalogDishFallback?.id === detailDishId ? (catalogDishFallback ?? undefined) : undefined)
	);
	const currentDish:
		Pick<CompassMenuDish, 'name' | 'majorAllergens' | 'traceAllergens'> | undefined = $derived(
		currentDishEntry ??
			(selectedDetail
				? {
						name: selectedDetail.name,
						majorAllergens: selectedDetail.majorAllergens,
						traceAllergens: selectedDetail.traceAllergens
					}
				: savedFavoriteFallbackName
					? {
							name: savedFavoriteFallbackName,
							majorAllergens: [],
							traceAllergens: []
						}
					: detailDishId !== undefined
						? {
								name: `${m.mensa_dish_details()} #${detailDishId}`,
								majorAllergens: [],
								traceAllergens: []
							}
						: undefined)
	);
	/** By the menu and by the dish's own details, once they are there. */
	const currentDishAllergens = $derived(dishAllergens(currentDish, selectedDetail));

	$effect(() => {
		if (!menus.data?.length) return;
		if (menuId === undefined || !menus.data.some((menu) => menu.id === menuId)) {
			menuId = defaultMenuId();
		} else if (
			!userPickedMenu &&
			avoidsGluten(allergenIds, allergens.data ?? []) &&
			selectedPlaceOption.menuIds.includes(598)
		) {
			const has598 = menus.data.some((menu) => menu.id === 598);
			if (has598 && menuId !== 598) menuId = 598;
		}
	});

	$effect(() => {
		const days = schedule.data ?? [];
		if (days.length && !days.some((day) => dateKey(parseMensaDate(day.date)) === date)) {
			date = pickBestDateKey(days, todayDateKey, parseMensaDate, dateKey);
		}
		const selected = days.find((day) => dateKey(parseMensaDate(day.date)) === date);
		const meals = mealsForPlace(selected, selectedPlaceOption, matchedPickup);
		if (meals.length && !meals.some((meal) => meal.id === mealId)) {
			mealId = pickDefaultMealId(meals, romeHour());
		}
	});

	$effect(() => {
		const accountId = scope?.account.id;
		if (!accountId) return;
		let live = true;
		preferencesRead = false;
		const take = (secrets: Partial<Secrets>) => {
			if (!live) return;
			preferencesRead = true;
			allergenIds = secrets.mensaAllergenIds ?? [];
			hideMatchingDishes = Boolean(secrets.mensaHideAllergenDishes);
			pickupPoints = secrets.mensaPickupPoints ?? {};
			const stored = secrets.mensaFavoriteDishes ?? [];
			const combined: FavoriteDish[] = [...stored];
			for (const id of secrets.mensaFavoriteDishIds ?? []) {
				if (!combined.some((item) => item.id === id)) {
					combined.push({ id, name: '' });
				}
			}
			favoriteDishes = combined;
		};
		const read = async (): Promise<void> => {
			const at = changes;
			try {
				const secrets = await accountStore.secrets(accountId);
				// Something else was chosen meanwhile, and is being kept: that is what counts.
				if (at === changes) take(secrets ?? {});
			} catch (error) {
				if (live && silent(error)) void storageAnswered().then(() => (live ? read() : undefined));
			}
		};
		readPreferences = read;
		void read();
		return () => {
			live = false;
		};
	});

	// Hydrate any legacy ID-only saved dish names when the active schedule loads.
	$effect(() => {
		const accountId = scope?.account.id;
		const days = schedule.data;
		if (!accountId || !days?.length || !favoriteDishes.some((fav) => !fav.name)) return;
		const catalogById: Record<number, string> = {};
		for (const day of days) {
			for (const meal of day.mealTypes) {
				for (const course of meal.dishTypes) {
					for (const dish of course.dishes) {
						if (!(dish.id in catalogById)) catalogById[dish.id] = stripDishPlaceNote(dish.name);
					}
				}
			}
		}
		let changed = false;
		const next = favoriteDishes.map((fav) => {
			if (fav.name) return fav;
			const resolved = catalogById[fav.id];
			if (!resolved) return fav;
			changed = true;
			return { id: fav.id, name: resolved };
		});
		if (changed) {
			favoriteDishes = next;
			void persistFavorites(accountId, next);
		}
	});

	// Hydrate any remaining unnamed favorite dish ids on-demand when Preferences is visible.
	$effect(() => {
		if (view !== 'preferences' || !scope) return;
		const unnamed = favoriteDishes.filter((fav) => !fav.name);
		if (!unnamed.length) return;
		let live = true;
		const accountId = scope.account.id;
		void Promise.all(
			unnamed.map(async (fav) => {
				try {
					const detail = await scope.api.compass.menu.getDishDetails(fav.id);
					return [fav.id, stripDishPlaceNote(detail.name)] as const;
				} catch {
					return null;
				}
			})
		).then((resolvedList) => {
			if (!live) return;
			const resolvedMap = new Map(
				resolvedList.filter((item): item is readonly [number, string] => item !== null)
			);
			if (!resolvedMap.size) return;
			const next = favoriteDishes.map((fav) =>
				!fav.name && resolvedMap.has(fav.id) ? { id: fav.id, name: resolvedMap.get(fav.id)! } : fav
			);
			favoriteDishes = next;
			void persistFavorites(accountId, next);
		});
		return () => {
			live = false;
		};
	});

	$effect(() => {
		const accountId = scope?.account.id;
		const id = detailDishId;
		const name = selectedDetail?.name;
		if (!accountId || !name || !favoriteDishes.some((fav) => fav.id === id && !fav.name)) return;
		const next = favoriteDishes.map((fav) =>
			fav.id === id ? { id: fav.id, name: stripDishPlaceNote(name) } : fav
		);
		favoriteDishes = next;
		void persistFavorites(accountId, next);
	});

	// Keep pickup slot & default pickup building synced when service or campus place changes.
	let lastPickupContext = '';
	$effect(() => {
		if (!turns.some((slot) => slot.id === selectedSlot && slot.bookable)) {
			selectedSlot = turns.find((slot) => slot.bookable)?.id;
		}
		const preferred = pickupLocationForPlace(currentService, selectedPlaceOption);
		const contextKey = `${currentService?.id ?? ''}:${selectedPlaceOption.id}:${pickupPlaces.map((p) => p.id).join(',')}`;
		if (contextKey !== lastPickupContext) {
			lastPickupContext = contextKey;
			selectedPlace = preferred?.id ?? pickupPlaces[0]?.id;
		} else if (!pickupPlaces.some((p) => p.id === selectedPlace)) {
			selectedPlace = preferred?.id ?? pickupPlaces[0]?.id;
		}
	});

	// Live pricing & combination validation via Compass temporaryCost.
	let pricingSeq = 0;
	$effect(() => {
		const currentScope = scope;
		const signedIn = linked;
		const service = currentService;
		const payload = orderPayload;
		if (!currentScope || !signedIn || !canBuildOrder || !service || payload === '{}') {
			pricingSeq++;
			pricingBusy = false;
			total = undefined;
			cfpSummary = null;
			cartPricingError = undefined;
			return;
		}
		const seq = ++pricingSeq;
		const ageRangeId = service.ageRange?.id ?? null;
		let live = true;
		pricingBusy = true;
		cartPricingError = undefined;
		const timer = setTimeout(() => {
			void withMensaAuth(currentScope, (auth) =>
				Promise.all([
					currentScope.api.compass.takeaway.calculateTemporaryCost(service.id, payload, auth),
					ageRangeId !== null
						? currentScope.api.compass.takeaway
								.calculateCfpTotal(ageRangeId, payload, auth)
								.catch(() => null)
						: Promise.resolve(null)
				])
			)
				.then(([price, cfp]) => {
					if (!live || seq !== pricingSeq) return;
					total = price.total?.value ?? undefined;
					cfpSummary = cfp?.sum ? cfp : null;
					cartPricingError = undefined;
				})
				.catch((error) => {
					if (!live || seq !== pricingSeq) return;
					total = undefined;
					cfpSummary = null;
					cartPricingError = refusedOrder(error);
				})
				.finally(() => {
					if (live && seq === pricingSeq) pricingBusy = false;
				});
		}, 120);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	});

	const dates = $derived(
		(schedule.data ?? []).map((day) => ({ day, key: dateKey(parseMensaDate(day.date)) }))
	);
	const bookableDates = $derived(
		bookableDateKeys(services.data, selectedPlaceOption, menuId, parseMensaDate, dateKey)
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
	/** What a day's tile says over its number: "Oggi", "Domani", "gio". */
	const dayName = (raw: string, key: string) => {
		const near = relativeDayKind(key, todayDateKey);
		if (near === 'today') return m.mensa_today();
		if (near === 'tomorrow') return m.mensa_tomorrow();
		const parsed = parseMensaDate(raw);
		return parsed ? new Intl.DateTimeFormat(strings, { weekday: 'short' }).format(parsed) : '';
	};
	/** The same day in full, its weekday with it: "Domani, mercoledì 28 ottobre". */
	const fullDay = (raw: string, key: string) =>
		relativeDayKind(key, todayDateKey)
			? `${dayName(raw, key)}, ${formattedDate(raw)}`
			: formattedDate(raw);
	const dayNumber = (raw: string) => {
		const parsed = parseMensaDate(raw);
		return parsed ? new Intl.DateTimeFormat(strings, { day: 'numeric' }).format(parsed) : '';
	};
	const visibleAllergens = $derived((allergens.data ?? []).filter((item) => !isFrozenNotice(item)));
	const allergyOptions = $derived(
		visibleAllergens.filter((item) => allergenKind(item) === 'allergen')
	);
	const dietaryContentOptions = $derived(
		visibleAllergens.filter((item) => allergenKind(item) === 'content')
	);
	const money = (value: number) =>
		new Intl.NumberFormat(strings, { style: 'currency', currency: 'EUR' }).format(value);

	/**
	 * Keeps what the student chose, and says so when it is not known to be kept: the page then shows what
	 * is stored, which may be this very choice, kept late.
	 */
	function persist(accountId: string, chosen: Partial<Secrets>): Promise<boolean> {
		changes++;
		keeping++;
		const ended = () => {
			keeping--;
			if (!readAgain || keeping > 0) return;
			readAgain = false;
			void readPreferences();
		};
		return accountStore
			.updateSecrets(accountId, (saved) => ({ ...saved, ...chosen }))
			.then(
				() => {
					ended();
					return true;
				},
				(error: unknown) => {
					tellUnsaved();
					readAgain = true;
					void (silent(error) ? storageAnswered() : Promise.resolve()).then(ended);
					return false;
				}
			);
	}

	async function persistFavorites(accountId: string, list: FavoriteDish[]) {
		await persist(accountId, {
			mensaFavoriteDishIds: list.map((item) => item.id),
			mensaFavoriteDishes: list
		});
	}

	let noticeTimer: ReturnType<typeof setTimeout> | undefined;
	function flashNotice(message: string, autoHide = true) {
		clearTimeout(noticeTimer);
		notice = message;
		if (autoHide) {
			noticeTimer = setTimeout(() => {
				notice = '';
			}, 2600);
		}
	}

	async function login(event: SubmitEvent) {
		event.preventDefault();
		if (!scope) return;
		signingIn = true;
		loginError = '';
		try {
			const { id } = scope.account;
			await signInMensa(scope, email, password);
			// Those of another canteen account went with it.
			void readUnclear(id);
			await Promise.all([account.refresh(), services.refresh(), orders.refresh()]);
			password = '';
			signInOpen = false;
		} catch (error) {
			loginError = mensaError(error, m.mensa_sign_in_failed(), { signIn: true });
			// Its token was perhaps kept late: signed in after all.
			if (silent(error)) void storageAnswered().then(() => account.refresh());
		} finally {
			signingIn = false;
		}
	}

	async function logout() {
		if (!scope) return;
		await signOutMensa(scope);
		unclear = [];
		unclearShown = false;
		invalidate(accountKey(scope.account, 'mensa'));
		clearCart();
		show('menu');
	}

	async function toggleFavorite(service: CompassTakeawayService) {
		if (!scope) return;
		orderError = undefined;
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
			orderError = { text: mensaError(error) };
		}
	}

	async function toggleDishFavorite(dishId: number, dishName = '') {
		if (scope && !preferencesRead) return tellUnsaved();
		const clean = stripDishPlaceNote(dishName);
		const exists = favoriteDishes.some((item) => item.id === dishId);
		const next = exists
			? favoriteDishes.filter((item) => item.id !== dishId)
			: [...favoriteDishes, { id: dishId, name: clean }];
		favoriteDishes = next;
		if (scope) await persistFavorites(scope.account.id, next);
	}

	async function persistAllergenPrefs(nextIds: number[], nextHide: boolean, showToast = false) {
		if (scope && !preferencesRead) return tellUnsaved();
		allergenIds = nextIds;
		hideMatchingDishes = nextHide;
		if (!scope) return;
		const saved = await persist(scope.account.id, {
			mensaAllergenIds: nextIds,
			mensaHideAllergenDishes: nextHide
		});
		if (saved && showToast) {
			placedOrderId = null;
			flashNotice(m.mensa_saved());
		}
	}

	function toggleAllergenId(id: number) {
		const next = allergenIds.includes(id)
			? allergenIds.filter((candidate) => candidate !== id)
			: [...allergenIds, id];
		void persistAllergenPrefs(next, next.length === 0 ? false : hideMatchingDishes);
	}

	function clearAllergenSelection() {
		void persistAllergenPrefs([], false, true);
	}

	async function completeSignUpSignIn(activatedEmail: string, activatedPassword: string) {
		if (!scope) return;
		email = activatedEmail;
		signingIn = true;
		loginError = '';
		try {
			await signInMensa(scope, activatedEmail, activatedPassword);
			await Promise.all([account.refresh(), services.refresh(), orders.refresh()]);
			signInOpen = false;
		} catch (error) {
			loginError = mensaError(error, m.mensa_sign_in_failed(), { signIn: true });
		} finally {
			signingIn = false;
		}
	}

	function addDish(id: number, delta: number) {
		cart = updateCartDish(cart, id, delta, {
			onePerCourse,
			meal: currentMeal
		});
	}

	function reviewOrder() {
		if (!scope || !linked || !canBuildOrder || !currentService || selectedDishCount === 0) {
			return;
		}
		orderError = undefined;
		unclearShown = false;
		orderOpen = true;
		details.retry();
		if (!selectedPlace || !pickupPlaces.some((p) => p.id === selectedPlace)) {
			selectedPlace = pickupLocationForPlace(currentService, selectedPlaceOption)?.id;
		}
	}

	/** The order is the canteen's now, and shown among the orders; the bag it was in is emptied. */
	function orderPlaced(id: number | null, place: string, inBag: boolean) {
		if (id !== null && scope) {
			const nextPoints = { ...pickupPoints, [id]: place };
			pickupPoints = nextPoints;
			void persist(scope.account.id, { mensaPickupPoints: nextPoints });
			placedOrderId = id;
		}
		if (inBag) {
			clearCart();
			orderNote = '';
			orderOpen = false;
			unclearShown = false;
		}
		flashNotice(m.mensa_order_sent(), false);
	}

	/** How long the student waits for the list once an order got no answer. */
	const LIST_MS = 6_000;

	async function placeOrder(told: readonly Sent<OrderSummary>[] = []) {
		if (
			!scope ||
			!currentService ||
			!currentOrderMeal ||
			selectedDishCount === 0 ||
			selectedSlot === undefined ||
			pricingBusy ||
			Boolean(cartPricingError)
		) {
			return;
		}
		placingOrder = true;
		orderError = undefined;
		const pickupLabel =
			pickupPlaces.find((p) => p.id === selectedPlace)?.name ?? selectedPlaceOption.label;
		const sender = scope;
		const timing = telemetry.start('mensa_order');
		let outcome: OrderOutcome;
		try {
			outcome = await sendOrder(
				sender,
				{
					slotId: selectedSlot,
					day: date,
					menuId: currentService.menu?.id ?? menuId!,
					dishes: Object.fromEntries(selectedItems.map((dish) => [dish.id, cart[dish.id] ?? 1])),
					mealTypeId: currentOrderMeal.id,
					serviceId: currentService.id,
					placeId: selectedPlace,
					note: userRequestsEnabled(currentService) ? orderNote.trim() || undefined : undefined
				},
				{
					day: date,
					when: turns.find((slot) => slot.id === selectedSlot)?.name ?? '',
					place: pickupLabel,
					dishes: selectedItems.map((dish) => formatDishName(dish.name)),
					held: selectedItems.map(({ id, ...dish }) => ({
						id,
						...dishAllergens(dish)
					})),
					known: orders.data?.map((order) => order.id) ?? null
				},
				told
			);
		} catch (error) {
			timing.fail(error);
			// The student moved to another account meanwhile: nothing of this is that one's.
			if (sender.account.id !== scope?.account.id) return;
			if (error instanceof SentAlreadyError) {
				const sent = error.sent as readonly Sent<OrderSummary>[];
				if (!error.underway) unclear = sent;
				shown = sent;
				said = undefined;
				underway = error.underway;
				unclearShown = true;
			} else {
				unclearShown = false;
				orderError = refusedOrder(error, m.mensa_order_failed());
			}
			return;
		} finally {
			placingOrder = false;
		}
		// Taken or not, what follows changes nothing of it: a failure below is not the order's.
		if (outcome.state === 'placed') timing.stop('ok');
		else timing.fail(outcome.error);
		if (sender.account.id !== scope?.account.id) return;
		if (outcome.state === 'placed') {
			orderPlaced(outcome.id, pickupLabel, true);
			await orders.refresh();
		} else {
			// The canteen's own list may tell at once what became of it.
			placingOrder = true;
			asking = sender.account.id;
			try {
				await atMost(orders.refresh(), LIST_MS).catch(() => undefined);
				if (sender.account.id !== scope?.account.id) return;
				const read = await atMost(readUnclear(sender.account.id), LIST_MS);
				if (sender.account.id !== scope?.account.id || !orderOpen) return;
				// Found in the list, by this reading or the one the list itself set off: the dialog has closed.
				if (read.ended && unclear.length === 0) return;
				shown = unclear;
				said = outcome.said;
				underway = false;
				unclearShown = true;
			} finally {
				asking = undefined;
				placingOrder = false;
			}
		}
	}

	function showOrders() {
		orderOpen = false;
		unclearShown = false;
		show('orders');
		ordersTab = 'active';
		void orders.refresh();
	}

	/** Which order it is, in the question. */
	const cancelledOrder = $derived(
		cancelCandidate
			? [
					cancelCandidate.menu && menuDisplayName(cancelCandidate.menu),
					formattedDate(cancelCandidate.date || ''),
					cancelCandidate.mealType?.name
				]
					.filter(Boolean)
					.join(' · ')
			: ''
	);

	/** Only then does a mark tell the days apart. */
	const someDaysOnly = $derived(dates.some((item) => !bookableDates.has(item.key)));

	/** Beside the menu's own row, where there is one, an account is asked for in a row like it. */
	const askSignIn = $derived(isNarrow && orderAvailability.kind === 'signed_out' && !ended);

	function requestCancelOrder(order: CompassTakeawayReservation) {
		cancelCandidate = order;
		cancelDialogOpen = true;
	}

	async function confirmCancelOrder() {
		const target = cancelCandidate;
		if (!scope || !linked || !target?.status?.deletable) return;
		orderError = undefined;
		await telemetry.trace('mensa_cancel', () =>
			withMensaAuth(scope, (auth) =>
				scope.api.compass.takeaway.cancelTakeawayOrder(target.id, auth)
			)
		);
		await orders.refresh();
		if (activeOrderDetailId === target.id) {
			detailOrderOpen = false;
			activeOrderDetailId = null;
		}
		placedOrderId = null;
		flashNotice(m.mensa_cancelled());
	}

	function openReservationDetail(order: CompassTakeawayReservation) {
		show('orders');
		ordersTab = reservationGroups.active.some((item) => item.id === order.id)
			? 'active'
			: 'history';
		activeOrderDetailId = order.id;
		detailOrderOpen = true;
	}

	function openSignIn() {
		loginError = '';
		signInOpen = true;
	}

	/* Spins for a refresh the student asked for. */
	let refreshing = $state(false);

	async function refresh() {
		refreshing = true;
		try {
			await Promise.all([
				menus.refresh(),
				schedule.refresh(),
				...(view === 'catalog' ? [catalog.refresh()] : []),
				...(view === 'preferences' ? [allergens.refresh()] : []),
				...(account.data ? [account.refresh(), services.refresh(), orders.refresh()] : [])
			]);
		} finally {
			refreshing = false;
		}
	}

	/** Beside the menu, the place for its places holds the dish pressed. */
	const dishBeside = $derived(
		!isNarrow && view === 'menu' && detailDishId !== undefined && !!currentDish
	);

	/** The dish beside the menu goes, and the choice of a place is back where it stood. */
	async function changePlace() {
		detailDishId = undefined;
		await tick();
		document.querySelector<HTMLElement>('.places input:checked')?.focus();
	}

	const canReview = $derived(view === 'menu' && selectedDishCount > 0 && canBuildOrder);

	registerShortcuts(() => [
		...(detailDishId !== undefined && activeDishList.length > 1
			? [{ keys: [['j'], ['k']], label: m.ui_keys_step() }]
			: []),
		...(dishBeside ? [{ keys: [['esc']], label: m.ui_keys_close() }] : []),
		...(canReview ? [{ keys: [['o']], label: m.mensa_review_order() }] : [])
	]);

	/* J and K go to the next dish and the one before, Escape closes it, O opens the order. */
	function handleWindowKeydown(event: KeyboardEvent) {
		if (event.defaultPrevented || event.altKey || event.shiftKey || hasMod(event)) return;
		if (event.ctrlKey || event.metaKey || isTypingTarget(event.target)) return;
		/* A dish opens in a window of its own where there is no room beside the menu. */
		const windows = document.querySelectorAll('dialog[open]').length;
		if (windows > (dishBeside || detailDishId === undefined ? 0 : 1)) return;
		const key = event.key.toLowerCase();
		if (key === 'escape' && dishBeside) {
			const id = detailDishId;
			detailDishId = undefined;
			focusDish(id);
		} else if ((key === 'j' || key === 'k') && detailDishId !== undefined) {
			const target = key === 'j' ? nextDish : prevDish;
			if (!target) return;
			stepDish(target);
			if (dishBeside) focusDish(target.id);
		} else if (key === 'o' && canReview && windows === 0) reviewOrder();
		else return;
		event.preventDefault();
	}

	function focusDish(id: number | undefined) {
		const name = document.querySelector<HTMLElement>(`[data-dish="${id}"] .dish-name`);
		name?.focus({ preventScroll: true });
		name?.scrollIntoView({ block: 'nearest' });
	}

	function statusBadgeStyle(statusColor: string | null | undefined): string | undefined {
		const hex = statusColor?.trim();
		if (!hex || !/^#[0-9a-fA-F]{3,8}$/.test(hex)) return undefined;
		return `color:${hex};background:color-mix(in srgb, ${hex} 16%, transparent);border:1px solid color-mix(in srgb, ${hex} 34%, transparent)`;
	}
</script>

{#snippet loading(gate: LoadingGate)}
	<div class="loading" aria-busy="true">
		<span class="sr-only">{m.mensa_loading()}</span>
		{#if gate.visible}
			<Skeleton variant="text" width="40%" />
			{#each { length: 4 }, index (index)}
				<Skeleton height="88px" radius="var(--r-lg)" />
			{/each}
		{/if}
	</div>
{/snippet}

<svelte:window onkeydown={handleWindowKeydown} />

<svelte:head>
	<title>{m.mensa_title()} · {m.app_name()}</title>
</svelte:head>

{#snippet signInForm(reason?: string)}
	{#if reason}<Banner tone="warning" role="status" message={reason} />{/if}
	{#if loginError}<p class="error" role="alert">{loginError}</p>{/if}
	<form class="login" onsubmit={login}>
		<TextField
			label={m.mensa_email()}
			icon={IconEnvelope}
			type="text"
			inputmode="email"
			placeholder={m.mensa_email_placeholder()}
			bind:value={email}
			autocomplete="username"
			autocapitalize="off"
			autocorrect="off"
			spellcheck={false}
			required
		/>
		<PasswordField
			label={m.mensa_password()}
			bind:value={password}
			autocomplete="current-password"
			required
		/>
		{#if __DEMO__}<p class="muted">{m.mensa_demo_sign_in_hint()}</p>{/if}
		<Button variant="solid" type="submit" disabled={signingIn}
			>{signingIn ? m.mensa_signing_in() : m.mensa_sign_in_short()}</Button
		>
		<Button variant="ghost" onclick={() => (signUpOpen = true)}>{m.mensa_register()}</Button>
	</form>
{/snippet}

{#snippet allergenChips(options: typeof allergyOptions, labelledby: string)}
	<div class="allergen-chips" role="group" aria-labelledby={labelledby}>
		{#each options as allergen (allergen.id)}
			<FilterChip
				label={localizeAllergenLabel(allergen, getLocale())}
				picture={allergenIconUrl(allergen.id)}
				selected={allergenIds.includes(allergen.id)}
				disabled={scope !== undefined && !preferencesRead}
				onchange={() => toggleAllergenId(allergen.id)}
			/>
		{/each}
	</div>
{/snippet}

{#snippet placeChoice()}
	<RadioGroup
		label={m.mensa_choose_place()}
		options={MENSA_PLACES.map((place) => ({
			value: place.id,
			label: place.label,
			description: placeMeals(place)
		}))}
		value={placeId}
		onchange={(id) => {
			const place = MENSA_PLACES.find((item) => item.id === id);
			if (place) choosePlace(place);
		}}
	/>
	{#if menusForPlace.length > 1}
		<RadioGroup
			label={m.mensa_pick_menu()}
			options={menusForPlace.map((menu) => ({
				value: String(menu.id),
				label: menuDisplayName(menu)
			}))}
			value={menuId === undefined ? undefined : String(menuId)}
			onchange={(id) => chooseMenu(Number(id))}
		/>
	{/if}
{/snippet}

<!-- Where the dishes are from; the choice itself opens from it. -->
{#snippet placeRow(onchange: () => void, opens?: 'dialog')}
	<ListRow
		title={selectedPlaceOption.label}
		description={[
			menusForPlace.length > 1 && currentMenu ? menuDisplayName(currentMenu) : '',
			placeMeals(selectedPlaceOption)
		].filter(Boolean)}
		onclick={onchange}
		aria-haspopup={opens}
	>
		{#snippet leading()}
			<img
				class="booklet"
				src={menuCardArtUrl(selectedPlaceOption, menuId, currentMenu?.name)}
				alt=""
			/>
		{/snippet}
		{#snippet trailing()}<span class="change">{m.mensa_change()}</span>{/snippet}
		{#snippet actions()}
			{#if account.data && isNarrow}
				<IconButton
					icon={account.data.barcode ? IconBarcode : IconUser}
					label={account.data.barcode ? m.mensa_barcode() : m.mensa_account()}
					aria-haspopup="dialog"
					onclick={() => (accountOpen = true)}
				/>
			{/if}
		{/snippet}
	</ListRow>
{/snippet}

{#snippet accountRow(name: string, barcode: boolean)}
	<ListGroup label={m.mensa_account()}>
		<ListRow
			title={m.mensa_account()}
			description={barcode ? m.mensa_barcode() : name}
			icon={barcode ? IconBarcode : IconUser}
			iconTone="accent"
			onclick={() => (accountOpen = true)}
			aria-haspopup="dialog"
		/>
	</ListGroup>
{/snippet}

<!-- The canteen's services, those the student saved first; each opens its menu. -->
{#snippet savedPlaces(all: readonly CompassTakeawayService[])}
	{@const orderedServices = [...all].sort(
		(a, b) => Number(Boolean(b.isFavorite)) - Number(Boolean(a.isFavorite))
	)}
	<div class="panel-heading">
		<h2>{m.mensa_favorites()}</h2>
	</div>
	{#if !orderedServices.some((service) => service.isFavorite)}
		<p class="muted">{m.mensa_no_favorites()}</p>
	{/if}
	<div class="unified-services">
		{#each orderedServices as service (service.id)}
			<div class={['unified-service-row', { 'is-fav': Boolean(service.isFavorite) }]}>
				<button
					class="favorite-row"
					onclick={() => {
						chooseMenuForPlace(service);
						show('menu');
					}}><span>{service.name}</span></button
				>
				<button
					class="icon-action"
					aria-label={`${service.isFavorite ? m.mensa_unfavorite() : m.mensa_favorite()}: ${service.name}`}
					onclick={() => toggleFavorite(service)}
				>
					{#if service.isFavorite}<IconStarFill style="color:var(--accent-text)" />{:else}<IconStar
						/>{/if}
				</button>
			</div>
		{/each}
	</div>
{/snippet}

{#snippet sentOrder(what: OrderSummary)}
	<p class="muted">
		<Pieces parts={[formattedDate(what.day), what.when, what.place].filter(Boolean).join(' · ')} />
	</p>
	<ul class="reservation-dishes">
		{#each what.dishes as name, index (index)}
			{@const dish = what.held?.[index]}
			<li>
				{name}{#if dish}<AllergenWarnings
						dish={details.joined(dish)}
						{allergenIds}
						details={details.state(dish.id)}
					/>{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet dishDetailBody(showHeading: boolean)}
	{#if detailDishId !== undefined && currentDish}
		{@const detailPhotoUrl =
			realDishImageUrl(selectedDetail?.image) ??
			(currentDishMealEntry ? realDishImageUrl(currentDishMealEntry.dish.image) : null)}
		{@const detailFallbackArt = dishIllustrationUrl(
			detailDishId,
			currentDish.name,
			currentDishMealEntry?.courseId ?? catalogDishFallback?.dishType?.id
		)}
		{@const detailCustomLetters =
			currentDishMealEntry?.dish.customLetters ??
			(catalogDishFallback?.id === detailDishId ? catalogDishFallback.customLetters : [])}
		{@const detailQty = cart[detailDishId] ?? 0}
		{@const detailSaved = favoriteDishIds.includes(detailDishId)}
		{#if showHeading}
			<div class="panel-heading">
				<h2>{formatDishName(currentDish.name)}</h2>
				<button
					class="icon-action"
					aria-label={m.ui_close()}
					onclick={() => (detailDishId = undefined)}><IconX /></button
				>
			</div>
		{/if}
		{#if activeDishList.length > 1 && activeDishIndex >= 0}
			<div class="detail-nav">
				<button
					type="button"
					class="icon-action"
					disabled={!prevDish}
					aria-label={m.mensa_dish_previous()}
					onclick={() => prevDish && stepDish(prevDish)}
				>
					<IconCaretLeft />
				</button>
				<span class="detail-nav-count">{activeDishIndex + 1} / {activeDishList.length}</span>
				<button
					type="button"
					class="icon-action"
					disabled={!nextDish}
					aria-label={m.mensa_dish_next()}
					onclick={() => nextDish && stepDish(nextDish)}
				>
					<IconCaretRight />
				</button>
			</div>
		{/if}
		<img
			class:detail-art={!detailPhotoUrl}
			class="detail-photo"
			src={detailPhotoUrl ?? detailFallbackArt}
			alt={formatDishName(currentDish.name)}
			loading={detailPhotoUrl ? 'lazy' : undefined}
			decoding="async"
			onerror={(event) => {
				const img = event.currentTarget as HTMLImageElement;
				if (img.src !== detailFallbackArt) {
					img.classList.add('detail-art');
					img.src = detailFallbackArt;
				}
			}}
		/>
		{#if detailCustomLetters.length}
			<p class="detail-badges">{detailCustomLetters.map((letter) => letter.label).join(' · ')}</p>
		{/if}
		<div class="detail-actions">
			{#if currentDishMealEntry && currentDishAvailability}
				{#if canBuildOrder && currentDishAvailability.kind === 'orderable'}
					{#if detailQty > 0 && onePerCourse}
						<Button
							size="sm"
							variant="tonal"
							onclick={() => detailDishId !== undefined && addDish(detailDishId, -1)}
						>
							{m.mensa_remove_order()}
						</Button>
					{:else if detailQty > 0 && !onePerCourse}
						<div class="detail-qty-stepper">
							<button
								type="button"
								class="icon-action"
								aria-label={m.mensa_remove_order()}
								onclick={() => detailDishId !== undefined && addDish(detailDishId, -1)}
								><IconMinus /></button
							>
							<strong>{detailQty}</strong>
							<button
								type="button"
								class="icon-action"
								aria-label={m.mensa_add_order()}
								onclick={() => detailDishId !== undefined && addDish(detailDishId, 1)}
								><IconPlus /></button
							>
						</div>
					{:else}
						<Button
							size="sm"
							variant="solid"
							icon={IconPlus}
							onclick={() => detailDishId !== undefined && addDish(detailDishId, 1)}
						>
							{m.mensa_add_order()}
						</Button>
					{/if}
				{:else if orderAvailability.kind === 'signed_out'}
					<Button size="sm" variant="tonal" onclick={openSignIn}>
						{m.mensa_sign_in()}
					</Button>
				{:else if currentDishAvailability.kind === 'only_at'}
					<span class="availability-note"
						>{m.mensa_dish_only_at({ building: currentDishAvailability.building })}</span
					>
				{:else if currentDishAvailability.kind === 'not_for_takeaway'}
					<span class="availability-note">{m.mensa_dish_not_for_takeaway()}</span>
				{/if}
			{/if}
			{#if scope}
				<Button
					size="sm"
					variant={canBuildOrder && currentDishAvailability?.kind === 'orderable' && detailQty === 0
						? 'ghost'
						: 'tonal'}
					icon={detailSaved ? IconStarFill : IconStar}
					onclick={() =>
						detailDishId !== undefined && toggleDishFavorite(detailDishId, currentDish.name)}
				>
					{detailSaved ? m.mensa_unsave_dish() : m.mensa_save_dish()}
				</Button>
			{/if}
		</div>
		{#if selectedDetail?.netQuantityRaw && selectedDetail.netQuantityRaw > 0}
			<p class="muted">
				{m.mensa_dish_weight({ weight: Math.round(selectedDetail.netQuantityRaw) })}
			</p>
		{/if}
		{#if detailState === 'loading'}
			<p class="muted">{m.mensa_dish_loading()}</p>
		{:else if detailError}
			<Banner tone="warning" message={detailError}>
				{#snippet actions()}
					<Button size="sm" variant="outline" onclick={() => details.retry()}>
						{m.mensa_refresh()}
					</Button>
				{/snippet}
			</Banner>
		{/if}
		{@const detailDescription = cleanDishDescription(selectedDetail?.description)}
		{#if detailDescription}<p>{detailDescription}</p>{/if}
		{@const majorAllergens = currentDishAllergens.majorAllergens.filter(
			(item) => !isFrozenNotice(item)
		)}
		{@const traceAllergens = currentDishAllergens.traceAllergens.filter(
			(item) => !isFrozenNotice(item)
		)}
		{#if dishAllergenSeverity(currentDishAllergens, allergenIds) !== 'none'}
			<div class="detail-flags"><AllergenWarnings dish={currentDishAllergens} {allergenIds} /></div>
		{/if}
		{@const remark = currentDishEntry && details.remark(currentDishEntry)}
		{#if detailState !== 'loading' && (currentDishAllergens.allergensMissing || remark === 'missing')}
			<p class="muted">{m.mensa_allergens_missing()}</p>
		{:else if currentDishEntry && (detailState === 'failed' || remark === 'failed')}
			<p class="muted">{m.mensa_allergens_menu_only()}</p>
		{:else if remark === 'none'}
			<p class="muted">{m.mensa_allergens_none()}</p>
		{/if}
		{#if majorAllergens.length}
			<div class="detail-allergens">
				<strong>{m.mensa_allergens()}</strong>
				<AllergenIcons items={majorAllergens} />
			</div>
		{/if}
		{#if traceAllergens.length}
			<div class="detail-allergens">
				<strong>{m.mensa_traces()}</strong>
				<AllergenIcons items={traceAllergens} />
			</div>
		{/if}
		{#if selectedDetail?.ingredients?.length}
			<h4>{m.mensa_ingredients()}</h4>
			<ul>
				{#each selectedDetail.ingredients as ingredient (`${ingredient.id}-${ingredient.name}`)}
					{@const cleanIng = plainMensaHtml(ingredient.cleanName || ingredient.name)}
					{@const cleanQty = plainMensaHtml(ingredient.cleanQuantity || ingredient.quantity)}
					{#if cleanIng}
						<li>
							{[formatDishName(cleanIng), cleanQty].filter(Boolean).join(' · ')}
						</li>
					{/if}
				{/each}
			</ul>
		{/if}
		{#if selectedDetail?.displayNutritionalValues && selectedDetail.nutritionalValues?.data.length}
			<h4>{m.mensa_nutrition()}</h4>
			<table class="nutrition-table">
				<thead>
					<tr>
						<th scope="col"></th>
						<th scope="col">{m.mensa_dish_nutrition_portion()}</th>
						<th scope="col">{m.mensa_dish_nutrition_100g()}</th>
					</tr>
				</thead>
				<tbody>
					{#each selectedDetail.nutritionalValues.data as row (row.field || row.name)}
						<tr>
							<th scope="row">{plainMensaHtml(row.name)}</th>
							<td>{formatNutritionAmount(row.rawPortionValue, row.unit)}</td>
							<td>{formatNutritionAmount(row.raw100gValue, row.unit)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		{/if}
		{#if selectedDetail?.nutritionalDeclaration?.data.length}
			<h4>{m.mensa_dish_gda()}</h4>
			<div class="gda-list">
				{#each selectedDetail.nutritionalDeclaration.data as item (item.field || item.name)}
					{@const pct = Math.max(0, Math.min(100, item.percentage ?? 0))}
					<div class="gda-item">
						<div class="gda-head">
							<span>{plainMensaHtml(item.name)}</span>
							<small
								>{[item.value, item.percentage != null ? `${Math.round(item.percentage)}%` : null]
									.filter(Boolean)
									.join(' · ')}</small
							>
						</div>
						<div
							class="gda-track"
							role="progressbar"
							aria-label={plainMensaHtml(item.name)}
							aria-valuenow={Math.round(pct)}
							aria-valuemin={0}
							aria-valuemax={100}
						>
							<div class="gda-fill" style:width="{pct}%"></div>
						</div>
					</div>
				{/each}
			</div>
		{/if}
	{/if}
{/snippet}

{#snippet failed({ text, reason }: OrderFailure)}
	{text}
	{#if reason}<p>«{reason}»</p>{/if}
{/snippet}

{#snippet cartRows()}
	{#each selectedItems as dish (dish.id)}
		{@const dishTitle = formatDishName(dish.name)}
		<div class="cart-row">
			<span
				>{dishTitle}<AllergenWarnings {dish} {allergenIds} details={details.state(dish.id)} /></span
			>
			<div>
				{#if onePerCourse}
					<button
						type="button"
						class="cart-remove-btn"
						aria-label={`${m.mensa_remove_order()}: ${dishTitle}`}
						onclick={() => addDish(dish.id, -1)}><IconTrash /></button
					>
				{:else}
					<button
						type="button"
						aria-label={`${m.mensa_remove_order()}: ${dishTitle}`}
						onclick={() => addDish(dish.id, -1)}><IconMinus /></button
					><b>{cart[dish.id]}</b><button
						type="button"
						aria-label={`${m.mensa_add_order()}: ${dishTitle}`}
						onclick={() => addDish(dish.id, 1)}><IconPlus /></button
					>
				{/if}
			</div>
		</div>
	{/each}
{/snippet}

<!-- Below 1024 px a pull refreshes, in place of the button. -->
<PullToRefresh onrefresh={refresh} {refreshing}>
	<Page width="dashboard">
		<PageHeader
			title={m.mensa_title()}
			back={{ href: shellHref('services'), label: m.shell_services() }}
			iconActions
		>
			{#snippet actions()}
				<ReloadButton onrefresh={refresh} {refreshing} />
			{/snippet}
		</PageHeader>

		<div class="views" bind:this={viewTabs} {@attach measurePage}>
			<Tabs
				label={m.mensa_title()}
				value={view}
				items={[
					{ value: 'menu', label: m.mensa_menu() },
					{ value: 'catalog', label: m.mensa_catalog_tab() },
					{ value: 'orders', label: m.mensa_orders() },
					{ value: 'preferences', label: m.mensa_preferences() }
				]}
				fill={compact.current}
				dense={compact.current}
				onchange={selectView}
			/>
		</div>

		<div class="view" {@attach swipeSteps(swipeView)}>
			{#if scope && account.error && (account.data || !ended)}
				<div class="link-notice">
					{#if account.data && (ended || relinking)}
						<section class="panel login-card">
							<h2>{m.mensa_account()}</h2>
							{@render signInForm(ended ? m.mensa_link_ended() : undefined)}
						</section>
					{:else}
						{#snippet again()}
							<Button variant="ghost" size="sm" onclick={() => (relinking = true)}>
								{m.common_link_again()}
							</Button>
						{/snippet}
						<ErrorState
							variant="stale"
							message={offline ? errorMessage(account.error) : m.common_link_unclear()}
							updatedAt={account.updatedAt ? new Date(account.updatedAt) : undefined}
							onretry={() => account.refresh()}
							retrying={account.refreshing}
							action={!offline && account.data ? again : undefined}
						/>
					{/if}
				</div>
			{/if}

			{#if unclear.length > 0 && !(orderOpen && unclearShown)}
				<Banner
					tone="warning"
					title={m.mensa_order_unclear_title()}
					message={m.mensa_order_unclear_body()}
					role="status"
				>
					{#snippet actions()}
						{#if view !== 'orders'}
							<Button size="sm" variant="tonal" onclick={showOrders}>{m.mensa_orders()}</Button>
						{/if}
					{/snippet}
				</Banner>
			{/if}

			{#if notice}
				<Banner
					tone="success"
					message={notice}
					role="status"
					ondismiss={() => {
						notice = '';
						placedOrderId = null;
					}}
				>
					{#snippet actions()}
						{#if justPlacedOrder}
							<Button
								size="sm"
								variant="tonal"
								onclick={() => {
									notice = '';
									openReservationDetail(justPlacedOrder);
								}}>{m.mensa_orders_view_order()}</Button
							>
						{:else if placedOrderId !== null}
							<Button
								size="sm"
								variant="tonal"
								onclick={() => {
									notice = '';
									show('orders');
								}}>{m.mensa_orders()}</Button
							>
						{/if}
					{/snippet}
				</Banner>
			{/if}
			{#if orderError}<Banner tone="danger" role="alert" ondismiss={() => (orderError = undefined)}
					>{@render failed(orderError)}</Banner
				>{/if}

			{#if menus.error && !menus.data}
				<ErrorState
					title={m.mensa_load_failed()}
					message={mensaError(menus.error)}
					onretry={() => menus.refresh()}
					retrying={menus.refreshing}
				/>
			{:else if !menus.data || menusGate.visible}
				{@render loading(menusGate)}
			{:else if view === 'menu'}
				<div class="workspace">
					<section class="menu-column" aria-label={m.mensa_menu()}>
						{#if isNarrow}
							<ListGroup label={m.mensa_choose_place()}>
								{@render placeRow(() => (placesOpen = true), 'dialog')}
								{#if askSignIn && account.status !== 'pending' && (scheduleReady || schedule.error)}
									<ListRow
										title={m.mensa_account()}
										description={m.mensa_account_for_orders()}
										icon={IconBasket}
										iconTone="accent"
										onclick={openSignIn}
										aria-haspopup="dialog"
									>
										{#snippet trailing()}<span class="change">{m.mensa_sign_in_short()}</span
											>{/snippet}
									</ListRow>
								{/if}
							</ListGroup>
						{/if}

						{#if scheduleReady && dates.length}
							<div class="when">
								<nav class="day-strip" aria-label={m.mensa_pick_day()}>
									{#each dates as item (item.key)}
										<button
											class:active={date === item.key}
											aria-pressed={date === item.key}
											title={fullDay(item.day.date, item.key)}
											onclick={() => selectDate(item.key)}
										>
											<span class="day-name" aria-hidden="true"
												>{dayName(item.day.date, item.key)}</span
											>
											<strong aria-hidden="true">{dayNumber(item.day.date)}</strong>
											<span class="sr-only">{fullDay(item.day.date, item.key)}</span>
											{#if someDaysOnly && bookableDates.has(item.key)}
												<span class="day-bookable" title={m.mensa_day_bookable()}>
													<IconBasket aria-hidden="true" />
													<span class="sr-only">{m.mensa_day_bookable()}</span>
												</span>
											{/if}
										</button>
									{/each}
								</nav>
								{#if visibleMeals.length > 1}
									<div class="meals">
										<SegmentedControl
											label={m.mensa_pick_meal()}
											options={visibleMeals.map((meal) => ({
												value: String(meal.id),
												label: meal.name
											}))}
											value={String(mealId)}
											full
											onchange={(id) => selectMeal(Number(id))}
										/>
									</div>
								{/if}
							</div>
						{/if}

						<!-- The day and meal pickers above come with the schedule: the order's banner waits for it
				     too, or the pickers would push it down as they arrive. No schedule coming (it failed):
				     no pickers to wait for. -->
						{#if scheduleReady || schedule.error}
							{#if orderAvailability.kind === 'already_booked'}
								<Banner tone="info" message={m.mensa_order_already_booked()}>
									{#snippet actions()}
										<Button
											size="sm"
											variant="tonal"
											onclick={() => openReservationDetail(orderAvailability.reservation)}
											>{m.mensa_orders_view_order()}</Button
										>
									{/snippet}
								</Banner>
							{:else if orderAvailability.kind === 'signed_out' && !askSignIn}
								<Banner
									tone="neutral"
									message={ended ? m.mensa_link_ended() : m.mensa_sign_in_required()}
								>
									{#snippet actions()}
										<Button size="sm" variant="tonal" onclick={openSignIn}
											>{m.mensa_sign_in_short()}</Button
										>
									{/snippet}
								</Banner>
							{:else if orderAvailability.kind === 'services_error'}
								<Banner tone="warning" message={m.mensa_order_failed()}>
									{#snippet actions()}
										<Button size="sm" variant="outline" onclick={() => services.refresh()}
											>{m.mensa_refresh()}</Button
										>
									{/snippet}
								</Banner>
							{:else if orderAvailability.kind === 'unavailable' && currentDay}
								<Banner tone="neutral" message={m.mensa_order_unavailable()} />
							{/if}
						{/if}

						{#if schedule.error && !schedule.data}
							<ErrorState
								title={m.mensa_load_failed()}
								message={mensaError(schedule.error)}
								onretry={() => schedule.refresh()}
								retrying={schedule.refreshing}
							/>
						{:else if !scheduleReady}
							{@render loading(scheduleGate)}
						{:else if !currentDay}
							<EmptyState icon={IconBasket} title={m.mensa_no_menu()} body={m.mensa_no_menu_hint()}>
								{#snippet action()}
									<img
										class="tray-empty-art"
										src={MENSA_TRAY_ART.cutlery}
										alt=""
										aria-hidden="true"
									/>
								{/snippet}
							</EmptyState>
						{:else}
							<DishCourses {courses} {folds}>
								{#snippet notice()}
									{#if hiddenMenuDishCount > 0}
										<Banner
											tone="neutral"
											message={m.mensa_allergens_hidden_count({
												hidden: hiddenMenuDishCount,
												total: totalMealDishCount
											})}
										/>
									{/if}
								{/snippet}
								{#snippet empty()}
									<EmptyState icon={IconInfo} title={m.mensa_allergens_all_hidden()} />
								{/snippet}
								{#snippet row(dish, course)}
									{@const availability = dishAvailabilityAt(
										dish.name,
										course.name,
										menuId,
										currentMenu?.name,
										selectedPlaceOption
									)}
									{@const inCart = (cart[dish.id] ?? 0) > 0}
									{@const saved = favoriteDishIds.includes(dish.id)}
									<DishRow
										{dish}
										courseId={course.id}
										{allergenIds}
										selected={detailDishId === dish.id}
										dimmed={availability.kind !== 'orderable'}
										note={availability.kind === 'only_at'
											? m.mensa_dish_only_at({ building: availability.building })
											: availability.kind === 'not_for_takeaway'
												? m.mensa_dish_not_for_takeaway()
												: undefined}
										onopen={() =>
											(detailDishId = detailDishId === dish.id && !isNarrow ? undefined : dish.id)}
									>
										{#snippet actions()}
											{#if canBuildOrder && availability.kind === 'orderable'}
												<button
													class="icon-action"
													class:chosen={inCart}
													aria-label={inCart
														? m.mensa_take_out({ dish: formatDishName(dish.name) })
														: `${m.mensa_add_order()}: ${formatDishName(dish.name)}`}
													onclick={() => addDish(dish.id, inCart ? -1 : 1)}
													>{#if inCart}{#if !onePerCourse}<span>{cart[dish.id]}</span
															>{/if}<IconCheck />{:else}<IconPlus />{/if}</button
												>
											{/if}
											{#if scope}
												<button
													class="icon-action"
													aria-label={`${saved ? m.mensa_unsave_dish() : m.mensa_save_dish()}: ${formatDishName(dish.name)}`}
													onclick={() => toggleDishFavorite(dish.id, dish.name)}
													>{#if saved}<IconStarFill
															style="color:var(--accent-text)"
														/>{:else}<IconStar />{/if}</button
												>
											{/if}
										{/snippet}
									</DishRow>
								{/snippet}
							</DishCourses>
						{/if}

						<!-- What was chosen and the way on, in sight from any dish; the list itself stands after them. -->
						{#if selectedDishCount > 0 && canBuildOrder}
							<ActionBar>
								<div class="cart-meta">
									<strong>{m.mensa_cart_count({ count: selectedDishCount })}</strong>
									{#if pricingBusy}
										<small>{m.mensa_pricing_checking()}</small>
									{:else if cartPricingError}
										<small class="error">{cartPricingError.text}</small>
										{#if cartPricingError.reason}<small class="reason"
												>«{cartPricingError.reason}»</small
											>{/if}
									{:else if total !== undefined && total > 0 && currentService?.payments?.viewPrices === true}
										<small>{money(total)}</small>
									{/if}
									<div class="warnings">
										<AllergenWarnings dish={orderAllergens} {allergenIds} details={orderDetails} />
									</div>
								</div>
								{#snippet actions()}
									<Button
										variant="solid"
										disabled={pricingBusy || Boolean(cartPricingError)}
										aria-keyshortcuts="O"
										onclick={reviewOrder}>{m.mensa_review_order()}</Button
									>
								{/snippet}
							</ActionBar>
						{/if}
					</section>

					{#if !isNarrow}
						<aside class="side-column">
							{#if account.data}{@render accountRow(account.data.name, !!account.data.barcode)}{/if}
							{#if dishBeside}
								<div class="beside">
									<ListGroup label={m.mensa_choose_place()}
										>{@render placeRow(changePlace)}</ListGroup
									>
									<section class="panel dish-detail">
										{@render dishDetailBody(true)}
									</section>
								</div>
							{:else}
								<section class="panel places" class:alone={!account.data}>
									{@render placeChoice()}
								</section>
							{/if}

							{#if selectedDishCount > 0 && canBuildOrder}
								<section class="panel cart-card">
									<div class="panel-heading">
										<div class="cart-title-with-art">
											<img class="bag-art" src={MENSA_BAG_ART.simple} alt="" aria-hidden="true" />
											<h2>{m.mensa_order_heading()}</h2>
										</div>
									</div>
									{@render cartRows()}
									{#if pricingBusy}
										<p class="muted">{m.mensa_pricing_checking()}</p>
									{:else if total !== undefined && total > 0 && currentService?.payments?.viewPrices === true}
										<p class="total">
											<span>{m.mensa_price()}</span><strong>{money(total)}</strong>
										</p>
									{/if}
									{#if cfpSummary?.sum}
										<p class="cfp-row">
											<IconLeaf aria-hidden="true" />
											<span>
												<strong>{m.mensa_cfp_label()}:</strong>
												{[
													plainMensaHtml(`${cfpSummary.sum} ${cfpSummary.um ?? ''}`),
													plainMensaHtml(cfpSummary.equivalentPhrase)
												]
													.filter(Boolean)
													.join(' · ')}
											</span>
										</p>
									{/if}
									{#if cartPricingError}
										<Banner tone="danger" role="alert">{@render failed(cartPricingError)}</Banner>
									{/if}
								</section>
							{/if}

							{#if account.data && services.data?.length}
								<section class="panel favorites-card">{@render savedPlaces(services.data)}</section>
							{/if}
						</aside>
					{/if}
				</div>
			{:else if view === 'catalog'}
				<CatalogView
					dishes={catalogDishes}
					loading={catalog.status === 'pending'}
					error={catalog.error}
					retrying={catalog.refreshing}
					onretry={() => catalog.refresh()}
					{allergenIds}
					{hideMatchingDishes}
					openDishId={detailDishId}
					{favoriteDishIds}
					canFavorite={Boolean(scope)}
					ontoggleFavorite={(dish) => toggleDishFavorite(dish.id, dish.name)}
					onopenDish={(dish, orderedList) => {
						catalogDishSequence = orderedList;
						catalogDishFallback = dish;
						detailDishId = dish.id;
					}}
					formatMoney={money}
					formatError={mensaError}
				/>
			{:else if view === 'preferences'}
				<div class="preference-layout">
					<section class="panel preferences-panel">
						<div class="preference-header">
							<div class="preference-heading">
								<h2 id="mensa-allergens">{m.mensa_allergens_section_allergens()}</h2>
								<p>{m.mensa_preferences_hint()}</p>
							</div>
							{#if allergenIds.length > 0}
								<Button variant="ghost" size="sm" onclick={clearAllergenSelection}>
									{m.mensa_allergens_clear()}
								</Button>
							{/if}
						</div>
						{#if allergens.error && !allergens.data}
							<ErrorState
								title={m.mensa_allergens_load_failed()}
								message={mensaError(allergens.error)}
								onretry={() => allergens.refresh()}
								retrying={allergens.refreshing}
							/>
						{:else if allergens.data}
							{@render allergenChips(allergyOptions, 'mensa-allergens')}
							{#if dietaryContentOptions.length}
								<h3 class="allergen-section-title" id="mensa-diet">
									{m.mensa_allergens_section_diet()}
								</h3>
								{@render allergenChips(dietaryContentOptions, 'mensa-diet')}
							{/if}
							{#if allergenIds.length > 0}
								<Switch
									checked={hideMatchingDishes}
									label={m.mensa_allergens_hide_title()}
									description={m.mensa_allergens_hide_body()}
									onchange={(event) => {
										void persistAllergenPrefs(allergenIds, event.currentTarget.checked);
									}}
								/>
							{/if}
						{:else}
							<p class="muted">{m.mensa_loading()}</p>
						{/if}
						<p class="muted allergen-disclaimer">{m.mensa_allergens_disclaimer()}</p>
					</section>
					{#if scope}
						<section class="panel preferences-panel">
							<SectionHeader title={m.mensa_favorite_dishes()} />
							{#if !preferencesRead}
								<p class="muted">{m.mensa_loading()}</p>
							{:else if favoriteDishes.length === 0}
								<EmptyState
									icon={IconStar}
									title={m.mensa_favorite_dishes_empty()}
									body={m.mensa_favorite_dishes_hint()}
								/>
							{:else}
								{#each favoriteDishes as fav (fav.id)}
									<div class="favorite-dish-item">
										<button
											class="favorite-dish-open"
											onclick={() => {
												detailDishId = fav.id;
												show('menu');
											}}
										>
											<img
												class="favorite-dish-art"
												src={dishIllustrationUrl(fav.id, fav.name)}
												alt=""
												decoding="async"
											/>
											<span
												>{fav.name
													? formatDishName(fav.name)
													: `${m.mensa_dish_details()} #${fav.id}`}</span
											>
											<IconArrowRight />
										</button>
										<button
											class="icon-action"
											aria-label={fav.name
												? `${m.mensa_unsave_dish()}: ${formatDishName(fav.name)}`
												: m.mensa_unsave_dish()}
											onclick={() => toggleDishFavorite(fav.id, fav.name)}
										>
											<IconX />
										</button>
									</div>
								{/each}
							{/if}
						</section>
					{/if}
				</div>
			{:else if !account.data}
				<EmptyState icon={IconBasket} title={m.mensa_sign_in_orders()}>
					{#snippet action()}
						<Button variant="solid" onclick={openSignIn}>{m.mensa_sign_in_short()}</Button>
					{/snippet}
				</EmptyState>
			{:else if orders.error && !orders.data}
				<ErrorState
					title={m.mensa_orders_load_failed()}
					message={mensaError(orders.error)}
					onretry={() => orders.refresh()}
					retrying={orders.refreshing}
				/>
			{:else if orders.data && !ordersGate.visible}
				{@const shownOrders =
					ordersTab === 'active' ? reservationGroups.active : reservationGroups.history}
				<section class="orders-panel">
					{@render accountRow(account.data.name, !!account.data.barcode)}
					<SectionHeader title={m.mensa_reservations()} />
					<SegmentedControl
						label={m.mensa_reservations()}
						options={[
							{
								value: 'active',
								label: `${m.mensa_orders_active()} (${reservationGroups.active.length})`
							},
							{
								value: 'history',
								label: `${m.mensa_orders_history()} (${reservationGroups.history.length})`
							}
						]}
						bind:value={ordersTab}
					/>

					{#if shownOrders.length === 0}
						<EmptyState
							icon={IconBasket}
							title={ordersTab === 'active'
								? m.mensa_orders_active_empty()
								: m.mensa_no_reservations()}
							body={m.mensa_order_empty_hint()}
						>
							{#snippet action()}
								<Button variant="tonal" onclick={() => show('menu')}>{m.mensa_browse_menu()}</Button
								>
							{/snippet}
						</EmptyState>
					{:else}
						<div class="order-list">
							{#each shownOrders as order (order.id)}
								{@const serviceLine = [
									pickupPoints[order.id] ?? order.service?.canteen,
									order.service?.shift
								]
									.filter(Boolean)
									.join(' · ')}
								{@const orderHasBarcode = canShowReservationBarcode(order)}
								<article class="panel reservation-card">
									<div class="panel-heading">
										<div>
											<p class="eyebrow"><Pieces parts={serviceLine || m.mensa_title()} /></p>
											<h2>
												{(order.menu && menuDisplayName(order.menu)) ||
													order.mealType?.name ||
													m.mensa_order_heading()}
											</h2>
										</div>
										<span class="status" style={statusBadgeStyle(order.status?.statusColor)}
											>{localizeReservationStatus(order.status, getLocale(), {
												confirmed: m.mensa_order_sent(),
												status: m.mensa_status()
											})}</span
										>
									</div>
									<p>
										<Pieces
											parts={[formattedDate(order.date || ''), order.mealType?.name]
												.filter(Boolean)
												.join(' · ')}
										/>
									</p>
									<ul class="reservation-dishes">
										{#each order.dishes as dish, dishIndex (`${order.id}-${dish.id}-${dishIndex}`)}
											<li>
												{#if dish.qty && dish.qty > 1}<strong>{dish.qty} ×</strong>
												{/if}{formatDishName(dish.name)}<AllergenWarnings
													dish={details.joinedPlaced(dish)}
													{allergenIds}
													details={details.state(dish.id)}
												/>
											</li>
										{/each}
									</ul>
									{#if order.cfp?.values?.finalValue}
										<p class="cfp-row">
											<IconLeaf aria-hidden="true" />
											<span>
												<strong>{m.mensa_cfp_label()}:</strong>
												{`${order.cfp.values.finalValue} ${order.cfp.values.um ?? ''}`.trim()}
											</span>
										</p>
									{/if}
									{#if ordersTab === 'active' && orderHasBarcode}
										<BarcodeCard
											value={reservationBarcodeValue(order)}
											label={m.mensa_orders_barcode_label()}
											compact
										/>
									{/if}
									{#if order.code}
										<p>
											<span class="muted">{m.mensa_order_code()}</span> <code>{order.code}</code>
										</p>
									{/if}
									<div class="reservation-actions">
										<Button
											variant="tonal"
											size="sm"
											icon={orderHasBarcode ? IconBarcode : undefined}
											onclick={() => openReservationDetail(order)}
										>
											{orderHasBarcode ? m.mensa_orders_show_barcode() : m.mensa_orders_details()}
										</Button>
										{#if order.status?.deletable}
											<Button variant="ghost" size="sm" onclick={() => requestCancelOrder(order)}
												>{m.mensa_cancel()}</Button
											>
										{/if}
									</div>
								</article>
							{/each}
						</div>
					{/if}
				</section>
			{:else}{@render loading(ordersGate)}{/if}
		</div>
	</Page>
</PullToRefresh>

<Overlay
	open={Boolean((isNarrow || view !== 'menu') && detailDishId !== undefined && currentDish)}
	title={currentDish ? formatDishName(currentDish.name) : m.mensa_dish_details()}
	wide="side"
	onclose={() => (detailDishId = undefined)}
>
	<div class="dish-detail-modal">
		{@render dishDetailBody(false)}
	</div>
</Overlay>

<Overlay bind:open={placesOpen} title={m.mensa_place_and_menu()} size="sm">
	<div class="places-sheet">
		{@render placeChoice()}
		{#if account.data && services.data?.length}
			<section class="saved-places">{@render savedPlaces(services.data)}</section>
		{/if}
	</div>
	{#snippet footer()}
		<Button variant="solid" full onclick={() => (placesOpen = false)}
			>{m.mensa_browse_menu()}</Button
		>
	{/snippet}
</Overlay>

<Overlay bind:open={signInOpen} title={m.mensa_account()} size="sm">
	<div class="sign-in-sheet">
		{@render signInForm(ended ? m.mensa_link_ended() : undefined)}
	</div>
</Overlay>

{#if account.data}
	<Overlay bind:open={accountOpen} title={m.mensa_account()} subtitle={account.data.name} size="sm">
		<div class="account-window">
			{#if account.data.barcode}<BarcodeCard value={account.data.barcode} large />{/if}
			<p class="muted">{account.data.email}</p>
		</div>
		{#snippet footer()}
			<Button
				variant="tonal"
				onclick={() => {
					accountOpen = false;
					signOutConfirmOpen = true;
				}}>{m.mensa_sign_out()}</Button
			>
			<Button
				variant="tonal"
				onclick={() => {
					accountOpen = false;
					manageAccountOpen = true;
				}}>{m.mensa_manage_account()}</Button
			>
		{/snippet}
	</Overlay>
{/if}

{#if scope && account.data}
	<AccountManageDialog
		bind:open={manageAccountOpen}
		{scope}
		account={account.data}
		onupdated={async (msg) => {
			placedOrderId = null;
			notice = msg;
			await account.refresh();
		}}
		formatError={mensaError}
	/>
{/if}

<SignUpDialog
	bind:open={signUpOpen}
	defaultUsername={scope?.account.username ?? ''}
	onactivated={completeSignUpSignIn}
/>

<!-- Once open it stays, whatever the canteen offers meanwhile: it may be telling of an order without an answer. -->
{#if currentService || orderOpen}
	<Dialog
		bind:open={orderOpen}
		title={m.mensa_review_order()}
		size="md"
		readFirst
		dismissible={!placingOrder}
		onclose={() => (orderOpen = false)}
	>
		{#if unclearShown}
			<Outcome
				icon={IconWarning}
				tone="warning"
				title={m.mensa_order_unclear_title()}
				body={m.mensa_order_unclear_body()}
			>
				{#each shown as sent (sent.at)}{@render sentOrder(sent.what)}{/each}
				{#if said}<p>«{said}»</p>{/if}
			</Outcome>
		{:else}
			<div class="order-dialog-body">
				{@render cartRows()}
				{#if turns.length === 1}
					<p class="summary-kv">
						<span class="muted">{m.mensa_pickup_time()}</span>
						<strong>
							{turns[0].name || m.mensa_pickup_time()}{!turns[0].bookable
								? ` · ${m.mensa_takeaway_slot_full()}`
								: ''}
						</strong>
					</p>
				{:else if turns.length > 1}
					<div class="select-control">
						<span>{m.mensa_pickup_time()}</span>
						<div class="slot-list" role="radiogroup" aria-label={m.mensa_pickup_time()}>
							{#each turns as slot (slot.id)}
								<button
									type="button"
									class:active={selectedSlot === slot.id}
									role="radio"
									aria-checked={selectedSlot === slot.id}
									disabled={!slot.bookable || placingOrder}
									onclick={() => (selectedSlot = slot.id)}
								>
									<span>{slot.name || m.mensa_pickup_time()}</span>
									{#if !slot.bookable}
										<small>{m.mensa_takeaway_slot_full()}</small>
									{/if}
								</button>
							{/each}
						</div>
					</div>
				{/if}
				{#if pickupPlaces.length === 1}
					<p class="summary-kv">
						<span class="muted">{m.mensa_pickup_place()}</span>
						<strong>{pickupPlaces[0].name}</strong>
					</p>
				{:else if pickupPlaces.length > 1}
					<label class="select-control"
						><span>{m.mensa_pickup_place()}</span><select bind:value={selectedPlace}
							>{#each pickupPlaces as place (place.id)}<option value={place.id}>{place.name}</option
								>{/each}</select
						></label
					>
				{/if}
				{#if userRequestsEnabled(currentService)}
					<label class="select-control"
						><span>{m.mensa_order_note()}</span><textarea
							bind:value={orderNote}
							rows="3"
							maxlength="300"
						></textarea></label
					>
				{/if}
				{#if pricingBusy}
					<p class="muted">{m.mensa_pricing_checking()}</p>
				{:else if total !== undefined && total > 0 && currentService?.payments?.viewPrices === true}
					<p class="total"><span>{m.mensa_price()}</span><strong>{money(total)}</strong></p>
				{/if}
				{#if cfpSummary?.sum}
					<p class="cfp-row">
						<IconLeaf aria-hidden="true" />
						<span>
							<strong>{m.mensa_cfp_label()}:</strong>
							{[
								plainMensaHtml(`${cfpSummary.sum} ${cfpSummary.um ?? ''}`),
								plainMensaHtml(cfpSummary.equivalentPhrase)
							]
								.filter(Boolean)
								.join(' · ')}
						</span>
					</p>
				{/if}
				<p class="muted">{m.mensa_takeaway_pay_at_till()}</p>
				{#if cartPricingError}
					<Banner tone="danger" role="alert">{@render failed(cartPricingError)}</Banner>
				{/if}
				{#if orderError}<Banner tone="danger" role="alert">{@render failed(orderError)}</Banner
					>{/if}
			</div>
		{/if}
		{#snippet footer()}
			{#if unclearShown}
				{#if !underway && sendable}
					<Button variant="ghost" loading={placingOrder} onclick={() => placeOrder(shown)}
						>{m.mensa_order_send_anyway()}</Button
					>
				{/if}
				<Button variant="solid" disabled={placingOrder} onclick={showOrders}
					>{m.mensa_orders()}</Button
				>
			{:else}
				<Button variant="ghost" disabled={placingOrder} onclick={() => (orderOpen = false)}
					>{m.ui_close()}</Button
				>
				<Button
					variant="solid"
					loading={placingOrder}
					disabled={placingOrder ||
						pricingBusy ||
						Boolean(cartPricingError) ||
						selectedSlot === undefined ||
						!turns.some((slot) => slot.id === selectedSlot && slot.bookable)}
					onclick={() => placeOrder()}>{m.mensa_place_order()}</Button
				>
			{/if}
		{/snippet}
	</Dialog>
{/if}

{#if activeOrderDetail}
	{@const detailServiceLine = [
		pickupPoints[activeOrderDetail.id] ?? activeOrderDetail.service?.canteen,
		activeOrderDetail.service?.shift
	]
		.filter(Boolean)
		.join(' · ')}
	<Dialog
		bind:open={detailOrderOpen}
		title={(activeOrderDetail.menu && menuDisplayName(activeOrderDetail.menu)) ||
			m.mensa_order_heading()}
		description={detailServiceLine || formattedDate(activeOrderDetail.date || '')}
		size="sm"
		onclosed={() => (activeOrderDetailId = null)}
	>
		<div class="order-dialog-body">
			<div class="order-detail-meta">
				<span class="status" style={statusBadgeStyle(activeOrderDetail.status?.statusColor)}
					>{localizeReservationStatus(activeOrderDetail.status, getLocale(), {
						confirmed: m.mensa_order_sent(),
						status: m.mensa_status()
					})}</span
				>
				<p class="muted">
					<Pieces
						parts={[formattedDate(activeOrderDetail.date || ''), activeOrderDetail.mealType?.name]
							.filter(Boolean)
							.join(' · ')}
					/>
				</p>
			</div>
			{#if canShowReservationBarcode(activeOrderDetail)}
				<BarcodeCard
					value={reservationBarcodeValue(activeOrderDetail)}
					label={m.mensa_orders_barcode_label()}
				/>
			{/if}
			{#if activeOrderDetail.deliveryAddress}
				<p class="muted">{activeOrderDetail.deliveryAddress}</p>
			{/if}
			{#if activeOrderDetail.code}
				<p>
					<span class="muted">{m.mensa_order_code()}</span> <code>{activeOrderDetail.code}</code>
				</p>
			{/if}
			<ul class="reservation-dishes">
				{#each activeOrderDetail.dishes as dish, dishIndex (`${activeOrderDetail.id}-${dish.id}-${dishIndex}`)}
					<li>
						{#if dish.qty && dish.qty > 1}<strong>{dish.qty} ×</strong>
						{/if}{formatDishName(dish.name)}<AllergenWarnings
							dish={details.joinedPlaced(dish)}
							{allergenIds}
							details={details.state(dish.id)}
						/>
					</li>
				{/each}
			</ul>
			{#if activeOrderDetail.cfp?.values?.finalValue}
				<p class="cfp-row">
					<IconLeaf aria-hidden="true" />
					<span>
						<strong>{m.mensa_cfp_label()}:</strong>
						{[
							plainMensaHtml(
								`${activeOrderDetail.cfp.values.finalValue} ${activeOrderDetail.cfp.values.um ?? ''}`
							),
							plainMensaHtml(activeOrderDetail.cfp.comparison?.equivalentPhrase)
						]
							.filter(Boolean)
							.join(' · ')}
					</span>
				</p>
			{/if}
		</div>
		{#snippet footer()}
			{#if activeOrderDetail.status?.deletable}
				<Button
					variant="danger"
					onclick={() => {
						if (activeOrderDetail) requestCancelOrder(activeOrderDetail);
					}}>{m.mensa_cancel()}</Button
				>
			{/if}
			<Button
				variant={activeOrderDetail.status?.deletable ? 'ghost' : 'tonal'}
				onclick={() => (detailOrderOpen = false)}>{m.ui_close()}</Button
			>
		{/snippet}
	</Dialog>
{/if}

<ConfirmDialog
	bind:open={cancelDialogOpen}
	title={m.mensa_cancel_title()}
	message={cancelledOrder}
	confirmLabel={m.mensa_cancel()}
	cancelLabel={m.mensa_cancel_keep()}
	tone="danger"
	onconfirm={confirmCancelOrder}
	errorMessage={(err) => mensaError(err)}
/>

<ConfirmDialog
	bind:open={signOutConfirmOpen}
	title={m.mensa_signout_title()}
	message={m.mensa_signout_body()}
	confirmLabel={m.mensa_sign_out()}
	onconfirm={logout}
	errorMessage={(err) => mensaError(err)}
/>

<style>
	/* As close under the title as any page's first part: no line stands between them here. */
	@media (width >= 600px) {
		.views {
			margin-block-start: calc(var(--sp-4) - var(--page-gap));
		}
	}
	.view {
		display: flex;
		flex-direction: column;
		gap: var(--page-gap);
		touch-action: pan-y pinch-zoom;
	}
	:global(html[data-pinched]) .view {
		touch-action: manipulation;
	}
	.workspace {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
		gap: var(--sp-5);
	}
	.menu-column {
		grid-template-columns: minmax(0, 1fr);
		container: menu-col / inline-size;
	}
	.menu-column > * {
		min-width: 0;
	}
	.side-column {
		align-self: stretch;
		align-content: start;
		grid-auto-rows: max-content;
		min-width: 0;
	}
	/* What was chosen, on one line; the choice itself opens from it. */
	.booklet {
		inline-size: 40px;
		block-size: 48px;
		object-fit: contain;
	}
	.change {
		color: var(--accent-text);
		font: var(--type-ui-strong);
	}
	.places-sheet,
	.places {
		display: grid;
		gap: var(--sp-5);
	}
	.saved-places {
		display: grid;
		gap: var(--sp-3);
	}
	.saved-places h2,
	.saved-places p {
		margin: 0;
	}
	/* The side column's only card stays in sight beside the dishes. */
	.places.alone {
		position: sticky;
		inset-block-start: calc(var(--shell-inset-top) + var(--sp-4));
	}
	.tray-empty-art {
		width: 96px;
		height: 96px;
		object-fit: contain;
	}
	.when {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-3) var(--sp-5);
	}
	.day-strip {
		display: flex;
		flex: 1 1 320px;
		gap: var(--sp-2);
		min-inline-size: 0;
		margin: -2px;
		padding: 2px;
		overflow-x: auto;
		scrollbar-width: none;
	}
	.day-strip::-webkit-scrollbar {
		display: none;
	}
	@media (width >= 600px) {
		.day-strip {
			flex-wrap: wrap;
		}
	}
	.day-strip button {
		position: relative;
		display: grid;
		flex: 1 0 max(60px, 4rem);
		justify-items: center;
		gap: 2px;
		align-content: start;
		padding: 8px 4px;
		border-radius: var(--r-md);
		background: var(--surface);
		color: var(--text);
		box-shadow: var(--inner-light);
		cursor: pointer;
		transition: background-color var(--dur-fast) var(--ease-out);
	}
	@media (hover: hover) {
		.day-strip button:hover {
			background: var(--surface-hover);
		}
	}
	.day-strip button.active {
		background: var(--container);
		color: var(--on-container);
	}
	.day-name {
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.day-name::first-letter {
		text-transform: uppercase;
	}
	.day-strip button.active .day-name {
		color: inherit;
	}
	.day-strip button > strong {
		font: var(--type-title-m);
		font-variant-numeric: tabular-nums;
	}
	.day-bookable {
		display: grid;
		color: var(--accent-text);
		font-size: 0.875rem;
	}
	.meals {
		flex: 1 1 100%;
	}
	@container menu-col (width >= 600px) {
		.day-strip button {
			max-inline-size: 7rem;
		}
		.meals {
			flex: 0 1 240px;
		}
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
	.select-control textarea {
		inline-size: 100%;
		border: 1px solid var(--hairline-strong);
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
	.icon-action:hover:not(:disabled) {
		background: var(--surface-hover);
		color: var(--text);
	}
	/* In the order: tinted and ticked as all that is chosen. */
	.icon-action.chosen,
	.icon-action.chosen:hover {
		background: var(--container);
		color: var(--on-container);
	}
	.icon-action:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}
	.eyebrow {
		color: var(--accent-text) !important;
		font: var(--type-meta);
		font-weight: 700;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.availability-note {
		inline-size: fit-content;
		padding: 1px var(--sp-2);
		border-radius: var(--r-xs);
		background: var(--surface-sunken);
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.panel {
		display: grid;
		gap: var(--sp-3);
		min-width: 0;
		padding: var(--sp-5);
		border: 1px solid var(--hairline);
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
		font: var(--type-title-s);
	}
	.panel-heading .eyebrow {
		margin-block-end: var(--sp-1);
	}
	.total {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--sp-3);
	}
	.total {
		padding-block-start: var(--sp-3);
		border-top: 1px solid var(--hairline);
	}
	.total span {
		color: var(--text-muted);
	}
	code {
		inline-size: fit-content;
		padding: var(--sp-2) var(--sp-3);
		border-radius: var(--r-sm);
		background: var(--surface);
		color: var(--text);
		font: var(--type-meta);
	}
	.login,
	.sign-in-sheet {
		display: grid;
		gap: var(--sp-4);
	}
	.account-window {
		display: grid;
		gap: var(--sp-3);
		text-align: center;
	}
	.unified-services {
		display: grid;
		gap: var(--sp-1);
	}
	.unified-service-row {
		display: flex;
		align-items: center;
		gap: var(--sp-1);
		border-radius: var(--r-sm);
	}
	.unified-service-row.is-fav {
		background: color-mix(in srgb, var(--container) 45%, transparent);
	}
	.favorite-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		flex: 1;
		min-width: 0;
		padding: var(--sp-2) var(--sp-3);
		border: 0;
		border-radius: var(--r-sm);
		background: transparent;
		color: var(--text);
		text-align: start;
		font: var(--type-body);
		cursor: pointer;
	}
	.favorite-row:hover,
	.favorite-dish-open:hover {
		background: var(--surface-hover);
	}
	.favorite-dish-item {
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		min-width: 0;
	}
	.favorite-dish-open {
		display: flex;
		align-items: center;
		flex: 1;
		min-width: 0;
		overflow: hidden;
		gap: var(--sp-3);
		padding: var(--sp-2) var(--sp-3);
		border: 0;
		border-radius: var(--r-sm);
		background: transparent;
		color: var(--text);
		text-align: start;
		font: var(--type-body);
		cursor: pointer;
	}
	.favorite-dish-open > span {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.favorite-dish-art {
		width: 40px;
		height: 40px;
		flex: 0 0 40px;
		border-radius: var(--r-sm);
		background: var(--container);
		object-fit: contain;
		padding: 3px;
	}
	.cart-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		padding-block: var(--sp-2);
		border-bottom: 1px solid var(--hairline);
	}
	.cart-row > span {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 3px;
		min-width: 0;
		flex: 1;
	}
	.cart-row > div {
		display: flex;
		align-items: center;
		gap: var(--sp-2);
	}
	.cart-row button {
		display: inline-grid;
		place-items: center;
		inline-size: 30px;
		block-size: 30px;
		border: 1px solid var(--hairline-strong);
		border-radius: 50%;
		background: var(--surface);
		color: var(--text);
		cursor: pointer;
	}
	.cart-row button.cart-remove-btn {
		border-radius: var(--r-sm);
		border-color: transparent;
		color: var(--text-muted);
	}
	.cart-row button.cart-remove-btn:hover {
		background: var(--surface-hover);
		color: var(--danger);
	}
	.beside {
		display: flex;
		flex-direction: column;
		gap: var(--sp-3);
	}
	.dish-detail-modal,
	.order-dialog-body {
		display: grid;
		gap: var(--sp-3);
	}
	.order-detail-meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2);
	}
	.detail-badges {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.dish-detail-modal h4,
	.dish-detail h4 {
		margin: var(--sp-2) 0 0;
		font: var(--type-ui-strong);
	}
	.dish-detail-modal ul,
	.dish-detail ul {
		margin: 0;
		padding-inline-start: var(--sp-5);
	}
	.detail-photo {
		width: 100%;
		max-height: 240px;
		object-fit: cover;
		border-radius: var(--r-md);
		background: var(--surface-sunken);
	}
	.detail-photo.detail-art {
		max-height: 200px;
		object-fit: contain;
		padding: var(--sp-4);
	}
	.detail-nav {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-2);
		padding: var(--sp-1) var(--sp-2);
		border: 1px solid var(--hairline);
		border-radius: var(--r-md);
		background: var(--surface);
	}
	.detail-nav-count {
		color: var(--text-muted);
		font: var(--type-meta);
		font-variant-numeric: tabular-nums;
	}
	.detail-actions > :global(*) {
		flex: 1 1 9rem;
	}
	.detail-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2);
	}
	.detail-qty-stepper {
		display: inline-flex;
		align-items: center;
		gap: var(--sp-1);
		padding: 2px var(--sp-2);
		border: 1px solid var(--accent);
		border-radius: 999px;
		background: var(--container);
		color: var(--accent-text);
	}
	.detail-flags {
		display: grid;
		gap: var(--sp-1);
	}
	.nutrition-table {
		width: 100%;
		border-collapse: collapse;
		font: var(--type-meta);
	}
	.nutrition-table th,
	.nutrition-table td {
		padding: var(--sp-2) var(--sp-1);
		border-bottom: 1px solid var(--hairline);
		text-align: end;
		font-variant-numeric: tabular-nums;
	}
	.nutrition-table th:first-child {
		text-align: start;
		font-weight: 500;
		color: var(--text);
	}
	.nutrition-table thead th {
		color: var(--text-muted);
		font-weight: 600;
	}
	.gda-list {
		display: grid;
		gap: var(--sp-2);
	}
	.gda-item {
		display: grid;
		gap: 4px;
	}
	.gda-head {
		display: flex;
		justify-content: space-between;
		gap: var(--sp-2);
		font: var(--type-meta);
	}
	.gda-head small {
		color: var(--text-muted);
		font-variant-numeric: tabular-nums;
	}
	.gda-track {
		height: 6px;
		overflow: hidden;
		border-radius: 999px;
		background: var(--track);
	}
	.gda-fill {
		height: 100%;
		border-radius: 999px;
		background: var(--accent);
	}
	.cart-title-with-art {
		display: flex;
		align-items: center;
		gap: var(--sp-2);
	}
	.bag-art {
		width: 30px;
		height: 30px;
		object-fit: contain;
	}
	.cfp-row {
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		margin: 0;
		padding: var(--sp-2) var(--sp-3);
		border-radius: var(--r-sm);
		background: var(--success-container);
		color: var(--on-success-container);
		font: var(--type-meta);
	}
	.summary-kv {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		margin: 0;
		padding: var(--sp-2) 0;
		border-bottom: 1px solid var(--hairline);
	}
	.slot-list {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
		gap: var(--sp-2);
	}
	.slot-list button {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-2);
		padding: var(--sp-2) var(--sp-3);
		border: 1px solid var(--hairline-strong);
		border-radius: var(--r-md);
		background: var(--surface);
		color: var(--text);
		font: var(--type-meta);
		cursor: pointer;
	}
	.slot-list button.active {
		border-color: var(--accent);
		background: var(--container);
		color: var(--accent-text);
		font-weight: 600;
	}
	.slot-list button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.detail-allergens {
		display: grid;
		gap: var(--sp-2);
	}
	.detail-allergens > strong {
		font: var(--type-ui-strong);
	}
	.preference-layout {
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
	}
	/* With large text the button stands under the words, whole. */
	.preference-header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--sp-3);
	}
	.preference-heading {
		flex: 1 1 10rem;
		min-inline-size: 0;
	}
	/* Its words, not its empty edge, stand on the panel's lines. */
	.preference-header :global(.btn) {
		flex: none;
		margin-inline: -12px;
	}
	.allergen-section-title {
		margin: var(--sp-2) 0 0;
		font: var(--type-title-s);
	}
	.allergen-disclaimer {
		padding-block-start: var(--sp-2);
		border-top: 1px solid var(--hairline);
		font: var(--type-meta);
	}
	.allergen-chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}
	/* A long name wraps in its chip rather than run out of a narrow page. */
	.allergen-chips :global(.chip) {
		flex: 0 1 auto;
		max-inline-size: 100%;
		text-align: start;
		white-space: normal;
	}
	.orders-panel {
		display: grid;
		gap: var(--sp-4);
	}
	.order-list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
		gap: var(--sp-3);
	}
	.reservation-card .status,
	.order-detail-meta .status {
		padding: var(--sp-1) var(--sp-2);
		border-radius: var(--r-sm);
		background: var(--container);
		color: var(--accent-text);
		font: var(--type-meta);
		white-space: nowrap;
	}
	.reservation-dishes {
		margin: 0;
		padding-inline-start: var(--sp-5);
	}
	.reservation-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}
	.muted {
		color: var(--text-muted);
	}
	.error {
		color: var(--danger) !important;
	}
	.loading {
		display: grid;
		gap: var(--sp-3);
	}
	/* As high as the menu that comes, or what stands at the page's end would jump as it arrives. */
	@container page (width < 740px) {
		.menu-column > .loading {
			align-content: start;
			min-block-size: 100vh;
		}
	}
	.cart-meta {
		display: grid;
	}
	.cart-meta strong {
		font: var(--type-body-strong);
		white-space: nowrap;
	}
	.cart-meta small {
		inline-size: 0;
		min-inline-size: 100%;
		color: var(--text-muted);
		font: var(--type-meta);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	/* TWO_COL_MIN: two columns of dishes still fit beside it. */
	@container page (width >= 1000px) {
		.workspace {
			grid-template-columns: minmax(0, 1fr) minmax(300px, 320px);
		}
		.beside {
			position: sticky;
			top: calc(var(--shell-inset-top) + var(--sp-4));
			z-index: 2;
			max-block-size: calc(100vh - var(--shell-inset-top) - var(--sp-8));
		}
		.dish-detail {
			min-block-size: 0;
			overflow: auto;
			overscroll-behavior: contain;
		}
	}
	/* As wide as the words above it: a long allergen's name must not push the button away. */
	.cart-meta .warnings {
		inline-size: 0;
		min-inline-size: 100%;
	}
	/* All of it: the button beside it leads nowhere until the dishes change. */
	.cart-meta .error,
	.cart-meta .reason {
		overflow-wrap: anywhere;
		white-space: normal;
	}
	@container page (width >= 740px) {
		.preference-layout {
			grid-template-columns: minmax(0, 1.4fr) minmax(260px, 1fr);
		}
	}
</style>
