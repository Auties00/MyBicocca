package it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires

import it.attendance100.mybicocca.domain.model.account.AccountService
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.FactCheck
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.HourglassBottom
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.ButtonGroupDefaults
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialShapes
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.toShape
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.questionnaire.QuestionnaireActivity
import it.attendance100.mybicocca.domain.model.questionnaire.QuestionnaireActivityStatus
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.career.CareerInView
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.career.CareerPager
import it.attendance100.mybicocca.ui.component.career.CareerSwitch
import it.attendance100.mybicocca.ui.component.career.rememberCareerPagerState
import it.attendance100.mybicocca.ui.component.career.ClosedCareerMessage
import it.attendance100.mybicocca.ui.component.career.closedCareerSubtitle
import it.attendance100.mybicocca.ui.component.feedback.SavedDataNotice
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetOutcome
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetPager
import it.attendance100.mybicocca.ui.component.modal.SheetResultPage
import it.attendance100.mybicocca.ui.component.modal.fillSheetPage
import it.attendance100.mybicocca.ui.component.modal.fillSheetState
import it.attendance100.mybicocca.ui.component.modal.sheetBodyWeight
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.navigation.DisposableEffectOnPop
import it.attendance100.mybicocca.ui.component.modal.LocalSheetDismissControl
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.ext.displayName
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.ext.pending
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.subscreen.compilation.QuestionnaireCompilationPage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.subscreen.compilation.QuestionnaireCompilationViewModel
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.subscreen.compilation.compilationWizardHeader
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.subscreen.compilation.state.QuestionnaireCompilationEvent
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.subscreen.compilation.state.QuestionnaireCompilationRequest
import it.attendance100.mybicocca.ui.screen.registry.subscreen.questionnaires.subscreen.units.QuestionnaireUnitsPage
import it.attendance100.mybicocca.ui.theme.LocalDarkTheme
import kotlinx.coroutines.flow.collectLatest

/**
 * "Questionari" (VAL_DID course-evaluation surveys) as a single sheet entry, in the same
 * modal language as the percorso sheet: a [SheetPager] (pinned morphing header over a
 * multi-level body) — activity list, the activity's units, the compilation wizard, the
 * leave-without-sending and definitive-send confirms pushed over the wizard, and a
 * result page. The whole flow, including compiling a questionnaire, happens inside the
 * one sheet. ModalSceneStrategy owns the container; this keeps its own state machine.
 *
 * The ViewModel outlives the sheet (shell-scoped): re-opening shows the cached list
 * instantly while a background refresh is kicked, and closing the sheet (its entry leaving
 * the back stack) clears the selection so the next open never starts on a stale units /
 * compile page. The compilation target
 * is set when a unit's Compila is tapped and keys an entry-scoped wizard ViewModel, so a
 * new unit gets a fresh server session (Esse3 never resumes drafts); while the compiler
 * is up the header carries the wizard's per-step status. Mid-wizard a stray scrim tap
 * morphs onto the leave confirm via the scene's LocalSheetDismissControl — discarding
 * compiled answers silently is too destructive — and the sheet can't be swiped away,
 * while a result page is always freely dismissable. The leave confirm carries whether
 * the whole sheet should close after Esci; Esci discards the wizard's session so the
 * next open starts fresh.
 *
 * System back walks the pager up one level (predictively, header and body in lockstep)
 * before dismissing the sheet; the wizard
 * registers its own deeper handler (internal step-back + exit confirm) that wins while
 * enabled, and the header's back routes through the back dispatcher so it shares the
 * exact system-back semantics. A confirmed submission shows a success result page and
 * refreshes both the list and the open activity's units so the row shows "Compilato";
 * submission failures land on an error result page. MissingAnswers events are no-ops
 * here — Avanti is disabled until the page's mandatory questions are answered, and
 * Conferma until the whole questionnaire is complete.
 */
