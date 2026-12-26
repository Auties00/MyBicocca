package it.attendance100.mybicocca.ui.screen.registry

import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.bar.TopBarAction
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.FactCheck
import androidx.compose.material.icons.automirrored.outlined.Grading
import androidx.compose.material.icons.outlined.AccountTree
import androidx.compose.material.icons.outlined.CoPresent
import androidx.compose.material.icons.outlined.Coffee
import androidx.compose.material.icons.outlined.CurrencyExchange
import androidx.compose.material.icons.outlined.EventAvailable
import androidx.compose.material.icons.outlined.LocalLibrary
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Savings
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.SupportAgent
import androidx.compose.material.icons.outlined.WorkspacePremium
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.navigation.LocalAppNavigator
import it.attendance100.mybicocca.ui.navigation.route.SheetRoute
import it.attendance100.mybicocca.ui.screen.registry.component.RegistryServiceSection
import it.attendance100.mybicocca.ui.screen.registry.component.ScadenzeHeader
import it.attendance100.mybicocca.ui.screen.registry.state.DEADLINE_ORDER
import it.attendance100.mybicocca.ui.screen.registry.state.RegistryDeadline
import it.attendance100.mybicocca.ui.screen.registry.state.RegistryService
import it.attendance100.mybicocca.ui.screen.registry.state.RegistryServiceGroup
import it.attendance100.mybicocca.ui.screen.registry.state.buildRegistryDeadlines
import it.attendance100.mybicocca.ui.screen.registry.state.isUrgent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.BookedExamsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.booking.BookableExamsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.deadlines.nextDeadlineLabel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.examResults.ExamResultsViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlan.StudyPlanViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.taxes.TaxesViewModel
import it.attendance100.mybicocca.ui.screen.registry.theme.serviceAccents
import java.time.LocalDate

/**
 * Landing of the Registry (Segreterie) tab: a pinned "Scadenze" banner over a scrollable
 * directory of Esse3 services grouped into connected segmented cards, one icon-chip accent
 * hue per group (see [serviceAccents]). Tapping the banner opens the scadenzario timeline
 * sheet; tapping a row opens the owning service sheet, both through [LocalAppNavigator].
 *
 * The banner summary and the deadline spine derive from the in-memory streams of four
 * feature ViewModels (bookings, exam calls, invoices, exam results). The spine counts as
 * loading until every stream has delivered — a partial merge would read as "fewer
 * deadlines" rather than "still loading" — and the summary line covers the loading,
 * failure, empty and urgent-count states. The banner stays pinned above the directory;
 * only the sections scroll. [isActive] is true only while this is the visible tab — see
 * CalendarScreen for the pager-cache rationale.
 */
