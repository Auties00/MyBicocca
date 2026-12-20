import { describe, expect, it } from 'vitest';
import {
	acceptsTunneled,
	decodeSetCookies,
	encodeSetCookies,
	refusal,
	relayPath,
	relayTarget
} from './protocol.ts';

describe('relayTarget', () => {
	it('maps a relay path back to the upstream URL, query untouched', () => {
		const target = relayTarget('/relay/s3w.si.unimib.it/e3rest/api/login', '?a=%2F&b=1');
		expect(target?.href).toBe('https://s3w.si.unimib.it/e3rest/api/login?a=%2F&b=1');
	});

	it('refuses hosts outside the allowlist', () => {
		expect(relayTarget('/relay/example.com/x', '')).toBeUndefined();
		expect(relayTarget('/relay/constructor/x', '')).toBeUndefined();
		expect(relayTarget('/other/s3w.si.unimib.it/x', '')).toBeUndefined();
	});

	it('round-trips with relayPath', () => {
		const url = new URL('https://s3w.si.unimib.it/e3rest/api/login?a=1');
		const path = relayPath(url);
		const [pathname, search] = path.split('?');
		expect(relayTarget(pathname, `?${search}`)?.href).toBe(url.href);
	});
});

describe('refusal', () => {
	const allowed = (method: string, url: string) => refusal(method, new URL(url));

	it('allows the routes the app needs', () => {
		expect(allowed('GET', 'https://s3w.si.unimib.it/e3rest/api/login')).toBeUndefined();
		expect(allowed('PATCH', 'https://s3w.si.unimib.it/e3rest/api/x')).toBeUndefined();
		expect(
			allowed('GET', 'https://s3w.si.unimib.it/Guide/PaginaListaAppelli.do?FAC_ID=10033')
		).toBeUndefined();
		expect(allowed('GET', 'https://elearning.unimib.it/login/index.php')).toBeUndefined();
		expect(allowed('GET', 'https://elearning.unimib.it/mod/attendance/view.php')).toBeUndefined();
		expect(allowed('GET', 'https://elearning.unimib.it/mod/kalvidres/view.php')).toBeUndefined();
		expect(allowed('GET', 'https://elearning.unimib.it/course/info.php')).toBeUndefined();
		expect(
			allowed(
				'POST',
				'https://gestioneorari.didattica.unimib.it/PortaleStudentiUnimib/grid_call.php'
			)
		).toBeUndefined();
		expect(allowed('POST', 'https://reservation.affluences.com/api/reserve/42')).toBeUndefined();
		expect(allowed('GET', 'https://api.affluences.com/app/v4/sites/x')).toBeUndefined();
		expect(
			allowed('GET', 'https://unibicocca.compasscloud.it/api/apps/v1/mylunch/auth/getToken')
		).toBeUndefined();
		expect(allowed('GET', 'https://unibicocca.compasscloud.it/auth?HideHeader=1')).toBeUndefined();
		expect(
			allowed('GET', 'https://unibicocca.compasscloud.it/area-riservata/register')
		).toBeUndefined();
		expect(
			allowed('POST', 'https://unibicocca.compasscloud.it/area_riservata/convalida_immediata')
		).toBeUndefined();
	});

	it('lets CoffeecApp sign-in and the user API through, and nothing else', () => {
		const ok = [
			['POST', 'https://oauth.bitx.com/v1/oauth/authorize/signin'],
			['POST', 'https://oauth.bitx.com/v1/oauth/token'],
			['POST', 'https://oauth.bitx.com/v1/oauth/token/revoke/abc'],
			['GET', 'https://oauth.bitx.com/v1/users/abc/info'],
			['PATCH', 'https://oauth.bitx.com/v1/users/abc/extinfo'],
			['PATCH', 'https://oauth.bitx.com/v1/users/abc/password'],
			['POST', 'https://oauth.bitx.com/v1/users/abc/email/verification'],
			['POST', 'https://oauth.bitx.com/v1/users/abc/phone/verification'],
			['POST', 'https://oauth.bitx.com/v1/users/abc/phone/code/verify'],
			['DELETE', 'https://oauth.bitx.com/v1/users/abc'],
			['GET', 'https://api.bitx.com/v1/tags/users/abc'],
			['POST', 'https://api.bitx.com/v1/stickers/users/abc/info'],
			['POST', 'https://api.bitx.com/v1/payments/transactions/users/abc/open'],
			['POST', 'https://api.bitx.com/v1/payments/transactions/users/abc/offline']
		] as const;
		for (const [method, url] of ok)
			expect(allowed(method, url), `${method} ${url}`).toBeUndefined();
		expect(allowed('GET', 'https://api.bitx.com/v1/dispensers/x')).toBe('path_not_allowed');
		expect(allowed('POST', 'https://oauth.bitx.com/v1/oauth/authorize/other')).toBe(
			'path_not_allowed'
		);
		// Sign-up, password reset and changing email or phone are dropped on the web: the captcha
		// BitX demands for them can't be solved in the student's own browser.
		expect(allowed('POST', 'https://oauth.bitx.com/v1/oauth/authorize/signup')).toBe(
			'path_not_allowed'
		);
		expect(allowed('POST', 'https://oauth.bitx.com/v1/oauth/resetPassword')).toBe(
			'path_not_allowed'
		);
		expect(allowed('PATCH', 'https://oauth.bitx.com/v1/users/abc/email')).toBe('path_not_allowed');
		expect(allowed('PATCH', 'https://oauth.bitx.com/v1/users/abc/phone')).toBe('path_not_allowed');
		expect(allowed('POST', 'https://oauth.bitx.com/v1/users/abc/info')).toBe('method_not_allowed');
		expect(allowed('GET', 'https://oauth.bitx.com/v1/users/abc')).toBe('method_not_allowed');
		expect(allowed('DELETE', 'https://oauth.bitx.com/v1/users/..%2F..%2Fadmin')).toBe(
			'path_not_allowed'
		);
		expect(allowed('GET', 'https://api.bitx.com/v1/tags/..%2F..%2Fadmin')).toBe('path_not_allowed');
		expect(allowed('POST', 'https://oauth.bitx.com/v1/oauth/token/revoke/a%2Fb')).toBe(
			'path_not_allowed'
		);
		expect(allowed('POST', 'https://oauth.bitx.com/v1/users/abc/phone/code')).toBe(
			'path_not_allowed'
		);
	});

	it('keeps Moodle web services, files and legacy scraping login routes off the relay', () => {
		expect(allowed('POST', 'https://elearning.unimib.it/webservice/rest/server.php')).toBe(
			'path_not_allowed'
		);
		expect(allowed('GET', 'https://elearning.unimib.it/webservice/pluginfile.php/1/a.pdf')).toBe(
			'path_not_allowed'
		);
		expect(allowed('GET', 'https://elearning.unimib.it/admin/tool/mobile/autologin.php')).toBe(
			'path_not_allowed'
		);
		expect(allowed('GET', 'https://elearning.unimib.it/admin/tool/mobile/launch.php')).toBe(
			'path_not_allowed'
		);
		expect(allowed('GET', 'https://idp-idm.unimib.it/idp/profile/SAML2/Redirect/SSO')).toBe(
			'host_not_allowed'
		);
		expect(allowed('POST', 'https://sp.elearning.unimib.it/module.php/saml/sp/acs')).toBe(
			'host_not_allowed'
		);
		expect(allowed('GET', 'https://s3w.si.unimib.it/auth/studente/HomePageStudente.do')).toBe(
			'path_not_allowed'
		);
	});

	it('opens only the public exam list of the Esse3 pages, for reading', () => {
		expect(allowed('POST', 'https://s3w.si.unimib.it/Guide/PaginaListaAppelli.do')).toBe(
			'method_not_allowed'
		);
		expect(allowed('GET', 'https://s3w.si.unimib.it/Guide/PaginaRicercaAppelli.do')).toBe(
			'path_not_allowed'
		);
		expect(allowed('GET', 'https://s3w.si.unimib.it/Guide/PaginaListaAppelli.do/x')).toBe(
			'path_not_allowed'
		);
	});

	it('checks the method against the matching rule', () => {
		expect(allowed('POST', 'https://elearning.unimib.it/login/index.php')).toBe(
			'method_not_allowed'
		);
		expect(allowed('POST', 'https://elearning.unimib.it/course/info.php')).toBe(
			'method_not_allowed'
		);
		expect(
			allowed(
				'GET',
				'https://gestioneorari.didattica.unimib.it/PortaleStudentiUnimib/grid_call.php'
			)
		).toBe('method_not_allowed');
	});

	it('refuses unknown hosts, other schemes and ports', () => {
		expect(allowed('GET', 'https://example.com/')).toBe('host_not_allowed');
		expect(allowed('GET', 'http://s3w.si.unimib.it/e3rest/api/login')).toBe('host_not_allowed');
		expect(allowed('GET', 'https://s3w.si.unimib.it:8443/e3rest/api/login')).toBe(
			'host_not_allowed'
		);
	});

	it('normalizes dot segments before matching', () => {
		expect(allowed('GET', 'https://s3w.si.unimib.it/e3rest/api/../../admin')).toBe(
			'path_not_allowed'
		);
	});
});

