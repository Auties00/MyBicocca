package it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments

import androidx.compose.material.icons.outlined.EventRepeat
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.enrollment.AnnualEnrollment
import it.attendance100.mybicocca.domain.model.enrollment.EnrollmentHistory
import it.attendance100.mybicocca.domain.model.enrollment.EnrollmentId
import it.attendance100.mybicocca.domain.model.enrollment.RenewalState
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.button.SheetIconAction
import it.attendance100.mybicocca.ui.component.feedback.SavedDataNotice
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.component.EnrollmentRenewalButton
import it.attendance100.mybicocca.ui.screen.registry.subscreen.enrollments.component.EnrollmentRow

/**
 * Root page of the "Iscrizioni" sheet: the enrollment years of the career in view as a tappable
 * annual-enrollment timeline with the career switch at its foot; while renewal is open the header
 * carries the renew action ([enrollmentsHeader]). The
 * sheet container, pinned morphing header ([enrollmentsHeader]) and the timeline-to-detail page
 * transition are owned by ModalSceneStrategy; this is just the root entry's body, and the year
 * detail is a separate back-stack entry (SheetRoute.EnrollmentDetail rendering
 * EnrollmentDetailPage).
 *
 * The ViewModel outlives the sheet (shell-scoped): the first open is loaded by the
 * ViewModel's own career collector, while a re-open shows the cached snapshot instantly
 * and kicks a background refresh. Renewal events open the official Esse3 web flow in an
 * external browser.
 */
@Composable
fun EnrollmentsTimelinePage(
    viewModel: EnrollmentsViewModel,
    onOpenDetail: (EnrollmentId) -> Unit,
) {
    val context = LocalContext.current
    val histories by viewModel.historyByCareer.collectAsStateWithLifecycle()
    val statuses by viewModel.statusByCareer.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) {
        if (viewModel.history.value is Loadable.Loaded) viewModel.refresh()
    }
    LoadAfterSignIn(AccountService.ESSE3) { viewModel.refresh() }

    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                is EnrollmentEvent.OpenRenewalWeb -> runCatching {
                    context.startActivity(
                        Intent(Intent.ACTION_VIEW, Uri.parse(event.url))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                    )
                }
            }
        }
    }

    TimelinePage(
        histories = histories,
        statuses = statuses,
        onRetry = viewModel::refresh,
        onRenew = viewModel::renew,
        onOpenDetail = { onOpenDetail(it.id) },
        view = view,
        onShowCareer = viewModel::showCareer,
    )
}

/**
 * The Iscrizioni sheet's pinned header: the title over "Iscritto per l'a.a. 2026/27" once the
 * current year is paid (in multi-career mode where the footer carries the career switch),
 * otherwise over the timeline depth ("5 anni accademici", or "Nessuna iscrizione" when empty), and
 * over the read-only line for a [closed] career; the subtitle is null only while [history] is
 * still loading. When [several] is false, the renewal CTA lives in the footer instead of the
 * header.
 */
@Composable
fun enrollmentsHeader(
    history: EnrollmentHistory?,
    closed: Boolean,
    several: Boolean = true,
    onRenew: () -> Unit,
): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.registry_enrollments),
    subtitle = history?.let { loaded ->
        val renewal = loaded.renewal
        if (closed) {
            closedCareerSubtitle()
        } else if (several && renewal is RenewalState.Enrolled) {
            stringResource(R.string.enrollments_enrolled_button, renewal.academicYear, (renewal.academicYear + 1) % 100)
        } else {
            when (val count = loaded.years.size) {
                0 -> stringResource(R.string.enrollments_none)
                1 -> stringResource(R.string.registry_enrollments_one_year)
                else -> stringResource(R.string.registry_enrollments_many_years, count)
            }
        }
    },
    trailing = (history?.renewal as? RenewalState.Renewable)?.takeIf { several && !closed }?.let { renewal ->
        {
            SheetHeaderActions {
                SheetIconAction(
                    icon = Icons.Outlined.EventRepeat,
                    label = stringResource(
                        R.string.enrollments_renew_button,
                        renewal.academicYear,
                        (renewal.academicYear + 1) % 100,
                    ),
                    onClick = onRenew,
                    brand = true,
                    modifier = Modifier.testTag(EnrollmentsTestTags.RENEW_BUTTON),
                )
            }
        }
    },
)

/**
 * Stateless timeline body: one page per career, swiped through or picked in the career switch
 * below when the account has several careers, or with the pinned renewal footer for a single
 * career.
 */
