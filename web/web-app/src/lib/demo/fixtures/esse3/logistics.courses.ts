import { DemoCareer } from '../../persona.ts';
import { esse3Error, json, route } from '../../router.ts';
import {
	demoActivityKey,
	demoOffered,
	demoPartitionKey,
	demoPartitions,
	demoPeriod,
	demoUnit
} from './courses.state.ts';

/**
 * Esse3's public logistics: the partitions of a course's edition, and the teaching units of a
 * logistic unit with the `uGovArId` EasyStaff codes their lessons by.
 */

const API = 'https://s3w.si.unimib.it/e3rest/api/logistica-service-v1/logistica';

const nothing = () => esse3Error(404, 'Nessuna logistica trovata');

export const routes = [
	route(
		`GET ${API}`,
		({ url }) => {
			const year = Number(url.searchParams.get('aaOffId'));
			const activity = DemoCareer.activities().find(
				(item) => item.code === url.searchParams.get('adCod')
			);
			if (!activity || !demoOffered(year)) return nothing();
			const period = demoPeriod(activity, year);
			const rows = demoPartitions(activity, year).map((partition) => ({
				chiaveADFisica: demoActivityKey(activity, year),
				chiavePartizione: demoPartitionKey(activity, year, partition),
				dataInizio: period.start,
				dataFine: period.end,
				linguaDidCod: 'ita',
				linguaDidDes: 'ITALIANO',
				tipoDidCod: 'C',
				tipoDidDes: 'Convenzionale'
			}));
			return rows.length === 0 ? nothing() : json(rows);
		},
		{ empty: nothing }
	),
	route(
		`GET ${API}/:adLogId/udLogConDettagli`,
		(request) => {
			const unitId = Number(request.params.adLogId);
			const unit = demoUnit(unitId);
			if (!unit || !demoOffered(unit.year)) return nothing();
			const { activity, year } = unit;
			return json(
				demoPartitions(activity, year).map((partition, index) => {
					const key = demoPartitionKey(activity, year, partition);
					return {
						udLogId: unitId * 10 + index,
						uGovArId: partition.areaId,
						chiavePartizione: key,
						CaricoDocenti: [],
						SyllabusUD: [
							{
								adLogId: unitId,
								udLogId: unitId * 10 + index,
								chiavePartizione: key,
								chiaveUDContestualizzata: {
									chiaveAdContestualizzata: demoActivityKey(activity, year),
									udId: activity.id,
									udCod: `${activity.code}M`,
									udDes: activity.name
								},
								desUdPubblFlg: 1,
								masterFlg: 1,
								realMasterFlg: 1,
								uGovArId: partition.areaId
							}
						]
					};
				})
			);
		},
		{ empty: nothing }
	)
];
