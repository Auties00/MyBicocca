import { createAffluencesApi, type AffluencesApi } from '@mybicocca/data-api/affluences';
import { createCoffeecAppApi, type CoffeecAppApi } from '@mybicocca/data-api/coffeecapp';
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
import { createEsse3Api, type Esse3Api } from '@mybicocca/data-api/esse3';
import { CookieJar } from './cookies.ts';
import type { Transport } from './transport.ts';

/** The clients of services that know no user: one set per transport, shared by every account. */
export interface DeviceClients {
	/** Lecture videos; direct, never relayed. */
	kaltura: KalturaApi;
	/** Timetables, rooms, exams calendar and EasyBadge. */
	easyStaff: EasyStaffApi;
	/**
	 * EasyStaff for the calendar's timetables, asked a week at a time: six in flight, counted
	 * apart from the other calls' two, so the weeks of a month go out together.
	 */
	easyStaffWeeks: EasyStaffApi;
	/** Information desk appointments (portal 2), with its guest token in a jar of this browser. */
	planning: EasyStaffPlanningApi;
	/** Library seats; the account's auth objects come from the library feature. */
	affluences: AffluencesApi;
	/** Public menus and the signed-in Compass canteen account. */
	compass: CompassApi;
	/** The CoffeecApp vending wallet: balance, cards, top-ups and the linked NFC tag. */
	coffeecApp: CoffeecAppApi;
	/**
	 * Moodle's public pages, such as a course's `course/info.php`, read as a visitor: no account's
	 * session, so no sign-in ever runs for them.
	 */
	moodleWebPublic: MoodleWebApi;
	/**
	 * Esse3's REST calls that need no account, such as the public offer of programmes: sent
	 * without credentials, so they never count against an account's quota.
	 */
	esse3Public: Esse3Api;
	/** Esse3's public pages, such as the list of upcoming exams, read as a visitor. */
	esse3Pages: typeof fetch;
}

const built = new WeakMap<Transport, DeviceClients>();

export function deviceClients(transport: Transport): DeviceClients {
	let clients = built.get(transport);
	if (clients === undefined) {
		const send = transport.fetch({ timeoutMs: 30_000 });
		clients = {
			kaltura: createKalturaApi({ fetch: send }),
			easyStaff: createEasyStaffApi({ fetch: send }),
			easyStaffWeeks: createEasyStaffApi({
				fetch: transport.fetch({ timeoutMs: 30_000, lane: { name: 'weeks', limit: 6 } })
			}),
			planning: createEasyStaffPlanningApi(
				{ portalId: 2, portalCode: 'unimib-segreteria' },
				{ fetch: transport.fetch({ jar: new CookieJar(), timeoutMs: 30_000 }) }
			),
			affluences: createAffluencesApi({ fetch: send }),
			compass: createCompassApi({ fetch: send }),
			coffeecApp: createCoffeecAppApi({ fetch: send }),
			moodleWebPublic: createMoodleWebApi({
				fetch: transport.fetch({ jar: new CookieJar(), redirect: 'follow', timeoutMs: 30_000 })
			}),
			esse3Public: createEsse3Api({ fetch: transport.fetch({ timeoutMs: 60_000 }) }),
			esse3Pages: transport.fetch({ timeoutMs: 60_000 })
		};
		built.set(transport, clients);
	}
	return clients;
}
