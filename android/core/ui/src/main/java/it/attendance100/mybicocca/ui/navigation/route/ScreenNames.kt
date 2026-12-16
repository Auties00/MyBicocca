package it.attendance100.mybicocca.ui.navigation.route

/**
 * The fixed name telemetry reports for this route: screen views, handled errors and screen
 * content timings all carry it. It is written out per route rather than derived from the class
 * name because release builds obfuscate classes, and it never includes the route's arguments
 * (course ids, file names, event ids, a teacher's code): those can identify the user.
 *
 * The `when` is exhaustive over the sealed hierarchy on purpose, so adding a route fails the
 * build until it has a name. [AppRoute.TabRoot] maps to `tab_root`; the shell reports the visible
 * tab instead (`tab_calendar`…), since the tab root is not a screen on its own.
 */
val Route.screenName: String
    get() = when (this) {
        is AppRoute -> screenName
        is SheetRoute -> screenName
    }

private val AppRoute.screenName: String
    get() = when (this) {
        AppRoute.TabRoot -> "tab_root"
        AppRoute.Settings -> "settings"
        is AppRoute.CourseDetail -> "course_detail"
        is AppRoute.FileViewer -> "file_viewer"
        is AppRoute.VideoPlayback -> "video_playback"
        is AppRoute.TeacherDetail -> "teacher_detail"
    }

private val SheetRoute.screenName: String
    get() = when (this) {
        SheetRoute.Enrollments -> "enrollments"
        is SheetRoute.EnrollmentDetail -> "enrollment_detail"
        SheetRoute.Titles -> "titles"
        is SheetRoute.TitleDetail -> "title_detail"
        SheetRoute.Refunds -> "refunds"
        is SheetRoute.RefundDetail -> "refund_detail"
        SheetRoute.Isee -> "isee"
        is SheetRoute.IseeDetail -> "isee_detail"
        SheetRoute.ExamResults -> "exam_results"
        SheetRoute.Taxes -> "taxes"
        is SheetRoute.QuizDetail -> "quiz_detail"
        is SheetRoute.Forum -> "forum"
        is SheetRoute.AssignmentDetail -> "assignment_detail"
        SheetRoute.Attendance -> "attendance"
        SheetRoute.Appelli -> "appelli"
        SheetRoute.StudyPlan -> "study_plan"
        SheetRoute.Questionnaires -> "questionnaires"
        SheetRoute.Appointments -> "appointments"
        SheetRoute.Library -> "library"
        SheetRoute.Mensa -> "mensa"
        SheetRoute.CoffeecApp -> "coffeecapp"
        is SheetRoute.FileOpenChooser -> "file_open_chooser"
        is SheetRoute.CalendarEvent -> "calendar_event"
        is SheetRoute.CourseSpacePicker -> "course_space_picker"
        is SheetRoute.ManageCourses -> "manage_courses"
        SheetRoute.Calendars -> "calendars"
        SheetRoute.CalendarsAdd -> "calendars_add"
        is SheetRoute.CalendarDetail -> "calendar_detail"
        SheetRoute.CalendarImportLink -> "calendar_import_link"
        is SheetRoute.CalendarLayer -> "calendar_layer"
        is SheetRoute.CalendarRename -> "calendar_rename"
        is SheetRoute.CalendarDelete -> "calendar_delete"
        is SheetRoute.CalendarShare -> "calendar_share"
        is SheetRoute.CalendarImport -> "calendar_import"
        SheetRoute.FollowProgramme -> "follow_programme"
        is SheetRoute.CalendarExport -> "calendar_export"
        SheetRoute.AccountSwitcher -> "account_switcher"
        SheetRoute.Profile -> "profile"
        is SheetRoute.OfficeOpen -> "office_open"
        SheetRoute.Deadlines -> "deadlines"
        is SheetRoute.HypotheticalGrade -> "hypothetical_grade"
        is SheetRoute.ExamsByYear -> "exams_by_year"
        SheetRoute.AddCourse -> "add_course"
        SheetRoute.SettingsAppearance -> "settings_appearance"
        SheetRoute.SettingsLanguage -> "settings_language"
        SheetRoute.SettingsHaptic -> "settings_haptic"
        SheetRoute.SettingsSecurity -> "settings_security"
        SheetRoute.NotificationSettings -> "notification_settings"
        SheetRoute.NotificationHistory -> "notification_history"
        SheetRoute.FileAssociations -> "file_associations"
        is SheetRoute.FileAssociationChooser -> "file_association_chooser"
        SheetRoute.AppInfo -> "app_info"
        SheetRoute.NotificationDebug -> "notification_debug"
        SheetRoute.BadgeWaveDebug -> "badge_wave_debug"
    }

/** The screen name of the shell tab [tab] while no page is pushed over it, e.g. `tab_calendar`. */
fun tabScreenName(tab: ShellTab): String = "tab_" + tab.name.lowercase()

/** Screen names of the root phases that show no shell: the sign-in and the career picker. */
object RootScreenNames {
    const val LOGIN = "login"
    const val CAREER_PICK = "career_pick"
}

/**
 * Screen names that [TrackScreenContent][it.attendance100.mybicocca.ui.component.screen.TrackScreenContent]
 * times apart from their route's own, because one page shows content from two requests that
 * load separately. Kept here, next to the route names, so the tests check them together.
 */
object ContentScreenNames {
    /** The exam calls open for booking, shown on the same [SheetRoute.Appelli] page as the bookings. */
    const val BOOKABLE_EXAMS = "appelli_bookable"
}
