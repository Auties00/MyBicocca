package it.attendance100.mybicocca.ui.navigation.route

import it.attendance100.mybicocca.ui.component.file.OfficeApp
import it.attendance100.mybicocca.ui.screen.profile.subscreen.examsByYear.ExamValueMode
import kotlinx.serialization.Serializable

/**
 * Back-stack keys for modal bottom-sheet pages. Unlike [AppRoute] these are NOT full-screen
 * sub-pages: [ModalSceneStrategy] renders them in a modal sheet floating over the page beneath.
 *
 * Which sheet a page lands in is decided by the route itself, so it holds wherever the page is
 * pushed from:
 * - a regular sheet route opens a NEW sheet — stacked above any sheet already open;
 * - a route with [joinsParentSheet] is an in-sheet page: pushed while a sheet is on top it becomes
 *   the next page INSIDE that sheet (morphing the sheet rather than opening a window above it);
 *   pushed from a full-screen page it opens as its own sheet.
 */
@Serializable
sealed interface SheetRoute : Route {

    /** Whether this page continues the sheet beneath it instead of opening a new one. */
    val joinsParentSheet: Boolean get() = false

    /** Marker for in-sheet pages ([joinsParentSheet] = true). */
    @Serializable
    sealed interface InSheetPage : SheetRoute {
        override val joinsParentSheet: Boolean get() = true
    }

    /** Iscrizioni: the annual-enrollment timeline page. */
    @Serializable
    data object Enrollments : SheetRoute

    /** One enrollment year's detail, an in-sheet page over [Enrollments]. */
    @Serializable
    data class EnrollmentDetail(val enrollmentId: Long) : InSheetPage

    /** Titoli: the titles list page. */
    @Serializable
    data object Titles : SheetRoute

    /** One title's detail, an in-sheet page over [Titles]. */
    @Serializable
    data class TitleDetail(val titleId: String) : InSheetPage

    /** Rimborsi: the refunds list page. */
    @Serializable
    data object Refunds : SheetRoute

    /** One refund's detail, an in-sheet page over [Refunds]. */
    @Serializable
    data class RefundDetail(val refundKey: Long) : InSheetPage

    /** ISEE: the declarations list page. */
    @Serializable
    data object Isee : SheetRoute

    /** One academic year's ISEE declaration, an in-sheet page over [Isee]. */
    @Serializable
    data class IseeDetail(val year: Long) : InSheetPage

    /**
     * Esiti: a self-contained state machine (feed -> detail -> reject confirm / result), kept as
     * one entry that owns its own morphing header.
     */
    @Serializable
    data object ExamResults : SheetRoute

    /** Tasse: a single pager page, plus an external hero detail dialog. */
    @Serializable
    data object Taxes : SheetRoute

    /**
     * Quiz detail sheet. Carries its target ids because the page's ViewModel is assisted-injected
     * (Navigation3 does not populate SavedStateHandle).
     */
    @Serializable
    data class QuizDetail(val quizId: Int, val courseId: Int) : SheetRoute

    /**
     * Forum: discussions list -> thread -> composer, all in one entry's internal page machine.
     * [initialDiscussionId] opens straight onto a thread (e.g. the latest announcement), with the
     * discussions list still behind it for back navigation.
     */
    @Serializable
    data class Forum(
        val forumId: Int,
        val courseId: Int,
        val initialDiscussionId: Int? = null,
    ) : SheetRoute

    /**
     * Compito detail sheet. Carries its target ids because the page's ViewModel is
     * assisted-injected (Navigation3 does not populate SavedStateHandle).
     */
    @Serializable
    data class AssignmentDetail(val assignId: Int, val courseId: Int) : SheetRoute

    /** Presenze: a self-contained state machine (courses -> course detail / rileva flow). */
    @Serializable
    data object Attendance : SheetRoute

    /** Appelli: prenotazioni list -> detail / cancel-confirm, plus the booking sub-flow. */
    @Serializable
    data object Appelli : SheetRoute

    /** Percorso e piano: year list -> year courses, plus the plan-compiler wizard. */
    @Serializable
    data object StudyPlan : SheetRoute

    /** Questionari: activities -> units -> the compilation wizard. */
    @Serializable
    data object Questionnaires : SheetRoute

    /** Appuntamenti: reservations plus the booking wizard (sections -> types -> slots -> form). */
    @Serializable
    data object Appointments : SheetRoute

    /** Biblioteca: reservations / login / the seat-booking wizard. */
    @Serializable
    data object Library : SheetRoute

    /** Mensa: daily/weekly canteen menus, dish nutrition/allergens, and takeaway ordering. */
    @Serializable
    data object Mensa : SheetRoute

    /** CoffeecApp: account, NFC tag emulation and vending-machine connections. */
    @Serializable
    data object CoffeecApp : SheetRoute

    /**
     * In-app/external chooser for a tapped file: pushed while a sheet is open it renders as a page
     * INSIDE that sheet; pushed from a full screen it becomes its own standalone sheet.
     */
    @Serializable
    data class FileOpenChooser(val file: AppRoute.FileViewer) : InSheetPage

    /** One calendar event in full (calendar tab, search hits). */
    @Serializable
    data class CalendarEvent(val eventId: String) : SheetRoute

