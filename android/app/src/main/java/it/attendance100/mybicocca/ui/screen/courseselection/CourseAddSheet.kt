package it.attendance100.mybicocca.ui.screen.courseselection

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.SearchOff
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.R
import it.attendance100.mybicocca.core.os.rememberHapticManager
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearch
import it.attendance100.mybicocca.domain.model.courseselection.CourseSearchResult
import it.attendance100.mybicocca.domain.model.courseselection.OfferedCourse
import it.attendance100.mybicocca.domain.model.courseselection.academicYearLabel
import it.attendance100.mybicocca.ui.component.button.MorphKnob
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.directory.segmentedShape
import it.attendance100.mybicocca.ui.component.feedback.ErrorBanner
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.modal.PredictiveModalBottomSheet
import it.attendance100.mybicocca.ui.component.modal.SheetHeaderSpec
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.component.modal.SheetPage
import it.attendance100.mybicocca.ui.screen.elearning.subscreen.addCourse.component.AddCourseSearchField
import it.attendance100.mybicocca.ui.screen.registry.subscreen.appelli.ext.italianTitleCase
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch

/** What the search for a course to add is showing. */
internal sealed interface CourseSearchState {
    /** The text is too short to search yet. */
    data object Idle : CourseSearchState
    data object Loading : CourseSearchState
    data class Failed(val error: Throwable) : CourseSearchState
    data class Found(val result: CourseSearchResult) : CourseSearchState
}

/**
 * The sheet a year header's "Aggiungi corso" opens: a search, over what every degree programme
 * offers in the year's academic year, for a course to list in that year. Picking a result adds it
 * and closes the sheet.
 *
 * The search waits for the student to stop typing and for [CourseSearch.MIN_QUERY_LENGTH]
 * letters, and a new text cancels the search before it, so Esse3, which allows about a request a
 * second, is asked once per pause.
 *
 * @param search Finds the courses offered in [academicYear] by name, without the ones listed already.
 * @param add Lists the picked course; the sheet stays open, with the row busy, until it returns,
 *   and says so when it throws.
 */
@Composable
fun CourseAddSheet(
    courseYear: Int,
    academicYear: Int,
    search: suspend (query: String) -> CourseSearchResult,
    add: suspend (OfferedCourse) -> Unit,
    onDismiss: () -> Unit,
) {
    var query by rememberSaveable { mutableStateOf("") }
    var state by remember { mutableStateOf<CourseSearchState>(CourseSearchState.Idle) }
    var attempt by remember { mutableIntStateOf(0) }
    var adding by remember { mutableStateOf<String?>(null) }
    var addFailed by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(attempt) {
        snapshotFlow { query.trim() }.distinctUntilChanged().collectLatest { text ->
            if (CourseSearch.pattern(text) == null) {
                state = CourseSearchState.Idle
                return@collectLatest
            }
            state = CourseSearchState.Loading
            delay(SEARCH_DEBOUNCE_MS)
            state = try {
                CourseSearchState.Found(search(text))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                CourseSearchState.Failed(e)
            }
        }
    }

    PredictiveModalBottomSheet(onDismiss = onDismiss) {
        SheetPage(
            header = SheetHeaderSpec(
                title = stringResource(R.string.course_selection_search_title),
                subtitle = stringResource(
                    R.string.course_selection_search_subtitle,
                    courseYearLabel(courseYear),
                    academicYearLabel(academicYear),
                ),
                showBack = false,
            ),
        ) {
            CourseAddContent(
                query = query,
                onQueryChange = { query = it; addFailed = false },
                state = state,
                adding = adding,
                addFailed = addFailed,
                onAdd = { course ->
                    if (adding == null) {
                        adding = course.activityCode
                        addFailed = false
                        scope.launch {
                            try {
                                add(course)
                                onDismiss()
                            } catch (e: CancellationException) {
                                throw e
                            } catch (_: Exception) {
                                addFailed = true
                            } finally {
                                adding = null
                            }
                        }
                    }
                },
                onRetry = { attempt++ },
                onDismissError = { addFailed = false },
            )
        }
    }
}

/**
 * The search field over what the search has to show. The body keeps one height whatever it shows,
 * so the sheet does not jump while the student types.
 *
 * @param adding The course being added right now, by code: its row shows it, the others wait.
 */
