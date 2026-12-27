import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { WSContext } from 'hono/ws';
import { signIn, WS_TOKEN } from './moodle.ts';

const STUDENT = { username: 'm.rossi99@campus.unimib.it', password: 'prova-ci' };

/** One tab's sign-in over a socket that keeps what it is sent. */
function tab(options: { down?: boolean } = {}) {
	const sent: any[] = [];
	const socket = { send: (data: string) => sent.push(JSON.parse(data)) } as unknown as WSContext;
	const events = signIn(STUDENT, options);
	events.onOpen?.(new Event('open'), socket);
	const page = () => sent.filter((m) => m.type === 'ps_message').at(-1);
	/** The id of the page's element whose markup matches. */
	const id = (pattern: RegExp) => {
		const { html, nodeIds } = page().payload;
		const tags = [...(html as string).matchAll(/<([a-z][a-z0-9]*)\b[^>]*>/g)];
		return nodeIds[tags.findIndex((t) => pattern.test(t[0]))] as string;
	};
	const send = (message: object) =>
		events.onMessage?.(
			new MessageEvent('message', { data: JSON.stringify({ docSeq: page().docSeq, ...message }) }),
			socket
		);
	const type = (name: string, value: string) =>
		send({ type: 'dom_input', nodeId: id(new RegExp(`name="${name}"`)), value });
	return { sent, page, id, send, type };
}

describe("Moodle's sign-in stand-in", () => {
	it('mirrors a sign-in page whose ids name every element, in order', () => {
		const { page } = tab();
		const { html, nodeIds } = page().payload;
		assert.equal(page().psType, 'ext:dom-snapshot');
		assert.equal(nodeIds.length, [...html.matchAll(/<[a-z]/g)].length);
		assert.match(html, /name="j_username"/);
		assert.match(html, /name="j_password"/);
	});

	it('shows the error for a wrong password, on a new page, and hands over no token', () => {
		const { sent, page, id, send, type } = tab();
		type('j_username', STUDENT.username);
		type('j_password', 'sbagliata');
		send({ type: 'dom_click', nodeId: id(/^<button/) });
		assert.equal(page().docSeq, 2);
		assert.match(page().payload.html, /role="alert"/);
		assert.ok(!sent.some((m) => m.type === 'auth_success'));
	});

	it("goes to a SPID provider's page, a new one, which signs in too", () => {
		const { sent, page, id, send, type } = tab();
		send({ type: 'dom_click', nodeId: id(/name="spid"/) });
		assert.equal(page().docSeq, 2);
		assert.match(page().payload.html, /Accesso con SPID/);
		assert.equal(sent.filter((m) => m.type === 'nav').at(-1).externalIdp, true);
		type('j_username', STUDENT.username);
		type('j_password', STUDENT.password);
		send({ type: 'dom_click', nodeId: id(/^<button/) });
		assert.ok(sent.some((m) => m.type === 'auth_success'));
	});

	it("hands over Moodle's token for the student's password, by the button, Enter or the form", () => {
		for (const submit of ['button', 'enter', 'form'] as const) {
			const { sent, id, send, type } = tab();
			type('j_username', 'm.rossi99');
			type('j_password', STUDENT.password);
			if (submit === 'button') send({ type: 'dom_click', nodeId: id(/^<button/) });
			else if (submit === 'enter') send({ type: 'dom_key', key: 'Enter' });
			else send({ type: 'dom_submit', nodeId: id(/^<form/) });
			assert.deepEqual(
				sent.find((m) => m.type === 'auth_success'),
				{ type: 'auth_success', wsToken: WS_TOKEN, privateToken: 'ciPrivateToken' },
				submit
			);
		}
	});

	it('says at once that the remote browser cannot start, when it is down, and shows no page', () => {
		const { sent } = tab({ down: true });
		assert.deepEqual(sent, [
			{ type: 'error', code: 'browser_unavailable', message: 'Unable to start remote browser container.' }
		]);
	});

	it('drops what was meant for a page no longer shown', () => {
		const { sent, id, send, type } = tab();
		type('j_password', 'sbagliata');
		send({ type: 'dom_key', key: 'Enter' });
		send({ type: 'dom_input', docSeq: 1, nodeId: id(/name="j_password"/), value: STUDENT.password });
		type('j_username', STUDENT.username);
		send({ type: 'dom_key', key: 'Enter' });
		assert.ok(!sent.some((m) => m.type === 'auth_success'));
	});
});
