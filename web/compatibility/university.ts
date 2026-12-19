import type { IncomingMessage, ServerResponse } from 'node:http';

// The university's answers to a sign-in, for the production build, which reaches it through the
// relay on its own address. The student is the demo's invented one. Nothing leaves this machine.
export const USERNAME = 'm.rossi99@campus.unimib.it';
export const PASSWORD = 'prova-ci';

const API = 's3w.si.unimib.it/e3rest/api/';
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = () => {
	const iat = Math.floor(Date.now() / 1000);
	return [
		part({ alg: 'none', typ: 'JWT' }),
		part({ sub: 'm.rossi99', iat, exp: iat + 300 }),
		'ci'
	].join('.');
};
const year = new Date().getFullYear() - 2;
const answers: Record<string, () => unknown> = {
	'login/jwt/new': () => ({ jwt: token() }),
	login: () => ({
		user: {
			firstName: 'MARCO',
			lastName: 'ROSSI',
			sex: 'M',
			codFis: 'RSSMRC03A01F205X',
			persId: 730001,
			id: 760001,
			grpId: 6,
			grpDes: 'Studenti',
			sessionTimeout: 30,
			userId: 'm.rossi99',
			trattiCarriera: [
				{
					stuId: 700001,
					matId: 710001,
					matricola: '900123',
					cdsId: 10001,
					cdsDes: 'INFORMATICA',
					staStuCod: 'A',
					staStuDes: 'Attivo',
					staMatCod: 'A',
					staMatDes: 'Attivo'
				}
			]
		},
		authToken: 'CI000000000000000000000000000000',
		expPwd: false,
		jwt: null,
		profili: [{ grpId: 6, des: 'Studenti', userId: 'm.rossi99' }]
	}),
	'carriere-service-v1/carriere': () => [
		{
			persId: 730001,
			cognome: 'ROSSI',
			nome: 'MARCO',
			sesso: 'M',
			userId: 'm.rossi99',
			codFis: 'RSSMRC03A01F205X',
			emailAte: USERNAME,
			staStuCod: 'A',
			statiStuDes: 'Attivo',
			aaId: year,
			aaDes: `${year}/${year + 1}`,
			dataImm: `15/09/${year} 00:00:00`,
			aaIscrId: 720001,
			matricola: '900123',
			annoCorso: 2,
			sedeId: 1,
			sediDes: 'MILANO',
			staMatCod: 'A',
			tipoIscrCod: 'IC',
			ptFlg: 0,
			sospFlg: 0,
			p06CdsCod: 'E3101Q',
			p06CdsDes: 'INFORMATICA',
			matId: 710001,
			aaOrdId: year,
			pdsId: 9999,
			cdsId: 10001,
			stuId: 700001,
			aaImm1: year,
			aaRegId: year
		}
	]
};

/** Answers what the app sends to `/relay/…`. Returns false for any other address. */
export function university(req: IncomingMessage, res: ServerResponse) {
	const path = req.url!.split('?')[0];
	if (!path.startsWith('/relay/')) return false;
	const reply = (status: number, body: unknown) => {
		res.writeHead(status, { 'Content-Type': 'application/json', 'x-relay-status': String(status) });
		res.end(JSON.stringify(body));
	};
	const refused = (status: number, message: string) =>
 reply(status, { retCode: -1, retErrMsg: message });
	const target = path.slice('/relay/'.length);
	if (!target.startsWith(API)) {
		// Moodle and the rest are down: signing in must work without them.
		refused(503, 'Servizio non disponibile');
		return true;
	}
	const name = target.slice(API.length);
	const header = req.headers.authorization ?? '';
	const basic = 'Basic ' + Buffer.from(USERNAME + ':' + PASSWORD).toString('base64');
	if (header !== basic && !/^Bearer .+\.ci$/.test(header)) refused(401, 'Credenziali non valide');
	else if (Object.hasOwn(answers, name)) reply(200, answers[name]());
	else refused(404, 'Nessun dato trovato');
	return true;
}
