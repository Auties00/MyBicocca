package it.attendance100.mybicocca.ui.navigation

import it.attendance100.mybicocca.core.notification.NotificationChannelId
import it.attendance100.mybicocca.domain.model.calendar.CalendarEventId
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.elearning.course.ModuleType
import it.attendance100.mybicocca.domain.model.map.BuildingCode
import it.attendance100.mybicocca.domain.model.map.RoomCode
import it.attendance100.mybicocca.domain.model.search.SearchAction
import it.attendance100.mybicocca.domain.model.search.SearchDestination
import it.attendance100.mybicocca.domain.model.search.SearchPreview
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.route.ShellTab
import it.attendance100.mybicocca.ui.screen.profile.subscreen.examsByYear.ExamValueMode
import java.time.LocalDate

/**
 * One step of a guided search navigation. The shell executes a plan's steps in order with a pause
 * between them, so every transition plays out visibly — tab first, then the page sliding in, then
 * the sheet rising over it, followed by centered scrolling and the squiggle highlight.
 */
sealed interface SearchNavStep {
    data class SwitchTab(val tab: ShellTab) : SearchNavStep
    data class PushPage(val route: AppRoute) : SearchNavStep
    data class PushSheet(val route: SheetRoute) : SearchNavStep

    data object OpenAccountSwitcher : SearchNavStep

    /**
     * Emits a post-navigation scroll + highlight focus target (with optional delayed action).
     * [underline] is false for visual targets, which only get the surface pulse. With a
     * [matchQuery], the underline goes under the searched words in the body, not the title.
     */
    data class Focus(
        val targetKey: String,
        val delayedAction: SearchDelayedAction? = null,
        val underline: Boolean = true,
        val matchQuery: String? = null,
    ) : SearchNavStep

    /**
     * A screen-side effect that has no route: select a calendar day, focus a map room, open an
     * e-learning file with `FileOpenPreferences`, or launch `OssLicensesMenuActivity`.
     */
    data class Run(val action: () -> Unit) : SearchNavStep
}

/** The ViewModel & shell calls a plan may need; supplied by [MainShell], where they are hoisted. */
class SearchNavHooks(
    val selectCalendarDay: (LocalDate) -> Unit,
    val openCalendarEvent: (CalendarEventId) -> Unit,
    val selectBuilding: (BuildingCode) -> Unit,
    val selectRoom: (BuildingCode, RoomCode) -> Unit,
    val requestAddCourse: () -> Unit,
    val requestHypotheticalCalculator: () -> Unit,
    val startAddAccount: () -> Unit = {},
    val showCareer: (CareerId) -> Unit = {},
    val openCourseFile: (AppRoute.FileViewer) -> Unit = {},
    val openExternalUrl: (String) -> Unit = {},
    val openLicenses: () -> Unit = {},
    // Phase 2 deep-link hooks
    val openCoffeecAppEmulator: () -> Unit = {},
    val openCoffeecAppScanner: () -> Unit = {},
    val openCoffeecAppTopUp: () -> Unit = {},
    val openCoffeecAppTag: () -> Unit = {},
    val openCoffeecAppCards: () -> Unit = {},
    val openMensaReservation: (Int) -> Unit = {},
    val openMensaDishInCatalog: (Int) -> Unit = {},
    val openMensaVenue: (String, Int?) -> Unit = { _, _ -> },
    val openMensaAllergens: () -> Unit = {},
    val openMensaFavourites: () -> Unit = {},
    val openMensaActiveOrders: () -> Unit = {},
    val openMensaMenu: () -> Unit = {},
    val openLibraryDetail: (String) -> Unit = {},
    val openLibraryReservation: (String) -> Unit = {},
    val openLibraryQrScanner: () -> Unit = {},
    val openTaxInvoice: (Long, Boolean) -> Unit = { _, _ -> },
    val openExamOutcome: (Long) -> Unit = {},
    val openBookedExam: (Long, Long, Int) -> Unit = { _, _, _ -> },
    val openBookableExam: (Long, Long, Int) -> Unit = { _, _, _ -> },
    val openAppointment: (String) -> Unit = {},
    val openQuestionnaire: (Long) -> Unit = {},
    val openAttendanceRileva: () -> Unit = {},
    val setCalendarViewMode: (String) -> Unit = {},
    val jumpCalendarToday: () -> Unit = {},
    val openCalendarImportQr: () -> Unit = {},
    val openBuildingDirections: (BuildingCode) -> Unit = {},
)