describe('acceptsTunneled', () => {
	const planning = new URL('https://gestioneorari.didattica.unimib.it/portaleplanningAPI/api/x');
	const esse3 = new URL('https://s3w.si.unimib.it/e3rest/api/login');
	const affluences = new URL('https://api.affluences.com/app/v4/apps/checkin');

	it('sends Origin only with the fixed per-host value', () => {
		expect(acceptsTunneled('origin', 'https://gestioneorari.didattica.unimib.it', planning)).toBe(
			true
		);
		expect(acceptsTunneled('origin', 'https://evil.example', planning)).toBe(false);
		expect(acceptsTunneled('origin', 'https://gestioneorari.didattica.unimib.it', esse3)).toBe(
			false
		);
	});

	it('sends a User-Agent only from the enum, to its host', () => {
		const chrome =
			'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36';
		expect(acceptsTunneled('user-agent', chrome, affluences)).toBe(true);
		expect(acceptsTunneled('user-agent', chrome, esse3)).toBe(false);
		expect(acceptsTunneled('user-agent', 'MoodleMobile 4.5.0', esse3)).toBe(false);
	});

	it('sends a Referer only for an allowlisted https page', () => {
		expect(acceptsTunneled('referer', 'https://elearning.unimib.it/course/info.php', esse3)).toBe(
			true
		);
		expect(acceptsTunneled('referer', 'https://evil.example/', esse3)).toBe(false);
		expect(acceptsTunneled('referer', 'not a url', esse3)).toBe(false);
	});

	it('passes cookies and refuses anything else', () => {
		expect(acceptsTunneled('cookie', 'a=b', esse3)).toBe(true);
		expect(acceptsTunneled('x-forwarded-for', '1.2.3.4', esse3)).toBe(false);
	});
});

describe('Set-Cookie envelope', () => {
	it('round-trips cookies, escaping what a header value can not hold', () => {
		const cookies = ['MoodleSession=abc; path=/; secure', 'name=caffè; Path=/'];
		const header = encodeSetCookies(cookies);
		expect(header).toMatch(/^[\x20-\x7e]+$/);
		expect(decodeSetCookies(header)).toEqual(cookies);
	});

	it('reads a missing or broken envelope as no cookies', () => {
		expect(decodeSetCookies(null)).toEqual([]);
		expect(decodeSetCookies('{')).toEqual([]);
		expect(decodeSetCookies('[1,"a=b"]')).toEqual(['a=b']);
	});
});