@Composable
fun QuestionnairesPage(
    viewModel: QuestionnairesViewModel,
) {
    val strQuestionnaireErrorTitle = stringResource(R.string.questionnaire_error_title)
    val strQuestionnaireSuccessMessage = stringResource(R.string.questionnaire_success_message)

    val data by viewModel.activities.collectAsStateWithLifecycle()
    val activitiesByCareer by viewModel.activitiesByCareer.collectAsStateWithLifecycle()
    val statusByCareer by viewModel.statusByCareer.collectAsStateWithLifecycle()
    val selectedActivity by viewModel.selectedActivity.collectAsStateWithLifecycle()
    val activityDetail by viewModel.activityDetail.collectAsStateWithLifecycle()
    val detailStatus by viewModel.detailStatus.collectAsStateWithLifecycle()
    val view by viewModel.careers.collectAsStateWithLifecycle()
    val todo by viewModel.todo.collectAsStateWithLifecycle()
    val pendingActivityChoiceId by viewModel.pendingActivityChoiceId.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) { viewModel.refresh() }

    val activities = data.valueOrNull()
    val loaded = data is Loadable.Loaded
    val pendingCount = activities.orEmpty().count { it.status.pending }
    val activity = selectedActivity

    var compileRequest by remember { mutableStateOf<QuestionnaireCompilationRequest?>(null) }
    LoadAfterSignIn(AccountService.ESSE3, unsent = compileRequest != null) { viewModel.refresh() }
    var pendingConfirm by remember { mutableStateOf<ConfirmIntent?>(null) }
    var outcome by remember { mutableStateOf<SheetOutcome?>(null) }

    @Suppress("DEPRECATION") val compileViewModel = compileRequest?.let { request ->
        hiltViewModel<QuestionnaireCompilationViewModel, QuestionnaireCompilationViewModel.Factory>(
            key = "questionnaire_compile_${request.activityChoiceId}_${request.questionnaireId}_${request.tags}",
            creationCallback = { factory: QuestionnaireCompilationViewModel.Factory ->
                factory.create(request)
            },
        )
    }
    val compileHeader = compileViewModel?.let { compilationWizardHeader(it) }

    val control = LocalSheetDismissControl.current
    DisposableEffectOnPop {
        viewModel.clearPendingActivity()
        viewModel.dismissActivity()
    }

    LaunchedEffect(pendingActivityChoiceId, data, activitiesByCareer, statusByCareer, view) {
        val targetId = pendingActivityChoiceId ?: return@LaunchedEffect
        val inCurrent = activities?.firstOrNull { it.activityChoiceId == targetId }
        if (inCurrent != null) {
            pendingConfirm = null
            compileRequest = null
            outcome = null
            viewModel.openActivity(inCurrent)
            viewModel.clearPendingActivity()
            return@LaunchedEffect
        }
        val otherEntry = activitiesByCareer.entries.firstOrNull { (_, loadable) ->
            loadable.valueOrNull()?.any { it.activityChoiceId == targetId } == true
        }
        if (otherEntry != null) {
            if (view?.id != otherEntry.key) {
                viewModel.showCareer(otherEntry.key)
            }
            return@LaunchedEffect
        }
        val currentDone = data is Loadable.Loaded ||
            (view?.id?.let { statusByCareer[it] is SyncStatus.Failed } == true)
        val openDone = view?.openCareers.orEmpty().all { career ->
            activitiesByCareer[career.id] is Loadable.Loaded || statusByCareer[career.id] is SyncStatus.Failed
        }
        if (currentDone && openDone) {
            viewModel.clearPendingActivity()
        }
    }
    val resetAndDismiss = { control?.dismiss() }

    // Each layer sits over the one below it, which is where a back step from it lands.
    val browsePage = if (activity != null) QPage.Units else QPage.Root
    val compilePage = if (compileRequest != null) QPage.Compile else browsePage
    val flowPage = when (pendingConfirm) {
        ConfirmIntent.Send -> QPage.ConfirmSend
        null -> compilePage
        else -> QPage.ConfirmExit
    }
    val page = if (outcome != null) QPage.Result else flowPage

    val compiling = rememberUpdatedState(compileRequest != null)
    val onConfirmDismiss = remember {
        {
            if (compiling.value) {
                pendingConfirm = ConfirmIntent.LeaveAndDismiss
                false
            } else {
                true
            }
        }
    }
    SideEffect {
        control?.gesturesEnabled = compileRequest == null || outcome != null
        control?.confirmDismiss = if (outcome != null) ({ true }) else onConfirmDismiss
    }

    run {
        LaunchedEffect(compileViewModel) {
            compileViewModel?.events?.collectLatest { event ->
                when (event) {
                    QuestionnaireCompilationEvent.Confirmed -> {
                        pendingConfirm = null
                        compileRequest = null
                        outcome =
                            SheetOutcome.Success(strQuestionnaireSuccessMessage)
                        viewModel.refresh()
                        viewModel.retryDetail()
                    }

                    QuestionnaireCompilationEvent.MissingAnswers -> Unit

                    is QuestionnaireCompilationEvent.Failed ->
                        outcome = SheetOutcome.Error(
                            strQuestionnaireErrorTitle,
                            event.cause
                        )
                }
            }
        }

        val backDispatcher = LocalOnBackPressedDispatcherOwner.current?.onBackPressedDispatcher

        val unitsSubtitle = activityDetail.valueOrNull()?.let { detail ->
            detail.questionnaireName?.takeIf { it.isNotBlank() }
                ?: stringResource(R.string.questionnaire_units_subtitle)
        }
        // While the units or the wizard slide out their state is already cleared; keep their
        // headers readable. The activity and its subtitle are held as one (the subtitle is null
        // while the units load).
        val shownUnits = rememberLastNonNull(activity?.let { it to unitsSubtitle })
        val shownActivity = shownUnits?.first
        val shownUnitsSubtitle = shownUnits?.second
        val shownCompileHeader = rememberLastNonNull(compileHeader)

        SheetPager(
            page = page,
            depth = { it.depth },
            backTo = when (page) {
                QPage.Result -> flowPage
                QPage.ConfirmSend, QPage.ConfirmExit -> compilePage
                QPage.Compile -> browsePage
                QPage.Units -> QPage.Root
                QPage.Root -> null
            },
            onBack = {
                when {
                    outcome != null -> outcome = null
                    pendingConfirm != null -> pendingConfirm = null
                    compileRequest != null -> {
                        compileViewModel?.reset()
                        compileRequest = null
                    }

                    else -> viewModel.dismissActivity()
                }
            },
            modifier = Modifier.testTag(QuestionnairesTestTags.ROOT),
            key = { it.name },
            header = { target ->
                SheetHeaderSpec(
                    title = when (target) {
                        QPage.Root -> stringResource(R.string.questionnaire_root_title)
                        QPage.Units -> shownActivity?.displayName
                            ?: stringResource(R.string.questionnaire_root_title)

                        QPage.Compile -> shownCompileHeader?.title
                            ?: stringResource(R.string.questionnaire_compile_title)

                        QPage.ConfirmExit -> stringResource(R.string.questionnaire_confirm_exit_title)
                        QPage.ConfirmSend -> stringResource(R.string.questionnaire_confirm_send_title)
                        QPage.Result -> stringResource(R.string.questionnaire_result_title)
                    },
                    subtitle = when (target) {
                        QPage.Root -> if (loaded && view?.isClosed == true) {
                            AnnotatedString(closedCareerSubtitle())
                        } else {
                            rootSubtitle(loaded, pendingCount)
                        }
                        QPage.Units -> shownUnitsSubtitle?.let(::AnnotatedString)
                        QPage.Compile -> shownCompileHeader?.subtitle
                        QPage.ConfirmExit, QPage.ConfirmSend -> shownCompileHeader?.title?.let(::AnnotatedString)
                        QPage.Result -> AnnotatedString(
                            shownActivity?.displayName ?: stringResource(R.string.questionnaire_root_title),
                        )
                    },
                    showBack = target != QPage.Result,
                    // The arrow goes through the dispatcher so the wizard's own handler (step back,
                    // exit confirm) gets it first, exactly like system back.
                    onBack = if (target == QPage.Compile) ({ backDispatcher?.onBackPressed() }) else null,
                )
            },
        ) { target ->
            when (target) {
                QPage.Root -> ActivitiesPage(
                    activities = activitiesByCareer,
                    statuses = statusByCareer,
                    onRetry = viewModel::refresh,
                    onOpenActivity = viewModel::openActivity,
                    view = view,
                    todo = todo,
                    onShowCareer = viewModel::showCareer,
                )

                QPage.Units -> Box(
                    modifier = Modifier
                        .fillSheetPage()
                        .testTag(QuestionnairesTestTags.UNITS_PAGE),
                ) {
                    val activityName = activity?.displayName.orEmpty()
                    QuestionnaireUnitsPage(
                        detail = activityDetail,
                        detailStatus = detailStatus,
                        compileEnabled = view?.isClosed == false,
                        onCompileUnit = { detail, unit ->
                            val questionnaireId = detail.questionnaireId
                            val questionnaireConfigId = detail.questionnaireConfigId
                            val careerId = view?.takeIf { !it.isClosed }?.id
                            if (questionnaireId != null && questionnaireConfigId != null && careerId != null) {
                                compileRequest = QuestionnaireCompilationRequest(
                                    careerId = careerId,
                                    activityChoiceId = detail.activityChoiceId,
                                    questionnaireId = questionnaireId,
                                    questionnaireConfigId = questionnaireConfigId,
                                    anonymous = detail.anonymous,
                                    tags = unit.tags,
                                    activityName = activityName,
                                    lecturerName = unit.lecturerName,
                                    partitionName = unit.partitionName,
                                )
                            }
                        },
                        onRetry = viewModel::retryDetail,
                    )
                }

                QPage.Compile -> compileViewModel?.let { compileVm ->
                    QuestionnaireCompilationPage(
                        viewModel = compileVm,
                        onExitAttempt = { pendingConfirm = ConfirmIntent.Leave },
                        onConfirmAttempt = { pendingConfirm = ConfirmIntent.Send },
                    )
                }

                QPage.ConfirmExit -> ConfirmPage(
                    body = stringResource(R.string.questionnaire_confirm_exit_body),
                    confirmLabel = stringResource(R.string.questionnaire_confirm_exit_action),
                    onContinue = { pendingConfirm = null },
                    onConfirm = {
                        val intent = pendingConfirm
                        pendingConfirm = null
                        compileViewModel?.reset()
                        compileRequest = null
                        if (intent == ConfirmIntent.LeaveAndDismiss) resetAndDismiss()
                    },
                )

                QPage.ConfirmSend -> ConfirmPage(
                    body = stringResource(R.string.questionnaire_confirm_send_body),
                    confirmLabel = stringResource(R.string.questionnaire_confirm_send_action),
                    onContinue = { pendingConfirm = null },
                    onConfirm = { compileViewModel?.confirm() },
                )

                QPage.Result -> outcome?.let { current ->
                    SheetResultPage(outcome = current, onDismiss = { outcome = null })
                }
            }
        }
    }
}

