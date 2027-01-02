import { empty, json, route } from '../../router.ts';
import { coffeecAppAccount } from './users.ts';

const api = 'https://api.bitx.com/v1';

export const routes = [
	route(`GET ${api}/tags/users/:uid`, () => json(coffeecAppAccount().tags), {
		empty: () => json([])
	}),
	route(`POST ${api}/tags/users/:uid`, async (request) => {
		// Linked by its tag URL; the account lists it by the UID at its end.
		const { uid } = await request.json<{ uid: string }>();
		const tag = { uid: uid.split('/').pop() ?? uid, sid: 'demo-tag' };
		coffeecAppAccount().tags = [tag];
		return json(tag);
	}),
	route(`DELETE ${api}/tags/:tag/users/:uid`, (request) => {
		const account = coffeecAppAccount();
		account.tags = account.tags.filter((tag) => tag.uid !== request.params.tag);
		return empty();
	})
];
