import { esse3Date } from '../../dates.ts';
import { DemoStudent } from '../../persona.ts';
import { esse3Error, json, route } from '../../router.ts';

const API = 'https://s3w.si.unimib.it/e3rest/api';

export const routes = [
	route(
		`GET ${API}/carriere-service-v1/carriere`,
		() => {
			const { career, pastCareer, secondCareer } = DemoStudent;
			const person = {
				persId: DemoStudent.personId,
				cognome: DemoStudent.lastName.toUpperCase(),
				nome: DemoStudent.firstName.toUpperCase(),
				sesso: 'M',
				userId: DemoStudent.recordUserId,
				codFis: DemoStudent.fiscalCode,
				emailAte: DemoStudent.email
			};
			return json([
				{
					persId: DemoStudent.personId,
					cognome: DemoStudent.lastName.toUpperCase(),
					nome: DemoStudent.firstName.toUpperCase(),
					sesso: 'M',
					userId: DemoStudent.recordUserId,
					codFis: DemoStudent.fiscalCode,
					emailAte: DemoStudent.email,
					staStuCod: career.statusCode,
					statiStuDes: 'Attivo',
					aaId: career.academicYear,
					aaDes: `${career.academicYear}/${career.academicYear + 1}`,
					dataImm: esse3Date(new Date(career.academicYear, 8, 15)),
					aaIscrId: career.academicYearEnrollmentId,
					matricola: DemoStudent.studentNumber,
					annoCorso: 2,
					sedeId: 1,
					sediDes: 'MILANO',
					staMatCod: 'A',
					tipoIscrCod: 'IC',
					ptFlg: 0,
					sospFlg: 0,
					p06CdsCod: career.easyStaffProgramCode,
					p06CdsDes: career.description,
					matId: career.enrollmentTraitId,
					aaOrdId: career.academicYear,
					pdsId: 9999,
					cdsId: career.programId,
					stuId: career.id,
					aaImm1: career.academicYear,
					aaRegId: career.academicYear
				},
				{
					...person,
					staStuCod: pastCareer.statusCode,
					statiStuDes: pastCareer.statusDescription,
					motStastuDes: pastCareer.statusReason,
					aaId: pastCareer.academicYear,
					aaDes: `${pastCareer.academicYear}/${pastCareer.academicYear + 1}`,
					dataImm: esse3Date(new Date(pastCareer.academicYear, 8, 15)),
					aaIscrId: pastCareer.academicYearEnrollmentId,
					matricola: '880412',
					annoCorso: 1,
					sedeId: 1,
					sediDes: 'MILANO',
					staMatCod: 'X',
					tipoIscrCod: 'IC',
					ptFlg: 0,
					sospFlg: 0,
					p06CdsCod: pastCareer.easyStaffProgramCode,
					p06CdsDes: pastCareer.description,
					matId: pastCareer.enrollmentTraitId,
					aaOrdId: pastCareer.academicYear,
					pdsId: 9999,
					cdsId: pastCareer.programId,
					stuId: pastCareer.id,
					aaImm1: pastCareer.academicYear,
					aaRegId: pastCareer.academicYear
				},
				{
					...person,
					staStuCod: secondCareer.statusCode,
					statiStuDes: 'Attivo',
					aaId: secondCareer.academicYear,
					aaDes: `${secondCareer.academicYear}/${secondCareer.academicYear + 1}`,
					dataImm: esse3Date(new Date(secondCareer.academicYear, 8, 12)),
					aaIscrId: secondCareer.academicYearEnrollmentId,
					matricola: secondCareer.studentNumber,
					annoCorso: 2,
					sedeId: 1,
					sediDes: 'MILANO',
					staMatCod: 'A',
					tipoIscrCod: 'IC',
					ptFlg: 0,
					sospFlg: 0,
					p06CdsCod: secondCareer.easyStaffProgramCode,
					p06CdsDes: secondCareer.description,
					matId: secondCareer.enrollmentTraitId,
					aaOrdId: secondCareer.academicYear,
					pdsId: 9999,
					cdsId: secondCareer.programId,
					stuId: secondCareer.id,
					aaImm1: secondCareer.academicYear,
					aaRegId: secondCareer.academicYear
				}
			]);
		},
		// The suite's empty account is still a student with a career; only the dev scenario has none.
		{ empty: () => esse3Error(404, 'Nessuna carriera trovata'), account: true }
	)
];
