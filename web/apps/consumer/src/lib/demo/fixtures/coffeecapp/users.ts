import { DemoStudent } from '../../persona.ts';
import { empty, json, route } from '../../router.ts';
import { demoState } from '../../state.ts';

const auth = 'https://oauth.bitx.com/v1';

/** The demo student's CoffeecApp account; balances are in milli-euros, as BitX counts them. */
export function coffeecAppAccount() {
	return demoState('coffeecapp.account', () => ({
		name: DemoStudent.firstName as string,
		lastName: DemoStudent.lastName as string,
		phone: '+393330000000',
		phoneVerified: true,
		email: 'marco.rossi@example.com',
		emailVerified: true,
		birthDate: '2003-01-01' as string | null,
		sex: null as string | null,
		balance: 2850,
		/** A card top-up waiting on the demo's bank check, credited once confirmed. */
		pendingTopUp: null as { transactionId: string; amount: number } | null,
		cards: [{ id: 'demo-card-1', brand: 'Visa', last4: '4242', expiry: '2028-09-30T00:00:00Z' }],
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
		username: account.phone,
		phone: account.phone,
		name: account.name,
		lastName: account.lastName,
		displayName: `${account.name} ${account.lastName}`.trim(),
		email: account.email,
		emailVerified: account.emailVerified,
		phoneVerified: account.phoneVerified,
		birthDate: account.birthDate,
		sex: account.sex
	};
}

export const routes = [
	route(`GET ${auth}/users/:uid/info`, () => json(userInfo())),
	route(`PATCH ${auth}/users/:uid/extinfo`, async (request) => {
		const body = await request.json<{
			name?: string;
			birthDate?: string | null;
			sex?: string | null;
		}>();
		const [first, ...rest] = (body.name ?? '').trim().split(/\s+/);
		const account = coffeecAppAccount();
		if (first) {
			account.name = first;
			account.lastName = rest.join(' ');
		}
		account.birthDate = body.birthDate ?? null;
		account.sex = body.sex ?? null;
		return empty();
	}),
	route(`PATCH ${auth}/users/:uid/password`, () => empty()),
	route(`POST ${auth}/users/:uid/email/verification`, () => empty()),
	route(`POST ${auth}/users/:uid/phone/verification`, () => empty()),
	route(`POST ${auth}/users/:uid/phone/code/verify`, () => {
		coffeecAppAccount().phoneVerified = true;
		return empty();
	}),
	route(`DELETE ${auth}/users/:uid`, () => empty())
];
