package it.attendance100.mybicocca.ui.navigation.route

import com.google.common.truth.Truth.assertThat
import it.attendance100.mybicocca.ui.component.file.OfficeApp
import it.attendance100.mybicocca.ui.screen.profile.subscreen.examsByYear.ExamValueMode
import kotlinx.serialization.serializer
import org.junit.Test

/**
 * The screen names telemetry sends: each one matches the catalog's `screen` pattern, every route
 * class has its own, and a route's arguments never change (or leak into) its name. The sample
 * list is checked against the sealed hierarchy's serializer, so a new route fails here until a
 * sample is added for it.
 */
class ScreenNamesTest {

    private val file = AppRoute.FileViewer(fileName = "Appunti Mario Rossi.pdf", fileUrl = "https://x/1")

    /** One instance of every concrete route, with arguments that must not show up in names. */
    private val samples: List<Route> = listOf(
        AppRoute.TabRoot,
        AppRoute.Settings,
        AppRoute.CourseDetail(courseId = 4242),
        file,
        AppRoute.VideoPlayback(courseId = 1, cmId = 2, title = "Lezione 3"),
        AppRoute.TeacherDetail(teacherCode = "ROSSI1"),
        SheetRoute.Enrollments,
        SheetRoute.EnrollmentDetail(enrollmentId = 99),
        SheetRoute.Titles,
        SheetRoute.TitleDetail(titleId = "T1"),
        SheetRoute.Refunds,
        SheetRoute.RefundDetail(refundKey = 7),
        SheetRoute.Isee,
        SheetRoute.IseeDetail(year = 2025),
        SheetRoute.ExamResults,
        SheetRoute.Taxes,
        SheetRoute.QuizDetail(quizId = 1, courseId = 2),
        SheetRoute.Forum(forumId = 1, courseId = 2, initialDiscussionId = 3),
        SheetRoute.AssignmentDetail(assignId = 1, courseId = 2),
        SheetRoute.Attendance,
        SheetRoute.Appelli,
        SheetRoute.StudyPlan,
        SheetRoute.Questionnaires,
        SheetRoute.Appointments,
        SheetRoute.Library,
        SheetRoute.Mensa,
        SheetRoute.CoffeecApp,
        SheetRoute.FileOpenChooser(file),
        SheetRoute.CalendarEvent(eventId = "evt-123"),
        SheetRoute.CourseSpacePicker(activityCode = "F1801Q", date = "2026-06-01"),
        SheetRoute.ManageCourses(careerId = 101L),
        SheetRoute.Calendars,
        SheetRoute.CalendarsAdd,
        SheetRoute.CalendarLayer(calendarId = "cal-1"),
        SheetRoute.CalendarRename(calendarId = "cal-1"),
        SheetRoute.CalendarDelete(calendarId = "cal-1"),
        SheetRoute.CalendarShare(scope = "account"),
        SheetRoute.CalendarImport(link = "mybicocca://calendar"),
        SheetRoute.FollowProgramme,
        SheetRoute.CalendarExport(calendarIds = listOf("cal-1")),
        SheetRoute.CalendarDetail(key = "layer:cal-1"),
        SheetRoute.CalendarImportLink,
        SheetRoute.AccountSwitcher,
        SheetRoute.Profile,
        SheetRoute.OfficeOpen(OfficeApp.Word, file),
        SheetRoute.Deadlines,
        SheetRoute.HypotheticalGrade(weighted = true),
        SheetRoute.ExamsByYear(ExamValueMode.Credits),
        SheetRoute.AddCourse,
        SheetRoute.SettingsAppearance,
        SheetRoute.SettingsLanguage,
        SheetRoute.SettingsHaptic,
        SheetRoute.SettingsSecurity,
        SheetRoute.NotificationSettings,
        SheetRoute.NotificationHistory,
        SheetRoute.FileAssociations,
        SheetRoute.FileAssociationChooser(preferenceKey = "pdf"),
        SheetRoute.AppInfo,
        SheetRoute.NotificationDebug,
        SheetRoute.BadgeWaveDebug,
    )

    private val pattern = Regex("^[a-z][a-z0-9_]{0,39}$")

    @Test
    fun `the samples cover every route in the sealed hierarchy`() {
        // A sealed serializer's second element lists every concrete subclass by its serial name.
        val subclasses = serializer<Route>().descriptor.getElementDescriptor(1)
        val routeClasses = (0 until subclasses.elementsCount).map(subclasses::getElementName).toSet()

        assertThat(samples.map { it::class.qualifiedName }.toSet()).isEqualTo(routeClasses)
    }

    @Test
    fun `every screen name matches the catalog pattern`() {
        val names = samples.map { it.screenName } +
            ShellTab.entries.map(::tabScreenName) +
            listOf(RootScreenNames.LOGIN, RootScreenNames.CAREER_PICK, ContentScreenNames.BOOKABLE_EXAMS)

        names.forEach { assertThat(it).matches(pattern.pattern) }
    }

    @Test
    fun `every route class has its own screen name`() {
        val names = samples.map { it.screenName } +
            ShellTab.entries.map(::tabScreenName) +
            listOf(RootScreenNames.LOGIN, RootScreenNames.CAREER_PICK, ContentScreenNames.BOOKABLE_EXAMS)

        assertThat(names).containsNoDuplicates()
    }

    @Test
    fun `route arguments never change the screen name`() {
        assertThat(AppRoute.CourseDetail(1).screenName).isEqualTo(AppRoute.CourseDetail(2).screenName)
        assertThat(SheetRoute.CalendarEvent("a").screenName)
            .isEqualTo(SheetRoute.CalendarEvent("b").screenName)
        assertThat(file.screenName).doesNotContain("rossi")
        assertThat(AppRoute.TeacherDetail("ROSSI1").screenName).isEqualTo("teacher_detail")
    }

    @Test
    fun `tabs are named after the shell tab`() {
        assertThat(tabScreenName(ShellTab.Calendar)).isEqualTo("tab_calendar")
        assertThat(tabScreenName(ShellTab.Registry)).isEqualTo("tab_registry")
    }
}
