package it.attendance100.mybicocca.ui.screen.search

import androidx.compose.animation.animateColorAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Assignment
import androidx.compose.material.icons.outlined.Apartment
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.Book
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Coffee
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.EventBusy
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.material.icons.outlined.FileOpen
import androidx.compose.material.icons.outlined.History
import androidx.compose.material.icons.outlined.HistoryEdu
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.Group
import androidx.compose.material.icons.outlined.MeetingRoom
import androidx.compose.material.icons.outlined.Notifications
import androidx.compose.material.icons.outlined.Palette
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.PictureAsPdf
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.School
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.SystemUpdate
import androidx.compose.material.icons.outlined.Timeline
import androidx.compose.material.icons.outlined.Timer
import androidx.compose.material.icons.outlined.Today
import androidx.compose.material.icons.outlined.Translate
import androidx.compose.material.icons.outlined.Vibration
import androidx.compose.material.icons.outlined.WorkspacePremium
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshState
import androidx.compose.material3.pulltorefresh.pullToRefresh
import androidx.compose.material3.pulltorefresh.rememberPullToRefreshState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.os.selectAppLanguage
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.domain.model.career.CareerId
import it.attendance100.mybicocca.domain.model.search.RelativeDay
import it.attendance100.mybicocca.domain.model.search.SearchAction
import it.attendance100.mybicocca.domain.model.search.SearchDestination
import it.attendance100.mybicocca.domain.model.search.SearchResult
import it.attendance100.mybicocca.domain.model.search.SearchResultCategory
import it.attendance100.mybicocca.domain.model.settings.BadgeCardTheme
import it.attendance100.mybicocca.ui.component.bar.fadeThroughExpanded
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.screen.search.component.DictationDialog
import it.attendance100.mybicocca.ui.screen.search.component.SearchHistoryRow
import it.attendance100.mybicocca.ui.screen.search.component.SearchResultRow
import it.attendance100.mybicocca.ui.screen.search.component.TopHitCard
import it.attendance100.mybicocca.ui.theme.accentText
import java.time.format.DateTimeFormatter
import java.util.Locale

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SearchOverlay(
    viewModel: SearchViewModel,
    progress: Float,
    subPageProgress: Float,
    topInset: Dp,
    onOpenResult: (SearchResult) -> Unit,
    modifier: Modifier = Modifier,
    onPromptInteractiveToggle: (SearchResult) -> Unit = onOpenResult,
    studentBadgeSlot: (@Composable (CareerId, BadgeCardTheme, it.attendance100.mybicocca.domain.model.search.BadgeField?) -> Unit)? = null,
    themePreviewSlot: (@Composable (it.attendance100.mybicocca.domain.model.settings.AppTheme, Boolean) -> Unit)? = null,
) {
    val query by viewModel.query.collectAsStateWithLifecycle()
    val results by viewModel.displayResults.collectAsStateWithLifecycle()
    val history by viewModel.history.collectAsStateWithLifecycle()
    val dictating by viewModel.dictating.collectAsStateWithLifecycle()
    val soundLevel by viewModel.soundLevel.collectAsStateWithLifecycle()

    DictationDialog(
        visible = dictating,
        transcript = query,
        soundLevel = soundLevel,
        onFinish = viewModel::stopDictation,
    )

    val keyboard = LocalSoftwareKeyboardController.current
    val context = LocalContext.current
    val openOrApply: (SearchResult) -> Unit = { result ->
        when {
            result is SearchResult.LanguageChoice -> selectAppLanguage(context, result.languageTag)
            !viewModel.handleInPlaceResult(result) -> onOpenResult(result)
        }
    }
    val listState = rememberLazyListState()
    LaunchedEffect(listState) {
        snapshotFlow { listState.isScrollInProgress }
            .collect { scrolling -> if (scrolling) keyboard?.hide() }
    }
    LaunchedEffect(listState) {
        snapshotFlow { listState.firstVisibleItemIndex to listState.firstVisibleItemScrollOffset }
            .collect { (index, offset) -> viewModel.reportScroll(index, offset) }
    }
    val restoreScroll by viewModel.restoreScroll.collectAsStateWithLifecycle()
    LaunchedEffect(restoreScroll, results.isNotEmpty()) {
        val (index, offset) = restoreScroll ?: return@LaunchedEffect
        if (results.isEmpty()) return@LaunchedEffect
        listState.scrollToItem(index, offset)
        viewModel.consumeRestoreScroll()
    }
    var wasDictating by remember { mutableStateOf(false) }
    LaunchedEffect(dictating) {
        if (wasDictating && !dictating) keyboard?.show()
        wasDictating = dictating
    }

    val scheme = MaterialTheme.colorScheme
    val pullState = rememberPullToRefreshState()
    Box(
        modifier = modifier
            .testTag(SearchOverlayTestTags.ROOT)
            .fillMaxSize()
            .graphicsLayer {
                alpha = fadeThroughExpanded(progress) * (1f - subPageProgress)
                if (alpha == 0f) translationY = size.height
                transformOrigin = TransformOrigin(0.5f, 0f)
                val scale = 0.96f + 0.04f * progress
                scaleX = scale
                scaleY = scale
            }
            .background(scheme.surface)
            .clickable(
                indication = null,
                interactionSource = remember { MutableInteractionSource() },
            ) {},
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(top = topInset),
        ) {
            HorizontalDivider(color = scheme.outlineVariant)

            val keyboardOpen = WindowInsets.ime.asPaddingValues().calculateBottomPadding() > 0.dp
            val listTag = if (query.isBlank()) {
                SearchOverlayTestTags.HISTORY_LIST
            } else {
                SearchOverlayTestTags.RESULTS_LIST
            }
            LazyColumn(
                state = listState,
                modifier = Modifier
                    .testTag(listTag)
                    .fillMaxSize()
                    .imePadding()
                    .pullToRefresh(
                        isRefreshing = false,
                        state = pullState,
                        enabled = query.isBlank() && history.isNotEmpty() && !keyboardOpen,
                        onRefresh = viewModel::clearHistory,
                    ),
                contentPadding = PaddingValues(
                    start = 16.dp,
                    end = 16.dp,
                    top = if (query.isNotBlank() && results.isNotEmpty()) 24.dp else 8.dp,
                    bottom = 24.dp,
                ),
            ) {
                if (query.isBlank()) {
                    if (history.isNotEmpty()) {
                        items(
                            count = history.size,
                            key = { "history-${history[it].query}" },
                        ) { index ->
                            val entry = history[index]
                            SearchHistoryRow(
                                query = entry.query,
                                shape = groupItemShape(index, history.size),
                                onClick = {
                                    viewModel.setQuery(entry.query)
                                    viewModel.submit()
                                },
                                onInsert = {
                                    viewModel.setQuery(entry.query)
                                    keyboard?.show()
                                },
                                onRemove = { viewModel.removeFromHistory(entry.query) },
                                modifier = Modifier
                                    .testTag(SearchOverlayTestTags.historyItem(entry.query))
                                    .animateItem()
                                    .padding(top = if (index == 0) 8.dp else GroupGap),
                            )
                        }
                    } else {
                        item(key = "history-empty") {
                            Box(
                                Modifier
                                    .testTag(SearchOverlayTestTags.HISTORY_EMPTY)
                                    .fillParentMaxSize(),
                            ) {
                                EmptyState(
                                    icon = Icons.Outlined.History,
                                    title = stringResource(R.string.search_no_recent_title),
                                    body = stringResource(R.string.search_no_recent_body),
                                )
                            }
                        }
                    }
                } else {
                    if (results.isEmpty()) {
                        item(key = "no-results") {
                            Box(
                                Modifier
                                    .testTag(SearchOverlayTestTags.NO_RESULTS)
                                    .fillParentMaxSize(),
                            ) {
                                EmptyState(
                                    icon = Icons.Outlined.SearchOff,
                                    title = stringResource(R.string.common_no_results),
                                    body = stringResource(R.string.search_no_results_for, query),
                                )
                            }
                        }
                    } else {
                        val topHit = results.firstOrNull()?.takeIf { best ->
                            best.score >= TopHitMinScore && (
                                results.getOrNull(1)
                                    ?.let { best.score - it.score >= TopHitMargin } != false
                                )
                        }
                        if (topHit != null) {
                            item(key = "top-hit") {
                                TopHitCard(
                                    icon = topHit.icon(),
                                    title = topHit.displayTitle(),
                                    subtitle = topHit.displaySubtitle(),
                                    query = query,
                                    onClick = { openOrApply(topHit) },
                                    preview = topHit.preview,
                                    wholeRowToggle = topHit.isWholeRowToggle(),
                                    onTogglePreference = viewModel::togglePreference,
                                    onPromptInteractiveToggle = { onPromptInteractiveToggle(topHit) },
                                    studentBadgeSlot = studentBadgeSlot,
                                    themePreviewSlot = themePreviewSlot,
                                    modifier = Modifier.testTag(SearchOverlayTestTags.TOP_HIT),
                                )
                            }
                        }

                        // Smart Density Gating for Tier-3 cards: expand full-width below-text cards
                        // for top-ranked results when the query is reasonably focused.
                        val topThreeKeys = results.take(3).mapTo(HashSet()) { it.key }
                        val focusedQuery = results.size <= 6 || query.trim().length >= 4

                        val grouped = results
                            .filterNot { topHit != null && it.key == topHit.key }
                            .groupBy { it.category }
                            .entries
                            .sortedBy { it.key.priority }
                        grouped.forEachIndexed { groupIndex, (category, rows) ->
                            item(key = "header-${category.name}") {
                                SectionLabel(
                                    text = category.label(),
                                    modifier = Modifier.padding(
                                        start = 4.dp,
                                        top = if (groupIndex == 0 && topHit == null) 0.dp else 20.dp,
                                        bottom = 8.dp,
                                    ),
                                )
                            }
                            items(
                                count = rows.size,
                                key = { "result-${category.name}-${rows[it].key}" },
                            ) { index ->
                                val result = rows[index]
                                // Previews that are the row's content, not a decoration, always show.
                                val expandTier3 = (focusedQuery && result.key in topThreeKeys) ||
                                    result.preview is it.attendance100.mybicocca.domain.model.search.SearchPreview.StaffContactCard ||
                                    result.preview is it.attendance100.mybicocca.domain.model.search.SearchPreview.SupportCodeCard ||
                                    result.preview is it.attendance100.mybicocca.domain.model.search.SearchPreview.BadgeFieldCard ||
                                    result.preview is it.attendance100.mybicocca.domain.model.search.SearchPreview.MensaOrderCard
                                SearchResultRow(
                                    icon = result.icon(),
                                    title = result.displayTitle(),
                                    subtitle = result.displaySubtitle(),
                                    query = query,
                                    shape = groupItemShape(index, rows.size),
                                    onClick = { openOrApply(result) },
                                    accent = result.isDirectActionRow(),
                                    isDirectAction = result.isDirectActionRow(),
                                    preview = result.preview,
                                    expandTier3 = expandTier3,
                                    wholeRowToggle = result.isWholeRowToggle(),
                                    onTogglePreference = viewModel::togglePreference,
                                    onPromptInteractiveToggle = { onPromptInteractiveToggle(result) },
                                    studentBadgeSlot = studentBadgeSlot,
                                    themePreviewSlot = themePreviewSlot,
                                    modifier = Modifier
                                        .testTag(SearchOverlayTestTags.resultItem(result.key))
                                        .padding(top = if (index == 0) 0.dp else GroupGap),
                                )
                            }
                        }
                    }
                }
            }
        }
        HistoryClearIndicator(
            state = pullState,
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = topInset),
        )
    }
}