/**
 * Builds the guided step plan that brings a tapped search hit on screen, opening the exact modal
 * sheet and queueing a centered scroll + squiggly underline highlight where applicable.
 */
fun SearchResult.toNavPlan(
    hooks: SearchNavHooks,
    promptOnToggleAuth: Boolean = false,
): List<SearchNavStep> = when (this) {
    is SearchResult.Action -> {
        // One active canteen order: straight to it, not to the list it would be alone in.
        val order = preview as? SearchPreview.MensaOrderCard
        if (action == SearchAction.MensaActiveOrders && order != null) {
            listOf(
                SearchNavStep.SwitchTab(ShellTab.Registry),
                SearchNavStep.Run { hooks.openMensaReservation(order.reservationId) },
                SearchNavStep.PushSheet(SheetRoute.Mensa),
            )
        } else {
            action.toNavPlan(hooks)
        }
    }

    is SearchResult.Destination -> destination.toNavPlan(hooks, promptOnToggleAuth)

    is SearchResult.Course -> openCourse(courseId.value)

    is SearchResult.CourseResource -> when {
        // Files and links open straight over Search, without the course page under them.
        isDirectOpen && moduleType == ModuleType.Resource && !fileUrl.isNullOrBlank() -> listOf(
            SearchNavStep.Run {
                hooks.openCourseFile(
                    AppRoute.FileViewer(
                        fileName = fileName ?: title,
                        fileUrl = fileUrl,
                        mimeType = mimeType,
                    ),
                )
            },
        )

        isDirectOpen && !externalUrl.isNullOrBlank() -> listOf(
            SearchNavStep.Run { hooks.openExternalUrl(externalUrl!!) },
        )

        else -> listOf(
            SearchNavStep.Focus(SearchFocusTargets.courseModule(courseId.value, cmId), matchQuery = matchedQuery),
            SearchNavStep.PushPage(AppRoute.CourseDetail(courseId.value)),
        )
    }

    is SearchResult.CourseStaff -> listOf(
        SearchNavStep.Focus(SearchFocusTargets.courseStaff(courseId.value, staffKey), underline = false),
        SearchNavStep.PushPage(AppRoute.CourseDetail(courseId.value)),
    )

    is SearchResult.SyllabusPassage -> listOf(
        SearchNavStep.Focus(SearchFocusTargets.courseSyllabus(courseId.value, part.name), matchQuery = matchedQuery),
        SearchNavStep.PushPage(AppRoute.CourseDetail(courseId.value)),
    )

    is SearchResult.ForumThread -> openCourse(courseId.value) + listOf(
        SearchNavStep.PushSheet(
            SheetRoute.Forum(
                forumId = forumId.value,
                courseId = courseId.value,
                initialDiscussionId = discussionId.value,
            ),
        ),
    )

    is SearchResult.Assignment -> openCourse(courseId.value) + listOf(
        SearchNavStep.PushSheet(SheetRoute.AssignmentDetail(assignmentId.value, courseId.value)),
    )

    is SearchResult.Quiz -> openCourse(courseId.value) + listOf(
        SearchNavStep.PushSheet(SheetRoute.QuizDetail(quizId.value, courseId.value)),
    )

    is SearchResult.CalendarEntry -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.Run { hooks.selectCalendarDay(date) },
        SearchNavStep.Run { hooks.openCalendarEvent(eventId) },
    )

    is SearchResult.CalendarDay -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.Run { hooks.selectCalendarDay(date) },
    )

    is SearchResult.Building -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Map),
        SearchNavStep.Run { hooks.selectBuilding(code) },
    )

    is SearchResult.Room -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Map),
        SearchNavStep.Run { hooks.selectRoom(buildingCode, roomCode) },
    )

    is SearchResult.TranscriptEntry -> listOf(
        SearchNavStep.Run { hooks.showCareer(careerId) },
        SearchNavStep.Focus(SearchFocusTargets.examRow(rowId)),
        SearchNavStep.PushSheet(SheetRoute.ExamsByYear(ExamValueMode.Grade)),
    )

    is SearchResult.CanteenDish -> if (activeReservationId != null) {
        listOf(
            SearchNavStep.SwitchTab(ShellTab.Registry),
            SearchNavStep.Run { hooks.openMensaReservation(activeReservationId!!) },
            SearchNavStep.PushSheet(SheetRoute.Mensa),
        )
    } else {
        listOf(
            SearchNavStep.SwitchTab(ShellTab.Registry),
            SearchNavStep.Run { hooks.openMensaDishInCatalog(dishId) },
            SearchNavStep.PushSheet(SheetRoute.Mensa),
        )
    }

    is SearchResult.MensaVenue -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openMensaVenue(placeKey, menuId) },
        SearchNavStep.PushSheet(SheetRoute.Mensa),
    )

    is SearchResult.LibraryItem -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openLibraryDetail(libraryId) },
        SearchNavStep.PushSheet(SheetRoute.Library),
    )

    is SearchResult.LibraryBooking -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openLibraryReservation(reservationId) },
        SearchNavStep.PushSheet(SheetRoute.Library),
    )

    is SearchResult.TaxItem -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openTaxInvoice(invoiceId, isPaid) },
        SearchNavStep.PushSheet(SheetRoute.Taxes),
    )

    is SearchResult.ExamOutcome -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openExamOutcome(applicationListId) },
        SearchNavStep.PushSheet(SheetRoute.ExamResults),
    )

    is SearchResult.BookedExamItem -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openBookedExam(courseOfStudyId, activityId, callId) },
        SearchNavStep.PushSheet(SheetRoute.Appelli),
    )

    is SearchResult.BookableExamItem -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openBookableExam(courseOfStudyId, activityId, callId) },
        SearchNavStep.PushSheet(SheetRoute.Appelli),
    )

    is SearchResult.AppointmentItem -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openAppointment(reservationCode) },
        SearchNavStep.PushSheet(SheetRoute.Appointments),
    )

    is SearchResult.QuestionnaireItem -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openQuestionnaire(activityChoiceId) },
        SearchNavStep.PushSheet(SheetRoute.Questionnaires),
    )

    is SearchResult.VideoLecture -> listOf(
        SearchNavStep.PushPage(AppRoute.VideoPlayback(courseId.value, cmId, videoTitle)),
    )

    is SearchResult.CourseGrade -> openCourse(courseId.value)

    is SearchResult.CourseBadge -> if (courseId != null) {
        openCourse(courseId!!.value)
    } else {
        listOf(SearchNavStep.SwitchTab(ShellTab.Elearning))
    }

    is SearchResult.ExternalCalendarItem -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.PushSheet(SheetRoute.Calendars),
        SearchNavStep.PushSheet(SheetRoute.CalendarDetail(calendarKey)),
    )

    is SearchResult.ThemePaletteChoice -> settingsSheet(SheetRoute.SettingsAppearance)
    is SearchResult.LanguageChoice -> settingsSheet(SheetRoute.SettingsLanguage)
    is SearchResult.ReleaseNotes -> settingsSheet(
        SheetRoute.AppInfo,
        focusKey = SearchFocusTargets.whatsNewRelease(version),
    )
    is SearchResult.AccountSwitch -> listOf(SearchNavStep.OpenAccountSwitcher)
    is SearchResult.CareerSwitch -> listOf(SearchNavStep.PushSheet(SheetRoute.Profile))
    is SearchResult.NotificationHistoryItem -> when (routeKey) {
        "mensa" -> registrySheet(SheetRoute.Mensa)
        "exam_results" -> registrySheet(SheetRoute.ExamResults)
        "exam_registration" -> registrySheet(SheetRoute.Appelli)
        "taxes" -> registrySheet(SheetRoute.Taxes)
        "calendar" -> listOf(SearchNavStep.SwitchTab(ShellTab.Calendar))
        "update_page", "install_apk" -> listOf(SearchNavStep.PushSheet(SheetRoute.AppInfo))
        else -> listOf(SearchNavStep.PushSheet(SheetRoute.NotificationHistory))
    }

    is SearchResult.BuildingDirections -> listOf(
        SearchNavStep.Run { hooks.openBuildingDirections(code) },
    )

    is SearchResult.ExamCourseMuteItem -> settingsSheet(
        SheetRoute.NotificationSettings,
        focusKey = SearchFocusTargets.NOTIFICATIONS_IGNORED_COURSES,
    )
}

