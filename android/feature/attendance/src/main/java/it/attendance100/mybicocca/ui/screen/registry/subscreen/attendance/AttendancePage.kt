package it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.CoPresent
import androidx.compose.material.icons.outlined.QrCodeScanner
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.core.time.AppClock
import it.attendance100.mybicocca.domain.model.attendance.CourseAttendance
import it.attendance100.mybicocca.domain.model.attendance.PresenceMarkOutcome
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.button.SheetHeaderActions
import it.attendance100.mybicocca.ui.component.button.SheetIconAction
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.LockSheetWhile
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.component.AttendanceCourseCard
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.ext.label
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.state.AttendanceEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.state.MarkUiState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.courseAttendanceDetail.CourseOverviewPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza.RilevaChooserPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza.RilevaCodePage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza.component.PresenceMarkingProgress
import it.attendance100.mybicocca.ui.screen.registry.subscreen.attendance.subscreen.rilevaPresenza.component.PresenceResultContent
import it.attendance100.mybicocca.ui.component.scanner.QrScannerManualEntry
import it.attendance100.mybicocca.ui.component.scanner.QrScannerScreen
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import java.time.LocalTime
import java.time.format.DateTimeFormatter

/**
 * Body of the Presenze modal: per-course attendance as a single sheet entry whose container
 * is owned by the navigation-level ModalSceneStrategy, in the same modal language as
 * the percorso sheet.
 *
 * A [SheetPager] (pinned morphing header over a multi-level body) is driven by a local
 * state machine: the root lists the courses still to attend of the career in view (with the
 * career switch at its foot), a course row pushes its overview, and the header's "Rileva
 * presenza" button pushes the QR/code marking flow, off for a closed career, whose
 * progress and result pages ride the in-flight [MarkUiState]. System back walks the pager up one level before dismissing the sheet and is
 * swallowed mid-submission, when there is nothing sensible to go back to.
 *
 * The ViewModel is shell-scoped and outlives the sheet, so re-opening shows the cached
 * snapshot instantly while entering kicks a background refresh. A mod_attendance QR scanned
 * outside the app lands mid-flight as a one-shot [AttendanceEvent.OpenRilevaSheet]: the pager
 * jumps straight into the rileva flow riding the already-running mark.
 */
