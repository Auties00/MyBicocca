import { DemoStudent } from '../../persona.ts';
import { empty, json, route } from '../../router.ts';
import { demoState } from '../../state.ts';

const auth = 'https://oauth.bitx.com/v1';

/** The demo student's CoffeecApp account; balances are in milli-euros, as BitX counts them. */
export function coffeecAppAccount() {
	return demoState('coffeecapp.account', () => ({
		name: DemoStudent.firstName as string,
		lastName: DemoStudent.lastName as string,
		balance: 2850,
		cards: [{ id: 'demo-card-1', brand: 'Visa', last4: '4242', expiry: '09/28' }],
		tags: [{ uid: '04123456789ABC', sid: 'demo-tag' }] as Array<{ uid: string; sid: string }>
	}));
}

function userInfo() {
	const account = coffeecAppAccount();
	return {
		wallet: {
			totalBalance: account.balance,
			subWallets: [
				{
					id: 'demo-wallet',
					type: 'MAIN',
					balance: account.balance,
					currency: 'EUR',
					displayName: 'CoffeecApp',
					isPrivate: false,
					merchantUId: null
				}
			]
		},
		ccards: account.cards,
		username: '+393330000000',
		phone: '+39 333 000 0000',
		name: account.name,
		lastName: account.lastName,
		displayName: `${account.name} ${account.lastName}`,
		email: 'marco.rossi@example.com',
		emailVerified: true,
		phoneVerified: true,
		birthDate: '2003-01-01',
		sex: null
	};
}

export const routes = [
	route(`GET ${auth}/users/:uid/info`, () => json(userInfo())),
	route(`PATCH ${auth}/users/:uid/extinfo`, async (request) => {
		const body = await request.json<{ name?: string }>();
		const [first, ...rest] = (body.name ?? '').trim().split(/\s+/);
		const account = coffeecAppAccount();
		if (first) {
			account.name = first;
			account.lastName = rest.join(' ');
		}
		return empty();
	}),
	route(`PATCH ${auth}/users/:uid/password`, () => empty())
];