@Composable
private fun SectionLabel(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.accentText(),
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HistoryClearIndicator(
    state: PullToRefreshState,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val armed = state.distanceFraction >= 1f
    val container by animateColorAsState(
        targetValue = if (armed) scheme.error else scheme.errorContainer,
        label = "history-clear-container",
    )
    val content by animateColorAsState(
        targetValue = if (armed) scheme.onError else scheme.onErrorContainer,
        label = "history-clear-content",
    )
    Box(
        modifier = modifier
            .graphicsLayer {
                val f = state.distanceFraction
                alpha = f.coerceIn(0f, 1f)
                val travel = size.height + 24.dp.toPx()
                translationY =
                    -size.height + travel * (f.coerceAtMost(1f) + (f - 1f).coerceAtLeast(0f) * 0.5f)
                val scale = 0.7f + 0.3f * f.coerceAtMost(1f)
                scaleX = scale
                scaleY = scale
            }
            .size(44.dp)
            .background(container, CircleShape),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            imageVector = Icons.Outlined.Delete,
            contentDescription = null,
            tint = content,
            modifier = Modifier.size(22.dp),
        )
    }
}

private val GroupOuterCorner = 20.dp
private val GroupInnerCorner = 5.dp
private val GroupGap = 2.dp

private fun groupItemShape(index: Int, count: Int): Shape {
    val top = if (index == 0) GroupOuterCorner else GroupInnerCorner
    val bottom = if (index == count - 1) GroupOuterCorner else GroupInnerCorner
    return RoundedCornerShape(topStart = top, topEnd = top, bottomStart = bottom, bottomEnd = bottom)
}