@Composable
fun RegistryScreen(
    bookedExamsViewModel: BookedExamsViewModel,
    bookableExamsViewModel: BookableExamsViewModel,
    taxesViewModel: TaxesViewModel,
    examResultsViewModel: ExamResultsViewModel,
    studyPlanViewModel: StudyPlanViewModel,
    modifier: Modifier = Modifier,
    isActive: Boolean = true,
    onProvideTopBarAction: (TopBarAction?) -> Unit = {},
) {
    LaunchedEffect(isActive) { if (isActive) onProvideTopBarAction(null) }

    val navigator = LocalAppNavigator.current
    fun open(route: SheetRoute): () -> Unit = { navigator?.navigate(route) }

    val deadlineState = rememberRegistryDeadlines(
        bookedExamsViewModel = bookedExamsViewModel,
        bookableExamsViewModel = bookableExamsViewModel,
        taxesViewModel = taxesViewModel,
        examResultsViewModel = examResultsViewModel,
        studyPlanViewModel = studyPlanViewModel,
        onOpenExamResults = open(SheetRoute.ExamResults),
        onOpenTaxes = open(SheetRoute.Taxes),
        onOpenBookedExams = open(SheetRoute.Appelli),
    )
    val deadlines = deadlineState.deadlines
    val deadlinesLoading = deadlineState.loading
    val deadlinesFailure = deadlineState.failure
    val urgentCount = deadlines.count { it.isUrgent() }
    val headerSummary = when {
        deadlinesLoading && deadlinesFailure != null -> stringResource(R.string.registry_sync_failed)
        deadlinesLoading -> stringResource(R.string.common_loading)
        deadlines.isEmpty() -> stringResource(R.string.registry_no_deadlines)
        urgentCount == 0 -> stringResource(
            R.string.registry_next_deadline,
            nextDeadlineLabel(deadlines.first().date)
        )
        else -> {
            val urgent =
                pluralStringResource(R.plurals.registry_urgent, urgentCount, urgentCount)
            "$urgent · " + stringResource(
                R.string.registry_next_deadline,
                nextDeadlineLabel(deadlines.first().date)
            )
        }
    }

    val sections = listOf(
        RegistryServiceGroup(
            name = stringResource(R.string.registry_teaching),
            caption = stringResource(R.string.registry_teaching_caption),
            services = listOf(
                RegistryService(
                    "study_plan",
                    stringResource(R.string.registry_study_plan),
                    stringResource(R.string.registry_study_plan_desc),
                    Icons.Outlined.AccountTree,
                    onClick = open(SheetRoute.StudyPlan),
                ),
                RegistryService(
                    "attendance",
                    stringResource(R.string.registry_attendance),
                    stringResource(R.string.registry_attendance_desc),
                    Icons.Outlined.CoPresent,
                    onClick = open(SheetRoute.Attendance),
                ),
                RegistryService(
                    "exam_results",
                    stringResource(R.string.registry_exam_results),
                    stringResource(R.string.registry_exam_results_desc),
                    Icons.AutoMirrored.Outlined.Grading,
                    onClick = open(SheetRoute.ExamResults),
                ),
                RegistryService(
                    "questionnaires",
                    stringResource(R.string.registry_questionnaires),
                    stringResource(R.string.registry_questionnaires_desc),
                    Icons.AutoMirrored.Outlined.FactCheck,
                    onClick = open(SheetRoute.Questionnaires),
                ),
            ),
        ),
        RegistryServiceGroup(
            name = stringResource(R.string.registry_bookings),
            caption = stringResource(R.string.registry_bookings_caption),
            services = listOf(
                RegistryService(
                    "appelli",
                    stringResource(R.string.appelli_title),
                    stringResource(R.string.appelli_desc),
                    Icons.Outlined.EventAvailable,
                    onClick = open(SheetRoute.Appelli),
                ),
                RegistryService(
                    "appointments",
                    stringResource(R.string.appointments_title),
                    stringResource(R.string.appointments_desc),
                    Icons.Outlined.SupportAgent,
                    onClick = open(SheetRoute.Appointments),
                ),
                RegistryService(
                    "library",
                    stringResource(R.string.registry_library),
                    stringResource(R.string.registry_library_desc),
                    Icons.Outlined.LocalLibrary,
                    onClick = open(SheetRoute.Library),
                ),
                RegistryService(
                    "mensa",
                    stringResource(R.string.registry_mensa),
                    stringResource(R.string.registry_mensa_desc),
                    Icons.Outlined.Restaurant,
                    onClick = open(SheetRoute.Mensa),
                ),
                RegistryService(
                    "coffeecapp",
                    stringResource(R.string.registry_coffeecapp),
                    stringResource(R.string.registry_coffeecapp_desc),
                    Icons.Outlined.Coffee,
                    onClick = open(SheetRoute.CoffeecApp),
                ),
            ),
        ),
        RegistryServiceGroup(
            name = stringResource(R.string.registry_documents),
            caption = stringResource(R.string.registry_documents_caption),
            services = listOf(
                RegistryService(
                    "enrollments",
                    stringResource(R.string.registry_enrollments),
                    stringResource(R.string.registry_enrollments_desc),
                    Icons.Outlined.School,
                    onClick = open(SheetRoute.Enrollments),
                ),
                RegistryService(
                    "titles",
                    stringResource(R.string.registry_titles),
                    stringResource(R.string.registry_titles_desc),
                    Icons.Outlined.WorkspacePremium,
                    onClick = open(SheetRoute.Titles),
                ),
            ),
        ),
        RegistryServiceGroup(
            name = stringResource(R.string.registry_taxes),
            caption = stringResource(R.string.registry_taxes_caption),
            services = listOf(
                RegistryService(
                    "taxes",
                    stringResource(R.string.registry_fees),
                    stringResource(R.string.registry_fees_desc),
                    Icons.Outlined.Payments,
                    onClick = open(SheetRoute.Taxes),
                ),
                RegistryService(
                    "isee",
                    stringResource(R.string.registry_isee),
                    stringResource(R.string.registry_isee_desc),
                    Icons.Outlined.Savings,
                    onClick = open(SheetRoute.Isee),
                ),
                RegistryService(
                    "refunds",
                    stringResource(R.string.registry_refunds),
                    stringResource(R.string.registry_refunds_desc),
                    Icons.Outlined.CurrencyExchange,
                    onClick = open(SheetRoute.Refunds),
                ),
            ),
        ),
    )

    Column(modifier = modifier
        .fillMaxSize()
        .testTag(RegistryTestTags.ROOT)) {
        ScadenzeHeader(
            summary = headerSummary,
            onClick = open(SheetRoute.Deadlines),
            modifier = Modifier
                .padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 12.dp)
                .testTag(RegistryTestTags.SCADENZE_HEADER),
        )
        Column(
            modifier = Modifier
                .fillMaxSize()
                .testTag(RegistryTestTags.SERVICES)
                .padding(horizontal = 16.dp)
                .clip(RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp))
                .verticalScroll(rememberScrollState())
                .padding(bottom = 32.dp),
            verticalArrangement = Arrangement.spacedBy(24.dp),
        ) {
            val accents = serviceAccents()
            sections.forEachIndexed { index, group ->
                val accent = accents[index % accents.size]
                RegistryServiceSection(
                    group = group,
                    accentContainer = accent.container,
                    accentOnContainer = accent.onContainer,
                    tileTag = { service -> RegistryTestTags.service(service.id) },
                )
            }
        }
    }
}