/** Pages of the questionnaires sheet's state machine; [depth] drives the pager's slide direction. */
private enum class QPage(val depth: Int) {
    Root(0),
    Units(1),
    Compile(2),
    ConfirmExit(3),
    ConfirmSend(3),
    Result(4),
}

/** What the user was doing when a confirm page interrupted them. */
private enum class ConfirmIntent { Leave, LeaveAndDismiss, Send }

@Composable
private fun rootSubtitle(loaded: Boolean, pendingCount: Int): AnnotatedString? = when {
    !loaded -> null
    pendingCount == 0 -> AnnotatedString(stringResource(R.string.questionnaire_no_pending))
    else -> AnnotatedString(
        pluralStringResource(
            R.plurals.questionnaire_pending_count,
            pendingCount,
            pendingCount
        )
    )
}

/**
 * Confirm page in the sheet's own language: body copy and the connected action pair —
 * Continua leads wide on the brand fill, the confirm action trails smaller and tonal.
 * Used for both the leave-without-sending and the definitive-send confirmations.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun ConfirmPage(
    body: String,
    confirmLabel: String,
    onContinue: () -> Unit,
    onConfirm: () -> Unit,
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
                text = body,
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
                onClick = { haptic.tap(); onConfirm() },
                modifier = Modifier
                    .weight(1f)
                    .height(56.dp),
                shape = ButtonGroupDefaults.connectedLeadingButtonShape,
                colors = ButtonDefaults.filledTonalButtonColors(
                    containerColor = scheme.surfaceContainerHighest,
                    contentColor = scheme.onSurface,
                ),
            ) {
                Text(confirmLabel, fontWeight = FontWeight.SemiBold)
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
                Text(
                    stringResource(R.string.questionnaire_confirm_continue),
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
    }
}

/**
 * Root body: one page per career, swiped through or picked in the career switch below.
 */
