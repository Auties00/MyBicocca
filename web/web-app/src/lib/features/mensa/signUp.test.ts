import { describe, expect, it } from 'vitest';
import { routes as compassRoutes } from '#lib/demo/fixtures/compass/mensa.ts';
import { match } from '#lib/demo/router.ts';
import {
	CompassSignUpSession,
	parseActivationReply,
	parseEmailCheck,
	parseSignUpForm,
	parseSubmitReply
} from './signUp.ts';

function demoCompassFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
	const url = new URL(input instanceof Request ? input.url : String(input));
	const method = (init.method ?? 'GET').toUpperCase();
	for (const candidate of compassRoutes) {
		const params = match(candidate, method, url);
		if (params === undefined) continue;
		const body = new Response(init.body ?? null);
		return Promise.resolve(
			candidate.handle({
				method: method as 'GET' | 'POST',
				url,
				params,
				headers: new Headers(init.headers),
				text: () => body.clone().text(),
				json: async <T>() => JSON.parse(await body.clone().text()) as T,
				form: async () => {
					if (method === 'GET') return url.searchParams;
					if (init.body instanceof URLSearchParams) return init.body;
					return new URLSearchParams(await body.clone().text());
				},
				formData: () => body.clone().formData()
			})
		);
	}
	return Promise.resolve(new Response('Not found', { status: 404 }));
}

describe('compass sign-up HTML parsers', () => {
	it('parses the registration form hidden fields and email check key', () => {
		const html = `
			<form class="registration_form" action="/area-riservata/registration">
				<input type="hidden" name="csrf" value="abc" />
				<input type="text" name="nome" />
				<input type="text" name="cognome" />
				<input type="email" name="email" />
				<input type="password" name="password" />
				<input type="password" name="password_confirm" />
				<input type="text" name="captcha" />
			</form>
			<script>$.post('/area-riservata/check_email', { email : email, v : 'key-42' });</script>
		`;
		expect(parseSignUpForm(html)).toEqual({
			action: '/area-riservata/registration',
			hiddenFields: { csrf: 'abc' },
			emailCheckKey: 'key-42'
		});
	});

	it('parses check_email JSON replies cleanly', () => {
		expect(parseEmailCheck('{"status":"success"}')).toEqual({ ok: true });
		expect(parseEmailCheck('{"status":"error","messaggio":"<b>Indirizzo</b> in uso"}')).toEqual({
			ok: false,
			message: 'Indirizzo in uso'
		});
	});

	it('parses submit activation vs validation refusal replies', () => {
		const okHtml = `
			<form action="/area_riservata/convalida_immediata">
				<input name="username" value="mario.rossi@campus.unimib.it" />
			</form>
		`;
		expect(parseSubmitReply(okHtml)).toEqual({
			kind: 'needs_activation',
			email: 'mario.rossi@campus.unimib.it'
		});

		const errHtml = `
			<form class="registration_form"></form>
			<div class="avvisi">ATTENZIONE:<br> - Captcha non valido.<br> - Password troppo corta.</div>
		`;
		expect(parseSubmitReply(errHtml)).toEqual({
			kind: 'refused',
			reasons: ['Captcha non valido.', 'Password troppo corta.']
		});
	});

	it('parses activation replies', () => {
		expect(parseActivationReply('<p class="enfasi">Account attivato</p>')).toEqual({ ok: true });
		expect(parseActivationReply('<p class="enfasi">Errore</p><p>Codice scaduto.</p>')).toEqual({
			ok: false,
			message: 'Codice scaduto.'
		});
	});

	it('drives the demo Compass sign-up routes end-to-end', async () => {
		const session = new CompassSignUpSession(demoCompassFetch);
		const form = await session.start();
		expect(form.action).toContain('/area-riservata/registration');
		expect(form.hiddenFields.csrf).toBe('demo-csrf');

		const captchaBlobUrl = await session.captchaUrl();
		expect(captchaBlobUrl).toMatch(/^blob:/);
		URL.revokeObjectURL(captchaBlobUrl);

		expect(await session.checkEmail('new.student@campus.unimib.it')).toEqual({ ok: true });
		expect(await session.checkEmail('used@campus.unimib.it')).toEqual({
			ok: false,
			message: 'Indirizzo già registrato.'
		});

		const rejected = await session.submit({
			firstName: 'Mario',
			lastName: 'Rossi',
			email: 'new.student@campus.unimib.it',
			password: 'Password123',
			passwordConfirm: 'Password123',
			captcha: 'WRONG'
		});
		expect(rejected).toEqual({ kind: 'refused', reasons: ['Captcha non valido.'] });

		const accepted = await session.submit({
			firstName: 'Mario',
			lastName: 'Rossi',
			email: 'new.student@campus.unimib.it',
			password: 'Password123',
			passwordConfirm: 'Password123',
			captcha: 'DEMO42'
		});
		expect(accepted).toEqual({
			kind: 'needs_activation',
			email: 'new.student@campus.unimib.it'
		});

		expect(await session.activate('new.student@campus.unimib.it', '000000')).toEqual({
			ok: false,
			message: 'Codice di attivazione non valido.'
		});
		expect(await session.activate('new.student@campus.unimib.it', '123456')).toEqual({
			ok: true
		});
	});
});
