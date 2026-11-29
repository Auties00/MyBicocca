import { describe, expect, it } from 'vitest';
import type {
	CompassTakeawayReservation,
	CompassTakeawayService
} from '@mybicocca/data-api/compass';
import {
	allergenKind,
	asMensaLoginEmail,
	avoidsGluten,
	bookableDateKeys,
	canShowReservationBarcode,
	cleanAllergenLabel,
	cleanDishDescription,
	cleanServerMessage,
	courseRank,
	dishAllergenSeverity,
	dishAvailabilityAt,
	formatDishName,
	formatNutritionAmount,
	isFrozenNotice,
	isOnePerCourse,
	localizeAllergenLabel,
	localizeReservationStatus,
	mensaDishOnlyAt,
	MENSA_PLACES,
	normalizedForSearch,
	partitionReservations,
	passwordRuleViolations,
	pickBestDateKey,
	pickDefaultMealId,
	pickupLocationForPlace,
	plainMensaHtml,
	realDishImageUrl,
	relativeDayKind,
	reservationBarcodeValue,
	resolveOrderAvailability,
	selectedCartDishes,
	shouldHideDishForAllergens,
	stripDishPlaceNote,
	updateCartDish,
	userRequestsEnabled,
	visibleCaloricInfo
} from './model.ts';
import { dateKey, parseMensaDate } from './queries.ts';

function fakeService(overrides: Partial<CompassTakeawayService> = {}): CompassTakeawayService {
	return {
		id: 279,
		name: 'Prenotazione ristorazione base',
		mode: 'Ritiro',
		menu: { id: 400, name: 'Menù Bicocca' },
		ageRange: { id: 5, name: 'Adulti' },
		userRequests: { enabled: true, enabledPascal: null },
		payments: { viewPrices: true, oneShotPayment: false, walletPayment: true },
		texts: null,
		maximumDaysAfter: 7,
		locationDelivery: {
			enabled: true,
			groups: [
				{
					id: 1,
					name: 'Ristorazione base',
					locations: [
						{ id: 141, name: 'Mensa U12' },
						{ id: 146, name: 'Mensa U6 -1 (solo pranzo)' }
					]
				}
			]
		},
		addressDelivery: null,
		mealTypes: {
			'2026-11-30': [
				{
					id: 3,
					name: 'Pranzo',
					turns: [
						{
							id: 1,
							data: [{ id: 10, name: '12:00-12:30', bookable: true, color: null, stats: null }]
						}
					]
				},
				{
					id: 5,
					name: 'Cena',
					turns: [
						{
							id: 2,
							data: [{ id: 20, name: '19:00-19:30', bookable: true, color: null, stats: null }]
						}
					]
				}
			]
		},
		isFavorite: false,
		combinations: [],
		...overrides
	};
}

function fakeReservation(
	overrides: Partial<CompassTakeawayReservation> = {}
): CompassTakeawayReservation {
	return {
		id: 1201989,
		code: '2026-MB-01',
		date: '2026-11-30',
		createdAt: null,
		deliveryAddress: null,
		menu: { id: 400, name: 'Menù Bicocca' },
		mealType: { id: 3, name: 'Pranzo' },
		service: {
			canteen: 'Mensa U12',
			shift: 'Pranzo',
			shiftId: null,
			shiftStart: null,
			shiftStartHour: null,
			shiftStartMinute: null,
			shiftEnd: null,
			shiftEndHour: null,
			shiftEndMinute: null
		},
		status: {
			confirmed: true,
			deletable: true,
			active: true,
			statusDescription: 'Confermato',
			statusColor: '#207552',
			provided: false,
			tableLink: null
		},
		dishes: [],
		attachments: [],
		cfp: null,
		...overrides
	};
}