@Composable
private fun SearchResultCategory.label(): String = stringResource(
    when (this) {
        SearchResultCategory.Action -> R.string.search_category_actions
        SearchResultCategory.Destination -> R.string.search_category_pages
        SearchResultCategory.Course -> R.string.search_category_courses
        SearchResultCategory.Assignment -> R.string.search_category_assignments
        SearchResultCategory.Quiz -> R.string.search_category_quizzes
        SearchResultCategory.CalendarEvent -> R.string.search_category_calendar
        SearchResultCategory.Place -> R.string.search_category_places
        SearchResultCategory.TranscriptEntry -> R.string.search_category_career
    },
)

private fun SearchResult.icon(): ImageVector = when (this) {
    is SearchResult.Action -> when (action) {
        SearchAction.CopyMatricola,
        SearchAction.CopyInstitutionalEmail,
        SearchAction.CopyFiscalCode -> Icons.Outlined.ContentCopy

        SearchAction.ChangeTheme,
        SearchAction.ToggleDarkMode -> Icons.Outlined.Palette
        SearchAction.CheckAppUpdates -> Icons.Outlined.SystemUpdate
        SearchAction.OrderCanteen,
        SearchAction.MensaAllergens,
        SearchAction.MensaFavourites,
        SearchAction.MensaActiveOrders -> Icons.Outlined.Restaurant
        SearchAction.ReserveLibrarySeat,
        SearchAction.VerifyLibraryPresence -> Icons.Outlined.Book
        SearchAction.PayTaxes -> Icons.Outlined.Payments
        SearchAction.EmulateNfcKeyFob,
        SearchAction.ScanDispenserQr,
        SearchAction.TopUpCoffeecApp,
        SearchAction.LinkCoffeecAppTag,
        SearchAction.CoffeecAppCards -> Icons.Outlined.Coffee
        SearchAction.CalendarViewDay,
        SearchAction.CalendarViewWeek,
        SearchAction.CalendarViewMonth,
        SearchAction.CalendarJumpToday,
        SearchAction.ScanCalendarQr,
        SearchAction.ShareCalendar -> Icons.Outlined.CalendarMonth
        SearchAction.LockAppNow -> Icons.Outlined.Lock
        SearchAction.PdfDarkMode,
        SearchAction.PdfScrollDirection -> Icons.Outlined.PictureAsPdf
        else -> Icons.Outlined.Bolt
    }

    is SearchResult.Destination -> destination.icon()
    is SearchResult.Course -> Icons.Outlined.School
    // Course material leads with the e-learning hat; its preview carries the kind on the right.
    is SearchResult.CourseResource,
    is SearchResult.SyllabusPassage,
    is SearchResult.ForumThread,
    is SearchResult.Assignment,
    is SearchResult.Quiz,
    is SearchResult.VideoLecture -> Icons.Outlined.School

    is SearchResult.CourseStaff -> Icons.Outlined.Person
    is SearchResult.CalendarEntry ->
        if (isExam) Icons.Outlined.HistoryEdu else Icons.Outlined.CalendarMonth

    is SearchResult.CalendarDay -> Icons.Outlined.Today
    is SearchResult.Building -> Icons.Outlined.Apartment
    is SearchResult.Room -> Icons.Outlined.MeetingRoom
    is SearchResult.TranscriptEntry -> Icons.Outlined.WorkspacePremium
    is SearchResult.CanteenDish,
    is SearchResult.MensaVenue -> Icons.Outlined.Restaurant
    is SearchResult.LibraryItem,
    is SearchResult.LibraryBooking -> Icons.Outlined.Book
    is SearchResult.TaxItem -> Icons.Outlined.Payments
    is SearchResult.ExamOutcome,
    is SearchResult.CourseGrade,
    is SearchResult.CourseBadge -> Icons.Outlined.WorkspacePremium
    is SearchResult.BookedExamItem,
    is SearchResult.BookableExamItem -> Icons.Outlined.HistoryEdu
    is SearchResult.AppointmentItem,
    is SearchResult.ExternalCalendarItem -> Icons.Outlined.CalendarMonth
    is SearchResult.QuestionnaireItem -> Icons.AutoMirrored.Outlined.Assignment
    is SearchResult.ThemePaletteChoice -> Icons.Outlined.Palette
    is SearchResult.LanguageChoice -> Icons.Outlined.Translate
    is SearchResult.ReleaseNotes -> Icons.Outlined.SystemUpdate
    is SearchResult.AccountSwitch,
    is SearchResult.CareerSwitch -> Icons.Outlined.Person
    is SearchResult.NotificationHistoryItem,
    is SearchResult.ExamCourseMuteItem -> Icons.Outlined.Notifications
    is SearchResult.BuildingDirections -> Icons.Outlined.Apartment
}