/**
 * Builds the guided step plan for a destination hit — opening both the host page and the target
 * modal sheet, plus emitting a [SearchNavStep.Focus] directive whenever targeting a specific row.
 */
fun SearchDestination.toNavPlan(
    hooks: SearchNavHooks? = null,
    promptOnToggleAuth: Boolean = false,
): List<SearchNavStep> = when (this) {
    SearchDestination.TabCalendar -> listOf(SearchNavStep.SwitchTab(ShellTab.Calendar))
    SearchDestination.TabElearning -> listOf(SearchNavStep.SwitchTab(ShellTab.Elearning))
    SearchDestination.TabMap -> listOf(SearchNavStep.SwitchTab(ShellTab.Map))
    SearchDestination.TabRegistry -> listOf(SearchNavStep.SwitchTab(ShellTab.Registry))

    SearchDestination.Profile -> listOf(SearchNavStep.PushSheet(SheetRoute.Profile))
    SearchDestination.AccountSwitcher -> listOf(SearchNavStep.OpenAccountSwitcher)
    SearchDestination.StudentBadge -> listOf(
        SearchNavStep.Focus(SearchFocusTargets.PROFILE_BADGE, underline = false),
        SearchNavStep.PushSheet(SheetRoute.Profile),
    )

    SearchDestination.PassedExams -> listOf(
        SearchNavStep.PushSheet(SheetRoute.ExamsByYear(ExamValueMode.Grade)),
    )

    // Career statistics
    SearchDestination.CareerWeightedAverage -> listOf(
        SearchNavStep.Focus(SearchFocusTargets.PROFILE_WEIGHTED_AVG, underline = false),
        SearchNavStep.PushSheet(SheetRoute.Profile),
    )

    SearchDestination.CareerArithmeticAverage -> listOf(
        SearchNavStep.Focus(SearchFocusTargets.PROFILE_ARITHMETIC_AVG, underline = false),
        SearchNavStep.PushSheet(SheetRoute.Profile),
    )

    SearchDestination.CareerGraduationBase -> listOf(
        SearchNavStep.PushSheet(SheetRoute.HypotheticalGrade(weighted = true)),
    )

    SearchDestination.CareerCredits -> listOf(
        SearchNavStep.PushSheet(SheetRoute.ExamsByYear(ExamValueMode.Credits)),
    )

    SearchDestination.CareerPassedExamsCount -> listOf(
        SearchNavStep.Focus(SearchFocusTargets.PROFILE_PASSED_EXAMS, underline = false),
        SearchNavStep.PushSheet(SheetRoute.Profile),
    )

    SearchDestination.CareerGradeTrend -> listOf(
        SearchNavStep.Focus(SearchFocusTargets.PROFILE_GRADE_TREND, underline = false),
        SearchNavStep.PushSheet(SheetRoute.Profile),
    )

    // Registry / Servizi modals
    SearchDestination.Taxes -> registrySheet(SheetRoute.Taxes)
    SearchDestination.ExamResults -> registrySheet(SheetRoute.ExamResults)
    SearchDestination.BookedExams -> registrySheet(SheetRoute.Appelli)
    SearchDestination.StudyPlan -> registrySheet(SheetRoute.StudyPlan)
    SearchDestination.Attendance -> registrySheet(SheetRoute.Attendance)
    SearchDestination.Questionnaires -> registrySheet(SheetRoute.Questionnaires)
    SearchDestination.Appointments -> registrySheet(SheetRoute.Appointments)
    SearchDestination.Enrollments -> registrySheet(SheetRoute.Enrollments)
    SearchDestination.Titles -> registrySheet(SheetRoute.Titles)
    SearchDestination.Library -> registrySheet(SheetRoute.Library)
    SearchDestination.Refunds -> registrySheet(SheetRoute.Refunds)
    SearchDestination.Isee -> registrySheet(SheetRoute.Isee)
    SearchDestination.Mensa -> registrySheet(SheetRoute.Mensa)
    SearchDestination.MensaMenu -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks?.openMensaMenu?.invoke() },
        SearchNavStep.PushSheet(SheetRoute.Mensa),
    )
    SearchDestination.CoffeecApp -> registrySheet(SheetRoute.CoffeecApp)
    SearchDestination.Deadlines -> registrySheet(SheetRoute.Deadlines)

    // Calendar modals
    SearchDestination.Calendars -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.PushSheet(SheetRoute.Calendars),
    )

    SearchDestination.ManageCourses -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.PushSheet(SheetRoute.ManageCourses()),
    )

    // Settings root & sub-modals
    SearchDestination.Settings -> listOf(SearchNavStep.PushPage(AppRoute.Settings))

    SearchDestination.SettingsAppearance -> settingsSheet(SheetRoute.SettingsAppearance)
    SearchDestination.SettingThemePalette -> settingsSheet(
        SheetRoute.SettingsAppearance,
        focusKey = SearchFocusTargets.appearancePalette("Default"),
        underline = false,
    )

    SearchDestination.SettingsSecurity -> settingsSheet(SheetRoute.SettingsSecurity)
    SearchDestination.SettingsLanguage -> settingsSheet(SheetRoute.SettingsLanguage)
    SearchDestination.SettingsHaptic -> settingsSheet(
        SheetRoute.SettingsHaptic,
        focusKey = SearchFocusTargets.HAPTIC_TOGGLE,
    )

    SearchDestination.SettingsNotifications -> settingsSheet(SheetRoute.NotificationSettings)
    SearchDestination.SettingsNotificationHistory -> settingsSheet(SheetRoute.NotificationHistory)
    SearchDestination.SettingsFileAssociations -> settingsSheet(SheetRoute.FileAssociations)
    SearchDestination.SettingsLicenses -> listOfNotNull(
        hooks?.let { SearchNavStep.Run(it.openLicenses) },
    )

    SearchDestination.SettingsAppInfo -> settingsSheet(SheetRoute.AppInfo)
    SearchDestination.SettingsWhatsNew -> settingsSheet(
        SheetRoute.AppInfo,
        focusKey = SearchFocusTargets.APP_INFO_WHATS_NEW,
        underline = false,
    )

    SearchDestination.SettingsUpdateChannel -> settingsSheet(
        SheetRoute.AppInfo,
        focusKey = SearchFocusTargets.APP_INFO_CHANNEL,
    )

    // Granular Security & Privacy settings
    SearchDestination.SettingAppLock -> settingsSheet(
        SheetRoute.SettingsSecurity,
        focusKey = SearchFocusTargets.SECURITY_APP_LOCK,
        delayedAction = if (promptOnToggleAuth) SearchDelayedAction.PromptAppLockToggle else null,
        underline = false,
    )

    SearchDestination.SettingLockTimeout -> settingsSheet(
        SheetRoute.SettingsSecurity,
        focusKey = SearchFocusTargets.SECURITY_TIMEOUT,
        underline = false,
    )

    SearchDestination.SettingPrivateScreen -> settingsSheet(
        SheetRoute.SettingsSecurity,
        focusKey = SearchFocusTargets.SECURITY_PRIVATE_SCREEN,
    )

    SearchDestination.SettingCrashReporting -> settingsSheet(
        SheetRoute.SettingsSecurity,
        focusKey = SearchFocusTargets.SECURITY_CRASH_REPORTING,
    )

    SearchDestination.SettingUsageData -> settingsSheet(
        SheetRoute.SettingsSecurity,
        focusKey = SearchFocusTargets.SECURITY_USAGE_DATA,
    )

    SearchDestination.SettingSupportCode -> settingsSheet(
        SheetRoute.SettingsSecurity,
        focusKey = SearchFocusTargets.SECURITY_SUPPORT_CODE,
        underline = false,
    )

    // Granular File Opening settings
    SearchDestination.SettingFilePdf -> fileAssocPlan("pdf")
    SearchDestination.SettingFileImage -> fileAssocPlan("image")
    SearchDestination.SettingFileVideo -> fileAssocPlan("video")
    SearchDestination.SettingFileAudio -> fileAssocPlan("audio")
    SearchDestination.SettingFileHtml -> fileAssocPlan("html")
    SearchDestination.SettingFileText -> fileAssocPlan("text")
    SearchDestination.SettingFileZip -> fileAssocPlan("zip")

    // Granular Notification settings
    SearchDestination.SettingNotifExamRegistration ->
        notifChannelPlan(NotificationChannelId.EXAM_REGISTRATION)
    SearchDestination.SettingNotifExamResults ->
        notifChannelPlan(NotificationChannelId.EXAM_RESULTS)
    SearchDestination.SettingNotifExamCalendar ->
        notifChannelPlan(NotificationChannelId.EXAM_CALENDAR)
    SearchDestination.SettingNotifPaymentDeadlines ->
        notifChannelPlan(NotificationChannelId.PAYMENT_DEADLINES)
    SearchDestination.SettingNotifAppUpdates ->
        notifChannelPlan(NotificationChannelId.UPDATE_ACTIONABLE)
    SearchDestination.SettingNotifLectureReminders -> settingsSheet(
        SheetRoute.NotificationSettings,
        focusKey = SearchFocusTargets.NOTIFICATIONS_LECTURE_REMINDERS,
    )

    SearchDestination.SettingNotifRefreshInterval -> settingsSheet(
        SheetRoute.NotificationSettings,
        focusKey = SearchFocusTargets.NOTIFICATIONS_REFRESH_INTERVAL,
    )

    SearchDestination.SettingNotifIgnoredCourses -> settingsSheet(
        SheetRoute.NotificationSettings,
        focusKey = SearchFocusTargets.NOTIFICATIONS_IGNORED_COURSES,
    )
}

