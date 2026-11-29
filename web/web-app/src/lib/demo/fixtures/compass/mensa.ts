import { epochSeconds, isoDate } from '../../dates.ts';
import { demoState } from '../../state.ts';
import { json, route, text } from '../../router.ts';
import snapshot from './menu-snapshot.json';

const host = 'https://unibicocca.compasscloud.it';
const token = 'demo-compass-token';
const menuId = 400;
const allergens = snapshot.requiredAllergens;
type RawDish = {
	ID: number;
	Name: string;
	Image?: Record<string, unknown> | null;
	MajorAllergens?: unknown[];
	TraceAllergens?: unknown[];
	customLetters?: unknown[];
};
type RawMenuDay = {
	Date: string;
	MealTypes: Array<{
		ID: number;
		Name: string;
		DishTypes: Array<{ Dishes: RawDish[] }>;
	}>;
};
type RawSchedule = { LatestTimestamp: string | null; Dates: Record<string, RawMenuDay> };
const capturedSchedules = snapshot.daysByMenu as unknown as Record<string, RawSchedule>;
const firstSampleDay = new Date();
firstSampleDay.setHours(12, 0, 0, 0);
do {
	firstSampleDay.setDate(firstSampleDay.getDate() + 1);
} while (firstSampleDay.getDay() === 0 || firstSampleDay.getDay() === 6);

function sampleDate(offset: number): Date {
	const date = new Date(firstSampleDay);
	let daysToAdd = 0;
	while (daysToAdd < offset) {
		date.setDate(date.getDate() + 1);
		if (date.getDay() !== 0 && date.getDay() !== 6) daysToAdd++;
	}
	return date;
}

const schedules: Record<string, RawSchedule> = Object.fromEntries(
	Object.entries(capturedSchedules).map(([id, schedule]) => {
		const days = Object.values(schedule.Dates).map((day, index) => {
			const date = isoDate(sampleDate(index));
			return [date, { ...day, Date: date }];
		});
		return [id, { ...schedule, Dates: Object.fromEntries(days) }];
	})
) as Record<string, RawSchedule>;
const menus = snapshot.menus.map((menu) => ({
	...menu,
	activeDays: Object.keys(schedules[String(menu.ID)].Dates)
}));
const dishesById = new Map<number, RawDish>();
for (const schedule of Object.values(schedules)) {
	for (const day of Object.values(schedule.Dates)) {
		for (const meal of day.MealTypes) {
			for (const course of meal.DishTypes) {
				for (const dish of course.Dishes) dishesById.set(dish.ID, dish);
			}
		}
	}
}

function serviceMealTypes(targetMenuId: number): Record<string, unknown> {
	const scheduleDates = schedules[String(targetMenuId)]?.Dates ?? schedules[String(menuId)].Dates;
	return Object.fromEntries(
		Object.entries(scheduleDates).map(([date, day]) => [
			String(epochSeconds(new Date(`${date}T12:00:00+01:00`))),
			day.MealTypes.map((meal, mealIndex) => ({
				ID: meal.ID,
				Name: meal.Name,
				Turns: [
					{
						ID: meal.ID,
						Data: [
							{
								ID: dayIndex(date) * 100 + mealIndex * 2 + 1,
								Name: meal.Name === 'Cena' ? '18:30–19:00' : '12:00–12:30',
								Bookable: true,
								Stats: null
							},
							{
								ID: dayIndex(date) * 100 + mealIndex * 2 + 2,
								Name: meal.Name === 'Cena' ? '19:00–19:30' : '12:30–13:00',
								Bookable: true,
								Stats: null
							}
						]
					}
				]
			}))
		])
	);
}

function dayIndex(date: string): number {
	return Math.floor(Date.parse(`${date}T12:00:00+01:00`) / 86_400_000);
}