private fun SearchDestination.icon(): ImageVector = when (this) {
    SearchDestination.TabCalendar,
    SearchDestination.Calendars,
    SearchDestination.ManageCourses -> Icons.Outlined.CalendarMonth

    SearchDestination.TabElearning -> Icons.Outlined.School
    SearchDestination.TabMap -> Icons.Outlined.Apartment
    SearchDestination.Profile -> Icons.Outlined.Person
    SearchDestination.AccountSwitcher -> Icons.Outlined.Group
    SearchDestination.StudentBadge -> Icons.Outlined.Badge
    SearchDestination.PassedExams,
    SearchDestination.CareerPassedExamsCount -> Icons.Outlined.WorkspacePremium

    SearchDestination.CareerWeightedAverage,
    SearchDestination.CareerArithmeticAverage,
    SearchDestination.CareerGraduationBase,
    SearchDestination.CareerCredits,
    SearchDestination.CareerGradeTrend -> Icons.Outlined.Timeline

    SearchDestination.Taxes,
    SearchDestination.Refunds,
    SearchDestination.Isee -> Icons.Outlined.Payments

    SearchDestination.Library -> Icons.Outlined.Book
    SearchDestination.Mensa -> Icons.Outlined.Restaurant
    SearchDestination.MensaMenu -> Icons.Outlined.Restaurant
    SearchDestination.CoffeecApp -> Icons.Outlined.Coffee
    SearchDestination.Deadlines -> Icons.Outlined.EventBusy

    SearchDestination.Settings -> Icons.Outlined.Settings
    SearchDestination.SettingsAppearance,
    SearchDestination.SettingThemePalette -> Icons.Outlined.Palette

    SearchDestination.SettingsSecurity,
    SearchDestination.SettingCrashReporting,
    SearchDestination.SettingUsageData,
    SearchDestination.SettingSupportCode -> Icons.Outlined.Shield

    SearchDestination.SettingAppLock,
    SearchDestination.SettingPrivateScreen -> Icons.Outlined.Lock

    SearchDestination.SettingLockTimeout -> Icons.Outlined.Timer
    SearchDestination.SettingsLanguage -> Icons.Outlined.Translate
    SearchDestination.SettingsHaptic -> Icons.Outlined.Vibration

    SearchDestination.SettingsNotifications,
    SearchDestination.SettingsNotificationHistory,
    SearchDestination.SettingNotifExamRegistration,
    SearchDestination.SettingNotifExamResults,
    SearchDestination.SettingNotifExamCalendar,
    SearchDestination.SettingNotifPaymentDeadlines,
    SearchDestination.SettingNotifAppUpdates,
    SearchDestination.SettingNotifLectureReminders,
    SearchDestination.SettingNotifRefreshInterval,
    SearchDestination.SettingNotifIgnoredCourses -> Icons.Outlined.Notifications

    SearchDestination.SettingsFileAssociations,
    SearchDestination.SettingFilePdf,
    SearchDestination.SettingFileImage,
    SearchDestination.SettingFileVideo,
    SearchDestination.SettingFileAudio,
    SearchDestination.SettingFileHtml,
    SearchDestination.SettingFileText,
    SearchDestination.SettingFileZip -> Icons.Outlined.FileOpen

    SearchDestination.SettingsAppInfo,
    SearchDestination.SettingsWhatsNew,
    SearchDestination.SettingsUpdateChannel,
    SearchDestination.SettingsLicenses -> Icons.Outlined.Info

    else -> Icons.Outlined.Explore
}

