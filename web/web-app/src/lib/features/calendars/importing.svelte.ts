import { cache, policies } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { CalendarEvent, LessonEvent } from '#lib/features/calendar/model.ts';
import { addDays, monthOf, startOfWeek, type IsoDate } from '#lib/format/days.ts';
import { nextFreeColorKey, type ColorKey } from './colors.ts';
import { folderLessonsQuery } from './feeds.ts';
import {
	decodeFolderFragment,
	folderName,
	type FolderLinkError,
	type SharedFolder
} from './link.ts';
import type { UserFolder } from './model.ts';
import { programmeQuery } from './programmes.ts';
import type { FoldersStore } from './store.svelte.ts';

/** Whether two lessons of the same day share some minutes. */
function overlaps(a: CalendarEvent, b: CalendarEvent): boolean {
	return a.date === b.date && a.start < b.end && b.start < a.end;
}

/**
 * A folder a link brought, before it is added: what it holds, the name and colour it will take,
 * and how its lessons of this week sit against the ones the calendar shows.
 */
export class FolderImport {
	readonly fragment: string;
	folder = $state.raw<SharedFolder | null>(null);
	error = $state<FolderLinkError | null>(null);
	/** The programme's name, from the public offer; null until read, or when it can't be. */
	programName = $state<string | null>(null);
	name = $state('');
	colorKey = $state<ColorKey | null>(null);
	/** The folder's lessons this week; null while they load or when they can't. */
	week = $state.raw<LessonEvent[] | null>(null);
	adding = $state(false);

	/** @param used The colours other feeds have: the folder takes one they don't. */
	constructor(
		fragment: string,
		scope: SessionScope,
		used: readonly (ColorKey | null)[],
		today: IsoDate
	) {
		this.fragment = fragment;
		this.colorKey = nextFreeColorKey(used);
		void decodeFolderFragment(fragment).then((decoded) => {
			if (!decoded.ok) {
				this.error = decoded.error;
				return;
			}
			const folder = decoded.folder;
			this.folder = folder;
			this.name = folder.name;
			const offer = programmeQuery(scope, folder.academicYear, folder.programCode);
			void cache
				.fetch(offer.key, offer.load, offer.policy ?? policies.live)
				.then((programme) => (this.programName = programme?.name ?? null))
				.catch(() => undefined);
			const monday = startOfWeek(today);
			const sunday = addDays(monday, 6);
			const preview = previewFolder(folder, fragment);
			const months =
				monthOf(monday) === monthOf(sunday)
					? [monthOf(monday)]
					: [monthOf(monday), monthOf(sunday)];
			void Promise.all(
				months.map((month) => {
					const options = folderLessonsQuery(scope, preview, month);
					return cache.fetch(options.key, options.load, policies.memory(10));
				})
			)
				.then((lists) => {
					this.week = lists
						.flat()
						.filter((lesson) => lesson.date >= monday && lesson.date <= sunday);
				})
				.catch(() => (this.week = null));
		});
	}

	/** How many of the folder's lessons this week overlap `shown`, the calendar's. */
	clashes(shown: readonly CalendarEvent[]): number {
		const week = this.week ?? [];
		return week.filter((lesson) =>
			shown.some(
				(event) => event.source === 'lesson' && event.id !== lesson.id && overlaps(event, lesson)
			)
		).length;
	}

	/** The folder's lessons this week by course, for the rows' days. */
	lessonsOf(adCod: string): LessonEvent[] {
		return (this.week ?? []).filter((lesson) => lesson.activityCode === adCod);
	}

	/** Adds the folder; false when it could not be saved. */
	async add(store: FoldersStore): Promise<boolean> {
		const folder = this.folder;
		if (!folder || this.adding) return false;
		this.adding = true;
		try {
			await store.createFolder(
				'imported',
				{ ...folder, name: folderName(this.name) || folder.name },
				{ programName: this.programName, colorKey: this.colorKey }
			);
			return true;
		} catch {
			return false;
		} finally {
			this.adding = false;
		}
	}
}

/** The folder as a stored one would be, to read its lessons before it is added. */
function previewFolder(folder: SharedFolder, fragment: string): UserFolder {
	let hash = 0;
	for (const char of fragment) hash = (Math.imul(31, hash) + char.charCodeAt(0)) | 0;
	return {
		...folder,
		id: `preview-${(hash >>> 0).toString(36)}`,
		kind: 'imported',
		programName: null,
		sortOrder: 0,
		createdAt: '',
		updatedAt: '',
		deletedAt: null
	};
}