@Suppress("AssignedValueIsNeverRead")
@Composable
fun AttendancePage(
    viewModel: AttendanceViewModel,
) {
    val data by viewModel.courses.collectAsStateWithLifecycle()
    val coursesByCareer by viewModel.coursesByCareer.collectAsStateWithLifecycle()
    val statusByCareer by viewModel.statusByCareer.collectAsStateWithLifecycle()
    val markState by viewModel.markState.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) { viewModel.refresh() }

    var detailCourse by remember { mutableStateOf<CourseAttendance?>(null) }
    var rilevaOpen by remember { mutableStateOf(false) }
    var enteringCode by remember { mutableStateOf(false) }
    var showScanner by remember { mutableStateOf(false) }
    var lastOutcome by remember { mutableStateOf<PresenceMarkOutcome?>(null) }
    var lastOutcomeAt by remember { mutableStateOf<LocalTime?>(null) }
    LoadAfterSignIn(AccountService.ELEARNING, unsent = enteringCode) { viewModel.refresh() }

    LaunchedEffect(markState) {
        (markState as? MarkUiState.Done)?.let {
            lastOutcome = it.outcome
            lastOutcomeAt = LocalTime.now(AppClock.clock)
        }
    }
    LaunchedEffect(viewModel) {
        viewModel.events.collect { event ->
            when (event) {
                AttendanceEvent.OpenRilevaSheet -> {
                    detailCourse = null
                    enteringCode = false
                    showScanner = false
                    rilevaOpen = true
                }
            }
        }
    }

    fun closeRileva() {
        rilevaOpen = false
        enteringCode = false
        viewModel.resetMarkState()
    }

    fun closeCourse() {
        detailCourse = null
    }

    run {
        val loaded = data is Loadable.Loaded
        val courses = data.valueOrNull().orEmpty()
        val course = detailCourse

        val page = when {
            rilevaOpen -> when {
                markState is MarkUiState.Done -> AttendancePage.RilevaResult
                markState == MarkUiState.Submitting -> AttendancePage.RilevaProgress
                enteringCode -> AttendancePage.RilevaCode
                else -> AttendancePage.Rileva
            }

            course != null -> AttendancePage.Course(course)

            else -> AttendancePage.Root
        }

        // A mark in flight cannot be abandoned half-way: lock swipe/scrim/back dismissal.
        LockSheetWhile(markState == MarkUiState.Submitting)

        // System back walks the pager up one level; mid-submission there is nowhere to go.
        val backTo: AttendancePage? = when (page) {
            is AttendancePage.Course -> AttendancePage.Root
            AttendancePage.RilevaCode -> AttendancePage.Rileva
            AttendancePage.Rileva, AttendancePage.RilevaResult -> AttendancePage.Root
            AttendancePage.RilevaProgress, AttendancePage.Root -> null
        }

        SheetPager(
            page = page,
            depth = { it.depth },
            backTo = backTo,
            onBack = {
                when (page) {
                    is AttendancePage.Course -> closeCourse()
                    AttendancePage.RilevaCode -> enteringCode = false
                    AttendancePage.Rileva, AttendancePage.RilevaResult -> closeRileva()
                    AttendancePage.RilevaProgress, AttendancePage.Root -> Unit
                }
            },
            modifier = Modifier.testTag(AttendanceTestTags.ROOT),
            key = { target ->
                when (target) {
                    AttendancePage.Root -> "root"
                    is AttendancePage.Course -> "course"
                    AttendancePage.Rileva -> "rileva"
                    AttendancePage.RilevaCode -> "rileva_code"
                    AttendancePage.RilevaProgress -> "rileva_progress"
                    AttendancePage.RilevaResult -> "rileva_result"
                }
            },
            header = { target ->
                SheetHeaderSpec(
                    title = when (target) {
                        AttendancePage.Root -> stringResource(R.string.attendance_title)
                        is AttendancePage.Course -> target.course.name
                        AttendancePage.Rileva -> stringResource(R.string.attendance_rileva_title)
                        AttendancePage.RilevaCode -> stringResource(R.string.attendance_lesson_title)
                        AttendancePage.RilevaProgress -> stringResource(R.string.attendance_registration_title)
                        AttendancePage.RilevaResult -> stringResource(R.string.attendance_result_title)
                    },
                    subtitle = when (target) {
                        AttendancePage.Root -> when {
                            !loaded -> null
                            view?.isClosed == true -> closedCareerSubtitle()
                            else -> coursesSummary(courses.size)
                        }
                        is AttendancePage.Course -> target.course.teacherName ?: target.course.year.label()
                        AttendancePage.Rileva -> stringResource(R.string.attendance_rileva_subtitle)
                        AttendancePage.RilevaCode -> stringResource(R.string.attendance_lesson_code_subtitle)
                        AttendancePage.RilevaProgress -> stringResource(R.string.attendance_progress_subtitle)
                        AttendancePage.RilevaResult -> lastOutcomeAt?.let {
                            stringResource(R.string.attendance_result_subtitle, it.format(TimeFormat))
                        } ?: stringResource(R.string.attendance_rileva_title)
                    },
                    showBack = target !is AttendancePage.RilevaProgress && target !is AttendancePage.RilevaResult,
                    trailing = if (target == AttendancePage.Root && loaded && view?.several == true) {
                        {
                            SheetHeaderActions {
                                SheetIconAction(
                                    icon = Icons.Outlined.QrCodeScanner,
                                    label = stringResource(R.string.attendance_mark_presence),
                                    onClick = {
                                        viewModel.resetMarkState()
                                        rilevaOpen = true
                                    },
                                    enabled = view?.isClosed != true,
                                    brand = true,
                                    modifier = Modifier.testTag(AttendanceTestTags.RILEVA_BUTTON),
                                )
                            }
                        }
                    } else {
                        null
                    },
                )
            },
        ) { target ->
            when (target) {
                AttendancePage.Root -> SheetBody(
                    courses = coursesByCareer,
                    statuses = statusByCareer,
                    onRetry = viewModel::refresh,
                    onOpenCourse = { detailCourse = it },
                    onStartRileva = {
                        viewModel.resetMarkState()
                        rilevaOpen = true
                    },
                    view = view,
                    onShowCareer = viewModel::showCareer,
                )

                is AttendancePage.Course -> Box(
                    modifier = Modifier
                        .fillSheetPage()
                        .testTag(AttendanceTestTags.COURSE_PAGE),
                ) {
                    CourseOverviewPage(course = target.course)
                }

                AttendancePage.Rileva -> RilevaChooserPage(
                    onLessonCode = { enteringCode = true },
                    onScanActivities = { showScanner = true },
                )

                AttendancePage.RilevaCode -> RilevaCodePage(onSubmit = viewModel::submitScan)

                AttendancePage.RilevaProgress -> PresenceMarkingProgress(
                    modifier = Modifier
                        .fillSheetState()
                        .padding(horizontal = 24.dp),
                )

                AttendancePage.RilevaResult -> lastOutcome?.let { outcome ->
                    PresenceResultContent(
                        outcome = outcome,
                        onDone = { closeRileva() },
                        modifier = Modifier
                            .fillSheetPage()
                            .padding(horizontal = 24.dp),
                    )
                }
            }
        }

        if (showScanner) {
            QrScannerScreen(
                hint = stringResource(R.string.attendance_qr_hint),
                onResult = { raw ->
                    showScanner = false
                    viewModel.submitScan(raw)
                },
                onClose = { showScanner = false },
                manualEntry = QrScannerManualEntry(
                    title = stringResource(R.string.attendance_manual_code_title),
                    description = stringResource(R.string.attendance_manual_code_description),
                    fieldLabel = stringResource(R.string.attendance_activity_code),
                    confirmLabel = stringResource(R.string.attendance_record),
                    contentDescription = stringResource(R.string.attendance_manual_code_entry),
                ),
            )
        }
    }
}

