package it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.component

import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.tooling.preview.PreviewParameter
import androidx.compose.runtime.Composable
import it.attendance100.mybicocca.core.state.Loadable
import it.attendance100.mybicocca.core.state.SyncStatus
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.Restaurant
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.unit.sp
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import it.attendance100.mybicocca.core.resources.R
import it.attendance100.mybicocca.core.os.currentLocale
import it.attendance100.mybicocca.core.state.valueOrNull
import it.attendance100.mybicocca.domain.model.mensa.MensaAllergenPreferences
import it.attendance100.mybicocca.domain.model.mensa.MensaDish
import it.attendance100.mybicocca.domain.model.mensa.MensaEligibility
import it.attendance100.mybicocca.domain.model.mensa.MensaMealRule
import it.attendance100.mybicocca.domain.model.mensa.MensaMealRuleId
import it.attendance100.mybicocca.domain.model.mensa.allergenMatches
import it.attendance100.mybicocca.domain.model.mensa.hiddenBy
import it.attendance100.mybicocca.ui.component.button.RetryButton
import it.attendance100.mybicocca.ui.component.feedback.EmptyState
import it.attendance100.mybicocca.ui.component.feedback.friendlyMessage
import it.attendance100.mybicocca.ui.component.input.accentFieldColors
import it.attendance100.mybicocca.ui.component.modal.SheetLoadingIndicator
import it.attendance100.mybicocca.ui.component.modal.SheetMessage
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.MensaTestTags
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.artwork.MensaDishArtwork
import java.text.Normalizer
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ExperimentalSharedTransitionApi
import androidx.compose.animation.SizeTransform
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.togetherWith
import androidx.compose.foundation.ScrollState
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.layout.onSizeChanged
import it.attendance100.mybicocca.domain.model.mensa.MensaDishDetailState
import it.attendance100.mybicocca.ui.screen.registry.subscreen.mensa.state.MensaDishPagerRequest
import it.attendance100.mybicocca.ui.component.modal.rememberLastNonNull
import kotlin.math.roundToInt

/**
 * Every dish on the menus of the university canteens right now, with the meal combinations the
 * canteen accepts. The menu service only publishes the coming days, so this is "what is on offer",
 * not everything the kitchens could ever serve.
 */
@OptIn(ExperimentalSharedTransitionApi::class)
@Composable
internal fun MensaFoodCatalogPage(
    catalog: Loadable<List<MensaDish>>,
    status: SyncStatus,
    eligibility: MensaEligibility?,
    allergenPreferences: MensaAllergenPreferences,
    onOpenDishes: (dishes: List<MensaDish>, startIndex: Int) -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    carouselOpen: Boolean = false,
    pager: MensaDishPagerRequest? = null,
    scrollState: ScrollState = rememberScrollState(),
    dishDetails: Map<Int, MensaDishDetailState> = emptyMap(),
    orderedIds: Set<Int> = emptySet(),
    favouriteIds: Set<Int> = emptySet(),
    onToggleFavourite: ((MensaDish) -> Unit)? = null,
    onCloseCarousel: () -> Unit = {},
    onRequestDetail: (Int) -> Unit = {},
    onRetryDetail: (Int) -> Unit = {},
    pendingFocusDishId: Int? = null,
    onClearPendingFocusDishId: () -> Unit = {},
) {
    // Search and course filter live here, above the grid, so they survive a trip to the carousel.
    var query by rememberSaveable { mutableStateOf("") }
    var courseFilter by rememberSaveable { mutableStateOf<Int?>(null) }
    val shownRequest = rememberLastNonNull(pager.takeIf { carouselOpen })
    val transition = rememberCarouselTransition(carouselOpen, onCloseCarousel)
    val outerShared = LocalMensaShared.current

    // The grid follows the carousel, so the plate flies back to a card that is in view. Another
    // filter or search lays the cards out anew, so their places start over.
    val cardBounds = remember(query, courseFilter) { mutableStateMapOf<Int, CardBounds>() }
    var viewportHeight by remember { mutableIntStateOf(0) }
    var returnToDish by remember { mutableStateOf<Int?>(null) }
    val returnBounds = returnToDish?.let { cardBounds[it] }
    LaunchedEffect(returnToDish, returnBounds, viewportHeight) {
        if (returnBounds == null || viewportHeight == 0) return@LaunchedEffect
        val inView = returnBounds.top >= scrollState.value &&
            returnBounds.top + returnBounds.height <= scrollState.value + viewportHeight
        if (!inView) scrollState.scrollTo(returnBounds.centredScroll(viewportHeight, scrollState.maxValue))
        returnToDish = null
    }

    LaunchedEffect(pendingFocusDishId) {
        if (pendingFocusDishId != null) {
            query = ""
            courseFilter = null
        }
    }

    transition.AnimatedContent(
        modifier = modifier.fillMaxSize(),
        transitionSpec = {
            (fadeIn(tween(200)) togetherWith fadeOut(tween(160))).using(SizeTransform(clip = false) { _, _ -> snap() })
        },
        contentAlignment = Alignment.TopStart,
    ) { open ->
        CompositionLocalProvider(LocalMensaShared provides outerShared?.let { MensaSharedScopes(it.transition, this) }) {
            if (open && shownRequest != null) {
                MensaDishPagerPage(
                    request = shownRequest,
                    details = dishDetails,
                    cartDishes = emptyMap(),
                    allergenPreferences = allergenPreferences,
                    onRequestDetail = onRequestDetail,
                    onRetryDetail = onRetryDetail,
                    onAdd = {},
                    onDecrement = {},
                    canOrder = false,
                    favouriteIds = favouriteIds,
                    onToggleFavourite = onToggleFavourite,
                    onFocusDish = { dish ->
                        // The carousel runs through every course, so the filter goes with it.
                        if (courseFilter != null) courseFilter = dish.courseId
                        returnToDish = dish.id
                    },
                )
            } else {
                CatalogGrid(
                    catalog = catalog,
                    status = status,
                    eligibility = eligibility,
                    allergenPreferences = allergenPreferences,
                    dishDetails = dishDetails,
                    orderedIds = orderedIds,
                    query = query,
                    onQueryChange = { query = it },
                    courseFilter = courseFilter,
                    onCourseFilterChange = { courseFilter = it },
                    scrollState = scrollState,
                    viewportHeight = viewportHeight,
                    onViewportHeight = { viewportHeight = it },
                    cardBounds = cardBounds,
                    favouriteIds = favouriteIds,
                    onToggleFavourite = onToggleFavourite,
                    onOpenDishes = onOpenDishes,
                    onRetry = onRetry,
                    pendingFocusDishId = pendingFocusDishId,
                    onClearPendingFocusDishId = onClearPendingFocusDishId,
                )
            }
        }
    }
}