describe('mensa model', () => {
	it('deduplicates selectedCartDishes across courses cleanly and restricts to active meal', () => {
		const meal = {
			id: 3,
			name: 'Pranzo',
			shortName: 'Pr',
			order: 1,
			dishTypes: [
				{
					id: 14,
					mealType: null,
					code: null,
					name: 'Piatto unico',
					shortName: null,
					order: 1,
					dishes: [
						{
							id: 80541,
							menu: null,
							mealType: null,
							dishType: null,
							name: 'POKE DI RISO INTEGRALE',
							shortName: null,
							image: null,
							userAllergens: false,
							majorAllergens: [],
							traceAllergens: [],
							fixedAlternative: false,
							color: null,
							qty: null,
							caloricIcon: null,
							customLetters: []
						}
					]
				},
				{
					id: 17,
					mealType: null,
					code: null,
					name: 'Insalatone',
					shortName: null,
					order: 2,
					dishes: [
						{
							id: 80541,
							menu: null,
							mealType: null,
							dishType: null,
							name: 'POKE DI RISO INTEGRALE',
							shortName: null,
							image: null,
							userAllergens: false,
							majorAllergens: [],
							traceAllergens: [],
							fixedAlternative: false,
							color: null,
							qty: null,
							caloricIcon: null,
							customLetters: []
						}
					]
				}
			]
		};
		expect(selectedCartDishes(meal, { 80541: 1 }).map((d) => d.id)).toEqual([80541]);
	});

	it('enforces onePerCourse swaps on canteen menus while allowing multiples at bars', () => {
		const meal = {
			id: 3,
			name: 'Pranzo',
			shortName: null,
			order: 1,
			dishTypes: [
				{
					id: 1,
					mealType: null,
					code: null,
					name: 'Primi Piatti',
					shortName: null,
					order: 1,
					dishes: [
						{ id: 101, name: 'A' },
						{ id: 102, name: 'B' }
					].map((d) => ({
						...d,
						menu: null,
						mealType: null,
						dishType: null,
						shortName: null,
						image: null,
						userAllergens: null,
						majorAllergens: [],
						traceAllergens: [],
						fixedAlternative: null,
						color: null,
						qty: null,
						caloricIcon: null,
						customLetters: []
					}))
				}
			]
		};

		expect(isOnePerCourse(400)).toBe(true);
		expect(isOnePerCourse(701)).toBe(false);

		const first = updateCartDish({}, 101, 1, { onePerCourse: true, meal });
		expect(first).toEqual({ 101: 1 });
		const swapped = updateCartDish(first, 102, 1, { onePerCourse: true, meal });
		expect(swapped).toEqual({ 102: 1 });

		const barCart = updateCartDish({ 101: 1 }, 101, 1, { onePerCourse: false, meal });
		expect(barCart).toEqual({ 101: 2 });
	});

	it('checks OnlyAt and NotForTakeaway dish availability and strips place notes', () => {
		const u6 = MENSA_PLACES.find((p) => p.id === 'canteen-u6')!;
		const u12 = MENSA_PLACES.find((p) => p.id === 'canteen-u12')!;

		expect(mensaDishOnlyAt('GRIGLIA MISTA (SOLO IN MENSA U12)')).toBe('U12');
		expect(stripDishPlaceNote('GRIGLIA MISTA (SOLO IN MENSA U12)')).toBe('GRIGLIA MISTA');
		expect(
			dishAvailabilityAt('GRIGLIA (SOLO IN MENSA U12)', 'Secondi Piatti', 400, undefined, u6)
		).toEqual({
			kind: 'only_at',
			building: 'U12'
		});
		expect(
			dishAvailabilityAt('GRIGLIA (SOLO IN MENSA U12)', 'Secondi Piatti', 400, undefined, u12)
		).toEqual({
			kind: 'orderable'
		});
		expect(dishAvailabilityAt('PIZZA MARGHERITA', 'Pizze', 400, undefined, u12)).toEqual({
			kind: 'not_for_takeaway'
		});
		expect(dishAvailabilityAt('DOLCE', 'Dessert', 598, undefined, u12)).toEqual({
			kind: 'not_for_takeaway'
		});
	});

	it('matches building pickup location and detects AlreadyBooked and lunchOnly services', () => {
		const u12 = MENSA_PLACES.find((p) => p.id === 'canteen-u12')!;
		const u6 = MENSA_PLACES.find((p) => p.id === 'canteen-u6')!;
		const service = fakeService();

		expect(pickupLocationForPlace(service, u12)?.id).toBe(141);
		expect(pickupLocationForPlace(service, u6)?.id).toBe(146);

		const booked = resolveOrderAvailability({
			hasAccount: true,
			servicesLoading: false,
			servicesError: false,
			services: [service],
			reservations: [fakeReservation()],
			place: u12,
			menuId: 400,
			dateKey: '2026-11-30',
			mealId: 3,
			mealName: 'Pranzo',
			parseDate: parseMensaDate,
			formatDateKey: dateKey
		});
		expect(booked.kind).toBe('already_booked');

		const dinnerAtU6 = resolveOrderAvailability({
			hasAccount: true,
			servicesLoading: false,
			servicesError: false,
			services: [service],
			reservations: [],
			place: u6,
			menuId: 400,
			dateKey: '2026-11-30',
			mealId: 5,
			mealName: 'Cena',
			parseDate: parseMensaDate,
			formatDateKey: dateKey
		});
		expect(dinnerAtU6.kind).toBe('unavailable');
	});

	it('partitions reservations into Active vs History and builds P-{id} barcode values', () => {
		const upcoming = fakeReservation({ id: 42, date: '2026-12-01' });
		const past = fakeReservation({
			id: 12,
			date: '2026-11-20',
			status: {
				confirmed: false,
				deletable: false,
				active: false,
				statusDescription: 'Ritirato',
				statusColor: '#42a5f5',
				provided: true,
				tableLink: null
			}
		});
		const split = partitionReservations([past, upcoming], '2026-11-30', parseMensaDate, dateKey);
		expect(split.active.map((r) => r.id)).toEqual([42]);
		expect(split.history.map((r) => r.id)).toEqual([12]);
		expect(reservationBarcodeValue(upcoming)).toBe('P-42');
		expect(cleanServerMessage('Combinazione non valida\n\nRegola estesa...')).toBe(
			'Combinazione non valida'
		);
	});

	it('completes bare login usernames, selects smart defaults, and cleans HTML/allergens', () => {
		expect(asMensaLoginEmail('l.lupi3')).toBe('l.lupi3@campus.unimib.it');
		expect(asMensaLoginEmail('other@example.com')).toBe('other@example.com');

		expect(avoidsGluten([37])).toBe(true);
		expect(avoidsGluten([7])).toBe(false);

		expect(
			isFrozenNotice({
				id: 19,
				name: 'Contiene ingredienti surgelati/congelati',
				shortName: 'Gelo'
			})
		).toBe(true);
		expect(isFrozenNotice({ id: 7, name: 'Latte', shortName: 'Latte' })).toBe(false);
		expect(allergenKind({ id: 18, type: 'contenuto', name: 'Maiale' })).toBe('content');
		expect(allergenKind({ id: 37, type: 'allergene', name: 'Grano' })).toBe('allergen');

		expect(plainMensaHtml('Cereali contenenti glutine: <strong>Grano</strong>')).toBe(
			'Cereali contenenti glutine: Grano'
		);
		expect(plainMensaHtml('Solfiti >10 mg/l')).toBe('Solfiti >10 mg/l');
		expect(cleanAllergenLabel('Contiene <strong>Uova</strong>')).toBe('Uova');
		expect(cleanDishDescription("<p>I nostri Chef, nell'elaborare le ricette...</p>")).toBeNull();
		expect(cleanDishDescription('<p>Con basilico fresco.</p>')).toBe('Con basilico fresco.');

		expect(
			shouldHideDishForAllergens(
				{
					majorAllergens: [
						{
							id: 37,
							name: 'Grano',
							shortName: null,
							required: null,
							image: null,
							type: null,
							group: null
						}
					]
				},
				[37],
				true
			)
		).toBe(true);

		expect(normalizedForSearch('Menù Vegano Àncora')).toBe('menu vegano ancora');
		expect(courseRank(1)).toBeLessThan(courseRank(6));

		const days = [{ date: '2026-11-28' }, { date: '2026-11-30' }, { date: '2026-12-01' }];
		expect(pickBestDateKey(days, '2026-11-29', parseMensaDate, dateKey)).toBe('2026-11-30');
		expect(pickDefaultMealId([{ id: 3 }, { id: 5 }], 16)).toBe(5);
		expect(pickDefaultMealId([{ id: 3 }, { id: 5 }], 11)).toBe(3);
	});

	it('covers P2 formatting, placeholder filtering, nutrition, flags, and severity', () => {
		expect(formatDishName('PASTA INTEGRALE S/G IGP (SOLO IN MENSA U12)')).toBe(
			'Pasta integrale S/G IGP'
		);
		expect(formatDishName('RISO INTEGRALE CON SUGO DI GIORNATA (su richiesta)')).toBe(
			'Riso integrale con sugo di giornata (su richiesta)'
		);
		expect(formatDishName('PATATE AL ROSMARINO (solo in combinazione con pizza in U12)')).toBe(
			'Patate al rosmarino (solo in combinazione con pizza in U12)'
		);
		expect(formatDishName('ACQUA NATURALE 0,5L')).toBe('Acqua naturale 0,5L');
		expect(
			realDishImageUrl({
				url: 'https://unibicocca.compasscloud.it/stampa/no_picture/1024/768',
				thumb: 'https://unibicocca.compasscloud.it/stampa/no_picture/200/200'
			})
		).toBeNull();
		expect(
			realDishImageUrl(
				{ url: 'https://example.com/a.jpg', thumb: 'https://example.com/t.jpg' },
				true
			)
		).toBe('https://example.com/t.jpg');

		expect(visibleCaloricInfo({ description: '0 Kcal', color: '#4A85AA' })).toBeNull();
		expect(visibleCaloricInfo({ description: '340 Kcal', color: '#21962E' })).toEqual({
			text: '340 Kcal',
			color: '#21962E'
		});

		expect(formatNutritionAmount(null, 'g')).toBe('—');
		expect(formatNutritionAmount(14.5, 'g')).toBe('14.5 g');
		expect(formatNutritionAmount(340, 'kcal')).toBe('340 kcal');

		expect(
			userRequestsEnabled({
				id: 1,
				name: 'S',
				mode: null,
				menu: null,
				ageRange: null,
				userRequests: { enabled: null, enabledPascal: true },
				payments: null,
				texts: null,
				maximumDaysAfter: null,
				locationDelivery: null,
				addressDelivery: null,
				mealTypes: {},
				isFavorite: null,
				combinations: []
			})
		).toBe(true);

		expect(
			dishAllergenSeverity(
				{
					majorAllergens: [
						{
							id: 19,
							name: 'Contiene ingredienti surgelati',
							shortName: null,
							required: null,
							image: null,
							type: 'contenuto',
							group: null
						}
					],
					traceAllergens: [
						{
							id: 7,
							name: 'Latte',
							shortName: null,
							required: null,
							image: null,
							type: 'allergene',
							group: null
						}
					]
				},
				[19, 7]
			)
		).toBe('trace');
	});

	it('handles P3 relative days, bookable dates, and localized allergen/status labels', () => {
		expect(relativeDayKind('2026-11-30', '2026-11-30')).toBe('today');
		expect(relativeDayKind('2026-12-01', '2026-11-30')).toBe('tomorrow');
		expect(relativeDayKind('2026-12-02', '2026-11-30')).toBeNull();

		const keys = bookableDateKeys(
			[
				fakeService({
					menu: { id: 400, name: 'Menù Bicocca' },
					mealTypes: {
						'2026-11-30': [
							{
								id: 3,
								name: 'Pranzo',
								turns: [
									{
										id: 1,
										data: [{ id: 11, name: '12:00', bookable: true, color: null, stats: null }]
									}
								]
							}
						],
						'2026-12-01': [
							{
								id: 3,
								name: 'Pranzo',
								turns: [
									{
										id: 1,
										data: [{ id: 12, name: '12:00', bookable: false, color: null, stats: null }]
									}
								]
							}
						]
					}
				})
			],
			MENSA_PLACES[0],
			400,
			parseMensaDate,
			dateKey
		);
		expect([...keys]).toEqual(['2026-11-30']);

		expect(
			localizeAllergenLabel(
				{
					id: 39,
					name: 'Frutta a guscio: <strong>Noci di Macadamia</strong>',
					shortName: 'Macadam.'
				},
				'en'
			)
		).toBe('Macadamia nuts');
		expect(
			localizeAllergenLabel(
				{
					id: 39,
					name: 'Frutta a guscio: <strong>Noci di Macadamia</strong>',
					shortName: 'Macadam.'
				},
				'it'
			)
		).toBe('Noci di Macadamia');

		expect(
			localizeReservationStatus({ statusDescription: 'Confermato', confirmed: true }, 'en', {
				confirmed: 'Order placed',
				status: 'Status'
			})
		).toBe('Confirmed');
		expect(
			localizeReservationStatus({ statusDescription: 'Annullato', confirmed: false }, 'it', {
				confirmed: 'Ordine inviato',
				status: 'Stato'
			})
		).toBe('Annullato');

		expect(canShowReservationBarcode(fakeReservation())).toBe(true);
		expect(
			canShowReservationBarcode(
				fakeReservation({
					status: {
						confirmed: false,
						deletable: false,
						active: false,
						statusDescription: 'Annullato',
						statusColor: '#B3261E',
						provided: false,
						tableLink: null
					}
				})
			)
		).toBe(false);
		expect(
			canShowReservationBarcode(
				fakeReservation({
					status: {
						confirmed: true,
						deletable: false,
						active: true,
						statusDescription: 'Ritirato',
						statusColor: '#207552',
						provided: true,
						tableLink: null
					}
				})
			)
		).toBe(false);

		const barService = fakeService({
			id: 429,
			menu: { id: 701, name: 'RISTORAZIONE COMPLEMENTARE U3' },
			locationDelivery: {
				enabled: true,
				groups: [
					{
						id: 2,
						name: 'Bar',
						locations: [
							{ id: 500, name: 'U6 PT' },
							{ id: 403, name: 'U3' }
						]
					}
				]
			}
		});
		expect(pickupLocationForPlace(barService, MENSA_PLACES[2])?.name).toBe('U3');

		expect(passwordRuleViolations('Mensa2026!')).toEqual([]);
		expect(passwordRuleViolations('mensa')).toEqual(['length', 'case', 'digit', 'special']);
		expect(passwordRuleViolations('Mensà2026!')).toEqual(['allowed']);
		expect(passwordRuleViolations('Mensa2026#')).toEqual(['special', 'allowed']);
	});
});
