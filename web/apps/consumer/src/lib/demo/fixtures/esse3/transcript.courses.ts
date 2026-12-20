import { DemoCareer, DemoSharedCourse, DemoStudent } from '../../persona.ts';
import { esse3Error, json, route } from '../../router.ts';
import {
	demoActivityKey,
	demoOfferYear,
	demoPartitionKey,
	demoPartitions
} from './courses.state.ts';

/**
 * The partitions the transcript names: as on Esse3, only for the courses attended that aren't
 * split; a split course's row names none.
 */

const API = 'https://s3w.si.unimib.it/e3rest/api/libretto-service-v2/libretti/:matId/partizioni';

const nothing = () => esse3Error(404, 'Nessuna partizione trovata');

export const routes = [
	route(
		`GET ${API}`,
		(request) => {
			if (Number(request.params.matId) !== DemoStudent.career.enrollmentTraitId) return nothing();
			const entries = DemoCareer.activities()
				/* A shared course's row names its unit too: the only way to the course hosting it. */
				.filter((activity) => activity.attending || activity.code === DemoSharedCourse.code)
				.flatMap((activity) => {
					const year = demoOfferYear(activity);
					const partitions = demoPartitions(activity, year);
					if (partitions.length !== 1) return [];
					return [
						{
							adpartId: activity.id * 10,
							adsceId: activity.id,
							matId: DemoStudent.career.enrollmentTraitId,
							chiaveAdContestualizzata: demoActivityKey(activity, year),
							chiavePartizione: demoPartitionKey(activity, year, partitions[0])
						}
					];
				});
			return entries.length === 0 ? nothing() : json(entries);
		},
		{ empty: nothing }
	)
];
