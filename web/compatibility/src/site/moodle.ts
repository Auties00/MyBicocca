// Moodle's sign-in, for the production build. Its onboarding signs in to E-Learning in a tab of its
// own (`/login/moodle-remote`): the relay runs the university's sign-in page in a browser of its own
// and mirrors it into that tab over a WebSocket (the relay's `src/browser/protocol.ts`, whose paths
// and messages are repeated here), and once Moodle hands over its mobile tokens the tab gives them to
// the onboarding and closes. This stand-in plays the relay's browser: the mirrored page is a sign-in
// form drawn here, which accepts the student's password alone (Esse3's rule: `PASSWORD`), shows
// the IdP's error for any other (as does the SPID provider's page, one press away), and hands over `WS_TOKEN`, the only token Moodle's web service
// accepts here (src/site/university.ts). Nothing leaves this machine.
//
//   GET  /relay/x/moodle-browser/config    no bot check
//   POST /relay/x/moodle-browser/prewarm   nothing to warm
//   POST /relay/x/moodle-browser/session   a ticket for the socket, no queue
//   WS   /relay/x/moodle-browser/ws        the mirrored sign-in page
import type { WSContext, WSEvents } from 'hono/ws';

const PREFIX = '/relay/x/moodle-browser';
export const MOODLE_BROWSER = {
	config: `${PREFIX}/config`,
	prewarm: `${PREFIX}/prewarm`,
	session: `${PREFIX}/session`,
	ws: `${PREFIX}/ws`
} as const;

/** The token Moodle's web service accepts: the one this sign-in hands over (Moodle's are 32 hex digits). */
export const WS_TOKEN = 'c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1c1';
const PRIVATE_TOKEN = 'ciPrivateToken';

/** phantom-stream's full snapshot message (`STREAM.SNAPSHOT`). */
const SNAPSHOT = 'ext:dom-snapshot';

/** The IdP's own words, as the university's sign-in page shows them. */
const REFUSED = 'Le credenziali inserite non sono corrette.';

/** The answer to `session`: the socket's address, with a ticket only this site checks. */
export function session(ticket: string) {
	return {
		ticket,
		wsPath: `${MOODLE_BROWSER.ws}?ticket=${ticket}`,
		queuePosition: 0,
		estimatedWaitSec: 0
	};
}

/** The student who may sign in: the university's address (its username is the part before `@`). */
export interface Student {
	username: string;
	password: string;
}

/** What the sign-in shows: the university's form, the same after a refusal, or a SPID provider's. */
type Shown = 'form' | 'refused' | 'spid';

/**
 * The sign-in page as the mirror shows it: the body's markup, and the preorder ids of its elements
 * (phantom-stream's `nodeIds`), by which the tab names what the student types into and presses.
 */
function page(shown: Shown) {
	const spid = shown === 'spid';
	const html =
		(spid
			? '<main class="idp"><h1>Accesso con SPID</h1><p>Gestore di prova</p>'
			: '<main class="idp"><h1>Accesso ai servizi online</h1><p>Università degli Studi di Milano-Bicocca</p>') +
		(shown === 'refused' ? `<p class="error" role="alert">${REFUSED}</p>` : '') +
		'<form id="login" method="post">' +
		'<label for="username">Nome utente</label>' +
		'<input id="username" name="j_username" type="text" autocomplete="username">' +
		'<label for="password">Password</label>' +
		'<input id="password" name="j_password" type="password" autocomplete="current-password">' +
		'<button type="submit" name="_eventId_proceed">Accedi</button>' +
		(spid ? '' : '<button type="button" name="spid">Entra con SPID</button>') +
		'</form></main>';
	const tags = [...html.matchAll(/<([a-z][a-z0-9]*)\b([^>]*)>/g)];
	const ids = tags.map((_, i) => String(i + 1));
	const idOf = (pattern: RegExp) => ids[tags.findIndex((t) => pattern.test(t[0]))];
	return {
		html,
		nodeIds: ids,
		form: idOf(/^<form/),
		username: idOf(/name="j_username"/),
		password: idOf(/name="j_password"/),
		submit: idOf(/^<button type="submit"/),
		spid: idOf(/name="spid"/)
	};
}