private fun SearchAction.toNavPlan(hooks: SearchNavHooks): List<SearchNavStep> = when (this) {
    SearchAction.BookExam -> registrySheet(SheetRoute.Appelli)
    SearchAction.MarkPresence -> registrySheet(SheetRoute.Attendance)
    SearchAction.ReserveLibrarySeat -> registrySheet(SheetRoute.Library)
    SearchAction.BookAppointment -> registrySheet(SheetRoute.Appointments)
    SearchAction.PayTaxes -> registrySheet(SheetRoute.Taxes)
    SearchAction.CompileQuestionnaire -> registrySheet(SheetRoute.Questionnaires)
    SearchAction.EditStudyPlan -> registrySheet(SheetRoute.StudyPlan)
    SearchAction.OrderCanteen -> registrySheet(SheetRoute.Mensa)

    SearchAction.AddCourse -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Elearning),
        SearchNavStep.PushSheet(SheetRoute.AddCourse),
    )

    SearchAction.HypotheticalAverage -> listOf(
        SearchNavStep.PushSheet(SheetRoute.HypotheticalGrade(weighted = true)),
    )

    SearchAction.ChangeTheme -> settingsSheet(
        SheetRoute.SettingsAppearance,
        focusKey = SearchFocusTargets.APPEARANCE_THEME_MODE,
        underline = false,
    )

    SearchAction.AddAccount -> listOf(SearchNavStep.Run { hooks.startAddAccount() })

    // Copied in place by the result row: nothing to navigate to.
    SearchAction.CopyMatricola,
    SearchAction.CopyInstitutionalEmail,
    SearchAction.CopyFiscalCode -> emptyList()

    SearchAction.CheckAppUpdates -> settingsSheet(
        SheetRoute.AppInfo,
        focusKey = SearchFocusTargets.APP_INFO_UPDATES,
        delayedAction = SearchDelayedAction.TriggerUpdateCheck,
    )

    SearchAction.ExportCalendar -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.PushSheet(SheetRoute.Calendars),
        SearchNavStep.PushSheet(SheetRoute.CalendarExport()),
    )

    SearchAction.ImportCalendar -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.PushSheet(SheetRoute.Calendars),
        SearchNavStep.PushSheet(SheetRoute.CalendarImportLink),
    )

    SearchAction.FollowProgramme -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.PushSheet(SheetRoute.Calendars),
        SearchNavStep.PushSheet(SheetRoute.FollowProgramme),
    )

    // CoffeecApp
    SearchAction.EmulateNfcKeyFob -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openCoffeecAppEmulator() },
        SearchNavStep.PushSheet(SheetRoute.CoffeecApp),
    )

    SearchAction.ScanDispenserQr -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openCoffeecAppScanner() },
        SearchNavStep.PushSheet(SheetRoute.CoffeecApp),
    )

    SearchAction.TopUpCoffeecApp -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openCoffeecAppTopUp() },
        SearchNavStep.PushSheet(SheetRoute.CoffeecApp),
    )

    SearchAction.LinkCoffeecAppTag -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openCoffeecAppTag() },
        SearchNavStep.PushSheet(SheetRoute.CoffeecApp),
    )

    SearchAction.CoffeecAppCards -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openCoffeecAppCards() },
        SearchNavStep.PushSheet(SheetRoute.CoffeecApp),
    )

    // Mensa
    SearchAction.MensaAllergens -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openMensaAllergens() },
        SearchNavStep.PushSheet(SheetRoute.Mensa),
    )

    SearchAction.MensaFavourites -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openMensaFavourites() },
        SearchNavStep.PushSheet(SheetRoute.Mensa),
    )

    SearchAction.MensaActiveOrders -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openMensaActiveOrders() },
        SearchNavStep.PushSheet(SheetRoute.Mensa),
    )

    // Library & Attendance
    SearchAction.VerifyLibraryPresence -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openLibraryQrScanner() },
        SearchNavStep.PushSheet(SheetRoute.Library),
    )

    SearchAction.QuickAttendanceCheckIn -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Registry),
        SearchNavStep.Run { hooks.openAttendanceRileva() },
        SearchNavStep.PushSheet(SheetRoute.Attendance),
    )

    // Calendar controls
    SearchAction.CalendarViewDay -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.Run { hooks.setCalendarViewMode("Day") },
    )

    SearchAction.CalendarViewWeek -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.Run { hooks.setCalendarViewMode("Week") },
    )

    SearchAction.CalendarViewMonth -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.Run { hooks.setCalendarViewMode("Month") },
    )

    SearchAction.CalendarJumpToday -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.Run { hooks.jumpCalendarToday() },
    )

    SearchAction.ScanCalendarQr -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.PushSheet(SheetRoute.Calendars),
        SearchNavStep.Run { hooks.openCalendarImportQr() },
        SearchNavStep.PushSheet(SheetRoute.CalendarImportLink),
    )

    SearchAction.ShareCalendar -> listOf(
        SearchNavStep.SwitchTab(ShellTab.Calendar),
        SearchNavStep.PushSheet(SheetRoute.Calendars),
        SearchNavStep.PushSheet(SheetRoute.CalendarShare("account")),
    )

    // Inline settings fallbacks
    SearchAction.LockAppNow -> settingsSheet(SheetRoute.SettingsSecurity)
    SearchAction.ToggleDarkMode -> settingsSheet(
        SheetRoute.SettingsAppearance,
        focusKey = SearchFocusTargets.APPEARANCE_THEME_MODE,
        underline = false,
    )

    SearchAction.PdfDarkMode,
    SearchAction.PdfScrollDirection -> settingsSheet(
        SheetRoute.FileAssociations,
        focusKey = SearchFocusTargets.fileAssociation("pdf"),
    )
}

