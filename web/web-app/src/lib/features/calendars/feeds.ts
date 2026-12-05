import { academicYear } from '#lib/data/academicYear.ts';
import type { Career } from '#lib/data/account.ts';
import { isOpenCareer } from '#lib/data/careers.ts';
import { accountKey, careerKey } from '#lib/data/keys.ts';
import { cache, policies, type QueryOptions } from '#lib/data/query.svelte.ts';
import { keyString } from '#lib/data/queryCache.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { reservationsQuery } from '#lib/features/appointments/reservations.ts';
import {
	appointmentFromStore,
	bookingIdOf,
	deadlineFromCourseDeadline,
	examFromBooking,
	examFromListing,
	lessonFromCell
} from '#lib/features/calendar/mappers.ts';
import {
	mergeEvents,
	type CalendarEvent,
	type DeadlineEvent,
	type LessonEvent
} from '#lib/features/calendar/model.ts';
import { lessonsQuery } from '#lib/features/calendar/queries.ts';
import { programmesOf } from '#lib/features/courseSelection/editions.ts';
import type { OwnPartition, PlanCourse } from '#lib/features/courseSelection/model.ts';
import {
	activeSelection,
	fetchQuery,
	loadEdition,
	planCoursesQuery,
	programmeCells,
	selectedEditions
} from '#lib/features/courseSelection/queries.ts';
import { bulkProgrammes } from '#lib/features/courseSelection/requests.ts';
import { applySplit, courseCells } from '#lib/features/courseSelection/timetable.ts';
import { courseDeadlinesQuery, enrolledCoursesQuery } from '#lib/features/elearning/queries.ts';
import { bookingsQuery } from '#lib/features/exams/queries.ts';
import type { LibraryLink } from '#lib/features/library/account.svelte.ts';
import { myReservationsQuery } from '#lib/features/library/queries.ts';
import {
	coveringMondays,
	firstOfMonth,
	lastOfMonth,
	toJsDate,
	type YearMonth
} from '#lib/format/days.ts';
import { libraryFromReservation } from '#lib/features/calendar/mappers.ts';
import {
	ACCOUNT_FOLDER,
	careerFolderId,
	entryId,
	userFolderId,
	type SystemSource,
	type UserFolder
} from './model.ts';
import { programmeExams, publicDay } from './programmes.ts';
import type { CalendarEntry, FolderTree } from './tree.ts';

/*
 * Where each feed of the calendar's folders comes from. A career's feeds read with that career's
 * ids, whichever career the rest of the app has in view; a folder the user made reads the public
 * timetables and exam page. Each feed is its own query, under its own scope (`career:<stuId>` as
 * the career's keys, `folder:<uuid>` under the account), so a cache can be dropped and rebuilt.
 */

/** One query of the calendar and the feeds its answer fills. */
export interface Feed {
	/** What the feed holds: lessons, exams, deadlines… */
	source: SystemSource;
	/** `keyString` of the query's key. */
	key: string;
	options: QueryOptions<unknown>;
	/** The events of each feed the answer holds. */
	split: (data: unknown) => Map<string, CalendarEvent[]>;
	/** The calendar waits for it before it shows: lessons, bookings, deadlines, exam dates. */
	required: boolean;
	/** The lessons of the month on screen, which say whether the calendar has loaded once. */
	focus: boolean;
}

export interface FeedContext {
	/** The account's scope; a career's feeds take the career's ids in its place. */
	scope: SessionScope;
	careers: readonly Career[];
	tree: FolderTree;
	libraryLink: LibraryLink | undefined;
}

const CALENDAR = policies.fresh(10);

function feed<T>(
	source: SystemSource,
	options: QueryOptions<T>,
	split: (data: T) => Map<string, CalendarEvent[]>,
	flags: { required?: boolean; focus?: boolean } = {}
): Feed {
	return {
		source,
		key: keyString(options.key),
		options: options as QueryOptions<unknown>,
		split: split as (data: unknown) => Map<string, CalendarEvent[]>,
		required: flags.required ?? true,
		focus: flags.focus ?? false
	};
}

const only = (entry: string, events: CalendarEvent[]) => new Map([[entry, events]]);

