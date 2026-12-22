package it.attendance100.mybicocca.domain.model.search

import it.attendance100.mybicocca.domain.model.account.AccountId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.calendar.CalendarId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.elearning.assignment.AssignmentId
import it.attendance100.mybicocca.domain.model.elearning.course.CourseId
import it.attendance100.mybicocca.domain.model.elearning.course.ModuleType
import it.attendance100.mybicocca.domain.model.elearning.forum.DiscussionId
import it.attendance100.mybicocca.domain.model.elearning.forum.ForumId
import it.attendance100.mybicocca.domain.model.elearning.quiz.QuizId
import it.attendance100.mybicocca.domain.model.map.BuildingCode
import it.attendance100.mybicocca.domain.model.map.RoomCode
import it.attendance100.mybicocca.domain.model.settings.AppTheme
import it.attendance100.mybicocca.domain.model.settings.ThemeMode
import java.time.LocalDate

/**
 * One ranked hit of the unified search, rendered as a row of the search overlay. Hits come
 * from the static action and destination catalogs, device-local settings DataStores, and locally
 * cached Room data — producing them never touches the network.
 */
sealed interface SearchResult {
    val category: SearchResultCategory
    val title: String
    val subtitle: String?
    val score: Double
    val key: String
    val preview: SearchPreview? get() = null

    data class Action(
        val action: SearchAction,
        val titleRes: Int = 0,
        val subtitleRes: Int? = null,
        override val title: String = "",
        override val subtitle: String? = null,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Action
        override val key get() = "action:${action.name}"
    }

    data class Destination(
        val destination: SearchDestination,
        val titleRes: Int = 0,
        val subtitleRes: Int? = null,
        override val title: String = "",
        override val subtitle: String? = null,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Destination
        override val key get() = "dest:${destination.name}"
    }

    data class Course(
        val courseId: CourseId,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Course
        override val key get() = "course:${courseId.value}"
    }

    /**
     * A cached activity, downloadable file, external link, folder, or text resource inside an
     * enrolled Moodle course.
     *
     * When [isDirectOpen] is true (e.g., a downloadable file or URL), tapping opens the resource
     * directly respecting `FileOpenPreferences`; otherwise tapping opens `CourseDetail`, expands
     * [sectionId], scrolls to [cmId], and highlights it with a squiggly underline.
     */
    data class CourseResource(
        val courseId: CourseId,
        val sectionId: Int,
        val cmId: Int,
        val moduleType: ModuleType,
        override val title: String,
        override val subtitle: String?,
        val fileName: String? = null,
        val fileUrl: String? = null,
        val mimeType: String? = null,
        val externalUrl: String? = null,
        val isDirectOpen: Boolean = false,
        /** The query when it matched the body text rather than the title. */
        val matchedQuery: String? = null,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Course
        override val key get() = "course_module:${courseId.value}:$cmId"
    }

    /**
     * A passage of a cached course sheet that contains the query. Tapping opens `CourseDetail`
     * on the Syllabus tab and scrolls to that part.
     */
    data class SyllabusPassage(
        val courseId: CourseId,
        val part: SyllabusPart,
        val matchedQuery: String,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Course
        override val key get() = "syllabus:${courseId.value}:${part.name}"
    }

    /**
     * A professor, tutor, or teaching assistant listed on a cached course syllabus (`Scheda` tab).
     * Tapping opens `CourseDetail` on the Syllabus tab, scrolls to the staff grid, and draws the
     * squiggle under the staff member's name.
     */
    data class CourseStaff(
        val courseId: CourseId,
        val staffKey: String,
        override val title: String,
        override val subtitle: String?,
        val email: String? = null,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Course
        override val key get() = "course_staff:${courseId.value}:$staffKey"
    }

    /**
     * A cached forum discussion thread inside an enrolled course. Tapping opens the course and its
     * `SheetRoute.Forum` directly onto [discussionId] (or highlights the thread).
     */
    data class ForumThread(
        val courseId: CourseId,
        val forumId: ForumId,
        val discussionId: DiscussionId,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Course
        override val key get() = "forum_discussion:${forumId.value}:${discussionId.value}"
    }

    data class Assignment(
        val courseId: CourseId,
        val assignmentId: AssignmentId,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Assignment
        override val key get() = "assignment:${assignmentId.value}"
    }

    data class Quiz(
        val courseId: CourseId,
        val quizId: QuizId,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Quiz
        override val key get() = "quiz:${quizId.value}"
    }

    data class CalendarEntry(
        val eventId: CalendarEventId,
        val isExam: Boolean,
        val date: LocalDate,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.CalendarEvent
        override val key get() = "event:${eventId.value}"
    }

    data class CalendarDay(
        val date: LocalDate,
        val relativeDay: RelativeDay?,
        override val title: String,
        override val score: Double,
        val eventCount: Int? = null,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.CalendarEvent
        override val subtitle: String? get() = null
        override val key get() = "day"
    }

    data class Building(
        val code: BuildingCode,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Place
        override val key get() = "building:${code.value}"
    }

    data class Room(
        val buildingCode: BuildingCode,
        val roomCode: RoomCode,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Place
        override val key get() = "room:${roomCode.value}"
    }

    /**
     * A transcript row of one of the open careers (including supernumerary rows).
     */
    data class TranscriptEntry(
        val rowId: Long,
        val careerId: CareerId,
        override val title: String,
        val activityCode: String?,
        val grade: Int?,
        val cumLaude: Boolean,
        override val score: Double,
        val careerName: String? = null,
        val credits: Float = 0f,
        val passed: Boolean = grade != null,
        val inStudyPlan: Boolean = true,
        val examDate: LocalDate? = null,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.TranscriptEntry
        override val subtitle: String? get() = null
        override val key get() = "transcript:${careerId.value}:$rowId"
    }