@Composable
private fun ActivitiesPage(
    activities: Map<CareerId, Loadable<List<QuestionnaireActivity>>>,
    statuses: Map<CareerId, SyncStatus>,
    onRetry: () -> Unit,
    onOpenActivity: (QuestionnaireActivity) -> Unit,
    view: CareerInView?,
    todo: Map<CareerId, Int>,
    onShowCareer: (CareerId) -> Unit,
) {
    Column(
        modifier = Modifier.fillSheetPage(),
    ) {
        SavedDataNotice(SavedData.QUESTIONNAIRES)
        if (view == null) {
            CareerActivities(loaded = false, activities = null, syncStatus = SyncStatus.Idle, onRetry = onRetry, onOpenActivity = onOpenActivity, view = null)
        } else {
            val pager = rememberCareerPagerState(view, onShowCareer)
            CareerPager(pager, modifier = Modifier.sheetBodyWeight(this).fillMaxWidth()) { page ->
                val loadable = activities[page.id] ?: Loadable.NotYetLoaded
                CareerActivities(
                    loaded = loadable is Loadable.Loaded,
                    activities = loadable.valueOrNull(),
                    syncStatus = statuses[page.id] ?: SyncStatus.Idle,
                    onRetry = onRetry,
                    onOpenActivity = onOpenActivity,
                    view = page,
                )
            }
            if (view.several) {
                CareerSwitch(
                    state = pager,
                    todo = todo,
                    modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp),
                )
            }
        }
    }
}