/** The scope of one career of the account: its ids, the account's clients. */
export function careerScope(scope: SessionScope, career: Career): SessionScope {
	return { account: scope.account, api: scope.api, career };
}

/** The Moodle course's `adCod`, from its idnumber `<YYYY>-<year>-<adCod>[-…]`; null otherwise. */
export function moodleActivityCode(course: { idNumber?: string | null; shortName?: string }) {
	for (const name of [course.idNumber, course.shortName]) {
		const match = name ? /^\d{4}-\d+-([^-\s]+)(?:-|$)/.exec(name.trim()) : null;
		if (match) return match[1];
	}
	return null;
}

/**
 * The courses of a career by `adCod`: its plan's, those it follows, and the hosts of its shared
 * courses, whose Moodle spaces carry the host's code. A deadline belongs to the career of its
 * course, by these codes only.
 */
function careerCodesQuery(scope: SessionScope): QueryOptions<string[]> {
	return {
		key: careerKey(scope, 'calendar', 'codes'),
		load: async () => {
			const [plan, selection] = await Promise.all([
				fetchQuery(planCoursesQuery(scope)).catch(() => []),
				activeSelection(scope).catch(() => [])
			]);
			const editions = await selectedEditions(scope, selection, academicYear()).catch(() => []);
			return [
				...new Set([
					...plan.map((course) => course.code),
					...selection.map((course) => course.adCod),
					...editions.flatMap(({ partitions }) => partitions.flatMap(({ hosts }) => hosts))
				])
			];
		},
		policy: policies.fresh(60)
	};
}

/**
 * The account's Moodle deadlines, each under the career its course belongs to, or under the
 * account's "Altre scadenze" when no career of `careers` has it.
 */
function deadlinesQuery(
	scope: SessionScope,
	careers: readonly Career[]
): QueryOptions<Record<string, DeadlineEvent[]>> {
	return {
		key: accountKey(scope.account, 'calendar', 'deadlines', ...careers.map(({ id }) => id)),
		load: async () => {
			const [deadlines, courses, codes] = await Promise.all([
				fetchQuery(courseDeadlinesQuery(scope)),
				fetchQuery(enrolledCoursesQuery(scope)).catch(() => []),
				Promise.all(
					careers.map((career) =>
						fetchQuery(careerCodesQuery(careerScope(scope, career))).catch((): string[] => [])
					)
				)
			]);
			const codeOf = new Map(courses.map((course) => [course.id, moodleActivityCode(course)]));
			const byFeed: Record<string, DeadlineEvent[]> = {};
			for (const deadline of deadlines) {
				const event = deadlineFromCourseDeadline(deadline);
				if (event === null) continue;
				const code = codeOf.get(deadline.courseId) ?? null;
				const owner = code === null ? -1 : codes.findIndex((list) => list.includes(code));
				const feedId =
					owner < 0
						? entryId(ACCOUNT_FOLDER, 'deadline')
						: entryId(careerFolderId(careers[owner].id), 'deadline');
				(byFeed[feedId] ??= []).push(event);
			}
			return byFeed;
		},
		policy: CALENDAR
	};
}

/** The careers whose courses deadlines are matched against: the open ones, and any shown. */
function deadlineCareers(context: FeedContext, wanted: (entry: CalendarEntry) => boolean) {
	return context.careers.filter((career) => {
		const entry = context.tree.byId.get(entryId(careerFolderId(career.id), 'deadline'));
		return isOpenCareer(career) || (entry !== undefined && wanted(entry));
	});
}

/** The account's deadlines, each under its career's feed or under "Altre scadenze". */
export function deadlinesFeed(
	context: FeedContext,
	wanted: (entry: CalendarEntry) => boolean
): Feed {
	return feed(
		'deadline',
		deadlinesQuery(context.scope, deadlineCareers(context, wanted)),
		(data) => new Map(Object.entries(data))
	);
}

/** Stands for the transcript row a folder's course has none of, so its sharer's units reach it. */
const NO_ROW = -1;

