// The university, for the production build, which reaches it through the relay on its own address
// (`/relay/<host><path>`). Nothing leaves this machine.
//
// The data is the demo's own: the demo build's fixtures (the app's src/lib/demo/fixtures) for
// Esse3, Moodle's web service and the timetable (EasyStaff, Planning) are loaded from the web app's
// source and answer here as they answer in the demo, so `normal` is the demo's data and the fixtures
// `empty`, `huge` and `long-names` are made exactly as the demo build makes them
// (lib/demo/ciFixture.ts). What the stand-in does itself is the sign-in: Esse3 accepts the student's
// password (Basic, `PASSWORD`) or a token it issued (Bearer, ending in `.ci`), and answers `login` as
// the demo student; Moodle's sign-in (src/site/moodle.ts, through the relay's remote browser) accepts
// the same password, and its web service only the token that sign-in hands over (`WS_TOKEN`),
// refusing any other as Moodle does (`invalidtoken`). The app asks that web service straight from the
// browser, not through the relay: the page's setup (src/page/elsewhere.ts) sends those requests here.
//
// Not answered (503, the service is down: signing in must work without them): the other services
// (the library, the canteen, CoffeecApp, Moodle's web pages and autologin), whose sign-in the
// onboarding lets the student skip. As the real relay does, the upstream status is both the HTTP
// status and `x-relay-status`; Esse3 answers a list with nothing in it with a 404 and its own
// `retErrMsg`.
import { PASSWORD, USERNAME } from '../config/scenarios.ts';
import type { Fixture } from '../page/options.ts';
import { fixtureModules, loadDemo } from './demoModules.ts';
import { MOODLE_BROWSER, session, WS_TOKEN } from './moodle.ts';

export const RELAY = '/relay/';
const ESSE3 = 's3w.si.unimib.it';
const API = '/e3rest/api/';
const MOODLE = 'elearning.unimib.it';
const MOODLE_SERVICE = '/webservice/rest/server.php';
const BASIC = 'Basic ' + Buffer.from(USERNAME + ':' + PASSWORD).toString('base64');

/** The services whose fixtures are loaded: those the production build signs in to here. */
const SERVICES = ['esse3', 'moodle', 'easystaff', 'planning'];
/** Hosts answered from the fixtures; any other is down. */
const HOSTS = new Set([ESSE3, MOODLE, 'gestioneorari.didattica.unimib.it']);

/** What the demo's router gives a route (lib/demo/router.ts), as far as this file uses it. */
interface DemoRequest {
	method: string;
	url: URL;
	params: Readonly<Record<string, string>>;
	headers: Headers;
	text(): Promise<string>;
	form(): Promise<URLSearchParams>;
	formData(): Promise<FormData>;
	json<T>(): Promise<T>;
}
type DemoHandler = (request: DemoRequest) => Response | Promise<Response>;
interface DemoRoute {
	readonly handle: DemoHandler;
	readonly empty?: DemoHandler;
	/** The route answers what the account is (its careers): the `empty` account keeps it. */
	readonly account?: true;
}
interface Demo {
	match(route: DemoRoute, method: string, url: URL): Record<string, string> | undefined;
	reshape(value: unknown, fixture: Fixture): unknown;
	originalUrl(url: URL): URL;
	originalBody(body: string): string;
	resetDemoState(): void;
	/** The only token the demo's Moodle gives its files for. */
	token: string;
	student: {
		firstName: string;
		lastName: string;
		fiscalCode: string;
		personId: number;
		esse3UserId: number;
		recordUserId: string;
		studentNumber: string;
		career: {
			id: number;
			enrollmentTraitId: number;
			programId: number;
			description: string;
			statusCode: string;
		};
	};
}

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** An unsigned JWT for five minutes, ending in `.ci`: what the Bearer check accepts. */
function token(now: number) {
	const iat = Math.floor(now / 1000);
	return [
		part({ alg: 'none', typ: 'JWT' }),
		part({ sub: 'm.rossi99', iat, exp: iat + 300 }),
		'ci'
	].join('.');
}

function json(status: number, body: unknown) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'Content-Type': 'application/json' }
	});
}
const refused = (status: number, message: string) =>
	json(status, { retCode: -1, retErrMsg: message });

/** A fixture's answer as the relay passes it on: the status in `x-relay-status`, cookies and redirects in theirs. */
function relayed(answer: Response) {
	const headers = new Headers(answer.headers);
	headers.set('x-relay-status', String(answer.status));
	const cookies = headers.get('x-demo-set-cookie');
	headers.delete('x-demo-set-cookie');
	if (cookies !== null) headers.set('x-relay-set-cookie', cookies);
	const location = headers.get('location');
	if (answer.status >= 300 && answer.status < 400 && location !== null) {
		headers.delete('location');
		headers.set('x-relay-location', location);
		return new Response(null, { status: 200, headers });
	}
	const empty = [204, 205, 304].includes(answer.status);
	return new Response(empty ? null : answer.body, { status: answer.status, headers });
}

