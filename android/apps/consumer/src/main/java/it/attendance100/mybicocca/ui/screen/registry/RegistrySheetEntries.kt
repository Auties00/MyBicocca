package it.attendance100.mybicocca.ui.screen.registry

import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.ui.component.modal.SheetContainerStyle
import it.attendance100.mybicocca.ui.component.modal.SheetHeight
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.component.screen.TrackScreenContent
import it.attendance100.mybicocca.ui.navigation.PopWhenMissing
import it.attendance100.mybicocca.ui.navigation.requireAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.AppRoute
import it.attendance100.mybicocca.ui.navigation.route.ContentScreenNames
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.navigation.route.screenName
import it.attendance100.mybicocca.ui.navigation.sheetHeader
import it.attendance100.mybicocca.ui.navigation.sheetHeaderInPage
import it.attendance100.mybicocca.ui.navigation.sheetStyle
import it.attendance100.mybicocca.ui.navigation.sheetHeight
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.AppelliPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.BookedExamsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.AppointmentsPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appointments.AppointmentsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.coffeecapp.CoffeecAppViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.AttendancePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.AttendanceViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.BookableExamsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.deadlines.DeadlinesPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.deadlines.deadlinesHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.EnrollmentsTimelinePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.EnrollmentsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.enrollmentsHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.subscreen.yearDetail.EnrollmentDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.subscreen.yearDetail.enrollmentDetailHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.ExamResultsPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.ExamResultsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.isee.IseeDeclarationsPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.isee.IseeDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.isee.iseeDetailHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.isee.iseeHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.library.LibraryViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.QuestionnairesPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.QuestionnairesViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds.RefundDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds.RefundsListPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds.RefundsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds.refundDetailHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.refunds.refundKey
import it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlan.StudyPlanPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlan.StudyPlanViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.TitleDetailPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.TitlesListPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.TitlesViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.titleDetailHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.titlesHeader

/**
 * The Segreterie services, each a sheet over the tab. Their ViewModels are shell-scoped: a list
 * and its detail pages are separate entries that must share one owner, the landing derives its
 * badges and deadline spine from the same fetches, and those fetches start on shell load.
 *
 * Detail pages resolve their item from the live list and close themselves when it disappears
 * ([PopWhenMissing]), e.g. after a career switch.
 */