/**
 * One career's page: an error message with retry when the first load failed, a loading indicator
 * (held for a minimum beat so quick fetches don't flash it), an empty message when no course
 * evaluation is open, and otherwise the activity list. A closed career lists only what it sent,
 * and shows its closed state when that is nothing.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun CareerActivities(
    loaded: Boolean,
    activities: List<QuestionnaireActivity>?,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onOpenActivity: (QuestionnaireActivity) -> Unit,
    view: CareerInView?,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = !loaded)
    val settled = loaded && !showLoading

    Column(Modifier.fillSheetPage()) {
        // A closed career keeps the questionnaires it sent; those left to fill in can't be sent.
        val shown = if (view?.isClosed == true) {
            activities?.filter { it.status == QuestionnaireActivityStatus.Completed }
        } else {
            activities
        }
        when {
            failure != null && activities.isNullOrEmpty() -> {
                val haptic = rememberHapticManager()
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.common_error_title),
                    body = stringResource(failure.cause.friendlyMessage()),
                    action = { RetryButton(onClick = { haptic.tap(); onRetry() }) },
                    modifier = Modifier
                        .fillSheetState()
                        .testTag(QuestionnairesTestTags.ROOT_ERROR),
                )
            }

            !settled -> SheetLoadingIndicator(
                label = stringResource(R.string.questionnaire_loading),
                modifier = Modifier
                    .fillSheetState()
                    .testTag(QuestionnairesTestTags.ROOT_LOADING),
            )

            shown.isNullOrEmpty() && view?.isClosed == true -> ClosedCareerMessage(
                view = view,
                icon = Icons.AutoMirrored.Outlined.FactCheck,
                body = stringResource(R.string.questionnaires_closed),
                modifier = Modifier
                    .fillSheetState()
                    .testTag(QuestionnairesTestTags.ROOT_EMPTY),
            )

            shown.isNullOrEmpty() -> SheetMessage(
                icon = Icons.AutoMirrored.Outlined.FactCheck,
                title = stringResource(R.string.questionnaire_no_activities),
                body = stringResource(R.string.questionnaire_no_activities_body),
                modifier = Modifier
                    .fillSheetState()
                    .testTag(QuestionnairesTestTags.ROOT_EMPTY),
            )

            else -> ActivityList(activities = shown, onOpenActivity = onOpenActivity)
        }
    }
}

/**
 * One connected stack, pending first and completed after: the status glyphs alone tell
 * the groups apart, with no section header tiles.
 */