/** A request to the relay, as the site received it. */
export interface Relayed {
	method: string;
	/** `/relay/<host><path>` */
	path: string;
	/** `?…` or empty. */
	search: string;
	headers: Headers;
	/** Text, or the bytes as sent (an upload's file is not text). */
	body: string | ArrayBuffer;
}

const textOf = ({ body }: Relayed) => (typeof body === 'string' ? body : new TextDecoder().decode(body));

export class University {
	readonly #demo: Demo;
	readonly #routes: DemoRoute[];

	private constructor(demo: Demo, routes: DemoRoute[]) {
		this.#demo = demo;
		this.#routes = routes;
	}

	/** Loads the demo's fixtures from the web app's source; fails, naming it, for a module that does not load. */
	static async load() {
		const fixtures = fixtureModules(SERVICES);
		const loaded = await loadDemo(['router.ts', 'ciFixture.ts', 'persona.ts', 'state.ts', 'tokens.ts', ...fixtures]);
		const module = <T>(path: string) => loaded.get(path) as T;
		const { match } = module<Pick<Demo, 'match'>>('router.ts');
		const { reshape, originalUrl, originalBody } = module<Pick<Demo, 'reshape' | 'originalUrl' | 'originalBody'>>('ciFixture.ts');
		const { DemoStudent } = module<{ DemoStudent: Demo['student'] }>('persona.ts');
		const { resetDemoState } = module<Pick<Demo, 'resetDemoState'>>('state.ts');
		const { DEMO_WS_TOKEN } = module<{ DEMO_WS_TOKEN: string }>('tokens.ts');
		return new University(
			{ match, reshape, originalUrl, originalBody: (body) => String(originalBody(body)), resetDemoState, token: DEMO_WS_TOKEN, student: DemoStudent },
			fixtures.flatMap((path) => module<{ routes?: DemoRoute[] }>(path).routes ?? [])
		);
	}

