import { empty, json, route } from '../../router.ts';
import { demoState } from '../../state.ts';
import { coffeecAppAccount } from './users.ts';

const api = 'https://api.bitx.com/v1';

/** The demo's machine session: open for a few polls, then the machine ends it with a vend. */
function session() {
	return demoState('coffeecapp.dispenser', () => ({ polls: 0 }));
}

const VEND_PRICE = 300;

export const routes = [
	route(`POST ${api}/stickers/users/:uid/info`, async (request) => {
		const { sticker } = await request.json<{ sticker: string }>();
		const known = !/^unknown$/i.test(sticker.trim());
		return json({ code: sticker, exists: known, disabled: false, currency: 'EUR' });
	}),
	route(`POST ${api}/payments/transactions/users/:uid/open`, () => {
		session().polls = 0;
		return json({ transactionId: 'demo-vend', subWalletId: 'demo-wallet', maxCashInsertAmount: 0 });
	}),
	route(`GET ${api}/payments/transactions/:transaction/users/:uid/status`, () => {
		const state = session();
		state.polls++;
		if (state.polls < 3) return json({ status: 'open' });
		if (state.polls === 3) coffeecAppAccount().balance -= VEND_PRICE;
		return json({ status: 'cancelled' });
	}),
	route(`POST ${api}/payments/transactions/:transaction/users/:uid/close`, () => empty()),
	route(`POST ${api}/payments/transactions/users/:uid/offline`, async (request) => {
		const { vends } = await request.json<{ vends: Array<{ amount: number }> }>();
		coffeecAppAccount().balance -= vends.reduce((sum, vend) => sum + vend.amount, 0);
		return json({ transactionId: 'demo-offline' });
	})
];
