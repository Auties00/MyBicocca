package it.attendance100.mybicocca.ui.screen.registry.subscreen.titles

import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.School
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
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
import it.attendance100.mybicocca.domain.model.document.AcademicTitle
import it.attendance100.mybicocca.domain.model.document.TitleCategory
import it.attendance100.mybicocca.domain.model.sync.SavedData
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.SavedDataNotice
import it.attendance100.mybicocca.ui.component.feedback.rememberMinDurationLoading
import it.attendance100.mybicocca.ui.component.input.SegmentedSwitch
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.sheetScrollClip
import it.attendance100.mybicocca.ui.component.screen.LoadAfterSignIn
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.emblemShape
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.emptyBodyRes
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.emptyTitleRes
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.icon
import it.attendance100.mybicocca.ui.screen.registry.subscreen.titles.ext.tabLabelRes
import kotlinx.coroutines.launch

/**
 * Root page of the "Titoli" sheet: the student's qualifications split across swipeable category
 * tabs (Maturità / Italiani / Esteri) driven by a bottom [SegmentedSwitch], matching the modal
 * idiom of Tasse and Esiti. Picking a title pushes its detail page ([TitleDetailPage]) while the
 * pinned header morphs in place.
 *
 * The ViewModel outlives the sheet (shell-scoped): a re-open shows the cached snapshot
 * instantly while a background refresh is kicked.
 */
@Composable
fun TitlesListPage(
    viewModel: TitlesViewModel,
    onOpenDetail: (titleId: String) -> Unit,
) {
    val titlesLoadable by viewModel.titles.collectAsStateWithLifecycle()
    val syncStatus by viewModel.syncStatus.collectAsStateWithLifecycle()

    LaunchedEffect(viewModel) {
        if (viewModel.titles.value is Loadable.Loaded) viewModel.refresh()
    }
    LoadAfterSignIn(AccountService.ESSE3) { viewModel.refresh() }

    TitlesListBody(
        titles = titlesLoadable.valueOrNull(),
        syncStatus = syncStatus,
        onRetry = viewModel::refresh,
        onTitleClick = { onOpenDetail(it.id) },
    )
}

/**
 * List body states: an error message with retry when the first load failed, a loading
 * indicator (held for a minimum beat so quick fetches don't flash it) until data lands,
 * an empty message when no titles are registered, and otherwise a swipeable pager across
 * [TitleCategory] tabs with a pinned [SegmentedSwitch] below.
 */
@Composable
private fun TitlesListBody(
    titles: List<AcademicTitle>?,
    syncStatus: SyncStatus,
    onRetry: () -> Unit,
    onTitleClick: (AcademicTitle) -> Unit,
) {
    val failure = syncStatus as? SyncStatus.Failed
    val showLoading = rememberMinDurationLoading(loading = titles == null)
    val settled = titles != null && !showLoading

    Box(modifier = Modifier.fillSheetPage().testTag(TitlesTestTags.ROOT)) {
        when {
            failure != null && titles == null -> Box(
                modifier = Modifier
                    .fillSheetState()
                    .testTag(TitlesTestTags.STATE_ERROR),
                contentAlignment = Alignment.Center,
            ) {
                val haptic = rememberHapticManager()
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.common_load_failed),
                    body = stringResource(R.string.titles_load_failed_body),
                    action = { RetryButton(onClick = { haptic.tap(); onRetry() }) },
                )
            }

            !settled -> Box(
                modifier = Modifier
                    .fillSheetState()
                    .testTag(TitlesTestTags.STATE_LOADING),
                contentAlignment = Alignment.Center,
            ) {
                SheetLoadingIndicator(label = stringResource(R.string.titles_loading))
            }

            titles.isEmpty() -> Box(
                modifier = Modifier
                    .fillSheetState()
                    .testTag(TitlesTestTags.STATE_EMPTY),
                contentAlignment = Alignment.Center,
            ) {
                SheetMessage(
                    icon = Icons.Outlined.School,
                    title = stringResource(R.string.titles_empty_title),
                    body = stringResource(R.string.titles_empty_body),
                )
            }

            else -> TitlesCategoryPager(
                titles = titles,
                onTitleClick = onTitleClick,
            )
        }
    }
}

/**
 * Swipeable category pager (Maturità / Italiani / Esteri) landing on the first category that has
 * titles, driven by a pinned bottom [SegmentedSwitch].
 */
@Composable
private fun TitlesCategoryPager(
    titles: List<AcademicTitle>,
    onTitleClick: (AcademicTitle) -> Unit,
) {
    val categories = TitleCategory.entries
    val grouped = remember(titles) { titles.groupBy { it.category } }
    val initialPage = remember(grouped) {
        categories.indexOfFirst { grouped[it].orEmpty().isNotEmpty() }.coerceAtLeast(0)
    }
    val pagerState = rememberPagerState(initialPage = initialPage) { categories.size }
    val scope = rememberCoroutineScope()
    val flingBehavior = PagerDefaults.flingBehavior(
        state = pagerState,
        snapAnimationSpec = tween(durationMillis = 350, easing = FastOutSlowInEasing),
    )

    Column(
        modifier = Modifier
            .testTag(TitlesTestTags.STATE_CONTENT)
            .fillSheetPage(),
    ) {
        SavedDataNotice(SavedData.TITLES)
        HorizontalPager(
            state = pagerState,
            flingBehavior = flingBehavior,
            overscrollEffect = null,
            modifier = Modifier
                .sheetBodyWeight(this)
                .fillMaxWidth(),
            verticalAlignment = Alignment.Top,
        ) { page ->
            val category = categories[page]
            val items = grouped[category].orEmpty()
            if (items.isEmpty()) {
                Box(modifier = Modifier.fillSheetPage()) {
                    EmptyState(
                        icon = category.icon,
                        title = stringResource(category.emptyTitleRes),
                        body = stringResource(category.emptyBodyRes),
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier
                        .fillSheetPage()
                        .padding(horizontal = 16.dp)
                        .sheetScrollClip(aboveFooter = true),
                    contentPadding = PaddingValues(top = 4.dp, bottom = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    itemsIndexed(items, key = { _, title -> title.id }) { index, title ->
                        TitleRow(
                            title = title,
                            isFirst = index == 0,
                            isLast = index == items.lastIndex,
                            onClick = { onTitleClick(title) },
                            modifier = Modifier.testTag(TitlesTestTags.row(title.id)),
                        )
                    }
                }
            }
        }

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh, RoundedCornerShape(100)),
        ) {
            SegmentedSwitch(
                options = categories,
                selected = categories[pagerState.targetPage],
                onSelected = { category ->
                    scope.launch { pagerState.animateScrollToPage(categories.indexOf(category)) }
                },
                label = { stringResource(it.tabLabelRes) },
            )
        }
    }
}