@Composable
internal fun CourseAddContent(
    query: String,
    onQueryChange: (String) -> Unit,
    state: CourseSearchState,
    adding: String?,
    addFailed: Boolean,
    onAdd: (OfferedCourse) -> Unit,
    onRetry: () -> Unit,
    onDismissError: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val bodyHeight = LocalConfiguration.current.screenHeightDp.dp * BODY_HEIGHT_FRACTION
    Column(
        modifier = modifier
            .fillMaxWidth()
            .testTag(CourseSelectionTestTags.ADD_SHEET),
    ) {
        AddCourseSearchField(
            query = query,
            placeholder = stringResource(R.string.course_selection_search_placeholder),
            onQueryChange = onQueryChange,
            modifier = Modifier
                .padding(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 10.dp)
                .testTag(CourseSelectionTestTags.ADD_SEARCH_FIELD),
        )
        ErrorBanner(
            message = stringResource(R.string.course_selection_search_add_failed).takeIf { addFailed },
            onDismiss = onDismissError,
            modifier = Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp),
        )
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(bodyHeight),
        ) {
            // Keyed by the kind of state, so typing through results does not fade them in and out.
            AnimatedContent(
                targetState = state,
                transitionSpec = { fadeIn(tween(STATE_FADE_MS)) togetherWith fadeOut(tween(STATE_FADE_MS)) },
                contentKey = { it::class },
                label = "courseSearch",
            ) { shown ->
                when (shown) {
                    CourseSearchState.Idle -> SearchMessage {
                        SheetMessage(
                            icon = Icons.Outlined.Search,
                            title = stringResource(R.string.course_selection_search_hint_title),
                            body = stringResource(R.string.course_selection_search_hint_body),
                            modifier = Modifier.testTag(CourseSelectionTestTags.ADD_HINT),
                        )
                    }

                    CourseSearchState.Loading -> SearchMessage {
                        SheetLoadingIndicator(
                            label = stringResource(R.string.course_selection_search_loading),
                            modifier = Modifier.testTag(CourseSelectionTestTags.ADD_LOADING),
                        )
                    }

                    is CourseSearchState.Failed -> SearchMessage {
                        SheetMessage(
                            icon = Icons.Outlined.CloudOff,
                            title = stringResource(R.string.course_selection_search_error_title),
                            body = stringResource(shown.error.friendlyMessage()),
                            action = { RetryButton(onClick = onRetry) },
                            modifier = Modifier.testTag(CourseSelectionTestTags.ADD_ERROR),
                        )
                    }

                    is CourseSearchState.Found -> if (shown.result.courses.isEmpty()) {
                        SearchMessage {
                            SheetMessage(
                                icon = Icons.Outlined.SearchOff,
                                title = stringResource(R.string.course_selection_search_empty_title),
                                body = stringResource(R.string.course_selection_search_empty_body),
                                modifier = Modifier.testTag(CourseSelectionTestTags.ADD_EMPTY),
                            )
                        }
                    } else {
                        SearchResults(result = shown.result, adding = adding, onAdd = onAdd)
                    }
                }
            }
        }
    }
}

@Composable
private fun SearchMessage(content: @Composable () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.TopCenter,
    ) { content() }
}

@Composable
private fun SearchResults(result: CourseSearchResult, adding: String?, onAdd: (OfferedCourse) -> Unit) {
    val listState = rememberLazyListState()
    val focusManager = LocalFocusManager.current
    // Scrolling the results puts the keyboard away, as the app's other searches do.
    LaunchedEffect(listState) {
        snapshotFlow { listState.isScrollInProgress }.filter { it }.collect { focusManager.clearFocus(force = true) }
    }
    LazyColumn(
        state = listState,
        modifier = Modifier
            .fillMaxSize()
            .testTag(CourseSelectionTestTags.ADD_RESULTS),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        itemsIndexed(items = result.courses, key = { _, course -> course.activityCode }) { index, course ->
            SearchResultTile(
                course = course,
                isFirst = index == 0,
                isLast = index == result.courses.lastIndex,
                busy = adding == course.activityCode,
                enabled = adding == null,
                onClick = { onAdd(course) },
                modifier = Modifier.animateItem(),
            )
        }
        if (result.truncated) {
            item(key = "more") {
                Text(
                    text = stringResource(R.string.course_selection_search_more),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 14.dp)
                        .testTag(CourseSelectionTestTags.ADD_MORE),
                )
            }
        }
    }
}

/** A course to add: its name over the programme that offers it and when it is taught. */
@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun SearchResultTile(
    course: OfferedCourse,
    isFirst: Boolean,
    isLast: Boolean,
    busy: Boolean,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val scheme = MaterialTheme.colorScheme
    val haptic = rememberHapticManager()
    val name = italianTitleCase(course.name)
    val description = stringResource(R.string.course_selection_search_add, name)
    val detail = listOfNotNull(
        course.programmeName?.takeIf { it.isNotBlank() }?.let(::italianTitleCase) ?: course.programmeCode,
        periodLabel(course.periodCodes),
    ).joinToString(" · ")
    Surface(
        onClick = { haptic.tap(); onClick() },
        enabled = enabled,
        color = scheme.surfaceContainer,
        contentColor = scheme.onSurface,
        shape = segmentedShape(isFirst = isFirst, isLast = isLast),
        modifier = modifier
            .fillMaxWidth()
            .semantics { contentDescription = description }
            .testTag(CourseSelectionTestTags.addResult(course.activityCode)),
    ) {
        Row(
            modifier = Modifier
                .heightIn(min = 64.dp)
                .padding(start = 16.dp, end = 14.dp, top = 12.dp, bottom = 12.dp)
                .alpha(if (enabled || busy) 1f else WAITING_ALPHA),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (detail.isNotEmpty()) {
                    Text(
                        text = detail,
                        style = MaterialTheme.typography.bodySmall,
                        color = scheme.onSurfaceVariant,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.width(12.dp))
            Box(modifier = Modifier.size(32.dp), contentAlignment = Alignment.Center) {
                if (busy) LoadingIndicator(modifier = Modifier.size(28.dp)) else MorphKnob(checked = false)
            }
        }
    }
}

/** Long enough for a pause in typing, short enough to feel live. */
private const val SEARCH_DEBOUNCE_MS = 350L
private const val STATE_FADE_MS = 220
private const val BODY_HEIGHT_FRACTION = 0.56f
private const val WAITING_ALPHA = 0.45f
