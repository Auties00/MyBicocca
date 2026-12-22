package it.attendance100.mybicocca.domain.repository

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.video.VideoProgress
import it.attendance100.mybicocca.domain.model.elearning.video.VideoStream
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf

/**
 * Contract for lecture-video (Kaltura) playback: on-demand stream resolution plus locally
 * persisted, account-scoped watch progress. Observe methods are hot flows from the local
 * cache; stream resolution checks with Kaltura on every call, since an entry can be withdrawn
 * at any time, and throws on failure.
 */
interface VideoPlaybackRepository {
    /**
     * Resolves the playable stream for a video course module; never cached. Throws
     * [VideoUnavailableException] when Kaltura no longer serves the video, or another exception
     * on any other failure.
     */
    suspend fun resolveStream(cmId: Int): VideoStream

    /**
     * Returns the Kaltura thumbnail URL for [cmId], or `null` if the entry id cannot be
     * resolved (e.g. the Moodle session has expired, the cmId isn't a kalvidres module).
     * The entry id behind it is persisted, so each cmId is resolved over the network once.
     */
    suspend fun thumbnailUrl(cmId: Int): String?

    /** Streams the saved progress of one video; null while it has never been played. */
    fun observeProgress(accountId: AccountId, cmId: Int): Flow<VideoProgress?>

    /** Streams all saved progress of a course, keyed by course-module id. */
    fun observeCourseProgress(accountId: AccountId, courseId: CourseId): Flow<Map<Int, VideoProgress>>

    /** Streams all saved video playback progress across all courses for [accountId], most recent first. */
    fun observeAllProgress(accountId: AccountId): Flow<List<VideoProgress>> = flowOf(emptyList())

    /**
     * Persists the playback position; once it passes the completion threshold the video is
     * flagged watched and the completion is mirrored to the platform.
     */
    suspend fun saveProgress(
        accountId: AccountId,
        courseId: CourseId,
        cmId: Int,
        positionMs: Long,
        durationMs: Long,
    )

    /** Marks a video fully watched locally and mirrors the completion to the platform. */
    suspend fun markCompleted(accountId: AccountId, courseId: CourseId, cmId: Int)

    /** Drops every saved video progress of the account. */
    suspend fun clearForAccount(accountId: AccountId)
}

/**
 * The video was withdrawn from Kaltura (typically moved to its recycle bin) while the course
 * still links to it; retrying won't help.
 */
class VideoUnavailableException(cmId: Int) : Exception("Video of course module $cmId is no longer available")