@Composable
private fun SearchResult.displayTitle(): String = when (this) {
    is SearchResult.Action -> if (titleRes != 0) stringResource(titleRes) else title
    is SearchResult.Destination -> if (titleRes != 0) stringResource(titleRes) else title
    is SearchResult.CalendarDay -> when (relativeDay) {
        RelativeDay.Today -> stringResource(R.string.relative_day_today)
        RelativeDay.Tomorrow -> stringResource(R.string.relative_day_tomorrow)
        RelativeDay.AfterTomorrow -> stringResource(R.string.relative_day_after_tomorrow)
        null -> title
    }

    else -> title
}

@Composable
private fun SearchResult.displaySubtitle(): String? = when (this) {
    is SearchResult.Action -> subtitleRes?.let { stringResource(it) } ?: subtitle
    is SearchResult.Destination -> subtitleRes?.let { stringResource(it) } ?: subtitle
    is SearchResult.CalendarDay -> stringResource(R.string.search_open_in_calendar)
    is SearchResult.TranscriptEntry -> {
        val locale = currentLocale()
        val cfuLabel = if (credits > 0f) {
            val asInt = credits.toInt()
            val num = if (credits == asInt.toFloat()) asInt.toString() else String.format(locale, "%.1f", credits)
            "$num CFU"
        } else null
        val stateLabel = when {
            !inStudyPlan -> stringResource(R.string.search_preview_supernumerary)
            passed -> examDate?.format(DateTimeFormatter.ofPattern("d MMM yyyy", locale))
                ?: stringResource(R.string.search_preview_passed)
            else -> stringResource(R.string.search_preview_pending)
        }
        listOfNotNull(careerName, activityCode, cfuLabel, stateLabel)
            .joinToString(" · ")
            .ifBlank { null }
    }

    else -> subtitle
}

