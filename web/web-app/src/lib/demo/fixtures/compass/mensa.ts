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

function serviceMealTypes(): Record<string, unknown> {
	return Object.fromEntries(
		Object.entries(schedules[String(menuId)].Dates).map(([date, day]) => [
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
	route(`GET ${host}/api/public/v1/dishes/get?id=${id}`, () =>
		json({
			data: {
				Name: dish.Name,
				Image: dish.Image,
				Ingredients: [],
				MajorAllergens: dish.MajorAllergens,
				TraceAllergens: dish.TraceAllergens,
				DisplayNutritionalValues: false,
				customLetters: dish.customLetters
			}
		})
	)
);

const state = () =>
	demoState('compass.mensa', () => ({
		reservations: [] as Array<Record<string, unknown>>,
		nextId: 1
	}));

const services = demoState('compass.mensa.services', () => [
	{
		ID: 201,
		Name: 'Mensa Bicocca · U6',
		Mode: 'Ritiro',
		Menu: { ID: menuId, Name: 'Menù Bicocca' },
		ageRange: { id: 1, name: 'Adulti' },
		UserRequests: { Enabled: true },
		Payments: { ViewPrices: true, WalletPayment: true },
		Texts: { InfoBox: 'Ritira il tuo ordine al banco della mensa U6.' },
		MaximumDaysAfter: 7,
		LocationDelivery: {
			Enabled: true,
			Groups: [{ ID: 1, Name: 'Edificio U6', Locations: [{ ID: 401, Name: 'Banco mensa U6' }] }]
		},
		MealTypes: serviceMealTypes(),
		isFavorite: true,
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
		json({ saldo: 26.5 })
	),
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
	route(
		`POST ${host}/api/myrcazienda_v3/invio_prenotazione_self_take_away?appVersion=2026.3.10`,
		async (request) => {
			const form = await request.form();
			const id = state().nextId++;
			const date = form.get('data_servizio') ?? Object.keys(schedules[String(menuId)].Dates)[0];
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
			state().reservations.unshift({
				ID: id,
				Code: `MB-${String(id).padStart(5, '0')}`,
				Date: date,
				CreatedAt: new Date().toISOString(),
				Menu: { ID: menuId, Name: 'Menù Bicocca' },
				MealType: { ID: 101, Name: 'Pranzo' },
				Service: { Canteen: 'Mensa U6', Shift: 'Pranzo' },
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
				cfp: null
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