@Composable
private fun TimelinePage(
    histories: Map<CareerId, Loadable<EnrollmentHistory>>,
    statuses: Map<CareerId, SyncStatus>,
    onRetry: () -> Unit,
    onRenew: () -> Unit,
    onOpenDetail: (AnnualEnrollment) -> Unit,
    view: CareerInView?,
    onShowCareer: (CareerId) -> Unit,
) {
    Column(
        modifier = Modifier
            .testTag(EnrollmentsTestTags.ROOT)
            .fillSheetPage(),
    ) {
        SavedDataNotice(SavedData.ENROLLMENTS)
        if (view == null) {
            CareerTimeline(
                history = null,
                syncStatus = SyncStatus.Idle,
                onRetry = onRetry,
                onRenew = null,
                onOpenDetail = onOpenDetail,
                view = null,
            )
        } else {
            val pager = rememberCareerPagerState(view, onShowCareer)
            CareerPager(pager, modifier = Modifier.sheetBodyWeight(this).fillMaxWidth()) { page ->
                CareerTimeline(
                    history = histories[page.id]?.valueOrNull(),
                    syncStatus = statuses[page.id] ?: SyncStatus.Idle,
                    onRetry = onRetry,
                    onRenew = if (!view.several && !page.isClosed) onRenew else null,
                    onOpenDetail = onOpenDetail,
                    view = page,
                )
            }
            if (view.several) {
                CareerSwitch(
                    state = pager,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 24.dp),
                )
            }
        }
    }
}

/**
 * One career's timeline. Shows an error message with retry when the first load failed, a loading
 * indicator (held for a minimum beat so quick fetches don't flash it) until data lands, an empty
 * message when no enrollments are registered, and otherwise one row per academic year. A closed
 * career shows its closed state instead of the empty message. When [onRenew] is non-null (single
 * career), the renewal action renders as a pinned footer below the list.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerTimeline(
    history: EnrollmentHistory?,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onRenew: (() -> Unit)?,
    onOpenDetail: (AnnualEnrollment) -> Unit,
    view: CareerInView?,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = history == null)
    val settled = history != null && !showLoading
    val showRenewalFooter = onRenew != null && settled && history != null && history.renewal !is RenewalState.NotApplicable

    Column(Modifier.fillSheetPage()) {
        when {
            failure != null && history == null -> Box(
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(EnrollmentsTestTags.STATE_ERROR),
                contentAlignment = Alignment.Center,
            ) {
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.enrollments_load_failed),
                    body = stringResource(R.string.enrollments_load_failed_body),
                    action = { RetryButton(onClick = onRetry) },
                )
            }

            !settled -> Box(
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(EnrollmentsTestTags.STATE_LOADING),
                contentAlignment = Alignment.Center,
            ) {
                SheetLoadingIndicator(label = stringResource(R.string.enrollments_loading))
            }

            history.years.isEmpty() && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.Outlined.School,
                body = stringResource(R.string.enrollments_closed),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(EnrollmentsTestTags.STATE_EMPTY),
            )

            history.years.isEmpty() -> Box(
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(EnrollmentsTestTags.STATE_EMPTY),
                contentAlignment = Alignment.Center,
            ) {
                SheetMessage(
                    icon = Icons.Outlined.School,
                    title = stringResource(R.string.enrollments_none),
                    body = stringResource(R.string.enrollments_none_body),
                )
            }

            else -> {
                val hasFooter = showRenewalFooter || view?.several == true
                LazyColumn(
                    modifier = Modifier
                        .testTag(EnrollmentsTestTags.STATE_CONTENT)
                        .sheetBodyWeight(this)
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                        .sheetScrollClip(aboveFooter = hasFooter),
                    contentPadding = PaddingValues(top = 4.dp, bottom = if (hasFooter) 8.dp else 24.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    itemsIndexed(history.years, key = { _, it -> it.id.value }) { index, enrollment ->
                        EnrollmentRow(
                            enrollment = enrollment,
                            isFirst = index == 0,
                            isLast = index == history.years.lastIndex,
                            onClick = { onOpenDetail(enrollment) },
                            modifier = Modifier.testTag(EnrollmentsTestTags.row(enrollment.id.value)),
                        )
                    }
                }
            }
        }

        if (showRenewalFooter && history != null) {
            EnrollmentRenewalButton(
                state = history.renewal,
                onRenew = onRenew,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp)
                    .testTag(EnrollmentsTestTags.RENEW_BUTTON),
            )
        }
    }
}
