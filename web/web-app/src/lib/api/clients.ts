import { createAffluencesApi, type AffluencesApi } from '@mybicocca/data-api/affluences';
import { createCompassApi, type CompassApi } from '@mybicocca/data-api/compass';
import {
	createEasyStaffApi,
	createEasyStaffPlanningApi,
	type EasyStaffApi,
	type EasyStaffPlanningApi
} from '@mybicocca/data-api/easystaff';
import {
	createKalturaApi,
	createMoodleWebApi,
	type KalturaApi,
	type MoodleWebApi
} from '@mybicocca/data-api/elearning';
import { CookieJar } from './cookies.ts';
import type { Transport } from './transport.ts';

/** The clients of services that know no user: one set per transport, shared by every account. */
export interface DeviceClients {
	/** Lecture videos; direct, never relayed. */
	kaltura: KalturaApi;
	/** Timetables, rooms, exams calendar and EasyBadge. */
	easyStaff: EasyStaffApi;
	/**
	 * EasyStaff with its timetables asked in the list view: a tenth of the grid's size, with the
	 * subject codes but no event id nor `CodiceGenerale`. It tells which subjects have lessons;
	 * the lessons themselves come from `easyStaff`.
	 */
	easyStaffList: EasyStaffApi;
	/** Information desk appointments (portal 2), with its guest token in a jar of this browser. */
	planning: EasyStaffPlanningApi;
	/** Library seats; the account's auth objects come from the library feature. */
	affluences: AffluencesApi;
	/** Public menus and the signed-in Compass canteen account. */
	compass: CompassApi;
	/**
	 * Moodle's public pages, such as a course's `course/info.php`, read as a visitor: no account's
	 * session, so no sign-in ever runs for them.
	 */
	moodleWebPublic: MoodleWebApi;
}

/**
 * A `fetch` that asks EasyStaff's timetable for its list view. The SDK has no parameter for it,
 * so the form field is added on the way out.
 */
function listView(send: typeof fetch): typeof fetch {
	return (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		if (
			!(init?.body instanceof URLSearchParams) ||
			!new URL(url).pathname.endsWith('/grid_call.php')
		)
			return send(input, init);
		const body = new URLSearchParams(init.body);
		body.set('visualizzazione_orario', 'list');
		return send(input, { ...init, body });
	};
}

const built = new WeakMap<Transport, DeviceClients>();

export function deviceClients(transport: Transport): DeviceClients {
	let clients = built.get(transport);
	if (clients === undefined) {
		const send = transport.fetch({ timeoutMs: 30_000 });
		clients = {
			kaltura: createKalturaApi({ fetch: send }),
			easyStaff: createEasyStaffApi({ fetch: send }),
			easyStaffList: createEasyStaffApi({ fetch: listView(send) }),
			planning: createEasyStaffPlanningApi(
				{ portalId: 2, portalCode: 'unimib-segreteria' },
				{ fetch: transport.fetch({ jar: new CookieJar(), timeoutMs: 30_000 }) }
			),
			affluences: createAffluencesApi({ fetch: send }),
			compass: createCompassApi({ fetch: send }),
			moodleWebPublic: createMoodleWebApi({
				fetch: transport.fetch({ jar: new CookieJar(), redirect: 'follow', timeoutMs: 30_000 })
			})
		};
		built.set(transport, clients);
	}
	return clients;
}
