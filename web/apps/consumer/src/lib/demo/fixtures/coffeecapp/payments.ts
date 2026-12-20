import { empty, json, route } from '../../router.ts';
import { coffeecAppAccount } from './users.ts';

const api = 'https://api.bitx.com/v1';

export const routes = [
	route(`GET ${api}/payments/paysystems/users/:uid`, () =>
		json([
			{ id: 'paypal', displayName: 'PayPal', uri: 'https://www.paypal.com/' },
			{ id: 'satispay', displayName: 'Satispay', uri: 'https://www.satispay.com/' }
		])
	),
	route(`POST ${api}/payments/ccards/users/:uid/wallets/recharge`, async (request) => {
		const { amount } = await request.json<{ amount: number }>();
		coffeecAppAccount().balance += amount;
		return json({ status: 'OK', nextOperation: null, transactionId: 'demo-topup', url: null });
	}),
	route(`POST ${api}/payments/ccards/users/:uid/init`, () =>
		json({ formUri: 'https://www.example.com/' })
	),
	route(`DELETE ${api}/payments/ccards/:card/users/:uid`, (request) => {
		const account = coffeecAppAccount();
		account.cards = account.cards.filter((card) => card.id !== request.params.card);
		return empty();
	})
];
