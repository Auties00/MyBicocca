package it.attendance100.mybicocca.ui.navigation

import androidx.compose.runtime.Stable
import androidx.compose.runtime.staticCompositionLocalOf
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Post-landing side effect executed ~500 ms after a search deep-link reaches and scrolls to its
 * target row (e.g., copying the support code with visual domino feedback, or popping the password
 * dialog for App Lock).
 */
enum class SearchDelayedAction {
    CopySupportCode,
    PromptAppLockToggle,
    TriggerUpdateCheck,
}

/**
 * One-shot focus & highlight directive emitted when a user taps a deep-linked search result.
 *
 * @property id Monotonic token so repeated taps on the same target still re-trigger scroll & squiggle.
 * @property targetKey Canonical key identifying the row/control inside the destination screen or modal.
 * @property delayedAction Optional side effect fired after the target has been scrolled into view.
 * @property matchQuery When set, the underline goes under these searched words in the target's body.
 * @property underline False for visual targets, which get the surface pulse but no squiggle.
 */
data class SearchFocusRequest(
    val targetKey: String,
    val delayedAction: SearchDelayedAction? = null,
    val underline: Boolean = true,
    val matchQuery: String? = null,
    val id: Long = System.nanoTime(),
)

/**
 * Coordinates post-navigation scrolling, delayed quick actions, and squiggly underline highlights
 * across full-screen routes and modal sheets.
 */
@Stable
class SearchFocusCoordinator {
    private val _current = MutableStateFlow<SearchFocusRequest?>(null)
    val current: StateFlow<SearchFocusRequest?> = _current.asStateFlow()

    /** Publishes a request and returns its id, for [consume] to drop it if no screen takes it. */
    fun requestFocus(
        targetKey: String,
        delayedAction: SearchDelayedAction? = null,
        underline: Boolean = true,
        matchQuery: String? = null,
    ): Long {
        val request = SearchFocusRequest(
            targetKey = targetKey,
            delayedAction = delayedAction,
            underline = underline,
            matchQuery = matchQuery,
        )
        _current.value = request
        return request.id
    }

    fun consume(id: Long) {
        if (_current.value?.id == id) {
            _current.value = null
        }
    }

    fun clear() {
        _current.value = null
    }
}

val LocalSearchFocusCoordinator = staticCompositionLocalOf<SearchFocusCoordinator?> { null }

/** Canonical target keys shared between [SearchNavigation] and destination screens/modals. */
object SearchFocusTargets {
    // Settings -> Security & Privacy
    const val SECURITY_APP_LOCK = "security:app_lock"
    const val SECURITY_TIMEOUT = "security:timeout"
    const val SECURITY_PRIVATE_SCREEN = "security:private_screen"
    const val SECURITY_CRASH_REPORTING = "security:crash_reporting"
    const val SECURITY_USAGE_DATA = "security:usage_data"
    const val SECURITY_SUPPORT_CODE = "security:support_code"

    // Settings -> Appearance, Haptics, Language, File Associations, Notifications, App Info
    const val APPEARANCE_THEME_MODE = "appearance:theme_mode"
    fun appearancePalette(themeName: String) = "appearance:palette:$themeName"
    const val HAPTIC_TOGGLE = "haptic:toggle"
    fun languageOption(tag: String) = "language:$tag"
    fun fileAssociation(preferenceKey: String) = "file_assoc:$preferenceKey"

    fun notificationChannel(channelName: String) = "notifications:channel:$channelName"
    const val NOTIFICATIONS_LECTURE_REMINDERS = "notifications:lecture_reminders"
    const val NOTIFICATIONS_REFRESH_INTERVAL = "notifications:refresh_interval"
    const val NOTIFICATIONS_IGNORED_COURSES = "notifications:ignored_courses"

    const val APP_INFO_UPDATES = "app_info:updates"
    const val APP_INFO_WHATS_NEW = "app_info:whats_new"
    const val APP_INFO_CHANNEL = "app_info:channel"
    const val APP_INFO_RELEASE_PREFIX = "app_info:release:"
    fun whatsNewRelease(version: String) = APP_INFO_RELEASE_PREFIX + version

    // Profile & Libretto (ExamsByYear)
    const val PROFILE_BADGE = "profile:badge"
    const val PROFILE_WEIGHTED_AVG = "profile:stat:weighted_avg"
    const val PROFILE_ARITHMETIC_AVG = "profile:stat:arithmetic_avg"
    const val PROFILE_PASSED_EXAMS = "profile:stat:passed_exams"
    const val PROFILE_CREDITS = "profile:stat:credits"
    const val PROFILE_GRADE_TREND = "profile:trend"
    fun examRow(rowId: Long) = "exams_by_year:row:$rowId"

    // E-learning CourseDetail & Forum
    fun courseModule(courseId: Int, cmId: Int) = "course:$courseId:module:$cmId"
    fun courseStaff(courseId: Int, staffKey: String) = "course:$courseId:staff:$staffKey"
    fun courseSyllabus(courseId: Int, part: String) = "course:$courseId:syllabus:$part"

    /** Opens a course with its tab bar pinned past the hero (and any video in it). */
    fun courseOpen(courseId: Int) = "course:$courseId:open"
    fun forumDiscussion(forumId: Int, discussionId: Int) = "forum:$forumId:discussion:$discussionId"
}