/** Where a dish's card sits in the scrolling content, in pixels. */
private data class CardBounds(val top: Float, val height: Int) {
    fun centredScroll(viewportHeight: Int, maxScroll: Int): Int =
        (top - (viewportHeight - height) / 2f).roundToInt().coerceIn(0, maxScroll)
}

/** The searchable grid of every dish, filtered by course; tapping a dish opens the carousel. */
@Composable
private fun CatalogGrid(
    catalog: Loadable<List<MensaDish>>,
    status: SyncStatus,
    eligibility: MensaEligibility?,
    allergenPreferences: MensaAllergenPreferences,
    dishDetails: Map<Int, MensaDishDetailState>,
    orderedIds: Set<Int>,
    query: String,
    onQueryChange: (String) -> Unit,
    courseFilter: Int?,
    onCourseFilterChange: (Int?) -> Unit,
    scrollState: ScrollState,
    viewportHeight: Int,
    onViewportHeight: (Int) -> Unit,
    cardBounds: MutableMap<Int, CardBounds>,
    favouriteIds: Set<Int>,
    onToggleFavourite: ((MensaDish) -> Unit)?,
    onOpenDishes: (dishes: List<MensaDish>, startIndex: Int) -> Unit,
    onRetry: () -> Unit,
    pendingFocusDishId: Int?,
    onClearPendingFocusDishId: () -> Unit,
) {
    val dishes = catalog.valueOrNull().orEmpty()

    LaunchedEffect(pendingFocusDishId, catalog) {
        if (pendingFocusDishId != null && catalog is Loadable.Loaded && catalog.value.isEmpty()) {
            onClearPendingFocusDishId()
        }
    }

    if (eligibility == null) {
        when {
            dishes.isEmpty() && status is SyncStatus.Failed -> {
                SheetMessage(
                    icon = Icons.Outlined.CloudOff,
                    title = stringResource(R.string.mensa_schedule_load_failed),
                    body = stringResource(status.cause.friendlyMessage()),
                    action = { RetryButton(onClick = onRetry) },
                    modifier = Modifier
                        .fillMaxSize()
                        .testTag(MensaTestTags.FOOD_CATALOG_PAGE),
                )
                return
            }

            catalog is Loadable.NotYetLoaded -> {
                SheetLoadingIndicator(
                    label = stringResource(R.string.mensa_loading_schedule),
                    modifier = Modifier
                        .fillMaxSize()
                        .testTag(MensaTestTags.FOOD_CATALOG_PAGE),
                )
                return
            }

            dishes.isEmpty() -> {
                EmptyState(
                    icon = Icons.Outlined.Restaurant,
                    title = stringResource(R.string.mensa_no_dishes_for_day),
                    body = "",
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(24.dp)
                        .testTag(MensaTestTags.FOOD_CATALOG_PAGE),
                )
                return
            }
        }
    }

    var contentCoords by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val pendingBounds = pendingFocusDishId?.let { cardBounds[it] }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .onSizeChanged { onViewportHeight(it.height) }
            .verticalScroll(scrollState)
            .onPlaced { contentCoords = it }
            .padding(bottom = 24.dp)
            .testTag(MensaTestTags.FOOD_CATALOG_PAGE),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        if (eligibility != null) {
            EligibilityCard(eligibility = eligibility, modifier = Modifier.padding(horizontal = 20.dp))
        }

        when {
            dishes.isEmpty() && status is SyncStatus.Failed -> SheetMessage(
                icon = Icons.Outlined.CloudOff,
                title = stringResource(R.string.mensa_schedule_load_failed),
                body = stringResource(status.cause.friendlyMessage()),
                action = { RetryButton(onClick = onRetry) },
            )

            catalog is Loadable.NotYetLoaded -> Box(modifier = Modifier.fillMaxWidth().height(220.dp)) {
                SheetLoadingIndicator(
                    label = stringResource(R.string.mensa_loading_schedule),
                    modifier = Modifier.align(Alignment.Center),
                )
            }

            dishes.isEmpty() -> EmptyState(
                icon = Icons.Outlined.Restaurant,
                title = stringResource(R.string.mensa_no_dishes_for_day),
                body = "",
                modifier = Modifier.padding(24.dp),
            )

            else -> {
                OutlinedTextField(
                    value = query,
                    onValueChange = onQueryChange,
                    singleLine = true,
                    leadingIcon = { Icon(Icons.Outlined.Search, contentDescription = null) },
                    placeholder = { Text(stringResource(R.string.mensa_catalog_search)) },
                    shape = MensaFieldShape,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp),
                    colors = accentFieldColors(),
                )

                val allLabel = stringResource(R.string.mensa_course_all)
                val tiles = remember(dishes, allLabel) {
                    val byCourse = dishes.filter { it.courseId != null }.groupBy { it.courseId!! }
                    listOf(MensaCourseTile(null, allLabel, null)) + byCourse.entries
                        .sortedBy { courseRank(it.key) }
                        .map { (id, list) ->
                            MensaCourseTile(id, list.first().courseName ?: "", MensaDishArtwork.forCourse(id))
                        }
                }
                MensaCourseStrip(tiles = tiles, selectedId = courseFilter, onSelect = onCourseFilterChange)

                val normalizedQuery = remember(query) { query.normalizedForSearch() }
                // The course filter narrows the grid only: the carousel gets every searched dish,
                // so its own strip still offers all the courses.
                val hidden = remember(dishes, allergenPreferences, dishDetails, orderedIds) {
                    dishes.hiddenBy(allergenPreferences, dishDetails, keep = orderedIds)
                }
                val searched = remember(dishes, normalizedQuery, hidden) {
                    dishes.filter { dish ->
                        (normalizedQuery.isEmpty() || dish.name.normalizedForSearch().contains(normalizedQuery)) &&
                            dish.id !in hidden
                    }.sortedWith(compareBy({ courseRank(it.courseId) }, { it.name }))
                }
                val visible = remember(searched, courseFilter) {
                    searched.filter { courseFilter == null || it.courseId == courseFilter }
                }

                LaunchedEffect(pendingFocusDishId, dishes, query, courseFilter, pendingBounds, viewportHeight) {
                    val targetId = pendingFocusDishId ?: return@LaunchedEffect
                    if (query.isNotEmpty() || courseFilter != null) return@LaunchedEffect
                    val indexInSearched = searched.indexOfFirst { it.id == targetId }
                    if (indexInSearched >= 0) {
                        val bounds = pendingBounds ?: return@LaunchedEffect
                        if (viewportHeight > 0) {
                            scrollState.animateScrollTo(bounds.centredScroll(viewportHeight, scrollState.maxValue))
                        }
                        onClearPendingFocusDishId()
                        onOpenDishes(searched, indexInSearched)
                    } else {
                        val allSorted = dishes.sortedWith(compareBy({ courseRank(it.courseId) }, { it.name }))
                        val indexInAll = allSorted.indexOfFirst { it.id == targetId }
                        onClearPendingFocusDishId()
                        if (indexInAll >= 0) {
                            onOpenDishes(allSorted, indexInAll)
                        }
                    }
                }

                Text(
                    text = pluralStringResource(R.plurals.mensa_summary_dishes, visible.size, visible.size),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 24.dp),
                )

                if (visible.isEmpty()) {
                    EmptyState(
                        icon = Icons.Outlined.Search,
                        title = stringResource(R.string.mensa_catalog_no_results),
                        body = "",
                        modifier = Modifier.padding(24.dp),
                    )
                } else {
                    MensaDishGrid(dishes = visible, modifier = Modifier.padding(horizontal = 20.dp)) { dish, cardModifier ->
                        MensaDishPlateCard(
                            dish = dish,
                            art = MensaDishArtwork.forDish(dish),
                            allergens = dish.allergenMatches(allergenPreferences, dishDetails[dish.id]),
                            cartQty = 0,
                            showAdd = false,
                            onClick = { onOpenDishes(searched, searched.indexOfFirst { it.id == dish.id }) },
                            onAdd = {},
                            onDecrement = {},
                            modifier = cardModifier.onPlaced { card ->
                                val content = contentCoords?.takeIf { it.isAttached } ?: return@onPlaced
                                cardBounds[dish.id] =
                                    CardBounds(content.localPositionOf(card, Offset.Zero).y, card.size.height)
                            },
                            isFavourite = dish.id in favouriteIds,
                            onToggleFavourite = onToggleFavourite?.let { toggle -> { toggle(dish) } },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun EligibilityCard(eligibility: MensaEligibility, modifier: Modifier = Modifier) {
    val scheme = MaterialTheme.colorScheme
    val locale = currentLocale()
    val verified = eligibility.lastVerified.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.MEDIUM).withLocale(locale))
    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(24.dp),
        color = scheme.surfaceContainerHigh,
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = stringResource(R.string.mensa_eligibility_title),
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
            eligibility.rules.forEach { rule ->
                RuleRow(rule = rule, locale = locale)
            }
            // One line, whatever the font size the user has chosen: it shrinks to fit rather than wrapping.
            val noteStyle = MaterialTheme.typography.bodySmall
            Text(
                text = stringResource(R.string.mensa_eligibility_note, verified),
                style = noteStyle,
                color = scheme.onSurfaceVariant,
                maxLines = 1,
                autoSize = TextAutoSize.StepBased(minFontSize = 7.sp, maxFontSize = noteStyle.fontSize, stepSize = 0.25.sp),
            )
        }
    }
}