    /**
     * A canteen dish: when [activeReservationId] is non-null, it belongs to an active takeaway
     * booking and jumps to the booking page; otherwise it opens the Mensa All Dishes catalog,
     * scrolls to [dishId], and opens the dish carousel directly on that plate.
     */
    data class CanteenDish(
        val dishId: Int,
        override val title: String,
        override val subtitle: String?,
        val activeReservationId: Int? = null,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Destination
        override val key get() = if (activeReservationId != null) {
            "mensa_booked_dish:$activeReservationId:$dishId"
        } else {
            "mensa_dish:$dishId"
        }
    }

    /** One of the Bicocca dining venues or gluten-free canteen menus (Mensa U6/U12, Bar U3/U6/U12). */
    data class MensaVenue(
        val placeKey: String,
        val buildingCode: String,
        val menuId: Int? = null,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Place
        override val key get() = if (menuId != null) "mensa_venue:$placeKey:$menuId" else "mensa_venue:$placeKey"
    }

    /** A Bicocca library (Biblioteca Centrale U06, Biblioteca di Medicina U08). */
    data class LibraryItem(
        val libraryId: String,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Place
        override val key get() = "library:$libraryId"
    }

    /** A cached Affluences library seat reservation; jumps directly to its detail page. */
    data class LibraryBooking(
        val reservationId: String,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Destination
        override val key get() = "library_booking:$reservationId"
    }

    /** A cached Esse3 tuition invoice; opens the Taxes sheet on its detail overlay. */
    data class TaxItem(
        val invoiceId: Long,
        val isPaid: Boolean,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Destination
        override val key get() = "tax_invoice:$invoiceId"
    }

    /** A cached published exam outcome (Bacheca Esiti); jumps directly to Accept/Reject detail. */
    data class ExamOutcome(
        val applicationListId: Long,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.TranscriptEntry
        override val key get() = "exam_outcome:$applicationListId"
    }

    /** A cached booked exam call; opens Appelli directly on its booking detail page. */
    data class BookedExamItem(
        val courseOfStudyId: Long,
        val activityId: Long,
        val callId: Int,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.CalendarEvent
        override val key get() = "booked_exam:$courseOfStudyId:$activityId:$callId"
    }

    /** A cached bookable exam call; opens Appelli in booking mode focused on this course. */
    data class BookableExamItem(
        val courseOfStudyId: Long,
        val activityId: Long,
        val callId: Int,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.CalendarEvent
        override val key get() = "bookable_exam:$courseOfStudyId:$activityId:$callId"
    }

    /** A locally persisted desk appointment reservation. */
    data class AppointmentItem(
        val reservationCode: String,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.CalendarEvent
        override val key get() = "appointment:$reservationCode"
    }

    /** A cached VAL_DID evaluation questionnaire activity. */
    data class QuestionnaireItem(
        val activityChoiceId: Long,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Destination
        override val key get() = "questionnaire:$activityChoiceId"
    }

    /** A recorded Kaltura lecture video (with optional Continue Watching progress). */
    data class VideoLecture(
        val courseId: CourseId,
        val cmId: Int,
        val videoTitle: String,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Course
        override val key get() = "video_lecture:${courseId.value}:$cmId"
    }

    /** A cached Moodle course grade overview. */
    data class CourseGrade(
        val courseId: CourseId,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Course
        override val key get() = "course_grade:${courseId.value}"
    }

    /** A cached Moodle digital badge awarded to the student. */
    data class CourseBadge(
        val badgeId: Long,
        val courseId: CourseId?,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Course
        override val key get() = "course_badge:$badgeId"
    }

    /** A saved external/followed calendar with an inline visibility switch. */
    data class ExternalCalendarItem(
        val calendarKey: String,
        val accountId: AccountId,
        val calendarId: CalendarId,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.CalendarEvent
        override val key get() = "ext_cal:$calendarKey"
    }

    /** A direct in-place theme palette switcher row (e.g. Oceano, Bosco, Material You). */
    data class ThemePaletteChoice(
        val appTheme: AppTheme,
        val themeMode: ThemeMode,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Action
        override val key get() = "theme_palette:${appTheme.name}"
    }

    /**
     * The changelog of one release, from a query that names a version ("0.0.5", "v0.0.5") or the
     * nightly. Opens What's New on that release.
     */
    data class ReleaseNotes(
        val version: String,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Destination
        override val key get() = "release:$version"
    }

    /** Switches the app language in place; one row per language the app ships. */
    data class LanguageChoice(
        val languageTag: String,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Action
        override val key get() = "language:$languageTag"
    }

    /** Switches the active saved account directly from search. */
    data class AccountSwitch(
        val accountId: AccountId,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Action
        override val key get() = "switch_account:${accountId.value}"
    }

    /** Switches the active career directly from search. */
    data class CareerSwitch(
        val accountId: AccountId,
        val careerId: CareerId,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Action
        override val key get() = "switch_career:${careerId.value}"
    }

    /** A past notification from the local inbox; tapping marks read and jumps to its destination. */
    data class NotificationHistoryItem(
        val historyId: Long,
        val routeKey: String?,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Destination
        override val key get() = "notif_history:$historyId"
    }

    /** Direct turn-by-turn Maps directions to a Bicocca building. */
    data class BuildingDirections(
        val code: BuildingCode,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Action
        override val key get() = "directions:${code.value}"
    }

    /** Per-course exam notification mute switch. */
    data class ExamCourseMuteItem(
        val courseKey: String,
        override val title: String,
        override val subtitle: String?,
        override val score: Double,
        override val preview: SearchPreview? = null,
    ) : SearchResult {
        override val category get() = SearchResultCategory.Action
        override val key get() = "mute_exam_course:$courseKey"
    }
}