private fun SearchResult.isDirectActionRow(): Boolean = when (this) {
    is SearchResult.ThemePaletteChoice,
    is SearchResult.LanguageChoice,
    is SearchResult.AccountSwitch,
    is SearchResult.CareerSwitch,
    is SearchResult.BuildingDirections,
    is SearchResult.ExamCourseMuteItem -> true

    is SearchResult.CourseResource -> isDirectOpen

    is SearchResult.Action -> when (action) {
        SearchAction.CopyMatricola,
        SearchAction.CopyInstitutionalEmail,
        SearchAction.CopyFiscalCode,
        SearchAction.LockAppNow,
        SearchAction.ToggleDarkMode,
        SearchAction.PdfDarkMode,
        SearchAction.PdfScrollDirection,
        SearchAction.CalendarViewDay,
        SearchAction.CalendarViewWeek,
        SearchAction.CalendarViewMonth,
        SearchAction.CalendarJumpToday,
        SearchAction.EmulateNfcKeyFob -> true

        else -> false
    }

    else -> preview is it.attendance100.mybicocca.domain.model.search.SearchPreview.ToggleSwitch
}

/** Action rows whose switch is the whole point: tapping anywhere on them toggles it. */
private fun SearchResult.isWholeRowToggle(): Boolean =
    this is SearchResult.Action &&
        preview is it.attendance100.mybicocca.domain.model.search.SearchPreview.ToggleSwitch

private const val TopHitMinScore = 0.8
private const val TopHitMargin = 0.05