const scheduleRoutes = Object.entries(schedules).map(([id, schedule]) =>
	route(`GET ${host}/api/public/v1/menu/get/dishes?id=${id}`, () => json({ data: schedule }))
);
const dishDetailRoutes = [...dishesById].map(([id, dish]) =>
	route(`GET ${host}/api/public/v1/dishes/get?id=${id}`, () => {
		const kcalMatch = /(\d+)\s*kcal/i.exec(
			String((dish as { CaloricIcon?: { Description?: string } }).CaloricIcon?.Description ?? '')
		);
		const kcal = Math.max(120, Number(kcalMatch?.[1] ?? 320));
		const per100Kcal = Math.round(kcal * 0.42);
		const carbs = Math.round((kcal * 0.52) / 4);
		const protein = Math.round((kcal * 0.2) / 4);
		const fat = Math.round((kcal * 0.28) / 9);
		const gdaEnergyPct = Math.min(100, Math.round((kcal / 2000) * 100));
		const firstWord = dish.Name.split(/[,(\s]+/).filter(Boolean).slice(0, 3).join(' ');
		return json({
			data: {
				Name: dish.Name,
				Description: null,
				Image: dish.Image,
				NetQuantityRaw: 260,
				Ingredients: [
					{
						ID: 1,
						Name: firstWord || dish.Name,
						CleanName: firstWord || dish.Name,
						Quantity: '180 g',
						CleanQuantity: '180 g',
						allergensIds: []
					},
					{
						ID: 2,
						Name: 'Olio extravergine di oliva',
						CleanName: 'Olio extravergine di oliva',
						Quantity: '10 g',
						CleanQuantity: '10 g',
						allergensIds: []
					}
				],
				MajorAllergens: dish.MajorAllergens,
				TraceAllergens: dish.TraceAllergens,
				DisplayNutritionalValues: true,
				NutritionalValues: {
					Source: 'Valori medi per ricetta standard',
					Data: [
						{
							Name: 'Energia',
							RawPortionValue: kcal,
							Raw100gValue: per100Kcal,
							Um: 'kcal',
							Field: 'energy'
						},
						{
							Name: 'Carboidrati',
							RawPortionValue: carbs,
							Raw100gValue: Math.round(carbs * 0.42),
							Um: 'g',
							Field: 'carbs'
						},
						{
							Name: 'Proteine',
							RawPortionValue: protein,
							Raw100gValue: Math.round(protein * 0.42),
							Um: 'g',
							Field: 'protein'
						},
						{
							Name: 'Grassi',
							RawPortionValue: fat,
							Raw100gValue: Math.round(fat * 0.42),
							Um: 'g',
							Field: 'fat'
						},
						{
							Name: 'Sale',
							RawPortionValue: 0.9,
							Raw100gValue: 0.4,
							Um: 'g',
							Field: 'salt'
						}
					]
				},
				NutritionalDeclaration: {
					Source: 'GDA',
					Data: [
						{ Name: 'Energia', Value: `${kcal} kcal`, Percentage: gdaEnergyPct, Field: 'energy' },
						{ Name: 'Grassi', Value: `${fat} g`, Percentage: Math.min(100, Math.round((fat / 70) * 100)), Field: 'fat' },
						{ Name: 'Carboidrati', Value: `${carbs} g`, Percentage: Math.min(100, Math.round((carbs / 260) * 100)), Field: 'carbs' },
						{ Name: 'Sale', Value: '0.9 g', Percentage: 15, Field: 'salt' }
					]
				},
				customLetters: dish.customLetters
			}
		});
	})
);

const state = () =>
	demoState('compass.mensa', () => ({
		reservations: [] as Array<Record<string, unknown>>,
		nextId: 1
	}));

const canteenLocations = [
	{ ID: 141, Name: 'Mensa U12' },
	{ ID: 146, Name: 'Mensa U6 -1 (solo pranzo)' }
];

const services = demoState('compass.mensa.services', () => [
	{
		ID: 201,
		Name: 'Mensa Bicocca',
		Mode: 'Ritiro',
		Menu: { ID: 400, Name: 'Menù Bicocca' },
		ageRange: { id: 1, name: 'Adulti' },
		UserRequests: { Enabled: true },
		Payments: { ViewPrices: true, WalletPayment: true },
		Texts: { InfoBox: 'Ritira il tuo ordine al banco indicato.' },
		MaximumDaysAfter: 7,
		LocationDelivery: {
			Enabled: true,
			Groups: [{ ID: 1, Name: 'Ristorazione base', Locations: canteenLocations }]
		},
		MealTypes: serviceMealTypes(400),
		isFavorite: true,
		combinations: []
	},
	{
		ID: 431,
		Name: 'Mensa Bicocca · Senza glutine',
		Mode: 'Ritiro',
		Menu: { ID: 598, Name: 'Menu Bicocca Senza Glutine' },
		ageRange: { id: 1, name: 'Adulti' },
		UserRequests: { Enabled: true },
		Payments: { ViewPrices: true, WalletPayment: true },
		Texts: { InfoBox: 'Ritira il tuo ordine senza glutine al banco indicato.' },
		MaximumDaysAfter: 7,
		LocationDelivery: {
			Enabled: true,
			Groups: [{ ID: 1, Name: 'Ristorazione base', Locations: canteenLocations }]
		},
		MealTypes: serviceMealTypes(598),
		isFavorite: false,
		combinations: []
	},
	{
		ID: 429,
		Name: 'Bar U3',
		Mode: 'Ritiro',
		Menu: { ID: 701, Name: 'Ristorazione complementare U3' },
		ageRange: { id: 1, name: 'Adulti' },
		UserRequests: { Enabled: true },
		Payments: { ViewPrices: true, WalletPayment: true },
		Texts: null,
		MaximumDaysAfter: 7,
		LocationDelivery: {
			Enabled: true,
			Groups: [{ ID: 2, Name: 'Edificio U3', Locations: [{ ID: 403, Name: 'Bar U3' }] }]
		},
		MealTypes: serviceMealTypes(701),
		isFavorite: false,
		combinations: []
	},
	{
		ID: 435,
		Name: 'Bar U12',
		Mode: 'Ritiro',
		Menu: { ID: 709, Name: 'Ristorazione complementare U12' },
		ageRange: { id: 1, name: 'Adulti' },
		UserRequests: { Enabled: true },
		Payments: { ViewPrices: true, WalletPayment: true },
		Texts: null,
		MaximumDaysAfter: 7,
		LocationDelivery: {
			Enabled: true,
			Groups: [{ ID: 3, Name: 'Edificio U12', Locations: [{ ID: 409, Name: 'Bar U12' }] }]
		},
		MealTypes: serviceMealTypes(709),
		isFavorite: false,
		combinations: []
	},
	{
		ID: 436,
		Name: 'Bar U6',
		Mode: 'Ritiro',
		Menu: { ID: 712, Name: 'Ristorazione complementare U6PT' },
		ageRange: { id: 1, name: 'Adulti' },
		UserRequests: { Enabled: true },
		Payments: { ViewPrices: true, WalletPayment: true },
		Texts: null,
		MaximumDaysAfter: 7,
		LocationDelivery: {
			Enabled: true,
			Groups: [{ ID: 4, Name: 'Edificio U6', Locations: [{ ID: 412, Name: 'Bar U6' }] }]
		},
		MealTypes: serviceMealTypes(712),
		isFavorite: false,
		combinations: []
	}
]);

const profile = demoState('compass.mensa.profile', () => ({
	ID: 77001,
	Name: 'Marco Rossi',
	Username: 'marco.rossi@example.test',
	Email: 'marco.rossi@example.test',
	PhoneNumber: '02 6448 0000',
	Barcode: 'U-77001',
	Canteen: { Wallet: { Balance: 26.5 } }
}));

export const routes = [
	route(`GET ${host}/api/public/v1/menu/get/frontend`, () => json({ data: { Menus: menus } })),
	...scheduleRoutes,
	...dishDetailRoutes,
	route(`GET ${host}/api/public/v1/allergens/get/required`, () =>
		json({ data: { RequiredAllergens: allergens } })
	),
	route(`POST ${host}/api/auth/v1/basic/verify`, () =>
		json({ data: { NeedsOTP: false, Token: token, RedirectTo: null } })
	),
	route(`GET ${host}/api/auth/v1/common/user`, () => json({ data: profile })),
	route(`GET ${host}/api/myrcazienda_v3/get_saldo_utente?appVersion=2026.3.10`, () =>
		json({ saldo: profile.Canteen.Wallet.Balance })
	),
	route(`GET ${host}/api/apps/v1/mylunch/auth/getToken`, () => text('OK')),
	route(`GET ${host}/area-riservata/register`, () =>
		text(`
			<form class="registration_form" action="/area-riservata/registration">
				<input type="hidden" name="csrf" value="demo-csrf" />
				<input type="text" name="nome" />
				<input type="text" name="cognome" />
				<input type="email" name="email" />
				<input type="password" name="password" />
				<input type="password" name="password_confirm" />
				<input type="text" name="captcha" />
			</form>
			<script>$.post('/area-riservata/check_email', { email : email, v : 'demo-check-key' });</script>
		`)
	),
	route(`GET ${host}/api/utilities/captcha`, () => {
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="48" viewBox="0 0 160 48"><rect width="160" height="48" fill="#f7f4ef"/><line x1="8" y1="34" x2="152" y2="14" stroke="#9c0c35" stroke-width="2" opacity="0.35"/><text x="80" y="32" text-anchor="middle" font-family="monospace" font-size="24" font-weight="700" letter-spacing="4" fill="#1f1f1f">DEMO42</text></svg>`;
		return new Response(svg, { status: 200, headers: { 'content-type': 'image/svg+xml' } });
	}),
	route(`POST ${host}/area-riservata/check_email`, async (request) => {
		const form = await request.form();
		const target = (form.get('email') ?? '').trim().toLowerCase();
		if (target === 'used@campus.unimib.it') {
			return json({ status: 'error', messaggio: 'Indirizzo già registrato.' });
		}
		return json({ status: 'success', messaggio: '' });
	}),
	route(`POST ${host}/area-riservata/registration`, async (request) => {
		const form = await request.form();
		const captcha = (form.get('captcha') ?? '').trim().toUpperCase();
		const password = form.get('password') ?? '';
		const confirm = form.get('password_confirm') ?? '';
		const targetEmail = (form.get('email') ?? '').trim();
		const errors: string[] = [];
		if (captcha !== 'DEMO42') errors.push('Captcha non valido.');
		if (password.length < 8) errors.push('La password deve avere almeno 8 caratteri.');
		if (password !== confirm) errors.push('Le password non coincidono.');
		if (errors.length) {
			return text(
				`<form class="registration_form" action="/area-riservata/registration"></form><div class="avvisi">ATTENZIONE:<br> ${errors.map((e) => `- ${e}`).join('<br> ')}</div>`
			);
		}
		return text(
			`<form action="/area_riservata/convalida_immediata"><input type="hidden" name="username" value="${targetEmail}" /></form>`
		);
	}),
	route(`POST ${host}/area_riservata/convalida_immediata`, async (request) => {
		const form = await request.form();
		const code = (form.get('codice_attivazione') ?? '').trim();
		if (code !== '123456') {
			return text('<p class="enfasi">Errore</p><p>Codice di attivazione non valido.</p>');
		}
		return text('<p class="enfasi">Account attivato</p>');
	}),
	route(`POST ${host}/api/auth/v1/common/updateUserDetails`, async (request) => {
		const fields = await request.form();
		profile.Name = fields.get('name') || profile.Name;
		profile.PhoneNumber = fields.get('phoneNumber') || '';
		return text('OK');
	}),
	route(`POST ${host}/api/auth/v1/common/updateEmail`, async (request) => {
		const fields = await request.form();
		profile.Email = fields.get('email') || profile.Email;
		profile.Username = profile.Email;
		return text('OK');
	}),
	route(`POST ${host}/api/auth/v1/common/updatePassword`, () => text('OK')),
	route(`POST ${host}/api/auth/v1/account/canDelete`, () =>
		json({
			deletable: state().reservations.every(
				(item) => (item.status as Record<string, unknown>)?.active !== true
			)
		})
	),
	route(`POST ${host}/api/auth/v1/account/delete`, () =>
		json({ status: 'success', message: 'Richiesta ricevuta.' })
	),
	route(`GET ${host}/api/public/v1/reservations/takeaway`, () =>
		json({ data: { Services: services } })
	),
	route(`POST ${host}/api/public/v1/refectories/favorites/edit`, async (request) => {
		const fields = await request.form();
		const selected = services.find((service) => service.ID === Number(fields.get('serviceId')));
		if (selected) selected.isFavorite = fields.get('action') === 'add';
		return json({ status: 'success', message: null });
	}),
	route(`POST ${host}/api/public/v1/reservations/takeaway/temporaryCost`, async (request) => {
		const form = await request.form();
		const dishes = JSON.parse(form.get('dishesQty') ?? '{}') as Record<string, number>;
		const count = Object.values(dishes).reduce((sum, quantity) => sum + quantity, 0);
		return json({
			data: {
				currency: { symbol: '€' },
				combinationCost: { value: 0 },
				extraCost: { value: 0 },
				fixedCost: { value: 0 },
				reservationCost: { value: 0 },
				total: { value: count * 5.8 }
			}
		});
	}),
	route(`POST ${host}/api/public/v1/cfp/total/sumCalculated`, async (request) => {
		const form = await request.form();
		const dishes = JSON.parse(form.get('dishesIds') ?? '{}') as Record<string, number>;
		const count = Object.values(dishes).reduce((sum, quantity) => sum + quantity, 0);
		const kg = (count * 0.42).toFixed(2);
		return json({
			data: {
				sum: kg,
				um: 'KgCO2e',
				equivalentPhrase: `~ ${Math.max(1, count * 2)} km in auto`,
				compensatedPhrase: null,
				cfpLogo: null,
				equivalentLogo: null,
				compensatedLogo: null
			}
		});
	}),
	route(
		`POST ${host}/api/myrcazienda_v3/invio_prenotazione_self_take_away?appVersion=2026.3.10`,
		async (request) => {
			const form = await request.form();
			const id = state().nextId++;
			const submittedMenuId = Number(form.get('id_menu') ?? menuId);
			const submittedMealId = Number(form.get('id_tipo_pasto') ?? 101);
			const submittedServiceId = Number(form.get('id_servizio') ?? 201);
			const submittedPlaceId = form.get('luogoConsegnaId')
				? Number(form.get('luogoConsegnaId'))
				: undefined;
			const date =
				form.get('data_servizio') ??
				Object.keys((schedules[String(submittedMenuId)] ?? schedules[String(menuId)]).Dates)[0];
			const matchedMenu = menus.find((item) => item.ID === submittedMenuId);
			const matchedService = services.find((item) => item.ID === submittedServiceId);
			const matchedDay = (schedules[String(submittedMenuId)] ?? schedules[String(menuId)]).Dates[date];
			const matchedMeal = matchedDay?.MealTypes.find((item) => item.ID === submittedMealId);
			const matchedLocation = matchedService?.LocationDelivery.Groups.flatMap(
				(g) => g.Locations
			).find((loc) => loc.ID === submittedPlaceId);
			const orderDishes = Object.entries(
				JSON.parse(form.get('elenco_piatti') ?? '{}') as Record<string, number>
			).map(([dishId, quantity]) => ({
				ID: Number(dishId),
				Name: dishesById.get(Number(dishId))?.Name ?? 'Piatto del giorno',
				qty: quantity,
				MajorAllergens: dishesById.get(Number(dishId))?.MajorAllergens ?? [],
				TraceAllergens: dishesById.get(Number(dishId))?.TraceAllergens ?? [],
				customLetters: dishesById.get(Number(dishId))?.customLetters ?? []
			}));
			const orderCost = orderDishes.reduce((sum, d) => sum + (d.qty || 1) * 5.8, 0);
			if (matchedService?.Payments?.WalletPayment) {
				profile.Canteen.Wallet.Balance = Math.max(
					0,
					Math.round((profile.Canteen.Wallet.Balance - orderCost) * 100) / 100
				);
			}
			const shiftName = matchedMeal?.Name ?? 'Pranzo';
			const itemCount = orderDishes.reduce((sum, d) => sum + (d.qty || 1), 0);
			state().reservations.unshift({
				ID: id,
				Code: `MB-${String(id).padStart(5, '0')}`,
				Date: date,
				CreatedAt: new Date().toISOString(),
				Menu: { ID: submittedMenuId, Name: matchedMenu?.Name ?? 'Menù Bicocca' },
				MealType: { ID: submittedMealId, Name: shiftName },
				Service: {
					Canteen: matchedLocation?.Name ?? matchedService?.Name ?? 'Mensa U12',
					Shift: shiftName
				},
				Status: {
					Confirmed: true,
					Deletable: true,
					Active: true,
					Provided: false,
					StatusDescription: 'Confermato',
					StatusColor: '#207552'
				},
				Dishes: orderDishes,
				Attachments: [],
				cfp: {
					values: { final: (itemCount * 0.42).toFixed(2), um: 'KgCO2e' },
					comparison: { equivalentPhrase: `~ ${Math.max(1, itemCount * 2)} km in auto` }
				}
			});
			return json({
				status: 'success',
				reservationId: id,
				codice_prenotazione: `MB-${String(id).padStart(5, '0')}`,
				messaggio: null
			});
		}
	),
	route(`GET ${host}/api/public/v1/reservations/takeaway/history`, () =>
		json({ data: { Reservations: state().reservations } })
	),
	route(`POST ${host}/api/public/v1/reservations/takeaway/cancel`, async (request) => {
		const form = await request.form();
		const order = state().reservations.find((item) => item.ID === Number(form.get('id')));
		if (order)
			order.Status = {
				...(order.Status as Record<string, unknown>),
				Active: false,
				Deletable: false,
				StatusDescription: 'Annullato'
			};
		return json({ status: 'success', message: null });
	})
];