@Composable
private fun RuleRow(rule: MensaMealRule, locale: java.util.Locale) {
    val scheme = MaterialTheme.colorScheme
    val (title, body) = when (rule.id) {
        MensaMealRuleId.FULL_MENU -> R.string.mensa_rule_full_title to R.string.mensa_rule_full_body
        MensaMealRuleId.REDUCED_MENU -> R.string.mensa_rule_reduced_title to R.string.mensa_rule_reduced_body
        MensaMealRuleId.SALAD_MENU -> R.string.mensa_rule_salad_title to R.string.mensa_rule_salad_body
        MensaMealRuleId.SINGLE_DISH_MENU -> R.string.mensa_rule_single_title to R.string.mensa_rule_single_body
        MensaMealRuleId.LUNCH_BOX_SANDWICH -> R.string.mensa_rule_box_sandwich_title to R.string.mensa_rule_box_sandwich_body
        MensaMealRuleId.LUNCH_BOX_PIZZA -> R.string.mensa_rule_box_pizza_title to R.string.mensa_rule_box_pizza_body
    }
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.Top,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = stringResource(title),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                text = stringResource(body),
                style = MaterialTheme.typography.bodySmall,
                color = scheme.onSurfaceVariant,
            )
        }
        Surface(shape = RoundedCornerShape(12.dp), color = scheme.primaryContainer) {
            Text(
                text = String.format(locale, "%.2f €", rule.priceCents / 100.0),
                style = MaterialTheme.typography.labelLarge,
                fontWeight = FontWeight.Bold,
                color = scheme.onPrimaryContainer,
                maxLines = 1,
                overflow = TextOverflow.Clip,
                modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
            )
        }
    }
}

private val COURSE_ORDER = listOf(1, 2, 14, 17, 12, 13, 4, 6, 7, 9)

private fun courseRank(courseId: Int?): Int =
    COURSE_ORDER.indexOf(courseId).let { if (it < 0) Int.MAX_VALUE else it }

private fun String.normalizedForSearch(): String =
    Normalizer.normalize(lowercase(), Normalizer.Form.NFD)
        .replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")
        .trim()

@Preview(name = "All dishes", widthDp = MENSA_PREVIEW_WIDTH, heightDp = MENSA_PREVIEW_HEIGHT)
@Composable
private fun CatalogPreview(@PreviewParameter(MensaPreviewThemeProvider::class) theme: MensaPreviewTheme) {
    MensaPreviewHost(theme) {
        MensaFoodCatalogPage(
            catalog = Loadable.Loaded(MensaPreviewData.dishes),
            status = SyncStatus.Idle,
            eligibility = MensaPreviewData.eligibility,
            allergenPreferences = MensaPreviewData.glutenSelected,
            onOpenDishes = { _, _ -> },
            onRetry = {},
        )
    }
}