/** One level of the sheet's body pager; depth drives the header morph and the forward/back page transition. */
private sealed interface AttendancePage {
    val depth: Int

    data object Root : AttendancePage {
        override val depth = 0
    }

    /** The course detail, paging one attendance tab per source. */
    data class Course(val course: CourseAttendance) : AttendancePage {
        override val depth = 1
    }

    /** The QR/code marking flow, reachable from the root footer (or a deep-linked scan). */
    data object Rileva : AttendancePage {
        override val depth = 1
    }

    data object RilevaCode : AttendancePage {
        override val depth = 2
    }

    data object RilevaProgress : AttendancePage {
        override val depth = 2
    }

    data object RilevaResult : AttendancePage {
        override val depth = 2
    }
}

@Composable
private fun coursesSummary(count: Int): String = when (count) {
    0 -> stringResource(R.string.registry_attendance_desc)
    1 -> stringResource(R.string.registry_attendance_one_to_attend)
    else -> stringResource(R.string.registry_attendance_many_to_attend, count)
}

private val TimeFormat: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm")

/**
 * Root page body: one page per career, swiped through or picked in the career switch below.
 */
@Composable
private fun SheetBody(
    courses: Map<CareerId, Loadable<List<CourseAttendance>>>,
    statuses: Map<CareerId, SyncStatus>,
    onRetry: () -> Unit,
    onOpenCourse: (CourseAttendance) -> Unit,
    onStartRileva: () -> Unit,
    view: CareerInView?,
    onShowCareer: (CareerId) -> Unit,
) {
    Column(
        modifier = Modifier.fillSheetPage(),
    ) {
        if (view == null) {
            CareerCourses(
                loaded = false,
                courses = emptyList(),
                syncStatus = SyncStatus.Idle,
                onRetry = onRetry,
                onOpenCourse = onOpenCourse,
                onStartRileva = null,
                view = null,
            )
        } else {
            val pager = rememberCareerPagerState(view, onShowCareer)
            CareerPager(pager, modifier = Modifier.sheetBodyWeight(this).fillMaxWidth()) { page ->
                val loadable = courses[page.id] ?: Loadable.NotYetLoaded
                CareerCourses(
                    loaded = loadable is Loadable.Loaded,
                    courses = loadable.valueOrNull().orEmpty(),
                    syncStatus = statuses[page.id] ?: SyncStatus.Idle,
                    onRetry = onRetry,
                    onOpenCourse = onOpenCourse,
                    onStartRileva = if (!view.several && !page.isClosed) onStartRileva else null,
                    view = page,
                )
            }
            if (view.several) {
                CareerSwitch(
                    state = pager,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 24.dp),
                )
            }
        }
    }
}

