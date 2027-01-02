package it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlan

import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.outlined.MenuBook
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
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
import it.attendance100.mybicocca.core.utils.capitalizeString
import it.attendance100.mybicocca.domain.model.studyplan.StudyPath
import it.attendance100.mybicocca.domain.model.studyplan.StudyPlan
import it.attendance100.mybicocca.domain.model.studyplan.StudyPlanCourse
import it.attendance100.mybicocca.domain.model.studyplan.StudyPlanType
import it.attendance100.mybicocca.domain.model.studyplan.StudyYear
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
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.SheetResultPage
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlanEdit.StudyPlanEditPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlanEdit.StudyPlanEditViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlanEdit.editWizardHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.studyPlanEdit.state.StudyPlanEditRequest
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.delay
import kotlin.time.Duration.Companion.milliseconds

/**
 * "Percorso e piano" as a single sheet entry, in the same modal language as the maps
 * "Edifici" sheet: a [SheetPager] (pinned morphing header over a multi-level body) — year
 * directory, per-year course list, the plan-compiler wizard, the "uscire senza inviare?"
 * confirm, and a submit result page. The directory shows the plan of the career in view, with
 * the career switch at its foot and "Modifica percorso" as a pencil in the header; a closed
 * career's plan reads only, with a note saying so. ModalSceneStrategy owns the sheet container;
 * this keeps its own page state machine.
 *
 * The ViewModel is shell-scoped and outlives the sheet: re-opening shows the cached
 * snapshot instantly while a background refresh is kicked. The header subtitle waits for
 * both the plan and path streams (fetched concurrently in the ViewModel) so it lands
 * once, complete, never growing when the path arrives a moment later. Editing is offered
 * while the compilation window is open and the ids are resolved — the path lookup alone
 * is enough when no plan exists yet. A refresh can reshape the plan under an open year
 * page; an evicted year falls back to the directory rather than rendering an empty
 * sub-page.
 *
 * The wizard's ViewModel is hoisted here, keyed per compilation target (a new
 * plan/schema gets a fresh instance), so the sheet can drive the leave confirm and
 * discard the draft on exit. While the editor page is up the header carries the wizard's
 * per-step question, and any outside-dismissal attempt (scrim tap, stray gesture) morphs
 * onto the exit confirm via the scene's LocalSheetDismissControl — closing the whole
 * sheet from a stray tap is too destructive to do silently — while the sheet also can't
 * be swiped away; a result page is always freely dismissable since the operation is
 * over. The confirm page carries what the user was trying to do (closing just the
 * editor vs dismissing the whole sheet) so Esci finishes that exact intent and discards
 * the wizard's progress. System back walks the pager up one level (predictively, header
 * and body in lockstep) before dismissing the sheet; the wizard registers its own deeper handler (internal step-back + exit confirm)
 * that wins while enabled, and the header's back routes through the back dispatcher so
 * it shares the exact system-back semantics.
 *
 * A successful submit shows a terminal result page whose dismissal closes the whole
 * sheet, and refreshes the plan since the submit changed it server-side; a failed submit
 * keeps the wizard so Riprova returns to it to resend after a brief held loading beat.
 */