fun EntryProviderScope<NavKey>.registrySheetEntries(
    bookedExamsViewModel: BookedExamsViewModel,
    bookableExamsViewModel: BookableExamsViewModel,
    taxesViewModel: TaxesViewModel,
    examResultsViewModel: ExamResultsViewModel,
    studyPlanViewModel: StudyPlanViewModel,
    enrollmentsViewModel: EnrollmentsViewModel,
    titlesViewModel: TitlesViewModel,
    refundsViewModel: RefundsViewModel,
    attendanceViewModel: AttendanceViewModel,
    questionnairesViewModel: QuestionnairesViewModel,
    appointmentsViewModel: AppointmentsViewModel,
    libraryViewModel: LibraryViewModel,
    mensaViewModel: MensaViewModel,
    coffeecAppViewModel: CoffeecAppViewModel,
    onShowMensaPickup: (building: String) -> Unit,
) {
    // Service sheets size to each page: short pages stay compact, while long lists and forms can
    // use the whole screen instead of scrolling inside the default one-handed height.
    entry<SheetRoute.Enrollments>(
        metadata = sheetHeader<SheetRoute.Enrollments> {
            val history by enrollmentsViewModel.history.collectAsStateWithLifecycle()
            val view by enrollmentsViewModel.careers.collectAsStateWithLifecycle()
            enrollmentsHeader(
                history.valueOrNull(),
                closed = view?.isClosed == true,
                several = view?.several == true,
                onRenew = enrollmentsViewModel::renew,
            )
        } + sheetHeight(SheetHeight.WrapContent),
    ) {
        val navigator = requireAppNavigator()
        TrackScreenContent(
            SheetRoute.Enrollments.screenName,
            enrollmentsViewModel.history,
            enrollmentsViewModel.syncStatus,
        )
        EnrollmentsTimelinePage(
            viewModel = enrollmentsViewModel,
            onOpenDetail = { id -> navigator.navigate(SheetRoute.EnrollmentDetail(id.value)) },
        )
    }
    entry<SheetRoute.EnrollmentDetail>(
        metadata = sheetHeader<SheetRoute.EnrollmentDetail> { route ->
            val history by enrollmentsViewModel.history.collectAsStateWithLifecycle()
            enrollmentDetailHeader(history.valueOrNull()?.years?.firstOrNull { it.id.value == route.enrollmentId })
        } + sheetHeight(SheetHeight.WrapContent),
    ) { route ->
        val history by enrollmentsViewModel.history.collectAsStateWithLifecycle()
        val enrollment = history.valueOrNull()?.years?.firstOrNull { it.id.value == route.enrollmentId }
        PopWhenMissing(loaded = history.valueOrNull() != null, missing = enrollment == null)
        if (enrollment != null) EnrollmentDetailPage(enrollment = enrollment)
    }

    entry<SheetRoute.Titles>(
        metadata = sheetHeader<SheetRoute.Titles> {
            val titles by titlesViewModel.titles.collectAsStateWithLifecycle()
            titlesHeader(titles.valueOrNull())
        } + sheetHeight(SheetHeight.WrapContent),
    ) {
        val navigator = requireAppNavigator()
        TrackScreenContent(SheetRoute.Titles.screenName, titlesViewModel.titles, titlesViewModel.syncStatus)
        TitlesListPage(
            viewModel = titlesViewModel,
            onOpenDetail = { id -> navigator.navigate(SheetRoute.TitleDetail(id)) },
        )
    }
    entry<SheetRoute.TitleDetail>(
        metadata = sheetHeader<SheetRoute.TitleDetail> { route ->
            val titles by titlesViewModel.titles.collectAsStateWithLifecycle()
            titleDetailHeader(titles.valueOrNull()?.firstOrNull { it.id == route.titleId })
        } + sheetHeight(SheetHeight.WrapContent),
    ) { route ->
        val titles by titlesViewModel.titles.collectAsStateWithLifecycle()
        val title = titles.valueOrNull()?.firstOrNull { it.id == route.titleId }
        PopWhenMissing(loaded = titles.valueOrNull() != null, missing = title == null)
        if (title != null) TitleDetailPage(title = title)
    }

    entry<SheetRoute.Refunds>(
        metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent),
    ) {
        val navigator = requireAppNavigator()
        TrackScreenContent(SheetRoute.Refunds.screenName, refundsViewModel.refunds, refundsViewModel.syncStatus)
        RefundsListPage(
            viewModel = refundsViewModel,
            taxesViewModel = taxesViewModel,
            onOpenDetail = { key -> navigator.navigate(SheetRoute.RefundDetail(key)) },
        )
    }
    entry<SheetRoute.RefundDetail>(
        metadata = sheetHeader<SheetRoute.RefundDetail> { route ->
            val refunds by refundsViewModel.refunds.collectAsStateWithLifecycle()
            refundDetailHeader(refunds.valueOrNull()?.firstOrNull { it.refundKey() == route.refundKey })
        } + sheetHeight(SheetHeight.WrapContent),
    ) { route ->
        val refunds by refundsViewModel.refunds.collectAsStateWithLifecycle()
        val refund = refunds.valueOrNull()?.firstOrNull { it.refundKey() == route.refundKey }
        PopWhenMissing(loaded = refunds.valueOrNull() != null, missing = refund == null)
        if (refund != null) RefundDetailPage(refund = refund)
    }

    entry<SheetRoute.Isee>(
        metadata = sheetHeader<SheetRoute.Isee> {
            val declarations by taxesViewModel.isee.collectAsStateWithLifecycle()
            iseeHeader(
                declarations.valueOrNull()?.filter { it.isee != null && it.academicYearEnrollmentId != null },
            )
        } + sheetHeight(SheetHeight.WrapContent),
    ) {
        val navigator = requireAppNavigator()
        TrackScreenContent(SheetRoute.Isee.screenName, taxesViewModel.isee, taxesViewModel.syncStatus)
        IseeDeclarationsPage(
            viewModel = taxesViewModel,
            onOpenDetail = { year -> navigator.navigate(SheetRoute.IseeDetail(year)) },
        )
    }
    entry<SheetRoute.IseeDetail>(
        metadata = sheetHeader<SheetRoute.IseeDetail> { route ->
            val declarations by taxesViewModel.isee.collectAsStateWithLifecycle()
            iseeDetailHeader(declarations.valueOrNull()?.firstOrNull { it.academicYearEnrollmentId == route.year })
        } + sheetHeight(SheetHeight.WrapContent),
    ) { route ->
        val declarations by taxesViewModel.isee.collectAsStateWithLifecycle()
        val declaration = declarations.valueOrNull()?.firstOrNull { it.academicYearEnrollmentId == route.year }
        PopWhenMissing(loaded = declarations.valueOrNull() != null, missing = declaration == null)
        if (declaration != null) IseeDetailPage(declaration = declaration)
    }

    // An invoice expands over the list inside the sheet, so it needs the height up front.
    entry<SheetRoute.Taxes>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.Full)) {
        TrackScreenContent(SheetRoute.Taxes.screenName, taxesViewModel.invoices, taxesViewModel.syncStatus)
        TaxesPage(viewModel = taxesViewModel)
    }

    entry<SheetRoute.ExamResults>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent)) {
        TrackScreenContent(
            SheetRoute.ExamResults.screenName,
            examResultsViewModel.results,
            examResultsViewModel.syncStatus,
        )
        ExamResultsPage(viewModel = examResultsViewModel)
    }
    entry<SheetRoute.Attendance>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent)) {
        TrackScreenContent(
            SheetRoute.Attendance.screenName,
            attendanceViewModel.courses,
            attendanceViewModel.syncStatus,
        )
        AttendancePage(viewModel = attendanceViewModel)
    }
    entry<SheetRoute.Appelli>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent)) {
        // One page, two sources: the bookings and the calls open for booking load apart.
        TrackScreenContent(
            SheetRoute.Appelli.screenName,
            bookedExamsViewModel.bookings,
            bookedExamsViewModel.syncStatus,
        )
        TrackScreenContent(
            ContentScreenNames.BOOKABLE_EXAMS,
            bookableExamsViewModel.examCalls,
            bookableExamsViewModel.syncStatus,
        )
        AppelliPage(bookableViewModel = bookableExamsViewModel, viewModel = bookedExamsViewModel)
    }
    entry<SheetRoute.StudyPlan>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent)) {
        TrackScreenContent(SheetRoute.StudyPlan.screenName, studyPlanViewModel.plan, studyPlanViewModel.syncStatus)
        StudyPlanPage(viewModel = studyPlanViewModel)
    }
    entry<SheetRoute.Questionnaires>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent)) {
        TrackScreenContent(
            SheetRoute.Questionnaires.screenName,
            questionnairesViewModel.activities,
            questionnairesViewModel.syncStatus,
        )
        QuestionnairesPage(viewModel = questionnairesViewModel)
    }
    entry<SheetRoute.Appointments>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent)) {
        val navigator = requireAppNavigator()
        TrackScreenContent(
            SheetRoute.Appointments.screenName,
            appointmentsViewModel.services,
            appointmentsViewModel.syncStatus,
        )
        AppointmentsPage(
            viewModel = appointmentsViewModel,
            onOpenPdf = { path, name ->
                navigator.navigate(AppRoute.FileViewer(fileName = name, localPath = path, mimeType = "application/pdf"))
            },
        )
    }
    entry<SheetRoute.Library>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent)) {
        TrackScreenContent(
            SheetRoute.Library.screenName,
            libraryViewModel.libraries,
            libraryViewModel.librariesStatus,
        )
        LibraryPage(viewModel = libraryViewModel)
    }
    // Mensa is a long flow (menu, carousel, order): a swipe down while scrolling must not drop it.
    entry<SheetRoute.Mensa>(metadata = sheetHeaderInPage() + sheetStyle(SheetContainerStyle(firmDrag = true, height = SheetHeight.WrapContent))) {
        TrackScreenContent(SheetRoute.Mensa.screenName, mensaViewModel.menus, mensaViewModel.menusStatus)
        MensaPage(viewModel = mensaViewModel, onShowPickupBuilding = onShowMensaPickup)
    }
    // Tag emulation and dispenser connections are deliberate actions, not swipe-to-dismiss.
    entry<SheetRoute.CoffeecApp>(metadata = sheetHeaderInPage() + sheetStyle(SheetContainerStyle(firmDrag = true, height = SheetHeight.WrapContent))) {
        CoffeecAppPage(viewModel = coffeecAppViewModel)
    }

    // The scadenzario reads the same deadline spine as the landing's Scadenze banner. Its header
    // is drawn in the page so the spine is derived once for header and list.
    entry<SheetRoute.Deadlines>(metadata = sheetHeaderInPage() + sheetHeight(SheetHeight.WrapContent)) {
        val navigator = requireAppNavigator()
        val state = rememberRegistryDeadlines(
            bookedExamsViewModel = bookedExamsViewModel,
            bookableExamsViewModel = bookableExamsViewModel,
            taxesViewModel = taxesViewModel,
            examResultsViewModel = examResultsViewModel,
            studyPlanViewModel = studyPlanViewModel,
            onOpenExamResults = { navigator.navigate(SheetRoute.ExamResults) },
            onOpenTaxes = { navigator.navigate(SheetRoute.Taxes) },
            onOpenBookedExams = { navigator.navigate(SheetRoute.Appelli) },
        )
        SheetPage(header = deadlinesHeader(deadlines = state.deadlines, loading = state.loading)) {
            DeadlinesPage(
                deadlines = state.deadlines,
                loading = state.loading,
                failure = state.failure,
                onRetry = state.retry,
            )
        }
    }
}
