import { DemoStudent } from '../../persona.ts';
import { esse3Error, json, route } from '../../router.ts';

const API = 'https://s3w.si.unimib.it/e3rest/api';

export const routes = [
	route(
		`GET ${API}/libretto-service-v2/libretti`,
		() => {
			const { career, pastCareer, secondCareer } = DemoStudent;
			return json([
				{
					stuId: career.id,
					matId: career.enrollmentTraitId,
					cdsCod: career.easyStaffProgramCode,
					cdsId: career.programId,
					aaOrdId: career.academicYear,
					pdsCod: 'GEN',
					pdsId: 9999,
					staStuCod: career.statusCode,
					staMatCod: 'A',
					annoCorso: 2,
					aaIscrId: career.academicYearEnrollmentId,
					durataAnni: 3,
					ultimoAnnoFlg: 0,
					tipoCorsoCod: career.courseTypeCode,
					aaRegId: career.academicYear,
					ptFlg: 0
				},
				{
					stuId: pastCareer.id,
					matId: pastCareer.enrollmentTraitId,
					cdsCod: pastCareer.easyStaffProgramCode,
					cdsId: pastCareer.programId,
					aaOrdId: pastCareer.academicYear,
					pdsCod: 'GGG',
					pdsId: 9999,
					staStuCod: pastCareer.statusCode,
					staMatCod: 'X',
					annoCorso: 1,
					aaIscrId: pastCareer.academicYearEnrollmentId,
					durataAnni: 3,
					ultimoAnnoFlg: 0,
					tipoCorsoCod: pastCareer.courseTypeCode,
					aaRegId: pastCareer.academicYear,
					ptFlg: 0
				},
				{
					stuId: secondCareer.id,
					matId: secondCareer.enrollmentTraitId,
					cdsCod: secondCareer.easyStaffProgramCode,
					cdsId: secondCareer.programId,
					aaOrdId: secondCareer.academicYear,
					pdsCod: 'GGG',
					pdsId: 9999,
					staStuCod: secondCareer.statusCode,
					staMatCod: 'A',
					annoCorso: 2,
					aaIscrId: secondCareer.academicYearEnrollmentId,
					durataAnni: 3,
					ultimoAnnoFlg: 0,
					tipoCorsoCod: secondCareer.courseTypeCode,
					aaRegId: secondCareer.academicYear,
					ptFlg: 0
				}
			]);
		},
		{ empty: () => esse3Error(404, 'Nessun libretto trovato') }
	)
];