/** A folder's courses as the timetable reads them, with the partitions their sharer is in. */
function folderCourses(folder: UserFolder): { course: PlanCourse; own: OwnPartition[] }[] {
	return folder.courses.map((item): { course: PlanCourse; own: OwnPartition[] } => ({
		course: {
			code: item.adCod,
			name: item.name,
			courseYear: item.courseYear,
			offerYear: item.offerYear,
			programCode: item.programCode ?? folder.programCode,
			status: 'not_started',
			grade: null,
			cumLaude: false,
			rowId: NO_ROW
		},
		own: item.unitIds.map((unitId) => ({
			rowId: NO_ROW,
			unitId,
			year: item.offerYear,
			code: ''
		}))
	}));
}

/**
 * One month of lessons of a folder's courses, each narrowed to the stream and groups the folder
 * keeps. As for a career, a course shows the edition of the month's academic year.
 */
export function folderLessonsQuery(
	scope: SessionScope,
	folder: UserFolder,
	month: YearMonth
): QueryOptions<LessonEvent[]> {
	return {
		key: accountKey(scope.account, 'calendar', userFolderId(folder.id), 'lessons', month),
		load: async () => {
			const first = firstOfMonth(month);
			const last = lastOfMonth(month);
			const year = academicYear(toJsDate(first));
			const courses = folderCourses(folder);
			const programmes = bulkProgrammes(
				courses.map(({ course }) => course),
				folder.programCode
			);
			const editions = await Promise.all(
				courses.map(async ({ course, own }) => ({
					course,
					partitions: await loadEdition(scope, course, year, own, programmes, true)
				}))
			);
			const cells = (
				await programmeCells(
					scope,
					year,
					editions.flatMap(({ course, partitions }) =>
						programmesOf(course.programCode, partitions)
					),
					coveringMondays(month)
				)
			).filter((cell) => cell.date >= first && cell.date <= last);
			const lessons = new Map<string, LessonEvent>();
			for (const [index, { course, partitions }] of editions.entries()) {
				const saved = folder.courses[index];
				const split = {
					stream: saved.stream ?? undefined,
					exerciseGroup: saved.exerciseGroup ?? undefined,
					labGroup: saved.labGroup ?? undefined
				};
				const matched = applySplit(
					courseCells({ code: course.code, partitions }, cells),
					split,
					partitions
				);
				for (const { cell, partition } of matched) {
					const lesson = lessonFromCell(cell, course, partition);
					if (!lessons.has(lesson.id)) lessons.set(lesson.id, lesson);
				}
			}
			return [...lessons.values()];
		},
		policy: CALENDAR
	};
}

/**
 * The upcoming exam dates of a folder's courses, from the public exam page of the folder's
 * programme and of every other programme its courses come from. A course is found by its
 * `adCod`: the page may list it under another programme's ids. Asked again each day.
 */
export function folderExamsQuery(
	scope: SessionScope,
	folder: UserFolder
): QueryOptions<CalendarEvent[]> {
	return {
		key: accountKey(scope.account, 'calendar', userFolderId(folder.id), 'exams', publicDay()),
		load: async () => {
			const names = new Map(folder.courses.map((course) => [course.adCod, course.name]));
			const programmes = [
				...new Set([folder.programCode, ...folder.courses.map((course) => course.programCode)])
			].filter((code): code is string => code !== null);
			const lists = await Promise.all(
				programmes.map((code) => programmeExams(scope, folder.academicYear, code, fetchQuery))
			);
			return mergeEvents(
				lists
					.flat()
					.filter((exam) => names.has(exam.code))
					.map((exam) => examFromListing(exam, names.get(exam.code)))
			);
		},
		policy: policies.fresh(60)
	};
}

/**
 * The queries behind the feeds `wanted` keeps, for `months` with `focus` first: the feeds of
 * careers and folders that are hidden aren't read, those of the account always are.
 */