@Composable
private fun ActivityList(
    activities: List<QuestionnaireActivity>,
    onOpenActivity: (QuestionnaireActivity) -> Unit,
) {
    val ordered = remember(activities) {
        activities.sortedBy { it.status == QuestionnaireActivityStatus.Completed }
    }
    LazyColumn(
        modifier = Modifier
            .fillSheetPage()
            .padding(horizontal = 16.dp)
            .sheetScrollClip()
            .testTag(QuestionnairesTestTags.ACTIVITY_LIST),
        contentPadding = PaddingValues(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        itemsIndexed(
            items = ordered,
            key = { _, activity -> activity.activityChoiceId },
        ) { index, activity ->
            val large = 20.dp
            val small = 4.dp
            QuestionnaireActivityRow(
                activity = activity,
                shape = RoundedCornerShape(
                    topStart = if (index == 0) large else small,
                    topEnd = if (index == 0) large else small,
                    bottomStart = if (index == ordered.lastIndex) large else small,
                    bottomEnd = if (index == ordered.lastIndex) large else small,
                ),
                onClick = { onOpenActivity(activity) },
                modifier = Modifier.testTag(QuestionnairesTestTags.activity(activity.activityChoiceId)),
            )
        }
    }
}

/**
 * One activity as a connected segment row: a status glyph chip (an expressive shape and
 * icon per status, on its status accent), the activity name with its code as caption,
 * and a trailing chevron into the units page.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun QuestionnaireActivityRow(
    activity: QuestionnaireActivity,
    shape: Shape,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val accent = when (activity.status) {
        QuestionnaireActivityStatus.ToCompile -> scheme.primaryContainer to scheme.onPrimaryContainer
        QuestionnaireActivityStatus.PartiallyCompleted -> scheme.tertiaryContainer to scheme.onTertiaryContainer
        QuestionnaireActivityStatus.Completed -> scheme.surfaceContainerHighest to scheme.onSurfaceVariant
        QuestionnaireActivityStatus.ConfigurationError -> scheme.errorContainer to scheme.onErrorContainer
    }

    Surface(
        onClick = {
            onClick()
            haptic.tap()
        },
        shape = shape,
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        modifier = modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier.padding(start = 12.dp, end = 14.dp, top = 12.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(activity.status.glyphShape())
                    .background(accent.first),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = activity.status.glyphIcon(),
                    contentDescription = null,
                    tint = accent.second,
                    modifier = Modifier.size(22.dp),
                )
            }
            Spacer(Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = activity.displayName,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = scheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                activity.activityCode?.takeIf { it.isNotBlank() }?.let { code ->
                    Text(
                        text = code,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.width(10.dp))
            Icon(
                imageVector = Icons.Rounded.ChevronRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant.copy(alpha = 0.7f),
                modifier = Modifier.size(22.dp),
            )
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun QuestionnaireActivityStatus.glyphShape(): Shape = when (this) {
    QuestionnaireActivityStatus.ToCompile -> MaterialShapes.Cookie6Sided.toShape()
    QuestionnaireActivityStatus.PartiallyCompleted -> MaterialShapes.Clover4Leaf.toShape()
    QuestionnaireActivityStatus.Completed -> MaterialShapes.Circle.toShape()
    QuestionnaireActivityStatus.ConfigurationError -> MaterialShapes.Square.toShape()
}

private fun QuestionnaireActivityStatus.glyphIcon(): ImageVector = when (this) {
    QuestionnaireActivityStatus.ToCompile -> Icons.Rounded.EditNote
    QuestionnaireActivityStatus.PartiallyCompleted -> Icons.Rounded.HourglassBottom
    QuestionnaireActivityStatus.Completed -> Icons.Rounded.Check
    QuestionnaireActivityStatus.ConfigurationError -> Icons.Rounded.ErrorOutline
}