@Composable
fun StudyPlanPage(
    viewModel: StudyPlanViewModel,
) {
    val strStudyplanSubmitFailed = stringResource(R.string.studyplan_submit_failed)

    val planData by viewModel.plan.collectAsStateWithLifecycle()
    val pathData by viewModel.studyPath.collectAsStateWithLifecycle()
    val planByCareer by viewModel.planByCareer.collectAsStateWithLifecycle()
    val pathByCareer by viewModel.pathByCareer.collectAsStateWithLifecycle()
    val statusByCareer by viewModel.statusByCareer.collectAsStateWithLifecycle()
    val editable by viewModel.editable.collectAsStateWithLifecycle()
    val activeCareerId by viewModel.activeCareerId.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) { viewModel.refresh() }

    val plan = planData.valueOrNull()
    val path = pathData.valueOrNull()
    val loaded = planData is Loadable.Loaded && pathData is Loadable.Loaded

    val regulationId = plan?.choiceRegulationId ?: path?.choiceRegulationId
    val studentId = plan?.studentId ?: activeCareerId?.value
    val editAvailable = editable && regulationId != null && studentId != null

    val coursesByYear = remember(plan) { plan.coursesByYear() }
    var selectedYear by remember { mutableStateOf<StudyYear?>(null) }
    var editRequest by remember { mutableStateOf<StudyPlanEditRequest?>(null) }
    LoadAfterSignIn(AccountService.ESSE3, unsent = editRequest != null) { viewModel.refresh() }
    var pendingExit by remember { mutableStateOf<ExitIntent?>(null) }
    var outcome by remember { mutableStateOf<SheetOutcome?>(null) }
    var outcomeTerminal by remember { mutableStateOf(false) }
    var retrying by remember { mutableStateOf(false) }
    LaunchedEffect(retrying) {
        if (retrying) {
            delay(600.milliseconds)
            outcome = null
            retrying = false
        }
    }
    @Suppress("DEPRECATION") val editViewModel = editRequest?.let { request ->
        hiltViewModel<StudyPlanEditViewModel, StudyPlanEditViewModel.Factory>(
            key = "plan_edit_${request.choiceRegulationId}_${request.schemaId}_${request.planId}",
            creationCallback = { factory: StudyPlanEditViewModel.Factory ->
                factory.create(request)
            },
        )
    }
    val editHeader = editViewModel?.let {
        editWizardHeader(it, fallbackSubtitle = if (loaded) headerSubtitle(plan, path) else null)
    }
    val activeYear = selectedYear?.takeIf { coursesByYear.containsKey(it) }
    // Each layer sits over the one below it, which is where a back step from it lands.
    val browsePage = if (activeYear != null) PlanSheetPage.Year(activeYear) else PlanSheetPage.Root
    val editPage = if (editRequest != null) PlanSheetPage.Edit else browsePage
    val flowPage = if (pendingExit != null) PlanSheetPage.ConfirmExit else editPage
    val page = if (outcome != null) PlanSheetPage.Result else flowPage

    val control = LocalSheetDismissControl.current
    val editing = rememberUpdatedState(editRequest != null)
    val onConfirmDismiss = remember {
        {
            if (editing.value) {
                pendingExit = ExitIntent.DismissSheet
                false
            } else {
                true
            }
        }
    }
    SideEffect {
        control?.gesturesEnabled = editRequest == null || outcome != null
        control?.confirmDismiss = if (outcome != null) ({ true }) else onConfirmDismiss
    }

    val startEdit: () -> Unit = {
        if (regulationId != null && studentId != null) {
            editRequest = StudyPlanEditRequest(
                studentId = studentId,
                choiceRegulationId = regulationId,
                schemaId = plan?.schemaId ?: path?.currentSchemaId ?: 0L,
                planId = plan?.planId ?: 0L,
            )
        }
    }
    val closed = view?.isClosed == true
    val showPencil = loaded && (editAvailable || closed)

    run {
        val backDispatcher = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher

        // While the editor slides out its ViewModel is already gone; keep its header readable.
        val shownEditHeader = rememberLastNonNull(editHeader)

        SheetPager(
            page = page,
            depth = { it.depth },
            backTo = when (page) {
                PlanSheetPage.Result -> flowPage
                PlanSheetPage.ConfirmExit -> editPage
                PlanSheetPage.Edit -> browsePage
                is PlanSheetPage.Year -> PlanSheetPage.Root
                PlanSheetPage.Root -> null
            },
            onBack = {
                when {
                    outcome != null -> outcome = null
                    pendingExit != null -> pendingExit = null
                    editRequest != null -> {
                        editViewModel?.reset()
                        editRequest = null
                    }

                    else -> selectedYear = null
                }
            },
            modifier = Modifier.testTag(StudyPlanTestTags.ROOT),
            key = { target ->
                when (target) {
                    PlanSheetPage.Root -> "root"
                    is PlanSheetPage.Year -> "year_${target.year.value}"
                    PlanSheetPage.Edit -> "edit"
                    PlanSheetPage.ConfirmExit -> "confirm_exit"
                    PlanSheetPage.Result -> "result"
                }
            },
            header = { target ->
                SheetHeaderSpec(
                    title = when (target) {
                        PlanSheetPage.Root -> stringResource(R.string.studyplan_path_title)
                        is PlanSheetPage.Year -> target.year.label()
                        PlanSheetPage.Edit -> shownEditHeader?.title ?: stringResource(R.string.studyplan_edit_path)
                        PlanSheetPage.ConfirmExit -> stringResource(R.string.studyplan_exit_confirm_title)
                        PlanSheetPage.Result -> stringResource(R.string.studyplan_edit_path)
                    },
                    subtitle = when (target) {
                        PlanSheetPage.Root -> when {
                            !loaded -> null
                            closed -> closedCareerSubtitle()
                            else -> headerSubtitle(plan, path)
                        }
                        is PlanSheetPage.Year -> yearSummary(coursesByYear[target.year].orEmpty())
                        PlanSheetPage.Edit -> shownEditHeader?.subtitle
                        PlanSheetPage.ConfirmExit -> stringResource(R.string.studyplan_edit_path)
                        PlanSheetPage.Result -> if (loaded) headerSubtitle(plan, path) else stringResource(R.string.studyplan_path_title)
                    },
                    showBack = target != PlanSheetPage.Result,
                    // The arrow goes through the dispatcher so the wizard's own handler (step back,
                    // exit confirm) gets it first, exactly like system back.
                    onBack = if (target == PlanSheetPage.Edit) ({ backDispatcher?.onBackPressed() }) else null,
                    trailing = if (target == PlanSheetPage.Root && showPencil && view?.several == true) {
                        {
                            SheetHeaderActions {
                                SheetIconAction(
                                    icon = Icons.Outlined.Edit,
                                    label = stringResource(R.string.studyplan_edit_path),
                                    onClick = startEdit,
                                    enabled = editAvailable,
                                    modifier = Modifier.testTag(StudyPlanTestTags.EDIT_BUTTON),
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
                PlanSheetPage.Root -> SheetBody(
                    plans = planByCareer,
                    paths = pathByCareer,
                    statuses = statusByCareer,
                    editAvailable = editAvailable,
                    onEdit = startEdit,
                    onRetry = viewModel::refresh,
                    onYearClick = { selectedYear = it },
                    view = view,
                    onShowCareer = viewModel::showCareer,
                )

                is PlanSheetPage.Year -> YearCoursesPage(
                    courses = coursesByYear[target.year].orEmpty(),
                    modifier = Modifier.testTag(StudyPlanTestTags.YEAR_COURSES),
                )

                PlanSheetPage.Edit -> editViewModel?.let { editVm ->
                    StudyPlanEditPage(
                        viewModel = editVm,
                        onExitAttempt = { pendingExit = ExitIntent.CloseEditor },
                        onSubmitted = { message ->
                            pendingExit = null
                            editRequest = null
                            outcomeTerminal = true
                            outcome = SheetOutcome.Success(message)
                            viewModel.refresh()
                        },
                        onSubmitFailed = { message ->
                            outcomeTerminal = true
                            outcome = SheetOutcome.Error(
                                strStudyplanSubmitFailed,
                                body = message,
                            )
                        },
                    )
                }

                PlanSheetPage.ConfirmExit -> DiscardChangesPage(
                    onContinue = { pendingExit = null },
                    onExit = {
                        val intent = pendingExit
                        pendingExit = null
                        editViewModel?.reset()
                        editRequest = null
                        if (intent == ExitIntent.DismissSheet) control?.dismiss()
                    },
                )

                PlanSheetPage.Result -> outcome?.let { current ->
                    SheetResultPage(
                        outcome = current,
                        onDismiss = {
                            if (outcomeTerminal) control?.dismiss() else outcome = null
                        },
                        onRetry = if (outcomeTerminal && current is SheetOutcome.Error && editRequest != null) {
                            { retrying = true }
                        } else {
                            null
                        },
                        retryInProgress = retrying,
                    )
                }
            }
        }
    }
}

/** Pages of the percorso sheet's state machine; [depth] drives the pager's slide direction. */
private sealed interface PlanSheetPage {
    val depth: Int

    data object Root : PlanSheetPage {
        override val depth = 0
    }

    data class Year(val year: StudyYear) : PlanSheetPage {
        override val depth = 1
    }

    data object Edit : PlanSheetPage {
        override val depth = 1
    }

    /** Leave-without-submitting confirmation, pushed over the wizard. */
    data object ConfirmExit : PlanSheetPage {
        override val depth = 2
    }

    /** Submit outcome, shown as a dedicated result page. */
    data object Result : PlanSheetPage {
        override val depth = 1
    }
}

/** What the user was doing when the confirm page interrupted them. */
private enum class ExitIntent { CloseEditor, DismissSheet }

/**
 * Confirm page in the sheet's own language: body copy and the connected action pair —
 * Continua leads wide on the brand fill, Esci trails smaller and tonal.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun DiscardChangesPage(
    onContinue: () -> Unit,
    onExit: () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val brandBg = if (dark) scheme.primaryContainer else scheme.primary
    val brandFg = if (dark) scheme.onPrimaryContainer else scheme.onPrimary
    val haptic = rememberHapticManager()

    Column(Modifier.fillSheetPage()) {
        Column(
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState()),
        ) {
            Text(
                text = stringResource(R.string.studyplan_exit_warning),
                style = MaterialTheme.typography.bodyMedium,
                color = scheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 24.dp),
            )
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 20.dp, bottom = 24.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            FilledTonalButton(
                onClick = { haptic.tap(); onExit() },
                modifier = Modifier
                    .weight(1f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = scheme.surfaceContainerHighest,
                    contentColor = scheme.onSurface,
                ),
            ) {
                Text(stringResource(R.string.common_exit), fontWeight = FontWeight.SemiBold)
            }
            Button(
                onClick = { haptic.tap(); onContinue() },
                modifier = Modifier
                    .weight(1.4f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedTrailingButtonShape,
                colors = ButtonDefaults.buttonColors(
                    containerColor = brandBg,
                    contentColor = brandFg,
                ),
            ) {
                Text(stringResource(R.string.common_continue), fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/**
 * Root body: one page per career, swiped through or picked in the career switch below.
 */
@Composable
private fun SheetBody(
    plans: Map<CareerId, Loadable<StudyPlan?>>,
    paths: Map<CareerId, StudyPath?>,
    statuses: Map<CareerId, SyncStatus>,
    editAvailable: Boolean,
    onEdit: () -> Unit,
    onRetry: () -> Unit,
    onYearClick: (StudyYear) -> Unit,
    view: CareerInView?,
    onShowCareer: (CareerId) -> Unit,
) {
    Column(
        modifier = Modifier.fillSheetPage(),
    ) {
        if (view == null) {
            CareerPlan(
                loaded = false,
                plan = null,
                syncStatus = SyncStatus.Idle,
                onEdit = null,
                onRetry = onRetry,
                onYearClick = onYearClick,
                view = null,
            )
        } else {
            val pager = rememberCareerPagerState(view, onShowCareer)
            CareerPager(pager, modifier = Modifier.sheetBodyWeight(this).fillMaxWidth()) { page ->
                val loadable = plans[page.id] ?: Loadable.NotYetLoaded
                CareerPlan(
                    loaded = loadable is Loadable.Loaded && page.id in paths,
                    plan = loadable.valueOrNull(),
                    syncStatus = statuses[page.id] ?: SyncStatus.Idle,
                    onEdit = if (!view.several && editAvailable) onEdit else null,
                    onRetry = onRetry,
                    onYearClick = onYearClick,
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
 * One career's page: an error message with retry when the first load failed, a loading indicator
 * (held for a minimum beat so quick fetches don't flash it), an empty message when the career has
 * no plan (the closed state, for a closed career), and otherwise the year directory. For
 * single-career accounts, [onEdit] is non-null when the compilation window is open and renders the
 * brand edit button as a pinned footer.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerPlan(
    loaded: Boolean,
    plan: StudyPlan?,
    syncStatus: SyncStatus,
    onEdit: (() -> Unit)?,
    onRetry: () -> Unit,
    onYearClick: (StudyYear) -> Unit,
    view: CareerInView?,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = !loaded)
    val settled = loaded && !showLoading
    val coursesByYear = remember(plan) { plan.coursesByYear() }
    val showFooter = onEdit != null && settled && failure == null

    Column(Modifier.fillSheetPage()) {
        when {
            failure != null && plan == null -> SheetError(
                cause = failure.cause,
                onRetry = onRetry,
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(StudyPlanTestTags.ROOT_ERROR),
            )

            !settled -> SheetLoadingIndicator(
                label = stringResource(R.string.studyplan_loading),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(StudyPlanTestTags.ROOT_LOADING),
            )

            plan == null && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.AutoMirrored.Outlined.MenuBook,
                body = stringResource(R.string.studyplan_closed),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(StudyPlanTestTags.ROOT_EMPTY),
            )

            plan == null -> SheetMessage(
                icon = Icons.AutoMirrored.Outlined.MenuBook,
                title = stringResource(R.string.studyplan_empty_title),
                body = stringResource(R.string.studyplan_empty_body),
                modifier = Modifier
                    .sheetBodyWeight(this).fillSheetState()
                    .fillMaxWidth()
                    .testTag(StudyPlanTestTags.ROOT_EMPTY),
            )

            else -> YearList(
                coursesByYear = coursesByYear,
                onYearClick = onYearClick,
                bottomPadding = if (showFooter || view?.several == true) 12.dp else 24.dp,
                aboveFooter = showFooter || view?.several == true,
                modifier = Modifier
                    .sheetBodyWeight(this)
                    .fillMaxWidth()
                    .testTag(StudyPlanTestTags.YEAR_LIST),
            )
        }

        if (showFooter) {
            PlanEditFooterButton(
                onClick = onEdit,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(start = 16.dp, end = 16.dp, bottom = 24.dp),
            )
        }
    }
}

/** Pinned brand-filled edit footer shown for single-career accounts while editing is open. */
@Composable
private fun PlanEditFooterButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val dark = LocalDarkTheme.current
    val haptic = rememberHapticManager()
    Button(
        onClick = { haptic.tap(); onClick() },
        modifier = modifier
            .height(56.dp)
            .testTag(StudyPlanTestTags.EDIT_BUTTON),
        colors = ButtonDefaults.buttonColors(
            containerColor = if (dark) scheme.primaryContainer else scheme.primary,
            contentColor = if (dark) scheme.onPrimaryContainer else scheme.onPrimary,
        ),
    ) {
        Icon(
            imageVector = Icons.Outlined.Edit,
            contentDescription = null,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(8.dp))
        Text(stringResource(R.string.studyplan_edit_path), fontWeight = FontWeight.SemiBold)
    }
}

private fun StudyPlan?.coursesByYear(): Map<StudyYear, List<StudyPlanCourse>> =
    this?.courses.orEmpty().groupBy { it.year }
        .toSortedMap(compareBy { if (it == StudyYear.Unknown) Int.MAX_VALUE else it.value })

/** "Percorso comune · piano standard": the percorso facet plus the plan flavor. */
@Composable
private fun headerSubtitle(plan: StudyPlan?, path: StudyPath?): String {
    val percorso = path?.percorso?.label?.takeIf { it.isNotBlank() }?.displayCase()
        ?: if (path?.choiceAvailable == true) {
            stringResource(R.string.studyplan_path_facet)
        } else {
            stringResource(R.string.studyplan_path_single)
        }
    val piano = plan?.type?.label() ?: return percorso
    return "$percorso · $piano"
}

/**
 * Esse3 percorso descriptions arrive ALL CAPS ("PERCORSO COMUNE"); sentence-case them
 * for display but leave mixed-case ones (already human-authored) untouched.
 */
private fun String.displayCase(): String =
    if (any { it.isLowerCase() }) this
    else lowercase().capitalizeString()

@Composable
private fun StudyPlanType.label(): String = stringResource(
    when (this) {
        StudyPlanType.Standard -> R.string.studyplan_type_standard
        StudyPlanType.Individual -> R.string.studyplan_type_individual
        StudyPlanType.Unknown -> R.string.studyplan_type_generic
    },
)

@Composable
private fun yearSummary(courses: List<StudyPlanCourse>): String {
    val credits = courses.sumOf { it.credits.toDouble() }.toInt()
    return stringResource(R.string.studyplan_year_summary, courses.size, credits)
}

/**
 * Headerless year directory: one chevron row per academic year, rendered as a connected
 * segmented group. Tapping pushes the year's course page in the sheet pager.
 */
@Composable
private fun YearList(
    coursesByYear: Map<StudyYear, List<StudyPlanCourse>>,
    onYearClick: (StudyYear) -> Unit,
    bottomPadding: Dp,
    aboveFooter: Boolean,
    modifier: Modifier = Modifier,
) {
    val years = coursesByYear.entries.toList()

    LazyColumn(
        modifier = modifier
            .padding(horizontal = 16.dp)
            .sheetScrollClip(aboveFooter = aboveFooter),
        contentPadding = PaddingValues(bottom = bottomPadding),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        itemsIndexed(years, key = { _, (year, _) -> year.value }) { index, (year, courses) ->
            YearRow(
                year = year,
                subtitle = yearSummary(courses),
                isFirst = index == 0,
                isLast = index == years.lastIndex,
                onClick = { onYearClick(year) },
                modifier = Modifier.testTag(StudyPlanTestTags.yearRow(year.value)),
            )
        }
    }
}

/**
 * Same anatomy as the edifici rows: 28dp corners cap the group's ends, 6dp where rows
 * touch, a primary-container circle badge carrying the year number, emphasized title and
 * a chevron leading into the year's course page.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun YearRow(
    year: StudyYear,
    subtitle: String,
    isFirst: Boolean,
    isLast: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    Surface(
        onClick = { haptic.tap(); onClick() },
        modifier = modifier.fillMaxWidth(),
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = RoundedCornerShape(
            topStart = if (isFirst) 28.dp else 6.dp,
            topEnd = if (isFirst) 28.dp else 6.dp,
            bottomStart = if (isLast) 28.dp else 6.dp,
            bottomEnd = if (isLast) 28.dp else 6.dp,
        ),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(shape = CircleShape, color = scheme.primaryContainer) {
                Box(
                    modifier = Modifier.size(36.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    if (year == StudyYear.Unknown) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.MenuBook,
                            contentDescription = null,
                            tint = scheme.onPrimaryContainer,
                            modifier = Modifier.size(20.dp),
                        )
                    } else {
                        Text(
                            text = "${year.value}",
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.SemiBold,
                            color = scheme.onPrimaryContainer,
                        )
                    }
                }
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = year.label(),
                    style = MaterialTheme.typography.titleMediumEmphasized,
                )
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = scheme.onSurfaceVariant,
                )
            }
            Icon(
                imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
            )
        }
    }
}

/** Headerless course list for one year: the sheet's morphing header carries the year label. */
@Composable
private fun YearCoursesPage(
    courses: List<StudyPlanCourse>,
    modifier: Modifier = Modifier,
) {
    LazyColumn(
        modifier = modifier
            .padding(horizontal = 16.dp)
            .sheetScrollClip(),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        itemsIndexed(courses, key = { _, course -> course.id }) { index, course ->
            CourseTile(
                course = course,
                isFirst = index == 0,
                isLast = index == courses.lastIndex,
            )
        }
    }
}

@Composable
private fun CourseTile(course: StudyPlanCourse, isFirst: Boolean, isLast: Boolean) {
    val scheme = MaterialTheme.colorScheme
    val large = 20.dp
    val small = 4.dp
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = RoundedCornerShape(
            topStart = if (isFirst) large else small,
            topEnd = if (isFirst) large else small,
            bottomStart = if (isLast) large else small,
            bottomEnd = if (isLast) large else small,
        ),
    ) {
        Row(
            modifier = Modifier.padding(start = 12.dp, end = 14.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .background(scheme.primaryContainer, RoundedCornerShape(14.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "${course.credits.toInt()}",
                        color = scheme.onPrimaryContainer,
                        fontSize = 15.sp,
                        lineHeight = 16.sp,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                    )
                    Text(
                        text = stringResource(R.string.common_cfu),
                        color = scheme.onPrimaryContainer.copy(alpha = 0.75f),
                        fontSize = 8.sp,
                        lineHeight = 9.sp,
                        letterSpacing = 0.5.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                    )
                }
            }
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    text = course.name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                course.code?.takeIf { it.isNotBlank() }?.let {
                    Text(
                        text = it,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
private fun SheetError(cause: Throwable, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    SheetMessage(
        icon = Icons.Outlined.CloudOff,
        title = stringResource(R.string.common_load_failed),
        body = stringResource(cause.friendlyMessage()),
        action = {
            val haptic = rememberHapticManager()
            RetryButton(onClick = { haptic.tap(); onRetry() })
        },
        modifier = modifier,
    )
}

@Composable
private fun StudyYear.label(): String =
    if (this == StudyYear.Unknown) {
        stringResource(R.string.studyplan_year_other_activities)
    } else {
        stringResource(R.string.studyplan_year_label, value)
    }