export function calendarFeeds(
	context: FeedContext,
	focus: YearMonth,
	others: readonly YearMonth[],
	wanted: (entry: CalendarEntry) => boolean
): Feed[] {
	const { scope, tree } = context;
	const feeds: Feed[] = [];
	const wants = (id: string) => {
		const entry = tree.byId.get(id);
		return entry !== undefined && wanted(entry);
	};
	/* A neighbour waits for the month on screen, reloads included, so it never competes with it. */
	const after = <T>(first: QueryOptions<unknown>, options: QueryOptions<T>): QueryOptions<T> => ({
		...options,
		load: async () => {
			await cache
				.fetch(first.key, first.load, first.policy ?? policies.live)
				.catch(() => undefined);
			return options.load();
		}
	});
	const months = <T extends CalendarEvent>(
		entry: string,
		query: (month: YearMonth) => QueryOptions<T[]>
	) => {
		const shown = query(focus);
		feeds.push(feed('lesson', shown, (data) => only(entry, data), { focus: true }));
		for (const month of others) {
			feeds.push(feed('lesson', after(shown, query(month)), (data) => only(entry, data)));
		}
	};

	for (const career of context.careers) {
		const folder = careerFolderId(career.id);
		const inCareer = careerScope(scope, career);
		const lessons = entryId(folder, 'lesson');
		if (wants(lessons)) months(lessons, (month) => lessonsQuery(inCareer, month));
		const exams = entryId(folder, 'exam');
		if (wants(exams)) {
			feeds.push(
				feed('exam', bookingsQuery(inCareer), (data) =>
					only(exams, mergeEvents(data.flatMap((booking) => examFromBooking(booking) ?? [])))
				)
			);
		}
	}

	feeds.push(deadlinesFeed(context, wanted));
	feeds.push(
		feed(
			'appointment',
			reservationsQuery(scope),
			(data) => only(entryId(ACCOUNT_FOLDER, 'appointment'), data.map(appointmentFromStore)),
			{ required: false }
		)
	);
	const library = context.libraryLink && myReservationsQuery(scope, context.libraryLink);
	if (library) {
		feeds.push(
			feed(
				'library',
				library,
				(data) =>
					only(
						entryId(ACCOUNT_FOLDER, 'library'),
						data.flatMap((reservation) => libraryFromReservation(reservation) ?? [])
					),
				{ required: false }
			)
		);
	}

	for (const node of tree.folders) {
		const lessons = entryId(node.id, 'lesson');
		if (node.folder.include.lessons && wants(lessons)) {
			months(lessons, (month) => folderLessonsQuery(scope, node.folder, month));
		}
		const exams = entryId(node.id, 'exam');
		if (node.folder.include.exams && wants(exams)) {
			feeds.push(feed('exam', folderExamsQuery(scope, node.folder), (data) => only(exams, data)));
		}
	}
	return feeds;
}

/** The events of every feed and which feed shows each: the first shown one in list order. */
export interface FeedUnion {
	/** Every loaded event once, hidden feeds' included, sorted. */
	all: CalendarEvent[];
	/** The events of the feeds shown, sorted. */
	shown: CalendarEvent[];
	/** The feed each event belongs to, by event id. */
	owners: Map<string, string>;
}

/**
 * The union of the feeds' events, in the order of `entries`. A lesson in two folders shows once,
 * in the first shown folder's colour; an exam date the student has booked gives way to the
 * booking.
 */
export function unionFeeds(
	byFeed: ReadonlyMap<string, readonly CalendarEvent[]>,
	entries: readonly Pick<CalendarEntry, 'id' | 'visible'>[]
): FeedUnion {
	const owners = new Map<string, string>();
	const events = new Map<string, CalendarEvent>();
	const ordered = [
		...entries.filter((entry) => entry.visible),
		...entries.filter((entry) => !entry.visible)
	];
	for (const entry of ordered) {
		for (const event of byFeed.get(entry.id) ?? []) {
			if (owners.has(event.id)) continue;
			owners.set(event.id, entry.id);
			events.set(event.id, event);
		}
	}
	const booked = (event: CalendarEvent) =>
		event.source === 'exam' &&
		event.listing !== undefined &&
		events.has(bookingIdOf(event.listing));
	const all = mergeEvents([...events.values()].filter((event) => !booked(event)));
	const visible = new Set(entries.filter((entry) => entry.visible).map((entry) => entry.id));
	return {
		all,
		shown: all.filter((event) => visible.has(owners.get(event.id) ?? '')),
		owners
	};
}
