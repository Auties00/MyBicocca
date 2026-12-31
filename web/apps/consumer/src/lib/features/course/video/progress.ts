import { keptData, type KeptData } from '#lib/data/keptData.ts';
import { accountKey } from '#lib/data/keys.ts';
import type { QueryOptions } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { PlaylistItem } from '../content.ts';

/** Where the student got to in one lecture recording, kept on this device. */
export interface VideoProgress {
	cmId: number;
	courseId: number;
	/** Seconds. */
	position: number;
	/** Seconds; 0 until the player knows it. */
	duration: number;
	/** Watched to 90 %: for good, whatever is watched after. */
	completed: boolean;
	/** Epoch milliseconds of the last save. */
	updatedAt: number;
	title: string;
	sectionTitle: string | null;
	courseTitle: string;
	/** The Kaltura entry, for the thumbnail. */
	entryId: string | null;
}

export type ProgressMap = Readonly<Record<string, VideoProgress>>;

export type ProgressUpdate = Omit<VideoProgress, 'completed' | 'updatedAt'> & {
	/** Whether this makes it watched, where the place alone does not tell: a jump does not. */
	completed?: boolean;
};

/** A recording counts as watched past this share of its length. */
const COMPLETION_RATIO = 0.9;

/** Below this share a recording counts as not started. */
const STARTED_RATIO = 0.01;

/**
 * Every recording's progress of the account, by cmId: what Today's "continue watching" and the
 * course pages read. Nothing loads it from a server: it lives in the encrypted store, so signing
 * out wipes it, read before anything is written over it (keptData.ts).
 */
function kept(scope: SessionScope): KeptData<ProgressMap> {
	return keptData(accountKey(scope.account, 'course.videoProgress'), async () =>
		__DEMO__ ? (await import('./demoProgress.ts')).demoProgress() : {}
	);
}

/** The progress kept; while the storage gives no answer, not known (none, an error). */
export function videoProgressQuery(scope: SessionScope): QueryOptions<ProgressMap> {
	return kept(scope).query();
}

/**
 * The progress after `update`: a duration the player doesn't know yet keeps the one kept, and
 * reaching 90 % marks the recording watched, one way.
 */
export function mergeProgress(
	previous: VideoProgress | undefined,
	update: ProgressUpdate,
	now: number
): VideoProgress {
	const duration = update.duration > 0 ? update.duration : (previous?.duration ?? 0);
	return {
		...update,
		duration,
		completed:
			previous?.completed === true ||
			(update.completed ?? (duration > 0 && update.position >= COMPLETION_RATIO * duration)),
		entryId: update.entryId ?? previous?.entryId ?? null,
		updatedAt: now
	};
}

/**
 * Saves a recording's progress, returning what was kept before and what is kept now, as far as they
 * are known: while the storage gives no answer, as if nothing was kept. It neither fails nor waits.
 */
export async function saveProgress(
	scope: SessionScope,
	update: ProgressUpdate
): Promise<{ previous: VideoProgress | undefined; saved: VideoProgress }> {
	const now = Date.now();
	let previous: VideoProgress | undefined;
	let saved: VideoProgress | undefined;
	await kept(scope).change((current) => {
		previous = current[update.cmId];
		saved = mergeProgress(previous, update, now);
		return { ...current, [update.cmId]: saved };
	});
	return { previous, saved: saved ?? mergeProgress(undefined, update, now) };
}

/**
 * Whether a recording may start: what was kept of it is known, or can't be while the storage gives no
 * answer (keptData.ts). Then it plays from the start, and the place saved joins what is kept later.
 */
export function progressSettled(progress: { data: unknown; error: unknown }): boolean {
	return progress.data !== undefined || progress.error !== undefined;
}

export function progressRatio(progress: VideoProgress | undefined): number {
	if (progress === undefined || progress.duration <= 0) return 0;
	return Math.min(1, progress.position / progress.duration);
}

/** Started and not finished. */
export function isInProgress(progress: VideoProgress | undefined): progress is VideoProgress {
	return progress !== undefined && !progress.completed && progressRatio(progress) > STARTED_RATIO;
}

/** The recording to pick up again: the latest one started and not finished, of any course. */
export function continueWatching(
	progress: ProgressMap,
	courseId?: number
): VideoProgress | undefined {
	return Object.values(progress)
		.filter((item) => courseId === undefined || item.courseId === courseId)
		.filter(isInProgress)
		.sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/**
 * The course page's suggestion: the recording last started here and not finished; else the
 * first, in course order, that neither Moodle nor this device counts as watched; else the first.
 */
export function pickRecording(
	playlist: readonly PlaylistItem[],
	progress: ProgressMap
): PlaylistItem | undefined {
	const updated = (item: PlaylistItem) => progress[item.cmId]?.updatedAt ?? 0;
	const started = playlist
		.filter((item) => isInProgress(progress[item.cmId]))
		.sort((a, b) => updated(b) - updated(a))[0];
	return (
		started ??
		playlist.find((item) => !item.completed && progress[item.cmId]?.completed !== true) ??
		playlist[0]
	);
}