/** The merged deadline spine with its loading/failure state, see [rememberRegistryDeadlines]. */
class RegistryDeadlines(
    val deadlines: List<RegistryDeadline>,
    val loading: Boolean,
    val failure: Throwable?,
    val retry: () -> Unit,
)

/**
 * Collapses the bookings, exam calls, invoices and exam results streams into the deadline
 * spine shared by the Scadenze banner and the scadenzario sheet: one list across every open
 * career, each entry tagged with its career's short name when there are two or more; invoices
 * follow the career that owns them, and the account's ones go untagged. [RegistryDeadlines.loading] holds until every
 * stream of the career in view has delivered; [RegistryDeadlines.failure] is the first failed
 * sync's cause and [RegistryDeadlines.retry] re-syncs only the failed streams. The callbacks
 * route each entry to its owning sub-screen.
 */
@Composable
fun rememberRegistryDeadlines(
    bookedExamsViewModel: BookedExamsViewModel,
    bookableExamsViewModel: BookableExamsViewModel,
    taxesViewModel: TaxesViewModel,
    examResultsViewModel: ExamResultsViewModel,
    studyPlanViewModel: StudyPlanViewModel,
    onOpenExamResults: () -> Unit,
    onOpenTaxes: () -> Unit,
    onOpenBookedExams: () -> Unit,
): RegistryDeadlines {
    val bookings by bookedExamsViewModel.bookings.collectAsStateWithLifecycle()
    val examCalls by bookableExamsViewModel.examCalls.collectAsStateWithLifecycle()
    val invoices by taxesViewModel.invoices.collectAsStateWithLifecycle()
    val examResults by examResultsViewModel.results.collectAsStateWithLifecycle()
    val bookingsSync by bookedExamsViewModel.syncStatus.collectAsStateWithLifecycle()
    val examCallsSync by bookableExamsViewModel.syncStatus.collectAsStateWithLifecycle()
    val invoicesSync by taxesViewModel.syncStatus.collectAsStateWithLifecycle()
    val examResultsSync by examResultsViewModel.syncStatus.collectAsStateWithLifecycle()

    val view by bookedExamsViewModel.careers.collectAsStateWithLifecycle()
    val bookingsByCareer by bookedExamsViewModel.bookingsByCareer.collectAsStateWithLifecycle()
    val callsByCareer by bookableExamsViewModel.examCallsByCareer.collectAsStateWithLifecycle()
    val resultsByCareer by examResultsViewModel.resultsByCareer.collectAsStateWithLifecycle()
    // Each career's plan filters its calls; a plan not loaded (or codeless) disables the filter
    // rather than hiding entries.
    val plans by studyPlanViewModel.plans.collectAsStateWithLifecycle()
    val invoiceSplit by taxesViewModel.invoiceSplit.collectAsStateWithLifecycle()
    val split = invoiceSplit.valueOrNull()

    val today = remember { LocalDate.now(AppClock.clock) }

    val deadlines = remember(view, bookingsByCareer, callsByCareer, resultsByCareer, plans, split) {
        val open = view?.openCareers.orEmpty()
        // Name the career on each row only when the student has more than one open career.
        val tagged = open.size > 1
        val perCareer = open.flatMap { career ->
            val planCodes = plans[career.id]?.courses
                ?.mapNotNull { it.code?.trim()?.uppercase() }
                ?.takeIf { it.isNotEmpty() }
                ?.toSet()
            buildRegistryDeadlines(
                today = today,
                examResults = resultsByCareer[career.id]?.valueOrNull().orEmpty(),
                invoices = split?.owned?.get(career.id).orEmpty(),
                bookings = bookingsByCareer[career.id]?.valueOrNull().orEmpty(),
                examCalls = callsByCareer[career.id]?.valueOrNull().orEmpty(),
                onOpenExamResults = { examResultsViewModel.showCareer(career.id); onOpenExamResults() },
                onOpenTaxes = { taxesViewModel.showCareer(career.id); onOpenTaxes() },
                onOpenBookedExams = { bookedExamsViewModel.showCareer(career.id); onOpenBookedExams() },
                studyPlanCodes = planCodes,
                tag = if (tagged) view?.nameOf(career) else null,
            )
        }
        val personal = buildRegistryDeadlines(
            today = today,
            examResults = emptyList(),
            invoices = split?.accountWide.orEmpty(),
            bookings = emptyList(),
            examCalls = emptyList(),
            onOpenExamResults = onOpenExamResults,
            onOpenTaxes = onOpenTaxes,
            onOpenBookedExams = onOpenBookedExams,
        )
        (perCareer + personal).sortedWith(DEADLINE_ORDER)
    }

    LoadAfterSignIn(AccountService.ESSE3) {
        bookedExamsViewModel.refresh()
        bookableExamsViewModel.refresh()
        taxesViewModel.refresh()
        examResultsViewModel.refresh()
    }

    return RegistryDeadlines(
        deadlines = deadlines,
        loading = listOf(bookings, examCalls, invoices, examResults)
            .any { it is Loadable.NotYetLoaded },
        failure = listOf(bookingsSync, examCallsSync, invoicesSync, examResultsSync)
            .firstNotNullOfOrNull { (it as? SyncStatus.Failed)?.cause },
        retry = {
            if (bookingsSync is SyncStatus.Failed) bookedExamsViewModel.refresh()
            if (examCallsSync is SyncStatus.Failed) bookableExamsViewModel.refresh()
            if (invoicesSync is SyncStatus.Failed) taxesViewModel.refresh()
            if (examResultsSync is SyncStatus.Failed) examResultsViewModel.refresh()
        },
    )
}
