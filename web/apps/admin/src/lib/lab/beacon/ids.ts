import type { Item } from '@mybicocca/lab-server/protocol';

export interface Uid {
	namespace: string;
	instance: string;
}

export interface IBeacon {
	uuid: string;
	major: string;
	minor: string;
}

/** The parts of the IDs a beacon broadcasts, from "ed:namespace:instance" and "ib:uuid:major:minor". */
export function idsOf({ broadcastId, otherIds }: Item<'beacon'>['fields']) {
	const uids: Uid[] = [];
	const ibeacons: IBeacon[] = [];
	for (const id of [broadcastId, ...(otherIds ?? [])]) {
		const [kind, a, b, c] = (id ?? '').split(':');
		if (kind === 'ed' && a && b) uids.push({ namespace: a, instance: b });
		else if (kind === 'ib' && a && b && c) ibeacons.push({ uuid: a, major: b, minor: c });
	}
	return { uids, ibeacons };
}