const STYLE = `
body { font: 16px/1.4 system-ui, sans-serif; color: #1d1d1f; background: #fff; }
.idp { box-sizing: border-box; max-width: 420px; margin: 0 auto; padding: 32px 20px; }
h1 { font-size: 22px; margin: 0 0 4px; }
p { margin: 0 0 20px; color: #555; }
.error { padding: 10px 12px; border-radius: 8px; background: #fde7ea; color: #8a1027; }
form { display: grid; gap: 8px; }
label { font-weight: 600; margin-top: 8px; }
input { font: inherit; padding: 10px 12px; border: 1px solid #888; border-radius: 8px; }
button { font: inherit; margin-top: 16px; padding: 12px; border: 0; border-radius: 8px; background: #a3123a; color: #fff; }
`;

/**
 * One tab's sign-in, over its socket: the page, what is typed into it, and the verdict when the form
 * is sent (by its button, Enter in a field, or the form itself).
 */
/**
 * The mirrored sign-in page, for one tab's socket. `down`: the remote browser cannot start, and the
 * socket says so at once, as the relay does when its container does not start.
 */
export function signIn(student: Student, options: { down?: boolean } = {}): WSEvents {
	const names = [student.username, student.username.split('@')[0]];
	let doc = 0;
	let shown = page('form');
	const typed = new Map<string, string>();
	const send = (socket: WSContext, message: unknown) => socket.send(JSON.stringify(message));
	const show = (socket: WSContext, what: Shown) => {
		doc += 1;
		shown = page(what);
		const host = what === 'spid' ? 'spid.example' : 'idp.unimib.it';
		typed.clear();
		send(socket, {
			type: 'nav',
			url: `https://${host}/idp/profile/SAML2/Redirect/SSO?execution=e1s${doc}`,
			host,
			externalIdp: what === 'spid',
			canGoBack: false
		});
		send(socket, {
			type: 'ps_message',
			docSeq: doc,
			psType: SNAPSHOT,
			payload: {
				html: shown.html,
				nodeIds: shown.nodeIds,
				truncated: false,
				missingDescendants: 0,
				stylesheets: [],
				inlineStyles: [STYLE],
				htmlAttrs: { lang: 'it' },
				bodyAttrs: {},
				htmlStyle: '',
				bodyStyle: '',
				scrollX: 0,
				scrollY: 0,
				viewportWidth: 420,
				viewportHeight: 640,
				pageWidth: 420,
				pageHeight: 640,
				url: `https://${host}/idp/profile/SAML2/Redirect/SSO`,
				title: 'Accesso ai servizi online',
				streamSessionId: 'ci-' + doc,
				snapshotId: doc
			}
		});
		send(socket, { type: 'status', phase: 'ready' });
	};
	const submit = (socket: WSContext) => {
		const name = typed.get(shown.username) ?? '';
		const password = typed.get(shown.password) ?? '';
		if (!names.includes(name.trim().toLowerCase()) || password !== student.password)
			return show(socket, 'refused');
		send(socket, { type: 'status', phase: 'completing' });
		send(socket, { type: 'auth_success', wsToken: WS_TOKEN, privateToken: PRIVATE_TOKEN });
	};
	return {
		onOpen: (_event, socket) => {
			if (options.down) {
				send(socket, { type: 'error', code: 'browser_unavailable', message: 'Unable to start remote browser container.' });
				return;
			}
			send(socket, { type: 'status', phase: 'navigating' });
			show(socket, 'form');
		},
		onMessage: (event, socket) => {
			let message: { type?: string; docSeq?: number; nodeId?: string; value?: string; key?: string };
			try {
				message = JSON.parse(String(event.data)) as typeof message;
			} catch {
				return;
			}
			// What was meant for a page no longer shown is dropped, as the relay drops it.
			if (message.docSeq !== undefined && message.docSeq !== doc) return;
			switch (message.type) {
				case 'dom_input':
					if (message.nodeId) typed.set(message.nodeId, message.value ?? '');
					break;
				case 'dom_submit':
					if (message.nodeId === shown.form) submit(socket);
					break;
				case 'dom_click':
					if (message.nodeId === shown.submit) submit(socket);
					else if (message.nodeId && message.nodeId === shown.spid) show(socket, 'spid');
					break;
				case 'dom_key':
					if (message.key === 'Enter') submit(socket);
					break;
			}
		}
	};
}