/**
 * Segmented M3E group row: an expressive category-shaped polygon icon chip, headline with a
 * supporting subtitle, an optional compact grade pill, and a trailing chevron. 28dp corners cap
 * the group's ends, 6dp where rows touch. Tapping pushes the title's detail page.
 */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun TitleRow(
    title: AcademicTitle,
    isFirst: Boolean,
    isLast: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val emblemShape = title.category.emblemShape()
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(
            topStart = if (isFirst) 28.dp else 6.dp,
            topEnd = if (isFirst) 28.dp else 6.dp,
            bottomStart = if (isLast) 28.dp else 6.dp,
            bottomEnd = if (isLast) 28.dp else 6.dp,
        ),
        color = scheme.surfaceContainer,
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable(onClick = { haptic.tap(); onClick() })
                .padding(start = 14.dp, end = 12.dp, top = 14.dp, bottom = 14.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(44.dp)
                    .clip(emblemShape)
                    .background(scheme.primaryContainer),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = title.category.icon,
                    contentDescription = null,
                    tint = scheme.onPrimaryContainer,
                    modifier = Modifier.size(21.dp),
                )
            }
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = title.headline(),
                    style = MaterialTheme.typography.titleMediumEmphasized,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                title.listSubtitle()?.let { subtitle ->
                    Text(
                        text = subtitle,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            title.compactGradeLabel()?.let { grade ->
                Box(
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(scheme.secondaryContainer)
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                ) {
                    Text(
                        text = grade,
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                        color = scheme.onSecondaryContainer,
                        maxLines = 1,
                    )
                }
            }
            Icon(
                imageVector = Icons.Outlined.ChevronRight,
                contentDescription = null,
                tint = scheme.onSurfaceVariant,
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

private fun AcademicTitle.compactGradeLabel(): String? {
    val raw = grade?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    val numeric = raw.substringBefore('/').trim()
    return if (cumLaude) "${numeric}L" else raw
}

/**
 * The Titoli sheet's pinned header: a "3 titoli"-style count ("Nessun titolo" when the list is
 * empty); the subtitle is null only while [titles] load.
 */
@Composable
fun titlesHeader(titles: List<AcademicTitle>?): SheetHeaderSpec = SheetHeaderSpec(
    title = stringResource(R.string.registry_titles),
    subtitle = titles?.let { titlesHeaderSubtitle(it) },
)

/** A title's detail page header; [title] is null only while it loads (or as it is evicted). */
@Composable
fun titleDetailHeader(title: AcademicTitle?): SheetHeaderSpec =
    if (title == null) {
        SheetHeaderSpec(title = stringResource(R.string.registry_titles), subtitle = null)
    } else {
        SheetHeaderSpec(title = title.headline(), subtitle = title.headlineSubtitle())
    }

@Composable
private fun titlesHeaderSubtitle(titles: List<AcademicTitle>): String {
    if (titles.isEmpty()) return stringResource(R.string.titles_empty_title)
    return if (titles.size == 1) {
        stringResource(R.string.titles_count_one)
    } else {
        stringResource(R.string.titles_count_other, titles.size)
    }
}

/** Display headline: the subject when present, else the type description, else the institution. */
@Composable
fun AcademicTitle.headline(): String =
    subject?.takeIf { it.isNotBlank() }
        ?: typeDescription?.takeIf { it.isNotBlank() }
        ?: institution
        ?: stringResource(R.string.titles_headline_fallback)

/**
 * Detail-page header subtitle: the title type when the headline is the subject, else the
 * awarding institution, else the year, else the generic "Titoli" label.
 */
@Composable
private fun AcademicTitle.headlineSubtitle(): String {
    val headline = headline()
    return typeDescription?.takeIf { it.isNotBlank() && it != headline }
        ?: institution?.takeIf { it.isNotBlank() && it != headline }
        ?: year?.takeIf { it.isNotBlank() }
        ?: stringResource(R.string.registry_titles)
}

@Composable
private fun AcademicTitle.listSubtitle(): String? {
    val headline = headline()
    val parts = buildList {
        typeDescription?.takeIf { it.isNotBlank() && it != headline }?.let { add(it) }
        institution?.takeIf { it.isNotBlank() && it != headline }?.let { add(it) }
        if (category == TitleCategory.Foreign) {
            country?.takeIf { it.isNotBlank() }?.let { add(it) }
        }
        year?.let { add(it) }
    }
    return parts.joinToString(" · ").takeIf { it.isNotBlank() }
}
