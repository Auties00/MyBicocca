import { empty, json, route } from '../../router.ts';
import { coffeecAppAccount } from './users.ts';

const api = 'https://api.bitx.com/v1';

/** From this amount on, the demo's bank asks for its check (3-D Secure), as real banks may. */
const BANK_CHECK_FROM = 50_000;

export const routes = [
	route(`GET ${api}/payments/paysystems/users/:uid`, () =>
		json([
			{ id: 'paypal', displayName: 'PayPal', uri: 'https://www.paypal.com/' },
			{ id: 'satispay', displayName: 'Satispay', uri: 'https://www.satispay.com/' },
			{ id: 'ApplePay', displayName: 'Apple Pay', uri: 'https://www.apple.com/apple-pay/' }
		])
	),
	// The charge and its confirmation share a path; the confirmation's body names the transaction.
	route(`POST ${api}/payments/ccards/users/:uid/wallets/recharge`, async (request) => {
		const body = await request.json<{ amount?: number; transactionId?: string }>();
		const account = coffeecAppAccount();
		if (body.transactionId) {
			const pending = account.pendingTopUp;
			if (pending?.transactionId === body.transactionId) {
				account.balance += pending.amount;
				account.pendingTopUp = null;
			}
			return empty();
		}
		const amount = body.amount ?? 0;
		if (amount >= BANK_CHECK_FROM) {
			account.pendingTopUp = { transactionId: 'demo-3ds', amount };
			return json({
				status: 'not_verified',
				nextOperation: 'retry',
				transactionId: 'demo-3ds',
				url: 'https://www.example.com/'
			});
		}
		account.balance += amount;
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