/** Pushes a course page over Search with its tab bar already pinned past the hero. */
private fun openCourse(courseId: Int): List<SearchNavStep> = listOf(
    SearchNavStep.Focus(SearchFocusTargets.courseOpen(courseId), underline = false),
    SearchNavStep.PushPage(AppRoute.CourseDetail(courseId)),
)

private fun registrySheet(route: SheetRoute): List<SearchNavStep> = listOf(
    SearchNavStep.SwitchTab(ShellTab.Registry),
    SearchNavStep.PushSheet(route),
)

/** Settings modals open straight over Search, without the Settings page underneath. */
private fun settingsSheet(
    sheet: SheetRoute,
    focusKey: String? = null,
    delayedAction: SearchDelayedAction? = null,
    underline: Boolean = true,
): List<SearchNavStep> = buildList {
    if (focusKey != null) {
        add(SearchNavStep.Focus(targetKey = focusKey, delayedAction = delayedAction, underline = underline))
    }
    add(SearchNavStep.PushSheet(sheet))
}

private fun fileAssocPlan(prefKey: String): List<SearchNavStep> = settingsSheet(
    sheet = SheetRoute.FileAssociations,
    focusKey = SearchFocusTargets.fileAssociation(prefKey),
)

private fun notifChannelPlan(channel: NotificationChannelId): List<SearchNavStep> = settingsSheet(
    sheet = SheetRoute.NotificationSettings,
    focusKey = SearchFocusTargets.notificationChannel(channel.name),
)
