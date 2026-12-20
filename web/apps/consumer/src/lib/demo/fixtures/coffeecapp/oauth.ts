import { empty, json, route } from '../../router.ts';
import { coffeecAppAccount } from './users.ts';

const auth = 'https://oauth.bitx.com/v1';

export const routes = [
	route(`POST ${auth}/oauth/authorize/signin`, () => json({ code: 'demo-coffeecapp-code' })),
	route(`POST ${auth}/oauth/token`, () => {
		coffeecAppAccount();
		return json({
			access_token: 'demo-coffeecapp-token',
			refresh_token: 'demo-coffeecapp-refresh',
			token_type: 'Bearer',
			uid: 'demo-coffeecapp',
			expires_in: 3600
		});
	}),
	route(`POST ${auth}/oauth/token/revoke/:uid`, () => empty())
];