	/** Esse3's `login`, as the demo answers it (its own module needs the demo's tokens). */
	#login() {
		const s = this.#demo.student;
		const career = {
			stuId: s.career.id,
			matId: s.career.enrollmentTraitId,
			matricola: s.studentNumber,
			cdsId: s.career.programId,
			cdsDes: s.career.description,
			staStuCod: s.career.statusCode,
			staStuDes: 'Attivo',
			staMatCod: 'A',
			staMatDes: 'Attivo'
		};
		return {
			user: {
				firstName: s.firstName.toUpperCase(),
				lastName: s.lastName.toUpperCase(),
				sex: 'M',
				codFis: s.fiscalCode,
				persId: s.personId,
				id: s.esse3UserId,
				grpId: 6,
				grpDes: 'Studenti',
				sessionTimeout: 30,
				userId: s.recordUserId,
				// As the demo answers it for every fixture: the empty account is a student with a career.
				trattiCarriera: [career]
			},
			authToken: 'CI000000000000000000000000000000',
			expPwd: false,
			jwt: null,
			profili: [{ grpId: 6, des: 'Studenti', userId: s.recordUserId }]
		};
	}

	/** The fixtures' answer, as the demo build gives it for this fixture. */
	async #fixtures(request: Relayed, url: URL, fixture: Fixture) {
		const target = fixture === 'huge' ? this.#demo.originalUrl(url) : url;
		const body = fixture === 'huge' ? this.#demo.originalBody(textOf(request)) : textOf(request);
		const method = request.method === 'HEAD' ? 'GET' : request.method.toUpperCase();
		const headers = new Headers();
		const cookie = request.headers.get('x-relay-h-cookie');
		if (cookie) headers.set('cookie', cookie);
		const type = request.headers.get('content-type');
		if (type) headers.set('content-type', type);
		for (const route of this.#routes) {
			const params = this.#demo.match(route, method, target);
			if (params === undefined) continue;
			const asked: DemoRequest = {
				method,
				url: target,
				params,
				headers,
				text: async () => body,
				json: async <T>() => JSON.parse(body) as T,
				form: async () => (method === 'GET' ? target.searchParams : new URLSearchParams(body)),
				formData: () => new Response(request.body, { headers }).formData()
			};
			const handle = fixture === 'empty' && route.empty && !route.account ? route.empty : route.handle;
			return this.#shaped(await handle(asked), fixture);
		}
		return undefined;
	}

	async #shaped(answer: Response, fixture: Fixture) {
		if (fixture !== 'huge' && fixture !== 'long-names') return answer;
		if (!answer.headers.get('content-type')?.includes('json')) return answer;
		const data: unknown = await answer.json();
		const headers = new Headers(answer.headers);
		headers.delete('content-length');
		return new Response(JSON.stringify(this.#demo.reshape(data, fixture)), {
			status: answer.status,
			headers
		});
	}

	/**
	 * The relay's own answers for Moodle's sign-in browser (src/site/moodle.ts): no bot check, nothing
	 * to warm, and a session with no queue, whose socket the site opens. Undefined for other paths.
	 */
	/** The tickets `session` issued, which the socket checks as the relay does. */
	readonly #tickets = new Set<string>();

	#moodleBrowser(request: Relayed): Response | undefined {
		const method = request.method.toUpperCase();
		if (request.path === MOODLE_BROWSER.config && method === 'GET')
			return json(200, { turnstileSiteKey: null });
		if (request.path === MOODLE_BROWSER.prewarm && method === 'POST')
			return new Response(null, { status: 204 });
		if (request.path === MOODLE_BROWSER.session && method === 'POST') {
			const ticket = crypto.randomUUID();
			this.#tickets.add(ticket);
			return json(200, session(ticket));
		}
		return undefined;
	}

	/**
	 * What the relay answers a socket to Moodle's sign-in browser before it opens: 400 without a ticket,
	 * 404 for one it never issued (or issued before the last reset), nothing for one of its own.
	 */
	refusesSocket(ticket: string | undefined): Response | undefined {
		if (!ticket) return new Response('Missing ticket', { status: 400 });
		if (!this.#tickets.has(ticket)) return new Response('Invalid or expired ticket', { status: 404 });
		return undefined;
	}

	/** Forgets the tickets issued and what was written (a booking, a post): a scenario never meets another's. */
	reset(): void {
		this.#tickets.clear();
		this.#demo.resetDemoState();
	}

	/** Answers what the app sends to `/relay/…`, as the fixture's student; undefined for any other path. */
	async answer(
		request: Relayed,
		fixture: Fixture,
		now = Date.now()
	): Promise<Response | undefined> {
		if (!request.path.startsWith(RELAY)) return undefined;
		const signIn = this.#moodleBrowser(request);
		if (signIn) return signIn;
		const target = request.path.slice(RELAY.length);
		const slash = target.indexOf('/');
		const host = slash < 0 ? target : target.slice(0, slash);
		// Of Moodle, only the web service (its web pages need the SSO's session).
		if (!HOSTS.has(host) || (host === MOODLE && !target.startsWith(`${MOODLE}/webservice/`)))
			return relayed(refused(503, 'Servizio non disponibile'));
		let url: URL;
		try {
			url = new URL(`https://${target}${request.search}`);
		} catch {
			return relayed(refused(400, 'Indirizzo non valido'));
		}
		if (host === ESSE3 && url.pathname.startsWith(API)) {
			const header = request.headers.get('authorization') ?? '';
			if (header !== BASIC && !/^Bearer [\w-]+\.[\w-]+\.ci$/.test(header))
				return relayed(refused(401, 'Credenziali non valide'));
			const verb = request.method.toUpperCase() === 'HEAD' ? 'GET' : request.method.toUpperCase();
			const name = `${verb} ${url.pathname.slice(API.length).replace(/\/$/, '')}`;
			if (name === 'GET login/jwt/new') return relayed(json(200, { jwt: token(now) }));
			if (name === 'GET login')
				return relayed(await this.#shaped(json(200, this.#login()), fixture));
			if (name === 'GET logout') return relayed(new Response(null, { status: 200 }));
		}
		if (host === MOODLE && url.pathname === MOODLE_SERVICE) {
			const token =
				new URLSearchParams(textOf(request)).get('wstoken') ?? url.searchParams.get('wstoken');
			// Moodle refuses a token with a 200 and its own exception.
			if (token !== WS_TOKEN)
				return relayed(
					json(200, {
						exception: 'moodle_exception',
						errorcode: 'invalidtoken',
						message: 'Token non valido'
					})
				);
		}
		// Moodle's files are asked with the token in the address, which their module checks against the demo's:
		// that one goes in for the sign-in's own, and nothing for any other.
		const asked = url.searchParams.get('token');
		if (host === MOODLE && asked !== null) url.searchParams.set('token', asked === WS_TOKEN ? this.#demo.token : '');
		const answer = await this.#fixtures(request, url, fixture);
		if (answer) return relayed(answer);
		return relayed(
			host === ESSE3
				? refused(404, 'Nessun dato trovato')
				: new Response('Not found', { status: 404 })
		);
	}
}
