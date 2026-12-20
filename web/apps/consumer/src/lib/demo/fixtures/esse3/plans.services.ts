import { academicYear } from '#lib/data/academicYear.ts';
import { DemoCareer, DemoStudent } from '../../persona.ts';
import { esse3Error, json, route } from '../../router.ts';
import { demoActivityKey, demoOfferYear } from './courses.state.ts';
import { demoPlan, demoPlans, planHeader } from './plans.state.ts';

const API = 'https://s3w.si.unimib.it/e3rest/api/piani-service-v1/piani/:stuId';

const nothing = () => esse3Error(404, 'Nessun piano trovato');

/** The career's plans: the Android demo's approved one, or the one the student last submitted. */
export const routes = [
	/* The closed Fisica career kept no plan. */
	route(
		`GET ${API}`,
		(request) =>
			Number(request.params.stuId) === DemoStudent.career.id
				? json(demoPlans().map(planHeader))
				: nothing(),
		{ empty: nothing }
	),
	route(
		`GET ${API}/:pianoId`,
		(request) => {
			const plan = demoPlan(Number(request.params.pianoId));
			if (!plan) return nothing();
			/* An attuated plan ties each activity to its transcript row (`adsceAttId`). */
			const rows = new Map(DemoCareer.activities().map((row) => [row.id, row]));
			return json({
				...planHeader(plan),
				attivita: plan.activities.map((activity) => {
					const row = rows.get(activity.id);
					return {
						adsceId: activity.id,
						adsceAttId: row ? activity.id : null,
						sceltaFlg: 1,
						adLibCod: activity.code,
						adLibDes: activity.name,
						peso: activity.credits,
						annoCorso: activity.year,
						chiaveADContestualizzata: demoActivityKey(
							activity,
							row ? demoOfferYear(row) : academicYear()
						)
					};
				})
			});
		},
		{ empty: nothing }
	)
];