    /**
     * Which e-learning space "Apri corso" opens when an event's course has several: a page inside
     * the event sheet, or its own sheet from the month agenda. [date] is the event's day, as an
     * ISO date: it picks the edition of the course.
     */
    @Serializable
    data class CourseSpacePicker(val activityCode: String, val date: String) : InSheetPage

    /**
     * Gestisci corsi: which courses, and which split of each, put their lessons in the calendar, for
     * career [careerId] (a `stuId`), the newest open career when null.
     */
    @Serializable
    data class ManageCourses(val careerId: Long? = null) : SheetRoute

    /** Calendari: the account's calendars with a group per career, then the external calendars the student added. */
    @Serializable
    data object Calendars : SheetRoute

    /** Chooser opened from [Calendars]'s header "+" action: follow another programme or import a shared calendar. */
    @Serializable
    data object CalendarsAdd : InSheetPage

    /**
     * One calendar of [Calendars], full screen: its next events, sources, details and switch, with
     * an edit mode in place. [key] is a [CalendarScope] key for a career or an added calendar, or
     * `layer:` and a `CalendarId` for one of the account's own sources.
     */
    @Serializable
    data class CalendarDetail(val key: String) : InSheetPage

    /** Adding a shared calendar from its link: pasted, typed, or read from its QR code. A page inside [Calendars]. */
    @Serializable
    data object CalendarImportLink : InSheetPage

    /** The colour of one calendar source ([calendarId] is its `CalendarId` value), a page inside [Calendars]. */
    @Serializable
    data class CalendarLayer(val calendarId: String) : InSheetPage

    /** An external calendar's new name (and optional label), a page inside [Calendars]. */
    @Serializable
    data class CalendarRename(val calendarId: String) : InSheetPage

    /** Asks before an external calendar the student added is removed. */
    @Serializable
    data class CalendarDelete(val calendarId: String) : InSheetPage

    /** The share of an account or calendar group, by its scope key (`account`, `career:<stuId>`, `folder:<uuid>`): what goes in, then the link and its QR code. */
    @Serializable
    data class CalendarShare(val scope: String) : InSheetPage

    /** The preview of a shared calendar [link]: a page inside [Calendars], its own sheet for a link opened from outside. */
    @Serializable
    data class CalendarImport(val link: String) : InSheetPage

    /** "Segui un corso di studi": an external calendar of another programme's courses. */
    @Serializable
    data object FollowProgramme : InSheetPage

    /**
     * The export of the calendar as `.ics` files, a page inside [Calendars]: of [calendarIds] when
     * given, else of every calendar group's lessons and exams.
     */
    @Serializable
    data class CalendarExport(val calendarIds: List<String> = emptyList()) : InSheetPage

    /** Account switcher (avatar in the top bar): the stored accounts and the way to add one. */
    @Serializable
    data object AccountSwitcher : SheetRoute

    /**
     * Profile modal (badge, statistics, grade trend): expands in-sheet with a hero morph when
     * opened from [AccountSwitcher], or opens as its own full-height sheet from search.
     */
    @Serializable
    data object Profile : InSheetPage

    /** Office hand-off for a tapped Word/Excel/PowerPoint file: open in the Microsoft app. */
    @Serializable
    data class OfficeOpen(val app: OfficeApp, val file: AppRoute.FileViewer) : SheetRoute

    /** Scadenzario: upcoming registry deadlines (Segreterie tab). */
    @Serializable
    data object Deadlines : SheetRoute

    /** Hypothetical average calculator (Profilo), [weighted] picking the average it projects. */
    @Serializable
    data class HypotheticalGrade(val weighted: Boolean) : SheetRoute

    /** Passed exams by year (Profilo), as grades or as credits. */
    @Serializable
    data class ExamsByYear(val mode: ExamValueMode) : SheetRoute

    /** E-learning catalog: browse and enrol in a course. */
    @Serializable
    data object AddCourse : SheetRoute

    /** Settings: theme and appearance. */
    @Serializable
    data object SettingsAppearance : SheetRoute

    /** Settings: app language. */
    @Serializable
    data object SettingsLanguage : SheetRoute

    /** Settings: haptic feedback. */
    @Serializable
    data object SettingsHaptic : SheetRoute

    /** Settings: app lock and biometrics. */
    @Serializable
    data object SettingsSecurity : SheetRoute

    /** Notification category controls, Android settings shortcut and entry to notification history. */
    @Serializable
    data object NotificationSettings : SheetRoute

    /** Notifications the app has previously sent. */
    @Serializable
    data object NotificationHistory : SheetRoute

    /** Settings: remembered in-app/external choice per file kind. */
    @Serializable
    data object FileAssociations : SheetRoute

    /** Edits the remembered open choice of one file kind (by its preference key). */
    @Serializable
    data class FileAssociationChooser(val preferenceKey: String) : InSheetPage

    /** App information, release notes and update channel settings. */
    @Serializable
    data object AppInfo : SheetRoute

    /** Debug builds only: fires one of every notification spec. */
    @Serializable
    data object NotificationDebug : SheetRoute

    /** Debug builds only: interactive tuner for the student badge colour-wave transition. */
    @Serializable
    data object BadgeWaveDebug : SheetRoute
}