/**
 * One career's page: error / loading / empty / course-list states (empty reads as the closed state
 * for a closed career). The loading state is held for a minimum beat so quick fetches do not flash
 * it. For single-career accounts, [onStartRileva] is non-null and renders the brand footer button.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerCourses(
    loaded: Boolean,
    courses: List<CourseAttendance>,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onOpenCourse: (CourseAttendance) -> Unit,
    onStartRileva: (() -> Unit)?,
    view: CareerInView?,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = !loaded)
    val settled = loaded && !showLoading
    val showFooter = onStartRileva != null && settled && failure == null

    Column(Modifier.fillSheetPage()) {
        when {
            failure != null && courses.isEmpty() -> SheetError(
                cause = failure.cause,
                onRetry = onRetry,
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(AttendanceTestTags.ROOT_ERROR),
            )

            !settled -> SheetLoadingIndicator(
                label = stringResource(R.string.attendance_loading_presence),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(AttendanceTestTags.ROOT_LOADING),
            )

            courses.isEmpty() && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.Outlined.CoPresent,
                body = stringResource(R.string.attendance_closed),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(AttendanceTestTags.ROOT_EMPTY),
            )

            courses.isEmpty() -> SheetMessage(
                icon = Icons.Outlined.CoPresent,
                title = stringResource(R.string.attendance_no_courses),
                body = stringResource(R.string.attendance_no_courses_body),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(AttendanceTestTags.ROOT_EMPTY),
            )

            else -> CourseList(
                courses = courses,
                onOpenCourse = onOpenCourse,
                bottomPadding = if (showFooter || view?.several == true) 12.dp else 24.dp,
                aboveFooter = showFooter || view?.several == true,
                modifier = Modifier
                    .sheetBodyWeight(this)
                    .fillMaxWidth(),
            )
        }

        if (showFooter) {
            RilevaFooterButton(
                onClick = onStartRileva,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, bottom = 24.dp)
                    .testTag(AttendanceTestTags.RILEVA_BUTTON),
            )
        }
    }
}

/** The sheet's pinned brand-filled action opening the rileva flow for single-career accounts. */
@Composable
private fun RilevaFooterButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val haptic = rememberHapticManager()
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    Button(
        onClick = { haptic.tap(); onClick() },
        modifier = modifier.height(56.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
        ),
    ) {
        Icon(
            imageVector = Icons.Outlined.QrCodeScanner,
            contentDescription = null,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text(stringResource(R.string.attendance_mark_presence), fontWeight = FontWeight.SemiBold)
    }
}

/**
 * Flat connected segment group of pending courses — the header carries the count.
 */
@Composable
private fun CourseList(
    courses: List<CourseAttendance>,
    onOpenCourse: (CourseAttendance) -> Unit,
    bottomPadding: Dp,
    aboveFooter: Boolean,
    modifier: Modifier = Modifier,
) {
    LazyColumn(
        modifier = modifier
            .padding(horizontal = 16.dp)
            .sheetScrollClip(aboveFooter = aboveFooter)
            .testTag(AttendanceTestTags.COURSE_LIST),
        contentPadding = PaddingValues(bottom = bottomPadding),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        itemsIndexed(
            items = courses,
            key = { _, course -> course.code ?: course.name },
        ) { index, course ->
            AttendanceCourseCard(
                course = course,
                shape = segmentedShape(isFirst = index == 0, isLast = index == courses.lastIndex),
                onClick = { onOpenCourse(course) },
                modifier = Modifier.testTag(AttendanceTestTags.course(course.code ?: course.name)),
            )
        }
    }
}

@Composable
private fun SheetError(cause: Throwable, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    SheetMessage(
        icon = Icons.Outlined.CloudOff,
        title = stringResource(R.string.attendance_load_failed),
        body = stringResource(cause.friendlyMessage()),
        action = {
            val haptic = rememberHapticManager()
            RetryButton(onClick = { haptic.tap(); onRetry() })
        },
        modifier = modifier,
    )
}
